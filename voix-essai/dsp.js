/* Voix naturelle — outils purs (sans réseau ni audio) : texte → jetons du modèle, mesure de note, tenue de voyelle */
import { vxG2P } from './g2p.js';
const PHONES=['p','b','t','d','k','ɡ','f','v','s','z','ʃ','ʒ','m','n','ɲ','ŋ','l','ʁ','j','w','i','e','ɛ','a','ɔ','o','u','y','ø','œ','ə','ɑ̃','ɔ̃','ɛ̃','œ̃'];
const FIRST=17, BOS=1, EOS=2; /* ordre des symboles de onnx/model.json */
const isV=i=>i>=FIRST+20;
/* sons de l'appli → sons du modèle */
const MAP={g:'ɡ',S:'ʃ',Z:'ʒ',r:'ʁ',E:'ɛ','é':'e',e:'ə',A:'ɑ̃',O:'ɔ̃',I:'ɛ̃'};
export function tokens(word){
  const ph=vxG2P(word);if(!ph.length)return null;
  const out=ph.map((p,i)=>{let q=MAP[p]||p;const n=ph[i+1],closed=n!==undefined&&i===ph.length-2&&!'aeEéiouyøAOI'.includes(n); /* syllabe finale fermée */
    if(p==='o'&&closed&&n!=='z')q='ɔ';if(p==='ø'&&closed&&n!=='z')q='œ';return q}).filter(q=>PHONES.includes(q));
  const ids=[BOS,...out.map(q=>FIRST+PHONES.indexOf(q)),EOS],stress=ids.map(()=>0);
  let s=-1;ids.forEach((x,i)=>{if(isV(x)&&PHONES[x-FIRST]!=='ə')s=i});if(s<0)ids.forEach((x,i)=>{if(isV(x))s=i});
  if(s<0)return null;stress[s]=1; /* accent du français : dernière voyelle pleine */
  return {ids,stress,main:s,first:ids.findIndex(isV),ipa:out.join('')};
}
/* fréquence d'une voyelle tenue (autocorrélation normalisée) */
export function pitch(x,a,b,sr){
  const L=b-a,cut=Math.floor(L*.2);a+=cut;b-=cut;const lo=Math.floor(sr/900),hi=Math.min(Math.floor(sr/50),Math.floor((b-a)*.6)),r=new Float32Array(hi+2);let best=0;
  for(let l=lo;l<=hi;l++){let s=0,p=0,q=0;for(let i=a;i+l<b;i++){s+=x[i]*x[i+l];p+=x[i]*x[i];q+=x[i+l]*x[i+l]}r[l]=s/Math.sqrt(p*q+1e-12);if(r[l]>best)best=r[l]}
  if(best<.3)return 0;
  for(let l=lo+1;l<hi;l++)if(r[l]>=best*.93&&r[l]>=r[l-1]&&r[l]>=r[l+1]){const d=r[l-1]-2*r[l]+r[l+1];return sr/(l+(d?(r[l-1]-r[l+1])/(2*d):0))}
  return 0;
}
/* allonge x de `add` échantillons en répétant le milieu de la voyelle [a,b], par périodes entières, avec fondu */
export function hold(x,a,b,add,period){
  if(add<period)return x;
  const s=Math.round(a+(b-a)*.3),room=b-(b-a)*.12-s,fade=Math.round(period);
  const n=Math.max(1,Math.floor((room-fade)/period)),step=Math.round(n*period);if(room<fade+period)return x;
  const times=Math.max(1,Math.round(add/step)),out=new Float32Array(x.length+times*step);
  out.set(x.subarray(0,s+step),0);let w=s+step;
  for(let k=0;k<times;k++){ /* on revient à s : x[s+i] prolonge x[s+step+i] */
    const last=k===times-1,src=last?x.subarray(s):x.subarray(s,s+step);
    for(let i=0;i<src.length;i++){const g=i<fade?i/fade:1;out[w+i]=src[i]*g+(g<1?(x[s+step+i]||0)*(1-g):0)}
    w+=last?0:step}
  return out;
}
