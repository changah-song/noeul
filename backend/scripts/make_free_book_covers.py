"""Covers for the Chinese and Korean books whose whole text is in the app.

The same style as the English library's (make_easy_book_covers.py, whose
drawing this uses): one old picture in one strong colour under a big title and
the author. The lettering is hand-drawn or brushed, a face to suit each story
(FACES), as wide as the cover allows. Every picture is public domain or CC0; the artist, title and
source of each are in frontend/assets/data/public-domain/book-covers/SOURCES.md.

    python backend/scripts/make_free_book_covers.py IMAGES_DIR

Needs Pillow, Google Chrome and a connection (see make_easy_book_covers.py).
Writes 480x720 JPEGs to frontend/assets/data/public-domain/book-covers/, and
the list of them the app reads, bookCovers.js, beside that folder.
"""

import os
import pathlib
import subprocess
import sys
import tempfile

from PIL import Image

from make_easy_book_covers import CHROME, H, ROOT, SCALE, W, book, cover_html, fetch

OUT = os.path.join(ROOT, 'frontend/assets/data/public-domain/book-covers')
COLUMNS = 8

LIST_HEAD = '''/**
 * Covers of the free books whose whole text is in the app, by catalog id, with
 * their two colours. Written by backend/scripts/make_free_book_covers.py; the
 * pictures are free to use (book-covers/SOURCES.md). A book without one here
 * gets the pattern with its title.
 */
export const PUBLIC_DOMAIN_COVERS = {
'''

# The lettering of each cover. All are on Google Fonts under the OFL.
FACES = {
    'b-sagam-and-love-letter': 'Single Day',  # a love letter's handwriting
    'gwangyeom-sonata': 'East Sea Dokdo',  # a wild dry brush
    'wings': 'Gugi',  # the modernist's odd geometry
    'city-and-ghost': 'Kirang Haerang',  # crooked, for a ghost
    'camellia-flower': 'Yeon Sung',  # a country sign painter's brush
    'when-buckwheat-flowers-bloom': 'East Sea Dokdo',
    'mister-bang': 'Black Han Sans',  # a loud shop sign
    'spring-spring': 'Bagel Fat One',  # round and comic
    'a-lucky-day': 'East Sea Dokdo',
    'crime-and-punishment-lee-muyeong': 'Song Myung',  # a sharp old serif
    'taepyeongcheonha': 'Yeon Sung',
    'potato': 'East Sea Dokdo',
    'ready-made-life': 'Gugi',
    'chisuk': 'Song Myung',
    'heosaengjeon': 'Yeon Sung',
    'tears-of-blood': 'Song Myung',
    'butterflys-dream': 'Single Day',
    'bang-jeonghwan-stories': 'Jua',
    'snow-queen': 'Song Myung',
    'ugly-duckling': 'Bagel Fat One',
    'little-match-girl': 'Kirang Haerang',
    'thumbelina': 'Single Day',
    'little-mermaid': 'Yeon Sung',
    'peter-rabbit-ko': 'Jua',
    'ah-q-true-story': 'ZCOOL KuaiLe',  # cut paper, for the clown of the village
    'chen-lun-yu-dafu': 'Zhi Mang Xing',  # a running hand
    'fang-huang-lu-xun': 'Ma Shan Zheng',  # a shop board's full brush
    'kong-yiji-lu-xun': 'Ma Shan Zheng',
    'madmans-diary-lu-xun': 'Zhi Mang Xing',
    'na-han-lu-xun': 'ZCOOL QingKe HuangYou',  # a poster's block letters
    'pingmin-qianzike-1': 'ZCOOL KuaiLe',
    'xiandai-duanwen': 'ZCOOL XiaoWei',  # a literary magazine's serif
}


# Plain dark above the picture, where the rest have plain light.
DARK_ABOVE = {'crime-and-punishment-lee-muyeong', 'little-match-girl', 'potato', 'ugly-duckling'}


def cut(left, right, top=0, drop=0):
    """The part of a picture to show: from `left` to `right` across the cover
    and down from `top`, all shares of the picture, starting `drop` pixels down."""
    return left, right, top, drop


