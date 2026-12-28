"""Round 2: Home with the carousel, and one version without it."""
from kit2 import *
C={'classic':('#9c3019','#7f2310','#fbdccb'),'book':('#1c5349','#123f37','#cfe4dd'),'article':('#282b5c','#1b1d45','#d7d9ee')}
def top(kind,nosw=False,h=520):
    g,dk,sf=C[kind]
    o=P(0,0,'',f'width: 390px; height: {h}px; background: {g}')
    o+=P(20,54,'noeul',f'font: 800 27px/40px {S}; letter-spacing: -.055em; color: #fff')
    wk=''.join(f'<i style="width: 7px; height: 7px; border-radius: 4px; background: #fff; opacity: {1 if s else .36}"></i>' for s in(1,1,0,1,1,1,0))
    o+=P(190,55,btn(f'{ic("sun",20,2)}<span>36</span><span style="display: flex; gap: 5px">{wk}</span>',f'height: 38px; padding: 0 14px; border-radius: 19px; background: {dk}; color: #fff; display: flex; align-items: center; gap: 9px; font: 700 15px/20px {S}','36 day streak, this week'),'width: 180px; display: flex; justify-content: flex-end')
    return o
def shelf(y,sec,n,bk,lab=True):
    o=row(20,y,360,f'<span style="display: flex; gap: 18px; font: 700 20px/44px {S}; letter-spacing: -.03em"><span>My books</span><span style="color: {M}; font-weight: 600">Library</span></span><span style="display: flex">{ib("grid","Grid view",21,2.1)}{ib("list","List view",21,1.8,f"color: {M};")}{ib("plus","Add a book",24,2.1)}</span>')
    o+=row(20,y+46,350,f'<span>{sec}</span><span style="color: {M}; font-weight: 600">{n}</span>',f'font: 700 15.5px/22px {S}')
    o+=P(20,y+78,''.join(f'<div style="width: 110px">{cover(t,110,5,"0 0 0 1px rgba(0,0,0,.06)",R)}<div style="font: 600 14.5px/20px {S}; margin-top: 7px">{t}</div></div>' for t in bk),'display: flex; gap: 10px')
    return o
def home(kind):
    g,dk,sf=C[kind]; o=top(kind)
    it=['classic','book','article']; i=it.index(kind)
    lb=''.join(btn(l+(ic('check',15,3) if k in done else ''),f'height: 44px; display: flex; align-items: center; gap: 4px; font: {700 if k==kind else 600} 15.5px/20px {S}; color: {"#fff" if k==kind else sf}; '+('box-shadow: inset 0 -2.5px 0 #fff' if k==kind else '')) for k,l,done in (('classic','Classic',DONE[kind]),('book','Book',DONE[kind]),('article','Article',DONE[kind])))
    o+=P(20,98,lb,'display: flex; gap: 24px')
    big='0 24px 40px -16px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.10)'
    dr={'classic':lambda w,s: classic('xyj',w,8,s),'book':lambda w,s: cover('呐喊',w,8,s,R),'article':lambda w,s: acard(w,8,s)}
    sm='0 14px 26px -14px rgba(0,0,0,.6)'
    o+=P(-50,184,dr[it[i-1]](134,sm))+P(306,184,dr[it[(i+1)%3]](134,sm))+P(108,154,dr[kind](174,big))
    T={'classic':('龙宫借宝','西游记 · Part 3','Read','3 min','8 new words',3),'book':('呐喊','鲁迅 · 18%','Resume','18%','41,805 characters',18),'article':('月球','Why we only see one side','Read','3 min','7 new words',0)}[kind]
    o+=P(20,430,f'<div style="font: 800 25px/32px {S}; letter-spacing: -.02em; color: #fff">{T[0]}</div><div style="font: 500 14.5px/20px {S}; color: {sf}">{T[1]}</div>','width: 236px')
    o+=P(262,434,btn(T[2]+ic('arr',18,2.4),f'width: 108px; height: 46px; border-radius: 23px; background: #fff; color: {dk}; display: flex; align-items: center; justify-content: center; gap: 7px; font: 700 16px/20px {S}'))
    if kind=='book': o+=P(20,498,f'<div style="width: 18%; height: 4px; border-radius: 2px; background: #fff"></div>',f'width: 350px; height: 4px; border-radius: 2px; background: {dk}')
    else: o+=P(20,487,f'{T[3]} · {T[4]}',f'font: 600 13px/18px {S}; color: {sf}')
    return ph('Home, '+kind,o+shelf(532,'HSK 5',4,('彷徨','孔乙己','狂人日记'))+nav(0))
DONE={'classic':[],'book':['classic'],'article':['classic']}
def homelist():
    g,dk,sf=C['book']; o=top('book',h=304)
    o+=P(20,112,cover('呐喊',112,7,'0 18px 30px -14px rgba(0,0,0,.6), 0 0 0 1px rgba(255,255,255,.10)',R)+f'<div style="flex: 1; display: flex; flex-direction: column; color: #fff"><div style="font: 800 26px/34px {S}; letter-spacing: -.02em">呐喊</div><div style="font: 500 14.5px/20px {S}; color: {sf}">鲁迅</div><div style="flex: 1"></div><div style="font: 600 13px/18px {S}; color: {sf}; margin-bottom: 6px">18%</div><div style="height: 4px; border-radius: 2px; background: {dk}; margin-bottom: 14px"><div style="width: 18%; height: 4px; border-radius: 2px; background: #fff"></div></div>{btn("Resume"+ic("arr",18,2.4),f"height: 46px; border-radius: 23px; background: #fff; color: {dk}; display: flex; align-items: center; justify-content: center; gap: 7px; font: 700 16px/20px {S}")}</div>','width: 350px; height: 168px; display: flex; gap: 18px')
    def tile(k,a,b,m,dn): return btn(f'{art(k,168,104,14)}<span style="display: block; font: 700 17px/23px {S}; margin-top: 10px">{a}</span><span style="display: block; font: 500 13.5px/19px {S}; color: {M}">{b}</span><span style="display: flex; align-items: center; gap: 5px; font: 600 13px/18px {S}; margin-top: 4px; color: {"#0c7a43" if dn else K}">{ic("check",15,3) if dn else ""}{m}</span>','width: 168px; display: block')
    o+=P(20,322,f'Today',f'font: 700 20px/28px {S}; letter-spacing: -.03em')
    o+=P(20,360,tile('xyj','龙宫借宝','西游记 · Part 3','Read today',1)+tile('moon','月球','Science','3 min · 7 new words',0),'display: flex; gap: 14px')
    return ph('Home, all at once',o+shelf(546,'HSK 5',4,('彷徨','孔乙己','狂人日记'))+nav(0))
SC={'HomeClassic':home('classic'),'HomeBook':home('book'),'HomeArticle':home('article'),'HomeList':homelist()}
