const fs=require('node:fs'),assert=require('node:assert/strict');
function verify(data,html,now=Date.now()){
 const day=new Date(now+10800000).toISOString().slice(0,10);
 assert.equal(data.day,day,'Unexpected bulletin date');
 assert(data.seasons.length>0&&data.seasons.every(s=>s.day===day),'Missing or stale competition data');
 assert(data.matches.every(m=>m.date===day),'Stale fixtures');
 const raw=html.match(/const MATCHES_DATA = (\[.*\]);\r?\n/);
 assert(raw,'Missing HTML data');
 assert.deepEqual(JSON.parse(raw[1]),data.matches,'HTML and JSON fixtures differ');
 console.log('Verified',day,data.matches.length);
}
if(require.main===module)verify(require('./public/data.json'),fs.readFileSync(__dirname+'/public/index.html','utf8'));
module.exports=verify;

