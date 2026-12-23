import math,json
src=open('../polish/gen.py',encoding='utf-8').read().split('import json,os')[0]
def rp(a,b):
    global src
    assert a in src,a; src=src.replace(a,b)
rp("def status(c=INK): return P(32,17,f'<span style=\"font: 600 15px/18px Inter,sans-serif; color: {c}\">5:37</span>')","def status(c=INK): return P(32,17,f'<span style=\"font: 600 15px/18px Inter,sans-serif; color: {c}\">{T[0]}</span>')")
rp("ic(SUN,24,v[\"ic\"])","ic(v.get(\"sun\",SUN),25,v[\"ic\"])")
rp("o=status(v['ink'])+header(v)\n    o+=P(0,118","T[0]=v.get('time','5:37'); o=v.get('glow','')+status(v['ink'])+header(v)\n    o+=P(0,118")
rp("cv('엄지 공주',-100,184,150)+cv('감자',340,184,150)+cv('피터 래빗',97.5,150,195)","cv(v['side'][0],-100,184,150)+cv(v['side'][1],340,184,150)+cv(v['book'],97.5,150,195)")
rp("def reader(v):\n    hw=v['lvl']; o=","def reader(v):\n    T[0]=v.get('time','5:37'); hw=v['lvl']; o=")
rp("def learn(v):\n    o=","def learn(v):\n    T[0]=v.get('time','5:37'); o=")
rp("for i,t in enumerate(('나비의 꿈','인어 공주','성냥팔이 소녀','미운 아기 오리'))","for i,t in enumerate(v.get('shelf',('나비의 꿈','인어 공주','성냥팔이 소녀','미운 아기 오리')))")
T=['5:37']
exec(src)
def lum(h):
    c=[int(h[i:i+2],16)/255 for i in (1,3,5)]; c=[x/12.92 if x<=.03928 else ((x+.055)/1.055)**2.4 for x in c]; return .2126*c[0]+.7152*c[1]+.0722*c[2]
def cr(a,b):
    a,b=sorted((lum(a),lum(b)),reverse=True); return (a+.05)/(b+.05)
def rgba(h,a): return f'rgba({int(h[1:3],16)},{int(h[3:5],16)},{int(h[5:7],16)},{a})'
def sunmark(c):   # centre height above a horizon at y=18; the sun climbs and sets
    r=5.2
    if c=='moon': return '<path d="M3 20H21M15.500 13.500A6 6 0 1 1 11 4.200A4.800 4.800 0 0 0 15.500 13.500Z"/>'
    if c+r<=17: return f'<path d="M3 20H21"/><circle cx="12" cy="{c}" r="{r}"/>'
    dx=math.sqrt(r*r-(20-c)**2); return f'<path d="M3 20H21M{12-dx:.2f} 20A{r} {r} 0 {1 if c<20 else 0} 1 {12+dx:.2f} 20"/>'
def darkcover(f):
    def g(t,x,y,w): return f(t,x,y,w).replace(B[t][1]+'99','rgba(0,0,0,.62)').replace(B[t][1]+'33','rgba(0,0,0,.35), 0 0 0 .5px rgba(255,255,255,.10)')
    return g
