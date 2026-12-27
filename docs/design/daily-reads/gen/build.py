import json, os, sys, datetime
OUT=os.path.join(os.path.dirname(os.path.abspath(__file__)),'..','out')
INK='#202631'; TX='#1b1c1c'; SEC='#44474b'; TER='#6f7175'; DIV='#eceaea'; BOR='#e4e2e2'; MUT='#f0eded'; BG='#fbf9f8'
SANS="font-family:Inter,system-ui,sans-serif"; DISP="font-family:Fraunces,Georgia,serif"; ZH="font-family:'Noto Serif SC','Songti SC',serif"
P={
'book-open':'<path d="M2 3h6a4 4 0 0 1 4 4v14a3 3 0 0 0-3-3H2z"/><path d="M22 3h-6a4 4 0 0 0-4 4v14a3 3 0 0 1 3-3h7z"/>',
'layers':'<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 17 12 22 22 17"/><polyline points="2 12 12 17 22 12"/>',
'sun':'<circle cx="12" cy="12" r="5"/><path d="M12 1v2M12 21v2M4.2 4.2l1.4 1.4M18.4 18.4l1.4 1.4M1 12h2M21 12h2M4.2 19.8l1.4-1.4M18.4 5.6l1.4-1.4"/>',
'user':'<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
'right':'<polyline points="9 18 15 12 9 6"/>','left':'<polyline points="15 18 9 12 15 6"/>',
'x':'<path d="M18 6 6 18M6 6l12 12"/>','check':'<polyline points="20 6 9 17 4 12"/>','plus':'<path d="M12 5v14M5 12h14"/>',
'arrow':'<path d="M5 12h14"/><polyline points="12 5 19 12 12 19"/>','search':'<circle cx="11" cy="11" r="8"/><path d="m21 21-4.35-4.35"/>',
}
def ic(n,s=18,c='currentColor',w=2): return f'<svg aria-hidden="true" width="{s}" height="{s}" viewBox="0 0 24 24" fill="none" stroke="{c}" stroke-width="{w}" stroke-linecap="round" stroke-linejoin="round" style="flex:none;display:block">{P[n]}</svg>'
BTN='border:0;background:none;padding:0;margin:0;text-align:left;color:inherit;cursor:pointer;font:inherit'
def sif(c,b): return f'<sc-if value="{{{{ {c} }}}}" hint-placeholder-val="{{{{ true }}}}">{b}</sc-if>'
def sfor(l,a,b,n=3): return f'<sc-for list="{{{{ {l} }}}}" as="{a}" hint-placeholder-count="{n}">{b}</sc-for>'
def tiles(v,st): return f'<div aria-hidden="true" style="{st};flex:none;overflow:hidden;display:flex;flex-wrap:wrap;align-content:flex-start;background:{{{{ {v}.bg }}}}">'+sfor(f'{v}.tiles','t',f'<div style="width:25%;aspect-ratio:1;background:{{{{ {v}.fg }}}};border-radius:{{{{ t.r }}}}"></div>',24)+'</div>'
TOP=f'''<div style="flex:none;height:56px;padding:44px 24px 0;display:flex;align-items:center;justify-content:space-between">
<div style="width:64px;display:flex;align-items:center;gap:7px;color:{INK}"><svg role="img" aria-label="Goal reached" width="28" height="22" viewBox="0 0 28 26" fill="{INK}"><path d="M6.5 15a7.5 7.5 0 0 1 15 0z"/><rect y="15" width="28" height="2.6" rx="1.3"/><rect x="7" y="19.8" width="14" height="2" rx="1"/><rect x="10" y="24" width="8" height="2" rx="1"/></svg><span style="{SANS};font-size:14px;font-weight:600">36</span></div>
<div style="{DISP};font-size:22px;font-weight:600;letter-spacing:-.2px;color:{TX}">Noeul</div>
<div style="width:64px;display:flex;justify-content:flex-end"><button type="button" aria-label="Profile" style="{BTN};width:44px;height:44px;margin-right:-5px;display:flex;align-items:center;justify-content:center"><span style="width:34px;height:34px;border-radius:17px;background:{MUT};color:{SEC};display:flex;align-items:center;justify-content:center">{ic('user',16)}</span></button></div></div>'''
def pill(active,daily):
    T=[('read','Read','book-open')]+([('daily','Daily','sun')] if daily else [])+[('learn','Learn','layers')]
    s=''.join(f'<button type="button" aria-label="{l}" style="{BTN};height:44px;padding:0 {16 if daily else 18}px;border-radius:22px;display:flex;align-items:center;gap:8px;font-size:14px;font-weight:600;{"background:"+INK+";color:#fff" if k==active else "color:"+SEC}">{ic(i,17)}<span>{l}</span></button>' for k,l,i in T)
    return f'<div style="position:absolute;left:0;right:0;bottom:0;height:112px;background:linear-gradient(rgba(251,249,248,0),{BG} 78%);pointer-events:none"></div><nav aria-label="Main" style="{SANS};position:absolute;left:50%;transform:translateX(-50%);bottom:14px;display:flex;gap:4px;padding:4px;border-radius:26px;background:#fff;border:.5px solid {BOR};box-shadow:0 10px 28px rgba(0,0,0,.12)">{s}</nav>'
DOTS=f'<span aria-hidden="true" style="display:flex;gap:4px"><i class="d"></i><i class="d" style="animation-delay:.18s"></i><i class="d" style="animation-delay:.36s"></i></span>'
def status(v,size=13,c=TER):
    b=f'font-size:{size}px;line-height:18px'
    return (sif(f'{v}.isNew',f'<span style="{b};color:{c}">{{{{ {v}.expect }}}}</span>')
     +sif(f'{v}.writing',f'<span role="status" style="{b};color:{TX};font-weight:500;display:flex;align-items:center;gap:8px">{DOTS}Writing it for your level</span>')
     +sif(f'{v}.ready',f'<span role="status" style="{b};color:{TX};font-weight:600">Ready to read</span>')
     +sif(f'{v}.done',f'<span style="{b};color:{c};display:flex;align-items:center;gap:5px">{ic("check",14)}Read</span>'))
