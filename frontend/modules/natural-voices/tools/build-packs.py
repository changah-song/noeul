#!/usr/bin/env python3
"""Make the two voice packs the app downloads, and print what services/naturalVoices.js needs to know about them.

build-packs.py <folder> <out>, where <folder> has models/, models-phonon/, lib/ (NeuTTS) and neutts-android/. See ../README.md.
The same files always make the same zip.
"""
import hashlib, json, sys, zipfile
from pathlib import Path

root, out = Path(sys.argv[1]).expanduser(), Path(sys.argv[2]).expanduser()
here = Path(__file__).resolve().parent.parent
out.mkdir(parents=True, exist_ok=True)

NEUTTS = ['junho', 'minji', 'jun', 'lin', 'wei']
PHONON = ['Hugh', 'Edwin', 'Maeve', 'Freya', 'Easton', 'Sterling', 'Juniper', 'Harper']
voices = json.loads((root / 'lib/neutts/voices/voices.json').read_text())

packs = {
    'neutts-1': {
        'backbone.gguf': root / 'models/neutts-backbone-q8_0.gguf',
        'decoder.gguf': root / 'models/neutts-decoder-q8_0.gguf',
        'voices/voices.json': json.dumps({v: voices[v] for v in NEUTTS}, ensure_ascii=False, indent=1).encode(),
        **{f'voices/{v}.mtv': root / f'lib/neutts/voices/{v}.mtv' for v in NEUTTS},
        **{f'data/{f}': root / f'neutts-android/neutts-data/{f}'
           for f in ['zh_g2p.bin', 'base/acronyms.txt', 'korean/acronyms.txt', 'english/acronyms.txt']},
        'LICENSE.txt': here / 'android/licenses/NeuTTS-LICENSE.txt',
        'THIRD_PARTY_NOTICES.md': here / 'android/licenses/NeuTTS-THIRD_PARTY_NOTICES.md',
        'VOICES.md': root / 'lib/neutts/voices/VOICES.md',
        **{f'licenses/{f.name}': f for f in sorted((root / 'neutts-android/licenses').iterdir())},
    },
    'phonon-1': {
        **{f: root / f'models-phonon/{f}' for f in ['config.json', 'tokenizer.json', 'model.q8.gguf', 'LICENSE']},
        **{f'voices/{v}.safetensors': root / f'models-phonon/voices/{v}.safetensors' for v in PHONON},
    },
}
for name, files in packs.items():
    path = out / f'{name}.zip'
    with zipfile.ZipFile(path, 'w') as pack:
        for inside, source in sorted(files.items()):
            entry = zipfile.ZipInfo(inside, (2027, 1, 1, 0, 0, 0))
            entry.compress_type = zipfile.ZIP_DEFLATED
            pack.writestr(entry, source if isinstance(source, bytes) else source.read_bytes())
    print(name, hashlib.sha256(path.read_bytes()).hexdigest(), path.stat().st_size)
