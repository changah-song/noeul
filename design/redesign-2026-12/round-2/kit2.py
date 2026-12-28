"""Round 2 parts: classic covers, article art, album art and the pill bar."""
from kit import *
F="family=Inter:wght@400;500;600;700;800&family=Noto+Sans+SC:wght@500;700;800&family=Noto+Sans+KR:wght@500;700;800&family=Noto+Serif+SC:wght@500;600;700&family=Noto+Serif+KR:wght@600;700&family=League+Gothic"
S="Inter,'Noto Sans SC','Noto Sans KR',system-ui,sans-serif"; R="'Noto Serif SC',serif"; KS="'Noto Serif KR',serif"
K='#111214'; M='#63666c'; SF='#f3f4f6'; LN='#e8eaed'
B.update({'呐喊':('鲁迅','#1f5a52','#f0934a'),'彷徨':('鲁迅','#2c447a','#f7dfa6'),'孔乙己':('鲁迅','#884a37','#f3b8a0'),'沉沦':('郁达夫','#37204a','#f0934a'),'狂人日记':('鲁迅','#11151c','#e9683a'),'阿Q正传':('鲁迅','#57723b','#f7dfa6'),'现代短文选':('选集','#405f9e','#f3b8a0'),'平民千字课':('陶行知','#ad6a2e','#fff3d6')})
I.update(heart='<path d="M12 20C7 16 3.500 13 3.500 9A4.500 4.500 0 0 1 12 7A4.500 4.500 0 0 1 20.500 9C20.500 13 17 16 12 20Z"/>',shuf='<path d="M4 7H7.500L16.500 17H20M4 17H7.500L10 14.200M14 9.800L16.500 7H20M17.500 4.500L20 7L17.500 9.500M17.500 14.500L20 17L17.500 19.500"/>',play='<path d="M8 5.500V18.500L18.500 12Z"/>',find='<circle cx="11" cy="11" r="6.500"/><path d="M16 16L20.500 20.500"/>',link='<path d="M10 14a4 4 0 0 0 5.700 0l3-3A4 4 0 0 0 13 5.300l-1 1M14 10a4 4 0 0 0-5.700 0l-3 3A4 4 0 0 0 11 18.700l1-1"/>',img='<rect x="3.500" y="5" width="17" height="14" rx="2.500"/><path d="M4 16.500L9 12L13 15.500L15.500 13.500L20 17"/><circle cx="15.500" cy="9.300" r="1.300"/>',pen='<path d="M4 20L5 15.500L16 4.500L19.500 8L8.500 19Z"/>',x='<path d="M6 6L18 18M18 6L6 18"/>',lines='<path d="M4 7H20M4 12H15M4 17H18"/>')
def ART(k):
    c=lambda x,y,r,f: f'<circle cx="{x}" cy="{y}" r="{r}" fill="{f}"/>'
    cl=lambda x,y,s,f: f'<g transform="translate({x} {y}) scale({s})" fill="{f}"><rect x="0" y="8" width="34" height="11" rx="5.500"/><circle cx="12" cy="9" r="7"/><circle cx="22" cy="7" r="9"/></g>'
    A={'xyj':('#b23a22',c(74,96,33,'#f5b93a')+'<path d="M20 152L100 50" stroke="#3a1208" stroke-width="5.500" stroke-linecap="round"/><path d="M20 152L27 143M93 59L100 50" stroke="#fbe9c8" stroke-width="5.500" stroke-linecap="round"/>'+c(14,164,22,'#fbe9c8')+c(44,158,20,'#fbe9c8')+c(76,166,24,'#fbe9c8')+c(108,160,20,'#fbe9c8')),
    'sgyy':('#1d3a5f',''.join(f'<path d="M{x} {y}V180" stroke="#0e2238" stroke-width="3.500"/><path d="M{x} {y}H{x+30}L{x+22} {y+17}L{x+30} {y+34}H{x}Z" fill="{f}"/>' for x,y,f in((14,112,'#e6a832'),(46,72,'#d9482b'),(80,96,'#f3e2bd')))),
    'lzzy':('#1c3430',c(34,74,19,'#f2e3b3')+'<path d="M78 0V84" stroke="#0c1d1a" stroke-width="2.500"/><rect x="66" y="82" width="24" height="7" rx="2" fill="#f2e3b3"/><rect x="56" y="88" width="44" height="50" rx="16" fill="#e2673a"/><path d="M70 89V137M86 89V137" stroke="#a83f1c" stroke-width="2.500"/><rect x="66" y="137" width="24" height="7" rx="2" fill="#f2e3b3"/><path d="M78 144V164" stroke="#f2e3b3" stroke-width="3"/>'),
    'hgd':('#e0ad33','<path d="M40 122L44 84Q60 76 76 84L80 122Z" fill="#17171b"/><ellipse cx="60" cy="124" rx="48" ry="11" fill="#17171b"/><path d="M36 130Q42 160 58 168M84 130Q78 160 62 168" stroke="#17171b" stroke-width="2.500" fill="none"/><path d="M42 112H79" stroke="#b23a22" stroke-width="5"/>'),
    'guw':('#5d4585',''.join(cl(x,y,.92,f) for x,y,f in((8,66,'#f3d9e6'),(44,58,'#c7b3e6'),(80,68,'#f3d9e6'),(-8,98,'#c7b3e6'),(30,92,'#f3d9e6'),(70,100,'#c7b3e6'),(6,130,'#f3d9e6'),(46,126,'#c7b3e6'),(82,134,'#f3d9e6')))),
    'chn':('#cf5570','<path d="M38 0L50 134M84 0L78 134" stroke="#fbe3d6" stroke-width="2.500"/><path d="M42 134Q64 62 88 134Z" fill="#1d3a5f"/><path d="M54 100Q64 84 75 100L72 108H57Z" fill="#f5c451"/><circle cx="65" cy="80" r="8" fill="#2a1518"/><rect x="40" y="133" width="50" height="5.500" rx="2.500" fill="#fbe3d6"/>'),
    'shk':('#23453a','<circle cx="54" cy="112" r="29" fill="#cfe3d6" stroke="#f2e3b3" stroke-width="8"/><path d="M77 135L100 160" stroke="#f2e3b3" stroke-width="11" stroke-linecap="round"/>'),
    'tri':('#1c6f80','<path d="M12 168C40 150 20 126 48 122S74 104 82 92" stroke="#f2e3b3" stroke-width="4.500" stroke-dasharray="9 8" stroke-linecap="round" fill="none"/><path d="M78 72L102 96M102 72L78 96" stroke="#f0653a" stroke-width="9" stroke-linecap="round"/>'),
    'frk':('#2a2a35','<path d="M70 70L36 122H57L46 170L90 108H66L82 70Z" fill="#f5d03b"/>'),
    'moon':('#23264f',c(78,112,54,'#dcdde8')+c(58,92,10,'#bfc1d3')+c(92,122,14,'#bfc1d3')+c(64,134,7,'#bfc1d3')+c(96,86,6,'#bfc1d3')+c(20,40,1.600,'#fff')+c(50,24,1.300,'#fff')+c(100,34,1.600,'#fff')+c(14,78,1.300,'#fff')),
    'dun':('#e0a458','<path d="M0 118Q40 84 78 108T130 92V180H0Z" fill="#b8703a"/><path d="M0 150Q50 122 130 146V180H0Z" fill="#8a4a24"/><path d="M58 134V120a9 9 0 0 1 18 0V136ZM86 136V124a8 8 0 0 1 16 0V140Z" fill="#3c1d0f"/>'+c(30,52,15,'#fbe9c8')),
    'pot':('#b9341f','<circle cx="60" cy="100" r="46" fill="#e9e2d6"/><path d="M60 62A38 38 0 0 1 60 138A19 19 0 0 1 60 100A19 19 0 0 0 60 62Z" fill="#e2522d"/><path d="M60 62A38 38 0 0 0 60 138A19 19 0 0 1 60 100A19 19 0 0 0 60 62Z" fill="#f6efdc"/>'+c(68,82,4,'#7d1d0d')+c(76,112,4,'#7d1d0d')+c(46,92,4,'#6a9a5b')+c(44,114,4,'#6a9a5b'))}
    return A[k]
