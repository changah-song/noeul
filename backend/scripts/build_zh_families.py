"""Add word families to the bundled zh_characters.db.

The reader's word panel shows a Chinese word's characters, each with the words
that share it, and inside a character its meaning part and sound part (情 = 忄
heart + 青 qīng). This adds what that needs, from data already in the repo:

1. `zh_words` and `zh_word_characters`: graded (HSK) words and other common
   ones, with reading, a short meaning and `difficulty` (0 easiest, 1 hardest,
   the scale the app's P(known) uses). Indexed by simplified and traditional
   characters.
2. `zh_readings`: a character's readings, each with its own short meaning (行 is
   xíng "to walk" but háng "row"). The most common reading comes first.
3. Columns on `zh_characters`: `meaning_part`, `meaning_part_name`,
   `sound_part`, `story` (a way to remember a character with no sound part),
   `difficulty` (that of the easiest word written with it) and `scripts` (1
   simplified, 2 traditional, 3 both), from the words written with it.

Meanings come from CC-CEDICT through zh_senses.py, like the dictionary panel's.

Usage (repeatable; needs pypinyin):
    venv/bin/python scripts/build_zh_families.py [--db PATH]
"""
import argparse
import hashlib
import json
import re
import sqlite3
import sys
import unicodedata
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path

from pypinyin import Style, pinyin
from pypinyin.contrib.tone_convert import to_finals, to_initials

BACKEND = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(BACKEND))
from zh_senses import (  # noqa: E402
    is_reference_sense, is_register_tagged_sense, normalize_reading, rank_zh_entries, short_gloss, split_senses,
)

DATA = BACKEND.parent / "frontend/assets/data"
MAX_RANK = 7
# Ungraded words this common (zipf) are worth showing, after every graded one.
MIN_UNGRADED_ZIPF = 3.5
UNGRADED_DIFFICULTY = 0.97
CJK = re.compile(r"[\u3400-\u9fff\uf900-\ufaff\U00020000-\U0003134f]")
SOUND_NOTE = re.compile(r"(\S)\s*(?:also\s+)?provides the pronunciation")
SOUND_CLAUSE = re.compile(r"[;,]?\s*(?:and\s+)?\S\s*(?:also\s+)?provides the pronunciation[^;]*")


def common_reading(text: str) -> str:
    return " ".join(group[0] for group in pinyin(text, style=Style.TONE, errors="ignore"))


def load_entries() -> dict[str, list[dict]]:
    conn = sqlite3.connect(f"file:{BACKEND / 'zh_dict.db'}?mode=ro", uri=True)
    entries = defaultdict(list)
    for simplified, traditional, reading, definition in conn.execute(
        "SELECT simplified, traditional, pinyin, definition FROM zh_dictionary ORDER BY frequency_rank, id"
    ):
        entry = {"simplified": simplified, "traditional": traditional, "pinyin": reading or "", "definition": definition}
        for key in {simplified, traditional}:
            entries[key].append(entry)
    conn.close()
    return entries


def gloss(entry: dict) -> str | None:
    """The first two meanings: 心里 is "chest; heart", not only "chest"."""
    senses = [sense for sense in split_senses(entry["definition"]) if not is_reference_sense(sense)]
    senses = [sense for sense in senses if not is_register_tagged_sense(sense)] or senses
    meanings = []
    for sense in senses:
        # 打 opens with a note on grammar, "(a semantically light verb ...)".
        if sense.startswith("CL:") or "semantically light" in sense:
            continue
        meaning = short_gloss(sense, proper_name=entry["pinyin"][:1].isupper())
        if meaning and not meaning.endswith("…") and meaning not in meanings:
            meanings.append(meaning)
        if len(meanings) == 2:
            break
    return "; ".join(meanings) or (short_gloss(entry["definition"]) if senses else None)


def without_tones(text: str) -> str:
    return "".join(char for char in unicodedata.normalize("NFD", text.lower()) if char not in "\u0300\u0301\u0304\u030c")


def is_neutral_form(reading: str, other: str) -> bool:
    last, other_last = reading.split()[-1:], other.split()[-1:]
    return (reading.split()[:-1] == other.split()[:-1] and last != other_last
            and without_tones(other) == without_tones(reading)
            and unicodedata.normalize("NFD", last[0]) == without_tones(last[0]))


