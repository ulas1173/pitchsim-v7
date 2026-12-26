const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
process.chdir(__dirname);
const cfg={target:'public/index.html'};
const target=cfg.target,base=fs.readFileSync('base.html','utf8'),host='https://www.fotmob.com';
const iso=t=>new Date(Date.parse(t)+10800000).toISOString(),today=iso(new Date().toISOString()).slice(0,10);
const day=process.argv[2]==='today'?today:process.argv[2]||today;
assert(/^\d{4}-\d\d-\d\d$/.test(day)&&day>=today);
const log=x=>{const line=new Date().toISOString()+' '+x;console.log(line);fs.appendFileSync('status.log',line+'\n')};
const leagues=["71/super-lig","47/premier-league","87/laliga","55/serie","54/bundesliga","53/ligue-1","57/eredivisie","61/liga-portugal","48/championship","165/1-lig","64/premiership","40/first-division","135/super-league-1","120/super-league","69/super-league"];
const cups=["42/champions-league","73/europa-league","10216/conference-league","9806/uefa-nations-league","50/euro","77/world-cup","78/fifa-club-world-cup","151/turkish-cup","132/fa-cup","133/efl-cup","139/supercopa-de-espana","141/coppa-italia","209/dfb-pokal","134/coupe-de-france","235/knvb-cup","186/taca-de-portugal","137/scottish-cup","149/belgian-cup","145/greece-cup"];
const competitions=[...leagues,...cups];
const cupNames={42:"UEFA Şampiyonlar Ligi",73:"UEFA Avrupa Ligi",10216:"UEFA Konferans Ligi",9806:"UEFA Uluslar Ligi A",50:"UEFA Avrupa Şampiyonası",77:"FIFA Dünya Kupası",78:"FIFA Kulüpler Dünya Kupası",151:"Türkiye Kupası",132:"FA Cup",133:"EFL Cup",139:"İspanya Süper Kupası",141:"Coppa Italia",209:"DFB-Pokal",134:"Coupe de France",235:"KNVB Cup",186:"Taça de Portugal",137:"Scottish Cup",149:"Belgian Cup",145:"Yunanistan Kupası"};
const knownTeam=(t,id)=>!(id==="9806"&&t.name.includes("/"))&&Number(t.id)>0&&t.name&&!/^(winner |loser |tbd|[1-4][a-z]+$|[a-z][1-4]$)/i.test(t.name);
let seasons=[];
const json=x=>JSON.stringify(x).replaceAll('<','\\u003c');
function getData(s,key){const a=s.indexOf('const '+key+' = ');assert(a>=0);const i=s.indexOf('[',a);return JSON.parse(s.slice(i,s.indexOf('];\n',i)+1))}
const file=fs.readFileSync(target,'utf8').replaceAll('\r\n','\n');
const old=getData(file,'MATCHES_DATA'),archive=getData(file,'RESULT_ARCHIVE'),ledger=file.includes('const AUTO_LOG = ')?getData(file,'AUTO_LOG'):[];
let special=file.includes('const SPECIAL_LOG = ')?getData(file,'SPECIAL_LOG'):[];
const aiLogs=file.includes('const AI_LOG = ')?getData(file,'AI_LOG'):[];
function lastPrices(m){
 const last={}
 if(m.oddsProvider!=='iddaa')return last
 for(const s of aiLogs)for(const t of s.items){
  if(t.key!==key(m)||t.start!==Date.parse(m.date+'T'+m.time+':00+03:00'))continue
  const [group,index]=t.code.split('/'),market=m.markets?.[group]
  let price=market?.odds?.[index]
  if(!market)for(const [,name,,rows] of m.bulletin||[])for(const [label,value] of rows)if(name+' · '+label===t.name)price=value
  const at=Date.parse(market?.at||m.oddsDate)
  if(price>1&&at<t.start)last[t.code]={price,at}
 }
 return last
}
const archiveMap=new Map(archive.map(x=>[x.key,x]));
const sleep=t=>new Promise(ok=>setTimeout(ok,t));
async function page(url){
 const u=new URL(url);assert.equal(u.origin,host);
 const res=await fetch(u,{signal:AbortSignal.timeout(13000),redirect:'error'});
 if(!res.ok)throw Error('HTTP '+res.status);
 const t=await res.text(),m=t.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s);
 if(!m)throw Error('sayfa verisi yok');return JSON.parse(m[1]).props.pageProps
}
async function pool(items,fn){
 const result=[];let idx=0;
 async function next(){while(idx<items.length){const i=idx++;try{result[i]=await fn(items[i])}catch(e){log('Atlandı '+i+': '+e.message)}await sleep(170)}}
 await Promise.all([next(),next(),next()]);return result.filter(Boolean)
}
const key=m=>[m.date,m.home.name,m.away.name].join(' · ');
async function collectHalves(){
 const missing=[...archiveMap.values()].filter(r=>r.status==='FT90'&&!r.half&&r.matchUrl&&Date.now()-Date.parse(r.start)<7*86400000);
 await pool(missing,async r=>{
  const p=await page(r.matchUrl),s=p.header.status;
  if(r.matchId!=p.general.matchId||!s.finished||s.cancelled||s.awarded||s.reason.short!=='FT'||Date.parse(s.utcTime)!==Date.parse(r.start)||s.scoreStr!==r.score.join(' - ')||!r.ids.every((id,i)=>id==p.header.teams[i].id))return;
  const h=p.content?.matchFacts?.events?.events?.find(e=>e.type==='Half'&&e.halfStrShort==='HT');
  if(h&&[h.homeScore,h.awayScore].every((v,i)=>Number.isInteger(v)&&v>=0&&v<=r.score[i])){
   r.half=[h.homeScore,h.awayScore];r.halfVerifiedAt=new Date().toISOString()
  }
 })
}
function addDaily(records){
 for(const s of records)if(s.items.length&&s.items.every(t=>t.start>s.at)&&!aiLogs.some(x=>x.mode===s.mode&&x.items[0].key.slice(0,10)===s.items[0].key.slice(0,10)))aiLogs.push(s)
}
async function fillDaily(){
 if(aiLogs.filter(s=>s.items[0].key.startsWith(day)).length>=4&&!old.some(m=>m.v8?.home?.games&&!m.v8.sample))return;
 const preview=path.resolve('preview.html');
 fs.writeFileSync(preview,template(old,ledger));
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true});
 try{
  const p=await browser.newPage();await p.context().setOffline(true);
  await p.addInitScript(()=>{window.Worker=class{constructor(){throw Error('Otomatik simülasyon yasak')}}});
  await p.goto(pathToFileURL(preview).href);
  await recordV8(p,old);addDaily(await p.evaluate(()=>aiDaily()))
 }finally{await browser.close()}
}

