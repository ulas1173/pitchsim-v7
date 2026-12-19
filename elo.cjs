const countries={71:'TUR',165:'TUR',47:'ENG',48:'ENG',87:'ESP',55:'ITA',54:'GER',53:'FRA',57:'NED',61:'POR'};
const norm=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/ı/g,'i').replace(/[^a-z0-9]/g,'');
const aliases={
 casapiaac:'casapia',manchestercity:'mancity',manchesterunited:'manunited',hullcity:'hull',newcastleunited:'newcastle',tottenhamhotspur:'tottenham',leedsunited:'leeds',afcbournemouth:'bournemouth',coventrycity:'coventry',wolverhamptonwanderers:'wolves',westhamunited:'westham',norwichcity:'norwich',birminghamcity:'birmingham',blackburnrovers:'blackburn',queensparkrangers:'qpr',stokecity:'stoke',swanseacity:'swansea',prestonnorthend:'preston',boltonwanderers:'bolton',charltonathletic:'charlton',cardiffcity:'cardiff',derbycounty:'derby',nottinghamforest:'forest',ipswichtown:'ipswich',
 basaksehir:'istanbulbasaksehir',erzurumsporfk:'erzurumbb',kayserispor:'kayseri',fatihkaragumruk:'fatihkaraguemruek',goztepe:'goeztepe',
 borussiadortmund:'dortmund',bayerleverkusen:'leverkusen',eintrachtfrankfurt:'frankfurt',hamburgersv:'hamburg',mainz05:'mainz','1fckoln':'koeln',fccologne:'koeln',bayernmunich:'bayern',bayernmunchen:'bayern',borussiamgladbach:'gladbach',borussiamonchengladbach:'gladbach',arminiabielefeld:'bielefeld',vfbstuttgart:'stuttgart',rasenballsportleipzig:'rbleipzig',greutherfuerth:'fuerth',herthaberlin:'hertha',schalke04:'schalke',werderbremen:'werder',fcheidenheim:'heidenheim',
 realsociedad:'sociedad',racingsantander:'santander',celtavigo:'rccelta',realbetis:'betis',atleticomadrid:'atletico',realvalladolid:'valladolid',parissaintgermain:'parissg',clermontfoot:'clermont',acmilan:'milan',azalkmaar:'alkmaar',fcutrecht:'utrecht',scheerenveen:'heerenveen',fortunasittard:'sittard',parma:'parmacalcio1913',venezia:'veneziafc'
};
function parse(s,date){
 if(!s.includes('<h1>'+date+'</h1>'))throw Error('ClubElo date mismatch');
 const rows=[];
 for(const row of s.split('<tr>')){
  const match=row.match(/<a href="\/([A-Z]{3})"><img[^>]+><\/a>[^]*?<a href="\/([\w-]+)"><span class="NonAst">[^<]*<\/span><span class="Ast">([^<]+)<\/span><\/a><\/td><td class="r">(\d+)<\/td>/);
  if(match)rows.push({country:match[1],slug:match[2],name:match[3],rating:+match[4]})
 }
 if(rows.length<400)throw Error('ClubElo incomplete');
 return rows
}
function find(rows,country,name){
 const k=norm(name),v=aliases[k]||k;
 const list=rows.filter(r=>r.country===country&&[norm(r.slug),norm(r.name)].some(n=>n===k||n===v));
 return list.length===1?list[0]:null
}
module.exports={countries,parse,find}
async function enrich(matches,day,log=console.log){
 for(let back=1;back<=3;back++){
  const date=new Date(Date.parse(day+'T00:00:00Z')-86400000*back).toISOString().slice(0,10);
  try{
   const url='https://clubelo.com/'+date;
   const r=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)});
   if(!r.ok)throw Error(String(r.status));
   const rows=parse(await r.text(),date);
   let paired=0;
   const missing=[];
   for(const m of matches){
    if(m.date!==day||Date.parse(m.date+'T'+m.time+':00+03:00')<=Date.now())continue;
    const country=countries[m.leagueId];if(!country)continue;
    const ratings=[m.home,m.away].map(t=>find(rows,country,t.name));
    if(ratings.some(Boolean)){
     for(const [i,t] of [m.home,m.away].entries()){
      t.clubElo=ratings[i]?.rating??null;t.eloDate=ratings[i]?date:null;
      if(!ratings[i])missing.push(t.name)
     }
     if(ratings.every(Boolean))paired++
    }else missing.push(m.home.name,m.away.name)
   }
   log('ClubElo '+date+' eşleşen maç '+paired+' eksik '+missing.join(', '));
   return paired
  }catch(e){log('ClubElo '+date+' '+e.message)}
 }
 return 0
}
module.exports.enrich=enrich;