def mix(a,b,t): return '#'+''.join(f'{round(int(a[i:i+2],16)*(1-t)+int(b[i:i+2],16)*t):02x}' for i in (1,3,5))
def make(name,time,stops,ac,on,mut,glow,sun,dark=False,book='피터 래빗',side=('엄지 공주','감자'),end=None,**k):
    end=end or ('#11151c' if dark else PAPER); ink='#f3eeea' if dark else '#1f2430'
    surf='#1d222c' if dark else '#ffffff'
    s=lambda e:'linear-gradient(180deg, '+', '.join(f'{c} {int(p*e)}px' for c,p in stops)+f', {end} {e}px)'
    t=ink if dark else ac
    gl=''
    if glow:
        gx,gy,gr,gc,ga=glow
        gl=f'<div style="position: absolute; left: {gx-gr}px; top: {gy-gr}px; width: {2*gr}px; height: {2*gr}px; background: radial-gradient(closest-side, {rgba(gc,ga)}, {rgba(gc,ga*.55)} 42%, {rgba(gc,0)})"></div>'
    LVL=['#74c476','#f59e0b','#f08b8b'] if dark else LV
    def rows(v):
        o=''
        for i,(w,m,b,sn,n) in enumerate(WORDS):
            y=290+i*92;a,g,p=B[b]; q=p if dark else g
            mm=f'<div style="font: 500 15px/20px Inter,sans-serif">{m}</div>' if m else f'<div style="width: 70px; height: 12px; margin: 4px 0; border-radius: 6px; background: {q}; opacity: {.26 if dark else .17}"></div>'
            sh='0 6px 14px -4px rgba(0,0,0,.6), 0 0 0 .5px rgba(255,255,255,.12)' if dark else f'0 6px 12px -4px {g}88'
            o+=P(20,y,f'<div style="display: flex; gap: 16px; align-items: center"><div style="width: 48px; height: 64px; border-radius: 7px; overflow: hidden; box-shadow: {sh}">{patt(b,48,64,3)}</div><div style="display: flex; flex-direction: column; gap: 2px"><div class="kr" style="font-size: 23px; line-height: 30px; font-weight: 600">{w}</div>{mm}<div style="font: 400 12.5px/17px Inter,\'Noto Serif KR\',sans-serif; color: {v["mut"]}">{b} · {sn}</div></div></div>{dots(v,n,q)}',f'width: 350px; height: 92px; display: flex; align-items: center; justify-content: space-between')
        return o
    sc='0,0,0' if dark else rgba(ac,0)[5:-3]
    a1=.10
    return dict(base,name=name,time=time,ink=ink,mut=mut,mut2='#6e7480' if dark else rgba(ink,.38),ac=ac,ic=t,dot=rgba(ink,.20),line=rgba(ink,.12),bg=end,bg0=rgba(end,0),page=s(600),rpage='linear-gradient(180deg, '+', '.join(f'{mix(c,end,.30 if not dark else .22)} {int(p*270)}px' for c,p in stops)+f', {end} 270px)',r=14,br=26,
     cover=darkcover(coverC) if dark else coverC,book=book,side=side,glow=gl,sun=sunmark(sun),no='#f08b8b' if dark else '#a42a2a',yes='#74c476' if dark else '#226a34',
     round=f'background: {"rgba(255,255,255,.10)" if dark else "rgba(255,255,255,.62)"}',on=f'background: {ac}; color: {on}',
     pill=f'background: {surf}; box-shadow: 0 14px 34px -8px rgba({sc},{.7 if dark else .42}), 0 2px 5px rgba({sc},.12)'+(', inset 0 0 0 1px rgba(255,255,255,.07)' if dark else ''),
     seg=f'background: {"rgba(255,255,255,.09)" if dark else rgba(ac,.13)}',thumb=f'background: {"rgba(255,255,255,.20)" if dark else "#fff"}; color: {ink}; box-shadow: 0 1px 4px rgba({sc},.2)',
     btn=f'background: {ac}; color: {on}; box-shadow: 0 14px 26px -10px rgba({sc},.7)',chip=f'background: {"rgba(255,255,255,.10)" if dark else "rgba(255,255,255,.66)"}; color: {ink}',
     prog=P(20,476,f'<div style="display: flex; justify-content: space-between; font: 500 13px/18px Inter,sans-serif; color: {mut}"><span style="color: {t}; font-weight: 600">18%</span><span>529 words</span></div><div style="height: 5px; border-radius: 3px; background: {rgba(ink,.14)}; margin-top: 7px"><div style="width: 18%; height: 5px; border-radius: 3px; background: {ac}"></div></div>','width: 350px'),
     dim=.55 if dark else .46,lvl=lambda c:f'color: {LVL[c]}',tap=f'background: {ac}; color: {on}; border-radius: 8px; padding: 3px 6px 4px; margin: 0 -3px',
     tr=P(24,112,f'<div style="font: 400 14.5px/21px Inter,sans-serif; color: {ink}">Once upon a time, there were four little rabbits.</div>','width: 342px'),
     panel=P(0,646,f'<div style="height: 32.5px; overflow: hidden">{patt("피터 래빗",390,32.5,12)}</div><div style="padding: 17px 24px 0; display: flex; justify-content: space-between; align-items: flex-start"><div><div class="kr" style="font-size: 34px; line-height: 44px; font-weight: 600">토끼</div><div style="display: flex; align-items: center; gap: 9px; font: 400 14px/20px Inter,sans-serif; color: {mut}; margin-top: 2px">tokki<span style="color: {t}">{ic(SPK,18)}</span></div></div><span style="color: {t}">{ic(MARK,23)}</span></div><div style="margin: 16px 24px 0; display: flex; align-items: center; gap: 11px"><span style="font: 600 11.5px/22px Inter,sans-serif; padding: 0 9px; border-radius: 11px; background: {rgba(ac,.20 if dark else .13)}; color: {t}">Noun</span><span style="font: 400 18px/24px Inter,sans-serif">rabbit</span></div>',f'width: 390px; height: 229px; background: {surf}; border-radius: 24px 24px 0 0; overflow: hidden; box-shadow: 0 -18px 44px -10px rgba({sc},{.6 if dark else .28})'),rows=rows,stops=stops,dark=dark,on_=on)
