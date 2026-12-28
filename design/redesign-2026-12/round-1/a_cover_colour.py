"""Round 1, direction A: the open book colours the app."""
from kit import *
F="family=Hanken+Grotesk:wght@500;600;700;800&family=Noto+Sans+KR:wght@500;700;800&family=Noto+Serif+KR:wght@400;500;600"
S="'Hanken Grotesk','Noto Sans KR',system-ui,sans-serif"; R="'Noto Serif KR',serif"
G='#22588f'; INK='#101418'; MUT='#5d656e'; PL='#64204a'
root=f'background: #ffffff; color: {INK}; font-family: {S}'
def nav(on,c=G,dark=False):
    bg,mt,ln=('#4f1739','#e3c3d6','rgba(255,255,255,.14)') if dark else ('#ffffff',MUT,'#e6e9ec')
    it=''
    for i,(l,n) in enumerate((('Read','book'),('Songs','note'),('Learn','lay'),('You','user'))):
        a=i==on; col=('#ffffff' if dark else c) if a else mt
        it+=btn(f'{ic(n,24,2.2 if a else 1.8)}<span>{l}</span>',f'flex: 1; display: flex; flex-direction: column; align-items: center; gap: 3px; color: {col}; font: {700 if a else 600} 11.5px/15px {S}')
    return P(0,762,it,f'width: 390px; height: 82px; box-sizing: border-box; padding-top: 10px; display: flex; align-items: flex-start; background: {bg}; border-top: 1px solid {ln}')
def week(c): return '<span style="display: flex; gap: 5px; align-items: center">'+''.join(f'<i style="width: 7px; height: 7px; border-radius: 4px; background: {c}; opacity: {1 if s else .38}"></i>' for s in (0,1,0,1,1,1,0))+'</span>'
def home():
    o=P(0,0,'',f'width: 390px; height: 530px; background: {G}')
    o+=P(20,58,'Noeul',f'font: 800 27px/36px {S}; letter-spacing: -.03em; color: #fff')
    o+=P(210,58,btn(f'{ic("sun",20,2)}<span>4</span>{week("#fff")}','height: 38px; padding: 0 14px; border-radius: 19px; background: #1a4875; color: #fff; display: flex; align-items: center; gap: 9px; font: 700 15px/20px '+S,'4 day streak, this week'),'width: 160px; display: flex; justify-content: flex-end')
    o+=P(-100,150,cover('엄지 공주',150))+P(340,150,cover('감자',150))+P(97,114,cover('피터 래빗',196,8,'0 26px 44px -16px rgba(0,16,40,.7), 0 0 0 1px rgba(255,255,255,.08)'))
    o+=P(20,424,f'<div style="font: 800 29px/36px {S}; letter-spacing: -.03em; color: #fff">피터 래빗</div><div style="font: 500 15px/20px {S}; color: #d3e2f1">베아트릭스 포터</div>')
    o+=P(238,430,btn(f'Resume{ic("arr",19,2.4)}',f'height: 48px; width: 132px; border-radius: 24px; background: #fff; color: {G}; display: flex; align-items: center; justify-content: center; gap: 8px; font: 700 16.5px/20px {S}'))
    o+=P(20,492,'<div style="width: 18%; height: 5px; border-radius: 3px; background: #fff"></div>','width: 350px; height: 5px; border-radius: 3px; background: #4c7caa')
    o+=row(20,502,350,'<span>18%</span><span>529 words</span>',f'font: 600 13px/18px {S}; color: #d3e2f1')
    o+=row(20,546,358,f'<span style="font: 800 25px/44px {S}; letter-spacing: -.03em">Your shelf</span><span style="display: flex">{ib("grid","Grid view",22,2.2,f"color: {INK};")}{ib("list","List view",22,1.8,f"color: {MUT};")}{ib("plus","Add a book",25,2.2)}</span>')
    pill=lambda t,a: btn(t,f'height: 38px; padding: 0 17px; border-radius: 19px; font: 700 15px/38px {S}; '+(f'background: {G}; color: #fff' if a else f'background: #eef1f4; color: {INK}'))
    o+=P(20,594,pill('My books',0)+pill('Library',1),'display: flex; gap: 8px')
    o+=row(20,648,350,f'<span>Lower Intermediate</span><span style="color: {MUT}; font-weight: 600">8</span>',f'font: 700 16px/22px {S}')
    o+=P(20,680,''.join(cover(t,112,6,'0 6px 14px -6px rgba(0,0,0,.4)') for t in ('나비의 꿈','인어 공주','성냥팔이 소녀','미운 아기 오리')),'display: flex; gap: 12px')
    return doc('A Home',F,root,o+nav(0))
