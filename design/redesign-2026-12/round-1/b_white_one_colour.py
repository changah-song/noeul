"""Round 1, direction B: white pages and one loud colour."""
from kit import *
F="family=Inter:wght@500;600;700;800&family=Noto+Sans+KR:wght@500;600;700;800&family=Noto+Serif+KR:wght@400;500;600"
S="Inter,'Noto Sans KR',system-ui,sans-serif"; R="'Noto Serif KR',serif"
AC='#e02d12'; INK='#111214'; MUT='#6a6d73'; SF='#f3f4f6'; LN='#e8eaed'
root=f'background: #ffffff; color: {INK}; font-family: {S}'
def nav(on):
    it=''
    for i,(l,n) in enumerate((('Read','book'),('Songs','note'),('Learn','lay'),('You','user'))):
        a=i==on; it+=btn(f'{ic(n,24,2.2 if a else 1.8)}<span>{l}</span>',f'flex: 1; display: flex; flex-direction: column; align-items: center; gap: 3px; color: {AC if a else MUT}; font: {700 if a else 500} 11px/15px {S}')
    return P(0,762,it,f'width: 390px; height: 82px; box-sizing: border-box; padding-top: 10px; display: flex; align-items: flex-start; background: #fff; border-top: 1px solid {LN}')
def small(t,wc):
    return f'<div style="width: 110px; display: flex; flex-direction: column; gap: 2px">{cover(t,110,5,"0 0 0 1px rgba(0,0,0,.06)")}<div style="font: 600 14.5px/20px {S}; margin-top: 7px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{t}</div><div style="font: 500 12px/16px {S}; color: {MUT}">{B[t][0]} · {wc}</div></div>'
def home():
    o=row(16,52,358,f'<span style="font: 800 25px/44px {S}; letter-spacing: -.055em; color: {AC}; padding-left: 4px">noeul</span><span style="display: flex; align-items: center">{btn(ic("sun",21,2)+"4","height: 44px; padding: 0 10px; display: flex; align-items: center; gap: 6px; font: 700 15px/20px "+S,"4 day streak")}{ib("plus","Add a book",25,2)}</span>')
    o+=P(20,100,f'<span style="color: {MUT}; font-weight: 600">My books</span><span>Library</span>',f'display: flex; gap: 18px; font: 700 21px/36px {S}; letter-spacing: -.03em')
    prog=f'<div style="height: 4px; border-radius: 2px; background: #dfe1e5"><div style="width: 18%; height: 4px; border-radius: 2px; background: {AC}"></div></div>'
    o+=P(20,146,cover('피터 래빗',92,5,'0 0 0 1px rgba(0,0,0,.06)')+f'<div style="flex: 1; display: flex; flex-direction: column"><div style="font: 700 19px/26px {S}; letter-spacing: -.02em">피터 래빗</div><div style="font: 500 13px/19px {S}; color: {MUT}">베아트릭스 포터</div><div style="flex: 1"></div>{prog}<div style="display: flex; justify-content: space-between; font: 500 12px/18px {S}; color: {MUT}; margin: 5px 0 8px"><span>18%</span><span>529 words</span></div>{btn("Resume",f"height: 44px; border-radius: 10px; background: {AC}; color: #fff; text-align: center; font: 700 15px/44px {S}")}</div>',f'width: 306px; height: 166px; box-sizing: border-box; padding: 14px; border-radius: 16px; background: {SF}; display: flex; gap: 14px')
    o+=P(336,146,P(14,14,cover('감자',92,5,'0 0 0 1px rgba(0,0,0,.06)')),f'width: 70px; height: 166px; border-radius: 16px 0 0 16px; background: {SF}; overflow: hidden')
    ds=''
    for i,l in enumerate('MTWTFSS'):
        done=i in(1,3,4,5); td=i==6
        ds+=f'<span style="width: 34px; height: 34px; border-radius: 17px; display: flex; align-items: center; justify-content: center; font: 600 13px/18px {S}; '+(f'background: {AC}; color: #fff">{ic("check",18,2.6)}' if done else (f'box-shadow: inset 0 0 0 2px {AC}; color: {AC}">{l}' if td else f'background: {SF}; color: {MUT}">{l}'))+'</span>'
    o+=row(20,328,350,ds)
    tg=f'<span style="display: flex; margin-right: -10px">{ib("grid","Grid view",21,2.1)}{ib("list","List view",21,1.8,f"color: {MUT};")}</span>'
    o+=row(20,372,350,f'<span style="font: 700 18px/44px {S}; letter-spacing: -.025em">Lower Intermediate <span style="color: {AC}">8</span></span>{tg}')
    o+=P(20,418,small('나비의 꿈','812 words')+small('인어 공주','4.1k')+small('성냥팔이 소녀','960'),'display: flex; gap: 10px')
    o+=P(20,646,small('미운 아기 오리','2.3k')+small('봄 봄','5.2k')+small('운수 좋은 날','4.8k'),'display: flex; gap: 10px')
    return doc('B Home',F,root,o+nav(0))
