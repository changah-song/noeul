"""Correct the English hanja meanings in the bundled hanja.db and add word levels.

Why: `hanja_characters.hun_english` was machine-translated from the Korean gloss
(훈) without the character, so Korean homonyms came out wrong: 山 (메) "rice
husk", 病 (병) "bottle", 用 (쓸) "sweep". The other languages were translated
from that English, so they are wrong in the same way.

What it does, in order:
1. Characters stored as CJK compatibility forms (金 U+F90A) become the ordinary
   ones, so a lookup of 金, 不 or 車 finds them.
2. Characters that words use but the table lacks are added (MISSING).
3. Meanings in data/hanja_meanings.tsv (written by hand, every character found
   in three or more words) replace the English.
4. Other characters are checked against zh_characters.db: an English meaning
   that shares no word with the Chinese dictionary's is replaced by that
   dictionary's first senses.
5. Where the English changed, the other languages' meanings are cleared. The app
   then translates the new English (services/contentTranslation.js).
6. hanja_words gets `difficulty` (0 easiest, 1 hardest), the scale the app's
   P(known) uses, from korean_nikl_vocab. That table is keyed by spelling, so
   among words spelled alike (감상 感想, 感傷) only the one with the easiest grade
   gets it; the others, and ungraded words, get a value from their own grade.

Usage (from the repo root; safe to run again):
    python3 backend/scripts/fix_hanja_meanings.py
"""

from __future__ import annotations

import json
import re
import sqlite3
import unicodedata
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HANJA_DB = ROOT / "frontend/assets/data/hanja.db"
MANIFEST = ROOT / "frontend/assets/data/hanja_manifest.json"
ZH_DB = ROOT / "frontend/assets/data/zh_characters.db"
LEVELS_DB = ROOT / "backend/proficiency_levels.db"
MEANINGS = ROOT / "backend/data/hanja_meanings.tsv"

OTHER_LANGUAGES = ("fr", "es", "zh", "ar", "mn", "vi", "th", "id", "ru")
GRADE_ORDER = {"초급": 0, "중급": 1, "고급": 2}
GRADE_DIFFICULTY = {"초급": 0.06, "중급": 0.35, "고급": 0.75}
# character, reading, Korean gloss. English comes from the meanings file or step 4.
MISSING = (
    ("絕", "절", "끊을"), ("奬", "장", "장려할"), ("琤", "쟁", "옥소리"), ("頉", "탈", "탈날"),
    ("蹸", "린", "짓밟을"), ("躙", "린", "짓밟을"), ("堙", "인", "막을"), ("椄", "접", "접붙일"),
    ("姊", "자", "손위누이"), ("妒", "투", "샘낼"), ("溷", "혼", "흐릴"), ("熙", "희", "빛날"),
    ("媽", "마", "어미"), ("骼", "격", "뼈"), ("辮", "변", "땋을"), ("蠍", "갈", "전갈"),
    ("臙", "연", "연지"), ("堗", "돌", "굴뚝"), ("柢", "저", "뿌리"), ("鶻", "골", "송골매"),
    ("鰱", "련", "연어"), ("柹", "시", "감"), ("笋", "순", "죽순"), ("顰", "빈", "찡그릴"),
)
STOP = {"to", "a", "an", "the", "of", "be", "or", "and", "in", "on", "for", "with", "by", "is", "as", "used"}


def words(text: str | None) -> set[str]:
    return {w[:5] for w in re.findall(r"[a-z]+", (text or "").lower())} - STOP


def short_sense(definition: str) -> str:
    """The first one or two senses of a dictionary definition, without "to"."""
    text = re.sub(r"\([^)]*\)", "", definition.replace("\xa0", " "))
    senses = []
    for part in re.split(r"[;,]", text):
        part = re.sub(r"^(to|a|an|the)\s+", "", part.strip())
        if part and len(part) <= 24 and part not in senses:
            senses.append(part)
    return ", ".join(senses[:2])


def load_meanings() -> dict[tuple[str, str], str]:
    out = {}
    for line in MEANINGS.read_text(encoding="utf-8").splitlines():
        if line and not line.startswith("#"):
            character, reading, meaning = line.split("\t")
            out[(character, reading)] = meaning
    return out


