"""Build the scene files that daily adapted episodes are made from.

Each book is the original text, which is in the public domain (a modern edition
or translation would be someone's copyright): Chinese and Korean novels from
Wikisource, English ones from Project Gutenberg. A chapter is split into scenes
at paragraph breaks, and one scene becomes one daily episode. Nothing is added:
the verse of the Chinese novels is dropped, traditional characters become
simplified ones, and early Korean spelling is written in today's letters
(ᄒᆞᆫ -> 한), word for word.

    python scripts/build_classic_episodes.py             # every book in BOOKS
    python scripts/build_classic_episodes.py xiyouji     # one book
    python scripts/build_classic_episodes.py --cache DIR # keep the pages there

Writes data/classics/<book>/scenes.json. An episode's id is its chapter and part,
so covers.json still fits when chapters are added. names.txt (the story's names,
which the word checker must not count as unknown words) is kept by hand next to it.
"""

from __future__ import annotations

import json
import re
import sys
import time
import unicodedata
import urllib.parse
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import adapted_reading as ar  # noqa: E402

USER_AGENT = "Noeul/1.0 (https://github.com/changah-song/noeul; classic episode builder)"
DATA_DIR = Path(__file__).resolve().parents[1] / "data" / "classics"

# How long a scene is, in characters: (about, never more than).
SCENE_SIZE = {"zh": (1300, 2000), "ko": (1150, 1700), "en": (3300, 4700)}

BOOKS = {
    "xiyouji": {"language": "zh", "page": "西遊記/第{:03d}回", "chapters": range(1, 101)},
    "sanguo": {"language": "zh", "page": "三國演義/第{:03d}回", "chapters": range(1, 121)},
    "shuihu": {"language": "zh", "page": "水滸傳 (100回本)/第{:03d}回", "chapters": range(1, 101)},
    "honggildong": {"language": "ko", "page": "홍길동전 (36장 완판본)"},
    "simcheong": {"language": "ko", "page": "심청전"},
    "guunmong": {"language": "ko", "page": "구운몽"},
    "alice": {"language": "en", "gutenberg": 11},
    "holmes": {"language": "en", "gutenberg": 1661},
    "treasure": {"language": "en", "gutenberg": 120},
}

CACHE: Path | None = None


def fetch(url: str, name: str) -> str:
    cached = CACHE / (re.sub(r"[^\w() -]", "_", name) + ".txt") if CACHE else None
    if cached and cached.exists():
        return cached.read_text(encoding="utf-8")
    request = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(request, timeout=30) as response:
        text = response.read().decode("utf-8-sig")
    time.sleep(1)
    if cached:
        cached.parent.mkdir(parents=True, exist_ok=True)
        cached.write_text(text, encoding="utf-8")
    return text


def wikisource(language: str, title: str) -> str:
    query = urllib.parse.urlencode({"title": title, "action": "raw"})
    return fetch(f"https://{language}.wikisource.org/w/index.php?{query}", title)


# ------------------------------------------------------------------ Chinese ---

def chapter_title(raw: str) -> str:
    novel = re.search(r"\{\{Novel\|[^|]*\|([^|}]*)", raw)
    if novel:  # {{Novel|三國演義|第一回 '''宴桃園豪傑三結義 斬黃巾英雄首立功'''|…}}
        title = novel.group(1).replace("'''", "").replace("　", " ").strip()
        return title.split(" ", 1)[-1].strip()
    for line in raw.splitlines():
        if line.strip().startswith("| section") or line.strip().startswith("|section"):
            value = line.split("=", 1)[1]
            parts = [p.strip() for p in value.replace("<br />", "<br>").split("<br>") if p.strip()]
            title = " ".join(parts[1:]) or parts[0]
            return re.sub(r"^第[^回]{1,6}回[\s　]*", "", title).replace("　", " ")
    return ""


def _variant(match: re.Match) -> str:
    """-{面}- and -{zh-hans:征;zh-hant:徵}-: a character kept from conversion."""
    return match.group(1).split(";")[0].split(":")[-1]


