'use strict';
/* ============================================================
   BASSLINES — le 303 du Saint Teh dans la timeline
   Un clip "bass" contient un motif de pas (pas d'audio) :
     pas = { g: 0 silence | 1 note | 2 liaison, n: 0..11, o: octave −1..2, a: accent, s: slide }
   Il est rendu hors-ligne (OfflineAudioContext) en buffer audio à chaque modification,
   puis joué par le moteur comme n'importe quel clip. Le rendu est mis en cache.
   ============================================================ */
const NOTE_FR = ['Do', 'Do#', 'Ré', 'Ré#', 'Mi', 'Fa', 'Fa#', 'Sol', 'Sol#', 'La', 'La#', 'Si'];
const NOTE_EN = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const SCALES = { min: [0, 2, 3, 5, 7, 8, 10], phr: [0, 1, 3, 5, 7, 8, 10], dor: [0, 2, 3, 5, 7, 9, 10], maj: [0, 2, 4, 5, 7, 9, 11], pmin: [0, 3, 5, 7, 10] };
const St = (g, n, o, a, s) => ({ g, n, o: o || 0, a: !!a, s: !!s });

/* ---------- réglages du son (mêmes courbes que le Saint Teh) ---------- */
const cutHz = (v) => 60 * Math.pow(2, v * 6.5);
const decS = (v) => 0.1 + v * 1.9;
const atkS = (v) => 0.003 + v * v * 0.25;
const relTau = (v) => 0.005 + v * v * 0.4;
const SYNTH_DEF = { wave: 'sawtooth', ftype: 'lowpass', lfoT: 'cut', tuneK: 0.5, cutoff: 0.42, res: 0.7, env: 0.6, decay: 0.35, accent: 0.7, att: 0, adec: 0.62, rel: 0.09, drive: 0.25, sub: 0, lfoRate: 0.4, lfoDepth: 0, dly: 0, rev: 0, vol: 0.8, pump: 0, pumpr: 0.45 };
const BKNOBS = [
  ['cutoff', 'Cutoff', (v) => Math.round(cutHz(v)) + ' Hz'], ['res', 'Réso', pct], ['env', 'Env Mod', pct],
  ['decay', 'Decay', (v) => Math.round(decS(v) * 1000) + ' ms'], ['accent', 'Accent', pct], ['drive', 'Disto', pct],
  ['sub', 'Sub', pct], ['adec', 'Tenue', pct], ['vol', 'Volume', pct],
];
function pct(v) { return Math.round(v * 100) + ' %'; }

/* ---------- les 14 styles : son + générateur ---------- */
const BSTYLES = [
  ['acid', 'Acid 303', { wave: 'sawtooth', cutoff: 0.4, res: 0.78, env: 0.66, decay: 0.33, accent: 0.75, drive: 0.3 }],
  ['min', 'Minimale', { wave: 'sawtooth', cutoff: 0.32, res: 0.45, env: 0.38, decay: 0.2, drive: 0.12 }],
  ['micro', 'Micro', { wave: 'square', cutoff: 0.38, res: 0.5, env: 0.5, decay: 0.15, drive: 0.15 }],
  ['offbeat', 'Techno contretemps', { wave: 'sawtooth', cutoff: 0.36, res: 0.32, env: 0.42, decay: 0.24, drive: 0.25, sub: 0.35 }],
  ['rolling', 'Rolling (trance, psy)', { wave: 'sawtooth', cutoff: 0.45, res: 0.45, env: 0.5, decay: 0.16, drive: 0.2 }],
  ['house', 'House (octaves)', { wave: 'square', cutoff: 0.5, res: 0.22, env: 0.3, decay: 0.4, sub: 0.25, drive: 0.1 }],
  ['disco', 'Disco', { wave: 'sawtooth', cutoff: 0.55, res: 0.25, env: 0.35, decay: 0.3, drive: 0.1 }],
  ['dnb', 'Drum and bass', { wave: 'sawtooth', cutoff: 0.34, res: 0.2, env: 0.22, decay: 0.6, drive: 0.55, sub: 0.7, adec: 0.85 }],
  ['dubstep', 'Dubstep', { wave: 'square', cutoff: 0.3, res: 0.5, env: 0.62, decay: 0.8, drive: 0.6, sub: 0.6, adec: 0.85 }],
  ['hiphop', 'Hip-hop / trap 808', { wave: 'triangle', cutoff: 0.9, res: 0.1, env: 0.05, decay: 0.5, drive: 0.35, sub: 0.6, adec: 0.95, rel: 0.35 }],
  ['funk', 'Funk', { wave: 'square', cutoff: 0.5, res: 0.36, env: 0.55, decay: 0.2, drive: 0.15 }],
  ['electro', 'Electro', { wave: 'sawtooth', cutoff: 0.45, res: 0.6, env: 0.6, decay: 0.25, drive: 0.4 }],
  ['dub', 'Dub / reggae', { wave: 'triangle', cutoff: 0.42, res: 0.1, env: 0.1, decay: 0.5, sub: 0.6, adec: 0.9, rel: 0.25 }],
  ['rock', 'Rock / punk', { wave: 'sawtooth', cutoff: 0.6, res: 0.2, env: 0.25, decay: 0.3, drive: 0.55 }],
];
const styleName = (id) => (BSTYLES.find((s) => s[0] === id) || [0, id])[1];