def smaller(path):
    """A copy no bigger than a cover can use; the museums' files are huge."""
    small = os.path.splitext(path)[0] + '.small.png'
    if not os.path.exists(small):
        with Image.open(path) as picture:
            picture.draft('RGB', (1800, 1800))
            picture = picture.convert('RGB')
            picture.thumbnail((1800, 1800))
            picture.save(small)
    return small


def placed(item, path):
    left, right, top, drop = item['place']
    with Image.open(path) as picture:
        width, height = picture.size
    scale = 1 / (right - left)
    return {**item, 'place': (scale, -left * scale * W, drop - top * scale * W * height / width)}


BOOKS = [
    # Mary Cassatt, The Letter, 1890-91 (The Met, CC0)
    book('b-sagam-and-love-letter', ['B사감과', '러브레터'], ['현진건'],
         'https://upload.wikimedia.org/wikipedia/commons/b/b8/The_Letter_MET_DT248938.jpg',
         cut(0.13, 0.85, 0.085, 74), (0.15, 0.9), '#F2557F', '#5A0A2E', '#FFFFFF', 62, 40, show=(74, 150, None, None)),
    # J. M. W. Turner, The Burning of the Houses of Lords and Commons, 1835 (Cleveland, CC0)
    book('gwangyeom-sonata', ['광염', '소나타'], ['김동인'],
         'https://openaccess-cdn.clevelandart.org/1942.647/1942.647_print.jpg',
         cut(0.24, 0.73), (0.32, 0.72), '#FF9A3D', '#4A0500', '#FFF3C9', 76, 40),
    # Albrecht Dürer, Wing of a European Roller, c. 1500 (Albertina; Commons, public domain)
    book('wings', ['날개'], ['김해경'],
         'https://upload.wikimedia.org/wikipedia/commons/d/d8/Albrecht_D%C3%BCrer_-_Der_Fl%C3%BCgel_einer_Blauracke_%28ca._1500%29.jpg',
         cut(0.3, 0.99, 0, 20), (0.1, 0.86), '#BFE3FF', '#0B3FA8', '#0B3FA8', 92, 40),
    # Maurice Denis, Drying the Linen, or Moonrise at the Priory, 1894 (Cleveland, CC0)
    book('city-and-ghost', ['도시와', '유령'], ['이효석'],
         'https://openaccess-cdn.clevelandart.org/2020.109/2020.109_print.jpg',
         cut(0.22, 0.97), (0.14, 0.58), '#6FE0B4', '#062A3A', '#FFF03D', 74, 40),
    # Kamisaka Sekka, Rooster, 1909-10 (Cleveland, CC0)
    book('camellia-flower', ['동백꽃'], ['김유정'],
         'https://openaccess-cdn.clevelandart.org/1988.23.2.15/1988.23.2.15_print.jpg',
         cut(0.3, 0.8, 0.02, 80), (0.1, 0.85), '#FFD93B', '#8A3A00', '#8E0A12', 84, 40, show=(80, 120, None, None)),
    # Kamisaka Sekka, Susuki Grass in Moonlight, 1909-10 (Cleveland, CC0)
    book('when-buckwheat-flowers-bloom', ['모밀꽃', '필 무렵'], ['이효석'],
         'https://openaccess-cdn.clevelandart.org/1988.23.2.9/1988.23.2.9_print.jpg',
         cut(0.43, 0.88, 0.02), (0.3, 0.95), '#D9D2FF', '#3A2A9C', '#FFFFFF', 72, 40),
    # Henri de Toulouse-Lautrec, Monsieur Boileau at the Café, 1893 (Cleveland, CC0)
    book('mister-bang', ['미스터', '방'], ['채만식'],
         'https://openaccess-cdn.clevelandart.org/1925.1409/1925.1409_print.jpg',
         cut(0.02, 0.8, 0.02), (0.15, 0.75), '#57D2BE', '#08363F', '#FFE23D', 74, 40),
    # Kamisaka Sekka, Oxherd, 1909-10 (Cleveland, CC0)
    book('spring-spring', ['봄 봄'], ['김유정'],
         'https://openaccess-cdn.clevelandart.org/1988.23.2.17/1988.23.2.17_print.jpg',
         cut(0.02, 0.46, 0.02), (0.1, 0.85), '#D6F58A', '#22A362', '#B0124E', 96, 40),
    # Félix Buhot, Rain and Umbrella, c. 1875 (Cleveland, CC0)
    book('a-lucky-day', ['운수', '좋은 날'], ['현진건'],
         'https://openaccess-cdn.clevelandart.org/1920.705/1920.705_print.jpg',
         cut(0.06, 0.92, 0.035), (0.05, 0.75), '#6FB4FF', '#061536', '#FFE23D', 76, 40),
    # Georges de La Tour, Saint Peter Repentant, 1645 (Cleveland, CC0)
    book('crime-and-punishment-lee-muyeong', ['죄와벌'], ['이무영'],
         'https://openaccess-cdn.clevelandart.org/1951.454/1951.454_print.jpg',
         cut(0.08, 0.9, 0, 84), (0.04, 0.5), '#FF6A4D', '#2A0508', '#FFFFFF', 84, 40, show=(84, 124, None, None)),
    # Chae Yongshin, Portrait of a Government Official, 1921 (Cleveland, CC0)
    book('taepyeongcheonha', ['태평천하'], ['채만식'],
         'https://openaccess-cdn.clevelandart.org/2020.259/2020.259_print.jpg',
         cut(0.02, 0.98, 0, 74), (0.1, 0.72), '#FFD23D', '#D05A00', '#6A0F00', 72, 40, show=(74, 84, None, None)),
    # Käthe Kollwitz, Sharpening the Scythe, 1905 (Cleveland, CC0)
    book('potato', ['감자'], ['김동인'],
         'https://openaccess-cdn.clevelandart.org/1950.205/1950.205_print.jpg',
         cut(0.1, 0.7, 0.07, 56), (0.1, 0.75), '#F2B04A', '#2A1200', '#FFFFFF', 92, 40, show=(56, 90, None, None)),
    # Edvard Munch, Evening, Melancholy I, 1896 (Cleveland, CC0)
    book('ready-made-life', ['레디메이드', '인생'], ['채만식'],
         'https://openaccess-cdn.clevelandart.org/1959.82/1959.82_print.jpg',
         cut(0.05, 0.57, 0.03), (0.1, 0.8), '#8FB8FF', '#1A1464', '#FFE23D', 58, 40),
    # Yi Taek-gyun, Books and Scholars' Accoutrements, late 1800s (Cleveland, CC0)
    book('chisuk', ['치숙'], ['채만식'],
         'https://openaccess-cdn.clevelandart.org/2011.37/2011.37_print.jpg',
         cut(0.37, 0.72, 0.03), (0.08, 0.6), '#FFB84D', '#12205E', '#FFFFFF', 96, 40),
    # Poet Fisherman, Korea, 1800s (Cleveland, CC0)
    book('heosaengjeon', ['허생전'], ['채만식'],
         'https://openaccess-cdn.clevelandart.org/1990.70/1990.70_print.jpg',
         cut(0.07, 0.74, 0.19, 84), (0.15, 0.62), '#86E0C8', '#0B5A5E', '#07343C', 84, 40, show=(84, 150, None, None)),
    # Genre Paintings, Korea, 1800s (The Met, CC0)
    book('tears-of-blood', ['혈의 누'], ['이인직'],
         'https://images.metmuseum.org/CRDImages/as/original/LC-TR_175a_d_2026_sr1-003.jpg',
         cut(0.2, 0.8, 0.1), (0.15, 0.75), '#FF8A80', '#7A0014', '#7A0014', 80, 40),
    # Ohara Koson, Peony with butterfly, 1925-36 (Rijksmuseum, public domain)
    book('butterflys-dream', ['나비의 꿈'], ['방정환'],
         'https://iiif.micr.io/OQefu/full/max/0/default.jpg',
         cut(0.07, 0.94, 0.08, 52), (0.15, 0.85), '#FFA6C9', '#9A1452', '#9A1452', 62, 40, show=(52, 100, None, None)),
    # Tiger Family, Korea, late 1800s (Cleveland, CC0)
    book('bang-jeonghwan-stories', ['방정환', '동화 모음'], ['방정환'],
         'https://openaccess-cdn.clevelandart.org/1997.148/1997.148_print.jpg',
         cut(0, 1, 0.1), (0.15, 0.8), '#FF9A3D', '#6A1C00', '#FFFFFF', 60, 40),
    # Andreas Borum, Churchyard with Snow, c. 1835 (Cleveland, CC0)
    book('snow-queen', ['눈의', '여왕'], ['김선희'],
         'https://openaccess-cdn.clevelandart.org/1997.33/1997.33_print.jpg',
         cut(0.2, 0.66, 0.06), (0.15, 0.85), '#BFEAFF', '#0E3A8A', '#FFFFFF', 76, 40),
    # William Nicholson, The Beautiful Swan, 1899 (Cleveland, CC0)
    book('ugly-duckling', ['미운', '아기 오리'], ['김선희'],
         'https://openaccess-cdn.clevelandart.org/1940.873/1940.873_print.jpg',
         cut(0.09, 0.92, 0.085, 132), (0.15, 0.7), '#FFE23D', '#123A8C', '#FFFFFF', 62, 40, show=(132, 142, None, None)),
    # Floris Arntzenius, Lucifermeisje, c. 1900 (Haags Historisch Museum; Commons, public domain)
    book('little-match-girl', ['성냥팔이', '소녀'], ['김선희'],
         'https://upload.wikimedia.org/wikipedia/commons/c/c3/Lucifermeisje_%28Matchstick_girl%29.jpg',
         cut(0, 1, 0.01, 60), (0.1, 0.75), '#FFA24D', '#3A0A2A', '#FFF03D', 62, 40, show=(60, 110, None, None)),
    # Pieter Holsteyn II, Study of a Tulip, c. 1645 (Cleveland, CC0)
    book('thumbelina', ['엄지 공주'], ['김선희'],
         'https://openaccess-cdn.clevelandart.org/2019.5/2019.5_print.jpg',
         cut(0.06, 0.84, 0.045, 70), (0.15, 0.82), '#FFC2DA', '#C2185B', '#8A0F4B', 66, 40, show=(70, 90, None, None)),
    # Kamisaka Sekka, Rising Waves, 1909-10 (Cleveland, CC0)
    book('little-mermaid', ['인어', '공주'], ['김선희'],
         'https://openaccess-cdn.clevelandart.org/1988.23.1.7/1988.23.1.7_print.jpg',
         cut(0.38, 0.8, 0.05), (0.2, 0.85), '#A8F0E4', '#0A5A7A', '#E0245E', 84, 40),
    # Hans Hoffmann, Hare, c. 1585-90 (Commons, public domain), as on the English book
    book('peter-rabbit-ko', ['피터 래빗'], ['베아트릭스', '포터'],
         'https://thumb.wikimedia.org/wikipedia/commons/thumb/f/f5/Hans_Hoffmann_-_Hase_%28ca._1585-90%29.jpg/960px-Hans_Hoffmann_-_Hase_%28ca._1585-90%29.jpg',
         cut(0.2, 0.81, 0.01), (0.12, 0.72), '#8FE08A', '#0E4A2E', '#FFFFFF', 66, 40),
    # Zhou Chen, Beggars and Street Characters, 1516 (Cleveland, CC0)
    book('ah-q-true-story', ['阿Q', '正传'], ['鲁迅'],
         'https://openaccess-cdn.clevelandart.org/1964.94/1964.94_alt4_print.jpg',
         cut(0, 0.38, 0.14), (0.1, 0.82), '#FF8A66', '#5A0A10', '#5A0A10', 66, 40),
    # Yoshida Hiroshi, Evening on the Chikugo River, 1927 (Cleveland, CC0)
    book('chen-lun-yu-dafu', ['沉沦'], ['郁达夫'],
         'https://openaccess-cdn.clevelandart.org/1930.95/1930.95_print.jpg',
         cut(0.08, 0.46, 0.075), (0.08, 0.5), '#8FB4FF', '#0A1450', '#FFE23D', 96, 40),
    # Zha Shibiao, Snowy Landscape, 1684 (Cleveland, CC0)
    book('fang-huang-lu-xun', ['彷徨'], ['鲁迅'],
         'https://openaccess-cdn.clevelandart.org/1955.37.11/1955.37.11_print.jpg',
         cut(0.5, 0.94, 0.1), (0.2, 0.8), '#CDB8FF', '#2E1470', '#2E1470', 96, 40),
    # Zhou Chen, Beggars and Street Characters, 1516 (Cleveland, CC0)
    book('kong-yiji-lu-xun', ['孔乙己'], ['鲁迅'],
         'https://openaccess-cdn.clevelandart.org/1964.94/1964.94_alt1_print.jpg',
         cut(0.408, 0.773, 0.16), (0.1, 0.82), '#FFC24D', '#5A2400', '#5A2400', 88, 40),
    # Yoshimura Horyu, Howling Wolf in a Deep Mountain Valley, 1912 (Cleveland, CC0)
    book('madmans-diary-lu-xun', ['狂人', '日记'], ['鲁迅'],
         'https://openaccess-cdn.clevelandart.org/1989.474/1989.474_print.jpg',
         cut(0.04, 0.96, 0.375), (0.15, 0.65), '#F4503A', '#1E0508', '#FFFFFF', 88, 40),
    # Ohara Koson, Crow on a snowy branch, 1900-45 (Rijksmuseum, public domain)
    book('na-han-lu-xun', ['呐喊'], ['鲁迅'],
         'https://iiif.micr.io/Auwha/full/max/0/default.jpg',
         cut(0.06, 0.95, 0.07, 40), (0.1, 0.72), '#FFE23D', '#1F1A10', '#C4161C', 92, 40, show=(40, 90, None, None)),
    # Hua Yan, A Scholar at a Table, 1745 (Cleveland, CC0)
    book('pingmin-qianzike-1', ['平民', '千字课'], ['朱经农', '陶行知'],
         'https://openaccess-cdn.clevelandart.org/1982.68.10/1982.68.10_print.jpg',
         cut(0.33, 0.93, 0.1, 84), (0.35, 0.85), '#A6E58C', '#0E5A33', '#0E5A33', 66, 36, show=(84, 140, None, None)),
    # Ohara Koson, Bird and butterfly, 1900-30 (Rijksmuseum, public domain)
    book('xiandai-duanwen', ['现代', '短文选'], ['胡适、许地山', '朱自清'],
         'https://iiif.micr.io/GrUHb/full/max/0/default.jpg',
         cut(0.07, 0.93, 0.23), (0.2, 0.85), '#8FE6DA', '#0A4A5A', '#0A4A5A', 70, 34),
]

