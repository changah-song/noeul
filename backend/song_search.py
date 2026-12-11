"""Song suggestions for the song editor.

Two sources, both queried by the ``/songs/search/`` endpoint in main.py:

- LRCLIB (https://lrclib.net): free, no key, crowd-sourced lyrics with good
  Korean / Chinese coverage. Its search matches track name, artist and album —
  not lines of lyrics — and it rate-limits sharply, so results are cached here
  for a while and the client debounces typing.
- Genius (optional, ``GENIUS_ACCESS_TOKEN``): its search also matches lines of
  lyrics. It never returns lyrics text, so each Genius hit is completed with
  LRCLIB's lyrics for that title + artist.

The functions here are pure (they take the raw provider payloads); the HTTP
calls live in main.py so they can share its client and limits.
"""
from __future__ import annotations

import re
import statistics
import time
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