def change(v,st=''): return sif(f'{v}.isNew',f'<button type="button" onClick="{{{{ {v}.change }}}}" aria-label="{{{{ {v}.changeLabel }}}}" style="{BTN};{st};min-height:44px;font-size:13px;font-weight:600;color:{SEC}">Change</button>')
READER=sif('inReader',f'''<div style="position:absolute;inset:0;background:{BG};display:flex;flex-direction:column">
<div style="flex:none;padding:44px 12px 0;height:52px;display:flex;align-items:center"><button type="button" onClick="{{{{ closeReader }}}}" aria-label="Back" style="{BTN};width:44px;height:44px;display:flex;align-items:center;justify-content:center;color:{TX}">{ic('left',22)}</button><span style="flex:1;text-align:center;padding-right:44px;font-size:14px;font-weight:600;color:{TX};{ZH}">{{{{ reader.from }}}}</span></div>
<div style="flex:1;overflow:auto;padding:28px 28px 60px;{ZH};color:{TX}"><h2 style="margin:0 0 26px;font-size:28px;line-height:38px;font-weight:600">{{{{ reader.title }}}}</h2>{sfor('reader.paras','p',f'<p style="margin:0 0 22px;font-size:20px;line-height:37px">{{{{ p.t }}}}</p>')}<p style="margin:10px 0 0;font-size:13px;line-height:22px;color:{TER}">{{{{ reader.credit }}}}</p></div></div>''')
SEG=f'''<div style="display:flex;align-items:center;justify-content:space-between;padding-top:16px;border-top:1px solid {DIV}"><span style="font-size:15px;color:{TX}">Reading time</span><div role="group" aria-label="Reading time" style="display:flex;padding:3px;border-radius:14px;background:{MUT}">{sfor('times','m',f'<button type="button" onClick="{{{{ m.pick }}}}" aria-pressed="{{{{ m.on }}}}" style="{BTN};height:44px;padding:0 13px;border-radius:11px;font-size:14px;font-weight:600;color:{TX};background:{{{{ m.bg }}}}">{{{{ m.label }}}}</button>')}</div></div>'''
SHEET=sif('sheetOpen',f'''<div style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end"><button type="button" aria-label="Close" onClick="{{{{ closeSheet }}}}" style="{BTN};flex:1;background:rgba(27,28,28,.32);margin-bottom:-24px"></button>
<div role="dialog" aria-label="{{{{ sheetTitle }}}}" style="position:relative;background:#fff;border-radius:24px 24px 0 0;padding:20px 24px 28px;display:flex;flex-direction:column;gap:14px">
<div style="display:flex;align-items:center;justify-content:space-between"><h2 style="margin:0;{DISP};font-size:23px;line-height:28px;font-weight:600">{{{{ sheetTitle }}}}</h2><button type="button" aria-label="Close" onClick="{{{{ closeSheet }}}}" style="{BTN};width:44px;height:44px;margin-right:-12px;display:flex;align-items:center;justify-content:center;color:{SEC}">{ic('x',20)}</button></div>
{sif('sheetArticle',f'<form onSubmit="{{{{ submitTopic }}}}" style="margin:0;display:flex;align-items:center;gap:10px;height:48px;padding:0 6px 0 14px;border-radius:14px;background:{MUT};color:{TER}">{ic("search",17)}<input aria-label="Topic" value="{{{{ query }}}}" onChange="{{{{ typeTopic }}}}" placeholder="Any topic you&#39;re curious about" style="flex:1;min-width:0;border:0;outline-offset:4px;background:none;font:16px Inter,sans-serif;color:{TX}"><button type="submit" aria-label="Use this topic" style="{BTN};width:44px;height:44px;display:flex;align-items:center;justify-content:center;color:{TX}">{ic("arrow",18)}</button></form>')}
<div style="display:flex;flex-direction:column">{sfor('options','o',f'<button type="button" onClick="{{{{ o.pick }}}}" style="{BTN};display:flex;align-items:center;gap:14px;padding:9px 0">'+tiles('o.cover','width:36px;height:54px;border-radius:3px')+f'<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span style="{ZH};font-size:18px;line-height:25px;font-weight:600;color:{TX}">{{{{ o.name }}}}</span><span style="font-size:13px;line-height:18px;color:{TER}">{{{{ o.line }}}}</span></span>'+sif('o.on',ic('check',18,INK))+'</button>')}</div>{SEG}</div></div>''')

# ---------- A
def rowA(v,last): return f'''<div style="display:flex;align-items:center;gap:14px;padding:12px 0;{'' if last else 'border-bottom:1px solid '+DIV}"><button type="button" onClick="{{{{ {v}.tap }}}}" style="{BTN};flex:1;min-width:0;display:flex;align-items:center;gap:14px">{tiles(v+'.cover','width:52px;height:78px;border-radius:4px')}<span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:3px"><span style="display:flex;align-items:baseline;gap:8px"><span style="{ZH};font-size:19px;line-height:26px;font-weight:600;color:{TX}">{{{{ {v}.title }}}}</span><span style="font-size:13px;color:{TER};white-space:nowrap">{{{{ {v}.fromShort }}}}</span></span><span style="font-size:14px;line-height:19px;color:{SEC}">{{{{ {v}.hook }}}}</span>{status(v)}</span></button>{change(v)}</div>'''
HERO=f'''<div style="display:flex;flex-direction:column;align-items:center;padding-top:20px"><span style="font-size:13px;font-weight:600;color:{TER}">Continue reading</span><div style="margin-top:14px;width:192px;height:288px;border-radius:4px 10px 10px 4px;overflow:hidden;background:#faf6ec;box-shadow:0 14px 28px rgba(27,28,28,.22);display:flex;flex-direction:column">{tiles('book','width:192px;height:192px')}<div style="padding:16px;{ZH};display:flex;flex-direction:column;gap:4px"><b style="font-size:24px;line-height:31px">呐喊</b><span style="font-size:13px;color:#5c5e63">鲁迅</span></div></div></div>
<div style="padding:22px 18px 0"><div style="display:flex;justify-content:space-between;font-size:13px;color:{TER}"><b style="font-weight:600;color:{TX}">24%</b><span>61,204 words</span></div><div style="height:3px;border-radius:2px;background:{DIV};margin-top:8px"><div style="width:24%;height:3px;border-radius:2px;background:{INK}"></div></div><button type="button" style="{BTN};width:100%;height:52px;margin-top:16px;border-radius:14px;background:{INK};color:#fff;font-size:16px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:10px">Resume {ic('arrow',18)}</button></div>'''
def linkbtn(label,h): return f'<button type="button" onClick="{{{{ {h} }}}}" style="{BTN};min-height:44px;display:flex;align-items:center;gap:3px;font-size:14px;font-weight:600;color:{SEC}">{label}{ic("right",16)}</button>'
def hist(v='d',pad=True):
    def e(k): return sif(f'{v}.{k}.has',f'<button type="button" onClick="{{{{ {v}.{k}.open }}}}" style="{BTN};width:100%;min-height:52px;padding:7px 0;display:flex;align-items:center;gap:10px"><span style="flex:1;min-width:0;display:flex;flex-direction:column;gap:1px"><span style="display:flex;align-items:baseline;gap:8px"><span style="{ZH};font-size:17px;line-height:24px;font-weight:600;color:{TX}">{{{{ {v}.{k}.title }}}}</span><span style="font-size:13px;color:{TER}">{{{{ {v}.{k}.from }}}}</span></span><span style="font-size:13px;line-height:18px;color:{SEC}">{{{{ {v}.{k}.hook }}}}</span></span>'+sif(f'{v}.{k}.unread',f'<span style="font-size:13px;font-weight:600;color:{TX}">Unread</span>')+'</button>')
    return f'<div style="display:flex;gap:16px;padding:9px 0;border-top:1px solid {DIV}"><div style="flex:none;width:34px;padding-top:9px;display:flex;flex-direction:column;align-items:center"><span style="font-size:18px;line-height:22px;font-weight:600;color:{TX}">{{{{ {v}.num }}}}</span><span style="font-size:12px;line-height:16px;color:{TER}">{{{{ {v}.wd }}}}</span></div><div style="flex:1;min-width:0">{e("c")}{e("a")}</div></div>'
