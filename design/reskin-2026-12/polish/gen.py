W,H=390,875
INK='#202631';PAPER='#fbf9f8'
SH=['topLeft','topRight','bottomRight','bottomLeft','disc','leafRising','leafFalling']
def tiles(t,a,n=16):
    h=0
    for c in t+a: h=(h*31+ord(c))&0xffffffff
    s=h%2147483646+1; o=[]
    for _ in range(n): s=s*48271%2147483647; o.append(SH[s%7])
    return o
def d(sh,x,y,s):
    r={'topLeft':(1,0,0,0),'topRight':(0,1,0,0),'bottomRight':(0,0,1,0),'bottomLeft':(0,0,0,1),'leafRising':(0,1,0,1),'leafFalling':(1,0,1,0)}.get(sh)
    if sh=='disc': return f'M{x:g} {y+s/2:g}a{s/2:g} {s/2:g} 0 0 1 {s:g} 0a{s/2:g} {s/2:g} 0 0 1 {-s:g} 0Z'
    A=f'{s:g} {s:g} 0 0 1 '
    p=f'M{x+(s if r[0] else 0):g} {y:g}'
    p+= (f'A{A}{x+s:g} {y+s:g}' if r[1] else f'H{x+s:g}V{y+s:g}') if not r[1] or True else ''
    if r[2]: p=p.replace(f'V{y+s:g}','')+f'A{A}{x:g} {y+s:g}'
    else: p+=f'H{x:g}'
    if r[3]: p=p[:p.rfind('H')] if p.endswith(f'H{x:g}') else p; p+=f'A{A}{x:g} {y:g}'
    elif r[0]: p+=f'A{A}{x+s:g} {y:g}'
    return p+'Z'
B={'피터 래빗':('베아트릭스 포터','#4f6f8f','#fff3d6'),'감자':('김동인','#8e2f20','#f3b8a0'),'엄지 공주':('안데르센','#11151c','#e9683a'),
'나비의 꿈':('방정환','#123a36','#8fc79a'),'성냥팔이 소녀':('안데르센','#55346b','#e88a97'),'미운 아기 오리':('안데르센','#1f5a52','#f0934a'),'인어 공주':('안데르센','#405f9e','#f3b8a0'),'눈의 여왕':('안데르센','#b8432f','#f7dfa6'),'운수 좋은 날':('현진건','#3f5b7d','#f5c451')}
def patt(t,w,h,cols=4,skip=0,op=1):
    a,g,p=B[t]; s=w/cols; import math; rows=math.ceil(h/s-1e-6); T=tiles(t,a,max(16,rows*cols+skip))[skip:]
    path=''.join(d(T[(r*cols+c)%len(T)],c*s,r*s,s) for r in range(rows) for c in range(cols))
    return f'<svg width="{w:g}" height="{h:g}" viewBox="0 0 {w:g} {h:g}" style="display: block" aria-hidden="true"><rect width="{w:g}" height="{h:g}" fill="{g}"/><path d="{path}" fill="{p}" fill-opacity="{op}"/></svg>'
def fit(t,base,w):
    n=len(t.replace(' ','')); return min(base,(w)/(max(1,len(t))*.93))
# ---- covers
def coverA(t,x,y,w):
    a,g,p=B[t];h=w*1.5;k=w/195;ph=w
    tl=f'<div class="kr" style="position: absolute; left: {18*k:.1f}px; right: {8*k:.1f}px; top: {w+16*k:.1f}px; font-size: {max(9,fit(t,23*k,w-22*k)):.1f}px; line-height: 1.35; font-weight: 600; color: {INK}; white-space: nowrap">{t}</div>'
    au=f'<div class="kr" style="position: absolute; left: {18*k:.1f}px; bottom: {15*k:.1f}px; font-size: {11.5*k:.1f}px; line-height: 1.3; color: #6b6d72">{a}</div>' if w>120 else ''
    return f'<div style="position: absolute; left: {x}px; top: {y}px; width: {w}px; height: {h:g}px; border-radius: {3 if w>120 else 2}px {8 if w>120 else 5}px {8 if w>120 else 5}px {3 if w>120 else 2}px; overflow: hidden; background: #fffdfa; box-shadow: 0 0 0 .5px rgba(32,38,49,.12), 0 {2*k+1:.1f}px {4*k+2:.1f}px rgba(32,38,49,.07), 0 {18*k:.1f}px {34*k:.1f}px -{8*k:.1f}px rgba(32,38,49,.24)">{patt(t,w,ph)}{tl}{au}<div style="position: absolute; left: 0; top: 0; bottom: 0; width: {9*k:.1f}px; background: linear-gradient(90deg, rgba(0,0,0,.10), rgba(0,0,0,0) 70%, rgba(0,0,0,.10) 92%, rgba(255,255,255,.18))"></div></div>'
