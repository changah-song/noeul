"""Round 1, direction D: dark throughout."""
from kit import *
F="family=Figtree:wght@500;600;700;800;900&family=Noto+Sans+KR:wght@500;700;800;900&family=Noto+Serif+KR:wght@400;500;600"
S="Figtree,'Noto Sans KR',system-ui,sans-serif"; R="'Noto Serif KR',serif"
BG='#0a0a0b'; SF='#1b1b1e'; T='#f6f5f4'; MUT='#a3a3a8'; AC='#ff8126'
root=f'background: {BG}; color: {T}; font-family: {S}'
def nav(on):
    it=''
    for i,(l,n) in enumerate((('Read','book'),('Songs','note'),('Learn','lay'),('You','user'))):
        a=i==on; it+=btn(f'{ic(n,24,2.2 if a else 1.8)}<span>{l}</span>',f'flex: 1; display: flex; flex-direction: column; align-items: center; gap: 3px; color: {T if a else MUT}; font: {700 if a else 600} 11.5px/15px {S}')
    return P(0,762,it,f'width: 390px; height: 82px; box-sizing: border-box; padding-top: 10px; display: flex; align-items: flex-start; background: {BG}; border-top: 1px solid #242428')
def home():
    o=P(0,0,patt('피터 래빗',390,390,4))+P(0,0,'',f'width: 390px; height: 391px; background: linear-gradient(180deg, rgba(10,10,11,.88) 0, rgba(10,10,11,.74) 90px, rgba(10,10,11,0) 150px, rgba(10,10,11,0) 180px, rgba(10,10,11,.86) 320px, {BG} 390px)')
    o+=row(20,52,350,f'<span style="font: 900 26px/40px {S}; letter-spacing: -.045em">Noeul</span>'+btn(f'<span style="color: {AC}">{ic("sun",20,2.4)}</span>4<span style="display: flex; gap: 5px">'+''.join(f'<i style="width: 7px; height: 7px; border-radius: 4px; background: {AC if s else "#5a5a60"}"></i>' for s in(0,1,0,1,1,1,0))+'</span>',f'height: 40px; padding: 0 14px; border-radius: 20px; background: {BG}; display: flex; align-items: center; gap: 8px; font: 700 15px/20px {S}','4 day streak, this week'))
    o+=P(20,278,f'<div style="font: 900 44px/52px {S}; letter-spacing: -.05em">피터 래빗</div><div style="font: 500 15.5px/22px {S}; color: #d6d6da">베아트릭스 포터 · 529 words</div>')
    o+=P(338,336,''.join(f'<i style="width: {16 if i==0 else 6}px; height: 6px; border-radius: 3px; background: {T if i==0 else "#6d6d73"}"></i>' for i in range(3)),'display: flex; gap: 4px')
    o+=P(20,370,btn('Resume'+ic('arr',19,2.6),f'width: 146px; height: 48px; border-radius: 24px; background: {AC}; color: #1a0b00; display: flex; align-items: center; justify-content: center; gap: 8px; font: 800 16.5px/20px {S}')+f'<div style="flex: 1; display: flex; flex-direction: column; gap: 7px"><span style="font: 700 14px/18px {S}">18%</span><div style="height: 4px; border-radius: 2px; background: #3a3a3f"><div style="width: 18%; height: 4px; border-radius: 2px; background: {T}"></div></div></div>','width: 350px; display: flex; align-items: center; gap: 18px')
    o+=row(20,438,360,f'<span style="display: flex; gap: 18px; font: 800 21px/44px {S}; letter-spacing: -.03em"><span style="color: {MUT}">My books</span><span>Library</span></span><span style="display: flex">{ib("grid","Grid view",21,2.2)}{ib("list","List view",21,1.8,f"color: {MUT};")}{ib("plus","Add a book",24,2.2)}</span>')
    def sec(y,l,n,ts): return row(20,y,350,f'<span>{l}</span><span>{n}</span>',f'font: 600 14px/20px {S}; color: {MUT}')+P(20,y+28,''.join(cover(t,83,4,'0 0 0 1px rgba(255,255,255,.09)') for t in ts),'width: 350px; display: flex; flex-wrap: wrap; gap: 6px')
    o+=sec(488,'Lower Intermediate',8,('나비의 꿈','인어 공주','성냥팔이 소녀','미운 아기 오리','눈의 여왕','엄지 공주','봄 봄','감자'))
    return doc('D Home',F,root,o+nav(0))