FILT=f'<div role="group" aria-label="Show" style="display:flex;gap:24px;border-bottom:1px solid {DIV}">{sfor("filters","f",f"""<button type="button" onClick="{{{{ f.pick }}}}" aria-pressed="{{{{ f.on }}}}" style="{BTN};height:44px;font-size:15px;font-weight:600;color:{{{{ f.color }}}};border-bottom:2px solid {{{{ f.line }}}};margin-bottom:-1px">{{{{ f.label }}}}</button>""")}</div>'
A=f'''{TOP}<div style="flex:1;margin-top:6px;overflow:auto;padding-bottom:120px">
<section style="padding:4px 18px 0">
{sif('notBoth',f'<div style="display:flex;align-items:center;justify-content:space-between"><h2 style="margin:0;{DISP};font-size:23px;line-height:28px;font-weight:600">Today&#39;s reads</h2>{linkbtn("Earlier","goEarlier")}</div><div style="border-top:1px solid {DIV};border-bottom:1px solid {DIV}">{rowA("c",False)}{rowA("a",True)}</div>')}
{sif('both',f'<button type="button" onClick="{{{{ goEarlier }}}}" style="{BTN};width:100%;min-height:52px;display:flex;align-items:center;gap:10px;border-top:1px solid {DIV};border-bottom:1px solid {DIV};color:{SEC}">{ic("check",16,INK)}<span style="flex:1;font-size:14px;color:{SEC}"><b style="font-weight:600;color:{TX}">Today&#39;s reads done.</b> Episode 12 tomorrow</span>{ic("right",16)}</button>')}
</section>{HERO}<div style="padding:32px 18px 0"><h2 style="margin:0;{DISP};font-size:23px;line-height:28px;font-weight:600">Your shelf</h2><div style="display:flex;align-items:center;gap:14px;padding:14px 0;margin-top:12px;border-top:1px solid {DIV}">{tiles('book','width:44px;height:66px;border-radius:3px')}<span style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="{ZH};font-size:18px;font-weight:600">呐喊</span><span style="font-size:13px;color:{TER}">鲁迅 · 61,204 words</span></span>{ic("right",18,TER)}</div></div></div>{pill('read',False)}
{sif('inEarlier',f'<div style="position:absolute;inset:0;background:{BG};display:flex;flex-direction:column"><div style="flex:none;padding:44px 6px 0;height:52px;display:flex;align-items:center"><button type="button" onClick="{{{{ goMain }}}}" aria-label="Back" style="{BTN};width:44px;height:44px;display:flex;align-items:center;justify-content:center;color:{TX}">{ic("left",22)}</button></div><div style="flex:1;overflow:auto;padding:0 18px 40px;margin-top:4px"><h2 style="margin:4px 0 8px;{DISP};font-size:28px;line-height:34px;font-weight:600">Earlier reads</h2>{FILT}<div style="margin-top:-1px">{sfor("days","d",hist(),6)}</div></div></div>')}'''

# ---------- B
def cardB(v): return f'''<div style="position:relative;background:#fff;border:1px solid {DIV};border-radius:14px;overflow:hidden;display:flex;min-height:186px"><button type="button" onClick="{{{{ {v}.tap }}}}" style="{BTN};flex:1;min-width:0;display:flex">{tiles(v+'.cover','width:104px;align-self:stretch')}<span style="flex:1;min-width:0;padding:16px 16px 14px;display:flex;flex-direction:column"><span style="font-size:13px;line-height:18px;color:{TER};font-weight:600;padding-right:54px">{{{{ {v}.from }}}}</span><span style="{ZH};font-size:26px;line-height:36px;font-weight:600;color:{TX};margin-top:2px">{{{{ {v}.title }}}}</span><span style="font-size:15px;line-height:21px;color:{SEC};margin-top:4px">{{{{ {v}.hook }}}}</span><span style="margin-top:auto;padding-top:12px;display:block">{status(v)}</span></span></button>{change(v,'position:absolute;top:3px;right:16px')}</div>'''
B=f'''{TOP}<div ref="{{{{ scroller }}}}" style="flex:1;margin-top:6px;overflow:auto;padding:8px 18px 120px"><div style="display:flex;align-items:baseline;justify-content:space-between;margin-bottom:14px"><h1 style="margin:0;{DISP};font-size:28px;line-height:34px;font-weight:600">Today</h1><span style="font-size:14px;color:{TER}">{{{{ dayNote }}}}</span></div><div style="display:flex;flex-direction:column;gap:12px">{cardB('c')}{cardB('a')}</div><h2 style="margin:28px 0 10px;{DISP};font-size:23px;line-height:28px;font-weight:600">Earlier</h2>{sfor('days','d',hist(),6)}</div>{pill('daily',True)}'''