LV=['#2a9b58','#eea020','#e2462e']
def w(t,l,g=''):
    gl=f'<span style="position: absolute; left: 50%; top: 34px; transform: translateX(-50%); font: 600 11.5px/14px {S}; color: {MUT}; white-space: nowrap; letter-spacing: 0">{g}</span>' if g else ''
    return f'<span style="position: relative; display: inline-block; line-height: 31px; box-shadow: inset 0 -3px 0 {LV[l]}">{t}{gl}</span>'
def reader():
    o=P(0,0,'',f'width: 390px; height: 172px; background: {G}')
    o+=P(6,54,ib('left','Back',24,2.2)+btn(f'피터 래빗{ic("dn",17,2.4)}',f'height: 44px; display: flex; align-items: center; gap: 6px; font: 700 18px/24px {S}')+'<span style="flex: 1"></span>'+ib('scan','Focus mode')+ib('mark','Bookmark')+ib('menu','Reader menu',24),'width: 378px; display: flex; align-items: center; color: #fff')
    o+=P(20,106,'Once upon a time, there were four little rabbits.',f'width: 340px; font: 500 17px/24px {S}; color: #fff')
    body=f'옛날 {w("옛적에",2,"old days")} 네 마리 작은 <span style="background: {G}; color: #fff; border-radius: 6px; padding: 3px 5px 5px; margin: 0 -2px">토끼가</span> 있었답니다.'
    b2=f'그들의 이름은 플롭시, 몹시, 코튼 테일, 그리고 피터였어요.'
    b3=f'그들은 엄마랑 {w("커다란",0)} {w("전나무",2,"fir")} {w("뿌리",1,"root")} 밑 모래 언덕에서 살았답니다.'
    o+=P(24,192,f'<p style="margin: 0">{body}</p><p style="margin: 0">{b2}</p><p style="margin: 0">{b3}</p>',f'width: 342px; font: 500 20px/54px {R}; letter-spacing: -.01em; word-break: keep-all')
    o+=P(0,598,f'<div style="display: flex; justify-content: space-between; align-items: flex-start"><div><div style="font: 800 50px/58px {S}; letter-spacing: -.04em">토끼</div><div style="font: 500 16px/22px {S}; color: #d3e2f1">tokki</div></div><div style="display: flex; gap: 10px">{btn(ic("spk",24,2),IB+"border-radius: 24px; width: 48px; height: 48px; background: #1a4875","Play pronunciation")}{btn(ic("mark",23,2.2),IB+f"border-radius: 24px; width: 48px; height: 48px; background: #fff; color: {G}","Save word")}</div></div><div style="display: flex; align-items: center; gap: 12px; margin-top: 20px"><span style="font: 700 13px/28px {S}; padding: 0 11px; border-radius: 14px; background: #1a4875">Noun</span><span style="font: 700 25px/32px {S}; letter-spacing: -.02em">rabbit</span></div>',f'width: 390px; height: 246px; box-sizing: border-box; padding: 26px 22px 0 24px; background: {G}; color: #fff; border-radius: 28px 28px 0 0')
    return doc('A Reader',F,root,o)