def coverB(t,x,y,w):
    a,g,p=B[t];h=w*1.5;k=w/195;big=w>120
    lw=w*.66;lh=w*.40 if big else w*.36
    lab=f'<div style="position: absolute; left: {w*.2:.1f}px; top: {h*.56:.1f}px; width: {lw:.1f}px; height: {lh:.1f}px; background: #fbf6ea; border-radius: 1.5px; box-shadow: 0 .5px 0 rgba(255,255,255,.5), 0 0 0 {1.5*k:.1f}px rgba(0,0,0,.10), inset 0 0 {8*k:.1f}px rgba(120,90,40,.10); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: {5*k:.1f}px"><div class="kr" style="font-size: {max(7.5,fit(t,22*k,lw-10*k)):.1f}px; line-height: 1.25; font-weight: 600; color: {INK}; white-space: nowrap">{t}</div>'+(f'<div class="kr" style="font-size: {10.5*k:.1f}px; line-height: 1.3; color: #6d675c">{a}</div>' if big else '')+'</div>'
    weave=f'<div style="position: absolute; inset: 0; background-image: repeating-linear-gradient(0deg, rgba(0,0,0,.055) 0 .5px, rgba(255,255,255,.05) .5px 1.5px), repeating-linear-gradient(90deg, rgba(0,0,0,.05) 0 .5px, rgba(255,255,255,.05) .5px 1.5px)"></div>'
    light='<div style="position: absolute; inset: 0; background: linear-gradient(115deg, rgba(255,255,255,.20), rgba(255,255,255,0) 42%, rgba(0,0,0,.06))"></div>'
    hinge=f'<div style="position: absolute; left: 0; top: 0; bottom: 0; width: {20*k:.1f}px; background: linear-gradient(90deg, rgba(0,0,0,.16), rgba(255,255,255,.10) 35%, rgba(0,0,0,.02) 62%, rgba(0,0,0,.30) 80%, rgba(255,255,255,.22) 92%, rgba(255,255,255,0))"></div>'
    r=f'{3 if big else 2}px {7 if big else 4}px {7 if big else 4}px {3 if big else 2}px'
    pages=f'<div style="position: absolute; left: {x+3}px; top: {y+h-3:.1f}px; width: {w-5}px; height: {5*k+1:.1f}px; background: repeating-linear-gradient(0deg, #efe7d6 0 1px, #d9cfba 1px 1.6px); border-radius: 0 0 {4*k:.1f}px 2px; box-shadow: 0 {22*k:.1f}px {30*k:.1f}px -{4*k:.1f}px rgba(50,38,22,.42), 0 {5*k:.1f}px {8*k:.1f}px rgba(50,38,22,.20)"></div>'
    return pages+f'<div style="position: absolute; left: {x}px; top: {y}px; width: {w}px; height: {h:g}px; border-radius: {r}; overflow: hidden; box-shadow: 0 1px 2px rgba(50,38,22,.25)">{patt(t,w,h)}{weave}{lab}{light}{hinge}</div>'
def coverC(t,x,y,w):
    a,g,p=B[t];h=w*1.5;k=w/195;big=w>120;ph=w*1.0
    tl=f'<div class="kr" style="position: absolute; left: {16*k:.1f}px; top: {w+15*k:.1f}px; font-size: {max(9,fit(t,25*k,w-20*k)):.1f}px; line-height: 1.35; font-weight: 600; color: {p}; white-space: nowrap">{t}</div>'
    au=f'<div class="kr" style="position: absolute; left: {16*k:.1f}px; bottom: {15*k:.1f}px; font-size: {11.5*k:.1f}px; line-height: 1.3; color: {p}; opacity: .86">{a}</div>' if big else ''
    q=f'{12 if big else 8}px'
    return f'<div style="position: absolute; left: {x}px; top: {y}px; width: {w}px; height: {h:g}px; border-radius: {q}; overflow: hidden; background: {g}; box-shadow: 0 {22*k:.1f}px {40*k:.1f}px -{10*k:.1f}px {g}99, 0 {3*k:.1f}px {8*k:.1f}px {g}33">{patt(t,w,ph)}{tl}{au}</div>'