# ---------- C
def entC(v): return f'''<div style="padding:22px 0 18px;border-top:1px solid {DIV};display:flex;flex-direction:column;gap:6px"><button type="button" onClick="{{{{ {v}.tap }}}}" style="{BTN};display:flex;flex-direction:column;gap:6px"><span style="display:flex;align-items:center;gap:9px;font-size:13px;font-weight:600;color:{TER}"><i aria-hidden="true" style="width:9px;height:9px;border-radius:5px;background:{{{{ {v}.cover.bg }}}}"></i>{{{{ {v}.from }}}}</span><span style="{ZH};font-size:34px;line-height:46px;font-weight:600;color:{TX}">{{{{ {v}.title }}}}</span><span style="font-size:17px;line-height:25px;color:{SEC};text-wrap:pretty">{{{{ {v}.hook }}}}</span></button><div style="min-height:44px;display:flex;align-items:center;justify-content:space-between;gap:12px">{status(v,14)}{change(v)}</div></div>'''
C=f'''{TOP}<div style="flex:none;margin-top:8px;padding:4px 12px 14px;display:flex;justify-content:space-between">{sfor('strip','s',f'<button type="button" onClick="{{{{ s.pick }}}}" aria-label="{{{{ s.aria }}}}" aria-pressed="{{{{ s.on }}}}" style="{BTN};width:48px;height:76px;border-radius:14px;background:{{{{ s.bg }}}};color:{{{{ s.fg }}}};display:flex;flex-direction:column;align-items:center;justify-content:center;gap:3px"><span style="font-size:12px;line-height:16px">{{{{ s.wd }}}}</span><span style="font-size:18px;line-height:22px;font-weight:600">{{{{ s.num }}}}</span><span style="display:flex;gap:4px;height:7px;align-items:center"><i style="box-sizing:border-box;width:7px;height:7px;border-radius:4px;border:1.5px solid {{{{ s.dc }}}};background:{{{{ s.d1 }}}}"></i><i style="box-sizing:border-box;width:7px;height:7px;border-radius:4px;border:1.5px solid {{{{ s.dc }}}};background:{{{{ s.d2 }}}}"></i></span></button>',7)}</div>
<div style="flex:1;overflow:auto;padding:0 24px 120px"><div style="display:flex;align-items:baseline;justify-content:space-between;padding:6px 0 16px"><h1 style="margin:0;{DISP};font-size:28px;line-height:34px;font-weight:600">{{{{ dayTitle }}}}</h1><span style="font-size:14px;color:{TER}">{{{{ dayNote }}}}</span></div>{sif('hasDay',entC('dc')+entC('da'))}{sif('noDay',f'<p style="margin:0;padding:24px 0;border-top:1px solid {DIV};font-size:17px;line-height:25px;color:{SEC}">No reads this day. The story waited for you.</p>')}</div>{pill('daily',True)}'''

# ---------- D
LINES='<span aria-hidden="true" class="{cls}" style="display:block;height:100%;background:repeating-linear-gradient(transparent 0 25px,#eceaea 25px 26px)"></span>'
def paper(sz,lh,extra=''): return sif('k.blank',LINES.format(cls='rl'))+sif('k.busy',LINES.format(cls='rl busy'))+sif('k.filled',f'<span style="display:block;{ZH};font-size:{sz}px;line-height:{lh}px;color:{TX};{extra}">{{{{ k.open }}}}</span>')
FOOT=f'<span style="flex:none;display:flex;justify-content:space-between;align-items:center;padding-top:11px;border-top:1px solid {BOR};font-size:13px;line-height:18px;color:{TER}"><span>%s</span>'+sif('k.isDone',f'<span style="display:flex;align-items:center;gap:4px;color:{TX};font-weight:600">{ic("check",14)}Read</span>')+sif('k.blank','<span>{{ k.mins }}</span>')+sif('k.busy','<span>{{ k.mins }}</span>')+sif('k.unread','<span>{{ k.mins }}</span>')+'</span>'
SH='display:flex;flex-direction:column;width:100%;height:100%;box-sizing:border-box;background:#fff;border-radius:2px;box-shadow:0 0 0 1px #e4e2e2,4px 4px 0 0 #fff,4px 4px 0 1px #e4e2e2,0 10px 24px rgba(27,28,28,.09)'

def seal(side,top=14,off=16,round_=False,tpl='k'):
    return f'<span aria-hidden="true" style="position:absolute;z-index:2;top:{top}px;{side}:{off}px;width:30px;height:38px;border-radius:{"15px" if round_ else "4px"};background:{{{{ k.sealBg }}}};color:#fff;{ZH};font-size:14px;line-height:16px;font-weight:600;display:flex;flex-direction:column;align-items:center;justify-content:center"><span style="width:14px;white-space:normal;word-break:break-all;text-align:center">{{{{ k.seal }}}}</span></span>'
