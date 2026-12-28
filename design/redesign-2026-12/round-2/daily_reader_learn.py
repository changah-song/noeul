"""Round 2: daily classic and article, the reader, and Learn."""
from kit2 import *
RED='#9c3019'; GRN='#1c5349'
LV=['#d3f2dc','#ffe9b0','#ffd9cf']
def w(t,l,g='',c=None):
    gl=f'<span style="position: absolute; left: 50%; top: 33px; transform: translateX(-50%); font: 600 11.5px/14px {S}; color: {M}; white-space: nowrap">{g}</span>' if g else ''
    return f'<span style="position: relative; display: inline-block; line-height: 30px; padding: 0 2px; margin: 0 -1px; border-radius: 5px; background: {LV[l]}">{t}{gl}</span>'
def head(t): return P(6,52,ib('left','Back',24,2)+btn(f'{t}{ic("dn",16,2.2)}',f'height: 44px; display: flex; align-items: center; gap: 5px; font: 700 16.5px/24px {S}')+'<span style="flex: 1"></span>'+ib('scan','Focus mode')+ib('mark','Bookmark')+ib('menu','Reader menu',24),'width: 378px; display: flex; align-items: center')
def pick():
    o=P(6,52,ib('x','Close',23,2.2),'')
    o+=P(20,100,f'<h1 style="margin: 0; font: 800 28px/36px {S}; letter-spacing: -.035em">Pick a classic</h1><p style="margin: 6px 0 0; font: 400 15.5px/22px {S}; color: {M}">A three-minute part every day, written for your level. Switch whenever you like.</p>','width: 340px')
    y=202
    for k,en,ln,st in (('xyj','Journey to the West','A monkey king, a quiet monk and a very long road.','Part 3 is next'),('sgyy','Three Kingdoms','Three rulers, one empire, and a lot of tricks.',''),('lzzy','Strange Tales','Ghosts and fox spirits. A new story every few days.','')):
        on=bool(st)
        o+=P(20,y,btn(classic(k,96,7,'0 10px 18px -10px rgba(0,0,0,.5)')+f'<span style="flex: 1; min-width: 0"><span style="display: block; font: 700 21px/28px {S}">{CL[k][0]}</span><span style="display: block; font: 600 14px/20px {S}; color: {M}">{en}</span><span style="display: block; font: 400 14.5px/21px {S}; margin-top: 8px">{ln}</span>'+(f'<span style="display: inline-flex; align-items: center; gap: 5px; font: 700 13.5px/20px {S}; margin-top: 8px; color: {RED}">{ic("check",15,3)}{st}</span>' if on else '')+'</span>',f'width: 350px; height: 172px; box-sizing: border-box; padding: 14px; border-radius: 20px; display: flex; gap: 16px; align-items: center; '+(f'background: #fff; box-shadow: inset 0 0 0 2px {RED}' if on else f'background: {SF}')))
        y+=184
    o+=P(20,768,btn('Read part 3',f'width: 350px; height: 54px; border-radius: 27px; background: {RED}; color: #fff; text-align: center; font: 700 16.5px/54px {S}'))
    return ph('Pick a classic',o)
def part():
    o=head('西游记 · Part 3')+P(0,98,f'<div style="width: 46%; height: 3px; background: {RED}"></div>',f'width: 390px; height: 3px; background: {LN}')
    o+=P(24,122,f'<h1 style="margin: 0; font: 700 29px/40px {R}">龙宫借宝</h1><p style="margin: 2px 0 0; font: 500 14.5px/21px {S}; color: {M}">Borrowing treasure from the Dragon Palace</p>')
    body=f'孙悟空走到桥头，跳进水里，一直游到了东海海底。老龙王听说{w("邻居",0)}来了，连忙出来{w("迎接",1,"welcome")}，请他坐下喝茶。|悟空说：“我会不少{w("本领",1,"skills")}，可是没有一件好用的{w("兵器",2,"weapon")}，想向你借一件。”|龙王先叫人拿来一把大刀。悟空摇摇头：“我不会用刀，换一件吧。”'
    o+=P(24,200,''.join(f'<p style="margin: 0 0 8px">{p}</p>' for p in body.split('|')),f'width: 342px; font: 500 20.5px/50px {R}')
    o+=P(0,732,row(24,16,342,f'<span>Adapted from 吴承恩</span>{btn("See the original",f"height: 44px; font: 700 14px/44px {S}; text-decoration: underline; text-underline-offset: 3px")}',f'font: 500 14px/20px {S}; color: {M}'),f'width: 390px; height: 112px; background: #fff; border-top: 1px solid {LN}')
    return ph('Part 3, reading',o)