# ---- icons
def ic(p,s=22,c='currentColor',w=1.6,f='none'): return f'<svg width="{s}" height="{s}" viewBox="0 0 24 24" fill="{f}" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display: block; flex: none">{p}</svg>'
SUN='<path d="M2 17H22M6 17a6 6 0 0 1 12 0"/>';USER='<circle cx="12" cy="8.500" r="3.500"/><path d="M5.500 19.500c.6-3.400 3.200-5 6.500-5s5.900 1.600 6.500 5"/>'
BOOK='<path d="M12 6.500C10 5 7 4.500 3 4.800V18.500C7 18.200 10 18.700 12 20C14 18.700 17 18.200 21 18.500V4.800C17 4.500 14 5 12 6.500ZM12 6.500V20"/>';LAY='<path d="M12 3.500L21 8L12 12.500L3 8ZM3.500 12.200L12 16.500L20.500 12.200M3.500 16.200L12 20.500L20.500 16.200"/>'
ARR='<path d="M5 12H19M13 6L19 12L13 18"/>';LEFT='<path d="M15 5L8 12L15 19"/>';DN='<path d="M6 9L12 15L18 9"/>';RT='<path d="M9 5L16 12L9 19"/>';MARK='<path d="M6.500 4H17.500V20L12 16L6.500 20Z"/>';MENU='<path d="M4 7H20M4 12H20M4 17H20"/>';PLUS='<path d="M12 5V19M5 12H19"/>'
GRID='<rect x="4" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="4" width="6.500" height="6.500" rx="1.500"/><rect x="4" y="13.500" width="6.500" height="6.500" rx="1.500"/><rect x="13.500" y="13.500" width="6.500" height="6.500" rx="1.500"/>';LIST='<path d="M9 6.500H20M9 12H20M9 17.500H20M4.500 6.500H4.600M4.500 12H4.600M4.500 17.500H4.600"/>';SPK='<path d="M4 9.500V14.500H7.500L12 18.500V5.500L7.500 9.500ZM15.500 9a4 4 0 0 1 0 6M18 6.500a7.500 7.500 0 0 1 0 11"/>'
MORE='<path d="M12 5.500V5.600M12 12V12.100M12 18.500V18.600"/>';SCAN='<path d="M4 8V4H8M16 4H20V8M20 16V20H16M8 20H4V16"/><circle cx="12" cy="12" r="2.500"/>'
def P(x,y,inner,extra=''): return f'<div style="position: absolute; left: {x}px; top: {y}px; {extra}">{inner}</div>'
def status(c=INK): return P(32,17,f'<span style="font: 600 15px/18px Inter,sans-serif; color: {c}">5:37</span>')+P(318,20,f'<svg width="46" height="14" viewBox="0 0 46 14" aria-hidden="true"><g fill="{c}"><rect x="0" y="8" width="3" height="5" rx="1"/><rect x="4.500" y="5.500" width="3" height="7.500" rx="1"/><rect x="9" y="3" width="3" height="10" rx="1"/><rect x="21" y="2" width="21" height="11" rx="3.500"/><rect x="43.400" y="5.500" width="1.800" height="4" rx=".9"/></g></svg>')
def header(v):
    ac=v['ac'];dots=''.join(f'<i style="width: 6px; height: 6px; border-radius: 3px; background: {ac if s else v["dot"]}"></i>' for s in (1,1,0))
    dots2=f'<i style="width: 6px; height: 6px; border-radius: 3px; background: {ac}"></i><i style="width: 6px; height: 6px; border-radius: 3px; background: {ac}"></i><i style="width: 8px; height: 8px; border-radius: 4px; border: 1.5px solid {ac}"></i>'
    return P(22,68,f'{ic(SUN,24,v["ic"])}<span style="font: 600 15px/20px Inter,sans-serif; color: {v["ink"]}">4</span>','display: flex; align-items: center; gap: 6px; height: 28px')+P(0,64,f'<span style="display: flex; gap: 14px; align-items: center">{dots}</span><span class="fr" style="font-size: 25px; line-height: 36px; font-weight: 600; letter-spacing: -.015em; color: {v["ink"]}">Noeul</span><span style="display: flex; gap: 13px; align-items: center">{dots2}</span>',f'width: {W}px; display: flex; justify-content: center; align-items: center; gap: 20px')+P(334,64,ic(USER,20,v['ink']),f'width: 36px; height: 36px; border-radius: 18px; display: flex; align-items: center; justify-content: center; {v["round"]}')
def nav(v,on):
    def it(l,i,a): return f'<div style="display: flex; align-items: center; gap: 9px; height: 46px; padding: 0 19px; border-radius: 23px; font: 600 15px/20px Inter,sans-serif; {v["on"] if a else "color: "+v["mut"]}">{ic(i,19)}{l}</div>'
    return f'<div style="position: absolute; left: 0; right: 0; bottom: 0; height: 150px; background: linear-gradient(180deg, {v["bg0"]}, {v["bg"]} 72%)"></div>'+P(0,797,f'<div style="display: flex; padding: 4px; border-radius: 27px; {v["pill"]}">{it("Read",BOOK,on==0)}{it("Learn",LAY,on==1)}</div>',f'width: {W}px; display: flex; justify-content: center')