# Thin brushes, drawn a little heavier so they hold over the picture.
HEAVIER = {'East Sea Dokdo', 'Zhi Mang Xing', 'Single Day'}
# A title kept off the picture's subject: its share of the full size.
SMALLER = {'ah-q-true-story': 0.74}

FAMILIES = '&'.join(f"family={face.replace(' ', '+')}" for face in sorted(set(FACES.values())))

PAGE = f'''<!doctype html><meta charset="utf-8">
<link href="https://fonts.googleapis.com/css2?{FAMILIES}&display=block" rel="stylesheet">
<style>
body {{ margin: 0; display: grid; grid-template-columns: repeat({COLUMNS}, {W}px); }}
.cover {{ position: relative; width: {W}px; height: {H}px; overflow: hidden; }}
.art {{ position: absolute; inset: 0; background: #fff; overflow: hidden; }}
.dark .art {{ background: #000; }}
.art img {{ position: absolute; max-width: none; }}
.title, .author {{ position: absolute; left: 16px; line-height: 1; white-space: nowrap; }}
.title {{ top: 16px; }}
.author {{ bottom: 15px; line-height: 1.1; }}
</style>'''

# Each title as large as fits across the cover and above the picture's subject,
# measured by its ink (the faces sit very differently in their boxes), and the
# author about a third of a short title's size.
FIT = f'''<script>
document.fonts.ready.then(async () => {{
  const ink = (element, size) => {{
    const pen = document.createElement('canvas').getContext('2d');
    pen.font = `${{size}}px "${{element.closest('[data-face]').dataset.face}}"`;
    return element.innerHTML.split('<br>').map((line) => pen.measureText(line));
  }};
  const faces = [...new Set([...document.querySelectorAll('[data-face]')].map((cover) => cover.dataset.face))];
  await Promise.all(faces.map((face) => document.fonts.load(`40px "${{face}}"`, document.body.textContent)));
  for (const cover of document.querySelectorAll('[data-face]')) {{
    for (const part of ['title', 'author']) {{
      const box = cover.querySelector('.' + part);
      const lines = ink(box, 100);
      const wide = Math.max(...lines.map((line) => line.actualBoundingBoxRight + line.actualBoundingBoxLeft));
      const tall = Math.max(...lines.map((line) => line.actualBoundingBoxAscent + line.actualBoundingBoxDescent));
      const most = part === 'title'
        ? Math.min(({W} - 38) / wide, (lines.length > 1 ? 68 : 92) / tall) * cover.dataset.share
        : Math.min(({W} - 32) / wide, 25 / tall);
      const size = 100 * most;
      const gap = part === 'title' ? 9 : 5;
      const rows = ink(box, size);
      const height = tall * most;
      box.style.cssText += `;font-size:${{size}}px;inset:0;`;
      box.innerHTML = rows.map((row, index) => {{
        const line = box.innerHTML.split('<br>')[index];
        const y = part === 'title'
          ? 18 + index * (height + gap)
          : {H} - 18 - (rows.length - index) * (height + gap) + gap;
        return `<svg style="position:absolute;left:0;top:0" width="{W}" height="{H}"><text x="${{16 + row.actualBoundingBoxLeft}}" y="${{y + row.actualBoundingBoxAscent + (height - row.actualBoundingBoxAscent - row.actualBoundingBoxDescent) / 2}}" fill="currentColor" stroke="currentColor" stroke-width="${{cover.dataset.stroke * size}}" stroke-linejoin="round">${{line}}</text></svg>`;
      }}).join('');
    }}
  }}
}});
</script>'''