def build_words(entries: dict[str, list[dict]]) -> list[tuple]:
    conn = sqlite3.connect(f"file:{BACKEND / 'proficiency_levels.db'}?mode=ro", uri=True)
    ranks = dict(conn.execute("SELECT simplified, MIN(level_rank) FROM chinese_hsk GROUP BY 1"))
    zipf = dict(conn.execute("SELECT term, zipf FROM word_features WHERE language = 'zh' AND zipf IS NOT NULL"))
    conn.close()
    words = []
    for word in sorted(set(ranks) | {term for term, value in zipf.items() if value >= MIN_UNGRADED_ZIPF}):
        if not all(CJK.match(char) for char in word) or word not in entries:
            continue
        candidates = [entry for entry in entries[word] if entry["simplified"] == word]
        if not candidates:
            continue
        best = rank_zh_entries(candidates, preferred_reading=normalize_reading(common_reading(word)))[0]
        # 东西 dōng xī is "east and west"; the word people learn is dōng xi "thing".
        # Its last syllable losing its tone marks the everyday one of such pairs.
        for entry in candidates if word in ranks else []:
            if entry is not best and gloss(entry) and is_neutral_form(entry["pinyin"], best["pinyin"]):
                best = entry
                break
        meaning = gloss(best)
        # Names (陈 Chén, 北京) are no help in learning a character, unless graded.
        if not meaning or (word not in ranks and best["pinyin"][:1].isupper()):
            continue
        # A whole level shares one difficulty in the app; the more common word
        # of two goes first, by less than a level's step.
        commonness = min(zipf.get(word, 0), 8) / 8
        base = (ranks[word] - 1) / (MAX_RANK - 1) * 0.95 if word in ranks else UNGRADED_DIFFICULTY
        words.append((word, best["traditional"], best["pinyin"], meaning, round(base + (1 - commonness) * 0.02, 4)))
    return words


def build_readings(entries: dict[str, list[dict]], characters: set[str]) -> list[tuple]:
    readings = []
    for character in sorted(characters):
        ranked = rank_zh_entries(
            entries.get(character, []), preferred_reading=normalize_reading(common_reading(character))
        ) if character in entries else []
        seen = set()
        for entry in ranked:
            key = normalize_reading(entry["pinyin"])
            meaning = gloss(entry)
            if meaning and key not in seen:
                seen.add(key)
                readings.append((character, len(seen) - 1, entry["pinyin"], meaning))
    return readings


def sound_keys(character: str) -> tuple[set[str], set[str]]:
    """The initials and the rhymes of a character's readings: shēng and xīng rhyme, yuè and yǒu do not."""
    initials, rhymes = set(), set()
    for syllable in pinyin(character, style=Style.NORMAL, heteronym=True, errors="ignore")[0]:
        initial, final = to_initials(syllable), to_finals(syllable)
        # Pinyin writes two vowels as i: rì and sì do not rhyme with tì.
        if final == "i" and initial in {"zh", "ch", "sh", "r", "z", "c", "s"}:
            final = "ih"
        rhyme = {"in": "en", "un": "en", "uen": "en", "vn": "en", "ing": "eng", "iou": "ou", "uei": "ei"}.get(final, final)
        initials.add(initial)
        rhymes.add(rhyme[1:] if len(rhyme) > 1 and rhyme[0] in "iuv" and rhyme != "ih" else rhyme)
    return initials - {""}, rhymes


def sounds_alike(character: str, part: str, radical: str | None) -> bool:
    """Whether a sound part still tells how the character is read. The source also names parts that
    never did (月 in 有, 宀 in 實) and ones that no longer do (者 in 都): neither helps a reader."""
    try:
        (initials, rhymes), (part_initials, part_rhymes) = sound_keys(character), sound_keys(part)
    except IndexError:
        return False  # A stroke or a piece with no reading.
    return bool(rhymes & part_rhymes) or (part != radical and bool(initials & part_initials))