def phone(v,inner,bg=None): return f'<div class="ph" style="background: {bg or v["page"]}; color: {v["ink"]}">{v.get("over","")}{inner}</div>'
def seg(v,items,on,w,h=38):
    n=len(items);iw=(w-6)/n
    return f'<div style="display: flex; padding: 3px; width: {w}px; height: {h}px; border-radius: {v["r"]}px; {v["seg"]}">'+''.join(f'<div style="flex: 1; display: flex; align-items: center; justify-content: center; gap: 5px; border-radius: {v["r"]-3}px; font: {600 if i==on else 500} 14px/20px Inter,sans-serif; {v["thumb"] if i==on else "color: "+v["mut"]}">{t}</div>' for i,t in enumerate(items))+'</div>'
def home(v):
    cv=v['cover']; o=status(v['ink'])+header(v)
    o+=P(0,118,'Continue reading',f'width: {W}px; text-align: center; font: 500 14px/20px Inter,sans-serif; color: {v["mut"]}')
    o+=cv('엄지 공주',-100,184,150)+cv('감자',340,184,150)+cv('피터 래빗',97.5,150,195)
    o+=v['prog']
    o+=P(20,518,f'Resume{ic(ARR,19)}',f'width: 350px; height: 52px; display: flex; align-items: center; justify-content: center; gap: 9px; font: 600 16px/22px Inter,sans-serif; border-radius: {v["br"]}px; {v["btn"]}')
    o+=P(20,597,'Your shelf',f'font: 600 23px/32px Fraunces,serif; letter-spacing: -.01em; color: {v["ink"]}')
    o+=P(258,595,seg(v,[ic(GRID,17),ic(LIST,17)],0,72,36))+P(344,600,ic(PLUS,25,v['ink']))
    o+=P(20,642,f'<span>My books</span><span style="color: {v["ink"]}; font-weight: 600; position: relative">Library<i style="position: absolute; left: 0; right: 0; bottom: -1px; height: 2px; border-radius: 1px; background: {v["ac"]}"></i></span><span>Songs</span>',f'width: 350px; height: 32px; display: flex; gap: 24px; font: 500 15px/21px Inter,sans-serif; color: {v["mut"]}; border-bottom: 1px solid {v["line"]}')
    o+=P(20,688,'<span>Lower Intermediate</span><span>8</span>',f'width: 350px; display: flex; justify-content: space-between; font: 500 13px/18px Inter,sans-serif; color: {v["mut"]}')
    for i,t in enumerate(('나비의 꿈','인어 공주','성냥팔이 소녀','미운 아기 오리')): o+=cv(t,20+i*90,716,80)
    return phone(v,o+nav(v,0))
def reader(v):
    hw=v['lvl']; o=status(v['ink'])
    o+=P(14,64,f'{ic(LEFT,22)}<span class="kr" style="font-size: 16px; font-weight: 600">피터 래빗</span>{ic(DN,15,v["mut"])}',f'display: flex; align-items: center; gap: 8px; height: 32px; color: {v["ink"]}')
    o+=P(258,64,ic(SCAN,21)+ic(MARK,21)+ic(MENU,22),f'width: 112px; display: flex; justify-content: space-between; align-items: center; height: 32px; color: {v["ink"]}')
    o+=v['tr']
    o+=P(0,196,'피터 래빗',f'width: {W}px; text-align: center; font: 600 27px/38px "Noto Serif KR",serif; opacity: {v["dim"]}'.replace('"',"'"))+P(0,238,'베아트릭스 포터',f"width: {W}px; text-align: center; font: 400 15px/22px 'Noto Serif KR',serif; opacity: {v['dim']}")
    L=lambda t,c,g='': f'<span style="position: relative; {hw(c)}">{t}'+(f'<span style="position: absolute; left: 50%; top: 100%; transform: translateX(-50%); margin-top: -1px; font: 500 10.5px/13px Inter,sans-serif; color: {v["mut"]}; white-space: nowrap; border: 0">{g}</span>' if g else '')+'</span>'
    a=f'옛날 {L("옛적에",2,"old days")} 네 마리 작은 <span style="{v["tap"]}">토끼가</span> 있었답니다.'
    o+=P(24,292,a,f"width: 350px; font: 400 17.5px/34px 'Noto Serif KR',serif; color: {v['ink']}; white-space: nowrap; letter-spacing: -.01em")
    ls=['그들의 이름은—','플롭시,','몹시,','코튼 테일,','그리고 피터였어요.',f'그들은 엄마랑 {L("커다란",0)} {L("전나무",2)} {L("뿌리",1)} 밑 모래']
    o+=P(24,344,''.join(f'<div>{x}</div>' for x in ls),f"width: 350px; font: 400 17.5px/46px 'Noto Serif KR',serif; color: {v['ink']}; opacity: {v['dim']}; white-space: nowrap; letter-spacing: -.01em")
    o+=v['panel']
    return phone(v,o+P(143,859,'',f'width: 104px; height: 4px; border-radius: 2px; background: {v["ink"]}; opacity: .8'),v.get('rpage'))
