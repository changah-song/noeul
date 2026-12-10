"""Covers for the 18 very easy English books, in the library's shelf style.

The classics' covers are one colour each: a picture tinted to it and a tall,
narrow title and author. The easy books came with their publishers' covers
(African Storybook's template and logo, or a scan of a worn 1900s binding);
these are made the same way as the classics' instead, from a picture inside
each book.

    uv run --no-project --with pillow --with numpy python backend/scripts/make_easy_book_covers.py \\
        <dir with the books unzipped as x-<file name>/> <LeagueGothic_400Regular.ttf>

The EPUBs are in Supabase Storage (public-library/en/...); League Gothic (OFL)
is in the @expo-google-fonts/league-gothic package. Writes 240x360 JPEGs to
frontend/assets/data/public-domain/library-covers/.
"""

import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'frontend/assets/data/public-domain/library-covers')
ID_PREFIX = '6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a'

# Background, the picture's darkest tone, and the lettering.
YELLOW = ('#F6D84A', '#6B5410', '#2D6A2E')
PINK = ('#F4C2CF', '#9E2A4A', '#8A1538')
BLUE = ('#9ED8F6', '#1D5B9C', '#16388F')
LILAC = ('#D3C3F2', '#4E2A8E', '#6C1C7A')
ORANGE = ('#F7B27A', '#8A3D12', '#7A2410')
GREEN = ('#A8DDA0', '#2F6A2A', '#1E5A3A')
TEAL = ('#93D9D0', '#17605A', '#0E4F6B')
RED = ('#F49A8C', '#8E2318', '#7D1020')
SAND = ('#EAD9A8', '#6E5524', '#8A3A12')

# id, unzipped folder, picture, title, authors, colours, how far down the
# picture to crop (0 top .. 1 bottom)
BOOKS = [
    ('0001', 'A Very Tall Man', 'p04.png', 'A Very Tall Man', ['Cornelius', 'Wambi Gulere'], ORANGE, 0.3),
    ('0002', 'Johnny Crows Garden', 'p00.jpg', 'Johnny Crow’s Garden', ['L. Leslie', 'Brooke'], GREEN, 0.5),
    ('0003', 'Millions of Cats', 'p23.jpg', 'Millions of Cats', ['Wanda', 'Gág'], YELLOW, 0.7),
    ('0004', 'The Little Red Hen', 'p01.jpg', 'The Little Red Hen', ['Florence', 'White Williams'], RED, 0.5),
    ('0005', 'The Story of a Fierce Bad Rabbit', 'p00.jpg', 'The Story of a Fierce Bad Rabbit', ['Beatrix', 'Potter'], PINK, 0.6),
    ('0006', 'Tom the Banana Seller', 'p11.png', 'Tom the Banana Seller', ['Humphreys', 'Odunga'], YELLOW, 0.3),
    ('0007', 'My Red Ball', 'p02.png', 'My Red Ball', ['Marion', 'Drew'], RED, 0.5),
    ('0008', 'How Far', 'p07.png', 'How Far?', ['Mercy Chrimon', 'Lawrence Simon'], TEAL, 0.5),
    ('0009', 'Porridge', 'p06.png', 'Porridge', ['Zimbili Dlamini', 'Hlengiwe Zondi'], BLUE, 0.5),
    ('0010', 'Where Is Lulu', 'p00.png', 'Where Is Lulu?', ['Mohale', 'Mashigo'], PINK, 0.4),
    ('0011', 'A House for Mouse', 'p06.png', 'A House for Mouse', ['Michele', 'Fry'], LILAC, 0.5),
    ('0012', 'Who Is Big', 'p00.png', 'Who Is Big?', ['Sara', 'Saunders'], GREEN, 0.5),
    ('0013', 'The Pot That Died', 'p01.png', 'The Pot That Died', ['Peter', 'Kisakye'], SAND, 0.5),
    ('0014', 'Run Rabbit Run', 'p02.png', 'Run Rabbit Run!', ['Phumy', 'Zikode'], ORANGE, 0.4),
    ('0015', 'Who Is the Next Ruler', 'p00.png', 'Who Is the Next Ruler?', ['Athieno Gertrude', 'Owino Ogot'], LILAC, 0.4),
    ('0016', 'Rafikis Style', 'p03.png', 'Rafiki’s Style', ['Louis', 'Greenberg'], BLUE, 0.4),
    ('0017', 'The Story of the Three Little Pigs', 'p01.jpg', 'The Three Little Pigs', ['L. Leslie', 'Brooke'], SAND, 0.5),
    ('0018', 'The House That Jack Built', 'p09.jpg', 'The House That Jack Built', ['Randolph', 'Caldecott'], TEAL, 0.5),
]

