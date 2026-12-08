"""Find a song's YouTube video for the song reader's player.

``/songs/video/`` in main.py calls the YouTube Data API once per title +
artist — search.list (``"<artist> <title>"``, 10 embeddable videos), then
videos.list for their durations — and keeps the answer in cache.db for every
user, so the 10,000-unit daily quota (a search is 100 units) goes a long way.
The functions here are pure (they take the raw API payloads); the HTTP calls
live in main.py.

Which video (``pick_video``), deterministically: the same title, artist,
duration and search results always give the same answer.

1. A video must *be* the song (``match_video``), or nothing plays:
   - the song's title is in the video title — whole words for Latin script,
     with case, width, punctuation and Chinese script folded; a title with a
     bracketed part ("Song (feat. X)") also matches by the part before it;
   - the artist (any of its names: "IU (아이유)" is IU or 아이유) is in the
     video title or the channel name. A song entered without an artist needs
     a fitting duration or an official / "- Topic" channel instead;
   - when the lyrics' duration is known, the video is within 45 s of it;
   - live versions, covers, reactions, remixes and the like are skipped
     unless the song's own title says so; so are non-embeddable videos.
   The one exception to the title rule: a "- Topic" or artist channel upload
   whose duration is within 2 s of the lyrics' (the album audio under the
   song's other-language title: "Spring Day" for 봄날).
2. Among the videos that pass, the closest to the album audio wins
   (``score_video``): a "- Topic" upload, then the artist's own channel or an
   "official audio" / lyric video; a duration within 2 / 6 / 20 s of the
   timed lyrics counts most. Equal scores keep YouTube's order.

Nothing passing means no video: the reader says so and lets the reader paste
a link. Typing gibberish as a title finds nothing instead of a random video.
"""
from __future__ import annotations

import html
import re
import unicodedata
from typing import Any

from song_search import fold_zh

YOUTUBE_SEARCH_URL = "https://www.googleapis.com/youtube/v3/search"
YOUTUBE_VIDEOS_URL = "https://www.googleapis.com/youtube/v3/videos"
YOUTUBE_SEARCH_MAX_RESULTS = 10
# YouTube's daily quota is 10,000 units; a lookup costs 101 (search 100 +
# videos 1). Keep a margin for retries and other uses of the key.
YOUTUBE_DAILY_LOOKUPS = 90
# Per user per day, so one account can't use up the shared allowance.
YOUTUBE_USER_DAILY_LOOKUPS = 20
# Cached answers: a found video for 90 days, "nothing found" for a day.
SONG_VIDEO_FOUND_TTL_DAYS = 90
SONG_VIDEO_MISSING_TTL_DAYS = 1

# Bumped when the rules change, so the app re-asks for videos found by older ones.
VIDEO_RULES_VERSION = 2
# The lyrics' duration and the video's may differ by this much at most (an
# intro or outro); more is another cut of the song.
MAX_DURATION_GAP_SECONDS = 45

_SKIP_WORDS = (
    "live", "cover", "covered", "reaction", "karaoke", "instrumental", "inst", "remix",
    "sped up", "slowed", "nightcore", "8d", "piano", "guitar", "dance practice",
    "concert", "fancam", "teaser", "lesson", "tutorial", "react", "mashup", "1 hour", "loop",
    "직캠", "커버", "라이브", "反应", "翻唱", "现场", "伴奏", "教学",
)
_AUDIO_WORDS = ("official audio", "audio", "lyric", "lyrics", "가사", "歌词")
_OFFICIAL_CHANNEL_WORDS = ("official", "vevo", "공식", "官方")
_DURATION_PATTERN = re.compile(r"^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$")
_NON_WORD = re.compile(r"[\W_]+", re.UNICODE)
_LATIN_WORD = re.compile(r"[a-z0-9]", re.IGNORECASE)
_BRACKETED = re.compile(r"[(\[（【「『<].*?[)\]）】」』>]")
_ARTIST_SPLIT = re.compile(r"\s*(?:[(),/&、，（）\[\]]|\bfeat\.?|\bft\.?|\bwith\b|\s[x×]\s)\s*", re.IGNORECASE)


def _clean(value: Any) -> str:
    return " ".join(str(value or "").split())


def _words(text: Any) -> str:
    """Width, case and Chinese script folded; punctuation to single spaces,
    padded with spaces so " word " finds whole words."""
    value = unicodedata.normalize("NFKC", fold_zh(_clean(text))).casefold()
    return f" {' '.join(_NON_WORD.sub(' ', value).split())} "


def _contains(haystack: str, needle: str) -> bool:
    """``needle`` (from ``_words``) in ``haystack``: whole words when it is
    Latin script, else anywhere (Korean, Chinese and Japanese titles run into
    the surrounding text: 'IU(아이유)_밤편지')."""
    core = needle.strip()
    if not core:
        return False
    if _LATIN_WORD.search(core) and core.isascii():
        return f" {core} " in haystack
    return core.replace(" ", "") in haystack.replace(" ", "")


def title_forms(title: Any) -> list[str]:
    """The title as given and without its bracketed parts, as ``_words``."""
    full = _words(title)
    core = _words(_BRACKETED.sub(" ", _clean(title)))
    return [form for form in dict.fromkeys((full, core)) if form.strip()]


def artist_names(artist: Any) -> list[str]:
    """'IU (아이유)' -> [' iu ', ' 아이유 ']; 'A feat. B' -> both."""
    names = [_words(part) for part in _ARTIST_SPLIT.split(_clean(artist))]
    return [name for name in dict.fromkeys(names) if len(name.strip()) >= 2 or (name.strip() and not name.strip().isascii())]