/* générateurs (portés du Saint Teh) — g = {style, root, scale, dens, acc, sld, oct} */
function genStep(g, first) {
  const sc = SCALES[g.scale], r = Math.random;
  const st = St((first || r() * 100 < g.dens) ? 1 : 0, 0, 0);
  const deg = r() < 0.4 ? 0 : sc[Math.floor(r() * sc.length)];
  st.n = (g.root + deg) % 12;
  if (r() * 100 < g.oct) st.o = r() < 0.6 ? 1 : -1;
  st.a = st.g === 1 && r() * 100 < g.acc;
  return st;
}
function fixLinks(p, sld) {
  const L = p.length;
  for (let i = 0; i < L; i++) {
    const st = p[i], nx = p[(i + 1) % L], pv = p[(i + L - 1) % L];
    st.s = st.g === 1 && nx.g === 1 && Math.random() * 100 < sld;
    if (st.g === 0 && i > 0 && pv.g === 1 && !pv.s && Math.random() < 0.15) { st.g = 2; st.n = pv.n; st.o = pv.o; }
  }
}
function bMin(g) {
  const a = [], r = Math.random, d = g.dens / 100, sc = SCALES[g.scale];
  const nt = (deg, oc) => St(1, (g.root + deg) % 12, oc || 0);
  for (let i = 0; i < 16; i++) a.push(St(0, g.root, 0));
  [2, 6, 10, 14].forEach((p) => { if (r() < 0.45 + d * 0.5) a[p] = nt(0, r() * 100 < g.oct * 0.5 ? -1 : 0); });
  const extra = [3, 7, 11, 15, 13, 9, 5, 1], ne = Math.round(r() * d * 3);
  for (let k = 0; k < ne; k++) { const p = extra[Math.floor(r() * extra.length)]; a[p] = nt(r() < 0.65 ? 0 : (r() < 0.5 ? 7 : sc[Math.floor(r() * sc.length)]), r() * 100 < g.oct ? (r() < 0.5 ? 1 : -1) : 0); }
  if (a.filter((x) => x.g).length < 2) { a[2] = nt(0); a[10] = nt(0); }
  a.forEach((x) => { if (x.g && r() * 100 < g.acc * 0.5) x.a = true; });
  return a;
}
function bMicro(g) {
  const a = [], r = Math.random, d = g.dens / 100, sc = SCALES[g.scale];
  const w = [0.85, 0.12, 0.4, 0.55, 0.15, 0.45, 0.5, 0.3, 0.65, 0.15, 0.55, 0.4, 0.2, 0.6, 0.3, 0.5], degs = [0, 0, 0, 0, sc[2], sc[sc.length - 1], 7, 12];
  for (let i = 0; i < 16; i++) {
    if (r() < w[i] * (0.45 + d * 0.75)) { let dg = degs[Math.floor(r() * degs.length)], o = dg >= 12 ? 1 : 0; dg %= 12; if (r() * 100 < g.oct * 0.7) o = o ? 0 : (r() < 0.6 ? 1 : -1); a.push(St(1, (g.root + dg) % 12, o, r() * 100 < g.acc)); }
    else a.push(St(0, g.root, 0));
  }
  if (a.filter((x) => x.g).length < 3) { a[0] = St(1, g.root, 0); a[3] = St(1, g.root, 1); a[10] = St(1, g.root, 0, true); }
  return a;
}
function bTpl(g) {
  const a = [], r = Math.random, d = g.dens / 100, sc = SCALES[g.scale], st = g.style;
  for (let i = 0; i < 16; i++) a.push(St(0, g.root, 0));
  const dg = (x) => x === '3' ? sc[2] : x === '4' ? sc[3] : x === '5' ? 7 : x === '7' ? sc[sc.length - 1] : x === '2' ? sc[1] : 0;
  const nt = (p, x, o, ac, tie, sl) => { if (p < 0 || p > 15) return; a[p] = St(1, (g.root + dg(x)) % 12, o || 0, ac, sl); for (let k = 1; k <= (tie || 0) && p + k < 16; k++) a[p + k] = St(2, a[p].n, a[p].o); };
  const opt = (pr) => r() < pr * (0.45 + d * 0.75), up = (pr) => r() * 100 < g.oct * pr ? 1 : 0, pick = (l) => l[Math.floor(r() * l.length)];
  if (st === 'offbeat') { [2, 6, 10, 14].forEach((p) => nt(p, 'r', up(0.5), p === 2)); if (opt(0.5)) nt(pick([3, 11]), 'r', 0); if (opt(0.35)) nt(15, pick(['5', 'r']), 1); }
  else if (st === 'rolling') { for (let i = 0; i < 16; i++) if (i % 4) nt(i, r() < 0.8 ? 'r' : pick(['5', '2']), up(0.4), i % 4 === 1 && r() * 100 < g.acc); if (opt(0.35)) nt(15, '5', 1); }
  else if (st === 'house') { [2, 6, 10, 14].forEach((p, j) => nt(p, 'r', j % 2 ? 1 : 0, j === 0)); if (opt(0.6)) nt(3, 'r', 1); if (opt(0.5)) nt(11, '5', 0); if (opt(0.3)) nt(15, '7', 0); }
  else if (st === 'disco') { for (let i = 0; i < 16; i += 2) nt(i, i === 12 && r() < 0.5 ? '4' : i === 14 && r() < 0.5 ? '5' : 'r', (i / 2) % 2 ? 1 : 0, i % 8 === 0); if (opt(0.4)) nt(7, 'r', 1); }
  else if (st === 'dnb') { nt(0, 'r', -1, true, 4); if (opt(0.6)) nt(6, 'r', -1, false, 1); const x = pick(['5', '3', '7', '4']); nt(9, 'r', -1, false, 0, true); nt(10, x, -1, false, opt(0.6) ? 5 : 2); }
  else if (st === 'dubstep') { nt(0, 'r', -1, true, 5); nt(8, pick(['r', '2', '3']), -1, false, opt(0.5) ? 3 : 1); if (opt(0.6)) { nt(12, 'r', 0, true); nt(14, pick(['5', '7', 'r']), 0, false, 1); } }
  else if (st === 'hiphop') { nt(0, 'r', -1, true, 4); if (opt(0.6)) nt(6, 'r', -1, false, 0, true); nt(7, pick(['5', '3', '7']), -1, false, 1); nt(10, 'r', -1, false, opt(0.5) ? 3 : 1); if (opt(0.4)) nt(14, pick(['r', '5']), 0, false, 1); }
  else if (st === 'funk') { nt(0, 'r', 0, true); nt(3, 'r', 1, true); if (opt(0.7)) nt(6, 'r', 0); if (opt(0.6)) nt(7, '5', 0); nt(10, 'r', 0); if (opt(0.6)) nt(11, 'r', 1, true); if (opt(0.6)) nt(13, pick(['7', '4']), 0); nt(14, '5', 0, false, 0, true); nt(15, 'r', 1); }
  else if (st === 'electro') { nt(0, 'r', 0, true); nt(3, 'r', up(0.6)); nt(6, 'r', 0); if (opt(0.6)) nt(8, 'r', 1, true); nt(10, pick(['r', '3']), 0); if (opt(0.6)) nt(12, '5', 0); if (opt(0.5)) nt(14, 'r', 1); }
  else if (st === 'dub') { nt(0, 'r', -1, true, 2); nt(6, '5', -1); nt(8, 'r', -1, false, 1); if (opt(0.7)) nt(11, '3', -1, false, 0, true); nt(12, pick(['4', '5']), -1, false, 1); if (opt(0.4)) nt(15, '2', -1); }
  else { for (let i = 0; i < 16; i += 2) nt(i, i >= 12 && r() < 0.4 ? pick(['4', '5']) : 'r', up(0.2), i % 4 === 0); if (opt(0.4)) for (let i = 1; i < 16; i += 4) nt(i, 'r', 0); }
  a.forEach((x) => { if (x.g === 1 && !x.a && r() * 100 < g.acc * 0.3) x.a = true; });
  return a;
}
const deep = (o) => JSON.parse(JSON.stringify(o));
/* motif de 2 mesures (32 pas) dans le style ; la 2e mesure répond sur sa fin */
function generatePattern(style, root = 9, steps = 32) {
  const g = { style, root, scale: 'min', dens: 62, acc: 30, sld: 30, oct: 25 };
  let p;
  if (style === 'min' || style === 'micro') {
    const b1 = style === 'min' ? bMin(g) : bMicro(g), b2 = deep(b1);
    if (style === 'micro') { const v = bMicro(g); for (let i = 12; i < 16; i++) b2[i] = v[i]; }
    p = b1.concat(b2); fixLinks(p, g.sld * (style === 'min' ? 0.3 : 0.45));
  } else if (style === 'acid') {
    p = []; for (let i = 0; i < 32; i++) p.push(genStep(g, i % 16 === 0)); fixLinks(p, g.sld);
  } else {
    const t1 = bTpl(g), t2 = deep(t1), tv = bTpl(g); for (let i = 12; i < 16; i++) t2[i] = tv[i];
    if (t2[11].g === 2 && t2[12].g !== 2) t2[11] = St(0, g.root, 0);
    p = t1.concat(t2);
  }
  while (p.length < steps) p = p.concat(deep(p.slice(0, steps - p.length)));
  return p.slice(0, steps);
}