def dots(n,c='#fff',o=.35): return '<span style="display: flex; gap: 5px">'+''.join(f'<i style="width: 8px; height: 8px; border-radius: 4px; background: {c}; opacity: {1 if i<n else o}"></i>' for i in range(4))+'</span>'
def learn():
    o=row(20,54,358,f'<span style="font: 800 32px/44px {S}; letter-spacing: -.035em">Learn</span><span style="display: flex">{ib("lay","Stack view",23,2.2)}{ib("card","Cards view",22,1.8,f"color: {MUT};")}{ib("more","More",24,3)}</span>')
    pill=lambda t,a: btn(t,f'height: 38px; padding: 0 16px; border-radius: 19px; font: 700 15px/38px {S}; '+(f'background: {INK}; color: #fff' if a else f'background: #eef1f4; color: {INK}'))
    o+=P(20,106,pill('Today 5',1)+pill('Learning',0)+pill('Long-term',0),'display: flex; gap: 8px')
    for y,wd,bk in ((162,'성냥','성냥팔이 소녀'),(200,'나비','나비의 꿈')):
        a,g,p=B[bk]; o+=P(20,y,f'<span>{wd}</span><span style="font: 500 13.5px/20px {S}">{bk}</span>',f'width: 350px; height: 90px; box-sizing: border-box; padding: 8px 20px; border-radius: 22px; background: {g}; color: {p}; display: flex; justify-content: space-between; font: 700 17px/22px {S}')
    o+=P(20,238,P(200,115,patt('피터 래빗',150,150,3,0,'none'))+P(22,16,f'<div style="font: 800 66px/80px {S}; letter-spacing: -.05em">토끼</div>')+P(22,104,btn(f'{ic("eye",19,2)}Show meaning',f'height: 44px; padding: 0 16px; border-radius: 22px; background: #fff; color: {G}; display: flex; align-items: center; gap: 8px; font: 700 15px/20px {S}'))+P(22,206,f'<div style="font: 600 14px/20px {S}; margin-bottom: 9px">피터 래빗<br>seen once</div>')+P(22,250,''),f'width: 350px; height: 265px; border-radius: 22px; background: {G}; color: #fff; overflow: hidden')
    b='flex: 1; height: 54px; border-radius: 27px; display: flex; align-items: center; justify-content: center; gap: 9px; '
    o+=P(20,517,btn(ic('arl',20,2.4)+'Don’t know',b+f'background: #eef1f4; font: 700 16.5px/20px {S}')+btn('Know'+ic('arr',20,2.4),b+f'background: {G}; color: #fff; font: 700 16.5px/20px {S}'),'width: 350px; display: flex; gap: 10px')
    o+=row(20,590,350,f'<span style="font: 800 21px/34px {S}; letter-spacing: -.025em">New words</span><span style="display: flex; gap: 16px; font: 700 14.5px/34px {S}"><span style="box-shadow: inset 0 -2.5px 0 {INK}">Recent</span><span style="color: {MUT}">Most useful</span></span>')
    for i,(wd,m,bk,s,n) in enumerate(WORDS[3:]):
        g=B[bk][1]; o+=row(20,634+i*64,350,f'<span style="display: flex; gap: 14px; align-items: center"><span style="border-radius: 12px; overflow: hidden; width: 48px; height: 48px">{patt(bk,48,48,2)}</span><span><span style="display: block; font: 700 19px/25px {S}">{wd}</span><span style="display: block; font: 500 13.5px/19px {S}; color: {MUT}">{bk} · {s}</span></span></span>{dots(n,g,.22)}','height: 60px')
    return doc('A Learn',F,root,o+nav(2,INK))
def song():
    o=P(6,54,ib('left','Back',24,2.2)+f'<span style="flex: 1"><span style="display: block; font: 700 18px/22px {S}">노을 길</span><span style="display: block; font: 500 13px/17px {S}; color: #e3c3d6">Sample song</span></span>'+ib('scan','Focus mode')+btn(ic('note',23,2),IB+f'border-radius: 22px; background: #fff; color: {PL}','Show video')+ib('menu','Song menu',24),'width: 378px; display: flex; align-items: center')
    o+=P(20,112,patt('노을 길',350,197,7),'width: 350px; height: 197px; border-radius: 16px; overflow: hidden; box-shadow: 0 20px 40px -18px rgba(0,0,0,.6)')
    o+=P(12,322,ib('prev','Previous line',25,2,'','currentColor')+btn(ic('pause',26,3.4),IB+f'width: 56px; height: 56px; border-radius: 28px; background: #fff; color: {PL}','Pause')+ib('next','Next line',25,2,'','currentColor')+ib('rep','Repeat line',22,2)+btn('1×',IB+f'font: 700 16px/20px {S}','Speed')+'<span style="flex: 1"></span>'+ib('minus','Lyrics earlier',20,2.2,'width: 36px;')+f'<span style="font: 600 14px/20px {S}">0.0s</span>'+ib('plus','Lyrics later',20,2.2,'width: 36px;'),'width: 366px; display: flex; align-items: center; gap: 2px')
    ly=''
    for i,(k,e) in enumerate(SONG):
        a=i==1; ly+=f'<div style="color: {"#ffffff" if a else "#d3a5c0"}"><div style="font: 800 28px/37px {S}; letter-spacing: -.035em">{k}</div><div style="font: 500 15.5px/22px {S}; margin-top: 2px">{e}</div></div>'
    o+=P(22,402,ly,'width: 350px; display: flex; flex-direction: column; gap: 25px')
    return doc('A Songs',F,f'background: {PL}; color: #fff; font-family: {S}',o+nav(1,G,True))
SC={'AHome':home(),'AReader':reader(),'ALearn':learn(),'ASongs':song()}