W, H = 480, 720  # drawn at twice the size, then halved
MARGIN = 30


def cover_crop(img, w, h, fy):
    scale = max(w / img.width, h / img.height)
    img = img.resize((round(img.width * scale), round(img.height * scale)), Image.LANCZOS)
    x = (img.width - w) // 2
    y = round((img.height - h) * fy)
    return img.crop((x, y, x + w, y + h))


def wrap(draw, text, font, width):
    lines, current = [], ''
    for word in text.split():
        candidate = f'{current} {word}'.strip()
        if current and draw.textlength(candidate, font=font) > width:
            lines.append(current)
            current = word
        else:
            current = candidate
    return lines + [current]


def make(book, images_root, font_path):
    _, folder, picture, title, authors, (bg, ink, lettering), fy = book
    art = Image.open(os.path.join(images_root, f'x-{folder}', 'OEBPS', 'images', picture)).convert('RGB')
    # The picture as a pencil sketch (a colour-dodge of the picture with its
    # own blurred negative), so bright flat colours read as line drawings like
    # the classics' engravings; then in the cover's colour.
    art = art.resize((art.width * 2, art.height * 2), Image.LANCZOS)
    gray = ImageOps.grayscale(art)
    blurred = ImageOps.invert(gray).filter(ImageFilter.GaussianBlur(6))
    g, b = np.asarray(gray, dtype=np.float32), np.asarray(blurred, dtype=np.float32)
    dodge = np.clip(g * 255 / np.maximum(1, 255 - b), 0, 255)
    # A little of the picture's own shading back, so shapes keep their mass.
    shaded = dodge * (0.6 + 0.4 * g / 255)
    sketch = ImageOps.autocontrast(Image.fromarray(shaded.astype(np.uint8)), cutoff=1)
    # Lines a step lighter than the lettering, so the title reads over them.
    line = Image.blend(Image.new('RGB', (1, 1), ink), Image.new('RGB', (1, 1), bg), 0.3).getpixel((0, 0))
    toned = ImageOps.colorize(sketch, black=line, white=bg)

    canvas = Image.new('RGB', (W, H), bg)
    art_h = int(H * 0.78)
    canvas.paste(cover_crop(toned, W, art_h, fy), (0, H - art_h))
    # The picture's top edge fades into the background under the title.
    fade = ImageOps.invert(Image.linear_gradient('L').resize((W, 120)))
    canvas.paste(Image.new('RGB', (W, 120), bg), (0, H - art_h), fade)

    draw = ImageDraw.Draw(canvas)
    # As big as fits in four lines above the author; a hairline stroke in the
    # same colour gives League Gothic a little more weight.
    author_size = 92
    author_top = H - MARGIN - len(authors) * author_size * 0.86 - 8
    size = 156
    while True:
        font = ImageFont.truetype(font_path, size)
        lines = wrap(draw, title, font, W - 2 * MARGIN)
        # Clear of the author's name, with room for the picture between.
        if (len(lines) <= 4 and MARGIN + len(lines) * size * 0.86 < author_top - 150) or size <= 90:
            break
        size -= 6
    y = MARGIN
    for line in lines:
        draw.text((MARGIN, y), line, font=font, fill=lettering, stroke_width=1, stroke_fill=lettering)
        y += size * 0.86

    author_font = ImageFont.truetype(font_path, author_size)
    y = author_top
    for line in authors:
        draw.text((MARGIN, y), line, font=author_font, fill=lettering, stroke_width=1, stroke_fill=lettering)
        y += author_size * 0.86
    return canvas.resize((W // 2, H // 2), Image.LANCZOS)


def main():
    images_root, font_path = sys.argv[1:3]
    for book in BOOKS:
        out = os.path.join(OUT, f'{ID_PREFIX}{book[0]}.jpg')
        make(book, images_root, font_path).save(out, quality=86, optimize=True, progressive=True)
        print(out)


if __name__ == '__main__':
    main()