def done():
    o=P(6,52,ib('x','Close',23,2.2))
    o+=P(20,100,f'<h1 style="margin: 0; font: 800 28px/36px {S}; letter-spacing: -.035em">Which were new to you?</h1><p style="margin: 6px 0 0; font: 400 15.5px/22px {S}; color: {M}">Saved words come back in later parts.</p>','width: 350px')
    WS=[('兵器','bīngqì','weapon',1),('迎接','yíngjiē','to go out and welcome',1),('本领','běnlǐng','skill, ability',1),('邻居','línjū','neighbour',0),('海底','hǎidǐ','bottom of the sea',0),('摇头','yáotóu','to shake one’s head',0),('连忙','liánmáng','at once, quickly',0)]
    for i,(a,p,m,s) in enumerate(WS):
        b=btn((ic('check',17,3) if s else ic('plus',18,2.4))+('Saved' if s else 'Save'),f'height: 40px; width: 92px; border-radius: 20px; display: flex; align-items: center; justify-content: center; gap: 5px; font: 700 14px/20px {S}; '+(f'background: {RED}; color: #fff' if s else f'background: {SF}'))
        o+=row(20,190+i*70,350,f'<span><span style="font: 700 20px/28px {S}">{a}</span><span style="font: 500 17px/28px {S}; margin-left: 9px">{p}</span><span style="display: block; font: 400 14px/20px {S}; color: {M}">{m}</span></span>{b}',f'height: 70px; border-bottom: 1px solid {LN}')
    o+=P(20,704,btn('Done, 3 words saved',f'width: 350px; height: 54px; border-radius: 27px; background: {K}; color: #fff; text-align: center; font: 700 16.5px/54px {S}'))
    o+=P(20,770,'Part 4 is ready tomorrow',f'width: 350px; text-align: center; font: 500 14.5px/22px {S}; color: {M}')
    return ph('Part done',o)
def topics():
    o=P(6,52,ib('x','Close',23,2.2))
    o+=P(20,100,f'<h1 style="margin: 0; font: 800 28px/36px {S}; letter-spacing: -.035em">Today’s article</h1><p style="margin: 6px 0 0; font: 400 15.5px/22px {S}; color: {M}">Pick what you like. Three new ones each day.</p>','width: 350px')
    ch=lambda t,a: btn((ic('check',16,3) if a else '')+t,f'height: 44px; padding: 0 16px; border-radius: 22px; display: flex; align-items: center; gap: 6px; font: 600 15px/20px {S}; '+(f'background: {K}; color: #fff' if a else f'background: {SF}'))
    o+=P(20,186,''.join(ch(t,a) for t,a in (('Science',1),('History',1),('Art',0),('Food',1),('Nature',0),('Music',0),('Places',0),('Sport',0))),'width: 350px; display: flex; flex-wrap: wrap; gap: 8px')
    y=356
    for i,(k,t,e,c) in enumerate((('moon','月球','Why we only ever see one side of it','Science'),('dun','敦煌','Caves in the desert, painted over a thousand years','History'),('pot','火锅','One pot, one table, many broths','Food'))):
        o+=P(20,y,btn(art(k,84,84,14)+f'<span style="flex: 1; min-width: 0"><span style="display: block; font: 600 12.5px/17px {S}; color: {M}">{c}</span><span style="display: block; font: 700 19px/26px {S}">{t}</span><span style="display: block; font: 400 14px/19px {S}; color: {M}">{e}</span></span>'+(f'<span style="color: #282b5c">{ic("check",22,3)}</span>' if i==0 else ''),f'width: 350px; height: 108px; box-sizing: border-box; padding: 12px; border-radius: 20px; display: flex; gap: 14px; align-items: center; '+('box-shadow: inset 0 0 0 2px #282b5c' if i==0 else f'background: {SF}')))
        y+=118
    o+=P(20,714,f'<label for="tp" style="position: absolute; left: 18px; top: 0; font: 500 15px/50px {S}; color: {M}">Or type any topic</label><input id="tp" type="text" style="width: 350px; height: 50px; box-sizing: border-box; border: 0; border-radius: 25px; background: {SF}; padding: 0 18px; font: 500 15px/20px {S}">')
    o+=P(20,776,btn('Read about 月球',f'width: 350px; height: 54px; border-radius: 27px; background: #282b5c; color: #fff; text-align: center; font: 700 16.5px/54px {S}'))
    return ph('Pick an article',o)
