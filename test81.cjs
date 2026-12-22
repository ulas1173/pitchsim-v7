const assert=require('node:assert/strict'),fs=require('node:fs')
const html=fs.readFileSync('base.html','utf8')
assert(html.includes('<title>PitchSim AI V11</title>'))
assert(html.includes('PitchSim <em>V11</em>'))
const update=fs.readFileSync('update.cjs','utf8')
for(const competition of ['151/turkish-cup','132/fa-cup','133/efl-cup','141/coppa-italia','209/dfb-pokal','134/coupe-de-france','235/knvb-cup','186/taca-de-portugal','137/scottish-cup','149/belgian-cup','145/greece-cup','64/premiership','40/first-division','135/super-league-1','120/super-league','69/super-league'])assert(update.includes(competition),`Missing competition ${competition}`)
const script=html.slice(html.lastIndexOf('<script>')+8,html.lastIndexOf('</script>'))
function fn(name){
 const a=script.indexOf('function '+name+'(')
 assert(a>=0)
 return script.slice(a,script.indexOf('\n}',a)+2)
}
const aiChooseCode=fn('aiChoose')
const aiChoose=new Function('aiModes',aiChooseCode+'\nreturn aiChoose')([['Dengeli',5,15],['Az riskli',2,4],['Sürpriz',500,Infinity],['Skor sistem',0,Infinity]])
const {checkSeason,settle,aiResult,comboFit,matrixPrice,manualLimits}=new Function(['checkSeason','settle','aiResult','comboFit','matrixPrice'].map(fn).join('\n')+'\nconst safeUrl=()=>true;'+script.match(/function manualLimits.*$/m)[0]+';return {checkSeason,settle,aiResult,comboFit,matrixPrice,manualLimits}')()
assert.deepEqual(settle([1,2,3,4],[3]),{cost:4,paid:50})
assert.deepEqual(settle([1,1,1,1,1],[4]),{cost:5,paid:5})
assert.equal(settle([0,1,2,3],[3]).paid,6)
assert.equal(aiResult('both/Alt/Var',1,1),true)
assert.equal(aiResult('goals/1/2.5/Üst',1,0),false)
assert.equal(matrixPrice({code:'ms/0',m:{}}),null)
assert.equal(matrixPrice({code:'ms/0',price:2,m:{markets:{ms:{odds:[2,4,4]}}}}),.5)
const marketPool=Array.from({length:5},(_,i)=>[
 {m:{id:i},code:'ms/0',name:'MS 1',p:.80,price:1.4,mbs:1,quality:1,league:i,tired:false},
 {m:{id:i},code:'dc/1',name:'12',p:.95,price:1.2,mbs:1,quality:1,league:i,tired:false}
])
assert(aiChoose(marketPool,0).every(t=>t.code==='ms/0'))
assert(aiChoose(marketPool,0).length>0)
const showTopPicks=new Function('matches','cards','forecasts','aiPool','aiHistory','AI_LOG','esc','percent','dec',fn('showTopPicks')+'\nshowTopPicks()')
for(const key of ['ms','ou25','btts',null]){
 const matches=[{},{}],slots=[{},{}],cards=slots.map(slot=>({querySelector:()=>slot}))
 const opts=[{key:'dc',name:'Çifte Şans',p:.94},{key:'combo',name:'Kombine',p:.80}]
 if(key)opts.push({key,name:key,p:.61})
 const priced=opts.map(o=>({...o,m:matches[0],code:o.key+'/0',price:1.5}))
 const forecasts=new Map(matches.map(m=>[m,{opts}]))
 showTopPicks(matches,cards,forecasts,()=>[priced],()=>[],[],String,String,String)
 if(key){
  assert(slots[0].innerHTML.includes('İddaa')&&slots[0].innerHTML.includes('<strong>'+key+'</strong>'))
  assert(slots[1].innerHTML.includes('Model')&&slots[1].innerHTML.includes('<strong>'+key+'</strong>'))
 }else for(const slot of slots)assert.equal(slot.textContent,'Tahmin yok')
}
assert(manualLimits(101).single<manualLimits(100).single)
const games=['İptal','','1 - 0'].map((s,i)=>[i,'2026-12-1'+i+'T17:00','A','B',s])
assert.equal(checkSeason({games,table:[['A',1,1,0,0,1,3]]},'2026-12-13').length,2)
const r={start:new Date(1000).toISOString(),verifiedAt:new Date(6000000).toISOString(),status:'FT90',score:[1,1],v8sample:{at:999,combos:[['both/Alt/Var',.2]]}}
assert.equal(comboFit([r],5999999).size,0)
assert.equal(comboFit([r],6000001).get('both/Alt/Var').w,1)
r.v8sample.at=1000
assert.equal(comboFit([r],6000001).size,0)
const d=require('./public/data.json')
for(const s of d.seasons)assert(Object.values(s.teamIds).every(id=>typeof id==='string'))
for(const m of d.matches)if(m.odds||m.bulletin?.length)assert.equal(m.oddsProvider,'iddaa')
const exact=new Function('tau',fn('exact')+';return exact')(()=>1)
for(const [a,b,expected] of [[1.5,1.2,'1 – 1'],[2.4,.7,'2 – 0'],[.8,2.2,'0 – 2']]){
 const d=exact(a,b,0)
 assert.equal(d.scores[0][0],expected)
 assert(Math.abs(d.total-1)<1e-9)
 assert(Math.abs(d.out.reduce((p,q)=>p+q,0)-1)<1e-9)
}
const blend=new Function('kickoff','clamp','tau',fn('probabilities')+';'+fn('marketGoals')+';return marketGoals')(()=>3000,(x,a,b)=>Math.min(b,Math.max(a,x)),()=>1)
const fixture={oddsProvider:'iddaa',markets:{ms:{odds:[1.25,5,8],at:new Date(1000).toISOString()},ou25:{odds:[1.9,1.9],at:new Date(1000).toISOString()}}}
const baseline=[1.3,1.3],adjusted=blend(fixture,baseline,2000)
assert(adjusted[0]>adjusted[1])
assert.deepEqual(blend(fixture,[.4,3.2],2000),adjusted)
assert(Math.abs(exact(...adjusted,0).over-.5)<.0001)
for(const time of [500,3000])assert.deepEqual(blend(fixture,baseline,time),baseline)
assert.deepEqual(blend({...fixture,markets:{}},baseline,2000),baseline)
console.log('V11 checks passed')
