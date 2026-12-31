/* Voix naturelle — moteur : télécharge le pack, le garde sur l'appareil, fait chanter chaque mot à sa note.
   Modèle : DanielSuncost/tiny-voca-fr (Apache-2.0). Moteur : ONNX Runtime Web (MIT). */
import { tokens, pitch, hold } from './dsp.js';
const ORT='https://cdn.jsdelivr.net/npm/onnxruntime-web@1.20.1/dist/',
  FILES={model:'https://huggingface.co/DanielSuncost/tiny-voca-fr/resolve/main/onnx/model.onnx',engine:ORT+'ort-wasm-simd-threaded.wasm'},SR=24000,HOP=256;
let ort,ses,cache=new Map();
/* IndexedDB et pas Cache : le service worker de l'appli efface les autres caches à chaque mise à jour */
const db=()=>new Promise((ok,ko)=>{const r=indexedDB.open('lst-voix-pack',1);r.onupgradeneeded=()=>r.result.createObjectStore('f');r.onsuccess=()=>ok(r.result);r.onerror=()=>ko(r.error)});
async function idb(mode,fn){const d=await db();try{return await new Promise((ok,ko)=>{const t=d.transaction('f',mode),q=fn(t.objectStore('f'));t.oncomplete=()=>ok(q&&q.result);t.onerror=t.onabort=()=>ko(t.error)})}finally{d.close()}}
const got={};
async function file(k){
  let b=await idb('readonly',s=>s.get(k)).catch(()=>null);if(b)return b;
  const r=await fetch(FILES[k]);if(!r.ok)throw Error('Téléchargement refusé ('+r.status+') : '+k);
  const rd=r.body.getReader(),parts=[];let n=0;
  for(;;){const {done,value}=await rd.read();if(done)break;parts.push(value);n+=value.length;got[k]=n;postMessage({type:'dl',bytes:Object.values(got).reduce((a,c)=>a+c,0)})}
  b=await new Blob(parts).arrayBuffer();
  try{await idb('readwrite',s=>s.put(b,k))}catch(e){postMessage({type:'warn',text:'Pack non gardé sur l\'appareil : '+(e&&e.message||e)})}
  return b;
}
async function load(){
  const t0=performance.now();const [m,w]=await Promise.all([file('model'),file('engine')]);const t1=performance.now();
  postMessage({type:'start'});ort=await import(ORT+'ort.wasm.min.mjs');
  ort.env.wasm.wasmPaths=ORT;ort.env.wasm.wasmBinary=w;ort.env.wasm.numThreads=1;
  ses=await ort.InferenceSession.create(new Uint8Array(m),{executionProviders:['wasm']});
  postMessage({type:'ready',mb:(m.byteLength+w.byteLength)/1e6,modelMb:m.byteLength/1e6,dl:t1-t0,init:performance.now()-t1});
}
async function run(tk,voice,speed,shift,range){
  const n=tk.ids.length,I=(a,d)=>new ort.Tensor('int64',BigInt64Array.from(a.map(BigInt)),d),F=v=>new ort.Tensor('float32',Float32Array.of(v),[1]);
  const o=await ses.run({tokens:I(tk.ids,[1,n]),stress:I(tk.stress,[1,n]),voice:I([voice],[1]),speed:F(speed),pitch_shift:F(shift),pitch_range:F(range)});
  const at=[0];for(const d of o.durations.data)at.push(at[at.length-1]+Number(d)*HOP);
  return {x:o.audio.data,at};
}
const hz=m=>440*Math.pow(2,(m-69)/12);
/* 1er passage : hauteur plate (pitch_range = 0) → on mesure la note naturelle et les durées du mot */
async function probe(w,voice){
  const key=voice+'|'+w.toLowerCase();if(cache.has(key))return cache.get(key);
  const tk=tokens(w);if(!tk)return null;const r=await run(tk,voice,1,0,0),a=r.at;
  const p={tk,f0:pitch(r.x,a[tk.main],a[tk.main+1],SR),on:(a[tk.first]-a[1])/SR,len:(a[a.length-2]-a[1])/SR};
  if(cache.size>300)cache.clear();cache.set(key,p);return p;
}
async function sing({id,words,voice,step}){
  const t0=performance.now(),P=[];for(const w of words)P.push(await probe(w.w,voice));
  /* la voyelle tombe sur le temps ; les consonnes d'attaque passent juste avant */
  const beat=[];let t=0;for(const w of words){beat.push(t);t+=w.len*step}
  const lead=P.map(p=>p?Math.min(p.on,.14):0),out=[];
  for(let i=0;i<words.length;i++){const p=P[i];if(!p)continue;
    const start=beat[i]-lead[i],end=i+1<words.length?beat[i+1]-lead[i+1]:t,T=Math.max(.08,end-start);
    let n=words[i].n;while(hz(n)>590)n-=12;
    const target=hz(n),speed=Math.min(2.5,Math.max(.6,p.len/T)),shift=p.f0?Math.log(target/p.f0):0;
    const r=await run(p.tk,voice,speed,shift,0),a=r.at,m=p.tk.main,s0=a[1],e0=a[a.length-2],pre=(a[p.tk.first]-s0)/SR;
    const real=pitch(r.x,a[m],a[m+1],SR);let x=r.x.slice(s0,e0);
    x=hold(x,a[m]-s0,a[m+1]-s0,Math.round(T*SR)-x.length,SR/(real||target));
    const max=Math.round((T+.03)*SR);if(x.length>max)x=x.slice(0,max); /* pas de chevauchement avec le mot suivant */
    let e=0,c=0;for(let k=a[m];k<a[m+1];k++){e+=r.x[k]*r.x[k];c++}const g=Math.min(4,.16/Math.sqrt(e/Math.max(1,c)+1e-9)),fi=48,fo=Math.min(x.length>>1,Math.round(.03*SR));
    let pk=0;for(let k=0;k<x.length;k++)pk=Math.max(pk,Math.abs(x[k]));const gg=Math.min(g,.9/(pk+1e-9));
    for(let k=0;k<x.length;k++)x[k]*=gg*Math.min(1,k/fi)*Math.min(1,(x.length-k)/fo);
    out.push({x,at:beat[i]-Math.min(pre,.2),w:words[i].w,ipa:p.tk.ipa,cents:real?Math.round(1200*Math.log2(real/target)):null});
    postMessage({type:'word',id,i:i+1,n:words.length})}
  postMessage({type:'sung',id,out,dur:t,ms:performance.now()-t0},out.map(o=>o.x.buffer));
}
async function speak({id,words,voice}){ /* voix parlée : la phrase entière, intonation naturelle du modèle */
  const t0=performance.now(),ids=[1],stress=[0];
  words.forEach((w,i)=>{const k=tokens(w.w);if(!k)return;if(ids.length>1){ids.push(3);stress.push(0)}ids.push(...k.ids.slice(1,-1));stress.push(...k.stress.slice(1,-1))});
  ids.push(6,2);stress.push(0,0); /* point final */
  const r=await run({ids,stress},voice,1,0,1),x=r.x.slice();let pk=0;for(const v of x)pk=Math.max(pk,Math.abs(v));if(pk>.9)for(let k=0;k<x.length;k++)x[k]*=.9/pk;
  postMessage({type:'sung',id,out:[{x,at:0}],dur:x.length/SR,ms:performance.now()-t0,spoken:true},[x.buffer]);
}
let q=Promise.resolve();
onmessage=({data:d})=>{q=q.then(async()=>{try{
  if(d.type==='load')await load();else if(d.type==='sing')await sing(d);else if(d.type==='speak')await speak(d);
  else if(d.type==='has')postMessage({type:'has',yes:(await idb('readonly',s=>s.count()).catch(()=>0))>=2});
  else if(d.type==='del'){await idb('readwrite',s=>s.clear());postMessage({type:'deleted'})}
}catch(e){postMessage({type:'error',id:d.id,text:String(e&&e.message||e)})}})};
