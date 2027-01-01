"""Which language a song is sung in, and whether it suits the reader.

The song playing on the phone is offered to a reader only when its lyrics are
in the language they are learning. The title can't say which that is ("Ditto"
is Korean, and one song goes by a Korean and an English name), so it is read
from the lyrics.

LRCLIB's lyrics are crowd-sourced. One song's uploads can be in its own
script, in romanised letters, in another language's version of the same
length, or with a translation under each line. ``choose_upload`` takes the
language most uploads of the right length agree on.

Parts of a song are measured in syllables, which is close to how long each
language is heard. Words would not do: Korean says in one word what English
says in three, so K-pop would count as English.

The functions here are pure (they take songs in ``song_search``'s shape).
"""
from __future__ import annotations

import re
from collections import Counter
from typing import Any

from song_search import _LRC_TIME_TAG

LEARNABLE = ("ko", "zh", "en")

_HANGUL = re.compile(r"[\u3131-\u318e\uac00-\ud7a3]")
_KANA = re.compile(r"[\u3041-\u3096\u30a1-\u30fa]")
_HAN = re.compile(r"[\u3400-\u4dbf\u4e00-\u9fff]")
_LATIN_WORD = re.compile(r"[a-z\u00c0-\u024f\u1e00-\u1eff]+(?:['’][a-z]+)*")
_LATIN_VOWELS = re.compile(r"[aeiouy\u00e0-\u00e6\u00e8-\u00ef\u00f2-\u00f6\u00f8-\u00fd\u1ea0-\u1ef9]+")
_OTHER_LETTER = re.compile(r"[^\W\d_]")

# The small words English can't do without and other languages in Latin letters
# (romanised Korean among them) don't share. Ones also common elsewhere (a, me,
# no, on, he, in, so, do, come) are left out.
_ENGLISH = frozenset(
    "the and you i i'm i'll i've i'd you're you'll you've it it's is are was were been to of for with that this "
    "my your we we're our they them she her his what when where who why how not don't can't won't ain't didn't "
    "have has had does did can could will would should if but from by up down out just like know got get let let's "
    "all there there's then than now never ever some want wanna gonna gotta 'cause because about into through over "
    "back go going make take say see feel love need time way right yeah".split()
)
# Lines in Latin letters with an English small word in them: nearly all of an
# English song, hardly any of another. With this much of them, the lines
# without one ("Oh baby, baby") are English too.
_ENGLISH_LINES = 0.5

# Japanese uses Chinese characters too. With this many of the lines that have
# either also having kana, the song is Japanese, not Chinese with a Japanese
# word in it.
_KANA_LINES = 0.15

# How much of a song must be in the language being learned. Korean and Chinese
# songs borrow English freely and are still worth reading; English hooks don't
# make a Korean song an English one, so English needs half.
ENOUGH = {"ko": 0.25, "zh": 0.25, "en": 0.5}

# The same recording, uploaded with a slightly different length.
SAME_LENGTH_SECONDS = 5.0


def _timed_lines(synced: Any) -> list[tuple[float, str]]:
    """'[01:02.35] text' lines -> [(62.35, text)] by time. Lines with the same
    time stay in the order they were written: the sung one, then what it means."""
    lines = []
    for raw in str(synced or "").splitlines():
        text = _LRC_TIME_TAG.sub("", raw).strip()
        if not text:
            continue
        for minutes, seconds, fraction in _LRC_TIME_TAG.findall(raw):
            lines.append((int(minutes) * 60 + int(seconds) + float(f"0.{fraction or 0}"), text))
    return sorted(lines, key=lambda line: line[0])


def sung_lines(song: dict[str, Any]) -> list[str]:
    """The lines that are sung. A translation shows as a second line with the
    same time, so where that is the habit only the first of each is kept."""
    timed = _timed_lines(song.get("syncedLyrics"))
    first = [text for index, (time, text) in enumerate(timed) if index == 0 or time != timed[index - 1][0]]
    if timed and len(first) <= len(timed) * 0.75:
        return first
    plain = [line.strip() for line in str(song.get("lyrics") or "").splitlines()]
    return [line for line in plain if line] or [text for _, text in timed]


def _syllables(word: str) -> int:
    return max(1, len(_LATIN_VOWELS.findall(word)))


