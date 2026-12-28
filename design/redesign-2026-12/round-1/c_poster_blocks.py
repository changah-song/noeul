"""Round 1, direction C: flat colour blocks and very large type."""
from kit import *
F="family=Archivo:wdth,wght@100,500;100,600;100,700;125,800;125,900&family=Gasoek+One&family=Noto+Sans+KR:wght@500;700;800;900&family=Noto+Serif+KR:wght@500;600"
S="Archivo,'Noto Sans KR',system-ui,sans-serif"; R="'Noto Serif KR',serif"; X="font-family: Archivo,'Gasoek One',sans-serif; font-stretch: 125%; font-weight: 900"; HG="'Gasoek One','Black Han Sans',sans-serif"
KB="'Noto Sans KR',sans-serif"; TO='#d8311a'; CO='#2338c9'; GR='#0b6b43'; SU='#ffc928'; PK='#ffb3d2'; K='#16120f'; WH='#ffffff'
def nav(on,ab=SU):
    it=''
    for i,(l,n) in enumerate((('Read','book'),('Songs','note'),('Learn','lay'),('You','user'))):
        a=i==on; it+=btn(ic(n,24,2.4)+(f'<span style="font: 700 15px/20px {S}">{l}</span>' if a else ''),f'flex: {1.5 if a else 1}; height: 52px; border-radius: 26px; display: flex; align-items: center; justify-content: center; gap: 8px; '+(f'background: {ab}; color: {K}' if a else 'color: #fff'),l)
    return P(12,766,it,f'width: 366px; height: 64px; box-sizing: border-box; padding: 6px; display: flex; border-radius: 32px; background: {K}')
def home():
    o=row(20,52,350,f'<span style="{X}; font-size: 27px; line-height: 44px; letter-spacing: -.05em">noeul</span>'+btn(f'{ic("sun",21,2.6)}<span>4</span><span style="display: flex; gap: 4px">'+''.join(f'<i style="width: 8px; height: 8px; border-radius: 4px; {"background: "+K if s else "box-shadow: inset 0 0 0 2px "+K}"></i>' for s in(0,1,0,1,1,1,0))+'</span>',f'height: 44px; display: flex; align-items: center; gap: 9px; font: 700 17px/22px {S}','4 day streak, this week'))
    o+=P(330,122,'',f'width: 200px; height: 352px; border-radius: 34px; background: {CO}; transform: rotate(3deg)')
    o+=P(12,110,P(22,20,'Continue reading',f'font: 700 15px/20px {S}')+P(20,50,'피터<br>래빗',f'font: 400 82px/82px {HG}; letter-spacing: -.02em')+P(192,56,cover('피터 래빗',134,8,'0 18px 34px -10px rgba(40,0,0,.6)',extra='transform: rotate(7deg)'))+P(22,226,'베아트릭스 포터',f'font: 600 15px/20px {S}')+P(22,262,f'<span style="{X}; font-size: 46px; line-height: 44px; letter-spacing: -.05em">18%</span>')+row(16,314,314,btn('Resume'+ic('arr',22,2.8),f'flex: 1; height: 58px; border-radius: 29px; background: {K}; color: #fff; display: flex; align-items: center; justify-content: center; gap: 10px; font: 700 18px/22px {S}'))+P(236,284,'529 words',f'font: 600 15px/20px {S}'),f'width: 346px; height: 388px; border-radius: 34px; background: {TO}; color: #fff; overflow: hidden')
    pill=lambda t,a: btn(t,f'height: 40px; padding: 0 17px; border-radius: 20px; font: 700 15.5px/40px {S}; '+(f'background: {K}; color: #fff' if a else f'box-shadow: inset 0 0 0 2px {K}'))
    o+=P(0,512,row(22,16,356,f'<span style="{X}; font-size: 23px; line-height: 44px; letter-spacing: -.045em">Your shelf</span><span style="display: flex">{ib("grid","Grid view",22,2.6)}{ib("list","List view",22,2)}{ib("plus","Add a book",26,2.8)}</span>')+P(20,66,pill('My books',0)+pill('Library',1),'display: flex; gap: 8px')+row(22,120,346,'<span>Lower Intermediate</span><span>8</span>',f'font: 700 15.5px/20px {S}')+P(20,150,''.join(cover(t,108,10,'none') for t in('나비의 꿈','인어 공주','성냥팔이 소녀','미운 아기 오리')),'display: flex; gap: 10px'),f'width: 390px; height: 340px; border-radius: 34px 34px 0 0; background: #fff')
    return doc('C Home',F,f'background: {SU}; color: {K}; font-family: {S}',o+nav(0))
