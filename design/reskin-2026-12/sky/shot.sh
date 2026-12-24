cd "$(dirname "$0")"; mkdir -p project && python3 gen.py || exit 1
python3 - <<'P'
import re,json
for n,(w,h) in json.load(open('sizes.json')).items():
    s=open(f'project/{n}.dc.html',encoding='utf-8').read()
    a=re.search(r'<helmet>(.*?)</helmet>',s,re.S).group(1);b=s.split('</helmet>')[1].split('</x-dc>')[0]
    open(f'{n}.html','w',encoding='utf-8').write('<!doctype html><meta charset=utf-8>'+a+b); print(n,w,h)
P
python3 -c "import json
for n,(w,h) in json.load(open('sizes.json')).items(): print(n,w,h)" | while read n w h; do
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$PWD/prof" --force-device-scale-factor=1.5 --window-size=$w,$h --virtual-time-budget=8000 --screenshot="$PWD/$n.png" "file://$PWD/$n.html" >/dev/null 2>&1 </dev/null
done; ls -la *.png
