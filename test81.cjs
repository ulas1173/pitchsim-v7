const assert=require('node:assert/strict'),fs=require('node:fs')
const html=fs.readFileSync('base.html','utf8')
assert(html.includes('<title>PitchSim AI V9</title>'))
assert(html.includes('PitchSim <em>V9</em>'))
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
console.log('V9 checks passed')