async function results(){
 for(const m of old)if(!archiveMap.has(key(m))&&m.date!==day){
 archiveMap.set(key(m),{key:key(m),start:m.date+'T'+m.time+':00+03:00',status:'pending',last:lastPrices(m),v8sample:m.v8?.sample,turn:m.oddsProvider==='iddaa'&&m.bulletin?.length&&Date.parse(m.oddsDate)<Date.parse(m.date+'T'+m.time+':00+03:00')?{
  at:m.oddsDate,rows:m.bulletin.filter(r=>['Maç Sonucu','1. Yarı Sonucu','1. Yarı / Maç Sonucu','Çifte Şans','Karşılıklı Gol'].includes(r[1]))
 }:undefined,matchUrl:m.sources[0],source:m.sources[0],leagueUrl:m.historySource,ids:[m.home.id,m.away.id],matchId:m.matchId})
 }
 // A delayed kickoff alone does not establish an official refund.
 for(const decision of require('./refunds.json')){
  const r=archiveMap.get(decision.key)
  if(!r||r.status!=='pending'||r.start!==decision.start||String(r.matchId)!==String(decision.matchId))continue
  if(decision.allMarketsVoid!==true||!/^https:\/\/(?:www\.)?iddaa\.com\//.test(decision.source))continue
  const when=Date.parse(decision.verifiedAt)
  if(when>=Date.parse(r.start)&&when<=Date.now())Object.assign(r,{status:'void',voidVerified:true,refundSource:decision.source,refundAt:decision.verifiedAt})
 }
 const tables=new Map();
 await pool([...archiveMap.values()].filter(x=>x.status==='pending'&&Date.parse(x.start)+5400000<Date.now()),async r=>{
 if(r.leagueUrl&&r.matchId){
  if(!tables.has(r.leagueUrl))tables.set(r.leagueUrl,page(r.leagueUrl).catch(()=>null));
  const league=await tables.get(r.leagueUrl);
  const v=league?.fixtures?.allMatches?.find(v=>v.id==r.matchId);
  if(v&&v.home.id==r.ids[0]&&v.away.id==r.ids[1]){
   if(v.status.cancelled||Date.parse(v.status.utcTime)!==Date.parse(r.start))r.scheduleChange=true
   else delete r.scheduleChange
  }
  if(v&&v.home.id==r.ids[0]&&v.away.id==r.ids[1]&&v.status.finished&&v.status.reason?.short==='FT'&&!v.status.cancelled&&!v.status.awarded&&Date.parse(v.status.utcTime)===Date.parse(r.start)&&/^\d+ - \d+$/.test(v.status.scoreStr)){
   Object.assign(r,{score:v.status.scoreStr.split(' - ').map(Number),verifiedAt:new Date().toISOString(),status:'FT90',source:r.leagueUrl});return
  }
 }
 const p=await page(r.source),s=p.header.status;
 if(r.matchId&&r.matchId!=p.general.matchId)return;
 if(s.cancelled||Date.parse(s.utcTime)!==Date.parse(r.start))r.scheduleChange=true;
 if(s.finished&&!s.cancelled&&!s.awarded&&Date.parse(s.utcTime)===Date.parse(r.start)&&r.ids.every((id,i)=>id==p.header.teams[i].id)){
 const ft=s.reason.short==='FT'?s.scoreStr:null;
 if(ft&&/^\d+ - \d+$/.test(ft))Object.assign(r,{score:ft.split(' - ').map(Number),verifiedAt:new Date().toISOString(),status:'FT90'})
 }
 })
}
const round=x=>Math.round(100*x)/100;
async function league(code){
 const [id,slug]=code.split('/'),source=host+'/leagues/'+id+'/overview/'+slug;
 const p=await page(source),all=p.fixtures.allMatches;
 const table=p.table?.[0]?.data?.table||{},pos=id=>table.all?.find(t=>t.id==id)?.idx||20;
 const cup=cups.includes(code);
 assert((cup||table.all?.length)&&all.length);
 const standings=table.all||[],teams=cup?all.flatMap(m=>[m.home,m.away]).filter(t=>knownTeam(t,id)):standings;
 const name=cup?cupNames[id]+' '+p.details.selectedSeason:p.table[0].data.leagueName;
 seasons.push({id,day,cup,name,source,
 teamIds:Object.fromEntries(teams.map(t=>[t.name,String(t.id)])),table:standings.map(t=>[t.name,t.played,t.wins,t.draws,t.losses,t.goalConDiff,t.pts]),
 games:all.map(m=>[m.round||'—',m.status.utcTime?iso(m.status.utcTime).slice(0,16):'',m.home.name,m.away.name,m.status.cancelled?'İptal':m.status.finished?m.status.scoreStr:m.status.started?'Canlı':''])});
 const rows=all.filter(x=>(!cup||(knownTeam(x.home,id)&&knownTeam(x.away,id)))&&x.status.utcTime&&!x.status.started&&!x.status.cancelled&&iso(x.status.utcTime).startsWith(day));
 return rows.map(x=>({x,source,all,table,id,cup,priority:(leagues.length-leagues.indexOf(code))*3-pos(x.home.id)-pos(x.away.id)+(id==='71'?100:0)}))
}
async function fixture({x,all,source,table,id,cup}){
 const url=host+x.pageUrl.split('#')[0];
 let p;
 try{p=await page(url);if(String(p.general.matchId)!==String(x.id)||!p.content.matchFacts.infoBox)throw Error('sayfa eşleşmedi')}
 catch{
  const leagueName=seasons.find(l=>l.id===id).name;
  p={general:{matchId:x.id},header:{status:x.status},content:{matchFacts:{infoBox:{Tournament:{leagueName,roundName:x.round}},teamForm:[[],[]]}}};
  log('Yalnız lig verisi: '+x.id)
 }
 const status=p.header.status;
 assert.equal(String(p.general.matchId),String(x.id));assert(!status.started&&!status.cancelled&&iso(status.utcTime).startsWith(day));
 const c=p.content,{lineup:l,matchFacts:f,weather:w}=c,{Stadium:stad,Tournament:t,Referee:ref}=f.infoBox;
 const existing=old.find(m=>m.date===day&&m.home.id==x.home.id&&m.away.id==x.away.id);
 const prior=all.filter(v=>!v.status.cancelled&&!v.status.awarded&&v.status.finished&&v.status.reason?.short==='FT'&&v.status.utcTime&&iso(v.status.utcTime).slice(0,10)<day&&Number(v.round)>0&&/^\d+ - \d+$/.test(v.status.scoreStr)).sort((a,b)=>Date.parse(a.status.utcTime)-Date.parse(b.status.utcTime));
 const history=prior.map(v=>[v.home.name,v.away.name,...v.status.scoreStr.split(' - ').map(Number),+v.round,Date.parse(v.status.utcTime)]);
 const teams=[x.home,x.away].map((v,j)=>{
 const lineup=l?.[j?'awayTeam':'homeTeam'],last=l?.lineupType==='lastStarting11';
 const oldTeam=existing?.[j?'away':'home'],tab=table.all?.find(z=>z.id==v.id),xt=table.xg?.find(z=>z.id==v.id);
 const games=(f.teamForm?.[j]||[]).filter(z=>/^[WDL]$/.test(z.resultString)&&Date.parse(z.date.utcTime)+5400000<Math.min(Date.now(),Date.parse(status.utcTime))).sort((a,b)=>Date.parse(a.date.utcTime)-Date.parse(b.date.utcTime)).slice(-5);
 const unavailable=lineup?.unavailable||[],starters=lineup?.starters||[];
 const xi=starters.filter(a=>!unavailable.some(b=>a.id===b.id)).map(z=>z.name);
 const absent=unavailable.map(a=>{
 const prev=oldTeam?.absent?.find(z=>z.player.startsWith(a.name+' ·'));
 return {...prev,id:a.id,role:prev?.role||([0,1].includes(a.usualPlayingPositionId)?'defense':a.usualPlayingPositionId===3?'attack':'unknown'),player:a.name+' · '+({injury:'Sakat',suspension:'Cezalı',internationalDuty:'Milli görev'}[a.unavailability.type]||'Eksik')}
 });
 const confirmed=['confirmed','official','starting11'].includes(l?.lineupType)&&xi.length===11;
 return {id:+v.id,key:v.name,name:v.name,color:oldTeam?.color||(j?'3992ff':'00bc80'),position:tab?.idx,xG:xt?.played?round(xt.xg/xt.played):oldTeam?.xG??null,xGA:xt?.played?round(xt.xgConceded/xt.played):oldTeam?.xGA??null,xgGames:xt?.played||oldTeam?.xgGames||0,form:games.map(z=>({W:'G',D:'B',L:'M'}[z.resultString]||'')).join(''),recent:games.map(z=>z.home.name+' '+z.score+' '+z.away.name),xi,xiBasis:last?'Son 11 · eksikler çıkarıldı':confirmed?'FotMob · İlk 11':xi.length?'FotMob tahmini':'Kadro bekleniyor',previousXI:last?starters.map(z=>z.name):oldTeam?.previousXI||null,rest:games.length?Math.round((Date.parse(status.utcTime)-Date.parse(games.at(-1).date.utcTime))/86400000):null,absent,forms:games.map(z=>z.linkToMatch),clubElo:null,countryRank:null}
 });
 return {date:day,time:iso(status.utcTime).slice(11,16),matchId:x.id,league:(cup?cupNames[id]:t.leagueName)+' · '+(t.roundName??x.roundName??x.round??'—'),type:existing?.type||(cup?'Kupa':'Lig'),city:stad?.city,temp:w?.temperature??null,wind:w?round(w.windSpeed*3.6):null,rain:w?.description||null,rainMm:w?.precipitation??null,weatherNote:'Rüzgâr m/sn varsayımıyla çevrildi.',pitch:[stad?.name,stad?.city].filter(Boolean).join(' · ')||'Bilinmiyor',ref:ref?.text||'Bekleniyor',refStats:ref?.stats,home:teams[0],away:teams[1],bonus:([50,77,78].includes(+id)||x.round==='final'||x.round==='bronze')?0:.25,h2h:c.h2h?.summary||null,historyKey:id+'-'+(prior[0]?.status.utcTime||day).slice(0,7),historySource:source,history,sources:[url,existing?.sources[1]||source,w?url:null,l?url:null],odds:existing?.odds||null,oddsDate:existing?.oddsDate,oddsSource:existing?.oddsSource,markets:existing?.markets}
}
async function addMinutes(data){
 const links=new Set();
 for(const m of data)for(const t of [m.home,m.away])if(t.absent.length||!t.previousXI)
 for(const u of t.absent.length?t.forms:t.forms.slice(-1))if(u)links.add(u);
 const map=new Map();
 await pool([...links],async u=>{
 const [,id]=u.split('#');if(!/^\d+$/.test(id))return;
 const cache='cache/'+id+'.json';
 if(fs.existsSync(cache)){map.set(u,JSON.parse(fs.readFileSync(cache)));return}
 const p=await page(host+u);
 if(p.general.matchId!=id||!p.header.status.finished)return;
 const rows=[p.content.lineup.homeTeam,p.content.lineup.awayTeam].map(t=>({id:t.id,xi:t.starters.map(a=>({name:a.name,id:a.id,pos:a.usualPlayingPositionId}))}));
 if(rows.every(r=>r.xi.length===11)){map.set(u,rows);fs.writeFileSync(cache,json(rows))}
 });
 for(const m of data)for(const t of [m.home,m.away]){
 const games=t.forms.map(u=>map.get(u)?.find(v=>v.id==t.id)?.xi);
 if(games.at(-1))t.previousXI=games.at(-1).map(x=>x.name);
 for(const v of t.absent){
 const valid=games.filter(Boolean),players=valid.flat().filter(x=>x.id===v.id);
 if(valid.length>=3){v.starts=players.length;v.games=valid.length}
 if(players.length&&v.role==='unknown')v.role=players[0].pos>=2?'attack':'defense'
 }
 delete t.forms
 }
}
async function fullMarkets(rows){
 if(!rows.length)return;
 const get=async path=>{
 const r=await fetch('https://sportsbookv2.iddaa.com/sportsbook/'+path,{signal:AbortSignal.timeout(12000),redirect:'error'});
 if(!r.ok)throw Error('HTTP '+r.status);
 const b=await r.json();assert(b.isSuccess&&b.data);return b.data
 };
 const c=await get('get_market_config'),groups=new Map();
 for(const g of Object.values(c.dmg))if(g.st===1)for(const i of g.sg)for(const k of c.dmsg[i]?.m||[])groups.set(k,g.n);
 await pool(rows,async m=>{
 const x=await get('event/'+Number(m.iddaaId));
 assert(x.i===m.iddaaId&&x.sid===1&&x.s===0&&x.d*1000===Date.parse(m.date+'T'+m.time+':00+03:00')&&x.d*1000>Date.now());
 const list=[];
 for(const y of x.m||[]){
 if(y.s!==1||!Array.isArray(y.o))continue;
 const key=y.t+'_'+y.st,raw=c.m[key]?.n||('Bahis '+key);
 const name=raw.includes('{0}')?raw.replaceAll('{0}',y.sov??''):raw+(y.sov!=null?' '+y.sov:'');
 const group=/kombo/i.test(name)?'Kombo':groups.get(key)||'Diğer';
 const odds=y.o.filter(z=>Number.isFinite(z.odd)&&z.odd>=1).map(z=>[z.n||String(z.no),z.odd]);
 if(odds.length)list.push([group,name,y.mbc||m.mbs||1,odds])
 }
 if(list.length)m.bulletin=list
 });
 log('Detay '+rows.filter(m=>m.bulletin?.length).length+'/'+rows.length)
}

async function addIddaa(data){
 const source='https://www.iddaa.com/program/futbol';
 const url='https://sportsbookv2.iddaa.com/sportsbook/events?st=1&type=0&version=0&live=true';
 const ids={71:584,47:43,87:129,55:143,54:45,53:0,57:322,61:566,48:52,165:1980};
 const aliases={'ac milan':'milan','as roma':'roma','como 1907':'como','rb leipzig':'leipzig','borussia dortmund':'b. dortmund','bayer leverkusen':'b. leverkusen','tottenham hotspur':'tottenham','racing santander':'santander','hamburger sv':'hamburg','coventry city':'coventry','mainz 05':'mainz','1. fc köln':'köln','wolverhampton wanderers':'wolverhampton','birmingham city':'birmingham','west ham united':'west ham','preston north end':'preston','bolton wanderers':'bolton','charlton athletic':'charlton','académico viseu':'a. de viseu','sporting cp':'sporting lizbon','estoril':'estoril praia','estrela da amadora':'cf estrela','marítimo':'maritimo','nacional':'n. madeira','heart of midlothian':'hearts','st.truiden':'st. truidense','genk':'krc genk','lommel':'lommel sk','gent':'kaa gent','royal antwerp':'antwerp','kv mechelen':'mechelen'};
 const norm=s=>{const t=String(s).toLowerCase().trim().replace(/^(?:afc|fc|sc) | fc$/g,'');return aliases[t]||t};
 try{
  const res=await fetch(url,{signal:AbortSignal.timeout(12000),redirect:'error'});
  if(!res.ok)throw Error('HTTP '+res.status);
  const body=await res.json(),events=body.data?.events;
  if(!body.isSuccess||!events?.length)throw Error('Bülten boş');
  const at=new Date().toISOString();let count=0;
  for(const m of data){
   const start=Date.parse(m.date+'T'+m.time+':00+03:00');
   if(m.date!==day||!(start>Date.now()))continue;
   const matches=events.filter(x=>x.sid===1&&x.s===0&&x.d*1000===start&&(!ids[m.leagueId]||x.ci===ids[m.leagueId])&&norm(x.hn)===norm(m.home.name)&&norm(x.an)===norm(m.away.name));
   if(m.oddsProvider==='iddaa'){
    delete m.odds;delete m.oddsDate;delete m.oddsProvider;delete m.markets;delete m.oddsSource;delete m.mbs;delete m.iddaaId;delete m.bulletin
   }
   if(matches.length!==1)continue;
   const x=matches[0],markets={};
   for(const [key,st,name,labels] of [['ms',1,'Maç Sonucu',['1','0','2']],['ou25',101,'2,5 Gol Alt/Üst',['Alt','Üst']],['btts',89,'Karşılıklı Gol',['Var','Yok']],['dc',92,'Çifte Şans',['1 ve 0','1 ve 2','0 ve 2']]]){
    const y=x.m?.find(v=>v.st===st&&v.s===1&&(st!==101||Number(v.sov)===2.5));
    if(!y?.o)continue;
    const odds=labels.map(n=>y.o.find(o=>o.n===n)?.odd);
    if(odds.every(v=>Number.isFinite(v)&&v>=1))markets[key]={odds,at,mbs:y.mbc,name,labels};
   }
   if(!Object.keys(markets).length)continue;
   Object.assign(m,{markets,odds:markets.ms?.odds||null,oddsDate:at,oddsSource:source,oddsProvider:'iddaa',iddaaId:x.i,mbs:markets.ms?.mbs||1});count++;
  }
  log('iddaa MS '+count+'/'+data.length);await fullMarkets(data.filter(m=>m.oddsDate===at&&m.iddaaId));return true
 }catch(e){log('iddaa: '+e.message);return false}
}

function syncDoubleChance(data){
 for(const m of data){
  if(!m.markets)continue;
  const row=m.bulletin?.find(r=>r[1]==='Çifte Şans');
  if(!row){delete m.markets.dc;continue}
  const labels=['1 ve 0','1 ve 2','0 ve 2'],odds=labels.map(n=>row[3].find(x=>x[0]===n)?.[1]);
  if(odds.every(v=>Number.isFinite(v)&&v>=1))m.markets.dc={odds,at:m.oddsDate,mbs:row[2],name:row[1],labels};
  else delete m.markets.dc
 }
}
async function refreshBulletin(){
 if(!old.length||old.some(m=>m.date!==day)){log('Stale fixture date, starting full refresh '+day);return main()}
 if(old.some(m=>!m.home.eloDate&&Date.parse(m.date+'T'+m.time+':00+03:00')>Date.now()))await require('./elo.cjs').enrich(old,day,log);
 for(const m of old)if(Date.parse(m.date+'T'+m.time+':00+03:00')>Date.now())require('./context.cjs').trace(m);
 const before=json(old),refreshed=await addIddaa(old);syncDoubleChance(old);
 if(!refreshed)throw Error('İddaa bülten kaynağına ulaşılamadı; önceki veriler korundu')
 if(before===json(old)){log('İddaa bülteni kontrol edildi, güncellenecek oran değişikliği yok');return}
 const pending=old.filter(m=>Date.parse(m.date+'T'+m.time+':00+03:00')>Date.now());
 if(pending.length&&!pending.some(m=>m.bulletin?.length))throw Error('Detay alınamadı');
 seasons=getData(file,'SEASONS');
 await require('./context.cjs').enrich(old,seasons,page,pool,log);
 await fillDaily();
 const next=template(old,ledger);
 assert.deepEqual(getData(next,'AUTO_LOG'),ledger);
 assert.deepEqual(getData(next,'RESULT_ARCHIVE'),archive);
 assert.equal(fs.readFileSync(target,'utf8').replaceAll('\r\n','\n'),file);
 fs.writeFileSync(target+'.next',next);fs.renameSync(target+'.next',target);
 if(target==='public/index.html')fs.writeFileSync('public/data.json',json({day,seasons,special,matches:old,archive,aiLogs,logs:ledger}));
 log('İddaa bülteni güncellendi '+day)
}

function template(data,logs){
 const i=base.indexOf('const SEASONS = '),j=base.indexOf('</script>',i);
 assert(i>0&&j>i);
 return base.slice(0,i)+'const SEASONS = '+json(seasons)+';\nconst SPECIAL_LOG = '+json(special)+';\nconst AI_LOG = '+json(aiLogs)+';\nconst AUTO_LOG = '+json(logs)+';\nconst RESULT_ARCHIVE = '+json([...archiveMap.values()])+';\nconst MATCHES_DATA = '+json(data)+';\n'+base.slice(j)
}
async function recordV8(p,data){
 const samples=await p.evaluate(()=>v8Snapshots().map((s,i)=>s&&[matches[i].matchId,s]));
 for(const entry of samples)if(entry){
  const m=data.find(t=>t.matchId===entry[0]);if(m?.v8&&!m.v8.sample)m.v8.sample=entry[1]
 }
}
async function main(){
 for(const dir of ['cache','backups'])fs.mkdirSync(dir,{recursive:true});
 log('Başlangıç '+day);
 await results();
 await collectHalves();
 const leaguesFound=await pool(competitions,league);
 const fixtures=[...new Map(leaguesFound.flat().sort((a,b)=>b.priority-a.priority).map(v=>[v.x.id,v])).values()];
 const same=old[0]?.date===day;
 let data=same?old.slice():[];
 if(same)fixtures.sort((a,b)=>Number(old.some(m=>m.home.id==b.x.home.id))-Number(old.some(m=>m.home.id==a.x.home.id)));
 for(let i=0;i<fixtures.length;i+=10){
 const fresh=await pool(fixtures.slice(i,i+10),async v=>{const m=await fixture(v);m.leagueId=v.id;return m});
 for(const m of fresh){
 const index=data.findIndex(v=>v.home.id==m.home.id&&v.away.id==m.away.id);
 if(index>=0){
 const v=data[index];v.matchId=m.matchId;v.leagueId=m.leagueId;
 for(const side of ["home","away"]){
 const team=v[side],freshTeam=m[side];team.forms=freshTeam.forms;
 for(const a of team.absent){const fresh=freshTeam.absent.find(b=>b.player===a.player);if(fresh)a.id=fresh.id}
 }
 if(m.time===v.time&&m.home.xi.length===11&&m.away.xi.length===11&&m.home.xiBasis==='FotMob · İlk 11'){v.home.xi=m.home.xi;v.away.xi=m.away.xi;v.home.xiBasis=v.away.xiBasis=m.home.xiBasis;v.home.absent=m.home.absent;v.away.absent=m.away.absent}
 }else data.push(m)
 }
 
 }
 seasons.sort((a,b)=>competitions.findIndex(c=>c.startsWith(a.id+'/'))-competitions.findIndex(c=>c.startsWith(b.id+'/')));
 if(!seasons.some(s=>!s.cup))throw Error('Lig verisi eksik, önceki dosya korunuyor');
 await addMinutes(data.filter(m=>m.home.forms));
 for(const m of data)if(!m.leagueId)m.leagueId=seasons.find(v=>m.league.startsWith(v.name+' '))?.id;
 await require('./elo.cjs').enrich(data,day,log);
 await addIddaa(data);
 for(const code of competitions)if(!seasons.some(s=>code.startsWith(s.id+'/')))log('Veri alınamadı: '+code);const seen=new Set();
 for(const m of data){if(seen.has(m.historyKey))delete m.history;else seen.add(m.historyKey)}
 syncDoubleChance(data);
 await require('./context.cjs').enrich(data,seasons,page,pool,log);
 try{
  special=await require('./special.cjs').refresh(seasons,day,special);
  log('Özel bahis geçmişi '+special.length)
 }catch(e){log('Özel bahis arşivi korundu: '+e.message)}
 const preview=path.resolve('preview.html');
 fs.writeFileSync(preview,template(data,ledger));
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true});
 let logs;
 try{
 const p=await browser.newPage();await p.context().setOffline(true);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{window.Worker=class{constructor(){throw Error('Otomatik simülasyon yasak')}}});
 await p.goto(pathToFileURL(preview).href);
 await recordV8(p,data);addDaily(await p.evaluate(()=>aiDaily()));
 logs=await p.evaluate(()=>{
 const all=entries();
 for(const m of matches){
 const start=kickoff(m),at=new Date().toISOString();
 if(!Number.isFinite(start)||!model(m).every(Number.isFinite))throw Error('Eksik maç verisi');
 if(start>Date.parse(at)){
 const r=snapshot(m,at);if(!all.some(x=>x.key===r.key))all.push(r)
 }
 }
 return validateLog(all)
 });
 fs.writeFileSync(preview,template(data,logs));await p.reload();
 assert.equal(await p.locator('.card').count(),data.length);assert.deepEqual(errors,[]);
 }finally{await browser.close()}
 const stamp=new Date().toISOString().replace(/[:.]/g,'-');
 assert.equal(fs.readFileSync(target,'utf8').replaceAll('\r\n','\n'),file);
 fs.copyFileSync(target,'backups/'+stamp+'.html');
 fs.writeFileSync('backups/'+stamp+'.json',json({version:7,entries:logs}));
 fs.copyFileSync(preview,target+'.next');fs.renameSync(target+'.next',target);
 fs.writeFileSync('public/data.json',json({day,seasons,special,matches:data,archive:[...archiveMap.values()],aiLogs,logs}));
 log('OK '+day+' maç '+data.length+' kayıt '+logs.length+' arşiv '+archiveMap.size+' bekleyen '+[...archiveMap.values()].filter(x=>x.status==='pending').length);
 if(!fixtures.length)log('Kaynak eksik');
}
if(process.argv[3]==='odds')refreshBulletin().catch(e=>{log(e.message);process.exitCode=1});else main().catch(e=>{log(e.stack);process.exitCode=1})

