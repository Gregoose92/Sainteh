'use strict';
/* ============================================================
   VOIX CHANTÉE — portage de l'instrument VOIX du Saint Teh (téléphone)
   Une phrase = des mots, chacun avec une note (midi) et une durée en pas.
   Rendu hors-ligne (OfflineAudioContext) en buffer audio : synthèse par formants
   (source onde/souffle → 4 filtres « bouche » ; consonnes = bruit filtré ou coupures).
   Mêmes règles de prononciation et mêmes voix que sur le téléphone.
   ============================================================ */
const VXV={ /* f : décalage des formants (taille de la « bouche »), c : note centrale pour 🎲, w : forme d'onde */
  robot:{n:'🤖 Robot',f:1,c:55,w:'square',air:.05,det:0},
  diva:{n:'💃 Diva',f:1.17,c:67,w:'sawtooth',air:.12,det:0},
  bary:{n:'🎩 Baryton',f:.86,c:48,w:'sawtooth',air:.08,det:0},
  enfant:{n:'🧒 Enfant',f:1.32,c:69,w:'sawtooth',air:.1,det:0},
  chuch:{n:'🤫 Chuchoté',f:1.05,c:60,w:'',air:1,det:0},
  choeur:{n:'👥 Chœur',f:1.05,c:57,w:'sawtooth',air:.1,det:14}};
/* formants F1 F2 F3 F4 (Hz, voix moyenne) ; v=voisé ; k=type */
const VXP={
  a:{F:[730,1150,2500,3500]},e:{F:[480,1450,2450,3400]},E:{F:[560,1800,2550,3500]},é:{F:[400,2150,2700,3500]},
  i:{F:[290,2300,3000,3700]},o:{F:[420,820,2450,3400]},u:{F:[310,760,2300,3300]},y:{F:[290,1850,2300,3300]},ø:{F:[400,1550,2400,3400]},
  A:{F:[660,1000,2500,3400],nas:1},O:{F:[460,780,2400,3300],nas:1},I:{F:[600,1500,2500,3400],nas:1},
  m:{F:[280,1100,2400,3300],k:'n'},n:{F:[280,1500,2550,3400],k:'n'},ɲ:{F:[280,1900,2600,3400],k:'n'},
  l:{F:[360,1300,2700,3500],k:'l'},r:{F:[500,1300,2400,3400],k:'r'},w:{F:[300,750,2300,3300],k:'l'},j:{F:[280,2250,2950,3600],k:'l'},
  s:{k:'f',nf:6500,nq:1.6},z:{k:'f',nf:6200,nq:1.6,v:1},S:{k:'f',nf:3000,nq:1.5},Z:{k:'f',nf:2900,nq:1.5,v:1},f:{k:'f',nf:2200,nq:.6},v:{k:'f',nf:2000,nq:.6,v:1},
  p:{k:'p',nf:900},b:{k:'p',nf:800,v:1},t:{k:'p',nf:4200},d:{k:'p',nf:3800,v:1},k:{k:'p',nf:2000},g:{k:'p',nf:1900,v:1}};