def normalize_characters(conn: sqlite3.Connection) -> int:
    changed = 0
    for table in ("hanja_characters", "hanja_word_characters"):
        for (character,) in conn.execute(f"SELECT DISTINCT character FROM {table}").fetchall():
            plain = unicodedata.normalize("NFC", character)
            if plain != character:
                changed += conn.execute(
                    f"UPDATE OR IGNORE {table} SET character = ? WHERE character = ?", (plain, character)
                ).rowcount
                conn.execute(f"DELETE FROM {table} WHERE character = ?", (character,))
    return changed


def fix_meanings(conn: sqlite3.Connection, zh: dict[str, str]) -> dict[str, int]:
    meanings = load_meanings()
    counts = {"by_hand": 0, "from_dictionary": 0, "added": 0}
    for character, reading, gloss in MISSING:
        counts["added"] += conn.execute(
            "INSERT INTO hanja_characters (character, eum, hun_korean) SELECT ?, ?, ? "
            "WHERE NOT EXISTS (SELECT 1 FROM hanja_characters WHERE character = ?)",
            (character, reading, gloss, character),
        ).rowcount
    clear = ", ".join(f"hun_{language} = NULL" for language in OTHER_LANGUAGES)
    # "획(劃)", "획[畫]": the bracket names another way to write the character.
    for rowid, eum in conn.execute("SELECT rowid, eum FROM hanja_characters WHERE length(eum) > 1").fetchall():
        conn.execute("UPDATE hanja_characters SET eum = ? WHERE rowid = ?", (eum[0], rowid))
    rows = conn.execute("SELECT rowid, character, eum, hun_english FROM hanja_characters").fetchall()
    for rowid, character, reading, english in rows:
        new = meanings.get((character, reading)) or meanings.get((character, ""))
        source = "by_hand"
        if new is None and character in zh and not words(english) & words(zh[character]):
            new, source = short_sense(zh[character]) or None, "from_dictionary"
        if new and new != english:
            conn.execute(f"UPDATE hanja_characters SET hun_english = ?, {clear} WHERE rowid = ?", (new, rowid))
            counts[source] += 1
    return counts


def add_word_difficulty(conn: sqlite3.Connection, percentiles: dict[str, float]) -> int:
    if "difficulty" not in {row[1] for row in conn.execute("PRAGMA table_info(hanja_words)")}:
        conn.execute("ALTER TABLE hanja_words ADD COLUMN difficulty REAL")
    easiest: dict[str, int] = {}
    rows = conn.execute("SELECT id, hangul, word_grade FROM hanja_words").fetchall()
    for _, hangul, grade in rows:
        easiest[hangul] = min(easiest.get(hangul, 9), GRADE_ORDER.get(grade, 3))
    for word_id, hangul, grade in rows:
        lead = GRADE_ORDER.get(grade, 3) == easiest[hangul]
        value = percentiles.get(hangul) if lead else None
        if value is None:
            value = GRADE_DIFFICULTY.get(grade, 0.95)
        conn.execute("UPDATE hanja_words SET difficulty = ? WHERE id = ?", (round(value, 4), word_id))
    return len(rows)


def main() -> None:
    zh_conn = sqlite3.connect(f"file:{ZH_DB}?mode=ro", uri=True)
    zh = dict(zh_conn.execute("SELECT character, definition FROM zh_characters WHERE coalesce(definition, '') <> ''"))
    level_conn = sqlite3.connect(f"file:{LEVELS_DB}?mode=ro", uri=True)
    percentiles = dict(level_conn.execute("SELECT term, difficulty_percentile FROM korean_nikl_vocab"))

    conn = sqlite3.connect(HANJA_DB)
    with conn:
        normalized = normalize_characters(conn)
        counts = fix_meanings(conn, zh)
        graded = add_word_difficulty(conn, percentiles)
    conn.execute("VACUUM")
    characters = conn.execute("SELECT count(*) FROM hanja_characters").fetchone()[0]
    links = conn.execute("SELECT count(*) FROM hanja_word_characters").fetchone()[0]
    conn.close()

    # generated_at is the version devices compare: a new one makes them re-copy.
    manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    manifest["generated_at"] = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    manifest["counts"].update(characters=characters, word_characters=links)
    manifest["db_file_size_bytes"] = HANJA_DB.stat().st_size
    manifest["meanings_fixed_by"] = "backend/scripts/fix_hanja_meanings.py"
    MANIFEST.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print({"normalized": normalized, **counts, "words_graded": graded})


if __name__ == "__main__":
    main()
