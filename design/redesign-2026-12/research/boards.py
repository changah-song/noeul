"""The research boards. RWhy needs an app screenshot that is not in the repo."""
import json,colorsys,os
from kit import *
F="family=Inter:wght@400;500;600;700;800"
S="Inter,'Apple SD Gothic Neo','Noto Sans KR',system-ui,sans-serif"; K='#111214'; M='#5b5e64'; L='#e3e5e8'
A=lambda u,t: f'<a href="{u}">{t}</a>'
css='a{color:#1546c0;text-decoration:underline;text-underline-offset:2px}a:hover{color:#0c2f86}\n.t{border-collapse:separate;border-spacing:0;overflow:clip}\n.t tbody tr:last-child td,.t tbody tr:last-child th{border-bottom:0}\n'
def board(title,inner,w,h): return doc(title,F,f'background: #ffffff; color: {K}; font-family: {S}; padding: 56px 60px',inner,w,h,css)
H=lambda t,s: f'<h1 style="margin: 0; font: 800 40px/48px {S}; letter-spacing: -.035em; max-width: 1080px">{t}</h1><p style="margin: 12px 0 0; font: 400 18px/28px {S}; color: {M}; max-width: 900px">{s}</p>'
# ---------- 1 diagnosis
FO='https://www.foundra.ai/key-reads/llm-ui-smells-does-your-app-look-ai-built-eight-fixes-first-time-founders-december-2026'; GI='https://www.gigazine.net/gsc_news/en/20260423-design-slop'
tells=[('Fraunces headings',f'Two write-ups name Fraunces as a default AI font: {A(FO,"Foundra")} pairs it with cream pages, and {A(GI,"a count of 500 sites")} lists it with four others.'),
('Off-white page, near-black ink','Of the 64 solid colours in the theme, 56 are grey, ink or off-white. The other 8 mark word levels, status and errors. None is Noeul’s own.'),
('Nothing is big','Text styles run from 10 to 28 px, so the book title and the word you’re learning never take over the screen.'),
('The covers’ colour stops at the cover','The page, buttons and tabs look the same whichever book is open.'),
('Two tabs at the bottom','The book apps I looked at mostly use a bar of three to five. Here Songs sits in a third text tab, and your profile in a corner icon.')]
mk=lambda n,x,y: P(x,y,str(n),f'width: 30px; height: 30px; border-radius: 15px; background: #e02d12; color: #fff; text-align: center; font: 700 15px/30px {S}; box-shadow: 0 0 0 3px #fff')
shot=f'<div style="position: relative; width: 340px; height: 763px; flex: none"><img src="/_blob/f301989e2b28e36a68f5f42ea7acbdb0" alt="Noeul Home as it is today" style="display: block; width: 340px; height: 763px; border-radius: 34px; box-shadow: 0 0 0 1px {L}">'+mk(1,200,54)+mk(2,-15,250)+mk(3,184,322)+mk(4,262,150)+mk(5,262,712)+'</div>'
li=''.join(f'<div style="display: flex; gap: 18px"><span style="flex: none; width: 30px; height: 30px; border-radius: 15px; background: #e02d12; color: #fff; text-align: center; font: 700 15px/30px {S}">{i+1}</span><div><h2 style="margin: 0; font: 700 21px/30px {S}; letter-spacing: -.02em">{a}</h2><p style="margin: 4px 0 0; font: 400 16.5px/25px {S}; color: {M}">{b}</p></div></div>' for i,(a,b) in enumerate(tells))
cv=''.join(f'<img src="/_blob/{u}" alt="{t} cover" style="display: block; width: 100%; aspect-ratio: 2 / 3; object-fit: cover; border-radius: 5px">' for u,t in (('affd897d7f770db3db0333b2e00b8a55','A Tale of Two Cities'),('0ddff1613d92d3b4eae97f1608f531a7','Peter Pan'),('ca8a2e4ecf14dd8d8363e6095bb44bb8','Anne of Green Gables'),('4f692dff2ea176ee54027111b695b0e4','The Call of the Wild'),('cfad9ff8c356258f822b8b43fed5b325','A Christmas Carol'),('36fffa69c2af7d5fbff5936a225b7be4','The Brothers Karamazov'),('6381d75c0bba3a458e4f1db58d03f131','Les Misérables'),('63396fd9bdafdc18456ce62839512241','The Picture of Dorian Gray'),('a419fd1679a596b1c079226220a63484','Anna Karenina')))
fr=''.join(f'<span style="flex: 1; height: 40px; background: {c}; box-shadow: inset 0 0 0 1px rgba(0,0,0,.07)"></span>' for c in ('#fbf9f8','#ffffff','#f0eded','#e4e2e2','#c5c6cb','#9a9c9f','#5c5e63','#44474b','#202631'))
diag=H('Why Noeul reads as generic','The features are fine. The finish uses the same handful of choices that AI design tools reach for.')+f'<div style="display: flex; gap: 64px; margin-top: 44px">{shot}<div style="flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 26px; padding-top: 6px">{li}<div style="padding-top: 26px; border-top: 1px solid {L}"><h2 style="margin: 0 0 14px; font: 700 21px/30px {S}; letter-spacing: -.02em">The covers have colour. The interface around them doesn’t.</h2><div style="display: grid; grid-template-columns: repeat(9, minmax(0, 1fr)); gap: 8px">{cv}</div><div style="display: flex; border-radius: 6px; overflow: hidden; margin-top: 12px">{fr}</div></div></div></div>'
# ---------- 2 colour map
sw=json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)),'store_colours.json')))
pick={a:r[0] for a,r in sw.items()}
pick.update({'Speak':sw['Speak'][1],'Libby':sw['Libby'][1],'Millie':sw['Millie'][3],'WeRead':sw['WeRead'][4],'Opal':sw['Opal'][1],'Tiimo':sw['Tiimo'][3],'Spotify':sw['Spotify'][1]})
nice={'Millie':'밀리의서재','RIDI':'리디','Welaaa':'윌라','Bukjeok':'북적북적','WeRead':'微信读书','Not Boring Camera':'Not Boring Cam','Readwise Reader':'Readwise'}
def grp(h):
    r,g,b=[int(h[i:i+2],16)/255 for i in(1,3,5)]; mx,mn=max(r,g,b),min(r,g,b); hh,l,s=colorsys.rgb_to_hls(r,g,b)
    if mx<.21: return 'dark',hh
    if mx-mn<.085 and mn>.9: return ('cream' if r>b+.004 and mn<.999 else 'white'),hh
    return 'colour',hh
