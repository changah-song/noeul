"""Round 2: the Songs tab, lyrics, importing songs, and the nine classic covers."""
from kit2 import *
def srow(i,y,x='',cur=False):
    t,l,d_=SONGS[i]
    return row(20,y,356,f'<span style="display: flex; gap: 13px; align-items: center">{alb(i,50,8)}<span><span style="display: block; font: 700 16.5px/23px {S}">{t}</span><span style="display: block; font: 500 13.5px/19px {S}; color: {M}">{l} · {d_}</span></span></span>{ib("heart","Liked",21,2,f"color: {K};",K)}','height: 62px')
def tabhome():
    o=row(20,52,360,f'<span style="font: 800 27px/44px {S}; letter-spacing: -.04em">Songs</span><span style="display: flex">{ib("find","Search songs",23,2.1)}{ib("plus","Add songs",25,2.1)}</span>')
    fan=P(0,14,alb(1,96,12),'transform: rotate(-9deg); opacity: 1')+P(34,8,alb(2,104,12),'transform: rotate(5deg)')+P(16,0,alb(0,124,14),'box-shadow: 0 16px 28px -12px rgba(0,0,0,.45); border-radius: 14px')
    o+=P(20,112,f'<div style="position: relative; width: 150px; height: 130px; flex: none">{fan}</div><div style="flex: 1"><div style="font: 800 22px/28px {S}; letter-spacing: -.03em">Liked songs</div><div style="font: 500 14.5px/20px {S}; color: {M}">148 songs</div><div style="display: flex; gap: 8px; margin-top: 16px">{btn(ic("play",20,1.8,"currentColor")+"Play",f"flex: 1; height: 48px; border-radius: 24px; background: {K}; color: #fff; display: flex; align-items: center; justify-content: center; gap: 7px; font: 700 16px/20px {S}")}{btn(ic("shuf",21,2.1),f"width: 48px; height: 48px; border-radius: 24px; background: {SF}; display: flex; align-items: center; justify-content: center","Shuffle")}</div></div>','width: 350px; display: flex; gap: 16px; align-items: center')
    o+=P(20,266,'Tap to play',f'font: 700 18px/26px {S}; letter-spacing: -.025em')
    g=''
    for i in (4,5,6,3,7,1): g+=btn(f'{alb(i,110,12)}<span style="display: block; font: 600 14px/19px {S}; margin-top: 7px; white-space: nowrap">{SONGS[i][0]}</span><span style="display: block; font: 500 12.5px/16px {S}; color: {M}">{SONGS[i][1]}</span>','width: 110px','Play '+SONGS[i][0])
    o+=P(20,302,g,'width: 350px; display: flex; flex-wrap: wrap; gap: 16px 10px')
    o+=P(20,640,btn(f'<span style="width: 44px; height: 44px; border-radius: 22px; background: #fff; display: flex; align-items: center; justify-content: center; flex: none">{ic("plus",22,2.3)}</span><span style="flex: 1"><span style="display: block; font: 700 15.5px/21px {S}">Bring your liked songs</span><span style="display: block; font: 500 13.5px/19px {S}; color: {M}">YouTube, Apple Music or Spotify</span></span>{ic("rt",19,2.2)}',f'width: 350px; height: 72px; box-sizing: border-box; padding: 0 16px 0 14px; border-radius: 20px; background: {SF}; display: flex; align-items: center; gap: 13px'))
    o+=P(20,728,'Recently added',f'font: 700 18px/26px {S}; letter-spacing: -.025em')
    return ph('Songs',o+nav(1))