LV=['#a8ecc4',SU,PK]
def w(t,l,g=''):
    gl=f'<span style="position: absolute; left: 50%; top: 35px; transform: translateX(-50%); font: 700 12px/14px {S}; color: #4a423c; white-space: nowrap; letter-spacing: 0">{g}</span>' if g else ''
    return f'<span style="position: relative; display: inline-block; line-height: 33px; padding: 0 5px; margin: 0 -3px; background: {LV[l]}; transform: rotate(-1deg)">{t}{gl}</span>'
def reader():
    o=P(0,0,'',f'width: 390px; height: 176px; background: {SU}; border-radius: 0 0 34px 34px')
    o+=P(6,52,ib('left','Back',25,2.8)+btn(f'피터 래빗{ic("dn",18,3)}',f'height: 44px; display: flex; align-items: center; gap: 6px; font: 800 18px/24px {S}')+'<span style="flex: 1"></span>'+ib('scan','Focus mode',23,2.4)+ib('mark','Bookmark',23,2.4)+ib('menu','Reader menu',25,2.6),'width: 378px; display: flex; align-items: center')
    o+=P(22,106,'Once upon a time, there were four little rabbits.',f'width: 340px; font: 700 18px/25px {S}; letter-spacing: -.01em')
    o+=P(24,196,f'<p style="margin: 0">옛날 {w("옛적에",2,"old days")} 네 마리 작은 <span style="background: {K}; color: #fff; padding: 4px 6px 6px; margin: 0 -3px">토끼가</span> 있었답니다.</p><p style="margin: 0">그들의 이름은 플롭시, 몹시, 코튼 테일, 그리고 피터였어요.</p><p style="margin: 0">그들은 엄마랑 {w("커다란",0)} {w("전나무",2,"fir")} {w("뿌리",1,"root")} 밑 모래 언덕에서 살았답니다.</p>',f'width: 342px; font: 600 20.5px/54px {R}; letter-spacing: -.01em; word-break: keep-all')
    o+=P(10,572,P(20,8,'토끼',f'font: 400 118px/130px {HG}; letter-spacing: -.03em')+P(24,142,'tokki · Noun',f'font: 600 16px/22px {S}')+P(24,176,f'<span style="{X}; font-size: 36px; line-height: 46px; letter-spacing: -.05em; color: {SU}">rabbit</span>')+P(296,20,btn(ic('mark',27,2.6),f'width: 58px; height: 58px; border-radius: 29px; background: {PK}; color: {K}; display: flex; align-items: center; justify-content: center','Save word')+btn(ic('spk',27,2.6),f'width: 58px; height: 58px; border-radius: 29px; background: #fff; color: {K}; display: flex; align-items: center; justify-content: center','Play pronunciation'),'display: flex; flex-direction: column; gap: 10px'),f'width: 370px; height: 260px; border-radius: 34px; background: {CO}; color: #fff; overflow: hidden')
    return doc('C Reader',F,f'background: #fff; color: {K}; font-family: {S}',o)