CL={'xyj':('西游记','吴承恩','zh','#fff3dc'),'sgyy':('三国演义','罗贯中','zh','#f3e2bd'),'lzzy':('聊斋志异','蒲松龄','zh','#f2e3b3'),'hgd':('홍길동전','허균','ko','#17171b'),'guw':('구운몽','김만중','ko','#f3d9e6'),'chn':('춘향전','작자 미상','ko','#ffffff'),'shk':('Sherlock Holmes','Arthur Conan Doyle','en','#f2e3b3'),'tri':('Treasure Island','R. L. Stevenson','en','#fff3dc'),'frk':('Franken- stein','Mary Shelley','en','#f5d03b')}
def classic(k,w,r=7,sh='0 8px 20px -8px rgba(0,0,0,.45)'):
    t,a,l,ink=CL[k]; bg,art=ART(k); z=w/120; h=w*1.5
    if l=='en': tt=f'<div style="position: absolute; left: {9*z:.1f}px; right: {8*z:.1f}px; top: {8*z:.1f}px; font: 400 {(24 if k!="frk" else 27)*z:.1f}px/.92 \'League Gothic\',Impact,sans-serif; letter-spacing: .005em; color: {ink}">{t.replace("- ","-<br>")}</div>'
    else: tt=f'<div style="position: absolute; left: {9*z:.1f}px; top: {8*z:.1f}px; font: 700 {min(24,82/len(t))*z:.1f}px/1.2 {R if l=="zh" else KS}; color: {ink}; white-space: nowrap">{t}</div>'
    return f'<div role="img" aria-label="{t.replace("- ","")}, {a}" style="position: relative; flex: none; width: {w:g}px; height: {h:g}px; border-radius: {r}px; overflow: hidden; background: {bg}; box-shadow: {sh}"><svg width="{w:g}" height="{h:g}" viewBox="0 0 120 180" style="display: block" aria-hidden="true">{art}</svg>{tt}</div>'