LV=['#6fd38d','#ffb545','#ff8574']
def w(t,l,g=''):
    gl=f'<span style="position: absolute; left: 50%; top: 32px; transform: translateX(-50%); font: 600 11.5px/14px {S}; color: {MUT}; white-space: nowrap; letter-spacing: 0">{g}</span>' if g else ''
    return f'<span style="position: relative; display: inline-block; line-height: 30px; color: {LV[l]}">{t}{gl}</span>'
def reader():
    o=P(6,52,ib('left','Back',24,2.2)+btn(f'피터 래빗{ic("dn",17,2.4)}',f'height: 44px; display: flex; align-items: center; gap: 6px; font: 700 17.5px/24px {S}')+'<span style="flex: 1"></span>'+ib('scan','Focus mode')+ib('mark','Bookmark')+ib('menu','Reader menu',24),'width: 378px; display: flex; align-items: center')
    o+=P(24,104,'Once upon a time, there were four little rabbits.',f'width: 342px; font: 500 16.5px/24px {S}; color: {MUT}')
    o+=P(24,176,f'<p style="margin: 0">옛날 {w("옛적에",2,"old days")} 네 마리 작은 <span style="background: {T}; color: {BG}; border-radius: 5px; padding: 3px 5px 5px; margin: 0 -2px">토끼가</span> 있었답니다.</p><p style="margin: 0">그들의 이름은 플롭시, 몹시, 코튼 테일, 그리고 피터였어요.</p><p style="margin: 0">그들은 엄마랑 {w("커다란",0)} {w("전나무",2,"fir")} {w("뿌리",1,"root")} 밑 모래 언덕에서 살았답니다.</p>',f'width: 342px; font: 500 20.5px/54px {R}; color: #ebe9e6; letter-spacing: -.01em; word-break: keep-all')
    o+=P(8,598,f'<div style="display: flex; gap: 16px; align-items: center"><div style="border-radius: 14px; overflow: hidden; width: 92px; height: 92px; flex: none">{patt("피터 래빗",92,92,2)}</div><div style="flex: 1"><div style="font: 900 42px/50px {S}; letter-spacing: -.05em">토끼</div><div style="font: 500 15px/20px {S}; color: {MUT}">tokki · Noun</div></div>{btn(ic("spk",24,2.2),IB+"width: 50px; height: 50px; border-radius: 25px; background: #303035","Play pronunciation")}</div><div style="display: flex; align-items: center; justify-content: space-between; margin-top: 22px"><span style="font: 700 27px/34px {S}; letter-spacing: -.025em">rabbit</span>{btn(ic("mark",19,2.4)+"Save",f"height: 50px; padding: 0 22px; border-radius: 25px; background: {AC}; color: #1a0b00; display: flex; align-items: center; gap: 8px; font: 800 16.5px/20px {S}")}</div>',f'width: 374px; height: 238px; box-sizing: border-box; padding: 20px; background: {SF}; border-radius: 32px')
    return doc('D Reader',F,root,o)
