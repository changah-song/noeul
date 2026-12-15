"""Build the scene files that daily adapted episodes are made from.

Fetches chapters of public-domain Chinese classics from Chinese Wikisource
(the original text, not a modern translation, which would be someone's
copyright), drops the poems, converts to simplified characters and splits each
chapter into scenes of about 1,300 characters at paragraph breaks. One scene
becomes one daily episode.

    python scripts/build_classic_episodes.py            # every book in BOOKS
    python scripts/build_classic_episodes.py xiyouji    # one book

Writes data/classics/<book>/scenes.json. names.txt (the story's names, which
the word checker must not count as unknown words) is kept by hand next to it.
"""

from __future__ import annotations

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import opencc  # noqa: E402

import adapted_reading as ar  # noqa: E402

USER_AGENT = "Noeul/1.0 (https://github.com/changah-song/noeul; classic episode builder)"
DATA_DIR = Path(__file__).resolve().parents[1] / "data" / "classics"

BOOKS = {
    "xiyouji": {"page": "西遊記", "chapters": range(1, 13)},
    "sanguo": {"page": "三國演義", "chapters": range(1, 9)},
}


def fetch_raw(title: str) -> str:
    url = "https://zh.wikisource.org/w/index.php?" + urllib.parse.urlencode({"title": title, "action": "raw"})
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        return response.read().decode("utf-8")


def chapter_title(raw: str) -> str:
    novel = re.search(r"\{\{Novel\|[^|]*\|([^|}]*)", raw)
    if novel:  # {{Novel|三國演義|第一回 '''宴桃園豪傑三結義 斬黃巾英雄首立功'''|…}}
        title = novel.group(1).replace("'''", "").replace("　", " ").strip()
        return title.split(" ", 1)[-1].strip()
    for line in raw.splitlines():
        if line.strip().startswith("| section") or line.strip().startswith("|section"):
            value = line.split("=", 1)[1]
            parts = [p.strip() for p in value.replace("<br />", "<br>").split("<br>") if p.strip()]
            return " ".join(parts[1:]) or parts[0]
    return ""


def build(book_id: str) -> None:
    spec = BOOKS[book_id]
    to_simplified = opencc.OpenCC("t2s")
    scenes = []
    for chapter in spec["chapters"]:
        raw = fetch_raw(f"{spec['page']}/第{chapter:03d}回")
        title = to_simplified.convert(chapter_title(raw))
        paragraphs = [to_simplified.convert(p) for p in ar.strip_verse(ar.strip_wiki_markup(raw))]
        parts = ar.split_scenes(paragraphs)
        for index, text in enumerate(parts, start=1):
            scenes.append({
                "id": f"{book_id}-{chapter:03d}-{index}",
                "chapter": chapter,
                "chapter_title": title,
                "part": index,
                "parts": len(parts),
                "text": text,
            })
        print(f"{book_id} {chapter}: {len(parts)} scenes, {sum(len(p) for p in parts)} chars")
        time.sleep(1)
    out = DATA_DIR / book_id
    out.mkdir(parents=True, exist_ok=True)
    (out / "scenes.json").write_text(json.dumps(scenes, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {len(scenes)} scenes to {out / 'scenes.json'}")


if __name__ == "__main__":
    for book in sys.argv[1:] or BOOKS:
        build(book)
