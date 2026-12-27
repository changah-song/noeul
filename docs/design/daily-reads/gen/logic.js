const R=['100% 0 0 0','0 100% 0 0','0 0 100% 0','0 0 0 100%','0 100% 0 100%','100% 0 100% 0','50%'];
const cover=(bg,fg,seed)=>{let s=seed;const tiles=[];for(let i=0;i<32;i++){s=(s*48271)%2147483647;tiles.push({r:R[s%7]});}return {bg,fg,tiles};};
const CV={xi:cover('#b8432f','#f7dfa6',4711),san:cover('#2c447a','#f7dfa6',905),book:cover('#3f5b7d','#f5c451',77)};
const BOOKS={
xi:{name:'西游记',ep:11,total:51,title:'龙宫借宝',hook:'The Dragon King has no weapon heavy enough for Monkey.',next:'Episode 12 tomorrow',credit:'改编自吴承恩《西游记》（公有领域）。',text:['孙悟空走到桥头，跳进水里，一直游到了东海海底。','老龙王听说邻居来了，连忙出来迎接，请他坐下喝茶。悟空说：“我会不少本领，可是没有一件好用的兵器，想向你借一件。”','龙王先叫人拿来一把大刀。悟空摇摇头：“我不会用刀，换一件吧。”','龙王又叫人抬来一把三千六百斤的叉。悟空拿在手里试了试，说：“太轻，太轻！”']},
san:{name:'三国演义',ep:1,total:26,title:'天下大乱',hook:'A green snake falls onto the emperor\'s throne, and the Han dynasty starts to crack.',next:'Episode 2 tomorrow',credit:'改编自罗贯中《三国演义》（公有领域）。',text:['人们常说，天下分开久了会合在一起，合在一起久了又会分开。','有一天，皇帝刚坐下，忽然刮起一阵大风，一条大青蛇从房梁上飞了下来。皇帝吓得倒在地上。']}};
const TP={
'大熊猫':['#57723b','#f7dfa6',31,'Bears that eat bamboo for most of the day, and why they have to.'],
'月球':['#37204a','#f0934a',88,'Why we only ever see one side of it.'],
'敦煌':['#ad6a2e','#fff3d6',52,'Caves in the desert, painted over a thousand years.'],
'筷子':['#2f6f7e','#f0934a',19,'How two sticks became the way half of Asia eats.'],
'咖啡':['#884a37','#f3b8a0',61,'From African hills to a cup on every desk.'],'故宫':['#8e2f20','#f3b8a0',12,'Home to twenty-four emperors, now a museum.'],
'长城':['#866b2d','#fff3d6',14,'Not one wall but many.'],'火锅':['#a94f55','#f5c451',15,'One pot, one table, many broths.'],
'茶':['#2f7a67','#f5c451',16,'It started out as a medicine.'],'京剧':['#8b5570','#f7dfa6',17,'What a painted face tells you about a character.']};
const topic=(n)=>{const t=TP[n]||['#405f9e','#f3b8a0',n.length*97+5,'A Wikipedia article, rewritten for your level.'];return {cover:cover(t[0],t[1],t[2]),hook:t[3]};};
const H=[[24,'Thu',10,'没有好兵器','Everyone gets a weapon except the king.','咖啡',1,1],[23,'Wed',9,'大战魔王','He bites off some hairs, blows, and has an army.','故宫',1,1],[22,'Tue',8,'回到花果山','Home after twenty years, and a demon has moved in.','长城',1,0],[21,'Mon',7,'筋斗云','He learns to cross the sky in one jump.','火锅',1,1],[19,'Sat',6,'七十二变','A secret lesson at midnight.','茶',1,1],[18,'Fri',5,'三更的暗号','The master hits him three times. Only Monkey sees why.','京剧',1,1]];
const PT={'咖啡':'咖啡是用咖啡豆做的饮料。很多人每天早上都要喝一杯。','故宫':'故宫在北京的中心，明朝和清朝的二十四位皇帝都在这里住过。','长城':'长城不是一道墙，而是许多朝代修建的很多道墙。','火锅':'天气冷的时候，一家人围着火锅坐下，边煮边吃。','茶':'很久以前，人们把茶叶当作药来用。','京剧':'京剧演员脸上的颜色，能告诉你这个人物的性格。','大熊猫':'大熊猫生活在中国的山里。它们是熊，却几乎只吃竹子。竹子的营养很少，所以它们每天要花十多个小时吃东西，剩下的时间大部分在睡觉。','月球':'月球绕着地球转，也在自己转。两种转动用的时间一样长，所以我们在地球上看到的总是同一面。','敦煌':'敦煌在中国西北的沙漠边上。从前，商人和旅行的人都要经过这里。人们在山崖上挖了许多洞，在墙上画满了画。','筷子':'筷子是两根细细的小棍子。在中国、日本、韩国和越南，人们每天都用它吃饭。'};
const ET={10:'悟空教小猴子们练武。大家都有了兵器，只有他自己没有一件好用的。',9:'悟空拔下一把毫毛，放在嘴里嚼碎，一吹，变出了几百个小猴。',8:'离家二十年，悟空终于回到花果山，却听说有个魔王来欺负他的猴子们。',7:'师父教他筋斗云，一个跟头就能飞十万八千里。可是他忍不住在大家面前炫耀。',6:'半夜，悟空悄悄来到师父床前，学会了七十二般变化。',5:'师父在他头上打了三下，背着手走了。别人都害怕，只有悟空明白了意思。'};
class Component extends DCLogic {
constructor(p){super(p);this.sc=null;this.scroller=(e)=>{if(e&&!this.sc){this.sc=e;const y=this.state.scroll||0;if(y)setTimeout(()=>{e.scrollTop=y;},60);}};this.timers=[];
this.state=Object.assign({screen:'main',sheet:null,book:'xi',topic:'大熊猫',cs:'new',as:'new',mins:3,query:'',level:'HSK 4',wc:null,wi:0,want:null,day:25,filter:'all',focus:0,on:'b',shelf:'mine',reader:null,scroll:0},{/*INIT*/});}
componentWillUnmount(){this.timers.forEach(clearTimeout);}
tap(k){if(!this.state.level){this.setState({wc:'intro',want:k,wi:0});return;}this.start(k);}
start(k){const f=k==='c'?'cs':'as',s=this.state[f];if(s==='new'){this.setState({[f]:'writing'});this.timers.push(setTimeout(()=>this.setState({[f]:'ready'}),2600));}else if(s!=='writing'){this.openToday(k);}}
openToday(k){const b=BOOKS[this.state.book],t=this.state.topic;
this.setState({reader:k==='c'?{from:b.name+' · '+b.ep,title:b.title,paras:b.text.map(t=>({t})),credit:b.credit,k}:{from:'维基百科',title:t,paras:[{t:PT[t]||'（《'+t+'》会写在这里。）'}],credit:'改编自维基百科条目《'+t+'》，依 CC BY-SA 4.0 授权。',k}});}
sheets(c,a,b){const s=this.state,both=c.done&&a.done;
const mk=(id,it,o)=>({id,w:id==='b'?200:264,h:id==='b'?300:340,isE:id==='c',isA:id==='a',isB:id==='b',...o,it,blank:it?it.isNew:false,busy:it?it.writing:false,filled:it?(it.ready||it.done):false,isDone:it?it.done:false,unread:it?(it.ready&&!it.done):false,mins:s.mins+' min'});
const e=mk('c',c,{title:b.name===BOOKS.xi.name?BOOKS.xi.title:BOOKS.san.title,from:b.name+' · Episode '+b.ep,open:b.text.slice(0,3).join(''),seal:b.name.slice(0,2),sealBg:c.cover.bg,ch:b.title===BOOKS.xi.title?'龙':'乱',isDragon:b.name===BOOKS.xi.name,isPanda:false,noArt:b.name!==BOOKS.xi.name,aria:'Today\'s episode, '+b.title+(c.done?', read':', not read yet')}),r=mk('a',a,{title:s.topic,from:'Wikipedia',open:PT[s.topic]||'（《'+s.topic+'》会写在这里。）',seal:'百科',sealBg:'#202631',ch:s.topic==='大熊猫'?'熊':s.topic[0],isDragon:false,isPanda:s.topic==='大熊猫',noArt:s.topic!=='大熊猫',aria:'Today\'s article, '+s.topic+(a.done?', read':', not read yet')}),k=mk('b',null,{title:'呐喊',from:'鲁迅',aria:'Your book, 呐喊'});
const list=[e,k,r],f=Math.max(0,list.findIndex(x=>x.id===s.on)),S=.88,G=15,half=(i)=>list[i].w/2*(i===f?1:S);
const xs=list.map(()=>0);for(let i=f+1;i<list.length;i++)xs[i]=xs[i-1]+half(i-1)+G+half(i);for(let i=f-1;i>=0;i--)xs[i]=xs[i+1]-half(i+1)-G-half(i);
return list.map((x,i)=>({...x,left:195-x.w/2+'px',top:(344-x.h)/2+'px',width:x.w+'px',height:x.h+'px',tf:'translateX('+xs[i]+'px) scale('+(i===f?1:S)+')',pick:()=>i===f?(x.it?x.it.tap():null):this.setState({on:x.id}),dot:x.it&&!x.it.done?'#cf3f2e':i===f?'#202631':'#d2d0d0',dw:i===f?'18px':'7px'}));}
item(k){const s=this.state,b=BOOKS[s.book],t=topic(s.topic),st=k==='c'?s.cs:s.as;
const base={isNew:st==='new',writing:st==='writing',ready:st==='ready',done:st==='read',expect:s.mins+' min · up to 8 new words',tap:()=>this.tap(k),change:()=>this.setState({sheet:k==='c'?'classic':'article'})};
return k==='c'?{...base,cover:CV[s.book],title:b.title,hook:b.hook,from:b.name+' · Episode '+b.ep+' of '+b.total,fromShort:b.name+' '+b.ep,changeLabel:'Change the classic'}:{...base,cover:t.cover,title:s.topic,hook:t.hook,from:'Article from Wikipedia',fromShort:'Article',changeLabel:'Change the article'};}
past(h){const [num,wd,ep,ct,ch,at,cr,ar]=h;const open=(o)=>()=>this.setState({reader:o});const f=this.state.filter;
const oc=open({from:'西游记 · '+ep,title:ct,paras:[{t:ET[ep]}],credit:BOOKS.xi.credit}),oa=open({from:'维基百科',title:at,paras:[{t:PT[at]}],credit:'改编自维基百科条目《'+at+'》，依 CC BY-SA 4.0 授权。'});
return {num,wd,c:{has:f!=='a',title:ct,hook:ch,from:'西游记 '+ep,unread:!cr,open:oc},a:{has:f!=='c',title:at,hook:TP[at][3],from:'Article',unread:!ar,open:oa},
dc:{isNew:false,writing:false,ready:!cr,done:!!cr,cover:CV.xi,title:ct,hook:ch,from:'西游记 · Episode '+ep+' of 51',tap:oc},da:{isNew:false,writing:false,ready:!ar,done:!!ar,cover:topic(at).cover,title:at,hook:TP[at][3],from:'Article from Wikipedia',tap:oa}};}
renderVals(){const s=this.state,set=(o)=>()=>this.setState(o),c=this.item('c'),a=this.item('a'),b=BOOKS[s.book];
const tab=(id,label,key)=>({label,on:s[key]===id,pick:set({[key]:id}),color:s[key]===id?'#1b1c1c':'#6f7175',line:s[key]===id?'#202631':'transparent'});
const both=c.done&&a.done,today=s.day===25,h=H.find(x=>x[0]===s.day),pd=h?this.past(h):null;
const strip=[[19,'Sat'],[20,'Sun'],[21,'Mon'],[22,'Tue'],[23,'Wed'],[24,'Thu'],[25,'Fri']].map(([num,wd])=>{const on=num===s.day,p=H.find(x=>x[0]===num),r1=num===25?c.done:p&&p[6],r2=num===25?a.done:p&&p[7],ink=on?'#ffffff':'#202631',none=num===20;
return {num,wd,on,pick:set({day:num}),bg:on?'#202631':'transparent',fg:on?'#ffffff':'#44474b',dc:none?'transparent':ink,d1:r1?ink:'transparent',d2:r2?ink:'transparent',aria:wd+' '+num+', '+(none?'no reads':((r1?1:0)+(r2?1:0))+' of 2 read')};});
const fi=[c,a,null][s.focus],pos=(i)=>{const d=i-s.focus;return 'translateX('+(d*216)+'px) scale('+(d===0?1:.84)+')';};
const pickSheet=(o)=>()=>this.setState({...o,sheet:null,query:''});
const options=s.sheet==='classic'?['xi','san'].map(k=>({cover:CV[k],name:BOOKS[k].name,line:'Episode '+BOOKS[k].ep+' of '+BOOKS[k].total,on:k===s.book,pick:pickSheet({book:k})})):['大熊猫','月球','敦煌','筷子'].map(n=>({cover:topic(n).cover,name:n,line:TP[n][3],on:n===s.topic,pick:pickSheet({topic:n})}));
return {c,a,both,notBoth:!both,book:CV.book,days:H.map(x=>this.past(x)),scroller:this.scroller,
filters:[tab('all','All','filter'),tab('c','Episodes','filter'),tab('a','Articles','filter')],shelves:[tab('mine','My books','shelf'),tab('lib','Library','shelf'),tab('songs','Songs','shelf'),tab('daily','Daily','shelf')],
shelfDaily:s.shelf==='daily',shelfBooks:s.shelf==='mine',shelfOther:s.shelf==='lib'||s.shelf==='songs',
inEarlier:s.screen==='earlier',goEarlier:set({screen:'earlier'}),goMain:set({screen:'main'}),
sheetOpen:!!s.sheet,sheetArticle:s.sheet==='article',sheetTitle:s.sheet==='classic'?'Pick a classic':'Pick a topic',closeSheet:set({sheet:null}),options,query:s.query,typeTopic:(e)=>this.setState({query:e.target.value}),submitTopic:(e)=>{e.preventDefault();const q=s.query.trim();if(q)this.setState({topic:q,sheet:null,query:''});},
times:[3,5,10].map(m=>({label:m+' min',on:m===s.mins,bg:m===s.mins?'#ffffff':'transparent',pick:set({mins:m})})),
inReader:!!s.reader,reader:s.reader||{from:'',title:'',paras:[],credit:''},closeReader:()=>this.setState({reader:null,...(s.reader&&s.reader.k?{on:s.reader.k==='c'?(a.done?'b':'a'):(c.done?'b':'c')}:{}),...(s.reader&&s.reader.k==='c'?{cs:'read'}:{}),...(s.reader&&s.reader.k==='a'?{as:'read'}:{})}),
sheets:this.sheets(c,a,b),onlyE:this.sheets(c,a,b).filter(x=>x.isE),onlyA:this.sheets(c,a,b).filter(x=>x.isA),leftT:c.title,rightT:a.title,goL:set({on:'c'}),goR:set({on:'a'}),leftC:c.done?'#6f7175':'#1b1c1c',rightC:a.done?'#6f7175':'#1b1c1c',onRead:s.on!=='b',onBook:s.on==='b',curLabel:s.on==='b'?'Continue reading':s.on==='c'?'Today\'s episode':'Today\'s article',
curMeta:s.on==='b'?'24% read · 61,204 words':(()=>{const it=s.on==='c'?c:a;return it.done?(s.on==='c'?b.next:'Another article tomorrow'):it.writing?'You can leave this screen':!s.level?'Starts with a 3-minute word check, just once':'Up to 8 new words, and a few you saved';})(),
curBusy:s.on!=='b'&&(s.on==='c'?c:a).writing,curBtn:s.on==='b'?'Resume':(()=>{const it=s.on==='c'?c:a;return it.writing?'Writing it for your level':it.done?'Read again':'Read';})(),curTap:()=>{if(s.on!=='b')(s.on==='c'?c:a).tap();},curCan:s.on!=='b'&&(s.on==='c'?c:a).isNew,curChange:()=>(s.on==='c'?c:a).change(),curChangeLabel:s.on==='c'?'Change the classic':'Change the topic',
wcOpen:!!s.wc,wcIntro:s.wc==='intro',wcAsk:s.wc==='ask',wcDone:s.wc==='done',wcClose:set({wc:null}),wcStart:set({wc:'ask',wi:0}),wcWord:['邻居','犹豫','兵器'][s.wi%3],wcCount:[1,12,36][s.wi%3]+' / 36',wcBar:[0,31,97][s.wi%3]+'%',wcAnswer:()=>s.wi>=2?this.setState({wc:'done'}):this.setState({wi:s.wi+1}),wcFinish:()=>{const k=s.want||'c';this.setState({wc:null,level:'HSK 4'});this.start(k);},
strip,dayTitle:today?'Today':({24:'Yesterday',23:'Wednesday',22:'Tuesday',21:'Monday',20:'Sunday',19:'Saturday'})[s.day],dayNote:today&&both?'New reads tomorrow':(today?'Fri ':'')+s.day+' December',hasDay:today||!!h,noDay:!today&&!h,dc:today?c:(pd?pd.dc:c),da:today?a:(pd?pd.da:a),
cards:[{cover:c.cover,title:c.title,sub:b.name+' · Episode '+b.ep,tf:pos(0),pick:set({focus:0}),aria:'Today\'s episode'},{cover:a.cover,title:a.title,sub:'Article',tf:pos(1),pick:set({focus:1}),aria:'Today\'s article'},{cover:CV.book,title:'呐喊',sub:'鲁迅',tf:pos(2),pick:set({focus:2}),aria:'Your book'}],
focusLabel:['Today\'s episode','Today\'s article','Continue reading'][s.focus],focusHook:fi?fi.hook:'24% read',focusMeta:fi?(fi.done?'Read today':fi.writing?'You can leave this screen':fi.expect):'61,204 words',focusWriting:!!fi&&fi.writing,focusButton:!fi?'Resume':fi.writing?'Writing it for your level':fi.done?'Read again':'Read',focusTap:()=>fi&&fi.tap(),focusCanChange:!!fi&&fi.isNew,focusChange:()=>fi&&fi.change(),focusChangeLabel:s.focus===0?'Change the classic':'Change the article'};}
}
