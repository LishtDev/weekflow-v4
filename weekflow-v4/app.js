if('serviceWorker' in navigator)navigator.serviceWorker.register('sw.js');
el('connect').onclick=connect;if(!store.get('wf-url'))connect();
addEventListener('online',()=>flush().then(()=>{load();loadChapters()}));
addEventListener('keydown',e=>{if(e.key==='Escape'){closeForm();closeCat()}if(e.key==='Enter'&&e.target.matches('.event'))e.target.click()});
new MutationObserver(()=>document.querySelectorAll('.event').forEach(x=>{x.tabIndex=0;x.setAttribute('role','button')})).observe(el('weekGrid'),{childList:true});

// Alarmes
let ctx,ringing,current;
function beep(){ctx??=new AudioContext();ctx.resume();const o=ctx.createOscillator();o.connect(ctx.destination);o.start();o.stop(ctx.currentTime+.4)}
function stopRing(){clearInterval(ringing?.timer);ringing?.audio?.pause();ringing=null}
async function ring(){stopRing();const r=ringing={};const f=await caches.match('ringtone');if(ringing!==r)return;
 if(f){r.audio=new Audio(URL.createObjectURL(await f.blob()));r.audio.loop=true;r.audio.play().catch(beep)}else{beep();r.timer=setInterval(beep,1000)}
 setTimeout(()=>{if(ringing===r)stopRing()},60000)}
async function alarm(a){current=a;el('alarmText').textContent=a.title+' à '+a.startTime;el('alarm').classList.remove('hidden');el('alarm').scrollIntoView();ring();
 if(window.Notification?.permission==='granted')(await navigator.serviceWorker.ready).showNotification('WeekFlow',{body:el('alarmText').textContent,tag:a.id})}
el('enable').onclick=async()=>{beep();const p=window.Notification?await Notification.requestPermission():'denied';notify(p==='granted'?'Alarmes et notifications activées':'Son activé, notifications refusées ou indisponibles')};
el('test').onclick=()=>alarm({id:'test',title:'Test',startTime:'maintenant'});
el('tone').onchange=async e=>{const f=e.target.files[0];if(!f||!f.type.startsWith('audio/')||f.size>5e6)return notify('Fichier audio de 5 Mo maximum');await(await caches.open('wf-user')).put('ringtone',new Response(f));notify('Sonnerie enregistrée')};
el('alarm').onclick=e=>{const m=e.target.dataset.snooze;if(m===undefined)return;stopRing();el('alarm').classList.add('hidden');if(+m)store.set('wf-snooze',[...store.get('wf-snooze',[]),{at:Date.now()+m*60000,a:current}])};
let upcoming=[];
async function refresh(){try{const w=await Promise.all([0,7].map(n=>api('getWeekData',iso(addDays(monday(new Date()),n)))));upcoming=w.flatMap(x=>x.activities||[])}catch(e){}}
function tick(){const now=Date.now(),fired=store.get('wf-fired',[]);
 for(const a of upcoming){const start=new Date(a.date+'T'+a.startTime).getTime(),key=[a.id,a.date,a.startTime,a.reminderMinutes].join();
  if(+a.reminderMinutes&&a.status==='planned'&&now>=start-a.reminderMinutes*60000&&now<start+60000&&!fired.includes(key)){store.set('wf-fired',[...fired,key].slice(-200));alarm(a);return}}
 const z=store.get('wf-snooze',[]),i=z.findIndex(x=>x.at<=now);if(i>=0){const[x]=z.splice(i,1);store.set('wf-snooze',z);alarm(x.a)}}
refresh();setInterval(refresh,300000);setInterval(tick,15000);el('form').addEventListener('submit',()=>setTimeout(refresh,5000));

// Apprentissage
const STEPS=[1,3,7,14,30];let chapters=[];
const due=(c,n)=>iso(addDays(new Date(c.learnedOn+'T12:00'),n));
function draw(){const today=iso(new Date());let late=0,done=0,mins=0;
 el('chapters').innerHTML=chapters.sort((a,b)=>a.subject.localeCompare(b.subject)).map(c=>{const next=STEPS.find(n=>!c.done.includes(n));done+=c.done.length;mins+=c.minutes;const d=next&&due(c,next),now=d&&d<=today;if(now)late++;
  return `<div class="chapter-item"><div class="chapter-info"><b>${safe(c.subject)}</b> : ${safe(c.name)}<br><span class="muted">${next?`J+${next} le ${d}${now?' (à réviser)':''}`:'Cycle terminé'}, ${c.done.length}/5, ${c.minutes} min</span></div><div class="chapter-actions">${now?`<button class="primary" data-ok="${safe(c.id)}">Révisé</button>`:''}<button class="secondary" data-edit="${safe(c.id)}">Renommer</button><button class="secondary" data-del="${safe(c.id)}">Supprimer</button></div></div>`}).join('')||'<p class="muted learning-empty">Ajoute ton premier chapitre pour commencer ton suivi.</p>';
 el('learnStats').textContent=`${chapters.length} chapitres, ${late} à réviser, ${done}/${chapters.length*5} révisions faites, ${mins} min de travail`;
 el('subjects').innerHTML=[...new Set(chapters.map(c=>c.subject))].map(s=>`<option value="${safe(s)}">`).join('');
 const sel=el('pomoChapter').value;el('pomoChapter').innerHTML=chapters.map(c=>`<option value="${safe(c.id)}">${safe(c.name)}</option>`).join('');if(sel)el('pomoChapter').value=sel}
async function loadChapters(){try{chapters=await api('getChapters');draw()}catch(e){notify(e.message)}}
async function persist(fn,arg){draw();store.set('wf-getChapters',chapters);try{await api(fn,arg)}catch(e){notify(e.message);loadChapters()}}
el('chapterForm').onsubmit=e=>{e.preventDefault();const c={id:crypto.randomUUID(),subject:el('subject').value.trim(),name:el('chapter').value.trim(),learnedOn:el('learned').value,done:[],minutes:0};chapters.push(c);e.target.reset();persist('saveChapter',c)};
el('chapters').onclick=e=>{const d=e.target.dataset,c=chapters.find(c=>c.id===(d.ok||d.edit||d.del));if(!c)return;
 if(d.ok){c.done.push(STEPS.find(n=>!c.done.includes(n)));persist('saveChapter',c)}
 else if(d.edit){const s=prompt('Matière',c.subject),n=s&&prompt('Chapitre',c.name);if(n){c.subject=s;c.name=n;persist('saveChapter',c)}}
 else if(confirm('Supprimer ce chapitre ?')){chapters=chapters.filter(x=>x!==c);persist('deleteChapter',c.id)}};
let pomo;
el('pomo').onclick=()=>{if(pomo){clearInterval(pomo);pomo=null;el('pomo').textContent='Démarrer';return}
 let work=true,mins=+el('work').value||25,end=Date.now()+mins*60000;const id=el('pomoChapter').value;el('pomo').textContent='Arrêter';beep();
 pomo=setInterval(()=>{const s=Math.max(0,Math.ceil((end-Date.now())/1000));el('clock').textContent=(work?'Travail ':'Pause ')+Math.floor(s/60)+':'+String(s%60).padStart(2,'0');if(s)return;beep();
  const c=chapters.find(c=>c.id===id);if(work&&c){c.minutes+=mins;persist('saveChapter',c)}work=!work;mins=+el(work?'work':'pause').value||5;end=Date.now()+mins*60000},500)};
el('learned').value=iso(new Date());loadChapters();
