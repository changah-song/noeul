"""Song suggestions for the song editor.

The ``/songs/search/`` endpoint in main.py takes whatever the reader typed —
a title, an artist, both, or a line of the lyrics — and asks:

- LRCLIB (https://lrclib.net): free, no key, crowd-sourced lyrics with good
  Korean / Chinese coverage. Its ``q`` search matches track name, artist and
  album only — never lines of lyrics — and it rate-limits sharply, so results
  are cached here for a while and the client debounces typing.
- For a query that reads like a line of lyrics and found no song by name, a
  lyric source names candidate songs: Genius when ``GENIUS_ACCESS_TOKEN`` is
  set (its search matches lyrics), else Claude. Neither is trusted on its own:
  each candidate's lyrics are fetched from LRCLIB and the song is shown only
  when the typed line is really in them (``lyric_match``).

Results are ranked by how they matched (``rank_song_results``): the exact
title first, then the line found in the lyrics, then partial title / artist
matches, and repeats of one song are folded together.

The functions here are pure (they take the raw provider payloads); the HTTP
calls live in main.py so they can share its client and limits.
"""
from __future__ import annotations

import json
import re
import statistics
import time
import unicodedata
from difflib import SequenceMatcher
from functools import lru_cache
from typing import Any

LRCLIB_SEARCH_URL = "https://lrclib.net/api/search"
LRCLIB_USER_AGENT = "Noeul/1.0 (https://github.com/changah-song/noeul)"
GENIUS_SEARCH_URL = "https://api.genius.com/search"

SONG_SEARCH_MAX_RESULTS = 8
SONG_SEARCH_MIN_QUERY_CHARS = 2
SONG_SEARCH_MAX_QUERY_CHARS = 200
SONG_SEARCH_CACHE_TTL_SECONDS = 15 * 60
SONG_SEARCH_CACHE_MAX_ENTRIES = 2_000


def normalize_song_query(query: Any) -> str:
    """Collapse whitespace; the provider does the rest. Empty when too short."""
    text = " ".join(str(query or "").split())
    if len(text) < SONG_SEARCH_MIN_QUERY_CHARS:
        return ""
    return text[:SONG_SEARCH_MAX_QUERY_CHARS]


def _clean(value: Any) -> str:
    return value.strip() if isinstance(value, str) else ""


def lrclib_result_to_song(item: dict[str, Any]) -> dict[str, Any] | None:
    """One LRCLIB search hit → the client's song shape, or None without a title."""
    if not isinstance(item, dict):
        return None
    title = _clean(item.get("trackName")) or _clean(item.get("name"))
    if not title:
        return None
    lyrics = _clean(item.get("plainLyrics"))
    duration = item.get("duration")
    return {
        "id": f"lrclib:{item.get('id')}",
        "title": title,
        "artist": _clean(item.get("artistName")),
        "album": _clean(item.get("albumName")),
        "duration": float(duration) if isinstance(duration, (int, float)) else None,
        "lyrics": lyrics,
        "synced": bool(_clean(item.get("syncedLyrics"))),
        # Timed lines ("[01:02.35] ..."): the song reader lights each line as
        # the video plays.
        "syncedLyrics": _clean(item.get("syncedLyrics")),
        "instrumental": bool(item.get("instrumental")),
        "source": "lrclib",
    }


def genius_hit_to_song(hit: dict[str, Any]) -> dict[str, Any] | None:
    """One Genius search hit → the song shape without lyrics (LRCLIB fills them)."""
    result = hit.get("result") if isinstance(hit, dict) else None
    if not isinstance(result, dict):
        return None
    title = _clean(result.get("title"))
    if not title:
        return None
    artist = result.get("primary_artist") if isinstance(result.get("primary_artist"), dict) else {}
    return {
        "id": f"genius:{result.get('id')}",
        "title": title,
        "artist": _clean(artist.get("name")),
        "album": "",
        "duration": None,
        "lyrics": "",
        "synced": False,
        "syncedLyrics": "",
        "instrumental": False,
        "source": "genius",
    }