def chinese_chapters(spec: dict):
    import opencc

    to_simplified = opencc.OpenCC("t2s")
    for chapter in spec["chapters"]:
        raw = wikisource("zh", spec["page"].format(chapter))
        raw = re.sub(r"-\{(.*?)\}-", _variant, re.sub(r"\{\{[另参參]\|([^|}]*)\|[^}]*\}\}", r"\1", raw))
        raw = re.sub(r"\[\[(?:File|Image|文件|檔案|圖像):.*?\]\]|\{\{CJK-New-Char[^}]*\}\}", "", raw, flags=re.M | re.I)
        title = chapter_title(raw)
        # A page's own header, whose lines name its parts: "| notes = …".
        raw = re.sub(r"^\s*\|?\s*(?:[a-z_]+|1)\s*=.*$", "", raw, flags=re.M)
        raw = re.sub(r"^\[\[[a-z-]{2,6}:.*\]\]\s*$", "", raw, flags=re.M)  # the page in other languages
        paragraphs = [to_simplified.convert(p) for p in ar.strip_verse(ar.strip_wiki_markup(raw))]
        # After "find out in the next chapter" come the editor's own remarks.
        paragraphs = [p for p in paragraphs if not re.match(r"(?:.{0,30}、)?李(?:贽|卓吾|秃翁|秃老|载贽|和尚|生)曰|(?:秃翁|卓吾|卓老|卓翁|卓吾老子|李卓老)曰", p)]
        paragraphs = [re.sub(r"(下回分[解觧][。」]*).+$", r"\1", p) for p in paragraphs]
        end = next((at for at, p in enumerate(paragraphs) if re.search("下回分[解觧]", p) and at > len(paragraphs) * 0.6), None)
        yield chapter, to_simplified.convert(title), paragraphs[: end + 1] if end is not None else paragraphs


# ------------------------------------------------------------------- Korean ---

_OLD_INITIALS = {"ᄭ": "ᄁ", "ᄯ": "ᄄ", "ᄲ": "ᄈ", "ᄶ": "ᄍ", "ᄠ": "ᄄ", "ᄡ": "ᄊ", "ᄧ": "ᄍ", "ᄢ": "ᄁ", "ᄦ": "ᄍ", "ᅀ": "ᄋ", "ᅌ": "ᄋ"}
_OLD_VOWELS = {"ᆞ": "ᅡ", "ᆡ": "ᅢ", "ᆢ": "ᅡ"}
_OLD_FINALS = {"ᇰ": "ᆼ", "ᇫ": "ᆺ", "ᇹ": ""}


def modern_letters(text: str) -> str:
    """Early Korean spelling in letters a phone can show: ᄒᆞᆫ -> 한, ᄯᅡᆼ -> 땅."""
    table = str.maketrans({**_OLD_INITIALS, **_OLD_VOWELS, **_OLD_FINALS})
    return unicodedata.normalize("NFC", unicodedata.normalize("NFD", text).translate(table))


def korean_chapters(spec: dict):
    raw = wikisource("ko", spec["page"])
    # Where a page sets a modern version beside the old text, only the old text.
    raw = re.sub(r"<div[^>]*float:\s*right.*?</div>", "", raw, flags=re.S)
    raw = re.sub(r"=+\s*라이선스\s*=+.*", "", raw, flags=re.S)
    raw = re.sub(r"\{\{[^{}]*(?:\{\{[^{}]*\}\}[^{}]*)*\}\}", "", raw, flags=re.S)
    volumes = re.split(r"^=+\s*([상중하]권)\s*=+\s*$", raw, flags=re.M)
    parts = list(zip(volumes[1::2], volumes[2::2])) or [("", raw)]
    for number, (name, body) in enumerate(parts, start=1):
        body = re.sub(r"^=.*=\s*$", "", body, flags=re.M)
        body = modern_letters(ar.strip_wiki_markup(re.sub(r"\[\[(?:파일|File|분류):.*?\]\]", "", body)))
        body = re.sub(r"\([^()]*[㐀-鿿][^()]*\)|&nbsp;|[◑|<]|pb n='\w+'>", "", body)
        # The printer's line at the end, and the title at the head of a volume.
        body = re.sub(r"^(?:孟春|임술맹추|정미중화|심쳥젼 ?상하?권? ?종|구운몽종).*$|^(?:심쳥젼권지|구운몽 [샹하]$).*$", "", body, flags=re.M)
        yield number, name, joined_lines(body)