G={'colour':[],'dark':[],'white':[],'cream':[]}
for a,h in pick.items():
    g,hh=grp(h); G[g].append((hh,a,h))
def sws(k): return ''.join(f'<div style="width: 104px"><div style="height: 72px; border-radius: 10px; background: {h}; box-shadow: inset 0 0 0 1px rgba(0,0,0,.09)"></div><div style="font: 500 13px/18px {S}; margin-top: 6px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis">{nice.get(a,a)}</div></div>' for hh,a,h in sorted(G[k]))
def sec(k,t,extra=''): return f'<section style="margin-top: 36px"><h2 style="margin: 0 0 14px; font: 700 21px/30px {S}; letter-spacing: -.02em">{t} <span style="color: {M}; font-weight: 500">{len(G[k])}</span></h2><div style="display: flex; flex-wrap: wrap; gap: 16px 14px">{sws(k)}{extra}</div></section>'
me=f'<div style="width: 104px"><div style="height: 72px; border-radius: 10px; background: #fbf9f8; box-shadow: 0 0 0 3px #e02d12"></div><div style="font: 700 13px/18px {S}; margin-top: 6px; color: #c2240c">Noeul</div></div>'
nc=len(G['colour']); tot=len(pick)
cmap=H(f'{nc} of {tot} apps lead with a colour. {len(G["cream"])} lead with off-white.',f'I picked {tot} reading, language, music and award-winning apps. This is the background of each app’s first App Store screen, measured on 28 December 2026. Where that screen was a photo or a collage, I used the next flat one. This is store art, so it shows the colour a brand claims, not every screen inside the app.')+sec('colour','A colour')+sec('dark','Black or near-black')+sec('white','White or plain grey')+sec('cream','Off-white or cream',me)
# ---------- 3 table
st='https://apps.apple.com/'
rows=[('Unedo',st+'us/app/unedo-spanish-games-stories/id6503170902','4.8 · 400','Closest to Noeul: reading for people past beginner. Poster colours and chunky type outside, a calm serif page inside. Won a 2026 App Store Award.','C'),
('Apple Books',st+'us/app/apple-books/id364709193','4.6 · 215K','The audiobook player and the reader’s settings take on a warm tone; Home is one Continue row, then big picks.','A'),
('Libby',st+'us/app/libby-the-library-app/id1076402606','4.9 · 4.7M','A book’s page is split in two: a flat colour that suits the cover above, plain white below.','A'),
('Spotify',st+'us/app/spotify-music-and-podcasts/id324684580','4.8 · 43.9M','Lyrics fill the screen in heavy type on one flat colour.','A, D'),
('밀리의서재',st+'kr/app/id1213788923','4.5 · 50K','White pages, one loud yellow, text tabs on top and dense rows of covers. The Korean e-book standard.','B'),
('리디',st+'kr/app/id338813698','4.2 · 21K','Three covers across, with title and author under each, so you scan fast.','B'),
('LingQ',st+'us/app/lingq-learn-languages/id379385811','4.7 · 11K','Words sit on tinted blocks by how well you know them. Easier to spot than coloured letters.','B, C'),
('Headway',st+'us/app/headway-daily-micro-learning/id1457185832','4.6 · 117K','A week of circles you fill in, right where you start reading.','B'),
('Imprint',st+'us/app/imprint-visual-micro-learning/id1482780647','4.8 · 65K','Every lesson has its own art and colour, so no two screens look alike.','C'),
('Headspace',st+'us/app/headspace-sleep-meditation/id493145008','4.8 · 974K','Flat shapes and solid blocks, used the same way everywhere. You know it without the logo.','C'),
('Letterboxd',st+'us/app/letterboxd/id1054271011','4.8 · 88K','A tight wall of posters on dark. The app stays quiet and the art does the talking.','D'),
('How We Feel',st+'us/app/how-we-feel/id1562706384','4.9 · 31K','Feelings are coloured bubbles you pick from. A list became something you want to touch.','D')]
c1=f'padding: 15px 20px 15px 0; border-bottom: 1px solid {L}; vertical-align: top; text-align: left; '
tb=f'<table class="t" style="width: 100%; margin-top: 36px; table-layout: fixed"><thead><tr>'+''.join(f'<th scope="col" style="{c1}width: {w}%; font: 600 14.5px/20px {S}; color: {M}">{t}</th>' for t,w in (('App',15),('Rating · count',14),('What it does well',57),('Used in',14)))+'</tr></thead><tbody>'
for a,u,r,d_,x in rows: tb+=f'<tr><th scope="row" style="{c1}font: 700 17px/25px {S}">{A(u,a)}</th><td style="{c1}font: 400 16px/25px {S}; color: {M}; font-variant-numeric: tabular-nums">{r}</td><td style="{c1}font: 400 16.5px/25px {S}">{d_}</td><td style="{c1}font: 700 16.5px/25px {S}">{x}</td></tr>'
tb+='</tbody></table>'
AP='https://developer.apple.com/app-store/app-store-awards-2026/'
tab=H('What to copy, and from whom','Open a name to see the real screens. Ratings are as listed on 28 December 2026.')+tb+f'<div style="display: flex; gap: 48px; margin-top: 36px"><p style="flex: 1; margin: 0; font: 400 16.5px/26px {S}; color: {M}"><b style="color: {K}">Left out: the Duolingo look.</b> Mascots, thick-edged buttons and candy colours are what many language apps already borrow, and they sit oddly next to a novel.</p><p style="flex: 1; margin: 0; font: 400 16.5px/26px {S}; color: {M}"><b style="color: {K}">Award source:</b> {A(AP,"Apple’s 2026 App Store Awards list")}. Unedo won in Cultural Impact; Letterboxd was Apple TV App of the Year.</p></div>'
SZ={'RWhy':(1320,1030),'RColour':(1320,1190),'RCopy':(1320,1270)}
SC={'RWhy':board('Why Noeul reads as generic',diag,*SZ['RWhy']),'RColour':board('Colour across 44 apps',cmap,*SZ['RColour']),'RCopy':board('What to copy',tab,*SZ['RCopy'])}
