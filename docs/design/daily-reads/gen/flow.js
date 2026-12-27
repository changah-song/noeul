const fs=require('fs');class DCLogic{constructor(p){this.props=p||{}}setState(o){Object.assign(this.state,o)}}
const q=[];global.setTimeout=f=>{q.push(f);return 1};const run=()=>{while(q.length)q.shift()()};
let bad=0;const ok=(n,x)=>{if(!x){bad++;console.log('FAIL',n)}};
for(const f of ['Main','OldNew','Character','Calendar','Picture','Postcard','First']){const h=fs.readFileSync(`../out/D/project/${f}.dc.html`,'utf8');const js=h.split('data-dc-script')[1].split('>').slice(1).join('>').split('</script>')[0];const c=new(new Function('DCLogic',js+';return Component')(DCLogic))({}),V=()=>c.renderVals(),d=()=>V().sheets.map(x=>x.id+x.dot).join();
if(f!=='First'){ok(f+' book centre',V().onBook&&V().sheets[1].tf.includes('(0px)'));}
ok(f+' red',V().sheets[0].dot==='#cf3f2e'&&V().sheets[2].dot==='#cf3f2e');
V().goL();ok(f+' L',V().sheets[0].tf.includes('(0px)'));V().curTap();if(f==='First'){V().wcStart();V().wcAnswer();V().wcAnswer();V().wcAnswer();V().wcFinish();}run();if(!c.state.reader)V().curTap();ok(f+' reader',!!c.state.reader);V().closeReader();ok(f+' to article',c.state.on==='a'&&V().sheets[0].dot==='#d2d0d0');
V().curTap();run();if(!c.state.reader)V().curTap();V().closeReader();ok(f+' back to book',V().onBook&&!d().includes('cf3f2e'));
c.setState({book:'san',topic:'月球'});ok(f+' other',V().sheets[0].seal==='三国'&&V().sheets[2].noArt);}
console.log('failures',bad);