WORDS=[('토끼','rabbit','피터 래빗','seen once',1),('나비','','나비의 꿈','seen twice',2),('성냥','','성냥팔이 소녀','seen once',1),('바다','','인어 공주','seen 3 times',3),('감자','','감자','seen once',1)]
def learn(v):
    o=status(v['ink'])+header(v)
    o+=P(18,120,seg(v,['Today <span style="opacity: .6">5</span>','Learning','Long-term'],0,322,40))+P(346,128,ic(MORE,24,v['ink'],2.6))
    o+=P(20,174,f'<div style="padding: 0 13px; height: 30px; border-radius: 15px; {v["on"]}">Recent</div><div style="padding: 0 13px; height: 30px; border-radius: 15px; {v["chip"]}">Most useful</div>','display: flex; gap: 8px; font: 500 13px/30px Inter,sans-serif')
    o+=P(20,220,f'<span style="display: flex; gap: 7px; align-items: center"><span style="color: {v["no"]}">{ic("<path d=\'M19 12H5M11 6L5 12L11 18\'/>",16)}</span>Don’t know</span><span style="display: flex; gap: 7px; align-items: center">Know<span style="color: {v["yes"]}">{ic(ARR,16)}</span></span>',f'width: 350px; display: flex; justify-content: space-between; font: 500 13px/20px Inter,sans-serif; color: {v["mut"]}')
    o+=P(20,262,'<span>New words</span><span>5</span>',f'width: 350px; display: flex; justify-content: space-between; font: 600 13px/18px Inter,sans-serif; color: {v["mut"]}')
    return phone(v,o+v['rows'](v)+nav(v,1))
def dots(v,n,c=None): return '<span style="display: flex; gap: 5px">'+''.join(f'<i style="width: 6px; height: 6px; border-radius: 3px; {"background: "+(c or v["ac"]) if i<n else "box-shadow: inset 0 0 0 1.2px "+v["mut2"]}"></i>' for i in range(4))+'</span>'
base=dict(ink=INK,mut='#5c5e63',mut2='#a9abb0',ac=INK,ic='#5c5e63',dot='#d2d0d0',line='#e9e6e5',bg=PAPER,bg0='rgba(251,249,248,0)',page=PAPER,r=12,br=14,no='#b32d2d',yes='#2a7a3d')
LV=['#2a7a3d','#a8520f','#b32d2d']
# ===== A crisp
def rowsA(v):
    o=''
    for i,(w,m,b,s,n) in enumerate(WORDS):
        y=290+i*92
        mm=f'<div style="font: 500 15px/20px Inter,sans-serif">{m}</div>' if m else '<div style="width: 62px; height: 8px; margin: 6px 0; border-radius: 4px; background: #e9e5e3"></div>'
        o+=P(20,y,f'<div style="display: flex; flex-direction: column; gap: 3px"><div class="kr" style="font-size: 24px; line-height: 32px; font-weight: 600">{w}</div>{mm}<div style="font: 400 12.5px/17px Inter,\'Noto Serif KR\',sans-serif; color: {v["mut"]}">{b} · {s}</div></div>{dots(v,n)}',f'width: 350px; height: 92px; display: flex; align-items: center; justify-content: space-between; border-top: 1px solid {v["line"]}')
    return o