LV=['#d3f2dc','#ffe9b0','#ffd3c9']
def w(t,l,g=''):
    gl=f'<span style="position: absolute; left: 50%; top: 32px; transform: translateX(-50%); font: 600 11.5px/14px {S}; color: {MUT}; white-space: nowrap; letter-spacing: 0">{g}</span>' if g else ''
    return f'<span style="position: relative; display: inline-block; line-height: 29px; padding: 0 3px; margin: 0 -2px; border-radius: 5px; background: {LV[l]}">{t}{gl}</span>'
def reader():
    o=P(6,52,ib('left','Back',24,2)+btn(f'피터 래빗{ic("dn",16,2.2)}',f'height: 44px; display: flex; align-items: center; gap: 5px; font: 700 17px/24px {S}')+'<span style="flex: 1"></span>'+ib('scan','Focus mode')+ib('mark','Bookmark')+ib('menu','Reader menu',24),'width: 378px; display: flex; align-items: center')
    o+=P(16,104,'Once upon a time, there were four little rabbits.',f'width: 358px; box-sizing: border-box; padding: 12px 14px; border-radius: 12px; background: {SF}; font: 500 15.5px/22px {S}')
    o+=P(24,186,f'<p style="margin: 0">옛날 {w("옛적에",2,"old days")} 네 마리 작은 <span style="background: {AC}; color: #fff; border-radius: 5px; padding: 3px 4px 4px; margin: 0 -2px">토끼가</span> 있었답니다.</p><p style="margin: 0">그들의 이름은 플롭시, 몹시, 코튼 테일, 그리고 피터였어요.</p><p style="margin: 0">그들은 엄마랑 {w("커다란",0)} {w("전나무",2,"fir")} {w("뿌리",1,"root")} 밑 모래 언덕에서 살았답니다.</p>',f'width: 342px; font: 500 20px/52px {R}; letter-spacing: -.01em; word-break: keep-all')
    o+=P(0,594,f'<div style="width: 38px; height: 4px; border-radius: 2px; background: #d5d8dc; margin: 0 auto 16px"></div><div style="display: flex; align-items: center; justify-content: space-between"><div style="display: flex; align-items: baseline; gap: 10px"><span style="font: 800 31px/40px {S}; letter-spacing: -.04em">토끼</span><span style="font: 500 15px/20px {S}; color: {MUT}">tokki</span></div>{btn(ic("spk",23,2),IB+f"border-radius: 22px; background: {SF}","Play pronunciation")}</div><div style="display: flex; align-items: center; gap: 12px; padding: 14px 0 18px; border-top: 1px solid {LN}; margin-top: 14px"><span style="font: 600 13px/18px {S}; color: {MUT}">Noun</span><span style="font: 600 19px/26px {S}">rabbit</span></div>{btn(ic("mark",20,2.2)+"Save word",f"width: 100%; height: 52px; border-radius: 12px; background: {AC}; color: #fff; display: flex; align-items: center; justify-content: center; gap: 8px; font: 700 16px/20px {S}")}','width: 390px; height: 250px; box-sizing: border-box; padding: 9px 20px 0; background: #fff; border-radius: 20px 20px 0 0; box-shadow: 0 -8px 34px rgba(17,18,20,.13)')
    return doc('B Reader',F,root,o)