def learn():
    CL=['#ff6b57','#ffa23e','#ffd84d','#5fd48a']
    o=row(20,52,358,f'<span style="font: 900 32px/44px {S}; letter-spacing: -.045em">Learn</span><span style="display: flex">{ib("lay","Stack view",23,2.2)}{ib("card","Cards view",22,1.8,f"color: {MUT};")}{ib("more","More",24,3)}</span>')
    pill=lambda t,a: btn(t,f'height: 38px; padding: 0 16px; border-radius: 19px; font: 700 15px/38px {S}; '+(f'background: {T}; color: {BG}' if a else f'background: {SF}'))
    o+=P(20,104,pill('Today 5',0)+pill('Learning 14',1)+pill('Long-term',0),'display: flex; gap: 8px')
    o+=row(20,149,350,f'<span style="display: flex; align-items: center; gap: 6px"><span style="color: {MUT}">New</span>'+''.join(f'<i style="width: 10px; height: 10px; border-radius: 5px; background: {c}"></i>' for c in CL)+f'<span style="color: {MUT}">Known</span></span><span style="display: flex; gap: 14px"><span style="color: {MUT}">Recent</span><span>Most useful</span></span>',f'font: 700 13.5px/20px {S}')
    bs=[('토끼',200,356,84,0),('나비',82,246,52,1),('바다',306,232,58,2),('성냥',66,352,46,0),('감자',196,228,44,0),('엄마',330,342,43,3),('언덕',94,458,55,1),('뿌리',318,444,50,1),('모래',206,478,34,2),('이름',14,266,30,3),('왕자',30,532,44,2),('거울',148,554,46,0),('둥지',254,546,49,3),('겨울',352,540,42,2),('숲',382,280,32,0),('문',12,424,34,2)]
    for wd,x,y,r,c in bs:
        sel=wd=='토끼'; fs=r*(.62 if len(wd)==2 else .7)
        o+=P(x-r,y-r,btn(wd,f'width: {2*r}px; height: {2*r}px; border-radius: {r}px; background: {CL[c]}; color: #160a02; text-align: center; font: 800 {fs:.0f}px/{2*r-2}px {S}; letter-spacing: -.04em; '+(f'box-shadow: 0 0 0 5px {BG}, 0 0 0 8px {T}' if sel else '')))
    o+=P(8,604,f'<div style="display: flex; justify-content: space-between; align-items: center"><div><span style="font: 800 22px/28px {S}; letter-spacing: -.03em">토끼</span><span style="display: block; font: 500 14px/19px {S}; color: {MUT}">피터 래빗 · seen once</span></div>{btn("Show meaning",f"height: 44px; padding: 0 16px; border-radius: 22px; background: #303035; font: 700 15px/44px {S}")}</div><div style="display: flex; gap: 8px; margin-top: 14px">{btn(ic("arl",19,2.6)+"Don’t know",f"flex: 1; height: 50px; border-radius: 25px; background: #303035; display: flex; align-items: center; justify-content: center; gap: 8px; font: 700 16px/20px {S}")}{btn("Know"+ic("arr",19,2.6),f"flex: 1; height: 50px; border-radius: 25px; background: {AC}; color: #1a0b00; display: flex; align-items: center; justify-content: center; gap: 8px; font: 800 16px/20px {S}")}</div>',f'width: 374px; height: 150px; box-sizing: border-box; padding: 16px 18px; background: {SF}; border-radius: 28px')
    return doc('D Learn',F,root,o+nav(2))
def song():
    o=P(6,52,ib('left','Back',24,2.2)+f'<span style="flex: 1"><span style="display: block; font: 700 17.5px/22px {S}">노을 길</span><span style="display: block; font: 500 13px/17px {S}; color: {MUT}">Sample song</span></span>'+ib('scan','Focus mode')+btn(ic('note',23,2.2),IB+f'color: {AC}','Show video')+ib('menu','Song menu',24),'width: 378px; display: flex; align-items: center')
    o+=P(0,102,patt('노을 길',390,195,8))
    ly=''
    for i,(k,e) in enumerate(SONG):
        a=i==1; ly+=f'<div style="color: {T if a else "#85858b"}"><div style="font: 900 30px/39px {S}; letter-spacing: -.045em">{k}</div><div style="font: 500 15.5px/22px {S}; margin-top: 1px; color: {AC if a else "#85858b"}">{e}</div></div>'
    o+=P(20,320,ly,'width: 360px; display: flex; flex-direction: column; gap: 22px')
    o+=P(8,680,ib('prev','Previous line',24,2,'','currentColor')+btn(ic('pause',25,3.6),IB+f'width: 52px; height: 52px; border-radius: 26px; background: {T}; color: {BG}','Pause')+ib('next','Next line',24,2,'','currentColor')+ib('rep','Repeat line',22,2)+btn('1×',IB+f'font: 700 16px/20px {S}','Speed')+'<span style="flex: 1"></span>'+ib('minus','Lyrics earlier',19,2.2,'width: 34px;')+f'<span style="font: 600 14px/20px {S}">0.0s</span>'+ib('plus','Lyrics later',19,2.2,'width: 34px;'),f'width: 374px; height: 72px; box-sizing: border-box; padding: 0 8px; border-radius: 28px; background: {SF}; display: flex; align-items: center')
    return doc('D Songs',F,root,o+nav(1))
SC={'DHome':home(),'DReader':reader(),'DLearn':learn(),'DSongs':song()}