function vxVowel(p){var x=VXP[p];return !!(x&&x.F&&!x.k)}
/* texte → sons (règles simplifiées du français). Majuscules internes : E=è, A=an, O=on, I=in, S=ch, Z=j */
function vxG2P(w0){
  var w=w0.toLowerCase().replace(/[’']/g,'').replace(/[^a-zàâäçéèêëîïôöùûüÿœæ]/g,'');if(!w)return [];
  w=w.replace(/cœu/g,'keu').replace(/œu/g,'eu').replace(/œ/g,'eu').replace(/æ/g,'é');
  var EX={ville:'vil',mille:'mil',tranquille:'trankil',les:'lE',des:'dE',mes:'mE',tes:'tE',ses:'sE',ces:'sE',est:'E',et:'é',oui:'wi',femme:'fam',monsieur:'møsjø',second:'søgO',yeux:'jø',eux:'ø',fils:'fis'};
  if(EX[w])return EX[w].split('').map(function(c){return c==='ø'?'ø':c});
  var V='aeiouyàâäéèêëîïôöùûüÿ',out=[],i=0,L=w.length;
  function at(k){return w.charAt(k)}function isV(c){return !!c&&V.indexOf(c)>=0}
  function nasal(k){var c=at(k),d=at(k+1);return (c==='n'||c==='m')&&!isV(d)&&d!=='n'&&d!=='m'&&!(c==='m'&&d==='m')}
  /* consonnes finales muettes */
  var end=L;if(L>2&&'stdxzp'.indexOf(at(L-1))>=0&&!(at(L-1)==='s'&&L<=2)){end=L-1;if(at(end-1)==='s'||at(end-1)==='t'&&at(L-1)==='s')end--}
  if(end>2&&at(end-1)==='e'&&(!isV(at(end-2))||'éiuy'.indexOf(at(end-2))>=0))end--; /* e muet final (aussi après qu / gu) */
  if(L>3&&w.slice(-3)==='ent'&&!isV(at(L-4))&&isV(at(L-5)))end=L-3; /* ils chantent */
  while(i<end){var c=at(i),n2=w.substr(i,2),n3=w.substr(i,3),n4=w.substr(i,4);
    if(n4==='tion'&&i>0){out.push(at(i-1)==='s'?'t':'s','j','O');i+=4;continue}
    if(n3==='eau'){out.push('o');i+=3;continue}
    if(n3==='ain'||n3==='ein'){if(nasal(i+2)){out.push('I');i+=3;continue}out.push('E');i+=2;continue}
    if(n3==='oin'&&nasal(i+2)){out.push('w','I');i+=3;continue}
    if(n3==='ill'&&i>0&&isV(at(i-1))){out.push('j');i+=3;continue}
    if(n3==='ill'){out.push('i','j');i+=3;continue}
    if(n3==='qu'+at(i+2)&&false){}
    if(n2==='au'){out.push('o');i+=2;continue}
    if(n2==='ou'||n2==='où'||n2==='oû'){out.push('u');i+=2;continue}
    if(n2==='oi'||n2==='oî'){out.push('w','a');i+=2;continue}
    if(n2==='ai'||n2==='ei'||n2==='aî'){out.push('E');i+=2;continue}
    if(n3==='oeu'){out.push('ø');i+=3;continue}
    if(n2==='eu'||n2==='oe'){out.push('ø');i+=2;continue}
    if((c==='a'||c==='e')&&nasal(i+1)){out.push('A');i+=2;continue}
    if(c==='o'&&nasal(i+1)){out.push('O');i+=2;continue}
    if((c==='i'||c==='y'||c==='u')&&nasal(i+1)){out.push('I');i+=2;continue}
    if(n2==='er'&&i+2>=end&&end===L){out.push('é');i+=2;continue}
    if(n2==='ez'&&i+2>=L){out.push('é');i+=2;continue}
    if(n2==='et'&&i+2>=L){out.push('E');i+=2;continue}
    if(n2==='ch'){out.push('S');i+=2;continue}
    if(n2==='ph'){out.push('f');i+=2;continue}
    if(n2==='gn'){out.push('ɲ');i+=2;continue}
    if(n2==='qu'){out.push('k');i+=2;continue}
    if(n2==='th'){out.push('t');i+=2;continue}
    if(n2==='gu'&&'eiéèêy'.indexOf(at(i+2))>=0){out.push('g');i+=2;continue}
    if(c==='c'){out.push('eiéèêy'.indexOf(at(i+1))>=0?'s':'k');i+=at(i+1)==='c'?2:1;continue}
    if(c==='ç'){out.push('s');i++;continue}
    if(c==='g'){out.push('eiéèêy'.indexOf(at(i+1))>=0?'Z':'g');i+=at(i+1)==='g'?2:1;continue}
    if(c==='j'){out.push('Z');i++;continue}
    if(c==='x'){out.push('k','s');i++;continue}
    if(c==='h'){i++;continue}
    if(c==='s'){if(at(i+1)==='s'){out.push('s');i+=2;continue}out.push(i>0&&isV(at(i-1))&&isV(at(i+1))?'z':'s');i++;continue}
    if(c==='y'){out.push(isV(at(i+1))?'j':'i');i++;continue}
    if('aàâä'.indexOf(c)>=0){out.push('a');i++;continue}
    if(c==='é'){out.push('é');i++;continue}
    if('èêë'.indexOf(c)>=0){out.push('E');i++;continue}
    if(c==='e'){/* e devant deux consonnes ou consonne finale prononcée : è */var a=at(i+1),b2=at(i+2);out.push(a&&!isV(a)&&(b2&&!isV(b2)&&b2!=='r'&&b2!=='l'||i+2>=end&&'rlcf'.indexOf(a)>=0)?'E':'e');i++;continue}
    if('iîï'.indexOf(c)>=0){out.push(isV(at(i+1))&&i+1<end&&i>0?'j':'i');i++;continue}
    if('oôö'.indexOf(c)>=0){out.push('o');i++;continue}
    if('uùûü'.indexOf(c)>=0){out.push(isV(at(i+1))&&i+1<end&&at(i+1)!=='e'?'w':'y');i++;continue}
    if(VXP[c]){if(out[out.length-1]!==c)out.push(c);i+=at(i+1)===c?2:1;continue}
    i++}
  if(!out.some(vxVowel))out.push('e');return out}

const VX_DEF = { vxtr: 0.5, vxvib: 0.35, vxgl: 0.25, vxair: 0.15, vxspd: 0.5, vxdly: 0.15, vxrev: 0.3, vxvol: 0.75 };
const VX_BASE = { robot: 55, diva: 67, bary: 45, enfant: 70, chuch: 58, choeur: 52 };
let _vxNoise = null;
function vxWordOff(oc, dest, noise, voice, P, mode, wd, t, T, m, m0, last) {
  const vc = VXV[voice] || VXV.robot, ph = vxG2P(wd.w); if (!ph.length) return;
  const sp = 0.6 + P.vxspd * 0.9, fs = vc.f, G2 = (v) => { const g = oc.createGain(); g.gain.value = v; return g; };
  let cd = ph.map((p) => { const x = VXP[p] || {}; return vxVowel(p) ? 0 : (x.k === 'p' ? 0.07 : x.k === 'f' ? 0.09 : 0.065) / sp; });
  let ct = cd.reduce((a, b) => a + b, 0); const nv = ph.filter(vxVowel).length || 1;
  if (m == null) T = Math.max(T * 0.4, Math.min(T, ct + nv * 0.15 / sp));
  if (ct > T * 0.45) { const k2 = T * 0.45 / ct; cd = cd.map((x) => x * k2); ct = T * 0.45; }
  const vd = (T - ct) / nv, tr = Math.round((P.vxtr - 0.5) * 24), hzOf = (mm) => 440 * Math.pow(2, (mm + tr - 69) / 12);
  const hz = m == null ? hzOf(VX_BASE[voice] || 55) : hzOf(m);
  const out = G2(0), voi = G2(0), air = G2(0), fric = oc.createBiquadFilter(), fg = G2(0), stopT = t + T + 0.4, F = [], FG = [];
  fric.type = 'bandpass'; out.connect(dest);
  if (vc.w) {
    const nsrc = vc.det ? 3 : 1;
    for (let q = 0; q < nsrc; q++) {
      const o = oc.createOscillator(); o.type = vc.w; o.detune.value = (q - 1) * vc.det + (vc.det ? Math.random() * 6 : 0);
      if (m == null) { o.frequency.setValueAtTime(hz * 1.12, t); o.frequency.linearRampToValueAtTime(last ? hz * (wd.w.indexOf('?') >= 0 ? 1.35 : 0.82) : hz * 0.97, t + T); }
      else { o.frequency.setValueAtTime(m0 != null && P.vxgl > 0.02 ? hzOf(m0) : hz, t); o.frequency.setTargetAtTime(hz, t, 0.005 + P.vxgl * 0.09); }
      const lf = oc.createOscillator(), lg = G2(0); lf.frequency.value = 5.2 + q * 0.3; lf.connect(lg); lg.connect(o.detune);
      lg.gain.setValueAtTime(0, t); lg.gain.linearRampToValueAtTime(P.vxvib * 45 * (voice === 'robot' ? 0.3 : 1), t + Math.min(0.35, T * 0.6));
      const og = G2(1 / nsrc); o.connect(og); og.connect(voi); o.start(t); o.stop(stopT); lf.start(t); lf.stop(stopT);
    }
  }
  const nz = oc.createBufferSource(); nz.buffer = noise; nz.loop = true; nz.connect(fric); nz.connect(air); fric.connect(fg); fg.connect(out); nz.start(t, Math.random()); nz.stop(stopT);
  air.gain.value = Math.min(1, vc.air + P.vxair * 0.5) * (vc.w ? 0.35 : 1.6);
  for (let j = 0; j < 4; j++) { const bp = oc.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = [7, 10, 13, 14][j]; const g = G2([1, 0.7, 0.35, 0.18][j]); voi.connect(bp); air.connect(bp); bp.connect(g); g.connect(out); F.push(bp); FG.push(g); }
  let tt = t; const peak = 0.9; out.gain.setValueAtTime(0, t);
  ph.forEach((p, idx) => {
    const x = VXP[p] || {}, d = vxVowel(p) ? vd : cd[idx], tau = Math.min(0.025, d / 3), Fs = x.F;
    if (x.k === 'f') { fric.frequency.setTargetAtTime(x.nf * (0.85 + fs * 0.15), tt, 0.005); fric.Q.setTargetAtTime(x.nq, tt, 0.005); fg.gain.setTargetAtTime(0.55, tt, 0.008); fg.gain.setTargetAtTime(0, tt + d * 0.85, 0.01); voi.gain.setTargetAtTime(x.v ? 0.35 : 0, tt, 0.01); out.gain.setTargetAtTime(peak * 0.8, tt, 0.01); }
    else if (x.k === 'p') { voi.gain.setTargetAtTime(x.v ? 0.15 : 0, tt, 0.004); out.gain.setTargetAtTime(x.v ? 0.25 : 0, tt, 0.004); fric.frequency.setValueAtTime(x.nf, tt + d * 0.6); fric.Q.setValueAtTime(0.8, tt + d * 0.6); fg.gain.setValueAtTime(0, tt + d * 0.6); fg.gain.linearRampToValueAtTime(0.9, tt + d * 0.65); fg.gain.setTargetAtTime(0, tt + d * 0.7, 0.012); out.gain.setTargetAtTime(peak, tt + d * 0.62, 0.006); }
    else { voi.gain.setTargetAtTime(1, tt, 0.01); fg.gain.setTargetAtTime(x.k === 'r' ? 0.18 : 0, tt, 0.01); if (x.k === 'r') { fric.frequency.setTargetAtTime(1800, tt, 0.005); fric.Q.setTargetAtTime(1, tt, 0.005); } out.gain.setTargetAtTime(x.k === 'n' ? peak * 0.55 : x.k === 'l' ? peak * 0.75 : peak, tt, 0.012); }
    if (Fs) for (let j2 = 0; j2 < 4; j2++) { F[j2].frequency.setTargetAtTime(Fs[j2] * fs, tt, tau); FG[j2].gain.setTargetAtTime([1, 0.7, 0.35, 0.18][j2] * (x.nas && j2 > 0 ? 0.55 : 1) * (x.k === 'n' && j2 > 0 ? 0.3 : 1), tt, tau); }
    tt += d;
  });
  out.gain.setTargetAtTime(0, t + T - 0.02, m == null ? 0.02 : 0.035);
}
/* rend une phrase complète (vox = {words, voice, mode}, P = potards vx*) → AudioBuffer stéréo */
async function renderVoice(vox, P0, bpm, sr = 44100) {
  const P = { ...VX_DEF, ...(P0 || {}) }, d = 60 / bpm / 4, words = (vox && vox.words) || [];
  const total = words.reduce((a, w) => a + w.len, 0), len = Math.max(d, total * d), tail = 2.5;
  const oc = new OfflineAudioContext(2, Math.ceil((len + tail) * sr), sr);
  if (!_vxNoise || _vxNoise.sampleRate !== sr) { _vxNoise = new AudioBuffer({ numberOfChannels: 1, length: sr * 2, sampleRate: sr }); const nd = _vxNoise.getChannelData(0); for (let i = 0; i < nd.length; i++) nd[i] = Math.random() * 2 - 1; }
  const bus = oc.createGain(); bus.gain.value = P.vxvol * 1.1;
  fxOut(oc, bus, P.vxdly * 0.8, P.vxrev * 0.9, bpm);
  const chant = (vox.mode || 'chant') === 'chant';
  let t = 0;
  words.forEach((w, i) => { vxWordOff(oc, bus, _vxNoise, vox.voice || 'robot', P, vox.mode, w, t, w.len * d, chant ? w.n : null, chant && i > 0 ? words[i - 1].n : null, i === words.length - 1); t += w.len * d; });
  return await oc.startRendering();
}
/* nettoie une phrase venue d'un fichier ou du téléphone */
function vxClean(j) {
  if (!j || typeof j !== 'object') return null;
  const words = (Array.isArray(j.words) ? j.words : []).slice(0, 32).map((w) => ({ w: String(w.w || '').slice(0, 30), n: clamp(w.n | 0 || 60, 36, 84), len: clamp(w.len | 0 || 2, 1, 16) })).filter((w) => w.w);
  return words.length ? { words, voice: VXV[j.voice] ? j.voice : 'robot', mode: j.mode === 'parle' ? 'parle' : 'chant', txt: String(j.txt || '').slice(0, 400) } : null;
}
const vxPick = (P) => { const o = {}; Object.keys(VX_DEF).forEach((k) => { const v = +(P && P[k]); if (v >= 0 && v <= 1) o[k] = v; }); return o; };