def language_shares(song: dict[str, Any]) -> dict[str, float]:
    """Each language's part of the song, by syllable: ko, zh, ja, en and
    "other", adding up to 1. Empty when there are no words."""
    lines = [line.lower() for line in sung_lines(song)]
    kana_lines = sum(1 for line in lines if _KANA.search(line))
    han_lines = sum(1 for line in lines if _HAN.search(line) and not _KANA.search(line))
    japanese = kana_lines > 0 and kana_lines >= (kana_lines + han_lines) * _KANA_LINES

    count: Counter[str] = Counter()
    english = unsure = 0
    for line in lines:
        count["ko"] += len(_HANGUL.findall(line))
        count["ja"] += len(_KANA.findall(line))
        count["ja" if japanese else "zh"] += len(_HAN.findall(line))
        words = _LATIN_WORD.findall(line)
        size = sum(_syllables(word) for word in words)
        if any(word.replace("’", "'") in _ENGLISH for word in words):
            english += size
        else:
            unsure += size
        rest = _LATIN_WORD.sub("", line)
        count["other"] += sum(
            1 for letter in _OTHER_LETTER.findall(rest)
            if not (_HANGUL.match(letter) or _KANA.match(letter) or _HAN.match(letter))
        )
    if english and english >= (english + unsure) * _ENGLISH_LINES:
        english, unsure = english + unsure, 0
    count["en"] += english
    count["other"] += unsure

    total = sum(count.values())
    return {name: value / total for name, value in count.items() if value} if total else {}


def song_language(shares: dict[str, float]) -> str | None:
    """The language most of the song is in, or None without words."""
    return max(shares, key=shares.get) if shares else None


def suits_reader(shares: dict[str, float], learning: str) -> bool:
    """Whether enough of the song is in the language being learned."""
    return shares.get(learning, 0.0) >= ENOUGH.get(learning, 1.0)


def choose_upload(uploads: list[dict[str, Any]], duration: float | None) -> dict[str, Any] | None:
    """One song's uploads -> the one for the recording that is playing, with
    its ``shares`` and ``language``; None when no lyrics fit its length.

    The language most uploads agree on wins, so a romanised or translated one
    doesn't; then timed lyrics, then the closest length."""
    fitting = []
    for song in uploads or []:
        if not song or song.get("instrumental"):
            continue
        length = song.get("duration")
        gap = abs(length - duration) if duration and length else 0.0
        shares = language_shares(song) if gap <= SAME_LENGTH_SECONDS else {}
        if shares:
            fitting.append((song, gap, shares, song_language(shares)))
    if not fitting:
        return None
    agreed = Counter(language for *_, language in fitting).most_common(1)[0][0]
    song, _, shares, language = min(
        (entry for entry in fitting if entry[3] == agreed),
        key=lambda entry: (not _timed_lines(entry[0].get("syncedLyrics")), entry[1]),
    )
    return {**song, "shares": shares, "language": language}


def reader_match(shares: dict[str, float], learning: str) -> dict[str, str | None]:
    """What to do with the song for this reader:

    - "show": it suits them, so it can be offered right away;
    - "switch": it doesn't, but suits someone learning ``switchTo``;
    - "unsupported": Noeul can't look its words up.
    """
    if suits_reader(shares, learning):
        return {"match": "show", "switchTo": None}
    # English last: a Korean song with a lot of English in it is a Korean song.
    for name in ("ko", "zh", "en"):
        if name != learning and suits_reader(shares, name):
            return {"match": "switch", "switchTo": name}
    return {"match": "unsupported", "switchTo": None}


# What players add to a title: "(feat. SZA)", "[Remastered]", " - 2011 Remaster".
_TITLE_EXTRA = re.compile(r"\s*[(\[][^)\]]*[)\]]|\s+-\s+.*$")
_ARTIST_SPLIT = re.compile(r"\s*(?:,|&|;|\bfeat\.?\s|\bft\.\s)\s*", re.IGNORECASE)


def playing_queries(title: str, artist: str) -> list[dict[str, str]]:
    """LRCLIB searches for the song a player reports, closest first."""
    title = title.strip()
    bare = _TITLE_EXTRA.sub("", title).strip() or title
    first_artist = _ARTIST_SPLIT.split(artist.strip())[0].strip() or artist.strip()
    if not title:
        return []
    queries = [{"track_name": title}, {"track_name": bare}]
    if first_artist:
        queries = [{**query, "artist_name": first_artist} for query in queries]
        queries.append({"q": f"{bare} {first_artist}"})
    return [query for index, query in enumerate(queries) if query not in queries[:index]]


# An artist goes by a name in each script (아이유 / IU), and LRCLIB may only
# know the other one. A song found by title alone is only trusted when the
# artist's name is in another script and the length all but matches: the same
# title in the same script is somebody else's song.
SAME_LENGTH_BY_TITLE_SECONDS = 2.0


def _is_latin(name: str) -> bool:
    return not (_HANGUL.search(name) or _KANA.search(name) or _HAN.search(name))


def same_song_by_title(uploads: list[dict[str, Any]], artist: str, duration: float | None) -> list[dict[str, Any]]:
    """Uploads found by title alone -> those that can be the song playing."""
    if not duration or not artist.strip():
        return []
    return [
        song for song in uploads or []
        if song.get("duration")
        and abs(song["duration"] - duration) <= SAME_LENGTH_BY_TITLE_SECONDS
        and _is_latin(song.get("artist") or "") != _is_latin(artist)
    ]