SE=seal('right'); SA=seal('left',round_=True)
FROM=f'<span style="font-size:13px;line-height:18px;font-weight:600;color:{TER};white-space:nowrap">{{{{ k.from }}}}</span>'
def title(sz,lh,ex=''): return f'<span style="{ZH};font-size:{sz}px;line-height:{lh}px;font-weight:600;color:{TX};white-space:nowrap;overflow:hidden;text-overflow:ellipsis;{ex}">{{{{ k.title }}}}</span>'
def hook(sz=15,lh=21): return f'<span style="font-size:{sz}px;line-height:{lh}px;color:{SEC}">{{{{ k.it.hook }}}}</span>'
def clamp(n): return f'display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:{n};overflow:hidden'
def room(x,m='10px 0 12px'): return f'<span style="flex:1;min-height:0;overflow:hidden;margin:{m}">{x}</span>'
FE=FOOT%"Retold for your level"; FA=FOOT%"Rewritten for your level"
CLIP='position:relative;'+SH
def strip(v): return f'<span aria-hidden="true" style="flex:none;height:22px;overflow:hidden;display:flex;border-radius:2px 2px 0 0;background:{{{{ {v}.bg }}}}">'+sfor(f'{v}.tiles','t',f'<span style="flex:none;width:22px;height:22px;background:{{{{ {v}.fg }}}};border-radius:{{{{ t.r }}}}"></span>',12)+'</span>'
# 1 paper
E1=f'<span style="{CLIP}">{strip("k.it.cover")}{seal("right",36)}<span style="flex:1;min-height:0;padding:16px 20px 13px;display:flex;flex-direction:column">{FROM}{title(30,42)}{hook()}{room(paper(16,26,clamp(4)))}{FE}</span></span>'
A1=f'<span style="{CLIP};padding:18px 20px 13px">{seal("left",30,20,True)}<span style="flex:none;display:flex;justify-content:space-between;border-top:3px solid {TX};padding:7px 0 0 40px;font-size:13px;line-height:18px;color:{TER}"><b style="font-weight:600;color:{TX}">{{{{ k.from }}}}</b><span>25 December</span></span>{title(42,54,"margin-top:22px")}{hook(14,19)}{room(paper(14,23,"height:69px;overflow:hidden;orphans:1;widows:1;columns:2;column-gap:14px;column-fill:auto"),"9px 0 10px")}{FA}</span>'
# 2 old and new: the classic runs top to bottom, the article left to right
VL='<span aria-hidden="true" class="{c}" style="display:block;height:100%;background:repeating-linear-gradient(270deg,transparent 0 25px,#ded2ba 25px 26px)"></span>'
E2=(f'<span style="{CLIP};background:#f7f0e0;box-shadow:0 0 0 1px #e3d8c0,4px 4px 0 0 #f7f0e0,4px 4px 0 1px #e3d8c0,0 10px 24px rgba(27,28,28,.09)">{SE}'
 f'<span style="position:absolute;top:60px;right:13px;height:200px;writing-mode:vertical-rl;{ZH};font-size:34px;line-height:36px;font-weight:600;letter-spacing:3px;color:{TX}">{{{{ k.title }}}}</span>'
 f'<span style="position:absolute;top:18px;left:20px;{ZH};font-size:13px;line-height:18px;color:#6b6455">{{{{ k.from }}}}</span>'
 f'<span style="position:absolute;top:48px;left:20px;width:182px;height:170px;overflow:hidden">'+sif('k.blank',VL.format(c='rl'))+sif('k.busy',VL.format(c='rl busy'))+sif('k.filled',f'<span style="display:block;width:182px;height:170px;overflow:hidden;writing-mode:vertical-rl;{ZH};font-size:16px;line-height:26px;color:{TX}">{{{{ k.open }}}}</span>')+'</span>'
 f'<span style="position:absolute;left:20px;right:62px;top:228px">{hook(14,20)}</span><span style="position:absolute;left:20px;right:20px;bottom:13px;display:block">{FE.replace(BOR,"#e3d8c0").replace(TER,"#6b6455")}</span></span>')
A2=f'<span style="{CLIP};padding:0 20px 13px">{seal("left",16,20,True)}<span style="flex:none;display:flex;justify-content:space-between;padding:26px 0 0 40px;font-size:13px;line-height:18px;color:{TER}"><b style="font-weight:600;color:{TX}">{{{{ k.from }}}}</b><span>25 December</span></span><span style="flex:none;height:5px;background:{TX};margin-top:18px"></span>{title(50,64,"margin-top:6px")}{hook(14,20)}{room(paper(15,25,clamp(3)),"9px 0 8px")}{FA}</span>'
# 3 one big character
LOW=lambda foot:f'<span style="flex:1;min-height:0;padding:9px 20px 13px;display:flex;flex-direction:column">{title(28,38)}{hook(14,19)}{room(paper(15,23,clamp(2)),"7px 0 9px")}{foot}</span>'
def block(inner,bg='{{ k.it.cover.bg }}'): return f'<span aria-hidden="true" style="position:relative;flex:none;height:128px;overflow:hidden;border-radius:2px 2px 0 0;background:{bg}">{inner}</span>'
def ch(pos): return f'<span style="position:absolute;{pos};top:-26px;{ZH};font-weight:600;font-size:176px;line-height:190px;color:{{{{ k.it.cover.fg }}}}">{{{{ k.ch }}}}</span>'
def tag(side): return f'<span style="position:absolute;{side}:20px;bottom:11px;font-size:13px;line-height:18px;font-weight:600;color:#fff;white-space:nowrap">{{{{ k.from }}}}</span>'
def light(s): return s.replace('background:{{ k.sealBg }};color:#fff','background:#fff;color:{{ k.sealBg }}')
FR2=f'<span style="padding:10px 20px 0">{FROM}</span>'
LOW2=lambda foot:LOW(foot).replace('padding:9px 20px 13px','padding:0 20px 13px')
E3=f'<span style="{CLIP}">{light(SE)}{block(ch("right:46px"))}{FR2}{LOW2(FE)}</span>'
A3=f'<span style="{CLIP}">{light(SA)}{block(ch("left:46px"))}{FR2}{LOW2(FA)}</span>'
# 4 tear-off calendar
def cal(side,foot,rd):
    d='row' if side=='right' else 'row-reverse'; al='left' if side=='right' else 'right'
    hole='<i style="width:9px;height:9px;border-radius:5px;background:#fbf9f8"></i>'
    return f'<span style="{CLIP}">{seal(side,40,18,rd)}<span aria-hidden="true" style="flex:none;height:24px;border-radius:2px 2px 0 0;background:{{{{ k.it.cover.bg }}}};display:flex;align-items:center;justify-content:space-around;padding:0 34px">{hole*2}</span><span aria-hidden="true" style="flex:none;border-top:2px dashed #fff;margin-top:-2px"></span><span style="flex:none;display:flex;flex-direction:{d};align-items:center;gap:12px;padding:9px 20px 7px;border-bottom:1px solid {BOR}"><span style="{DISP};font-size:58px;line-height:58px;font-weight:600;letter-spacing:-2px;color:{{{{ k.it.cover.bg }}}}">25</span><span style="font-size:13px;line-height:18px;color:{TER};text-align:{al}"><b style="display:block;font-weight:600;color:{TX}">Friday</b>December</span></span><span style="flex:1;min-height:0;padding:9px 20px 13px;display:flex;flex-direction:column">{FROM}{title(28,38)}{hook(14,19)}{room(paper(15,23,clamp(3)),"7px 0 9px")}{foot}</span></span>'
