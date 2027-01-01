"""Covers for the 23 easy English children's books, in the library's shelf style.

The classics' covers are one old picture in one strong colour under a tall,
narrow title and author. These are made the same way, from a museum picture of
each book's subject (public domain or CC0, named beside each book below).
Nothing on them comes from the books' own covers or illustrations.

    python backend/scripts/make_easy_book_covers.py IMAGES_DIR

Needs Pillow, Google Chrome (it draws the page; set CHROME to its path if it is
not in the usual place on a Mac) and a connection: pictures missing from
IMAGES_DIR are downloaded into it, and the lettering (League Gothic, OFL) comes
from Google Fonts. Writes 480x720 JPEGs to
frontend/assets/data/public-domain/library-covers/.
"""

import html
import os
import pathlib
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.request

from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
OUT = os.path.join(ROOT, 'frontend/assets/data/public-domain/library-covers')
CHROME = os.environ.get('CHROME', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome')

W, H = 240, 360  # laid out at this size, drawn at SCALE times it
SCALE = 2
COLUMNS = 6


def book(library_id, title, author, url, place, levels, light, dark, lettering,
         title_size, author_size, show=None, trim=(0, 0)):
    """One cover.

    place: the picture's width (1 = the cover's), left and top, in cover pixels.
    levels: the greys that become the darkest and the lightest tone.
    show: (a, b, c, d) fades the picture in from a to b and, unless None, out
        from c to d, measured down the cover; the flat colour shows elsewhere.
    trim: percent cut off the picture's left and right edges.
    """
    return dict(locals())


BOOKS = [
    # Henri Guérard, Punchinello on Stilts, c. 1888 (Cleveland, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0001', ['A Very', 'Tall Man'], ['Cornelius', 'Wambi Gulere'],
         'https://openaccess-cdn.clevelandart.org/2006.192/2006.192_web.jpg',
         (0.56, 116, 0), (0.25, 0.6), '#FF9A3D', '#8A1F00', '#8A1F00', 62, 42, trim=(17, 6)),
    # Kawanabe Kyosai, Full Moon with Crow on Plum Branch, 1880s (Cleveland, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0002', ['Johnny', 'Crow’s', 'Garden'], ['L. Leslie', 'Brooke'],
         'https://openaccess-cdn.clevelandart.org/1930.203/1930.203_web.jpg',
         (3.0, -330, 0), (0.15, 0.62), '#3DBE6C', '#06351D', '#FFF03D', 62, 46),
    # Théophile Steinlen, On Cats, 1901 (Cleveland, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0003', ['Millions', 'of Cats'], ['Wanda', 'Gág'],
         'https://openaccess-cdn.clevelandart.org/2016.247/2016.247_web.jpg',
         (3.3, -470, -195), (0.15, 0.86), '#FFD400', '#3B1F00', '#D0021B', 72, 54, show=(168, 176, 322, 332)),
    # Ben Austrian, Hen with Twelve Chicks (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0004', ['The Little', 'Red Hen'], ['Florence', 'White Williams'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/1/15/Ben_Austrian_-_Hen_with_Twelve_Chicks_-_1982.2.1_-_Reading_Public_Museum.jpg/960px-Ben_Austrian_-_Hen_with_Twelve_Chicks_-_1982.2.1_-_Reading_Public_Museum.jpg',
         (2.5, -190, -28), (0.05, 0.55), '#FF5A45', '#5A000C', '#FFF3C9', 64, 42),
    # Hans Hoffmann, Hare, 1500s (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0005', ['The Story', 'of a Fierce', 'Bad Rabbit'], ['Beatrix', 'Potter'],
         'https://upload.wikimedia.org/wikipedia/commons/6/6a/Hase_%28Hans_Hofmann%29.jpg',
         (1.15, 0, -24), (0.1, 0.82), '#FF9CC2', '#7A0F4B', '#FFFFFF', 58, 50),
    # Banana, Pearson Scott Foresman drawing (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0006', ['Tom the', 'Banana', 'Seller'], ['Humphreys', 'Odunga'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/a8/Banana_%28PSF%29.png/960px-Banana_%28PSF%29.png',
         (1.2, 0, 30), (0, 1), '#FFE03A', '#F08A00', '#0B5B33', 62, 46),
    # Pierre-Auguste Renoir, Children Playing Ball, 1900 (Cleveland, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0007', ['My Red', 'Ball'], ['Marion', 'Drew'],
         'https://openaccess-cdn.clevelandart.org/1971.284/1971.284_web.jpg',
         (1.4, -62, -20), (0.38, 0.84), '#FF7D6B', '#A00020', '#FFFFFF', 72, 54),
    # Springbok, American Cyclopaedia (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0008', ['How Far?'], ['Mercy Chrimon', 'Lawrence Simon'],
         'https://upload.wikimedia.org/wikipedia/commons/a/aa/AmCyc_Springbok.jpg',
         (1.3, -62, 96), (0.1, 0.8), '#17AFA2', '#053A44', '#FFF7D6', 72, 42),
    # George Elgar Hicks, A Boy Eating Porridge (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0009', ['Porridge'], ['Zimbili Dlamini', 'Hlengiwe Zondi'],
         'https://upload.wikimedia.org/wikipedia/commons/0/0c/George_Elgar_Hicks_%281824-1914%29_-_A_Boy_Eating_Porridge_-_SOPAG-881_-_Atkinson_Art_Gallery_and_Library.jpg',
         (1.5, -62, -30), (0.05, 0.7), '#6DB9FF', '#0B2C7A', '#FFE23D', 74, 42),
    # Pierre-Auguste Renoir, Romaine Lacaux, 1864 (Cleveland, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0010', ['Where Is', 'Lulu?'], ['Mohale', 'Mashigo'],
         'https://openaccess-cdn.clevelandart.org/1942.1065/1942.1065_web.jpg',
         (1.65, -30, 0), (0.08, 0.8), '#FF8FB8', '#7B0A4E', '#FFFFFF', 70, 50),
    # Mouse, Pearson Scott Foresman drawing (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0011', ['A House', 'for Mouse'], ['Michele', 'Fry'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/d/d6/Mouse_%28PSF%29.png/960px-Mouse_%28PSF%29.png',
         (1.3, -48, 116), (0, 1), '#C9A6FF', '#6A35C9', '#3B137F', 66, 54),
    # Ant, Pearson Scott Foresman drawing (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0012', ['Who Is', 'Big?'], ['Sara', 'Saunders'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4e/Ant_%28PSF%29.png/960px-Ant_%28PSF%29.png',
         (1.1, 46, 52), (0, 1), '#8EDB4F', '#0D4A24', '#D81B60', 72, 52),
    # Jean-Siméon Chardin, still life with a copper cauldron (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0013', ['The Pot', 'That Died'], ['Peter', 'Kisakye'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/3/32/Chardin%2C_Jean-Sim%C3%A9on_-_Nature_morte_au_chaudron_de_cuivre_-_J_19_-_Mus%C3%A9e_Cognacq-Jay.jpg/960px-Chardin%2C_Jean-Sim%C3%A9on_-_Nature_morte_au_chaudron_de_cuivre_-_J_19_-_Mus%C3%A9e_Cognacq-Jay.jpg',
         (2.2, -130, 0), (0.05, 0.6), '#F0B040', '#4A1A00', '#FFFFFF', 68, 52),
    # Bowl depicting a running hare (The Met, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0014', ['Run', 'Rabbit', 'Run!'], ['Phumy', 'Zikode'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/c/c1/Bowl_Depicting_a_Running_Hare_MET_DP160314.jpg/960px-Bowl_Depicting_a_Running_Hare_MET_DP160314.jpg',
         (2.35, -142, -62), (0.42, 0.82), '#FF8A1F', '#8F1600', '#FFF6C2', 68, 52),
    # George Stubbs, A Sleeping Leopard, 1791 (Cleveland, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0015', ['Who Is', 'the Next', 'Ruler?'], ['Athieno Gertrude', 'Owino Ogot'],
         'https://openaccess-cdn.clevelandart.org/1980.90/1980.90_web.jpg',
         (2.4, -75, 0), (0.08, 0.6), '#A98BFF', '#26085E', '#FFE84A', 64, 40),
    # Zebra, Rijksmuseum RP-T-1914-17-192 (Commons, public domain)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0016', ['Rafiki’s', 'Style'], ['Louis', 'Greenberg'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/4/4b/Equus_quagga_burchelli_%28Zebra%29%2C_RP-T-1914-17-192.jpg/960px-Equus_quagga_burchelli_%28Zebra%29%2C_RP-T-1914-17-192.jpg',
         (2.5, -122, 22), (0.15, 0.85), '#35B6FF', '#05246B', '#FFFFFF', 72, 50, show=(110, 125, 340, 350)),
    # William Nicholson, The Learned Pig, 1899 (Cleveland, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0017', ['The Three', 'Little Pigs'], ['L. Leslie', 'Brooke'],
         'https://openaccess-cdn.clevelandart.org/2010.639/2010.639_web.jpg',
         (1.3, -36, 92), (0.12, 0.52), '#FFB3C7', '#DB3E7C', '#6E0B36', 62, 48, show=(118, 120, None, None)),
    # Paulus Potter, The cow lying down near a tree, 1640-54 (Cleveland, CC0)
    book('6a1f0c2e-3b51-4c8e-9e1a-1e2b7d0a0018', ['The House', 'That Jack', 'Built'], ['Randolph', 'Caldecott'],
         'https://openaccess-cdn.clevelandart.org/1974.9/1974.9_web.jpg',
         (2.1, -75, 36), (0.08, 0.62), '#2CC4B2', '#044A46', '#FFF03D', 62, 48, show=(44, 80, None, None)),
    # Francisco de Goya, Woman Reading to Two Children, 1824-25 (Cleveland, CC0)
    book('2d0049fc-a65c-436f-9876-45894fc88dfc', ['Brooks’s', 'Readers:', 'First Year'], ['Stratton', 'D. Brooks'],
         'https://openaccess-cdn.clevelandart.org/1998.171/1998.171_web.jpg',
         (3.4, -240, -86), (0.1, 0.8), '#5C98FF', '#071C66', '#FFFFFF', 62, 48),
    # Hans Hoffmann, Hare, c. 1585-90 (Commons, public domain)
    book('2ea64ae3-c4c3-4ed3-bed6-42b7e0961895', ['The Tale', 'of Peter', 'Rabbit'], ['Beatrix', 'Potter'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f5/Hans_Hoffmann_-_Hase_%28ca._1585-90%29.jpg/960px-Hans_Hoffmann_-_Hase_%28ca._1585-90%29.jpg',
         (1.65, -85, -6), (0.12, 0.72), '#5CC8FF', '#0A2F66', '#FFFFFF', 64, 50),
    # Henri Guérard, The Rabbits, 1893 (Cleveland, CC0)
    book('32664538-146e-4b17-a259-0bf796d92736', ['The Tale of', 'Benjamin', 'Bunny'], ['Beatrix', 'Potter'],
         'https://openaccess-cdn.clevelandart.org/1992.243/1992.243_web.jpg',
         (1.3, -36, -22), (0.15, 0.85), '#FFB52E', '#8A2A00', '#FFFFFF', 60, 50),
    # Duck, Pearson Scott Foresman drawing (Commons, public domain)
    book('9ac26bf1-76e0-4e2d-a954-072a318c6000', ['The Tale of', 'Jemima', 'Puddle-Duck'], ['Beatrix', 'Potter'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/56/Duck_%28PSF%29.png/960px-Duck_%28PSF%29.png',
         (1.12, -6, 158), (0, 1), '#B7E4FF', '#2F74E0', '#0C2F86', 56, 46),
    # John Macallan Swan, Study of an Elephant (Cleveland, CC0)
    book('76f8ec37-c69c-4272-95da-9e16d75aaad7', ['Jataka', 'Tales'], ['Ellen C.', 'Babbitt'],
         'https://openaccess-cdn.clevelandart.org/1929.554/1929.554_web.jpg',
         (2.1, -90, -8), (0.1, 0.62), '#F2A516', '#4A1500', '#FFFFFF', 72, 52),
]


def fetch(images_dir, item):
    ext = item['url'].rsplit('.', 1)[1]
    path = os.path.join(images_dir, f"{item['library_id']}.{ext}")
    if not os.path.exists(path):
        request = urllib.request.Request(item['url'], headers={'User-Agent': 'cover-search/1.0'})
        for wait in (0, 5, 15):
            time.sleep(wait)
            try:
                with urllib.request.urlopen(request, timeout=30) as response:
                    data = response.read()
                break
            except urllib.error.HTTPError as error:
                if error.code != 429 or wait == 15:
                    raise
        with open(path, 'wb') as f:
            f.write(data)
    Image.open(path).verify()
    return path


def channels(colour):
    return [int(colour[i:i + 2], 16) / 255 for i in (1, 3, 5)]


def cover_html(item, path):
    width, left, top = item['place']
    black, white = item['levels']
    slope = 1 / (white - black)
    levels = ''.join(f'<feFunc{c} type="linear" slope="{slope:.3f}" intercept="{-black * slope:.3f}"/>'
                     for c in 'RGB')
    tones = ''.join(f'<feFunc{c} type="table" tableValues="{d:.3f} {l:.3f}"/>'
                    for c, d, l in zip('RGB', channels(item['dark']), channels(item['light'])))
    style = f'width:{width * W:.0f}px;left:{left}px;top:{top}px;'
    if item['show']:
        a, b, c, d = item['show']
        stops = f'transparent {a - top}px,#000 {b - top}px'
        if c is not None:
            stops += f',#000 {c - top}px,transparent {d - top}px'
        style += f'-webkit-mask:linear-gradient({stops});'
    if any(item['trim']):
        style += 'clip-path:inset(0 {1}% 0 {0}%);'.format(*item['trim'])
    name = f"f{item['library_id']}"

    def lines(part):
        return '<br>'.join(html.escape(line) for line in item[part])

    return f'''<div class="cover"><svg width="0" height="0" style="position:absolute">
<filter id="{name}" color-interpolation-filters="sRGB" x="0" y="0" width="1" height="1">
<feColorMatrix type="saturate" values="0"/><feComponentTransfer>{levels}</feComponentTransfer>
<feComponentTransfer>{tones}</feComponentTransfer></filter></svg>
<div class="art" style="filter:url(#{name})"><img src="{pathlib.Path(path).resolve().as_uri()}" style="{style}"></div>
<div class="title" style="color:{item['lettering']};font-size:{item['title_size']}px">{lines('title')}</div>
<div class="author" style="color:{item['lettering']};font-size:{item['author_size']}px">{lines('author')}</div>
</div>'''


PAGE = f'''<!doctype html><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?family=League+Gothic&display=block" rel="stylesheet">
<style>
body {{ margin: 0; display: grid; grid-template-columns: repeat({COLUMNS}, {W}px); }}
.cover {{ position: relative; width: {W}px; height: {H}px; overflow: hidden; }}
.art {{ position: absolute; inset: 0; background: #fff; overflow: hidden; }}
.art img {{ position: absolute; max-width: none; }}
.title, .author {{ position: absolute; left: 16px; font-family: "League Gothic"; line-height: .89; white-space: nowrap; }}
.title {{ top: 14px; }}
.author {{ bottom: 14px; }}
</style>'''


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    images_dir = sys.argv[1]
    os.makedirs(images_dir, exist_ok=True)
    page = PAGE + ''.join(cover_html(item, fetch(images_dir, item)) for item in BOOKS)
    rows = -(-len(BOOKS) // COLUMNS)
    with tempfile.TemporaryDirectory() as tmp:
        source, shot = os.path.join(tmp, 'covers.html'), os.path.join(tmp, 'covers.png')
        with open(source, 'w', encoding='utf-8') as f:
            f.write(page)
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars',
                        f'--user-data-dir={tmp}/chrome', f'--window-size={COLUMNS * W},{rows * H}',
                        f'--force-device-scale-factor={SCALE}', '--timeout=20000',
                        f'--screenshot={shot}', pathlib.Path(source).as_uri()],
                       check=True, capture_output=True, timeout=60)
        sheet = Image.open(shot).convert('RGB')
    w, h = W * SCALE, H * SCALE
    for n, item in enumerate(BOOKS):
        x, y = n % COLUMNS * w, n // COLUMNS * h
        out = os.path.join(OUT, f"{item['library_id']}.jpg")
        sheet.crop((x, y, x + w, y + h)).save(out, quality=84, optimize=True, progressive=True)
        print(out)


if __name__ == '__main__':
    main()
