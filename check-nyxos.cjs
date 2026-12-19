const model='gpt-6.3-astra',headers={Authorization:'Bearer '+process.env.NYXOS_KEY,'Content-Type':'application/json'};
async function call(path,body){
 const r=await fetch('https://api.nyxos.shop/v1/'+path,{headers,redirect:'error',signal:AbortSignal.timeout(45000),...(body?{method:'POST',body:JSON.stringify({model,...body})}:{})});
 const d=await r.json().catch(()=>({})),err=d.error?.message||'';
 console.log('PROBE',path,r.status,'model listed',!!d.data?.some(x=>x.id===model),'astra variants',d.data?.filter(x=>/^gpt-[.\d]+-astra[-a-z0-9]*$/.test(x.id)).map(x=>x.id).join(','),'group',err.includes('AUTO-V2'),'channel',/channel/i.test(err),'model',/model/i.test(err),'tokens',Number(d.usage?.total_tokens||0),'input',Number(d.usage?.input_tokens||d.usage?.prompt_tokens||0),'output',Number(d.usage?.output_tokens||d.usage?.completion_tokens||0));
 return r.status
}
(async()=>{const s=await call('models');if(s!==200)return;const text='Reply only OK';const n=await call('chat/completions',{messages:[{role:'user',content:text}],max_completion_tokens:96});if(n===404)await call('responses',{instructions:'Reply briefly',input:text,store:false,max_output_tokens:96})})()