/* ---------- rendu hors-ligne (moteurs du Saint Teh) ---------- */
function waveCurve(k) { const n = 1024, c = new Float32Array(n); for (let i = 0; i < n; i++) { const x = i * 2 / (n - 1) - 1; c[i] = Math.tanh(k * x) / Math.tanh(k); } return c; }
const lfoHz = (v) => 0.1 * Math.pow(200, v);
const tuneSt = (v) => Math.round((v - 0.5) * 24);
let _ir = null;
function fxIR(sr) {   // réverbe du Saint Teh : bruit qui décroit sur 1,1 s
  if (_ir && _ir.sampleRate === sr) return _ir;
  const il = Math.floor(sr * 1.1), b = new AudioBuffer({ numberOfChannels: 2, length: il, sampleRate: sr });
  for (let c = 0; c < 2; c++) { const d = b.getChannelData(c); for (let q = 0; q < il; q++) d[q] = (Math.random() * 2 - 1) * Math.pow(1 - q / il, 3); }
  return (_ir = b);
}
/* sortie commune : son sec + envoi delay (3/16, réinjection 42 %) + envoi réverbe */
function fxOut(oc, src, dly, rev, bpm, dest = oc.destination) {
  const nodes = [];
  src.connect(dest);
  if (dly > 0.001) {
    const d = oc.createDelay(2), fb = oc.createGain(), snd = oc.createGain();
    d.delayTime.value = Math.min(1.9, 3 * 60 / bpm / 4); fb.gain.value = 0.42; snd.gain.value = dly * 0.6;
    src.connect(snd); snd.connect(d); d.connect(fb); fb.connect(d); d.connect(dest); nodes.push(d, fb, snd);
  }
  if (rev > 0.001) {
    const cv = oc.createConvolver(), snd = oc.createGain(); cv.buffer = fxIR(oc.sampleRate); snd.gain.value = rev * 0.7;
    src.connect(snd); snd.connect(cv); cv.connect(dest); nodes.push(cv, snd);
  }
  return nodes;
}
function bassFreq(st, P) { return 65.406 * Math.pow(2, (st.n + 12 * st.o + tuneSt(P.tuneK ?? 0.5)) / 12); }

/* Voix de basse (graphe du Saint Teh) sur n'importe quel contexte : hors-ligne pour le rendu, en direct pour le clavier live.
   on(pas, t, lié) : lié = la porte est ouverte (slide / liaison) → glisse sans redéclencher. off(t) : relâche. */
function bassVoice(oc, synth, bpm, dest) {
  const P = { ...SYNTH_DEF, ...synth };
  const bfq = oc.createConstantSource(); bfq.offset.value = 110;
  const osc = oc.createOscillator(); osc.type = P.wave; osc.frequency.value = 0; bfq.connect(osc.frequency);
  const sub = oc.createOscillator(); sub.type = 'sine'; sub.frequency.value = 0; const half = oc.createGain(); half.gain.value = 0.5; bfq.connect(half); half.connect(sub.frequency);
  const subg = oc.createGain(); subg.gain.value = P.sub * 0.9;
  const f1 = oc.createBiquadFilter(), f2 = oc.createBiquadFilter(); f1.type = f2.type = P.ftype || 'lowpass';
  f1.Q.value = P.res * 20; f2.Q.value = P.res * 6;
  const lfo = oc.createOscillator(); lfo.frequency.value = lfoHz(P.lfoRate);
  const lfoF = oc.createGain(), lfoP = oc.createGain(); lfoF.gain.value = P.lfoT === 'pitch' ? 0 : P.lfoDepth * 2400; lfoP.gain.value = P.lfoT === 'pitch' ? P.lfoDepth * 60 : 0;
  lfo.connect(lfoF); lfoF.connect(f1.detune); lfoF.connect(f2.detune); lfo.connect(lfoP); lfoP.connect(osc.detune); lfoP.connect(sub.detune);
  const vca = oc.createGain(); vca.gain.value = 0;
  const pre = oc.createGain(); pre.gain.value = 1 + P.drive * 18;
  const shp = oc.createWaveShaper(); shp.oversample = '2x'; shp.curve = waveCurve(1 + P.drive * 3);
  const post = oc.createGain(); post.gain.value = 1 / (1 + P.drive * 1.2);
  const out = oc.createGain(); out.gain.value = P.vol * 0.7;
  const pump = oc.createGain(); pump.gain.value = 1;   // effet pompe (sidechain) : la basse plonge sur chaque temps puis remonte
  osc.connect(f1); sub.connect(subg); subg.connect(f1); f1.connect(f2); f2.connect(vca); vca.connect(pre); pre.connect(shp); shp.connect(post); post.connect(pump); pump.connect(out);
  const fx = fxOut(oc, out, P.dly, P.rev, bpm, dest);
  const base = cutHz(P.cutoff);
  f1.frequency.value = base; f2.frequency.value = base;
  let gate = false;
  const trigger = (st, t) => {
    const acc = st.a, peak = acc ? 0.55 + 0.45 * P.accent : 0.55, atk = atkS(P.att);
    vca.gain.cancelScheduledValues(t);
    vca.gain.setTargetAtTime(peak, t, atk / 3);
    vca.gain.setTargetAtTime(peak * P.adec * 0.8, t + atk, 0.04 * Math.pow(60, P.adec));
    const octs = P.env * 4 + (acc ? P.accent * 1.3 : 0), pk = Math.min(base * Math.pow(2, octs), 15000), tau = acc ? 0.07 : decS(P.decay) * 0.3;
    [f1, f2].forEach((f) => { f.frequency.cancelScheduledValues(t); f.frequency.setTargetAtTime(pk, t, 0.003); f.frequency.setTargetAtTime(base, t + 0.012, tau); });
    f1.Q.cancelScheduledValues(t); f1.Q.setValueAtTime(P.res * 20 + (acc ? P.accent * 4 : 0), t);
  };
  const srcs = [bfq, osc, sub, lfo];
  return {
    get gate() { return gate; },
    pumpAt(t, dur) { if (!(P.pump > 0.005)) return; const g = pump.gain; g.cancelScheduledValues(t); g.setTargetAtTime(1 - Math.min(0.97, P.pump), t, 0.004); g.setTargetAtTime(1, t + 0.02, Math.max(0.012, 4 * dur * (0.08 + P.pumpr * 0.9)) / 3); },
    on(st, t, legato) {
      const f = bassFreq(st, P);
      if (legato && gate) { bfq.offset.cancelScheduledValues(t); bfq.offset.setTargetAtTime(f, t, 0.02); }   // slide : glissé vers la note
      else { bfq.offset.cancelScheduledValues(t); bfq.offset.setValueAtTime(f, t); trigger(st, t); }
      gate = true;
    },
    off(t) { vca.gain.cancelScheduledValues(t); vca.gain.setTargetAtTime(0, t, relTau(P.rel)); gate = false; },
    start(t) { srcs.forEach((x) => x.start(t)); },
    stop(t) { srcs.forEach((x) => { try { x.stop(t); } catch (_) {} }); },
    dispose() { this.stop(oc.currentTime + 0.5); setTimeout(() => { try { out.disconnect(); fx.forEach((n) => n.disconnect()); } catch (_) {} }, 700); },
  };
}
async function renderBass(pat, synth, totalSteps, bpm, sr = 44100) {
  const P = { ...SYNTH_DEF, ...synth };
  const dur = 60 / bpm / 4, len = totalSteps * dur, tail = (P.dly > 0.001 || P.rev > 0.001) ? 2.5 : 0.6;
  const oc = new OfflineAudioContext(2, Math.ceil((len + tail) * sr), sr);
  const v = bassVoice(oc, synth, bpm, oc.destination);
  const L = pat.length;
  for (let i = 0; i < totalSteps; i++) {
    const st = pat[i % L], next = i + 1 < totalSteps ? pat[(i + 1) % L] : St(0, 0, 0), t = i * dur;
    if (i % 4 === 0) v.pumpAt(t, dur);   // pompe calée sur chaque temps (là où tombe le kick en 4/4)
    if (st.g === 0) { if (v.gate) v.off(t); continue; }
    if (st.g === 2) { if (v.gate && next.g !== 2 && !(st.s && next.g === 1)) v.off(t + dur * 0.55); continue; }   // une note longue peut finir en slide
    v.on(st, t, v.gate);
    if (!((st.s && next.g === 1) || next.g === 2)) v.off(t + dur * 0.55);
  }
  if (v.gate) v.off(len);
  v.start(0); v.stop(len + tail);
  return await oc.startRendering();
}