def ctl(y,sz=54): return P(12,y,ib('rep','Repeat line',22,2)+'<span style="flex: 1"></span>'+ib('prev','Previous',26,2,'','currentColor')+btn(ic('pause',25,3.6),IB+f'width: {sz}px; height: {sz}px; border-radius: {sz//2}px; background: {K}; color: #fff; margin: 0 10px','Pause')+ib('next','Next',26,2,'','currentColor')+'<span style="flex: 1"></span>'+btn('1×',IB+f'font: 700 15px/20px {S}','Speed'),'width: 366px; display: flex; align-items: center')
LY=[('太阳慢慢落下去','The sun goes slowly down'),('天边留下一片红','and leaves the edge of the sky red'),('你说明天再见吧','You said, see you tomorrow then'),('我站在路口没有动','I stood at the crossing and didn’t move')]
BAND='#fdeee2'
def playing():
    o=P(0,50,alb(0,219,0,390))
    o+=P(0,269,f'<div><div style="font: 700 21px/29px {S}">{LY[1][0]}</div><div style="font: 500 14.5px/21px {S}; color: #7a3a14; margin-top: 1px">{LY[1][1]}</div></div>{ib("lines","Open all lyrics",23,2.2)}',f'width: 390px; height: 78px; box-sizing: border-box; padding: 0 12px 0 20px; background: {BAND}; display: flex; align-items: center; justify-content: space-between')
    o+=row(20,358,356,f'<span><span style="display: block; font: 700 17.5px/24px {S}">晚霞</span><span style="display: block; font: 500 13.5px/19px {S}; color: {M}">HSK 3 · 4 new words</span></span>{ib("heart","Liked",23,2,f"color: {K};",K)}')
    o+=ctl(408)
    o+=row(20,480,350,f'<span style="font: 700 18px/26px {S}; letter-spacing: -.025em">Up next</span><span style="font: 600 14px/26px {S}; color: {M}">Liked songs</span>')
    for n,i in enumerate((2,4,6,7)): o+=srow(i,514+n*62)
    return ph('Songs, playing',o+nav(1))
def lyrics():
    o=P(6,52,ib('dn','Back to songs',25,2.2)+f'<span style="flex: 1"><span style="display: block; font: 700 16.5px/22px {S}">晚霞</span><span style="display: block; font: 500 12.5px/17px {S}; color: {M}">HSK 3</span></span>'+ib('scan','Focus mode')+ib('note','Hide video',22,2.2)+ib('menu','Song menu',24),'width: 378px; display: flex; align-items: center')
    o+=P(0,102,alb(0,219,0,390)); y=321
    for i,(k,e) in enumerate(LY):
        a=i==1; tx=k.replace('天边',f'<span style="background: #ffd9a8; border-radius: 5px; padding: 1px 2px; margin: 0 -2px">天边</span>') if a else k
        o+=P(0,y,f'<div style="font: {800 if a else 600} 23px/32px {S}; color: {K if a else M}">{tx}</div><div style="font: 500 15px/21px {S}; color: {"#7a3a14" if a else M}; margin-top: 2px">{e}</div>',f'width: 390px; height: 92px; box-sizing: border-box; padding: 18px 22px; border-bottom: 1px solid {LN}; '+(f'background: {BAND}' if a else '')); y+=92
    o+=ctl(704)
    o+=P(0,770,ib('minus','Lyrics earlier',18,2.2)+f'<span style="font: 600 13.5px/20px {S}; color: {M}; width: 92px; text-align: center">Lyrics 0.0s</span>'+ib('plus','Lyrics later',18,2.2),'width: 390px; display: flex; align-items: center; justify-content: center')
    return ph('Lyrics',o)
def imp():
    o=P(6,52,ib('x','Close',23,2.2))
    o+=P(20,100,f'<h1 style="margin: 0; font: 800 28px/36px {S}; letter-spacing: -.035em">Bring your songs</h1><p style="margin: 6px 0 0; font: 400 15.5px/22px {S}; color: {M}">noeul finds each one with its lyrics, so you can play it right away.</p>','width: 340px')
    def card(y,h,t,s,ic_,ex): return P(20,y,f'<div style="display: flex; gap: 13px; align-items: center"><span style="width: 44px; height: 44px; border-radius: 22px; background: #fff; display: flex; align-items: center; justify-content: center; flex: none">{ic(ic_,22,2)}</span><span><span style="display: block; font: 700 17px/23px {S}">{t}</span><span style="display: block; font: 400 14px/20px {S}; color: {M}">{s}</span></span></div>{ex}',f'width: 350px; height: {h}px; box-sizing: border-box; padding: 16px; border-radius: 20px; background: {SF}')
    bt=lambda t: btn(t,f'width: 100%; height: 48px; margin-top: 14px; border-radius: 24px; background: {K}; color: #fff; text-align: center; font: 700 15.5px/48px {S}')
    fld=f'<div style="position: relative; margin-top: 14px; display: flex; gap: 8px"><label for="yt" style="position: absolute; left: 18px; top: 0; font: 500 15px/48px {S}; color: {M}">Playlist link</label><input id="yt" type="text" style="flex: 1; min-width: 0; height: 48px; box-sizing: border-box; border: 0; border-radius: 24px; background: #fff; padding: 0 18px; font: 500 15px/20px {S}">{btn("Add",f"width: 76px; height: 48px; border-radius: 24px; background: {K}; color: #fff; text-align: center; font: 700 15.5px/48px {S}")}</div>'
    o+=card(194,140,'YouTube or YouTube Music','Share the playlist, then paste its link',  'link',fld)
    o+=card(346,140,'Apple Music','Choose the playlists you want','note',bt('Connect'))
    o+=card(498,140,'Spotify','Screenshot your liked songs','img',bt('Choose screenshots'))
    o+=P(20,650,btn(f'{ic("pen",21,2)}Type or paste a list of songs',f'width: 350px; height: 56px; border-radius: 28px; box-shadow: inset 0 0 0 1.5px #cfd2d7; display: flex; align-items: center; justify-content: center; gap: 9px; font: 600 15.5px/20px {S}'))
    return ph('Bring your songs',o)
