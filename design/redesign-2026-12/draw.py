"""Redraw the mockups: `python3 design/redesign-2026-12/draw.py` from the repo root.

Writes a JPEG per group next to its script, and one canvas file per screen in
project/ (ignored by git). Needs macOS with Google Chrome, and a network
connection for the Google Fonts.
"""
import importlib, os, re, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor

HERE = os.path.dirname(os.path.abspath(__file__))
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
for folder in ('', 'round-1', 'round-2', 'research'):
    sys.path.insert(0, os.path.join(HERE, folder))

# still -> (script, screens, width and height of the sheet)
SHEETS = {
    'round-1/a-cover-colour': ('a_cover_colour', None, (1672, 884)),
    'round-1/b-white-one-colour': ('b_white_one_colour', None, (1672, 884)),
    'round-1/c-poster-blocks': ('c_poster_blocks', None, (1672, 884)),
    'round-1/d-after-dark': ('d_after_dark', None, (1672, 884)),
    'round-2/1-home': ('home', None, (1672, 884)),
    'round-2/2-daily-classic-and-article': ('daily_reader_learn', ('PickClassic', 'PartRead', 'PartDone', 'PickArticle'), (1672, 884)),
    'round-2/3-reader-and-learn': ('daily_reader_learn', ('WordCard', 'LearnTwo'), (844, 884)),
    'round-2/4-songs': ('songs', ('SongsTab', 'SongsPlaying', 'Lyrics', 'BringSongs', 'SongsFound'), (2086, 884)),
    'round-2/5-nine-classics': ('songs', ('NineClassics',), (810, 895)),
    'research/colour-across-44-apps': ('boards', ('RColour',), (1360, 1230)),
    'research/what-to-copy': ('boards', ('RCopy',), (1360, 1310)),
}


def draw(still):
    script, names, (w, h) = SHEETS[still]
    screens = importlib.import_module(script).SC
    names = names or tuple(screens)
    fonts, body = '', ''
    for name in names:
        source = screens[name]
        with open(os.path.join(HERE, 'project', f'{name}.dc.html'), 'w', encoding='utf-8') as f:
            f.write(source)
        fonts += re.search(r'<helmet>(.*?)</helmet>', source, re.S).group(1)
        radius = 0 if script == 'boards' else 44
        body += f'<div style="border-radius:{radius}px;overflow:hidden;flex:none">' + source.split('</helmet>')[1].split('</x-dc>')[0] + '</div>'
    with tempfile.TemporaryDirectory() as tmp:
        page, png = os.path.join(tmp, 'page.html'), os.path.join(tmp, 'page.png')
        with open(page, 'w', encoding='utf-8') as f:
            f.write(f'<!doctype html><meta charset=utf-8>{fonts}<body style="margin:0;background:#9aa0a6"><div style="display:flex;align-items:flex-start;gap:24px;padding:20px">{body}</div>')
        subprocess.run([CHROME, '--headless=new', '--disable-gpu', '--hide-scrollbars', f'--user-data-dir={tmp}/profile', '--force-device-scale-factor=1.5', f'--window-size={w},{h}', '--virtual-time-budget=9000', f'--screenshot={png}', f'file://{page}'], timeout=60, check=True, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        subprocess.run(['sips', '-s', 'format', 'jpeg', '-s', 'formatOptions', '82', png, '--out', os.path.join(HERE, f'{still}.jpg')], check=True, stdout=subprocess.DEVNULL)
    return still


if __name__ == '__main__':
    os.makedirs(os.path.join(HERE, 'project'), exist_ok=True)
    with ThreadPoolExecutor(4) as pool:
        for done in pool.map(draw, [s for s in SHEETS if not sys.argv[1:] or any(a in s for a in sys.argv[1:])]):
            print(done)