def bars(n): return '<span style="display: flex; gap: 3px">'+''.join(f'<i style="width: 14px; height: 5px; border-radius: 3px; background: {AC if i<n else "#dfe1e5"}"></i>' for i in range(4))+'</span>'
def learn():
    o=row(20,52,358,f'<span style="font: 800 25px/44px {S}; letter-spacing: -.04em">Learn</span><span style="display: flex">{ib("lay","Stack view",22,2.1)}{ib("card","Cards view",21,1.8,f"color: {MUT};")}{ib("more","More",23,3)}</span>')
    t=''
    for i,(n,l) in enumerate(((5,'Today'),(38,'Learning'),(112,'Long-term'))):
        t+=btn(f'<span style="display: block; font: 800 30px/36px {S}; letter-spacing: -.04em">{n}</span><span style="display: block; font: 600 13px/18px {S}">{l}</span>',f'flex: 1; height: 84px; padding: 12px 14px; box-sizing: border-box; border-radius: 14px; '+(f'background: {AC}; color: #fff' if i==0 else f'background: {SF}; color: {INK}'))
    o+=P(20,104,t,'width: 350px; display: flex; gap: 8px')
    ch=lambda t,a: btn(t,f'height: 36px; padding: 0 14px; border-radius: 10px; font: 600 14px/36px {S}; '+(f'background: {INK}; color: #fff' if a else f'box-shadow: inset 0 0 0 1px #d5d8dc; color: {INK}'))
    o+=row(20,206,350,f'<span style="font: 700 18px/36px {S}; letter-spacing: -.025em">New words <span style="color: {AC}">5</span></span><span style="display: flex; gap: 6px">{ch("Recent",1)}{ch("Most useful",0)}</span>')
    y=256
    for i,(wd,m,bk,s,n) in enumerate(WORDS):
        rv=i==1; mean=f'<span style="font: 500 15px/22px {S}">{m}</span>' if i==0 else '<span style="display: block; width: 74px; height: 12px; margin: 5px 0; border-radius: 4px; background: #e3e5e9"></span>'
        inner=f'<span><span style="display: block; font: 700 20px/27px {S}; letter-spacing: -.02em">{wd}</span>{mean}<span style="display: block; font: 500 12.5px/18px {S}; color: {MUT}">{bk} · {s}</span></span>{bars(n)}'
        if rv:
            o+=P(0,y,f'{ic("check",22,2.6)}Know',f'width: 390px; height: 84px; box-sizing: border-box; padding-left: 22px; background: #0c7a43; color: #fff; display: flex; align-items: center; gap: 8px; font: 700 16px/20px {S}')
        o+=P(116 if rv else 0,y,inner,f'width: 390px; height: 84px; box-sizing: border-box; padding: 0 20px; background: #fff; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid {LN}'+('; box-shadow: -8px 0 20px rgba(17,18,20,.14)' if rv else ''))
        y+=84
    o+=row(20,y+16,350,f'<span style="display: flex; align-items: center; gap: 7px">{ic("arl",17,2.2)}Don’t know</span><span style="display: flex; align-items: center; gap: 7px">Know{ic("arr",17,2.2)}</span>',f'font: 600 14px/20px {S}; color: {MUT}')
    return doc('B Learn',F,root,o+nav(2))
def song():
    o=P(6,52,ib('left','Back',24,2)+f'<span style="flex: 1"><span style="display: block; font: 700 17px/22px {S}">노을 길</span><span style="display: block; font: 500 12.5px/17px {S}; color: {MUT}">Sample song</span></span>'+ib('scan','Focus mode')+btn(ic('note',23,2),IB+f'color: {AC}','Show video')+ib('menu','Song menu',24),'width: 378px; display: flex; align-items: center')
    o+=P(0,102,patt('노을 길',390,195,8))
    o+=P(0,297,'<div style="width: 34%; height: 3px; background: '+AC+'"></div>','width: 390px; height: 3px; background: #dfe1e5')
    o+=P(10,306,ib('prev','Previous line',24,2,'','currentColor')+ib('pause','Pause',27,3.4)+ib('next','Next line',24,2,'','currentColor')+ib('rep','Repeat line',22,2)+btn('1×',IB+f'font: 700 15px/20px {S}','Speed')+'<span style="flex: 1"></span>'+ib('minus','Lyrics earlier',19,2.2,'width: 36px;')+f'<span style="font: 600 13.5px/20px {S}">0.0s</span>'+ib('plus','Lyrics later',19,2.2,'width: 36px;'),f'width: 370px; display: flex; align-items: center')
    y=364
    for i,(k,e) in enumerate(SONG):
        a=i==1; o+=P(0,y,f'<div style="font: {800 if a else 600} 22px/30px {S}; letter-spacing: -.03em; color: {INK if a else MUT}">{k}</div><div style="font: 500 14.5px/21px {S}; color: {"#a81f0a" if a else MUT}; margin-top: 2px">{e}</div>',f'width: 390px; box-sizing: border-box; padding: 18px 22px; border-top: 1px solid {LN}; '+('background: #ffece7' if a else ''))
        y+=90
    return doc('B Songs',F,root,o+nav(1))
SC={'BHome':home(),'BReader':reader(),'BLearn':learn(),'BSongs':song()}