E4=cal('right',FE,False); A4=cal('left',FA,True)
# 5 a picture made of the cover shapes
def waves():
    o=''
    for r in range(5):
        for c in range(-1,8):
            x=c*44+(22 if r%2 else 0); y=62+r*19
            for rad,col in ((22,'#f7dfa6'),(17,'#24527a'),(11,'#f7dfa6'),(6,'#24527a')): o+=f'<circle cx="{x}" cy="{y+22}" r="{rad}" fill="{col}"/>'
    return o
DR=f'<svg width="264" height="128" viewBox="0 0 264 128" style="display:block"><rect width="264" height="128" fill="#24527a"/><circle cx="66" cy="46" r="26" fill="#cf4a34"/><g><rect x="150" y="10" width="16" height="118" fill="#f5c451"/><rect x="146" y="6" width="24" height="15" rx="3" fill="#cf4a34"/><rect x="146" y="27" width="24" height="5" fill="#cf4a34"/></g>{waves()}</svg>'
def bam(x): return ''.join(f'<rect x="{x}" y="{y}" width="13" height="37" rx="2" fill="#f7dfa6"/>' for y in (-12,28,68,108))
def leaf(x,y,m=1): return f'<path d="M{x} {y}q{m*4} {-22} {m*34} {-22}q{m*-4} 22 {m*-34} 22z" fill="#8fb873"/>'
PA=f'<svg width="264" height="128" viewBox="0 0 264 128" style="display:block"><rect width="264" height="128" fill="#2f6b52"/>{bam(66)}{leaf(79,48)}{bam(222)}{leaf(222,66,-1)}{leaf(235,30)}<g><circle cx="118" cy="48" r="18" fill="#202631"/><circle cx="186" cy="48" r="18" fill="#202631"/><ellipse cx="152" cy="96" rx="56" ry="52" fill="#fbf6ea"/><ellipse cx="130" cy="88" rx="13" ry="16" transform="rotate(28 130 88)" fill="#202631"/><ellipse cx="174" cy="88" rx="13" ry="16" transform="rotate(-28 174 88)" fill="#202631"/><circle cx="132" cy="86" r="4" fill="#fbf6ea"/><circle cx="172" cy="86" r="4" fill="#fbf6ea"/><path d="M144 104h16q0 9-8 9t-8-9z" fill="#202631"/></g></svg>'
ART=sif('k.isDragon',DR)+sif('k.isPanda',PA)+sif('k.noArt','<span style="display:flex;flex-wrap:wrap;width:264px">'+sfor('k.it.cover.tiles','t','<span style="width:44px;height:44px;background:{{ k.it.cover.fg }};border-radius:{{ t.r }}"></span>',18)+'</span>')
E5=f'<span style="{CLIP}">{light(SE)}{block(ART)}{FR2}{LOW2(FE)}</span>'; A5=f'<span style="{CLIP}">{light(SA)}{block(ART)}{FR2}{LOW2(FA)}</span>'
# 6 a card in the post: the logo is the stamp
def post(side,foot,what):
    o='left' if side=='right' else 'right'
    st=f'<span aria-hidden="true" style="position:absolute;top:16px;{side}:16px;width:64px;height:80px;background:radial-gradient(circle,#fff 2.4px,transparent 2.7px) -4px -4px/8px 8px,{{{{ k.sealBg }}}}"><span style="position:absolute;inset:4px;background:{{{{ k.sealBg }}}};display:flex;align-items:center;justify-content:center"><span style="width:28px;{ZH};font-size:28px;line-height:32px;font-weight:600;color:#fff;word-break:break-all;white-space:normal">{{{{ k.seal }}}}</span></span></span>'
    pm=f'<svg aria-hidden="true" width="104" height="58" viewBox="0 0 104 58" style="position:absolute;top:34px;{side}:56px;{"transform:scaleX(1)" if side=="right" else ""}" fill="none" stroke="#8b8d91" stroke-width="1.3"><circle cx="{29 if side=="right" else 75}" cy="29" r="27"/><circle cx="{29 if side=="right" else 75}" cy="29" r="20"/>'+''.join(f'<path d="M{58 if side=="right" else 2} {y}q5.5-5 11 0t11 0 11 0 11 0"/>' for y in (17,25,33,41))+f'<text x="{29 if side=="right" else 75}" y="27" text-anchor="middle" font-family="Inter" font-size="11" font-weight="600" fill="#6f7175" stroke="none">25</text><text x="{29 if side=="right" else 75}" y="38" text-anchor="middle" font-family="Inter" font-size="9" fill="#6f7175" stroke="none">DEC</text></svg>'
    return f'<span style="{CLIP};box-shadow:0 0 0 1px #e4e2e2,0 10px 24px rgba(27,28,28,.11);border-radius:4px">{pm}{st}<span style="flex:1;min-height:0;padding:106px 20px 13px;display:flex;flex-direction:column">{FROM}{title(28,38)}{hook(14,19)}{room(paper(15,24,clamp(3)).replace("25px","23px").replace("26px)","24px)"),"6px 0 6px")}{foot}</span></span>'