def song_video_key(title: Any, artist: Any) -> str:
    """Cache key: title + artist, case and spacing folded. Empty without a title."""
    clean_title = _clean(title).casefold()
    if not clean_title:
        return ""
    return f"{clean_title}|{_clean(artist).casefold()}"[:300]


def song_video_query(title: Any, artist: Any) -> str:
    return " ".join(part for part in (_clean(artist), _clean(title)) if part)[:200]


def parse_iso_duration(value: Any) -> float | None:
    """'PT3M45S' -> 225.0; None when it isn't an ISO 8601 duration."""
    match = _DURATION_PATTERN.match(str(value or ""))
    if not match or not any(match.groups()):
        return None
    days, hours, minutes, seconds = (int(part or 0) for part in match.groups())
    return float(((days * 24 + hours) * 60 + minutes) * 60 + seconds)


def _any_word(text: str, words: tuple[str, ...]) -> bool:
    return any(_contains(text, _words(word)) for word in words)


def _channel_core(channel: str) -> str:
    """' iu topic ' -> ' iu '; ' 이지금 iu official ' -> ' 이지금 iu '."""
    core = channel
    for suffix in (" topic ", " official ", " vevo "):
        if core.endswith(suffix):
            core = core[: -len(suffix) + 1]
    return core


def match_video(candidate: dict[str, Any], title: str, artist: str, duration: float | None) -> dict[str, Any] | None:
    """How a video matches the song — {title, artist, topic, official,
    duration_gap} — or None when it isn't the song (see the module notes)."""
    if not candidate.get("embeddable", True):
        return None
    video_title = _words(candidate.get("title"))
    channel_raw = _clean(candidate.get("channel"))
    channel = _words(channel_raw)
    titles = title_forms(title)
    if not titles:
        return None
    if _any_word(video_title, _SKIP_WORDS) and not any(_any_word(form, _SKIP_WORDS) for form in titles):
        return None

    gap = None
    video_duration = candidate.get("duration")
    if duration and video_duration:
        gap = abs(float(video_duration) - float(duration))
        if gap > MAX_DURATION_GAP_SECONDS:
            return None

    names = artist_names(artist)
    artist_in_title = any(_contains(video_title, name) for name in names)
    artist_channel = any(_contains(_channel_core(channel), name) for name in names)
    topic = channel_raw.casefold().endswith(" - topic")
    official = topic or artist_channel or _any_word(channel, _OFFICIAL_CHANNEL_WORDS)
    title_match = any(_contains(video_title, form) for form in titles)

    if names and not (artist_in_title or artist_channel):
        return None
    if not title_match:
        # The album audio under the song's other-language title.
        if not (names and (topic or artist_channel) and gap is not None and gap <= 2):
            return None
    if not names and not (official or (gap is not None and gap <= 6)):
        return None
    return {
        "title": title_match,
        "artist": bool(names),
        "topic": topic,
        "official": official,
        "audio": _any_word(video_title, _AUDIO_WORDS),
        "duration_gap": gap,
    }


def score_video(candidate: dict[str, Any], title: str, artist: str, duration: float | None) -> float | None:
    """Higher is closer to the album audio; None when the video isn't the song."""
    match = match_video(candidate, title, artist, duration)
    if match is None:
        return None
    score = 0.0
    if match["topic"]:
        score += 4
    elif match["official"]:
        score += 2
    if match["audio"]:
        score += 1
    gap = match["duration_gap"]
    if gap is not None:
        if gap <= 2:
            score += 5
        elif gap <= 6:
            score += 3
        elif gap <= 20:
            score += 1
        else:
            score -= 2
    return score


def candidates_from_payloads(search_payload: Any, videos_payload: Any) -> list[dict[str, Any]]:
    """search.list + videos.list responses -> [{id, title, channel, duration, embeddable}]."""
    details: dict[str, dict[str, Any]] = {}
    for item in (videos_payload or {}).get("items") or []:
        if not isinstance(item, dict) or not item.get("id"):
            continue
        content = item.get("contentDetails") or {}
        status = item.get("status") or {}
        details[item["id"]] = {
            "duration": parse_iso_duration(content.get("duration")),
            "embeddable": status.get("embeddable", True) is not False,
        }
    candidates = []
    for item in (search_payload or {}).get("items") or []:
        if not isinstance(item, dict):
            continue
        video_id = (item.get("id") or {}).get("videoId")
        snippet = item.get("snippet") or {}
        if not video_id:
            continue
        extra = details.get(video_id, {})
        candidates.append({
            "id": video_id,
            "title": html.unescape(_clean(snippet.get("title"))),
            "channel": html.unescape(_clean(snippet.get("channelTitle"))),
            "duration": extra.get("duration"),
            "embeddable": extra.get("embeddable", True),
        })
    return candidates


def pick_video(candidates: list[dict[str, Any]], title: str, artist: str, duration: float | None) -> dict[str, Any] | None:
    """The best video that is the song, as {id, title, channel, duration,
    rules}, or None when none is. Ties keep YouTube's order."""
    best = None
    best_score = None
    for candidate in candidates:
        score = score_video(candidate, title, artist, duration)
        if score is not None and (best_score is None or score > best_score):
            best, best_score = candidate, score
    if best is None:
        return None
    return {**{key: best.get(key) for key in ("id", "title", "channel", "duration")}, "rules": VIDEO_RULES_VERSION}


def still_matches(video: Any, title: str, artist: str, duration: float | None) -> bool:
    """A cached video (found under older, looser rules) checked against the
    current ones; it carries the title, channel and duration it was found with."""
    if not isinstance(video, dict) or not video.get("id"):
        return False
    return match_video({**video, "embeddable": True}, title, artist, duration) is not None