def learn():
    o=row(20,52,358,f'<span style="{X}; font-size: 30px; line-height: 44px; letter-spacing: -.05em">Learn</span><span style="display: flex">{ib("lay","Stack view",25,2.6)}{ib("card","Cards view",23,2)}{ib("more","More",26,3.6)}</span>')
    pill=lambda t,a: btn(t,f'height: 40px; padding: 0 15px; border-radius: 20px; font: 700 15.5px/40px {S}; '+(f'background: #fff; color: {K}' if a else 'box-shadow: inset 0 0 0 2px #fff'))
    o+=P(20,106,pill('Today 5',1)+pill('Learning',0)+pill('Long-term',0),'display: flex; gap: 8px')
    o+=row(22,158,346,f'<span style="font-weight: 700">New words</span><span style="display: flex; gap: 14px"><span style="font-weight: 700; box-shadow: inset 0 -2.5px 0 #fff">Recent</span><span style="font-weight: 600">Most useful</span></span>',f'font: 600 15px/26px {S}')
    o+=P(38,212,'',f'width: 314px; height: 386px; border-radius: 34px; background: {PK}; transform: rotate(5deg)')+P(34,208,'',f'width: 322px; height: 386px; border-radius: 34px; background: {SU}; transform: rotate(-4deg)')
    o+=P(28,204,patt('피터 래빗',334,133.6,5)+P(0,146,'토끼',f'width: 334px; text-align: center; font: 400 132px/144px {HG}; letter-spacing: -.03em')+P(57,300,btn('Show meaning',f'width: 220px; height: 50px; border-radius: 12px; background: {K}; color: #fff; text-align: center; font: 700 16.5px/50px {S}'))+P(0,358,'피터 래빗 · seen once',f'width: 334px; text-align: center; font: 600 14.5px/20px {S}'),f'width: 334px; height: 394px; border-radius: 34px; background: #fff; color: {K}; overflow: hidden')
    b='flex: 1; height: 112px; border-radius: 30px; box-sizing: border-box; padding: 14px 20px; display: flex; flex-direction: column; justify-content: space-between; '
    t=f'font: 800 20px/26px {S}; letter-spacing: -.02em'
    o+=P(12,636,btn(ic('arl',34,3)+f'<span style="{t}">Don’t know</span>',b+f'background: {PK}; color: {K}')+btn(f'<span style="align-self: flex-end">{ic("arr",34,3)}</span><span style="{t}; text-align: right">Know</span>',b+f'background: {SU}; color: {K}'),'width: 366px; display: flex; gap: 10px')
    return doc('C Learn',F,f'background: {GR}; color: #fff; font-family: {S}',o+nav(2))
def song():
    o=P(6,52,ib('left','Back',25,2.8)+f'<span style="flex: 1"><span style="display: block; font: 800 18px/22px {S}">노을 길</span><span style="display: block; font: 600 13px/17px {S}">Sample song</span></span>'+ib('scan','Focus mode',23,2.4)+btn(ic('note',23,2.6),IB+f'border-radius: 22px; background: {K}; color: {PK}','Show video')+ib('menu','Song menu',25,2.6),'width: 378px; display: flex; align-items: center')
    o+=P(12,108,patt('노을 길',366,209.2,7,0,TO,SU),'width: 366px; height: 209px; border-radius: 34px; overflow: hidden')
    o+=P(12,328,ib('prev','Previous line',25,2.4,'','currentColor')+btn(ic('pause',28,4),IB+f'width: 60px; height: 60px; border-radius: 30px; background: {K}; color: #fff','Pause')+ib('next','Next line',25,2.4,'','currentColor')+ib('rep','Repeat line',23,2.6)+btn('1×',IB+f'font: 800 17px/20px {S}','Speed')+'<span style="flex: 1"></span>'+ib('minus','Lyrics earlier',21,2.8,'width: 34px;')+f'<span style="font: 700 14px/20px {S}">0.0s</span>'+ib('plus','Lyrics later',21,2.8,'width: 34px;'),'width: 366px; display: flex; align-items: center')
    y=404
    for i,(k,e) in enumerate(SONG):
        a=i==1; o+=P(12,y,f'<div style="font: 900 {29 if a else 24}px/{38 if a else 33}px {KB}; letter-spacing: -.045em; white-space: nowrap">{k}</div><div style="font: 700 15px/21px {S}">{e}</div>',f'width: 366px; box-sizing: border-box; padding: {"14px 16px 16px" if a else "8px 16px"}; border-radius: 26px; '+(f'background: {CO}; color: #fff' if a else 'color: #6b2546'))
        y+=100 if a else 80
    return doc('C Songs',F,f'background: {PK}; color: {K}; font-family: {S}',o+nav(1,PK))
SC={'CHome':home(),'CReader':reader(),'CLearn':learn(),'CSongs':song()}
