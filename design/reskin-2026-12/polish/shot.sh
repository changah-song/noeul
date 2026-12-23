cd "$(dirname "$0")"; mkdir -p project && python3 gen.py
for n in Main Crisp Cloth Tint; do
python3 - $n <<'P'
import sys,re
n=sys.argv[1];s=open(f'project/{n}.dc.html',encoding='utf-8').read()
h=re.search(r'<helmet>(.*?)</helmet>',s,re.S).group(1);b=s.split('</helmet>')[1].split('</x-dc>')[0]
open(f'{n}.html','w',encoding='utf-8').write('<!doctype html><meta charset=utf-8>'+h+b)
P
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --disable-gpu --hide-scrollbars --user-data-dir="$PWD/prof" --force-device-scale-factor=2 --window-size=1370,1060 --virtual-time-budget=8000 --screenshot="$PWD/$n.png" "file://$PWD/$n.html" >/dev/null 2>&1
done; ls -la *.png
