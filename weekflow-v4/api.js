const store={get(k,d){try{return JSON.parse(localStorage.getItem(k))??d}catch(e){return d}},set(k,v){localStorage.setItem(k,JSON.stringify(v))}};
function connect(){const url=prompt('URL /exec du déploiement Apps Script',store.get('wf-url',''));const token=url&&prompt('Jeton (createToken)',store.get('wf-token',''));if(token){store.set('wf-url',url.trim());store.set('wf-token',token.trim());location.reload()}}
async function post(fn,arg,opId){
 const url=store.get('wf-url');if(!url)throw new Error('Connexion à configurer.');
 const r=await fetch(url,{method:'POST',body:JSON.stringify({token:store.get('wf-token'),fn,arg,opId})});
 const j=await r.json();if(j.error)throw Object.assign(new Error(j.error),{server:true});return j.result}
let flushing;
function flush(){return flushing??=(async()=>{let q;while((q=store.get('wf-queue',[])).length){const o=q[0];try{await post(o.fn,o.arg,o.opId)}catch(e){if(!e.server||e.message==='Accès refusé.')break;alert('Modification non synchronisée : '+e.message)}store.set('wf-queue',store.get('wf-queue',[]).slice(1))}})().finally(()=>flushing=null)}
async function api(fn,arg){
 const read=fn.startsWith('get'),key='wf-'+fn+(arg||'');
 await flush();
 const op={fn,arg,opId:crypto.randomUUID()};
 const later=()=>{store.set('wf-queue',[...store.get('wf-queue',[]),op]);return{queued:true}};
 if(!read&&store.get('wf-queue',[]).length)return later();
 try{const res=await post(fn,arg,op.opId);if(read)store.set(key,res);return res}
 catch(e){if(e.server||!store.get('wf-url'))throw e;if(!read)return later();const c=store.get(key);if(c)return c;throw new Error('Hors ligne : aucune copie locale.')}}
const runner=(ok,ko)=>new Proxy({},{get:(_,n)=>n==='withSuccessHandler'?f=>runner(f,ko):n==='withFailureHandler'?f=>runner(ok,f):arg=>api(n,arg).then(ok,ko)});
window.google={script:{run:runner()}};