M=make
dawn=M('Dawn','6:10',[('#cfcbe2',0),('#ecd3da',.38),('#fbe8dc',.7)],'#5a4a78','#fff6ee','#54505f',(195,430,250,'#ffc9a0',.75),18.5)
morn=M('Morning','9:20',[('#bfd9e8',0),('#dcebee',.42),('#f5f5ec',.75)],'#2f5f78','#fdf8ea','#4c5c64',(300,150,230,'#fff3c9',.9),10)
noon=M('Afternoon','2:40',[('#f3dca6',0),('#f8e9c8',.42),('#fbf4e6',.75)],'#7a5418','#fffaea','#635845',(195,60,300,'#fff6d6',.85),6)
sunset=M('Sunset · 노을','6:25',[('#dc9fa6',0),('#f2b597',.32),('#f9d3ae',.6),('#fbebdb',.82)],'#8b3a34','#fff3e2','#4c2e30',(195,330,240,'#ffdf9e',.85),19)
dusk=M('Dusk','7:40',[('#9c9fc6',0),('#c6abc3',.34),('#ebc3b3',.66),('#f7e7dc',.85)],'#453f6e','#fdf0e6','#342e47',(195,470,260,'#ffc79a',.7),23)
dmorn=M('Morning','9:20',[('#1f4354',0),('#1b323e',.45)],'#a9d2de','#11242c','#a9b4bb',(300,150,240,'#8fd0e0',.20),10,dark=True)
dsun=M('Sunset · 노을','6:25',[('#5b3347',0),('#6b3a39',.34),('#3a2529',.68)],'#f3a978','#2b1512','#c9b3ab',(195,340,250,'#ff9a5c',.42),19,dark=True)
ddusk=M('Dusk','7:40',[('#34335c',0),('#43304f',.4),('#2a2230',.72)],'#d9b3cf','#241a33','#b9b0be',(195,470,270,'#e08a70',.32),23,dark=True)
night=M('Night','10:50',[('#1b2b4e',0),('#18223a',.45)],'#f0d9b0','#1a2233','#a8b0bf',(195,250,230,'#8fa9e0',.24),'moon',dark=True)
bk=lambda n,b,st,ac,on,mut,g,side,shelf=None:M(n,'5:37',st,ac,on,mut,g,19,book=b,side=side,**({}))
red=bk('감자','감자',[('#ecc0b0',0),('#f5dcd0',.5)],'#8e2f20','#fff0e6','#62483f',None,('피터 래빗','나비의 꿈'))
grn=bk('나비의 꿈','나비의 꿈',[('#bcd8c4',0),('#dcebdf',.5)],'#17473f','#eefae9','#475a50',None,('감자','성냥팔이 소녀'))
pur=bk('성냥팔이 소녀','성냥팔이 소녀',[('#dcc4e0',0),('#f0dde6',.5)],'#55346b','#ffeef0','#5a4a60',None,('나비의 꿈','눈의 여왕'))
yel=bk('운수 좋은 날','운수 좋은 날',[('#f1d999',0),('#f7ecd0',.5)],'#3f5b7d','#fff6dc','#5d5644',None,('성냥팔이 소녀','피터 래빗'))
for v in (dawn,morn,noon,sunset,dusk,dmorn,dsun,ddusk,night,red,grn,pur,yel):
    top=v['stops'][0][0];mid=v['stops'][1][0]
    print(v['name'],'dark' if v['dark'] else 'light','| ink/top %.1f mut/top %.1f mut/mid %.1f btn %.1f'%(cr(v['ink'],top),cr(v['mut'],top),cr(v['mut'],mid),cr(v['ac'],v['on_'])))
