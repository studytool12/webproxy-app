// Pi側だけで動く。Piが落ちたらページ移動をRenderへ回す。
const R=__RENDER__;
addEventListener('install',()=>skipWaiting());
addEventListener('activate',e=>e.waitUntil(clients.claim()));
addEventListener('fetch',e=>{
  if(!R||e.request.mode!=='navigate'||e.request.method!=='GET')return;
  const u=new URL(e.request.url);
  e.respondWith((async()=>{
    const p=fetch(e.request);p.catch(()=>{});
    try{
      let r=await Promise.race([p,new Promise(f=>setTimeout(f,5000))]);
      if(!r){await fetch('/_/health',{cache:'no-store',signal:AbortSignal.timeout(3000)});r=await p}
      if(r.type==='opaqueredirect'||r.status<502||r.status>504||r.headers.get('x-wp'))return r;
    }catch{}
    return Response.redirect(R+'/_/nopi?u='+encodeURIComponent(u.pathname+u.search));
  })());
});
