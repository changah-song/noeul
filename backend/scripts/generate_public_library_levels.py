#!/usr/bin/env python3
"""Book levels (with band distributions) for the remote public library.

The bundled Korean and Chinese books get theirs from
generate_catalog_levels.py. English books live in Supabase (table
public_library, bucket public-library), so this downloads each EPUB, runs its
main content (epub_story.py: no cover, contents, preface, "Suggestions to
Teachers", word list or licence) through the same pipeline chapter
preprocessing uses (the English tokenizer and CEFR levels from
proficiency_levels.db) and scores it with score_vocabulary_level. The app uses
the distribution to place every book in a reading-ease group for the reader
(frontend/services/bookEase.js).

The same pass writes where each book's main content starts and ends
(library-story.generated.json): the reader opens a new book there and counts
its percentage over it (frontend/services/storyRange.js).

Run from the backend venv (spaCy required), with the app's public Supabase
settings in the environment (the anon key reads the public table and bucket):

    EXPO_PUBLIC_SUPABASE_URL=... EXPO_PUBLIC_SUPABASE_ANON_KEY=... \\
        python scripts/generate_public_library_levels.py

Output: frontend/assets/data/public-domain/library-levels.generated.json and
library-story.generated.json, both keyed by public_library.id. Pass --force
to redo every book (needed after a change to epub_story.py).
"""

from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent
DATA_DIR = REPO_ROOT / "frontend" / "assets" / "data" / "public-domain"
OUTPUT_PATH = Path(os.environ.get("LIBRARY_LEVELS_OUT") or DATA_DIR / "library-levels.generated.json")
STORY_PATH = Path(os.environ.get("LIBRARY_STORY_OUT") or DATA_DIR / "library-story.generated.json")
BUCKET = "public-library"
# spaCy handles at most 1M characters at a time; books go through in chunks.
CHUNK_CHARS = 200_000
# Levels set by hand where the vocabulary estimate misplaces a short picture
# book: (level, rank, why). The estimate is kept as estimated_level.
LEVEL_OVERRIDES = {
    # The House That Jack Built: two dozen distinct words, a few of them old
    # (malt, forlorn, shorn), put a cumulative nursery rhyme at C2.
    "6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0018": ("B1", 3, "a repetitive nursery rhyme; a few old words"),
    # The Little Red Hen: a longer retelling of a very simple tale (B2).
    "6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0004": ("B1", 3, "a longer retelling of a simple folk tale"),
}

sys.path.insert(0, str(BACKEND_DIR))
sys.path.insert(0, str(Path(__file__).resolve().parent))

import main  # noqa: E402
import epub_story  # noqa: E402


def fetch(url: str, key: str) -> bytes:
    request = urllib.request.Request(url, headers={"apikey": key, "Authorization": f"Bearer {key}"})
    with urllib.request.urlopen(request, timeout=120) as response:
        return response.read()


def book_level(text: str) -> dict:
    stems: list[str] = []
    seen: set[str] = set()
    pos_by_stem: dict[str, str] = {}
    for start in range(0, len(text), CHUNK_CHARS):
        chunk_stems, _surfaces, chunk_pos = main.extract_en_lookup_tokens(text[start:start + CHUNK_CHARS])
        for stem in chunk_stems:
            if stem not in seen:
                seen.add(stem)
                stems.append(stem)
        pos_by_stem.update(chunk_pos)
    # Names aren't vocabulary: leave them out entirely, like the reader does.
    stems = [stem for stem in stems if pos_by_stem.get(stem) != "name" and not stem[:1].isupper()]
    levels = main.lookup_english_cefr_levels(stems, pos_by_stem)
    entries = [levels.get(stem) or {} for stem in stems]
    return main.score_vocabulary_level("en", entries, sample_size=max(len(entries), 1))