def art(k,w,h,r=10,ex=''):
    bg,a=ART(k); return f'<div style="position: relative; flex: none; width: {w:g}px; height: {h:g}px; border-radius: {r}px; overflow: hidden; background: {bg}; {ex}"><svg width="{w:g}" height="{h:g}" viewBox="0 20 120 {120*h/w if h/w<1.33 else 160:.1f}" preserveAspectRatio="xMidYMid slice" style="display: block" aria-hidden="true">{a}</svg></div>'
def acard(w,r=7,sh='0 8px 20px -8px rgba(0,0,0,.45)'):
    z=w/120;h=w*1.5; bg,a=ART('moon')
    return f'<div role="img" aria-label="月球, today’s article" style="position: relative; flex: none; width: {w:g}px; height: {h:g}px; border-radius: {r}px; overflow: hidden; background: {bg}; box-shadow: {sh}"><svg width="{w:g}" height="{h:g}" viewBox="0 0 120 180" style="display: block" aria-hidden="true">{a}</svg><div style="position: absolute; left: {9*z:.1f}px; top: {8*z:.1f}px; font: 700 {24*z:.1f}px/1.2 {R}; color: #fff">月球</div></div>'
SONGS=[('晚霞','HSK 3','3:42'),('夜车','HSK 4','4:05'),('雨后的街','HSK 3','3:18'),('小城的灯','HSK 5','4:31'),('慢慢走','HSK 2','2:56'),('第七天','HSK 4','3:50'),('海边来信','HSK 4','4:12'),('再见，夏天','HSK 3','3:27')]
def alb(i,s,r=8,w=None):
    w=w or s; z=100
    A=[('#e8744a','<circle cx="50" cy="62" r="27" fill="#ffd166"/><path d="M0 66H100V100H0Z" fill="#7d2b46"/><path d="M34 74H66M38 82H62M43 90H57" stroke="#ffb45c" stroke-width="3.500" stroke-linecap="round"/>'),
    ('#14203a','<rect x="-6" y="44" width="112" height="26" rx="5" fill="#2f4a7a"/><path d="M6 51h14v9H6zM28 51h14v9H28zM50 51h14v9H50zM72 51h14v9H72z" fill="#ffd76a"/><path d="M0 76H100" stroke="#5b6f96" stroke-width="2.500"/>'),
    ('#7fa9b8',''.join(f'<path d="M{x} {y}l-7 16" stroke="#e9f4f6" stroke-width="3" stroke-linecap="round"/>' for x,y in((20,10),(44,18),(70,8),(92,20),(30,42),(58,46),(82,44),(18,70),(46,74),(72,72)))),
    ('#22203a','<path d="M0 70L16 56L30 68L48 50L66 66L82 54L100 68V100H0Z" fill="#3a3560"/>'+''.join(f'<rect x="{x}" y="{y}" width="6" height="7" fill="#ffc857"/>' for x,y in((12,72),(28,80),(44,70),(60,78),(78,74),(88,86),(20,88),(52,88)))),
    ('#dfe7c8','<path d="M20 100C20 70 80 74 60 48S44 24 78 0" stroke="#5f7d3a" stroke-width="13" fill="none"/>'),
    ('#d64545','<path d="M30 26H72L46 80" stroke="#fff3dc" stroke-width="11" fill="none" stroke-linejoin="round" stroke-linecap="round"/>'),
    ('#2b7f95','<rect x="20" y="34" width="60" height="40" rx="3" fill="#fff6e6"/><path d="M20 36L50 58L80 36" stroke="#d64545" stroke-width="3.500" fill="none"/><path d="M0 88Q12 80 25 88T50 88T75 88T100 88V100H0Z" fill="#175566"/>'),
    ('#f4c542','<circle cx="50" cy="50" r="22" fill="#fff6d6"/>'+''.join(f'<path d="M50 50L{50+44*math.cos(a*.7854):.1f} {50+44*math.sin(a*.7854):.1f}" stroke="#fff6d6" stroke-width="5" stroke-linecap="round" stroke-dasharray="0 30 14 9"/>' for a in range(8)))]
    bg,a=A[i]
    return f'<svg role="img" aria-label="{SONGS[i][0]} cover" width="{w:g}" height="{s:g}" viewBox="0 {0 if w==s else 22} 100 {100*s/w:.1f}" style="display: block; flex: none; border-radius: {r}px; background: {bg}">{a}</svg>'
def nav(on):
    it=''
    for i,(l,n) in enumerate((('Read','book'),('Songs','note'),('Learn','lay'),('You','user'))):
        a=i==on; it+=btn(f'{ic(n,23,2.3 if a else 1.8)}<span>{l}</span>',f'flex: 1; height: 54px; border-radius: 27px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 1px; color: {K if a else M}; font: {700 if a else 600} 11px/14px {S}; '+('background: #eceef1' if a else ''))
    return P(24,764,it,'width: 342px; height: 62px; box-sizing: border-box; padding: 4px; display: flex; gap: 2px; border-radius: 31px; background: #fff; box-shadow: 0 0 0 1px rgba(17,18,20,.07), 0 12px 32px -6px rgba(17,18,20,.28)')
def ph(t,o,bg='#ffffff',c=K): return doc(t,F,f'background: {bg}; color: {c}; font-family: {S}',o)
def slits(n,c=K): return '<span style="display: flex; gap: 3px">'+''.join(f'<i style="width: 14px; height: 5px; border-radius: 3px; background: {c if i<n else "#dfe1e5"}"></i>' for i in range(4))+'</span>'
