"""Shared parts for every mockup: the pattern covers, icons and the page wrapper."""
import math,re,html
W,H=390,844
SH=['topLeft','topRight','bottomRight','bottomLeft','disc','leafRising','leafFalling']
def tiles(t,a,n=16):
    h=0
    for c in t+a: h=(h*31+ord(c))&0xffffffff
    s=h%2147483646+1; o=[]
    for _ in range(n): s=s*48271%2147483647; o.append(SH[s%7])
    return o
def d(sh,x,y,s):
    if sh=='disc': return f'M{x:g} {y+s/2:g}a{s/2:g} {s/2:g} 0 0 1 {s:g} 0a{s/2:g} {s/2:g} 0 0 1 {-s:g} 0Z'
    tl,tr,br,bl={'topLeft':(1,0,0,0),'topRight':(0,1,0,0),'bottomRight':(0,0,1,0),'bottomLeft':(0,0,0,1),'leafRising':(0,1,0,1),'leafFalling':(1,0,1,0)}[sh]
    A=f'A{s:g} {s:g} 0 0 1 '; X,Y=x+s,y+s
    # start after the top-left corner, walk clockwise; a rounded corner is one full-tile arc
    if tl and br: return f'M{x:g} {Y:g}{A}{X:g} {y:g}{A}{x:g} {Y:g}Z'
    if tr and bl: return f'M{x:g} {y:g}{A}{X:g} {Y:g}{A}{x:g} {y:g}Z'
    if tl: return f'M{x:g} {Y:g}{A}{X:g} {y:g}V{Y:g}Z'
    if tr: return f'M{x:g} {y:g}{A}{X:g} {Y:g}H{x:g}Z'
    if br: return f'M{X:g} {y:g}{A}{x:g} {Y:g}V{y:g}Z'
    return f'M{X:g} {Y:g}{A}{x:g} {y:g}H{X:g}Z'
B={'피터 래빗':('베아트릭스 포터','#4f6f8f','#fff3d6'),'감자':('김동인','#8e2f20','#f3b8a0'),'엄지 공주':('안데르센','#11151c','#e9683a'),'나비의 꿈':('방정환','#123a36','#8fc79a'),'성냥팔이 소녀':('안데르센','#55346b','#e88a97'),'미운 아기 오리':('안데르센','#1f5a52','#f0934a'),'인어 공주':('안데르센','#405f9e','#f3b8a0'),'눈의 여왕':('안데르센','#b8432f','#f7dfa6'),'운수 좋은 날':('현진건','#3f5b7d','#f5c451'),'동백꽃':('김유정','#c2332b','#ffd7c2'),'날개':('이상','#1b1b1f','#d9d4c7'),'봄 봄':('김유정','#2f7d4f','#f7e08a'),'허생전':('박지원','#7a4a1e','#f2c879'),'치숙':('채만식','#a63d6c','#ffd0e0'),'태평천하':('채만식','#d98a12','#3a1f0b'),'혈의 누':('이인직','#7d1424','#f59a8c'),'노을 길':('song','#7a2348','#ffb25e')}
def patt(t,w,h,cols=4,skip=0,g=None,p=None):
    a,g0,p0=B[t]; g=g or g0; p=p or p0; s=w/cols; rows=math.ceil(h/s-1e-6); T=tiles(t,a,max(16,rows*cols+skip))[skip:]
    path=''.join(d(T[(r*cols+c)%len(T)],c*s,r*s,s) for r in range(rows) for c in range(cols))
    bg=f'<rect width="{w:g}" height="{h:g}" fill="{g}"/>' if g!='none' else ''
    return f'<svg width="{w:g}" height="{h:g}" viewBox="0 0 {w:g} {h:g}" style="display: block" aria-hidden="true">{bg}<path d="{path}" fill="{p}"/></svg>'
def cover(t,w,r=6,sh='0 8px 20px -8px rgba(0,0,0,.45)',kf="'Noto Serif KR',serif",kw=600,extra=''):
    a,g,p=B[t]; k=w/195; h=w*1.5; big=w>120; n=max(1,len(t))
    fs=max(9,min(25*k,(w-20*k)/(n*.93)))
    au=f'<div style="position: absolute; left: {16*k:.1f}px; bottom: {15*k:.1f}px; font: 400 {11.5*k:.1f}px/1.3 {kf}; color: {p}">{a}</div>' if big else ''
    return f'<div role="img" aria-label="{t}, {a}" style="position: relative; flex: none; width: {w:g}px; height: {h:g}px; border-radius: {r}px; overflow: hidden; background: {g}; box-shadow: {sh}; {extra}">{patt(t,w,w)}<div style="position: absolute; left: {16*k:.1f}px; top: {w+15*k:.1f}px; font: {kw} {fs:.1f}px/1.35 {kf}; color: {p}; white-space: nowrap">{t}</div>{au}</div>'