E6=post('right',FE,'e'); A6=post('left',FA,'a')
LOOKS=[('Paper','Paper page',E1,A1),('OldNew','Old and new',E2,A2),('Character','One big character',E3,A3),('Calendar','Tear-off calendar',E4,A4),('Picture','Picture in the cover shapes',E5,A5),('Postcard','Postcard',E6,A6)]
BK='<span style="position:relative;display:flex;flex-direction:column;width:100%;height:100%;border-radius:4px 10px 10px 4px;overflow:hidden;background:#faf6ec;box-shadow:0 14px 28px rgba(27,28,28,.22)">'+tiles('book','width:200px;height:200px')+f'<span style="padding:15px 16px 0 20px;{ZH};display:flex;flex-direction:column;gap:3px"><b style="font-size:23px;line-height:31px;color:{TX}">{{{{ k.title }}}}</b><span style="font-size:13px;color:#5c5e63">{{{{ k.from }}}}</span></span><span aria-hidden="true" style="position:absolute;left:0;top:0;bottom:0;width:12px;background:linear-gradient(90deg,rgba(0,0,0,.2),rgba(255,255,255,.22) 45%,rgba(0,0,0,.16) 80%,rgba(0,0,0,0))"></span></span>'
def CARD(EP,AR): return f'<button type="button" onClick="{{{{ k.pick }}}}" aria-label="{{{{ k.aria }}}}" style="{BTN};position:absolute;left:{{{{ k.left }}}};top:{{{{ k.top }}}};width:{{{{ k.width }}}};height:{{{{ k.height }}}};transform:{{{{ k.tf }}}};transition:transform .32s ease">'+sif('k.isE',EP)+sif('k.isA',AR)+sif('k.isB',BK)+'</button>'
PB=f'{BTN};min-height:52px;border-radius:14px;background:{INK};color:#fff;font-size:16px;font-weight:600;text-align:center'
HP=f'margin:12px 0 0;font-size:15px;line-height:22px;color:{SEC}'
WC=sif('wcOpen',f'''<div style="position:absolute;inset:0;display:flex;flex-direction:column;justify-content:flex-end"><button type="button" aria-label="Close" onClick="{{{{ wcClose }}}}" style="{BTN};flex:1;background:rgba(27,28,28,.32);margin-bottom:-24px"></button><div role="dialog" aria-label="Word check" style="position:relative;background:#fff;border-radius:24px 24px 0 0;padding:10px 20px 34px"><div style="width:36px;height:4px;border-radius:2px;background:{BOR};margin:0 auto 6px"></div><div style="display:flex;align-items:center;justify-content:space-between;min-height:48px"><h2 style="margin:0;{DISP};font-size:21px;line-height:28px;font-weight:600">Word check</h2><button type="button" aria-label="Close" onClick="{{{{ wcClose }}}}" style="{BTN};width:44px;height:44px;margin-right:-12px;display:flex;align-items:center;justify-content:center;color:{TER}">{ic('x',20)}</button></div>
{sif('wcIntro',f'<p style="margin:8px 0 0;{DISP};font-size:24px;line-height:31px;font-weight:600">So we can write it for you</p><p style="{HP}">You&#39;ll see about 36 words, one at a time. Tap &#8220;I know it&#8221; only if you could say what the word means.</p><p style="{HP}">A few of them are made up. If you don&#39;t recognise a word, say so.</p><button type="button" onClick="{{{{ wcStart }}}}" style="{PB};width:100%;margin-top:22px">Start</button>')}
{sif('wcAsk',f'<div style="display:flex;align-items:center;gap:12px;margin-top:8px"><div style="flex:1;height:4px;border-radius:2px;background:{DIV}"><div style="height:4px;border-radius:2px;background:{INK};width:{{{{ wcBar }}}}"></div></div><span style="font-size:12px;font-weight:500;color:{TER}">{{{{ wcCount }}}}</span></div><div style="height:200px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px"><span style="{ZH};font-size:44px;line-height:58px;font-weight:600">{{{{ wcWord }}}}</span><span style="font-size:14px;color:{TER}">Do you know this word?</span></div><div style="display:flex;gap:10px"><button type="button" onClick="{{{{ wcAnswer }}}}" style="{PB};flex:1;background:#fff;border:1px solid {BOR};color:{TX};font-size:15px">Don&#39;t know</button><button type="button" onClick="{{{{ wcAnswer }}}}" style="{PB};flex:1">I know it</button></div>')}
{sif('wcDone',f'<p style="margin:8px 0 0;font-size:13px;line-height:18px;font-weight:600;color:{TER}">Your result</p><p style="margin:8px 0 0;{DISP};font-size:28px;line-height:34px;font-weight:600">You read at about HSK 4</p><p style="{HP}">Your daily reads are written at this level. It keeps adjusting as you read.</p><button type="button" onClick="{{{{ wcFinish }}}}" style="{PB};width:100%;margin-top:22px">Write my first read</button>')}</div></div>''')
def DD(EP,AR): return f'''{TOP}<div ref="{{{{ scroller }}}}" style="flex:1;margin-top:6px;overflow:auto;overflow-x:hidden;padding-bottom:120px"><p style="margin:8px 0 6px;text-align:center;font-size:13px;line-height:18px;font-weight:600;color:{TER}">{{{{ curLabel }}}}</p><div style="position:relative;height:344px;padding:6px 0 26px;margin-bottom:-14px;overflow:hidden"><div style="position:relative;height:344px">{sfor('sheets','k',CARD(EP,AR))}</div></div>
<div style="position:relative;display:flex;justify-content:center;align-items:center;gap:6px;height:20px;margin:-7px 0">{sif('onBook',f'<button type="button" onClick="{{{{ goL }}}}" style="{BTN};position:absolute;left:18px;top:-12px;height:44px;max-width:120px;overflow:hidden;white-space:nowrap;{ZH};font-size:14px;font-weight:600;color:{{{{ leftC }}}}">{{{{ leftT }}}}</button><button type="button" onClick="{{{{ goR }}}}" style="{BTN};position:absolute;right:18px;top:-12px;height:44px;max-width:120px;overflow:hidden;white-space:nowrap;{ZH};font-size:14px;font-weight:600;color:{{{{ rightC }}}}">{{{{ rightT }}}}</button>')}{sfor('sheets','k','<i aria-hidden="true" style="width:{{ k.dw }};height:7px;border-radius:4px;background:{{ k.dot }}"></i>')}</div>
<div style="padding:0 18px"><p style="margin:12px 0 12px;text-align:center;font-size:14px;line-height:19px;color:{SEC}">{{{{ curMeta }}}}</p><button type="button" onClick="{{{{ curTap }}}}" style="{PB};width:100%;height:52px;display:flex;align-items:center;justify-content:center;gap:10px">{sif('curBusy',DOTS)}{{{{ curBtn }}}}</button><div style="height:44px;display:flex;justify-content:center">{sif('curCan',f'<button type="button" onClick="{{{{ curChange }}}}" style="{BTN};padding:0 16px;height:44px;font-size:14px;font-weight:600;color:{SEC}">{{{{ curChangeLabel }}}}</button>')}</div>
<div style="display:flex;align-items:center;justify-content:space-between;margin-top:6px"><h2 style="margin:0;{DISP};font-size:23px;line-height:28px;font-weight:600">Your shelf</h2><button type="button" aria-label="Add a book" style="{BTN};width:44px;height:44px;margin-right:-11px;display:flex;align-items:center;justify-content:center">{ic('plus',22)}</button></div>
<div role="group" aria-label="Shelf" style="display:flex;gap:24px;border-bottom:1px solid {DIV}">{sfor('shelves','f',f'<button type="button" onClick="{{{{ f.pick }}}}" aria-pressed="{{{{ f.on }}}}" style="{BTN};height:44px;white-space:nowrap;font-size:15px;font-weight:600;color:{{{{ f.color }}}};border-bottom:2px solid {{{{ f.line }}}};margin-bottom:-1px">{{{{ f.label }}}}</button>')}</div>
{sif('shelfDaily','<div style="margin-top:-1px">'+sfor('days','d',hist(),6)+'</div>')}{sif('shelfBooks','<div style="display:flex;align-items:center;gap:14px;padding:14px 0">'+tiles('book','width:44px;height:66px;border-radius:3px')+f'<span style="flex:1;display:flex;flex-direction:column;gap:2px"><span style="{ZH};font-size:18px;font-weight:600">呐喊</span><span style="font-size:13px;color:{TER}">鲁迅 · 61,204 words</span></span>{ic("right",18,TER)}</div>')}{sif('shelfOther',f'<p style="margin:0;padding:22px 0;font-size:14px;color:{TER}">Unchanged from the app today.</p>')}
</div></div>{pill('read',False)}{WC}'''