A=dict(base,cover=coverA,round='background: #fff; box-shadow: 0 0 0 1px #e9e6e5',
 on=f'background: {INK}; color: #fff',pill='background: #fff; box-shadow: 0 0 0 .5px rgba(32,38,49,.10), 0 2px 4px rgba(32,38,49,.05), 0 14px 32px -6px rgba(32,38,49,.20)',
 seg='background: #f1eeec',thumb=f'background: #fff; color: {INK}; box-shadow: 0 0 0 .5px rgba(32,38,49,.08), 0 1px 3px rgba(32,38,49,.10)',btn=f'background: {INK}; color: #fff',
 chip='box-shadow: inset 0 0 0 1px #e4e2e2; color: #44474b',
 prog=P(20,476,f'<div style="display: flex; justify-content: space-between; font: 500 13px/18px Inter,sans-serif; color: #5c5e63"><span style="color: {INK}; font-weight: 600">18%</span><span>529 words</span></div><div style="height: 3px; border-radius: 2px; background: #ebe8e6; margin-top: 8px"><div style="width: 18%; height: 3px; border-radius: 2px; background: {INK}"></div></div>','width: 350px'),
 dim=.42,lvl=lambda c:f'color: {LV[c]}',tap=f'background: {INK}; color: #fff; border-radius: 6px; padding: 3px 5px 4px; margin: 0 -2px',
 tr=P(0,108,f'<div style="padding: 13px 24px; font: 400 14.5px/21px Inter,sans-serif; color: {INK}">Once upon a time, there were four little rabbits.</div>','width: 390px; border-top: 1px solid #eceaea; border-bottom: 1px solid #eceaea; background: #fff'),
 panel=P(0,668,f'<div style="width: 36px; height: 4px; border-radius: 2px; background: #dcd9d7; margin: 9px auto 13px"></div><div style="padding: 0 24px; display: flex; justify-content: space-between; align-items: flex-start"><div><div class="kr" style="font-size: 34px; line-height: 44px; font-weight: 600">토끼</div><div style="display: flex; align-items: center; gap: 9px; font: 400 14px/20px Inter,sans-serif; color: #5c5e63; margin-top: 2px">tokki{ic(SPK,18)}</div></div>{ic(MARK,23)}</div><div style="margin: 15px 24px 0; padding-top: 15px; border-top: 1px solid #eceaea; display: flex; align-items: center; gap: 11px"><span style="font: 600 11.5px/22px Inter,sans-serif; padding: 0 8px; border-radius: 6px; background: #f1eeec; color: #44474b">Noun</span><span style="font: 400 18px/24px Inter,sans-serif">rabbit</span></div>','width: 390px; height: 207px; background: #fff; border-radius: 22px 22px 0 0; box-shadow: 0 -.5px 0 rgba(32,38,49,.12), 0 -16px 40px -8px rgba(32,38,49,.12)'),rows=rowsA)
# ===== B cloth
grain='<svg width="390" height="875" style="position: absolute; left: 0; top: 0; opacity: .22; mix-blend-mode: multiply" aria-hidden="true"><filter id="gr"><feTurbulence type="fractalNoise" baseFrequency=".85" numOctaves="2" stitchTiles="stitch"/><feColorMatrix values="0 0 0 0 .45  0 0 0 0 .38  0 0 0 0 .28  0 0 0 .55 -.12"/></filter><rect width="390" height="875" filter="url(#gr)"/></svg>'
lift='box-shadow: inset 0 1px 0 rgba(255,255,255,.9), 0 1px 2px rgba(60,46,28,.10), 0 10px 22px -8px rgba(60,46,28,.18)'
def rowsB(v):
    o=''
    for i,(w,m,b,s,n) in enumerate(WORDS):
        y=290+i*94
        mm=f'<div style="font: 500 15px/20px Inter,sans-serif">{m}</div>' if m else '<div style="width: 74px; height: 14px; margin: 3px 0; border-radius: 3px; background: #ece3d2; box-shadow: inset 0 1px 2px rgba(60,46,28,.14)"></div>'
        o+=P(20,y,f'<div style="display: flex; flex-direction: column; gap: 2px"><div class="kr" style="font-size: 23px; line-height: 30px; font-weight: 600">{w}</div>{mm}<div style="font: 400 12px/16px Inter,\'Noto Serif KR\',sans-serif; color: {v["mut"]}">{b} · {s}</div></div>{dots(v,n)}',f'width: 350px; height: 84px; padding: 0 18px; display: flex; align-items: center; justify-content: space-between; border-radius: 10px; background: #fffdf8; {lift}')
    return o