def reader():
    o=head('呐喊')
    o+=P(24,100,'I had plenty of dreams too when I was young. Most are forgotten now, and I don’t count that as a loss.',f'width: 342px; font: 500 15px/22px {S}; color: {M}')
    o+=P(24,180,f'<p style="margin: 0">我在年青时候也{w("曾经",0)}做过许多梦，后来大半<span style="background: {GRN}; color: #fff; border-radius: 5px; padding: 3px 4px 4px; margin: 0 -1px">忘却</span>了，但自己也并不以为{w("可惜",1,"a pity")}。所谓回忆者，虽说可以使人{w("欢欣",2,"joyful")}，有时也{w("不免",1,"inevitably")}使人{w("寂寞",1,"lonely")}。</p>',f'width: 342px; font: 500 21px/54px {R}')
    o+=P(0,574,f'<div style="width: 38px; height: 4px; border-radius: 2px; background: #d5d8dc; margin: 0 auto 14px"></div><div style="display: flex; align-items: center; justify-content: space-between"><div style="display: flex; align-items: baseline; gap: 14px"><span style="font: 700 32px/44px {S}">忘却</span><span style="font: 500 27px/44px {S}; letter-spacing: 0">wàngquè</span></div>{btn(ic("spk",23,2),IB+f"border-radius: 22px; background: {SF}","Play pronunciation")}</div><div style="display: flex; align-items: baseline; gap: 12px; padding: 12px 0 18px"><span style="font: 600 13.5px/20px {S}; color: {M}">Verb</span><span style="font: 500 18px/26px {S}">to forget</span></div>{btn(ic("mark",20,2.2)+"Save word",f"width: 100%; height: 52px; border-radius: 26px; background: {GRN}; color: #fff; display: flex; align-items: center; justify-content: center; gap: 8px; font: 700 16.5px/20px {S}")}<div style="display: flex; gap: 10px; margin-top: 14px; font: 500 14px/20px {S}; color: {M}"><span><b style="color: {K}">忘</b> wàng, forget</span><span><b style="color: {K}">却</b> què, away</span></div>','width: 390px; height: 270px; box-sizing: border-box; padding: 9px 20px 0; background: #fff; border-radius: 22px 22px 0 0; box-shadow: 0 -8px 34px rgba(17,18,20,.13)')
    return ph('Reader, word looked up',o)
def learn():
    o=row(20,52,358,f'<span style="font: 800 27px/44px {S}; letter-spacing: -.04em">Learn</span><span style="display: flex">{ib("lay","Stack view",22,2.1)}{ib("card","Cards view",21,1.8,f"color: {M};")}{ib("more","More",23,3)}</span>')
    t=''
    for i,(n,l) in enumerate(((5,'Today'),(38,'Learning'),(112,'Long-term'))): t+=btn(f'<span style="display: block; font: 800 29px/35px {S}; letter-spacing: -.04em">{n}</span><span style="display: block; font: 600 13px/18px {S}">{l}</span>','flex: 1; height: 82px; padding: 12px 14px; box-sizing: border-box; border-radius: 16px; '+(f'background: {K}; color: #fff' if i==0 else f'background: {SF}'))
    o+=P(20,102,t,'width: 350px; display: flex; gap: 8px')
    ch=lambda t,a: btn(t,f'height: 36px; padding: 0 14px; border-radius: 18px; font: 600 14px/36px {S}; '+(f'background: {K}; color: #fff' if a else f'background: {SF}'))
    o+=row(20,202,350,f'<span style="font: 700 18px/36px {S}; letter-spacing: -.025em">New words</span><span style="display: flex; gap: 6px">{ch("Recent",1)}{ch("Most useful",0)}</span>')
    y=250; hid=lambda w_: f'<span style="display: inline-block; width: {w_}px; height: 13px; border-radius: 4px; background: #e3e5e9; vertical-align: middle"></span>'
    for i,(a,p,m,src,n) in enumerate((('兵器','bīngqì','weapon','西游记 · Part 3',1),('忘却','wàngquè','to forget','呐喊',2),('寂寞','jìmò','lonely','呐喊',1),('绕','rào','to go round','月球 · article',3),('路口','lùkǒu','crossing','晚霞 · song',1))):
        rv=i==1; op=i==0
        inner=f'<span><span style="font: 700 20px/28px {S}">{a}</span><span style="font: 500 17px/28px {S}; margin-left: 10px">{p if op else hid(58)}</span><span style="display: block; font: 500 15px/22px {S}">{m if op else hid(96)}</span><span style="display: block; font: 500 12.5px/18px {S}; color: {M}">{src}</span></span>{slits(n)}'
        if rv: o+=P(0,y,f'{ic("check",22,2.6)}Know',f'width: 390px; height: 90px; box-sizing: border-box; padding-left: 22px; background: #0c7a43; color: #fff; display: flex; align-items: center; gap: 8px; font: 700 16px/20px {S}')
        o+=P(112 if rv else 0,y,inner,f'width: 390px; height: 90px; box-sizing: border-box; padding: 0 20px; background: #fff; display: flex; align-items: center; justify-content: space-between; border-bottom: 1px solid {LN}'+('; box-shadow: -8px 0 20px rgba(17,18,20,.14)' if rv else '')); y+=90
    o+=row(20,y+12,350,f'<span style="display: flex; align-items: center; gap: 7px">{ic("arl",17,2.2)}Don’t know</span><span style="display: flex; align-items: center; gap: 7px">Know{ic("arr",17,2.2)}</span>',f'font: 600 14px/20px {S}; color: {M}')
    return ph('Learn',o+nav(2))
SC={'PickClassic':pick(),'PartRead':part(),'PartDone':done(),'PickArticle':topics(),'WordCard':reader(),'LearnTwo':learn()}