I=dict(
sun='<path d="M2 17H22M6 17a6 6 0 0 1 12 0"/>',user='<circle cx="12" cy="8.500" r="3.500"/><path d="M5.500 19.500c.6-3.400 3.200-5 6.500-5s5.900 1.600 6.500 5"/>',
book='<path d="M12 6.500C10 5 7 4.500 3 4.800V18.500C7 18.200 10 18.700 12 20C14 18.700 17 18.200 21 18.500V4.800C17 4.500 14 5 12 6.500ZM12 6.500V20"/>',
lay='<path d="M12 3.500L21 8L12 12.500L3 8ZM3.500 12.200L12 16.500L20.500 12.200M3.500 16.200L12 20.500L20.500 16.200"/>',
note='<circle cx="7.500" cy="17.500" r="2.800"/><circle cx="17.500" cy="15.500" r="2.800"/><path d="M10.300 17.500V6.500L20.300 4.500V15.500"/>',
arr='<path d="M5 12H19M13 6L19 12L13 18"/>',arl='<path d="M19 12H5M11 6L5 12L11 18"/>',left='<path d="M15 5L8 12L15 19"/>',dn='<path d="M6 9L12 15L18 9"/>',rt='<path d="M9 5L16 12L9 19"/>',
mark='<path d="M6.500 4H17.500V20L12 16L6.500 20Z"/>',menu='<path d="M4 7H20M4 12H20M4 17H20"/>',plus='<path d="M12 5V19M5 12H19"/>',minus='<path d="M6 12H18"/>',check='<path d="M5 12.500L10 17.500L19 7"/>',
grid='<rect x="4" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500"/>',
list='<path d="M9 6.500H20M9 12H20M9 17.500H20M4.500 6.500H4.600M4.500 12H4.600M4.500 17.500H4.600"/>',spk='<path d="M4 9.500V14.500H7.500L12 18.500V5.500L7.500 9.500ZM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>',
more='<path d="M12 5.500V5.600M12 12V12.100M12 18.500V18.600"/>',scan='<path d="M4 8V4H8M16 4H20V8M20 16V20H16M8 20H4V16"/><circle cx="12" cy="12" r="2.500"/>',
prev='<path d="M18 5.500V18.500L8.500 12ZM6 5.500V18.500"/>',next='<path d="M6 5.500V18.500L15.500 12ZM18 5.500V18.500"/>',pause='<path d="M8.500 5.500V18.500M15.500 5.500V18.500"/>',rep='<path d="M17 3L20 6L17 9M20 6H8a4 4 0 0 0-4 4v1M7 21L4 18L7 15M4 18H16a4 4 0 0 0 4-4v-1"/>',card='<rect x="4.500" y="5" width="15" height="14" rx="2.500"/>',eye='<path d="M2.500 12C5 7.500 8.300 5.500 12 5.500S19 7.500 21.500 12C19 16.500 15.700 18.500 12 18.500S5 16.500 2.500 12Z"/><circle cx="12" cy="12" r="3"/>')
def ic(n,s=22,w=1.8,f='none',c='currentColor'): return f'<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="{f}" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display: block; flex: none">{I[n]}</svg>'
def P(x,y,inner,extra=''): return f'<div style="position: absolute; left: {x}px; top: {y}px; {extra}">{inner}</div>'
def btn(inner,style='',label=''):
    l=f' aria-label="{label}"' if label else ''
    return f'<button type="button"{l} style="{style}">{inner}</button>'
IB='width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; flex: none;'
def ib(n,label,s=23,w=1.8,extra='',f='none'): return btn(ic(n,s,w,f),IB+extra,label)
def row(x,y,w,inner,extra=''): return P(x,y,inner,f'width: {w}px; display: flex; align-items: center; justify-content: space-between; {extra}')
SONG=[('해가 지는 길을 걸었어','I walked the road as the sun went down'),('바람이 천천히 따라왔지','The wind came slowly after me'),('네가 부르던 이름 하나','That one name you used to call'),('아직도 강가에 남아 있어','It still stays by the river')]
WORDS=[('토끼','rabbit','피터 래빗','seen once',1),('나비','butterfly','나비의 꿈','seen twice',2),('성냥','match','성냥팔이 소녀','seen once',1),('바다','sea','인어 공주','seen 3 times',3),('감자','potato','감자','seen once',1)]
def doc(title,fonts,root,inner,w=W,h=H,css=''):
    return f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>{title}</title>
<script src="./support.js"></script>
</head>
<body>
<x-dc>
<helmet>
<link href="https://fonts.googleapis.com/css2?{fonts}&display=swap" rel="stylesheet">
<style>
body{{margin:0}}
button{{font:inherit;color:inherit;background:none;border:0;padding:0;margin:0;cursor:pointer;text-align:inherit;letter-spacing:inherit}}
{css}</style>
</helmet>
<div style="position: relative; width: {w}px; height: {h}px; box-sizing: border-box; overflow: hidden; -webkit-font-smoothing: antialiased; {root}">
{inner}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":{w},"height":{h}}}}}'>
class Component extends DCLogic {{
  renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
'''
def lum(h):
    h=h.lstrip('#'); v=[int(h[i:i+2],16)/255 for i in (0,2,4)]; v=[c/12.92 if c<=.03928 else ((c+.055)/1.055)**2.4 for c in v]
    return .2126*v[0]+.7152*v[1]+.0722*v[2]
def cr(a,b):
    a,b=sorted((lum(a),lum(b)),reverse=True); return (a+.05)/(b+.05)