/* ---------- synthé lead du Saint Teh : 2 oscillateurs (intervalle), sub, accord, bruit, filtre, LFO, glide ---------- */
const YDEF = { yoct: 0.5, ydet: 0.35, ycut: 0.5, yres: 0.3, yenv: 0.45, yatt: 0.05, ydec: 0.4, ysus: 0.5, yrel: 0.3, ygl: 0, ydly: 0.35, yrev: 0.3, yint: 0.5, ysub: 0, ynoise: 0, ylfor: 0.4, ylfod: 0, ydrv: 0, yvol: 0.6, wave: 'sawtooth', ftype: 'lowpass', lfoT: 'cut', chord: 'off' };
const YINT = [-12, -7, -5, 0, 5, 7, 12];
const YCH = { off: [0, 0], '5': [7, 12], min: [3, 7], maj: [4, 7], m7: [3, 10], sus: [5, 7] };
const ycutHz = (v) => 80 * Math.pow(2, v * 7), yatk = (v) => 0.003 + v * v;
let _noise = null;
function leadVoice(oc, synth, bpm, dest) {
  const P = { ...YDEF, ...synth }, sr = oc.sampleRate;
  const O = (type = P.wave) => { const o = oc.createOscillator(); o.type = type; return o; }, G = (v = 1) => { const g = oc.createGain(); g.gain.value = v; return g; };
  const chOn = P.chord !== 'off', ch = YCH[P.chord] || YCH.off;
  const yA = O(), yB = O(), yC = O(), yD = O(), ySub = O('sine'), mx = G(chOn ? 0.32 : 0.5), chg = G(chOn ? 0.8 : 0), subg = G(P.ysub * 0.9);
  yA.detune.value = -P.ydet * 25; yB.detune.value = P.ydet * 25; yC.detune.value = -P.ydet * 12; yD.detune.value = P.ydet * 12;
  const f = oc.createBiquadFilter(); f.type = P.ftype; f.Q.value = P.yres * 18; f.frequency.value = ycutHz(P.ycut);
  const vca = G(0), pre = G(1 + P.ydrv * 12), shp = oc.createWaveShaper(); shp.curve = waveCurve(1 + P.ydrv * 3);
  const out = G(P.yvol * 0.6 / (1 + P.ydrv * 0.8));
  yA.connect(mx); yB.connect(mx); yC.connect(chg); yD.connect(chg); chg.connect(mx); ySub.connect(subg); subg.connect(mx);
  if (!_noise || _noise.sampleRate !== sr) { _noise = new AudioBuffer({ numberOfChannels: 1, length: sr * 2, sampleRate: sr }); const d = _noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  const nz = oc.createBufferSource(); nz.buffer = _noise; nz.loop = true; const nzg = G(P.ynoise * 1.2); nz.connect(nzg); nzg.connect(mx);
  mx.connect(f); f.connect(vca); vca.connect(pre); pre.connect(shp); shp.connect(out);
  const lfo = O('sine'); lfo.frequency.value = lfoHz(P.ylfor); const lF = G(P.lfoT === 'cut' ? P.ylfod * 2400 : 0), lP = G(P.lfoT === 'pitch' ? P.ylfod * 60 : 0);
  lfo.connect(lF); lF.connect(f.detune); lfo.connect(lP); [yA, yB, yC, yD, ySub].forEach((o) => lP.connect(o.detune));
  const fx = fxOut(oc, out, P.ydly, P.yrev, bpm, dest);
  const oct = Math.round((P.yoct - 0.5) * 4), gl = P.ygl * P.ygl * 0.15, iv = YINT[Math.round(P.yint * 6)];
  let gate = false;
  const srcs = [yA, yB, yC, yD, ySub, nz, lfo];
  return {
    get gate() { return gate; },
    on(st, t, slide = false) {
      const fq = 130.81 * Math.pow(2, (st.n + 12 * st.o + 12 * oct) / 12);
      // slide (par note) : la hauteur glisse, l'enveloppe continue sans redémarrer (comme la 303)
      const sl = slide && gate, tau = sl ? Math.max(gl, 0.045) : gl;
      [[yA, 0], [yB, iv], [ySub, -12], [yC, ch[0]], [yD, ch[1]]].forEach(([o, s]) => { const fv = fq * Math.pow(2, s / 12); o.frequency.cancelScheduledValues(t); if (tau > 0.001) o.frequency.setTargetAtTime(fv, t, tau); else o.frequency.setValueAtTime(fv, t); });
      if (sl) { vca.gain.cancelScheduledValues(t); vca.gain.setTargetAtTime((st.a ? 0.9 : 0.6) * Math.max(P.ysus, 0.55), t, 0.03); return; }
      const peak = st.a ? 0.9 : 0.6, atk = yatk(P.yatt), dtau = 0.04 * Math.pow(60, P.ydec), base = ycutHz(P.ycut);
      const pk = Math.min(base * Math.pow(2, P.yenv * 4 + (st.a ? 0.8 : 0)), 16000);
      vca.gain.cancelScheduledValues(t); vca.gain.setTargetAtTime(peak, t, atk / 3); vca.gain.setTargetAtTime(peak * P.ysus, t + atk, dtau);
      f.frequency.cancelScheduledValues(t); f.frequency.setTargetAtTime(pk, t, Math.max(atk / 3, 0.003)); f.frequency.setTargetAtTime(base, t + atk, dtau);
      gate = true;
    },
    off(t) { vca.gain.cancelScheduledValues(t); vca.gain.setTargetAtTime(0, t, relTau(P.yrel)); gate = false; },
    start(t) { srcs.forEach((x) => x.start(t)); },
    stop(t) { srcs.forEach((x) => { try { x.stop(t); } catch (_) {} }); },
    dispose() { this.stop(oc.currentTime + 1.5); setTimeout(() => { try { out.disconnect(); fx.forEach((n) => n.disconnect()); } catch (_) {} }, 1700); },
  };
}
async function renderLead(pat, synth, totalSteps, bpm, sr = 44100) {
  const P = { ...YDEF, ...synth };
  const dur = 60 / bpm / 4, len = totalSteps * dur, tail = (P.ydly > 0.001 || P.yrev > 0.001) ? 2.5 : 0.3 + relTau(P.yrel) * 5;
  const oc = new OfflineAudioContext(2, Math.ceil((len + tail) * sr), sr);
  const v = leadVoice(oc, synth, bpm, oc.destination);
  const L = pat.length;
  for (let i = 0; i < totalSteps; i++) {
    const st = pat[i % L], next = i + 1 < totalSteps ? pat[(i + 1) % L] : St(0, 0, 0), t = i * dur;
    const prev = i > 0 ? pat[(i - 1) % L] : St(0, 0, 0);
    if (st.g === 0) { if (v.gate) v.off(t); continue; }
    if (st.g === 2) { if (v.gate && next.g !== 2 && !(st.s && next.g === 1)) v.off(t + dur * 0.8); continue; }   // une note longue peut finir en slide
    v.on(st, t, !!prev.s && prev.g > 0);
    if (!((st.s && next.g === 1) || next.g === 2)) v.off(t + dur * 0.8);
  }
  if (v.gate) v.off(len);
  v.start(0); v.stop(len + tail);
  return await oc.startRendering();
}

/* ---------- gestionnaire : tient chaque clip bass à jour (durée selon le tempo, rendu en cache) ---------- */
const Bass = {
  cache: new Map(),       // clé -> bufferId
  pending: new Map(),     // clé -> Promise
  editing: null,          // id du clip ouvert dans l'éditeur
  key(c) { return JSON.stringify([c.kind, c.inst || '', c.pat, c.synth, this.totalSteps(c), S.bpm]); },
  totalSteps(c) { return Math.max(c.pat.length, Math.ceil((c.offB + c.lenB) * 4 - 1e-6)); },
  isBass: (c) => !!c && (c.kind === 'bass' || c.kind === 'synth' || c.kind === 'drum'),   // clip fabriqué par le logiciel (basse, synthé, percussion)
  make(style, start) {
    const st = BSTYLES.find((s) => s[0] === style) || BSTYLES[0];
    const pat = generatePattern(st[0], 9, 32);
    return { id: uid('c'), kind: 'bass', style: st[0], root: 9, pat, synth: { ...SYNTH_DEF, ...st[2] },
             start, offB: 0, lenB: pat.length / 4, offset: 0, dur: b2s(pat.length / 4), gain: 1, fadeIn: 0.002, fadeOut: 0.004,
             name: '♪ ' + st[1], buf: null, _bpm: S.bpm };
  },
  trackName(kind = 'bass', inst) { const base = kind === 'drum' ? drumName(inst) : INSTR[kind].trackName, re = new RegExp('^' + base); const n = S.tracks.filter((t) => re.test(t.name)).length; return n ? `${base} ${n + 1}` : base; },
  // clip vierge : 16, 32 ou 64 pas de silence ; basse 303 (« Acid classique ») ou synthé lead (« Lead acide »)
  makeEmpty(steps, start, kind = 'bass', inst = 'bd') {
    const pat = []; for (let i = 0; i < steps; i++) pat.push(St(0, 9, 0));
    const c = { id: uid('c'), kind, style: 'acid', root: 9, pat, synth: {},
                start, offB: 0, lenB: steps / 4, offset: 0, dur: b2s(steps / 4), gain: 1, fadeIn: 0.002, fadeOut: 0.004,
                name: kind === 'synth' ? '♫ Synthé' : kind === 'drum' ? '🥁 ' + drumName(inst) : '♪ Bassline', buf: null, _bpm: S.bpm };
    if (kind === 'drum') { c.inst = inst; c.synth = { ...DRUM_DEF }; c.preset = inst === 'bd' ? 'classic' : ''; if (inst === 'bd') applyPreset(c, 'classic'); }
    else applyPreset(c, INSTR[kind].preset0);
    return c;
  },
  // écouter un coup de percussion (clic dans la bibliothèque / sur un pas)
  async previewDrum(inst, synth) { ensureCtx(); preview(await renderDrum([St(1, 0, 0, true)], synth || { ...DRUM_DEF }, 1, S.bpm, 44100, inst)); },
  // positions en temps ⇄ secondes selon le tempo ; puis rendu si besoin
  sync() {
    let jobs = 0;
    for (const t of S.tracks) for (const c of t.clips) {
      if (!this.isBass(c)) continue;
      if (c._bpm === S.bpm) { c.lenB = s2b(c.dur); c.offB = s2b(c.offset); }
      else { c.dur = b2s(c.lenB); c.offset = b2s(c.offB); c._bpm = S.bpm; }
      const k = this.key(c);
      if (this.cache.has(k)) { c.buf = this.cache.get(k); continue; }
      jobs++;
      if (!this.pending.has(k)) {
        const steps = this.totalSteps(c);
        // un seul rappel par rendu (avant : un rappel par clip ET par passage → explosion à l'ouverture d'un projet)
        this.pending.set(k, instrOf(c).render(c.pat, c.synth, steps, S.bpm, 44100, c.inst).then((buf) => {
          const id = addBuffer(buf, c.name); this.cache.set(k, id); this.pending.delete(k); this.prune(); this.syncSoon(); return id;
        }, (e) => { this.pending.delete(k); J.err && J.err('rendu ' + c.kind + ' : ' + (e && e.message || e)); throw e; }));
      }
    }
    return jobs;
  },
  _ss: 0,
  syncSoon() {   // regroupe les fins de rendu : un seul sync par tour, puis relance du son quand tout est prêt
    if (this._ss) return;
    this._ss = setTimeout(() => { this._ss = 0; this.sync(); TL.dirty = true; if (!this.pending.size) this.relaunchSoon(); }, 0);
  },
  _rl: 0,
  relaunchSoon() { clearTimeout(this._rl); this._rl = setTimeout(() => relaunch(), 0); },
  // garde au plus 40 rendus inutilisés en mémoire (chaque tour de potard en crée un)
  prune() {
    const used = new Set(); S.tracks.forEach((t) => t.clips.forEach((c) => used.add(c.buf)));
    const keys = [...this.cache.keys()]; let extra = keys.length - 40;
    for (const k of keys) { if (extra <= 0) break; const id = this.cache.get(k); if (used.has(id)) continue; this.cache.delete(k); S.buffers.delete(id); extra--; }
  },
  async ready() { this.sync(); while (this.pending.size) { await Promise.allSettled([...this.pending.values()]); this.sync(); } },
  async previewStyle(style) {
    const st = BSTYLES.find((s) => s[0] === style); const pat = generatePattern(style, 9, 16);
    preview(await renderBass(pat, { ...SYNTH_DEF, ...st[2] }, 16, S.bpm));
  },
  async previewNote(c, step) {
    const p = [St(1, step.n, step.o, step.a), St(0, 0, 0), St(0, 0, 0)];
    preview(await instrOf(c).render(p, c.synth, 3, S.bpm, 44100, c.inst));
  },
};
Bus.on('edit', () => Bass.sync());
Bus.on('tempo', () => Bass.sync());
Bus.on('tracks', () => Bass.sync());

/* ---------- mini piano roll dessiné dans le clip ---------- */
function drawBassNotes(g, c, r, col, C) {
  const top = r.y + CLIP_BAR + 3, hh = r.h - CLIP_BAR - 6;
  if (c.kind === 'drum' && c.pat.some((s) => s.g)) {        // percussion : un trait par coup (accent plus haut)
    const steps = Math.ceil(c.lenB * 4), L = c.pat.length, sw = S.view.pxPerBeat / 4, s0 = Math.round(c.offB * 4);
    const base = top + hh;
    for (let i = 0; i < steps; i++) {
      const st = c.pat[(s0 + i) % L]; if (!st.g) continue;
      const x = r.x + i * sw; if (x > TL.w || x + sw < 0) continue;
      const h = st.a ? hh : hh * 0.6;
      g.fillStyle = st.a ? C['--ink'] : C['--ink'] + 'b0';
      g.fillRect(x + 1, base - h, Math.max(1.5, sw - 2), h);
    }
    return;
  }
  if (!c.pat.some((s) => s.g)) {
    if (r.w > 90) { g.fillStyle = C['--ink-soft']; g.font = '600 11px "Barlow Semi Condensed"'; g.fillText('double-clic pour écrire les notes', r.x + 6, top + hh / 2 + 4, r.w - 12); }
    return;
  }
  const steps = Math.ceil(c.lenB * 4), L = c.pat.length;
  const pitch = (s) => s.n + 12 * s.o;
  const ps = c.pat.filter((s) => s.g).map(pitch);
  const lo = Math.min(...ps, 0) - 1, hi = Math.max(...ps, 12) + 1;
  const sw = S.view.pxPerBeat / 4;   // largeur d'un pas (double croche) en px
  const y = (p) => top + hh - (p - lo) / (hi - lo) * hh;
  const nh = Math.max(3, Math.min(7, hh / (hi - lo) * 0.9));
  const s0 = Math.round(c.offB * 4);
  for (let i = 0; i < steps; i++) {
    const x = r.x + i * sw; if (x > TL.w || x + sw < 0) continue;
    const st = c.pat[(s0 + i) % L]; if (!st.g) continue;
    let k = i - 1, ref = st; if (st.g === 2) { while (k >= -s0 && c.pat[((s0 + k) % L + L) % L].g === 2) k--; ref = c.pat[((s0 + k) % L + L) % L]; }
    const yy = y(pitch(ref));
    g.fillStyle = st.a ? C['--ink'] : C['--ink'] + 'b0';
    g.fillRect(x + (st.g === 2 ? -1 : 1), yy - nh / 2, Math.max(1.5, sw - (st.g === 2 ? 0 : 2)), nh);
    if (st.s) { const nx = c.pat[(s0 + i + 1) % L]; if (nx && nx.g === 1) { g.strokeStyle = C['--ink']; g.beginPath(); g.moveTo(x + sw - 1, yy); g.lineTo(x + sw + 1, y(pitch(nx))); g.stroke(); } }
  }
}

/* ============================================================
   ÉDITEUR (dans le pied de page, à la place du mixeur)
   ============================================================ */
const BEd = {
  sel: new Set([0]), oct: 0, auto: true, page: 0,
  clip() { const f = findClip(Bass.editing); return f && Bass.isBass(f.clip) ? f.clip : null; },
  cursor: null, anchor: null, builtClip: null,
  open(id, withRoll = false) {
    if (Bass.editing !== id && typeof PR !== 'undefined') PR.sel = null;
    Bass.editing = id; this.sel = new Set([0]); this.page = 0;
    S.focus = 'editor';
    const m = $('mixer'); m.classList.add('editing'); m.classList.remove('closed'); $('footTitle').textContent = 'Éditeur de bassline';
    this.build(); J.act('éditeur bassline ouvert');
    if (instrOf(this.clip()).hasRoll) { if (withRoll || PR.open) PR.show(); } else PR.hide();
    Live.ui();
  },
  close() { this.builtClip = null; if (!Bass.editing) return; if (typeof Live !== 'undefined') { if (Live.rec) Live.recStop(); Live.allOff(); } if (typeof PR !== 'undefined') PR.hide(); Bass.editing = null; $('mixer').classList.remove('editing'); $('bassEd').innerHTML = ''; $('footTitle').textContent = 'Mixeur'; },
  change(label) {   // toute modification : re-rendu audio + ré-affichage (via l'évènement 'edit')
    Bus.emit('edit'); if (label) status(label, 1500);
  },
  build() {
    const c = this.clip(); if (!c) return this.close();
    const ed = $('bassEd'), I = instrOf(c);
    $('footTitle').textContent = c.kind === 'synth' ? 'Éditeur de synthé' : c.kind === 'drum' ? 'Boîte à rythme · ' + drumName(c.inst) : 'Éditeur de bassline';
    ed.innerHTML = `
      <div class="bedtop">
        <span class="bedname" title="Double-clic pour renommer">${esc(c.name)}</span>
        ${I.hasRoll ? `<button class="btn" id="bPR" aria-pressed="${PR.open}" title="Ouvrir / fermer le piano roll (par-dessus la timeline) — mêmes notes que les pas">🎹 Piano roll</button>` : ''}
        ${c.kind === 'drum' ? `<label class="field" title="Instrument de ce clip"><span class="lbl">Instrument</span><select id="bInst">${DRUMS.map((d) => `<option value="${d[0]}">${d[1]}</option>`).join('')}</select></label>` : ''}
        ${I.hasGen ? `<label class="field" title="Style utilisé par « Idée de motif » (ne change pas le son)"><span class="lbl">Style d'idée</span><select id="bStyle">${BSTYLES.map((s) => `<option value="${s[0]}">${s[1]}</option>`).join('')}</select></label>
        <label class="field"><span class="lbl">Tonique</span><select id="bRoot">${NOTE_FR.map((n, i) => `<option value="${i}">${n}</option>`).join('')}</select></label>
        <button class="btn" id="bGen" title="Optionnel : remplace tes notes par un motif généré dans ce style (Ctrl+Z pour revenir)">⟳ Idée de motif</button>` : ''}
        <div class="seg" title="Longueur du motif (16 pas = 1 mesure)"><button class="btn" data-len="16">16 pas</button><button class="btn" data-len="32">32 pas</button><button class="btn" data-len="64">64 pas</button></div>
        ${I.notes ? '<div class="seg" title="Transposer tout le motif"><button class="btn" id="bTrD">−1</button><button class="btn" id="bTrU">+1</button></div>' : ''}
        ${c.kind === 'drum' ? '<div class="seg" title="Motifs tout faits"><button class="btn" data-dpat="4">4/4</button><button class="btn" data-dpat="8">8 croches</button><button class="btn" data-dpat="16">16 doubles</button><button class="btn" data-dpat="off">Contretemps</button></div>' : ''}
        <div class="seg" title="Décaler le motif d'un pas"><button class="btn" id="bShL">◀</button><button class="btn" id="bShR">▶</button></div>
        <button class="btn" id="bClr" title="Effacer toutes les notes">Effacer</button>
      </div>
      <div class="bedmid">
        <div class="spanel bpanel" id="bPanel"></div>
        <div class="bsteps" id="bSteps"></div>
      </div>
      <div class="bedbot">
        ${I.notes ? `<div class="bkeys" id="bKeys"></div>
        <div class="seg"><button class="btn" id="bOctD" title="Octave −">Oct −</button><span class="octv" id="bOctV"></span><button class="btn" id="bOctU" title="Octave +">Oct +</button></div>` : `<button class="btn primary" id="bHit" title="Écouter l'instrument">🥁 Écouter</button>
        <button class="btn" id="bPut" title="Poser / enlever un coup sur le pas sélectionné (Entrée)">● Coup</button>`}
        <button class="btn" id="bRest" title="Silence sur le pas sélectionné (clic droit sur un pas = pareil)">Silence</button>
        ${I.notes ? '<button class="btn" id="bTie" title="Liaison : prolonge la note précédente">— Liaison</button>' : ''}
        <button class="btn" id="bAcc" title="Accent : plus fort et filtre plus ouvert">● Accent</button>
        ${I.hasSlide ? '<button class="btn" id="bSld" title="Slide : glisse vers la note suivante">⌒ Slide</button>' : ''}
        <button class="btn" id="bAuto" title="Après une note, passer au pas suivant">Pas suivant auto</button>
        <button class="btn" data-live aria-pressed="${Live.on}" title="Jouer en direct avec le clavier AZERTY : Q→M = notes, Z E T Y U O P = dièses, W/X = octave, Maj = accent">⌨ Clavier live</button>
        <button class="btn rec" data-liverec aria-pressed="${!!Live.rec}" title="Enregistrer ce que tu joues au clavier (R ou ²) — la 1re note jouée démarre l'enregistrement au pas 1, puis la boucle tourne sur le clip">● REC</button>
        <span class="octv" data-liveoct></span>
        <span class="hint">${c.kind === 'drum' ? 'Clic sur un pas = coup / silence · clic droit = accent · ← → = naviguer · Suppr = effacer · Entrée = coup · clavier live : n\'importe quelle touche Q→M frappe, Maj = accent'
          : 'Clic = choisir le pas · ← → ↑ ↓ = naviguer (Maj = plusieurs) · Suppr = effacer · clic droit = silence · puis une touche du clavier'}</span>
      </div>`;
    if (I.hasGen) { $('bStyle').value = c.style; $('bRoot').value = c.root; }
    SynthUI.mount($('bPanel'), () => this.clip(), 10);
    if (I.hasRoll) $('bPR').onclick = () => PR.toggle();
    if (c.kind === 'drum') {
      $('bInst').value = c.inst;
      $('bInst').onchange = (e) => {
        History.push(); c.inst = e.target.value;
        if (/^🥁 /.test(c.name)) c.name = '🥁 ' + drumName(c.inst);
        c.preset = c.inst === 'bd' ? 'classic' : ''; c.synth = { ...DRUM_DEF }; if (c.inst === 'bd') applyPreset(c, 'classic');
        Bass.previewDrum(c.inst, c.synth); this.change('Instrument : ' + drumName(c.inst)); this.build();
      };
      $('bHit').onclick = () => Bass.previewDrum(c.inst, c.synth);
      $('bPut').onclick = () => this.edit((s) => { s.g = s.g ? 0 : 1; s.o = 0; s.n = 0; }, 'Coup');
      ed.querySelectorAll('[data-dpat]').forEach((b) => b.onclick = () => {
        History.push(); const k = b.dataset.dpat;
        c.pat.forEach((s, i) => { s.g = k === 'off' ? (i % 4 === 2 ? 1 : 0) : (i % (16 / (k === '4' ? 4 : k === '8' ? 8 : 16)) === 0 ? 1 : 0); s.a = s.g && i % 16 === 0; s.s = false; });
        this.change('Motif ' + (k === 'off' ? 'contretemps' : k === '4' ? '4/4' : k + ' par mesure'));
      });
    }
    ed.querySelector('.bedname').ondblclick = async () => { const n = await ask(c.kind === 'synth' ? 'Nom du synthé' : c.kind === 'drum' ? 'Nom du clip' : 'Nom de la bassline', c.name); if (n != null && n.trim()) { History.push(); c.name = n.trim(); this.change(); this.build(); } };
    if (I.hasGen) $('bStyle').onchange = (e) => { c.style = e.target.value; status('Style d\'idée : ' + styleName(c.style) + ' (le son ne change pas)'); };
    if (I.hasGen) $('bRoot').onchange = (e) => { History.push(); const d = +e.target.value - c.root; c.root = +e.target.value; this.transpose(c, d); this.change('Tonique : ' + NOTE_FR[c.root]); };
    if (I.hasGen) $('bGen').onclick = () => { History.push(); c.pat = generatePattern(c.style, c.root, c.pat.length); this.change('Idée de motif ' + styleName(c.style) + ' — Ctrl+Z pour revenir à tes notes'); };
    ed.querySelectorAll('[data-len]').forEach((b) => b.onclick = () => this.setLen(+b.dataset.len));
    if (I.notes) { $('bTrD').onclick = () => { History.push(); this.transpose(c, -1); this.change('Transposé −1'); };
      $('bTrU').onclick = () => { History.push(); this.transpose(c, 1); this.change('Transposé +1'); }; }
    $('bShL').onclick = () => { History.push(); c.pat.push(c.pat.shift()); this.change(); };
    $('bShR').onclick = () => { History.push(); c.pat.unshift(c.pat.pop()); this.change(); };
    $('bClr').onclick = () => { History.push(); c.pat.forEach((s) => { s.g = 0; s.a = false; s.s = false; }); this.change('Motif effacé'); };
    // clavier 13 touches (Do → Do)
    const keys = $('bKeys');
    for (let i = 0; keys && i <= 12; i++) {
      const b = document.createElement('button'); const n = i % 12, black = [1, 3, 6, 8, 10].includes(n);
      b.className = 'bkey' + (black ? ' black' : ''); b.textContent = NOTE_FR[n] + (i === 12 ? '↑' : ''); b.title = NOTE_FR[n];
      b.onclick = () => this.setNote(n, this.oct + (i === 12 ? 1 : 0));
      keys.appendChild(b);
    }
    if (I.notes) { $('bOctD').onclick = () => { this.oct = Math.max(-1, this.oct - 1); this.render(); };
      $('bOctU').onclick = () => { this.oct = Math.min(2, this.oct + 1); this.render(); }; }
    $('bRest').onclick = () => this.edit((s) => { s.g = 0; s.a = false; s.s = false; }, 'Silence');
    if (I.notes) $('bTie').onclick = () => this.edit((s, i) => { const pv = c.pat[(i + c.pat.length - 1) % c.pat.length]; s.g = 2; s.n = pv.n; s.o = pv.o; s.a = false; s.s = false; }, 'Liaison');
    $('bAcc').onclick = () => { const on = !this.allSel((s) => s.a); this.edit((s) => { if (s.g === 1) s.a = on; }, on ? 'Accent' : 'Accent retiré'); };
    if (I.hasSlide) $('bSld').onclick = () => { const on = !this.allSel((s) => s.s); this.edit((s) => { if (s.g === 1) s.s = on; }, on ? 'Slide' : 'Slide retiré'); };
    $('bAuto').onclick = () => { this.auto = !this.auto; this.render(); };
    if (!I.notes) $('bAuto').hidden = true;
    this.builtClip = c;        // repère : après une annulation, l'objet change → on reconstruit (sinon les boutons agiraient sur l'ancien)
    this.render();
  },
  allSel(fn) { const c = this.clip(); return [...this.sel].every((i) => fn(c.pat[i])); },
  edit(fn, label) { const c = this.clip(); if (!c) return; History.push(); [...this.sel].sort((a, b) => a - b).forEach((i) => fn(c.pat[i], i)); this.change(label); },
  setNote(n, o) {
    const c = this.clip(); if (!c) return;
    History.push();
    const idx = [...this.sel].sort((a, b) => a - b);
    idx.forEach((i) => { const s = c.pat[i]; s.g = 1; s.n = n; s.o = clamp(o, -1, 2); });
    Bass.previewNote(c, c.pat[idx[0]]);
    if (this.auto && idx.length === 1) { const nx = (idx[0] + 1) % c.pat.length; this.sel = new Set([nx]); this.page = Math.floor(nx / 16) * 0; }
    this.change(`${NOTE_FR[n]}${o > 0 ? ' +' + o : o < 0 ? ' ' + o : ''} sur le pas ${idx.map((i) => i + 1).join(', ')}`);
  },
  transpose(c, d) { c.pat.forEach((s) => { let p = s.n + 12 * s.o + d; s.o = clamp(Math.floor(p / 12), -1, 2); s.n = ((p % 12) + 12) % 12; }); },
  setLen(n) {
    const c = this.clip(); if (!c || n === c.pat.length) return;
    History.push();
    if (n > c.pat.length) { while (c.pat.length < n) c.pat = c.pat.concat(deep(c.pat.slice(0, n - c.pat.length))); }   // les nouvelles mesures recopient le début (comme dans le synthé)
    else c.pat = c.pat.slice(0, n);
    c.lenB = n / 4; c.offB = 0; c.dur = b2s(c.lenB); c.offset = 0; c._bpm = S.bpm;
    this.sel = new Set([...this.sel].filter((i) => i < n)); if (!this.sel.size) this.sel.add(0);
    this.change(`Motif : ${n} pas`);
  },
  _kt: 0,
  knobDirty() { clearTimeout(this._kt); this._kt = setTimeout(() => Bus.emit('edit'), 60); },   // re-rendu groupé pendant qu'on tourne
  renderKnobs() { SynthUI.refresh($('bPanel'), this.clip()); },
  render() {
    const c = this.clip(); if (!c) return this.close();
    const ed = $('bassEd'); if (!ed.firstElementChild) return;
    if (this.builtClip !== c) return this.build();   // clip remplacé (annuler / rétablir / chargement) : on refait l'éditeur
    this.renderKnobs();
    ed.querySelectorAll('[data-len]').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.len === c.pat.length));
    if ($('bOctV')) $('bOctV').textContent = 'Oct ' + (this.oct > 0 ? '+' : '') + this.oct;
    $('bAuto').setAttribute('aria-pressed', this.auto);
    const box = $('bSteps'); box.innerHTML = ''; box.style.setProperty('--tc', `var(${(findClip(c.id) || {}).track ? findClip(c.id).track.color : '--c2'})`);
    c.pat.forEach((s, i) => {
      const d = document.createElement('button');
      d.className = 'bstep' + (this.sel.has(i) ? ' sel' : '') + (i % 4 === 0 ? ' beat' : '') + (s.g === 1 ? ' on' : s.g === 2 ? ' tie' : '');
      d.dataset.i = i;
      const drum = c.kind === 'drum';
      d.innerHTML = drum ? (s.g ? `<b class="hit">●</b>${s.a ? '<i class="acc"></i>' : ''}` : `<span>${i + 1}</span>`)
        : s.g === 1 ? `<b>${NOTE_FR[s.n]}</b><small>${s.o > 0 ? '↑'.repeat(s.o) : s.o < 0 ? '↓' : ''}</small>${s.a ? '<i class="acc"></i>' : ''}${s.s ? '<i class="sld"></i>' : ''}` : s.g === 2 ? '<b>—</b>' : `<span>${i + 1}</span>`;
      d.title = drum ? `Pas ${i + 1}` + (s.g ? (s.a ? ' : coup accentué' : ' : coup') : ' : silence') : `Pas ${i + 1}` + (s.g === 1 ? ` : ${NOTE_FR[s.n]} oct ${s.o}${s.a ? ', accent' : ''}${s.s ? ', slide' : ''}` : s.g === 2 ? ' : liaison' : ' : silence');
      d.onclick = (e) => {
        if (e.shiftKey && this.sel.size) { const a = Math.min(...this.sel, i), b = Math.max(...this.sel, i); this.sel = new Set(); for (let k = a; k <= b; k++) this.sel.add(k); }
        else if (e.ctrlKey) { this.sel.has(i) ? this.sel.delete(i) : this.sel.add(i); if (!this.sel.size) this.sel.add(i); }
        else if (drum) {   // percussion : le clic pose ou enlève le coup
          this.sel = new Set([i]); History.push(); s.g = s.g ? 0 : 1; s.n = 0; s.o = 0; if (!s.g) s.a = false;
          if (s.g) Bass.previewDrum(c.inst, c.synth);
          this.cursor = i; this.change(); return;
        }
        else { this.sel = new Set([i]); if (s.g === 1) Bass.previewNote(c, s); }
        this.cursor = i; if (!e.shiftKey) this.anchor = null;
        if (PR.open) { const n = PR.noteAt(c, i); PR.sel = n ? n.s : null; PR.syncHead(); PR.draw(); }
        this.render();
      };
      d.oncontextmenu = (e) => { e.preventDefault(); this.sel = new Set([i]); this.cursor = i; History.push();
        if (drum) { if (!s.g) { s.g = 1; s.a = true; } else s.a = !s.a; Bass.previewDrum(c.inst, { ...c.synth, lv: (c.synth.lv ?? 0.8) * (s.a ? 1 : 0.62) }); this.change(s.a ? 'Accent' : 'Accent retiré'); return; } if (s.g) { s.g = 0; s.a = false; s.s = false; } else { s.g = 1; s.n = c.root; s.o = this.oct; } this.change(); };
      box.appendChild(d);
    });
    this.playStep = -1; this.markPlay();
  },
  playStep: -1,
  markPlay() {   // pas joué en surbrillance pendant la lecture
    const c = this.clip(); if (!c) return;
    let k = -1;
    if (S.playing && S.pos >= c.start && S.pos < c.start + c.lenB) k = Math.floor((S.pos - c.start + c.offB) * 4) % c.pat.length;
    if (k === this.playStep) return;
    const box = $('bSteps'); if (!box) return;
    if (this.playStep >= 0 && box.children[this.playStep]) box.children[this.playStep].classList.remove('play');
    if (k >= 0 && box.children[k]) box.children[k].classList.add('play');
    this.playStep = k;
  },
};
Bus.on('pos', () => { if (Bass.editing) BEd.markPlay(); });
Bus.on('edit', () => { if (!Bass.editing) return; if (!BEd.clip()) BEd.close(); else BEd.render(); });