Bv=dict(base,cover=coverB,over=grain,page='#f9f6f1',bg='#f9f6f1',bg0='rgba(249,246,241,0)',mut='#615b51',mut2='#b3aa9b',ic='#615b51',dot='#d8cfc0',line='#e6ddce',r=12,br=14,
 round=f'background: #fffdf8; {lift}',on=f'background: linear-gradient(180deg, #2c3341, {INK}); color: #fff; box-shadow: inset 0 1px 0 rgba(255,255,255,.14), 0 2px 5px rgba(32,38,49,.28)',
 pill='background: #fffdf8; box-shadow: inset 0 1px 0 #fff, 0 1px 2px rgba(60,46,28,.14), 0 16px 34px -8px rgba(60,46,28,.36)',
 seg='background: #ebe3d5; box-shadow: inset 0 1px 3px rgba(60,46,28,.14)',thumb=f'background: #fffdf8; color: {INK}; box-shadow: inset 0 1px 0 #fff, 0 1px 3px rgba(60,46,28,.22)',
 btn=f'background: linear-gradient(180deg, #2f3645, {INK} 70%); color: #fff; box-shadow: inset 0 1px 0 rgba(255,255,255,.16), 0 1px 2px rgba(32,38,49,.3), 0 12px 22px -8px rgba(32,38,49,.5)',
 chip=f'background: #fffdf8; color: #4b463d; box-shadow: 0 1px 2px rgba(60,46,28,.14)',
 prog=P(20,478,f'<div style="display: flex; justify-content: space-between; font: 500 13px/18px Inter,sans-serif; color: #615b51"><span style="color: {INK}; font-weight: 600">18%</span><span>529 words</span></div><div style="height: 6px; border-radius: 3px; background: #e8dfcf; box-shadow: inset 0 1px 2px rgba(60,46,28,.20); margin-top: 6px"><div style="width: 18%; height: 6px; border-radius: 3px; background: linear-gradient(180deg, #3a4254, {INK})"></div></div>','width: 350px'),
 dim=.45,lvl=lambda c:f'color: {LV[c]}',tap='background: #e3cfb4; border-radius: 4px; padding: 3px 5px 4px; margin: 0 -2px; box-shadow: inset 0 -1px 0 rgba(90,60,20,.18)',
 tr=P(12,106,f'<div style="padding: 13px 16px; font: 400 14.5px/21px Inter,sans-serif">Once upon a time, there were four little rabbits.</div>',f'width: 366px; border-radius: 12px; background: #fffdf8; {lift}'),
 panel=P(12,662,f'<div style="padding: 20px 20px 0; display: flex; justify-content: space-between; align-items: flex-start"><div><div class="kr" style="font-size: 34px; line-height: 44px; font-weight: 600">토끼</div><div style="display: flex; align-items: center; gap: 9px; font: 400 14px/20px Inter,sans-serif; color: #615b51; margin-top: 2px">tokki{ic(SPK,18)}</div></div>{ic(MARK,23)}</div><div style="margin: 15px 20px 0; padding-top: 15px; border-top: 1px solid #ebe3d5; display: flex; align-items: center; gap: 11px"><span style="font: 600 11.5px/22px Inter,sans-serif; padding: 0 8px; border-radius: 6px; background: #efe8da; color: #4b463d">Noun</span><span style="font: 400 18px/24px Inter,sans-serif">rabbit</span></div>','width: 366px; height: 184px; background: #fffdf8; border-radius: 20px; box-shadow: inset 0 1px 0 #fff, 0 1px 3px rgba(60,46,28,.14), 0 24px 48px -10px rgba(60,46,28,.38)'),rows=rowsB)
# ===== C tint
BL='#35506c'
def rowsC(v):
    o=''
    for i,(w,m,b,s,n) in enumerate(WORDS):
        y=290+i*92;a,g,p=B[b]
        mm=f'<div style="font: 500 15px/20px Inter,sans-serif">{m}</div>' if m else f'<div style="width: 70px; height: 12px; margin: 4px 0; border-radius: 6px; background: {g}; opacity: .16"></div>'
        o+=P(20,y,f'<div style="display: flex; gap: 16px; align-items: center"><div style="width: 48px; height: 64px; border-radius: 7px; overflow: hidden; box-shadow: 0 6px 12px -4px {g}88">{patt(b,48,64,3)}</div><div style="display: flex; flex-direction: column; gap: 2px"><div class="kr" style="font-size: 23px; line-height: 30px; font-weight: 600">{w}</div>{mm}<div style="font: 400 12.5px/17px Inter,\'Noto Serif KR\',sans-serif; color: {v["mut"]}">{b} · {s}</div></div></div>{dots(v,n,g)}',f'width: 350px; height: 92px; display: flex; align-items: center; justify-content: space-between')
    return o