def character_parts(row: dict, radical_names: dict[str, str]) -> tuple:
    """(meaning part, its name, sound part, story) of one character."""
    hint = re.sub(r"\s+", " ", unicodedata.normalize("NFKC", row["hint"] or "").strip()) or None
    meaning_part, sound_part, name, story = row["semantic"] or None, row["phonetic"] or None, None, None
    if sound_part and not sounds_alike(row["character"], sound_part, row["radical"]):
        sound_part = None
    if row["etymology_type"] == "pictophonetic":
        if hint and not CJK.search(hint) and len(hint) <= 24:
            name = hint
    else:
        story = hint
        note = SOUND_NOTE.search(hint or "")
        if note and CJK.match(note.group(1)) and sounds_alike(row["character"], note.group(1), row["radical"]):
            # "A decisive 夬 will 忄; 夬 also provides the pronunciation"
            sound_part, radical = note.group(1), row["radical"]
            if radical and radical != sound_part and radical in hint:
                meaning_part, story = radical, None
        elif story:
            story = SOUND_CLAUSE.sub("", story).strip(" ;,") or None
    if story and len(story.split()) < 3:
        story = None  # 心 "A heart" says nothing new.
    if meaning_part:
        name = name or radical_names.get(meaning_part)
    return meaning_part, name, sound_part, story


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--db", type=Path, default=DATA / "zh_characters.db")
    db = parser.parse_args().db

    entries = load_entries()
    words = build_words(entries)
    conn = sqlite3.connect(db)
    conn.row_factory = sqlite3.Row
    columns = {row["name"] for row in conn.execute("PRAGMA table_info(zh_characters)")}
    for name, kind in (("meaning_part", "TEXT"), ("meaning_part_name", "TEXT"), ("sound_part", "TEXT"),
                       ("story", "TEXT"), ("difficulty", "REAL"), ("scripts", "INTEGER")):
        if name not in columns:
            conn.execute(f"ALTER TABLE zh_characters ADD COLUMN {name} {kind}")
    conn.executescript("""
        DROP TABLE IF EXISTS zh_words;
        DROP TABLE IF EXISTS zh_word_characters;
        DROP TABLE IF EXISTS zh_readings;
        CREATE TABLE zh_words (id INTEGER PRIMARY KEY, word TEXT NOT NULL, traditional TEXT NOT NULL,
          pinyin TEXT, definition TEXT NOT NULL, difficulty REAL NOT NULL);
        CREATE TABLE zh_word_characters (character TEXT NOT NULL, word_id INTEGER NOT NULL,
          PRIMARY KEY (character, word_id)) WITHOUT ROWID;
        CREATE TABLE zh_readings (character TEXT NOT NULL, position INTEGER NOT NULL, pinyin TEXT,
          meaning TEXT NOT NULL, PRIMARY KEY (character, position)) WITHOUT ROWID;
    """)
    conn.executemany("INSERT INTO zh_words VALUES (?, ?, ?, ?, ?, ?)", [(i, *word) for i, word in enumerate(words, 1)])
    links, easiest, scripts = set(), {}, defaultdict(int)
    for word_id, (word, traditional, _, _, difficulty) in enumerate(words, 1):
        for bit, text in ((1, word), (2, traditional)):
            for character in text:
                scripts[character] |= bit
        for character in {*word, *traditional}:
            links.add((character, word_id))
            easiest[character] = min(easiest.get(character, 1), difficulty)
    conn.executemany("INSERT INTO zh_word_characters VALUES (?, ?)", sorted(links))

    rows = conn.execute("SELECT * FROM zh_characters").fetchall()
    radical_names = {
        row["form"]: row["english_name"].split(",")[0].lower()
        for row in conn.execute(
            "SELECT form, english_name FROM kangxi_radical_forms JOIN kangxi_radicals USING (radical_number) "
            "ORDER BY radical_number DESC"
        ) if row["english_name"]
    }
    for row in rows:
        conn.execute(
            "UPDATE zh_characters SET meaning_part = ?, meaning_part_name = ?, sound_part = ?, story = ?, "
            "difficulty = ?, scripts = ? WHERE character = ?",
            (*character_parts(dict(row), radical_names), easiest.get(row["character"]),
             scripts.get(row["character"]), row["character"]),
        )
    sounds = {row[0] for row in conn.execute("SELECT DISTINCT sound_part FROM zh_characters WHERE sound_part <> ''")}
    readings = build_readings(entries, set(easiest) | sounds)
    conn.executemany("INSERT INTO zh_readings VALUES (?, ?, ?, ?)", readings)
    conn.executescript("""
        CREATE INDEX IF NOT EXISTS idx_zh_characters_meaning_part ON zh_characters(meaning_part);
        CREATE INDEX IF NOT EXISTS idx_zh_characters_sound_part ON zh_characters(sound_part);
    """)
    conn.commit()
    conn.execute("VACUUM")
    conn.close()

    if db.resolve() == (DATA / "zh_characters.db").resolve():
        manifest_path = DATA / "zh_characters_manifest.json"
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        digest, size = hashlib.sha256(db.read_bytes()).hexdigest(), db.stat().st_size
        # Phones copy the database again when content_version changes.
        if manifest.get("database_sha256") != digest:
            manifest.update(
                generated_at=datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                content_version=f"{digest}:{size}", database_sha256=digest, database_size_bytes=size,
                families_built_by="backend/scripts/build_zh_families.py",
            )
            manifest["counts"].update(words=len(words), readings=len(readings))
            manifest_path.write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print({"words": len(words), "links": len(links), "readings": len(readings), "graded_characters": len(easiest)})


if __name__ == "__main__":
    main()
