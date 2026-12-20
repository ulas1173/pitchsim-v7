const host='https://www.fotmob.com',hour=3600000;
const start=m=>Date.parse(m.date+'T'+m.time+':00+03:00');
const mean=a=>a.length?Math.round(10*a.reduce((x,y)=>x+y,0)/a.length)/10:null;
const isNews=u=>typeof u==='string'&&u.startsWith(host+'/news/');
function past(p,id){
 const h=p.header,s=h.status,c=p.content;
 if(+p.general.matchId!==id||!s.finished||s.cancelled||s.awarded||s.reason?.short!=='FT')return;
 const rows=c.stats?.Periods?.All?.stats?.flatMap(x=>x.stats)||[];
 const stat=(k,i)=>{const v=rows.find(x=>x.key===k)?.rawStats?.[i]?.value;return Number.isFinite(v)?v:null};
 return ['homeTeam','awayTeam'].map((side,i)=>{
  const t=c.lineup?.[side],players=t?.starters||[];
  return {id:+h.teams[i].id,time:Date.parse(s.utcTime),shape:t?.formation,coach:t?.coach?.name,
   possession:stat('BallPossesion',i),shots:stat('ShotsOnTarget',i),allowed:stat('ShotsOnTarget',1-i),box:stat('touches_opp_box',i),set:stat('expected_goals_set_play',i),interceptions:stat('interceptions',i),
   players:players.map(a=>({id:+a.id,name:a.name,pos:a.usualPlayingPositionId,r:a.performance?.rating}))}
 })
}
function stats(team,history,lineup){
 const rows=history.filter(Boolean),people=new Map();
 for(const row of rows)for(const t of row.players){
  const a=people.get(t.id)||{name:t.name,pos:t.pos,starts:0,ratings:[]};
  a.starts++;if(Number.isFinite(t.r))a.ratings.push(t.r);people.set(t.id,a)
 }
 const avg=k=>mean(rows.map(r=>r[k]).filter(Number.isFinite));
 const rated=Array.from(people,([id,t])=>({id,name:t.name,starts:t.starts,pos:t.pos,rating:mean(t.ratings)}));
 const starters=lineup?.starters||[];
 const missing=team.absent.map(a=>{
  const player=rated.find(x=>x.id==a.id),alternatives=starters.filter(t=>player&&t.usualPlayingPositionId===player.pos&&t.id!=a.id&&!team.absent.some(b=>b.id==t.id)).map(t=>rated.find(x=>x.id==t.id)).filter(Boolean).sort((a,b)=>a.starts-b.starts);
  return {name:a.player,starts:player?.starts,rating:player?.rating,alternative:alternatives[0]?.name,alternativeRating:alternatives[0]?.rating}
 });
 return {games:rows.length,shape:lineup?.formation||rows[0]?.shape,coach:lineup?.coach?.name,coachChange:!!(lineup?.coach?.name&&rows[0]?.coach&&lineup.coach.name!==rows[0].coach),poss:avg('possession'),shots:avg('shots'),allowed:avg('allowed'),box:avg('box'),set:avg('set'),interceptions:avg('interceptions'),missing,
  leaders:rated.filter(t=>t.starts>=2&&t.rating).sort((a,b)=>b.rating-a.rating).slice(0,3),rotation:starters.length===11&&rows[0]?.players.length===11?starters.filter(t=>!rows[0].players.some(a=>a.id==t.id)).length:null}
}
function trace(m){
 const v=m.v8??={};v.prices??=[];
 if(m.oddsProvider!=='iddaa'||!m.odds?.every(x=>x>=1)||!(Date.parse(m.oddsDate)<start(m)))return;
 const item={at:m.oddsDate,odds:m.odds};
 if(!v.prices.some(x=>x.at===item.at))v.prices.push(item)
}
async function enrich(data,seasons,page,pool,log){
 const live=data.filter(m=>start(m)>Date.now()),lookup=new Map(),jobs=[],at=Date.now();
 for(const m of live)trace(m);
 await pool(live,async m=>{
  const p=await page(m.sources[0]);
  if(+p.general.matchId!==+m.matchId||p.header.status.started||Date.parse(p.header.status.utcTime)!==start(m)||![m.home,m.away].every((t,i)=>t.id==p.header.teams[i].id))return;
  const f=p.content.matchFacts,l=p.content.lineup,v=m.v8;
  v.updated=at;
  v.preview=f.preReview?.filter(x=>isNews(x.shareUrl)&&Date.parse(x.dateUpdated)<=at).slice(0,2).map(x=>({title:x.title,url:x.shareUrl,date:x.dateUpdated,source:x.source}))||[];
  for(const [i,key] of ['home','away'].entries()){
   const t=m[key],line=l?.[key+'Team'];
   if(['confirmed','official','starting11'].includes(l?.lineupType)&&line?.starters?.length===11){
    t.xi=line.starters.map(x=>x.name);t.xiBasis='FotMob · İlk 11';
    if(Array.isArray(line.unavailable))t.absent=line.unavailable.map(x=>({...t.absent.find(a=>a.id==x.id),id:x.id,player:x.name+' · '+(x.unavailability?.type==='suspension'?'Cezalı':'Eksik'),role:x.usualPlayingPositionId===3?'attack':x.usualPlayingPositionId<=1?'defense':'unknown'}))
   }
   const previous=v[key]||{};
   const side=v[key]={...previous,coach:line?.coach?.name||previous.coach,shape:line?.formation||previous.shape};
   if(previous.fetched&&at-previous.fetched<6*hour&&previous.basis===t.xiBasis)continue;
   jobs.push({m,t,side,line})
  }
 });
 await pool(jobs,async j=>{
  const {m,t,side}=j,url=host+'/teams/'+t.id+'/overview';
  const team=(await teamPage(url,page)).fallback?.['team-'+t.id];if(team?.details?.id!=t.id)return;
  const cutoff=Math.min(at,start(m)),all=team.fixtures?.allFixtures?.fixtures||[];
  j.links=(team.overview?.teamForm||[]).filter(z=>Date.parse(z.date.utcTime)<cutoff).sort((a,b)=>Date.parse(b.date.utcTime)-Date.parse(a.date.utcTime)).slice(0,5).map(z=>z.linkToMatch).filter(x=>/^\/matches\/[^?#]+#\d+$/.test(x));
  for(const link of j.links)lookup.set(link,null);
  const next=all.filter(g=>!g.status.cancelled&&Date.parse(g.status.utcTime)>start(m)&&Date.parse(g.status.utcTime)-start(m)<=7*24*hour).sort((a,b)=>Date.parse(a.status.utcTime)-Date.parse(b.status.utcTime))[0];
  side.next=next&&{date:next.status.utcTime,opponent:next.opponent?.name,league:next.tournament?.name};
  side.news=(team.overview?.newsSummary?.items||[]).map(x=>x.source).filter(x=>isNews(x?.uri)&&x.title).slice(0,2).map(x=>({title:x.title,url:x.uri,source:x.sourceName}));
  side.transfers=['Players in','Players out'].flatMap((k,i)=>(team.transfers?.data?.[k]||[]).filter(x=>Date.parse(x.transferDate)<=cutoff&&Date.parse(x.transferDate)>cutoff-120*24*hour).slice(0,2).map(x=>({name:x.name,date:x.transferDate,dir:i?'Ayrılan':'Gelen'})));
  side.source=url;
  const table=seasons.find(s=>s.id==m.leagueId)?.table||[],standing=table.findIndex(x=>x[0]===t.key);
  if(standing>=0)side.table={rank:standing+1,teams:table.length,points:table[standing][6],gap:table[0][6]-table[standing][6]}
 });
 await pool([...lookup.keys()],async link=>lookup.set(link,past(await page(host+link),Number(link.split('#')[1]))));
 for(const {m,t,side,line,links} of jobs){
  const rows=(links||[]).map(x=>lookup.get(x)?.find(y=>y.id===t.id&&y.time+5400000<Math.min(at,start(m)))).filter(Boolean);
  if(rows.length)Object.assign(side,stats(t,rows,line),{fetched:at,basis:t.xiBasis})
 }
 log('V8 context '+live.filter(m=>m.v8.home?.games&&m.v8.away?.games).length+'/'+live.length+' previews '+live.filter(m=>m.v8.preview?.length).length)
}
module.exports={enrich,trace,stats}
async function teamPage(url,page){
 const r=await fetch(url,{redirect:'manual',signal:AbortSignal.timeout(9000)});
 if(r.status===308||r.status===301||r.status===302){
  const dest=new URL(r.headers.get('location'),url);
  if(dest.origin!==host||!dest.href.startsWith(url+'/'))throw Error('Invalid team link');
  return page(dest.href)
 }
 return page(url)
}