C=dict(base,cover=coverC,ac=BL,ink='#1d2733',mut='#566069',mut2='#a3adb6',ic=BL,dot='#c9d1d8',line='#dfe4e8',page='linear-gradient(180deg, #d3dde6 0, #e6ebef 260px, #fbf9f8 560px)',r=14,br=26,
 round='background: rgba(255,255,255,.66)',on=f'background: {BL}; color: #fff8e6',pill='background: rgba(255,255,255,.94); box-shadow: 0 14px 34px -8px rgba(53,80,108,.42), 0 2px 5px rgba(53,80,108,.10)',
 seg='background: rgba(53,80,108,.10)',thumb=f'background: #fff; color: #1d2733; box-shadow: 0 1px 4px rgba(53,80,108,.18)',btn=f'background: {BL}; color: #fff8e6; box-shadow: 0 14px 26px -10px rgba(53,80,108,.7)',
 chip='background: rgba(255,255,255,.7); color: #3d4852',
 prog=P(20,476,f'<div style="display: flex; justify-content: space-between; font: 500 13px/18px Inter,sans-serif; color: #566069"><span style="color: {BL}; font-weight: 600">18%</span><span>529 words</span></div><div style="height: 5px; border-radius: 3px; background: rgba(53,80,108,.15); margin-top: 7px"><div style="width: 18%; height: 5px; border-radius: 3px; background: {BL}"></div></div>','width: 350px'),
 dim=.42,lvl=lambda c:f'color: {LV[c]}',tap=f'background: {BL}; color: #fff8e6; border-radius: 8px; padding: 3px 6px 4px; margin: 0 -3px',rpage='linear-gradient(180deg, #dbe3ea 0, #f3f4f5 170px, #fbf9f8 300px)',
 tr=P(24,112,f'<div style="font: 400 14.5px/21px Inter,sans-serif; color: {BL}">Once upon a time, there were four little rabbits.</div>','width: 342px'),
 panel=P(0,646,f'<div style="height: 32.5px; overflow: hidden">{patt("피터 래빗",390,32.5,12)}</div><div style="padding: 17px 24px 0; display: flex; justify-content: space-between; align-items: flex-start"><div><div class="kr" style="font-size: 34px; line-height: 44px; font-weight: 600">토끼</div><div style="display: flex; align-items: center; gap: 9px; font: 400 14px/20px Inter,sans-serif; color: #566069; margin-top: 2px">tokki<span style="color: {BL}">{ic(SPK,18)}</span></div></div><span style="color: {BL}">{ic(MARK,23)}</span></div><div style="margin: 16px 24px 0; display: flex; align-items: center; gap: 11px"><span style="font: 600 11.5px/22px Inter,sans-serif; padding: 0 9px; border-radius: 11px; background: #dfe7ee; color: {BL}">Noun</span><span style="font: 400 18px/24px Inter,sans-serif">rabbit</span></div>','width: 390px; height: 229px; background: #fff; border-radius: 24px 24px 0 0; overflow: hidden; box-shadow: 0 -18px 44px -10px rgba(53,80,108,.28)'),rows=rowsC)
def doc(title,name,line,phones):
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
<link href="https://fonts.googleapis.com/css2?family=Fraunces:opsz,wght@9..144,500;9..144,600&family=Inter:wght@400;500;600&family=Noto+Serif+KR:wght@400;500;600&display=swap" rel="stylesheet">
<style>
body{{margin:0}}
.bd{{box-sizing:border-box;width:1370px;height:1060px;padding:52px 60px;background:#e9e6e3;color:{INK};font-family:Inter,sans-serif;-webkit-font-smoothing:antialiased}}
.bd *{{box-sizing:border-box}}
.ph{{position:relative;width:{W}px;height:{H}px;border-radius:46px;overflow:hidden;flex:none;isolation:isolate}}
.kr{{font-family:'Noto Serif KR',serif}}
.fr{{font-family:Fraunces,serif}}
</style>
</helmet>
<div class="bd">
<div style="display: flex; align-items: baseline; gap: 16px; height: 52px; font-size: 16px; color: #44474b"><span class="fr" style="font-size: 28px; font-weight: 600; color: {INK}">{name}</span><span>{line}</span></div>
<div style="display: flex; gap: 40px">
{chr(10).join(phones)}
</div>
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":1370,"height":1060}}}}'>
class Component extends DCLogic {{
  renderVals() {{ return {{}}; }}
}}
</script>
</body>
</html>
'''
import json,os
U=json.load(open('urls.json')) if os.path.exists('urls.json') else {'home':'home.jpg','lookup':'lookup.jpg','learn':'learn.jpg'}
today=[f'<div class="ph"><img src="{U[k]}" alt="{al}" style="display: block; width: 390px; height: 875px; object-fit: cover"></div>' for k,al in (('home','Home today'),('lookup','Reader today'),('learn','Learn today'))]
D={'Main':doc('Today','Today','The app as it is now.',today),
'Crisp':doc('A Crisp','A · Crisp','Same app, sharper. Finer type, cleaner edges, calmer spacing.',[home(A),reader(A),learn(A)]),
'Cloth':doc('B Cloth','B · Cloth','Same app, tactile. Woven covers, paper labels, soft light.',[home(Bv),reader(Bv),learn(Bv)]),
'Tint':doc('C Tint','C · Tint','Same app, warmed by the book you’re in. Its colour tints the page.',[home(C),reader(C),learn(C)])}
for n,s in D.items(): open(f'project/{n}.dc.html','w',encoding='utf-8').write(s)