JS=open(os.path.join(os.path.dirname(__file__),'logic.js')).read()
def page(title,body,init):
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
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:wght@600&amp;family=Inter:wght@400;500;600&amp;family=Noto+Serif+SC:wght@400;600&amp;display=swap">
<style>
body{{margin:0}}
a{{color:#202631}}a:hover{{color:#0e1014}}
button:focus-visible{{outline:2px solid #202631!important;outline-offset:2px}}
.d{{width:5px;height:5px;border-radius:3px;background:currentColor;animation:p 1s ease-in-out infinite}}
@keyframes p{{50%{{opacity:.25}}}}
@media (prefers-reduced-motion:reduce){{.d,.busy{{animation:none}}}}
.busy{{animation:p 1.4s ease-in-out infinite}}
</style>
</helmet>
<div style="{SANS};position:relative;width:390px;height:844px;box-sizing:border-box;overflow:hidden;background:{BG};color:{TX};display:flex;flex-direction:column;-webkit-font-smoothing:antialiased">
{body}
{SHEET}
{READER}
</div>
</x-dc>
<script type="text/x-dc" data-dc-script data-props='{{"$preview":{{"width":390,"height":844}}}}'>
{JS.replace('/*INIT*/',json.dumps(init,ensure_ascii=False)[1:-1])}
</script>
</body>
</html>
'''
rd={'cs':'read','as':'read'}

P1=(E1,A1)
def cell(n,name,line,e,a): return f'<div style="width:560px"><p style="margin:0;{DISP};font-size:24px;line-height:30px;font-weight:600">{n}  {name}</p><p style="margin:4px 0 20px;font-size:15px;line-height:21px;color:{SEC}">{line}</p><div style="display:flex;gap:28px"><div style="width:264px;height:340px">{sfor("onlyE","k",e,1)}</div><div style="width:264px;height:340px">{sfor("onlyA","k",a,1)}</div></div></div>'
LN=['What you have now, with a logo added.','The classic runs top to bottom like an old book. The article stays modern.','One character from the title fills the top.','Today’s page, torn off each day.','A small scene drawn from the same shapes as your book covers.','The logo becomes the stamp, and the date is the postmark.']
CMP='<div style="padding:52px 56px;display:grid;grid-template-columns:repeat(3,560px);gap:60px 64px">'+''.join(cell(i+1,l[1],LN[i],l[2],l[3]) for i,l in enumerate(LOOKS))+'</div>'
def wide(init):
    h=page('Covers',CMP,init); h=h.replace('width:390px;height:844px;box-sizing','width:1920px;height:1010px;box-sizing').replace('"width":390,"height":844','"width":1920,"height":1010')
    return h.replace(SHEET,'').replace(READER,'')
W=dict(cs='ready')
B=[('Covers','Six cover looks, side by side',{'cs':'ready','as':'ready'},None,0,0)]
B+=[(l[0] if i else 'Main',f'{i+1}  {l[1]}, on Home',{'cs':'ready','as':'ready'} if i else {},(l[2],l[3]),i*470,1130) for i,l in enumerate(LOOKS)]
R3=[('Ready','Swiped left: the episode, written',{'on':'c','cs':'ready'}),('Article','Swiped right: the article',{'on':'a'}),('Book','Episode read: its dot goes grey',{'cs':'read'}),('Earlier','Earlier reads on the shelf',{**rd,'shelf':'daily','scroll':520}),('First','First time: no level yet',{'on':'c','level':None}),('CheckIntro','Tapping Read opens the word check',{'on':'c','level':None,'wc':'intro'}),('CheckWord','One word at a time',{'on':'c','level':None,'wc':'ask','wi':1}),('CheckResult','Result, then straight to writing',{'on':'c','level':None,'wc':'done'})]
B+=[(f,t,i,P1,n*470,2094) for n,(f,t,i) in enumerate(R3)]
d=f'{OUT}/D/project'; os.makedirs(d,exist_ok=True)
idx={"v":3,"createdOnFiles":{"v":1,"at":"2026-12-24T16:52:17Z"},"title":"Daily reads D: Book in the middle","launch":{"view":"canvas"},"pages":[],"boards":{},"order":[],"notes":{},"designSystems":[]}
for f,t,init,look,x,y in B:
    h=page(t,DD(*look),init) if look else wide(init)
    open(f'{d}/{f}.dc.html','w').write(h)
    idx['boards'][f+'.dc.html']={"x":x,"y":y,"w":390 if look else 1920,"h":844 if look else 1010,"title":t,"is_interactive":bool(look),**({"radius":36} if look else {})}; idx['order'].append(f+'.dc.html'); print(f,len(h))
json.dump(idx,open(f'{d}/canvas.json','w'),ensure_ascii=False,indent=1)
