const codes={71:'tur.1',47:'eng.1',87:'esp.1',55:'ita.1',54:'ger.1',53:'fra.1',57:'ned.1',61:'por.1',48:'eng.2'};
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ı/g,'i').replace(/[^a-z0-9]/g,'');
async function fetchData(path){
 const res=await fetch('https://site.api.espn.com/apis/site/v2/sports/soccer/'+path,{signal:AbortSignal.timeout(8500)});
 if(!res.ok)throw Error(String(res.status));return res.json()
}
async function batch(rows,fn){
 let i=0,errors=0;
 const task=async()=>{while(i<rows.length){const row=rows[i++];try{await fn(row)}catch{errors++}await new Promise(r=>setTimeout(r,160))}};
 await Promise.all([task(),task(),task()]);return errors
}
function parse(x,game){
 const c=x.header.competitions[0],teams=['home','away'].map(side=>c.competitors.find(t=>t.homeAway===side));
 if(c.status.type.name!=='STATUS_FULL_TIME'||Date.parse(c.date)!==game.time||teams.map(t=>t.score).join(' - ')!==game.score)return;
 const total=teams.reduce((a,t)=>a+Number(t.score),0),values={};
 const plays=(x.commentary||[]).map(r=>r.play).filter(Boolean);
 const goals=plays.filter(p=>/^(goal($|---)|own-goal|penalty---scored)/.test(p.type.type));
 if(goals.length===total&&goals.every(p=>Number.isFinite(p.clock?.value)&&p.clock.value>0)&&(!total||plays.length)){
  for(const m of [5,10,15,20,25,30])values['early'+m]=+goals.some(p=>p.clock.value<m*60)
 }
 const corners=x.boxscore?.teams?.map(t=>Number(t.statistics.find(s=>s.name==='wonCorners')?.displayValue));
 if(corners?.length===2&&corners.every(Number.isInteger)){
  for(const n of [4,6])values['bothCorners'+n]=+corners.every(v=>v>=n);
  const events=plays.filter(p=>p.type.type==='corner-awarded');
  if(plays.length&&events.length===corners[0]+corners[1]&&events.every(p=>Number.isFinite(p.clock?.value)&&p.period?.number&&p.team?.displayName)){
   for(const m of [5,10,15])values['corner'+m]=+events.some(p=>p.clock.value<m*60);
   values.cornerDouble=+(events.filter(p=>p.clock.value<900).length>=2);
   const counts=teams.flatMap(t=>[1,2].map(half=>events.filter(p=>p.team.displayName===t.team.displayName&&p.period.number===half).length));
   if(counts.reduce((a,b)=>a+b,0)===events.length)for(const n of [1,2,3,4])values['halfCorners'+n]=+counts.every(v=>v>=n)
  }
 }
 const stat=(r,name)=>r.stats?.find(t=>t.name===name)?.value;
 if(x.rosters?.length===2&&x.rosters.every(t=>t.roster?.filter(r=>r.starter).length===11)){
  const players=x.rosters.flatMap(t=>t.roster.filter(r=>r.starter||r.subbedIn));
  if(players.every(r=>Number.isInteger(stat(r,'totalGoals'))&&Number.isInteger(stat(r,'ownGoals')))&&players.reduce((a,r)=>a+stat(r,'totalGoals')+stat(r,'ownGoals'),0)===total){
   values.subGoal=+players.some(r=>r.subbedIn&&!r.starter&&stat(r,'totalGoals')>0);
   values.own=+players.some(r=>stat(r,'ownGoals')>0);
   for(const n of [2,3])values['multi'+n]=+players.some(r=>stat(r,'totalGoals')>=n)
  }
 }
 const events={}
 if(plays.some(p=>/^(red-card|second-yellow-card|yellow-red-card)$/.test(p.type.type)))events.red=true
 if(goals.length===total){
  if(goals.some(p=>p.type.type==='penalty---scored'))events.penalty=true
  if(goals.some(p=>/direct free kick|following a corner|following a set piece/i.test(p.text||'')))events.set=true
 }
 if(Object.keys(values).length)return {...game,values,events}
}
async function refresh(seasons,day,previous){
 const records=new Map(previous.map(r=>[r.id,r])),dates=[],pending=[];
 for(const s of seasons){
  const code=codes[s.id];if(!code)continue;
  const games=s.games.filter(g=>/^\d+ - \d+$/.test(g[4])&&g[1].slice(0,10)<day).sort((a,b)=>b[1].localeCompare(a[1])).slice(0,48);
  const groups=new Map();
  for(const [,date,h,a,score] of games){
   const time=Date.parse(date+':00+03:00'),key=new Date(time).toISOString().slice(0,10).replaceAll('-','');
   if(!groups.has(key))groups.set(key,[]);
   groups.get(key).push({time,score,league:s.id,teams:[s.teamIds[h],s.teamIds[a]],names:[h,a]})
  }
  for(const [key,list] of groups)if(list.some(g=>![...records.values()].some(r=>r.time===g.time&&r.teams[0]==g.teams[0])))dates.push({code,key,list})
 }
 const errors=await batch(dates,async({code,key,list})=>{
  const d=await fetchData(code+'/scoreboard?dates='+key);
  for(const event of d.events){
   const c=event.competitions[0];if(c.status.type.name!=='STATUS_FULL_TIME'||records.has(event.id))continue;
   const teams=['home','away'].map(side=>c.competitors.find(t=>t.homeAway===side));
   const choices=list.filter(g=>g.time===Date.parse(c.date)&&g.score===teams.map(t=>t.score).join(' - ')&&g.teams.every(Boolean)&&teams.some((t,i)=>[t.team.name,t.team.displayName,t.team.shortDisplayName].filter(Boolean).some(n=>norm(g.names[i])===norm(n))));
   if(choices.length===1){const {names,...game}=choices[0];pending.push({...game,id:event.id,code})}
  }
 });
 console.log('special dates',dates.length,'failed',errors,'pending',pending.length);
 const failed=await batch(pending,async game=>{
  const row=parse(await fetchData(game.code+'/summary?event='+game.id),game);
  if(row)records.set(row.id,row)
 });
 console.log('special summaries failed',failed,'records',records.size);
 return [...records.values()].sort((a,b)=>a.time-b.time||a.id.localeCompare(b.id))
}
module.exports={refresh,parse}