@lru_cache(maxsize=1)
def _t2s():
    try:
        import opencc

        return opencc.OpenCC("t2s")
    except Exception:  # pragma: no cover - opencc ships in requirements.txt
        return None


def fold_zh(text: Any) -> str:
    """Traditional Chinese folded to simplified (other text unchanged), so
    告白氣球 and 告白气球 compare equal. LRCLIB and YouTube mix the two freely."""
    value = str(text or "")
    converter = _t2s()
    if not converter or not value:
        return value
    try:
        return converter.convert(value)
    except Exception:  # pragma: no cover
        return value


def _song_key(song: dict[str, Any]) -> str:
    title = "".join(fold_zh(song.get("title", "")).casefold().split())
    artist = "".join(fold_zh(song.get("artist", "")).casefold().split())
    return f"{title}|{artist}"


# ── Timed lyrics: which upload, and how long the song is ─────────────────────
# LRCLIB has many uploads of the same Chinese song, mostly the same timed
# lyrics re-uploaded under whatever duration the uploader's file had (晴天's
# one timing comes as 182, 220, 260, 270, 280 and 316 seconds). The reader
# picks the song's video by that duration, so a wrong one finds the wrong cut
# of the song and the lit line runs ahead or behind. Uploads whose lines fall
# at the same times are grouped; the biggest group's timing wins, and its
# duration is the one most of its uploads agree on, among those that are at
# least as long as the lyrics.

_LRC_TIME_TAG = re.compile(r"\[(\d{1,3}):(\d{1,2})(?:[.:](\d{1,3}))?\]")
_LINE_KEY_STRIP = re.compile(r"[\W_]+", re.UNICODE)
# Two uploads share a timing when their shared lines start this close (median).
SAME_TIMING_SECONDS = 0.6
# Durations this close count as the same.
SAME_DURATION_SECONDS = 2.0


def lrc_line_times(synced: Any) -> list[tuple[float, str]]:
    """'[01:02.35] text' lines -> [(62.35, folded key)], sung lines only."""
    lines: list[tuple[float, str]] = []
    for raw in str(synced or "").splitlines():
        times = []
        pos = 0
        while True:
            match = _LRC_TIME_TAG.match(raw, pos)
            if not match:
                break
            minutes, seconds, fraction = match.groups()
            fraction = fraction or "0"
            times.append(int(minutes) * 60 + int(seconds) + int(fraction) / (10 ** len(fraction)))
            pos = match.end()
        key = _LINE_KEY_STRIP.sub("", fold_zh(raw[pos:]).casefold())
        if not key:
            continue
        lines.extend((time_, key) for time_ in times)
    return sorted(lines)


def _first_times(lines: list[tuple[float, str]]) -> dict[str, float]:
    first: dict[str, float] = {}
    for time_, key in lines:
        first.setdefault(key, time_)
    return first


def same_timing(a: list[tuple[float, str]], b: list[tuple[float, str]]) -> bool:
    """True when most lines the two share start at (about) the same time."""
    first_a, first_b = _first_times(a), _first_times(b)
    shared = first_a.keys() & first_b.keys()
    if not shared or len(shared) * 2 < min(len(first_a), len(first_b)):
        return False
    return statistics.median(abs(first_a[key] - first_b[key]) for key in shared) <= SAME_TIMING_SECONDS


def consensus_duration(durations: list[Any], min_length: float) -> float | None:
    """The duration most uploads agree on (within a couple of seconds), among
    those at least ``min_length`` long; None when no upload is plausible."""
    plausible = sorted(
        float(d) for d in durations
        if isinstance(d, (int, float)) and d >= min_length
    )
    if not plausible:
        return None
    middle = statistics.median(plausible)

    def near(value: float) -> list[float]:
        return [d for d in plausible if abs(d - value) <= SAME_DURATION_SECONDS]

    best = max(plausible, key=lambda value: (len(near(value)), -abs(value - middle)))
    return round(statistics.median(near(best)), 2)