def joined_lines(text: str) -> list[str]:
    """Paragraphs, with a sentence the printed line cut in two put back together."""
    out: list[str] = []
    for line in (" ".join(part.split()) for part in text.split("\n")):
        if not line:
            continue
        if out and not re.search(r"[라다요냐오지소][.,]?$|[.!?”\"’']$", out[-1]):
            out[-1] += " " + line
        else:
            out.append(line)
    return out


# ------------------------------------------------------------------ English ---

_CHAPTER = {
    11: r"^CHAPTER ([IVXLC]+)\.\n(.+)$",
    1661: r"^([IVXLC]+)\. ([A-Z][A-Z ’'\-]+)$",
    120: r"^([IVXLC]+)\n(.+)$",
}


def headline(title: str) -> str:
    """Down the Rabbit-Hole, whatever capitals the book set it in."""
    words = title.strip().title().replace("’S", "’s").split()
    small = {"A", "An", "And", "At", "By", "From", "In", "Of", "On", "The", "To", "With"}
    return " ".join(w.lower() if at and w in small else w for at, w in enumerate(words))


def english_chapters(spec: dict):
    number = spec["gutenberg"]
    raw = fetch(f"https://www.gutenberg.org/cache/epub/{number}/pg{number}.txt", str(number)).replace("\r\n", "\n")
    body = raw.split("*** START OF", 1)[1].split("\n", 1)[1].split("*** END OF", 1)[0]
    found = list(re.finditer(_CHAPTER[number], body, flags=re.M))
    for chapter, match in enumerate(found, start=1):
        end = found[chapter].start() if chapter < len(found) else len(body)
        text = re.sub(r"\[Illustration[^\]]*\]", "", body[match.end():end]).replace("_", "")
        paragraphs = [" ".join(p.split()) for p in re.split(r"\n\s*\n", text)]
        yield chapter, headline(match.group(2)), [
            p for p in paragraphs if p and not re.fullmatch(r"[*\s]+|THE END|PART .*|[IVX]+\.?", p)
        ]


CHAPTERS = {"zh": chinese_chapters, "ko": korean_chapters, "en": english_chapters}


def build(book_id: str) -> None:
    spec = BOOKS[book_id]
    target, hard_max = SCENE_SIZE[spec["language"]]
    scenes = []
    for chapter, title, paragraphs in CHAPTERS[spec["language"]](spec):
        parts = ar.split_scenes(paragraphs, target, hard_max)
        for index, text in enumerate(parts, start=1):
            scenes.append({
                "id": f"{book_id}-{chapter:03d}-{index}",
                "chapter": chapter,
                "chapter_title": title,
                "part": index,
                "parts": len(parts),
                "text": text,
            })
        print(f"{book_id} {chapter} {title}: {len(parts)} scenes, {sum(len(p) for p in parts)} chars")
    out = DATA_DIR / book_id
    out.mkdir(parents=True, exist_ok=True)
    (out / "scenes.json").write_text(json.dumps(scenes, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"wrote {len(scenes)} scenes to {out / 'scenes.json'}")


if __name__ == "__main__":
    arguments = sys.argv[1:]
    if "--cache" in arguments:
        at = arguments.index("--cache")
        CACHE = Path(arguments[at + 1])
        del arguments[at:at + 2]
    for book in arguments or BOOKS:
        build(book)
