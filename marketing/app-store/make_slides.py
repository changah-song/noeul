"""Writes slide-<lang>-<n>.html for the App Store screenshots.

Each slide is a 1320x2868 page: a caption over a phone showing a real
simulator screenshot from shots/. Run `python3 make_slides.py && sh render.sh`.
"""
from pathlib import Path

HERE = Path(__file__).parent

# Background, accent and chip colours per slide, taken from the library covers
# on screen (Alice green, Peter Pan blue, Secret Garden orange...).
SLIDES = [
    {
        "key": "hero",
        "bg": "#f4d23a", "accent": "#1f6b3a", "chip": "rgba(27,28,28,0.10)",
        "shot": "alice-glosses.png",
        "ko": {"eyebrow": "읽으면서 배우는 외국어",
               "title": "좋아하는 책으로<br><em>언어를 배우세요</em>",
               "chips": ["English", "한국어", "中文"]},
        "en": {"eyebrow": "LEARN BY READING",
               "title": "Learn a language<br>with <em>real books</em>",
               "chips": ["English", "한국어", "中文"]},
    },
    {
        "key": "tap",
        "bg": "#bfe3c4", "accent": "#1f6b3a",
        "shot": "alice-tap.png",
        "ko": {"eyebrow": "단어 탭",
               "title": "모르는 단어는<br><em>탭 한 번</em>",
               "sub": "뜻과 문장 번역이 바로 나와요. 다시 탭하면 저장."},
        "en": {"eyebrow": "TAP A WORD",
               "title": "Stuck on a word?<br><em>Just tap it</em>",
               "sub": "Its meaning and the sentence's translation, at once. Tap again to save it."},
    },
    {
        "key": "three",
        "bg": "#cfe2ff", "accent": "#1d4ed8",
        "shots": ["ko-reader.png", "alice-glosses.png", "zh-reader.png"],
        "ko": {"eyebrow": "3개 언어",
               "title": "영어 · 한국어 · <em>중국어</em>",
               "sub": "한 앱에서 세 언어를 읽어요. 중국어는 병음도 함께."},
        "en": {"eyebrow": "THREE LANGUAGES",
               "title": "English, Korean<br>and <em>Chinese</em>",
               "sub": "One reader for all three, with pinyin for Chinese."},
    },
    {
        "key": "library",
        "bg": "#ffd9b8", "accent": "#c2410c",
        "shot": "library.png",
        "ko": {"eyebrow": "도서관 · 내 책",
               "title": "무료 고전 도서관,<br><em>내 책</em>도 그대로",
               "sub": "바로 읽을 수 있는 책들, 또는 가진 EPUB · PDF 파일을 불러오세요."},
        "en": {"eyebrow": "LIBRARY · YOUR BOOKS",
               "title": "Free classics,<br>or <em>bring your own</em>",
               "sub": "Start with a book that's already here, or load your own EPUB or PDF."},
    },
    {
        "key": "ai",
        "bg": "#e9d5ff", "accent": "#7e22ce",
        "shot": "alice-ai.png",
        "ko": {"eyebrow": "AI 설명",
               "title": "어려운 문장은<br><em>길게 눌러 AI에게</em>",
               "sub": "문장의 뜻과 문법을 풀어서 설명해 줘요."},
        "en": {"eyebrow": "ASK AI",
               "title": "Hold a sentence,<br><em>ask AI</em>",
               "sub": "What it means and how its grammar works, explained."},
    },
    {
        "key": "learn",
        "bg": "#fbcfe8", "accent": "#be185d",
        "shot": "learn.png",
        "ko": {"eyebrow": "복습",
               "title": "저장한 단어는<br><em>학습</em>에서 복습",
               "sub": "책에서 만난 문장 그대로 다시 만나요."},
        "en": {"eyebrow": "REVIEW",
               "title": "Saved words come<br>back in <em>Learn</em>",
               "sub": "Review them in the sentences you met them in."},
    },
]

PAGE = """<!doctype html>
<html lang="{lang}"><head><meta charset="utf-8"><link rel="stylesheet" href="base.css"></head>
<body style="--bg:{bg};--accent:{accent};{extra}">
<div class="copy">
  <div class="eyebrow">{eyebrow}</div>
  <h1>{title}</h1>
  {sub}
  {chips}
</div>
{phones}
</body></html>
"""


def phone(src, style=""):
    return f'<div class="phone" style="{style}"><img src="shots/{src}"></div>'


def build():
    for index, slide in enumerate(SLIDES, start=1):
        for lang in ("ko", "en"):
            text = slide[lang]
            sub = f'<p class="sub">{text["sub"]}</p>' if text.get("sub") else ""
            chips = ""
            if text.get("chips"):
                chips = '<div class="chips">' + "".join(f'<span class="chip">{c}</span>' for c in text["chips"]) + "</div>"
            if "shots" in slide:
                left, middle, right = slide["shots"]
                phones = (
                    phone(left, "width:640px;height:1391px;left:-40px;top:1240px;transform:rotate(-7deg);")
                    + phone(right, "width:640px;height:1391px;left:720px;top:1240px;transform:rotate(7deg);")
                    + phone(middle, "width:720px;height:1565px;left:300px;top:1080px;z-index:2;")
                )
            else:
                top = 1020 if text.get("chips") or text.get("sub") else 900
                phones = phone(slide["shot"], f"top:{top}px;")
            extra = f'--chip:{slide["chip"]};' if slide.get("chip") else ""
            html = PAGE.format(lang=lang, bg=slide["bg"], accent=slide["accent"], extra=extra,
                               eyebrow=text["eyebrow"], title=text["title"], sub=sub, chips=chips, phones=phones)
            (HERE / f"slide-{lang}-{index}.html").write_text(html, encoding="utf-8")


if __name__ == "__main__":
    build()