def found():
    o=P(6,52,ib('left','Back',24,2.2))
    o+=P(20,100,f'<h1 style="margin: 0; font: 800 28px/36px {S}; letter-spacing: -.035em">142 of 148 found</h1><p style="margin: 6px 0 0; font: 400 15.5px/22px {S}; color: {M}">2 need a look. 4 have no lyrics yet.</p>','width: 340px')
    o+=P(20,182,f'<div style="width: 96%; height: 6px; border-radius: 3px; background: {K}"></div>',f'width: 350px; height: 6px; border-radius: 3px; background: #dfe1e5')
    o+=P(20,212,'Which version?',f'font: 700 18px/26px {S}; letter-spacing: -.025em')
    for n,(i,a,b) in enumerate(((3,'Studio, 4:31','Live, 5:12'),(5,'Original, 3:50','Cover, 3:44'))):
        c=lambda t,on: btn(t,f'flex: 1; height: 44px; border-radius: 22px; text-align: center; font: 600 14px/44px {S}; '+(f'background: {K}; color: #fff' if on else 'background: #fff'))
        o+=P(20,250+n*134,f'<div style="display: flex; gap: 13px; align-items: center">{alb(i,48,8)}<span style="font: 700 16.5px/23px {S}">{SONGS[i][0]}</span></div><div style="display: flex; gap: 8px; margin-top: 12px">{c(a,1)}{c(b,0)}</div>',f'width: 350px; height: 124px; box-sizing: border-box; padding: 10px 12px; border-radius: 20px; background: {SF}')
    o+=row(20,526,350,f'<span style="font: 700 18px/26px {S}; letter-spacing: -.025em">Ready to play</span><span style="font: 600 14px/26px {S}; color: {M}">142</span>')
    for n,i in enumerate((0,1,2,4)): o+=srow(i,558+n*62)
    o+=P(0,748,P(20,12,btn('Add 142 songs',f'width: 350px; height: 54px; border-radius: 27px; background: {K}; color: #fff; text-align: center; font: 700 16.5px/54px {S}')),f'width: 390px; height: 96px; background: #fff; border-top: 1px solid {LN}')
    return ph('Songs found',o)
def nine():
    o=f'<div style="display: flex; flex-direction: column; gap: 40px">'
    for l,ks in (('Chinese',('xyj','sgyy','lzzy')),('Korean',('hgd','guw','chn')),('English',('shk','tri','frk'))):
        o+=f'<div style="display: flex; align-items: center; gap: 32px"><div style="width: 110px; font: 700 20px/28px {S}; letter-spacing: -.02em">{l}</div>'+''.join(classic(k,150,8,'0 16px 28px -16px rgba(0,0,0,.45)') for k in ks)+'</div>'
    return doc('Nine classics',F,f'background: #fff; color: {K}; font-family: {S}; padding: 50px 56px',o+'</div>',770,855)
SC={'SongsTab':tabhome(),'SongsPlaying':playing(),'Lyrics':lyrics(),'BringSongs':imp(),'SongsFound':found(),'NineClassics':nine()}