def board(title,name,line,ph,labels=None,bgc='#e9e6e3',fg=INK):
    n=len(ph);w=120+n*390+(n-1)*40;h=1060+(34 if labels else 0)
    s=doc(title,name,line,ph)
    s=s.replace('width:1370px;height:1060px',f'width:{w}px;height:{h}px').replace('"width":1370,"height":1060',f'"width":{w},"height":{h}')
    if labels:
        lab='<div style="display: flex; gap: 40px; height: 34px">'+''.join(f'<div style="width: 390px; font: 600 16px/22px Inter,\'Noto Serif KR\',sans-serif; color: {fg}">{l}</div>' for l in labels)+'</div>\n'
        s=s.replace('<div style="display: flex; gap: 40px">',lab+'<div style="display: flex; gap: 40px">',1)
    if bgc!='#e9e6e3': s=s.replace('background:#e9e6e3;color:#202631',f'background:{bgc};color:{fg}').replace('color: #44474b"><span class="fr" style="font-size: 28px; font-weight: 600; color: #202631">','color: #b9bcc4"><span class="fr" style="font-size: 28px; font-weight: 600; color: #f3eeea">')
    return s,w,h
day=[dawn,morn,noon,sunset,dusk];dk=[dmorn,dsun,ddusk,night];bs=[red,grn,pur,yel]
L=lambda v:f'{v["name"]} <span style="font-weight: 400; opacity: .75">{v["time"]}</span>'
D={'Day':board('Through the day','Through the day','The page is the sky outside. The sun mark in the corner rises and sets with it.',[home(v) for v in day],[L(v) for v in day]),
'DarkDay':board('Through the day, dark','Dark mode, through the day','The same sky after the lights go down.',[home(v) for v in dk],[L(v) for v in dk],'#07090d','#f3eeea'),
'Sunset':board('Sunset','Sunset, all three screens','',[home(sunset),reader(sunset),learn(sunset)]),
'SunsetDark':board('Sunset, dark','Sunset, dark','',[home(dsun),reader(dsun),learn(dsun)],None,'#07090d','#f3eeea'),
'Night':board('Night','Night, all three screens','',[home(night),reader(night),learn(night)],None,'#07090d','#f3eeea'),
'Books':board('By book','Or by book','The colour comes from the book you’re reading instead.',[home(v) for v in bs],[f'<span>{v["name"]}</span>' for v in bs])}
sz={}
for n,(s,w,h) in D.items(): open(f'project/{n}.dc.html','w',encoding='utf-8').write(s); sz[n]=(w,h)
json.dump(sz,open('sizes.json','w'))