def main_cli() -> int:
    url = os.environ.get("EXPO_PUBLIC_SUPABASE_URL", "").rstrip("/")
    key = os.environ.get("EXPO_PUBLIC_SUPABASE_ANON_KEY", "")
    if not url or not key:
        raise SystemExit("EXPO_PUBLIC_SUPABASE_URL and EXPO_PUBLIC_SUPABASE_ANON_KEY must be set")
    rows = json.loads(fetch(f"{url}/rest/v1/public_library?select=id,title,storage_path,target_language", key))
    # Books already leveled are kept; the file is saved after every book, so
    # an interrupted run picks up where it stopped. --force redoes them all.
    force = "--force" in sys.argv
    levels: dict[str, dict] = {}
    stories: dict[str, dict] = {}
    if OUTPUT_PATH.exists() and not force:
        levels = json.loads(OUTPUT_PATH.read_text(encoding="utf-8"))
    if STORY_PATH.exists() and not force:
        stories = json.loads(STORY_PATH.read_text(encoding="utf-8"))
    ids = {row["id"] for row in rows}
    levels = {book_id: payload for book_id, payload in levels.items() if book_id in ids}
    stories = {book_id: payload for book_id, payload in stories.items() if book_id in ids}
    failed: list[str] = []
    for row in rows:
        path = (row.get("storage_path") or "").lstrip("/")
        if not path.lower().endswith(".epub"):
            print(f"[skip] {row.get('title')}: not an EPUB")
            continue
        language = (row.get("target_language") or "").split("-")[0].lower()
        if language != "en":
            print(f"[skip] {row.get('title')}: {language} is leveled by generate_catalog_levels.py")
            continue
        if row["id"] in levels and row["id"] in stories:
            continue
        try:
            data = fetch(f"{url}/storage/v1/object/public/{BUCKET}/{urllib.parse.quote(path)}", key)
        except urllib.error.HTTPError as error:
            # The app can't download it either; report it rather than stop.
            print(f"[fail] {row.get('title')}: download failed (HTTP {error.code}) for {path}")
            failed.append(row.get("title") or path)
            continue
        book = epub_story.read_epub(data)
        bounds = epub_story.story_bounds(book)
        stories[row["id"]] = {"title": row.get("title"), **epub_story.bounds_payload(book, bounds)}
        save(STORY_PATH, stories)
        if row["id"] not in levels:
            payload = book_level(epub_story.story_text(book, bounds))
            payload["title"] = row.get("title")
            levels[row["id"]] = payload
            save(OUTPUT_PATH, levels)
        payload = levels[row["id"]]
        start = stories[row["id"]]["start"]
        print(f"[ok] {row.get('title')}: {payload['level']}, {payload['matched_count']}/{payload['sample_size']} "
              f"matched, distribution {[(item['rank'], item['count']) for item in payload['distribution']]}; "
              f"story starts {start['fraction']:.0%} into {start['href'].rsplit('/', 1)[-1]} at {start['text']!r}")
    for book_id, (level, rank, why) in LEVEL_OVERRIDES.items():
        payload = levels.get(book_id)
        if payload is None:
            continue
        payload.setdefault("estimated_level", payload["level"])
        payload.update(level=level, level_rank=rank, proficiency_level=level, proficiency_rank=rank,
                       note=f"Level set by hand ({why}); estimated from vocabulary as {payload['estimated_level']}.")
    empty = sorted(levels[book]["title"] for book in levels if not levels[book].get("matched_count"))
    if empty:
        raise SystemExit("No words matched for: " + ", ".join(empty) + " (is spaCy installed?)")
    save(OUTPUT_PATH, levels)
    save(STORY_PATH, stories)
    print(f"\nwrote {len(levels)} book levels -> {OUTPUT_PATH}")
    print(f"wrote {len(stories)} story bounds -> {STORY_PATH}")
    if failed:
        print("could not download: " + ", ".join(failed))
    return 0


def save(path: Path, payload: dict[str, dict]) -> None:
    path.write_text(json.dumps(payload, ensure_ascii=False, indent=2, sort_keys=True) + "\n", encoding="utf-8")


if __name__ == "__main__":
    sys.exit(main_cli())