/* ---------- clavier dans l'éditeur en pas ----------
   Suppr / Retour arrière = effacer la note du (des) pas sélectionné(s)
   ← → = pas précédent / suivant · ↑ ↓ = rangée au-dessus / en dessous (16 pas) · Maj = étendre la sélection
   (le piano roll garde la main s'il a une note sélectionnée) */
document.addEventListener('keydown', (e) => {
  if (!Bass.editing || S.focus !== 'editor' || e.target.closest?.('input,select,textarea,dialog') || e.ctrlKey || e.altKey || e.metaKey) return;
  if (typeof PR !== 'undefined' && PR.open && (PR.sel != null || e.key === 'ArrowLeft' || e.key === 'ArrowRight')) return;   // piano roll ouvert : ses flèches gèrent les notes
  const c = BEd.clip(); if (!c) return;
  const k = e.key, L = c.pat.length;
  const run = (fn) => { e.preventDefault(); e.stopImmediatePropagation(); fn(); };
  if (k === 'Delete' || k === 'Backspace') return run(() => {
    const idx = [...BEd.sel].filter((i) => c.pat[i] && c.pat[i].g);
    if (!idx.length) { status('Pas déjà vide', 1200); return; }
    History.push();
    idx.forEach((i) => { const s = c.pat[i]; s.g = 0; s.a = false; s.s = false; });
    // une liaison qui suivait une note effacée redevient une note (comme dans le piano roll)
    c.pat.forEach((s, i) => { if (s.g === 2 && (i === 0 || c.pat[i - 1].g === 0)) s.g = 1; });
    BEd.change(idx.length > 1 ? `${idx.length} notes effacées` : `Note du pas ${idx[0] + 1} effacée`);
  });
  if (c.kind === 'drum' && (k === 'Enter' || k === ' ')) return run(() => {
    History.push(); const on = !BEd.allSel((s) => s.g);
    [...BEd.sel].forEach((i) => { const s = c.pat[i]; s.g = on ? 1 : 0; s.n = 0; s.o = 0; if (!on) s.a = false; });
    if (on) Bass.previewDrum(c.inst, c.synth);
    BEd.change(on ? 'Coup' : 'Silence');
  });
  const moves = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -16, ArrowDown: 16 };
  if (k in moves) return run(() => {
    const cur = BEd.cursor ?? Math.max(...BEd.sel);
    const nx = ((cur + moves[k]) % L + L) % L;
    if (e.shiftKey) { BEd.anchor ??= cur; const a = Math.min(BEd.anchor, nx), b = Math.max(BEd.anchor, nx); BEd.sel = new Set(); for (let i = a; i <= b; i++) BEd.sel.add(i); }
    else { BEd.sel = new Set([nx]); BEd.anchor = null; const s = c.pat[nx]; if (s.g === 1) { if (c.kind === 'drum') Bass.previewDrum(c.inst, c.synth); else Bass.previewNote(c, s); } }
    BEd.cursor = nx;
    if (typeof PR !== 'undefined' && PR.open) { const n = PR.noteAt(c, nx); PR.sel = n ? n.s : null; PR.draw(); }
    BEd.render();
    const el = document.querySelector(`#bSteps .bstep[data-i="${nx}"]`); if (el) el.scrollIntoView({ block: 'nearest' });
  });
}, true);
