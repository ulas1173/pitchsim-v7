const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),{pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core');
process.chdir(__dirname);
const cfg={target:'public/index.html'};
const target=cfg.target,base=fs.readFileSync('base.html','utf8'),host='https://www.fotmob.com';
const iso=t=>new Date(Date.parse(t)+10800000).toISOString(),today=iso(new Date().toISOString()).slice(0,10);
const day=process.argv[2]||today;
assert(/^\d{4}-\d\d-\d\d$/.test(day)&&day>=today);
const log=x=>{const line=new Date().toISOString()+' '+x;console.log(line);fs.appendFileSync('status.log',line+'\n')};
const leagues=["71/super-lig","47/premier-league","87/laliga","55/serie","54/bundesliga","53/ligue-1","57/eredivisie","61/liga-portugal","48/championship","165/1-lig"];
const cups=["42/champions-league","73/europa-league","10216/conference-league","9806/uefa-nations-league","50/euro","77/world-cup","78/fifa-club-world-cup"];
const competitions=[...leagues,...cups];
const cupNames={42:"UEFA Şampiyonlar Ligi",73:"UEFA Avrupa Ligi",10216:"UEFA Konferans Ligi",9806:"UEFA Uluslar Ligi A",50:"UEFA Avrupa Şampiyonası",77:"FIFA Dünya Kupası",78:"FIFA Kulüpler Dünya Kupası"};
const knownTeam=(t,id)=>!(id==="9806"&&t.name.includes("/"))&&Number(t.id)>0&&t.name&&!/^(winner |loser |tbd|[1-4][a-z]+$|[a-z][1-4]$)/i.test(t.name);
let seasons=[];
const json=x=>JSON.stringify(x).replaceAll('<','\\u003c');
function getData(s,key){const a=s.indexOf('const '+key+' = ');assert(a>=0);const i=s.indexOf('[',a);return JSON.parse(s.slice(i,s.indexOf('];\n',i)+1))}
const file=fs.readFileSync(target,'utf8').replaceAll('\r\n','\n');
const old=getData(file,'MATCHES_DATA'),archive=getData(file,'RESULT_ARCHIVE'),ledger=file.includes('const AUTO_LOG = ')?getData(file,'AUTO_LOG'):[];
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
async function results(){
 for(const m of old)if(!archiveMap.has(key(m))&&m.date!==day){
 archiveMap.set(key(m),{key:key(m),start:m.date+'T'+m.time+':00+03:00',status:'pending',source:m.sources[0],leagueUrl:m.historySource,ids:[m.home.id,m.away.id],matchId:m.matchId})
 }
 const tables=new Map();
 await pool([...archiveMap.values()].filter(x=>x.status==='pending'&&Date.parse(x.start)+5400000<Date.now()),async r=>{
 if(r.leagueUrl&&r.matchId){
  if(!tables.has(r.leagueUrl))tables.set(r.leagueUrl,page(r.leagueUrl).catch(()=>null));
  const league=await tables.get(r.leagueUrl);
  const v=league?.fixtures?.allMatches?.find(v=>v.id==r.matchId);
  if(v&&v.home.id==r.ids[0]&&v.away.id==r.ids[1]&&v.status.finished&&v.status.reason?.short==='FT'&&!v.status.cancelled&&!v.status.awarded&&Date.parse(v.status.utcTime)===Date.parse(r.start)&&/^\d+ - \d+$/.test(v.status.scoreStr)){
   Object.assign(r,{score:v.status.scoreStr.split(' - ').map(Number),verifiedAt:new Date().toISOString(),status:'FT90',source:r.leagueUrl});return
  }
 }
 const p=await page(r.source),s=p.header.status;
 if(r.matchId&&r.matchId!=p.general.matchId)return;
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
 teamIds:Object.fromEntries(teams.map(t=>[t.name,t.id])),table:standings.map(t=>[t.name,t.played,t.wins,t.draws,t.losses,t.goalConDiff,t.pts]),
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
 const prior=all.filter(v=>v.status.finished&&v.status.reason?.short==='FT'&&v.status.utcTime&&iso(v.status.utcTime).slice(0,10)<day&&Number(v.round)>0&&/^\d+ - \d+$/.test(v.status.scoreStr)).sort((a,b)=>Date.parse(a.status.utcTime)-Date.parse(b.status.utcTime));
 const history=prior.map(v=>[v.home.name,v.away.name,...v.status.scoreStr.split(' - ').map(Number),+v.round]);
 const teams=[x.home,x.away].map((v,j)=>{
 const lineup=l?.[j?'awayTeam':'homeTeam'],last=l?.lineupType==='lastStarting11';
 const oldTeam=existing?.[j?'away':'home'],tab=table.all?.find(z=>z.id==v.id),xt=table.xg?.find(z=>z.id==v.id);
 const games=(f.teamForm?.[j]||[]).filter(z=>Date.parse(z.date.utcTime)<Date.parse(status.utcTime)).sort((a,b)=>Date.parse(a.date.utcTime)-Date.parse(b.date.utcTime)).slice(-5);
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
async function addTurkishOdds(data){
 const matches=data.filter(m=>m.leagueId==='165'&&m.date===day&&(!m.odds||m.oddsProvider==='BetExplorer'));
 if(!matches.length)return;
 const source='https://www.betexplorer.com/football/turkey/1-lig/';
 const normalize=s=>s.toLowerCase().replaceAll('ı','i').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/^(fatih |esenler )| (as|fk)$/g,'').replace(/^bodrumspor$/,'bodrum').trim();
 try{
  const res=await fetch(source,{signal:AbortSignal.timeout(9000),redirect:'error'});
  if(!res.ok)throw Error('HTTP '+res.status);
  const body=await res.text(),rows=new Map();
  for(const row of body.split('</tr>')){
   const path=row.match(/href="(\/football\/turkey\/1-lig\/[-\w]+\/\w+\/)" class="in-match"/)?.[1];
   const odds=Array.from(row.matchAll(/data-odd="([\d.]+)"/g),a=>Number(a[1]));
   if(path&&odds.length===3&&odds.every(v=>v>1&&v<1000)&&row.includes("'1x2'"))rows.set(path,odds)
  }
  let count=0;
  for(const script of body.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)){
   let event;try{event=JSON.parse(script[1])}catch{continue}
   if(event['@type']!=='SportsEvent'||!event.url?.startsWith(source)||event.eventStatus!=='https://schema.org/EventScheduled')continue;
   const start=Date.parse(event.startDate),odds=rows.get(new URL(event.url).pathname);
   if(!odds||!(start>Date.now()))continue;
   const [home,away]=event.name.split(' - ').map(normalize);
   const m=matches.find(m=>start===Date.parse(m.date+'T'+m.time+':00+03:00')&&normalize(m.home.name)===home&&normalize(m.away.name)===away);
   if(!m)continue;
   Object.assign(m,{odds,oddsDate:new Date().toISOString(),oddsSource:event.url,oddsProvider:'BetExplorer'});count++;
  }
  log('BetExplorer 1. Lig 1X2 '+count+'/'+matches.length)
 }catch(e){log('BetExplorer 1. Lig: '+e.message)}
}

const oddsLeagues={71:"tur.1",47:"eng.1",87:"esp.1",55:"ita.1",54:"ger.1",53:"fra.1",57:"ned.1",61:"por.1",48:"eng.2",42:"uefa.champions",73:"uefa.europa",10216:"uefa.europa.conf",9806:"uefa.nations",50:"uefa.euro",77:"fifa.world",78:"fifa.cwc"};
function oddsName(name){
 const s=String(name||'').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replaceAll('ı','i').replace(/[^a-z0-9]+/g,' ').replace(/\b(fc|afc|sc|sv|ac|as|fk)\b/g,'').replaceAll(' ','');
 return ({istanbulbasaksehir:'basaksehir',erzurumbb:'erzurumspor',paderborn07:'paderborn',cologne:'1koln',mainz05:'mainz',hamburger:'hamburg'})[s]||s
}
function decimalOdds(value){
 const n=Number(value);
 if(!Number.isFinite(n)||Math.abs(n)<100)return null;
 return round(1+(n>0?n/100:-100/n))
}
async function addOdds(data){
 const rows=data.filter(m=>m.date===day&&oddsLeagues[m.leagueId]&&Date.parse(day+'T'+m.time+':00+03:00')>Date.now());
 let found=0;
 await pool([...new Set(rows.map(m=>m.leagueId))],async id=>{
  const code=oddsLeagues[id],source='https://site.api.espn.com/apis/site/v2/sports/soccer/'+code+'/scoreboard?dates='+day.replaceAll('-','');
  const res=await fetch(source,{signal:AbortSignal.timeout(10000),redirect:'error'});
  if(!res.ok)throw Error('ESPN '+code+' '+res.status);
  const p=await res.json(),at=new Date().toISOString();
  if(p.leagues?.[0]?.slug!==code)return;
  for(const m of rows.filter(m=>m.leagueId===id)){
   const start=Date.parse(day+'T'+m.time+':00+03:00');
   if(start<=Date.now()||(m.odds&&!m.oddsSource?.startsWith('https://site.api.espn.com/'))||m.markets?.ms)continue;
   const matches=p.events.filter(e=>e.status?.type?.state==='pre'&&Date.parse(e.date)===start&&['home','away'].every(side=>{
    const team=e.competitions?.[0]?.competitors?.find(v=>v.homeAway===side)?.team;
    return oddsName(m[side].name)&&oddsName(team?.displayName)===oddsName(m[side].name)
   }));
   if(matches.length!==1)continue;
   const line=matches[0].competitions[0].odds?.find(o=>o.provider?.name==='DraftKings');
   const odds=['home','draw','away'].map(side=>decimalOdds(line?.moneyline?.[side]?.close?.odds));
   if(!odds.every(n=>n>1))continue;
   Object.assign(m,{odds,oddsDate:at,oddsSource:source,oddsProvider:'ESPN · DraftKings',oddsEventId:matches[0].id});found++;
   function market(key,a,b,x,y){
    if(m.markets?.[key]&&m.markets[key].source!==source)return;
    if(m.markets)delete m.markets[key];
    if(a?.line!==x||b?.line!==y)return;
    const values=[decimalOdds(a.odds),decimalOdds(b.odds)];
    if(values.every(n=>n>1))(m.markets??={})[key]={odds:values,source,at}
   }
   market('ou25',line.total?.under?.close,line.total?.over?.close,'u2.5','o2.5');
   market('ah15',line.pointSpread?.home?.close,line.pointSpread?.away?.close,'-1.5','+1.5')
  }
 });
 log('ESPN · DraftKings 1X2 '+found+'/'+data.length)
}
function template(data,logs){
 const i=base.indexOf('const SEASONS = '),j=base.indexOf('</script>',i);
 assert(i>0&&j>i);
 return base.slice(0,i)+'const SEASONS = '+json(seasons)+';\nconst AUTO_LOG = '+json(logs)+';\nconst RESULT_ARCHIVE = '+json([...archiveMap.values()])+';\nconst MATCHES_DATA = '+json(data)+';\n'+base.slice(j)
}
async function main(){
 for(const dir of ['cache','backups'])fs.mkdirSync(dir,{recursive:true});
 log('Başlangıç '+day);
 await results();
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
 await addOdds(data);await addTurkishOdds(data);
 for(const code of competitions)if(!seasons.some(s=>code.startsWith(s.id+'/')))log('Veri alınamadı: '+code);const seen=new Set();
 for(const m of data){if(seen.has(m.historyKey))delete m.history;else seen.add(m.historyKey)}
 const preview=path.resolve('preview.html');
 fs.writeFileSync(preview,template(data,ledger));
 const browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true});
 let logs;
 try{
 const p=await browser.newPage();await p.context().setOffline(true);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await p.addInitScript(()=>{window.Worker=class{constructor(){throw Error('Otomatik simülasyon yasak')}}});
 await p.goto(pathToFileURL(preview).href);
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
 fs.writeFileSync('public/data.json',json({day,seasons,matches:data,archive:[...archiveMap.values()],logs}));
 log('OK '+day+' maç '+data.length+' kayıt '+logs.length+' arşiv '+archiveMap.size+' bekleyen '+[...archiveMap.values()].filter(x=>x.status==='pending').length);
 if(!fixtures.length)log('Kaynak eksik');
}
main().catch(e=>{log(e.stack);process.exitCode=1})