def pick_timed_upload(uploads: list[dict[str, Any]]) -> dict[str, Any]:
    """One song's uploads (search order) -> the one to use, with a duration
    that fits its timing. Uploads without timed lyrics are only a fallback."""
    timed = [(song, lrc_line_times(song.get("syncedLyrics"))) for song in uploads]
    timed = [(song, lines) for song, lines in timed if lines]
    if not timed:
        return uploads[0]
    groups: list[list[tuple[dict[str, Any], list[tuple[float, str]]]]] = []
    for entry in timed:
        for group in groups:
            if same_timing(group[0][1], entry[1]):
                group.append(entry)
                break
        else:
            groups.append([entry])
    # Biggest group; on a tie, the one search ranked first (groups keep order).
    group = max(groups, key=len)
    song, lines = group[0]
    last_line = lines[-1][0]
    duration = consensus_duration([member.get("duration") for member, _ in group], last_line + 1)
    return {**song, "duration": duration}


def consolidate_timed_uploads(songs: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Search results -> one per song (title + artist, scripts folded), each
    the upload with the most agreed-on timing, in first-appearance order."""
    groups: dict[str, list[dict[str, Any]]] = {}
    for song in songs or []:
        if not song:
            continue
        groups.setdefault(_song_key(song), []).append(song)
    return [pick_timed_upload(group) for group in groups.values()]


def merge_song_results(*groups: list[dict[str, Any]], limit: int = SONG_SEARCH_MAX_RESULTS) -> list[dict[str, Any]]:
    """Concatenate result groups in order, dropping repeats of the same
    title + artist (the first occurrence wins, so a group with lyrics should
    come first) and anything instrumental or without lyrics, up to ``limit``."""
    seen: set[str] = set()
    merged: list[dict[str, Any]] = []
    for group in groups:
        for song in group or []:
            if not song or song.get("instrumental") or not song.get("lyrics"):
                continue
            key = _song_key(song)
            if key in seen:
                continue
            seen.add(key)
            merged.append(song)
            if len(merged) >= limit:
                return merged
    return merged


# ── Matching what the reader typed ───────────────────────────────────────────

_NON_WORD = re.compile(r"[\W_]+", re.UNICODE)
_CJK = re.compile(r"[\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uac00-\ud7af]")
# A line of lyrics is at least this long once spaces and punctuation are gone.
LYRIC_QUERY_MIN_CHARS = 6
# A typed line still counts as found when this close to a stretch of the
# lyrics (a word misremembered or misspelled), once it is long enough for
# that to mean something.
LYRIC_FUZZY_MIN_CHARS = 10
LYRIC_FUZZY_RATIO = 0.8
# How many songs a lyric source may name for one query; each costs an LRCLIB call.
LYRIC_CANDIDATES_MAX = 4


def compact_text(text: Any) -> str:
    """Width, case, Chinese script, spaces and punctuation folded away, so
    "Through the Night!" and "through the night" (and 晴天 / 晴天) compare equal."""
    value = unicodedata.normalize("NFKC", str(text or ""))
    return _NON_WORD.sub("", fold_zh(value).casefold())


def looks_like_lyric(query: Any) -> bool:
    """True when a query reads like a line of lyrics rather than a name: three
    or more words, or a run of six-plus CJK characters without spaces (Chinese
    and Japanese lines have none). Two words ("봄날 BTS") stay a name."""
    text = " ".join(str(query or "").split())
    compact = compact_text(text)
    if len(compact) < LYRIC_QUERY_MIN_CHARS:
        return False
    if len(text.split()) >= 3:
        return True
    return len(_CJK.findall(text)) >= LYRIC_QUERY_MIN_CHARS and " " not in text


def lyric_match(lyrics: Any, query: Any) -> str | None:
    """The line of ``lyrics`` the typed ``query`` was found in, or None.

    The query is matched with spaces and punctuation folded away (a line typed
    across a line break still matches), exactly or, when it is long enough,
    nearly (``LYRIC_FUZZY_RATIO`` of a stretch of the same length)."""
    needle = compact_text(query)
    if len(needle) < LYRIC_QUERY_MIN_CHARS:
        return None
    lines = [line.strip() for line in str(lyrics or "").splitlines() if line.strip()]
    if not lines:
        return None
    # Each compact character → the line it came from, to report the line.
    haystack_chars: list[str] = []
    owner: list[int] = []
    for index, line in enumerate(lines):
        for char in compact_text(line):
            haystack_chars.append(char)
            owner.append(index)
    haystack = "".join(haystack_chars)
    start = haystack.find(needle)
    if start < 0 and len(needle) >= LYRIC_FUZZY_MIN_CHARS:
        best_ratio, best_start = 0.0, -1
        window = len(needle)
        step = max(1, window // 4)
        for offset in range(0, max(1, len(haystack) - window + 1), step):
            ratio = SequenceMatcher(None, needle, haystack[offset:offset + window], autojunk=False).ratio()
            if ratio > best_ratio:
                best_ratio, best_start = ratio, offset
        # Refine around the best coarse window, one character at a time.
        for offset in range(max(0, best_start - step), min(len(haystack) - window, best_start + step) + 1):
            ratio = SequenceMatcher(None, needle, haystack[offset:offset + window], autojunk=False).ratio()
            if ratio > best_ratio:
                best_ratio, best_start = ratio, offset
        if best_ratio >= LYRIC_FUZZY_RATIO:
            # Report the line where the typed text lines up, not where the
            # window happens to begin.
            window_text = haystack[best_start:best_start + window]
            block = SequenceMatcher(None, needle, window_text, autojunk=False).find_longest_match(
                0, len(needle), 0, len(window_text)
            )
            start = min(len(haystack) - 1, max(0, best_start + block.b - block.a))
    if start < 0:
        return None
    return lines[owner[start]]


def _strip_brackets(title: str) -> str:
    """'이 밤을 빌려 말해요 (바른연애 길잡이 X 10CM)' -> '이 밤을 빌려 말해요'."""
    stripped = re.sub(r"[(\[（【「『<].*?[)\]）】」』>]", " ", title)
    return " ".join(stripped.split()) or title


# Match strengths, strongest first. Equal strengths keep the provider's order.
MATCH_TITLE = 5          # the query is the title (or title + artist)
MATCH_LYRIC = 4          # the query is a line of the lyrics
MATCH_TITLE_PART = 3     # the query is part of the title, or the title part of it
MATCH_ARTIST = 2         # the query names the artist
MATCH_OTHER = 1          # the provider matched something else (album, …)


def match_strength(song: dict[str, Any], query: Any) -> int:
    q = compact_text(query)
    title = compact_text(song.get("title"))
    core = compact_text(_strip_brackets(str(song.get("title") or "")))
    artist = compact_text(song.get("artist"))
    if not q:
        return MATCH_OTHER
    titles = {t for t in (title, core) if t}
    if q in titles or any(q in (t + artist, artist + t) for t in titles if artist):
        return MATCH_TITLE
    if song.get("matchedLine"):
        return MATCH_LYRIC
    if any(len(t) >= 2 and (q in t or t in q) for t in titles):
        return MATCH_TITLE_PART
    if artist and (q in artist or artist in q):
        return MATCH_ARTIST
    return MATCH_OTHER


def mark_lyric_matches(songs: list[dict[str, Any]], query: Any) -> list[dict[str, Any]]:
    """Each song with ``matchedLine`` set when the query is a line of its lyrics."""
    marked = []
    for song in songs or []:
        if not song:
            continue
        line = lyric_match(song.get("lyrics"), query)
        marked.append({**song, "matchedLine": line} if line else song)
    return marked


def has_strong_match(songs: list[dict[str, Any]], query: Any) -> bool:
    """True when some result is the song by name or by a line of its lyrics,
    so there is no need to ask a lyric source."""
    return any(match_strength(song, query) >= MATCH_LYRIC for song in songs or [] if song)


def rank_song_results(songs: list[dict[str, Any]], query: Any, limit: int = SONG_SEARCH_MAX_RESULTS) -> list[dict[str, Any]]:
    """Merged results -> strongest match first (stable within a strength),
    repeats of one title + artist folded (the first, i.e. the best-ranked
    provider's, wins), instrumentals and lyric-less songs dropped."""
    usable = [song for song in songs or [] if song and not song.get("instrumental") and song.get("lyrics")]
    ordered = sorted(enumerate(usable), key=lambda pair: (-match_strength(pair[1], query), pair[0]))
    return merge_song_results([song for _, song in ordered], limit=limit)


# ── Lyric source: Claude names songs a line comes from ───────────────────────

LYRIC_IDENTIFY_SCHEMA = {
    "type": "object",
    "properties": {
        "songs": {
            "type": "array",
            "items": {
                "type": "object",
                "properties": {"title": {"type": "string"}, "artist": {"type": "string"}},
                "required": ["title", "artist"],
                "additionalProperties": False,
            },
        }
    },
    "required": ["songs"],
    "additionalProperties": False,
}

LYRIC_IDENTIFY_SYSTEM = (
    "You identify songs from a line of their lyrics. The user message is a line "
    "someone remembers from a song, possibly slightly misremembered. Reply with up "
    f"to {LYRIC_CANDIDATES_MAX} songs whose lyrics contain that line, most likely "
    "first. Give each song's title and main artist exactly as on the original "
    "release, in the original script (Korean in Hangul, Chinese in Chinese "
    "characters). Only name songs you are confident contain the line; reply with "
    "an empty list when you don't know."
)


def lyric_identify_request(query: str) -> dict[str, Any]:
    return {
        "system": LYRIC_IDENTIFY_SYSTEM,
        "messages": [{"role": "user", "content": query}],
        "max_tokens": 300,
        "output_format": {"type": "json_schema", "schema": LYRIC_IDENTIFY_SCHEMA},
    }


def parse_lyric_candidates(text: Any) -> list[dict[str, str]]:
    """Claude's structured answer -> [{title, artist}], de-duplicated; [] when unreadable."""
    try:
        songs = json.loads(str(text or "")).get("songs")
    except (ValueError, AttributeError):
        return []
    candidates: list[dict[str, str]] = []
    seen: set[str] = set()
    for item in songs if isinstance(songs, list) else []:
        if not isinstance(item, dict):
            continue
        title, artist = _clean(item.get("title")), _clean(item.get("artist"))
        key = f"{compact_text(title)}|{compact_text(artist)}"
        if not title or key in seen:
            continue
        seen.add(key)
        candidates.append({"title": title, "artist": artist})
    return candidates[:LYRIC_CANDIDATES_MAX]


def verified_lyric_results(candidate_uploads: list[list[dict[str, Any]]], query: Any) -> list[dict[str, Any]]:
    """For each named song, its LRCLIB uploads -> the consolidated song, kept
    only when the typed line is in its lyrics (with ``matchedLine`` set)."""
    verified: list[dict[str, Any]] = []
    for uploads in candidate_uploads:
        for song in consolidate_timed_uploads(uploads or []):
            line = lyric_match(song.get("lyrics"), query)
            if line and not song.get("instrumental"):
                verified.append({**song, "matchedLine": line})
                break
    return verified


class SongSearchCache:
    """Tiny in-memory TTL cache keyed by the normalized query, so repeated
    keystrokes and users asking for the same song do not hit LRCLIB's rate limit."""

    def __init__(self, ttl_seconds: float = SONG_SEARCH_CACHE_TTL_SECONDS, max_entries: int = SONG_SEARCH_CACHE_MAX_ENTRIES):
        self.ttl_seconds = ttl_seconds
        self.max_entries = max_entries
        self._entries: dict[str, tuple[float, list[dict[str, Any]]]] = {}

    def get(self, key: str, now: float | None = None) -> list[dict[str, Any]] | None:
        current = time.monotonic() if now is None else now
        entry = self._entries.get(key)
        if entry is None:
            return None
        stored_at, value = entry
        if current - stored_at > self.ttl_seconds:
            self._entries.pop(key, None)
            return None
        return value

    def put(self, key: str, value: list[dict[str, Any]], now: float | None = None) -> None:
        current = time.monotonic() if now is None else now
        if len(self._entries) >= self.max_entries:
            oldest = min(self._entries.items(), key=lambda item: item[1][0])[0]
            self._entries.pop(oldest, None)
        self._entries[key] = (current, value)