def main():
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    images_dir = sys.argv[1]
    os.makedirs(images_dir, exist_ok=True)
    os.makedirs(OUT, exist_ok=True)
    page = PAGE
    for item in BOOKS:
        name, path = item['library_id'], smaller(fetch(images_dir, item))
        above = ' class="dark"' if name in DARK_ABOVE else ''
        page += f'<div{above} data-face="{FACES[name]}" data-share="{SMALLER.get(name, 1)}" ' \
                f'data-stroke="{0.022 if FACES[name] in HEAVIER else 0}" style="font-family:\'{FACES[name]}\'">{cover_html(placed(item, path), path)}</div>'
    page += FIT
    rows = -(-len(BOOKS) // COLUMNS)
    with tempfile.TemporaryDirectory() as tmp:
        source, shot = os.path.join(tmp, 'covers.html'), os.path.join(tmp, 'covers.png')
        with open(source, 'w', encoding='utf-8') as f:
            f.write(page)
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars',
                        f'--user-data-dir={tmp}/chrome', f'--window-size={COLUMNS * W},{rows * H}',
                        f'--force-device-scale-factor={SCALE}', '--virtual-time-budget=20000',
                        f'--screenshot={shot}', pathlib.Path(source).as_uri()],
                       check=True, capture_output=True, timeout=60)
        sheet = Image.open(shot).convert('RGB')
    w, h = W * SCALE, H * SCALE
    for n, item in enumerate(BOOKS):
        x, y = n % COLUMNS * w, n // COLUMNS * h
        sheet.crop((x, y, x + w, y + h)).save(os.path.join(OUT, f"{item['library_id']}.jpg"), quality=84, optimize=True, progressive=True)
    with open(os.path.join(os.path.dirname(OUT), 'bookCovers.js'), 'w', encoding='utf-8') as f:
        f.write(LIST_HEAD)
        for item in BOOKS:
            name = item['library_id']
            f.write(f"  '{name}': {{ picture: require('./book-covers/{name}.jpg'), "
                    f"light: '{item['light']}', dark: '{item['dark']}' }},\n")
        f.write('};\n')


if __name__ == '__main__':
    main()
