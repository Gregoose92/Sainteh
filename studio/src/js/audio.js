'use strict';
/* ============================================================
   MOTEUR AUDIO (Web Audio)
   Graphe par piste :  clips → entrée → pan → fader → [analyseurs G/D] → master
   Master :            master → gain → [analyseurs] → sortie
   Lecture : planification par "segments" de timeline. Un segment = un passage
   continu (début → fin de boucle). Tous les clips du segment sont posés d'un coup
   sur l'horloge audio (précision à l'échantillon) ; le segment suivant (retour au
   début de boucle) est posé ~300 ms avant la fin du précédent.
   ============================================================ */
const E = {
  ctx: null, master: null, masterGain: null, metroGain: null,
  nodes: new Map(),       // trackId -> {input,pan,fader,anL,anR}
  masterAn: null,
  sources: [],            // sources planifiées {src,g}
  segs: [], timer: null,
  playFrom: 0,            // temps où la lecture a démarré (pour Stop)
  countInEnd: -Infinity,  // en temps : clics forcés jusqu'ici (décompte)
};

function ensureCtx() {
  if (E.ctx) { if (E.ctx.state === 'suspended') E.ctx.resume(); return E.ctx; }
  const ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  E.ctx = ctx;
  E.masterIn = ctx.createGain();
  E.masterGain = ctx.createGain(); E.masterGain.gain.value = 0.9;
  E.masterIn.connect(E.masterGain);
  E.masterAn = makeMeter(ctx, E.masterGain);
  E.masterGain.connect(ctx.destination);
  E.metroGain = ctx.createGain(); E.metroGain.gain.value = 0.5; E.metroGain.connect(ctx.destination);
  E.previewGain = ctx.createGain(); E.previewGain.gain.value = 0.8; E.previewGain.connect(E.masterIn);
  syncTrackNodes();
  return ctx;
}

function makeMeter(ctx, node) {
  const sp = ctx.createChannelSplitter(2);
  const l = ctx.createAnalyser(), r = ctx.createAnalyser();
  l.fftSize = r.fftSize = 1024;
  node.connect(sp); sp.connect(l, 0); sp.connect(r, 1);
  return { l, r, buf: new Float32Array(1024), pk: [0, 0] };
}
function readMeter(m) {
  if (!m) return [0, 0];
  [m.l, m.r].forEach((a, i) => {
    a.getFloatTimeDomainData(m.buf);
    let p = 0; for (let k = 0; k < m.buf.length; k++) { const v = Math.abs(m.buf[k]); if (v > p) p = v; }
    m.pk[i] = Math.max(p, m.pk[i] * 0.88);   // retombée douce
  });
  return m.pk;
}

/* --- nœuds de piste (créés / supprimés selon S.tracks) --- */
function buildTrackNodes(ctx, dest) {
  const input = ctx.createGain(), pan = ctx.createStereoPanner(), fader = ctx.createGain();
  input.connect(pan); pan.connect(fader); fader.connect(dest);
  return { input, pan, fader };
}
function syncTrackNodes() {
  if (!E.ctx) return;
  const ids = new Set(S.tracks.map((t) => t.id));
  for (const [id, n] of E.nodes) if (!ids.has(id)) { n.fader.disconnect(); E.nodes.delete(id); }
  for (const t of S.tracks) if (!E.nodes.has(t.id)) {
    const n = buildTrackNodes(E.ctx, E.masterIn);
    n.meter = makeMeter(E.ctx, n.fader);
    E.nodes.set(t.id, n);
  }
  applyMix();
}
const anySolo = () => S.tracks.some((t) => t.solo);
const audible = (t) => !t.mute && (!anySolo() || t.solo);
function applyMix() {
  if (!E.ctx) return;
  const now = E.ctx.currentTime;
  for (const t of S.tracks) {
    const n = E.nodes.get(t.id); if (!n) continue;
    n.fader.gain.setTargetAtTime(audible(t) ? t.vol : 0, now, 0.01);
    n.pan.pan.setTargetAtTime(t.pan, now, 0.01);
  }
}

/* --- pose des clips d'une plage de timeline [tlA,tlB] (secondes) à l'instant t0 --- */
function scheduleRange(ctx, nodeMap, tlA, tlB, t0, out, xf = 0.003) {
  const late0 = ctx.currentTime;
  for (const t of S.tracks) {
    const n = nodeMap.get(t.id); if (!n) continue;
    for (const c of t.clips) {
      const B = S.buffers.get(c.buf); if (!B) continue;
      const s = b2s(c.start), e = s + c.dur;
      let o0 = Math.max(tlA, s), o1 = Math.min(tlB, e);
      if (o1 - o0 < 0.002) continue;
      let when = t0 + (o0 - tlA);
      if (when < late0) { const d = late0 - when; when += d; o0 += d; if (o1 - o0 < 0.002) continue; }
      const c0 = o0 - s, c1 = o1 - s;               // en secondes dans le clip
      const src = ctx.createBufferSource(); src.buffer = B.buf;
      const g = ctx.createGain();
      // enveloppe = gain × fondus ; découpes nettes (boucle, démarrage au milieu) → micro-fondu 3 ms
      const fi = Math.max(0.001, c.fadeIn), fo = Math.max(0.001, c.fadeOut);
      const f = (x) => c.gain * Math.max(0, Math.min(1, x / fi, (c.dur - x) / fo));
      const pts = [];
      const cutA = c0 > 0.0005, cutB = c1 < c.dur - 0.0005;
      pts.push([c0, cutA ? 0 : f(c0)]);
      if (cutA) pts.push([Math.min(c0 + xf, c1), f(Math.min(c0 + xf, c1))]);
      if (fi > c0 && fi < c1) pts.push([fi, f(fi)]);
      if (c.dur - fo > c0 && c.dur - fo < c1) pts.push([c.dur - fo, f(c.dur - fo)]);
      if (cutB) pts.push([Math.max(c1 - 0.003, c0), f(Math.max(c1 - 0.003, c0))]);
      pts.push([c1, cutB ? 0 : f(c1)]);
      pts.sort((a, b) => a[0] - b[0]);
      g.gain.setValueAtTime(pts[0][1], when);
      for (let i = 1; i < pts.length; i++) g.gain.linearRampToValueAtTime(pts[i][1], when + (pts[i][0] - c0));
      src.connect(g); g.connect(n.input);
      src.start(when, c.offset + c0, c1 - c0);
      const rec = { src, g }; out.push(rec);
      src.onended = () => { const i = out.indexOf(rec); if (i >= 0) out.splice(i, 1); g.disconnect(); };
    }
  }
}

/* --- transport --- */
function loopActive() { return S.loop.on && !S.recording && S.loop.b > S.loop.a; }
function endActive() { return S.end != null && S.end > 0 && !S.recording; }
/* Fin automatique : quand il n'y a plus rien à jouer. Fin du dernier son arrondie à la mesure au-dessus
   (une petite queue de son de moins d'un quart de temps ne pousse pas une mesure de plus).
   0 = projet vide → pas de boucle. */
function autoEndBeat() {
  if (!S.autoLoop || S.recording) return 0;
  const e = s2b(projectEndSec()); if (e <= 0.01) return 0;
  const bpb = beatsPerBar();
  return Math.max(bpb, Math.ceil((e - 0.25) / bpb) * bpb);
}
/* Où la lecture "rebondit" : la boucle d'abord, puis le marqueur FIN, puis la fin du contenu (retour au début). */
function makeSeg(tlA, t0, xf) {
  let tlB = Infinity, wrap = null;
  if (loopActive() && tlA < b2s(S.loop.b) - 0.001) { tlB = b2s(S.loop.b); wrap = S.loop.a; }
  else if (endActive() && tlA < b2s(S.end) - 0.001) { tlB = b2s(S.end); wrap = 0; }
  else if (!endActive() && !loopActive()) { const a = autoEndBeat(); if (a && tlA < b2s(a) - 0.001) { tlB = b2s(a); wrap = 0; } }
  const endTl = tlB === Infinity ? projectEndSec() + 1 : tlB;
  scheduleRange(E.ctx, E.nodes, tlA, endTl, t0, E.sources, xf);
  return { tlA, tlB, t0, wrap, metroNext: Math.ceil(s2b(tlA) - 1e-6) };
}
function projectEndSec() {
  let e = 0; for (const t of S.tracks) for (const c of t.clips) e = Math.max(e, b2s(c.start) + c.dur);
  return e;
}

function play(fromBeat = S.pos, prerollBeats = 0) {
  const ctx = ensureCtx();
  stopSources();
  const t0 = ctx.currentTime + 0.06;
  E.playFrom = fromBeat; E.lastClick = -1;
  E.segs = [makeSeg(b2s(fromBeat - prerollBeats), t0)];
  S.playing = true;
  clearInterval(E.timer); E.timer = setInterval(tick, 20);
  Bus.emit('transport');
  return { t0, tlA: b2s(fromBeat - prerollBeats) };
}
function stop(returnToStart = true) {
  if (!S.playing) { if (returnToStart) { S.pos = 0; Bus.emit('pos'); } return; }
  stopSources();
  clearInterval(E.timer); E.timer = null;
  S.playing = false; E.segs = []; E.countInEnd = -Infinity;
  if (returnToStart) S.pos = E.playFrom;
  Bus.emit('transport'); Bus.emit('pos');
}
function stopSources() {
  if (!E.ctx) return;
  const now = E.ctx.currentTime;
  for (const { src, g } of E.sources.splice(0)) {
    try { g.gain.cancelScheduledValues(now); g.gain.setValueAtTime(g.gain.value, now); g.gain.linearRampToValueAtTime(0, now + 0.012); src.stop(now + 0.015); } catch (_) {}
  }
}
// relance à la position courante (après une édition pendant la lecture)
/* Après une modification pendant la lecture : REMPLACEMENT À CHAUD, sans arrêter la lecture.
   À l'instant tSwap (dans 25 ms), les anciens sons s'effacent en 15 ms pendant que les nouveaux, posés
   exactement au même endroit de la timeline, montent en 15 ms (fondu croisé). Un clip inchangé donne
   le même signal des deux côtés : la transition est inaudible. L'horloge du morceau ne bouge pas. */
const XFADE = 0.015;
function relaunch() {
  if (!S.playing || S.recording || S.noteRec || !E.segs.length) return;
  const ctx = E.ctx, tSwap = ctx.currentTime + 0.025;
  let seg = E.segs[0]; if (E.segs[1] && tSwap >= E.segs[1].t0) seg = E.segs[1];
  let tl = seg.tlA + Math.max(0, tSwap - seg.t0);
  if (seg.tlB !== Infinity && tl >= seg.tlB) tl = b2s(seg.wrap ?? 0) + (tl - seg.tlB);   // pile au rebouclage
  for (const { src, g } of E.sources.splice(0)) {
    try {
      if (g.gain.cancelAndHoldAtTime) g.gain.cancelAndHoldAtTime(tSwap); else { g.gain.cancelScheduledValues(tSwap); g.gain.setValueAtTime(g.gain.value, tSwap); }
      g.gain.linearRampToValueAtTime(0, tSwap + XFADE); src.stop(tSwap + XFADE + 0.005);
    } catch (_) {}
  }
  E.segs = [makeSeg(tl, tSwap, XFADE)];     // les clics déjà posés ne sont pas doublés (garde E.lastClick)
}

function tlNow() {
  if (!S.playing || !E.segs.length) return b2s(S.pos);
  const now = E.ctx.currentTime;
  let seg = E.segs[0];
  if (E.segs[1] && now >= E.segs[1].t0) seg = E.segs[1];
  return seg.tlA + Math.max(0, now - seg.t0);
}
function tick() {
  const ctx = E.ctx, now = ctx.currentTime;
  if (E.segs[1] && now >= E.segs[1].t0) E.segs.shift();   // passage au tour suivant (la vue, elle, ne bouge pas si tu travailles)
  const cur = E.segs[0];
  // préparer le tour de boucle suivant
  if (cur.tlB !== Infinity && E.segs.length === 1) {
    const end = cur.t0 + (cur.tlB - cur.tlA);
    if (now > end - 0.3) E.segs.push(makeSeg(b2s(cur.wrap ?? 0), end));
  }
  // métronome (+ décompte forcé)
  for (const seg of E.segs) {
    for (;;) {
      const k = seg.metroNext, tl = b2s(k);
      if (tl >= seg.tlB - 1e-6) break;
      const when = seg.t0 + (tl - seg.tlA);
      if (when > now + 0.15) break;
      if ((S.metro || k < E.countInEnd) && when >= now - 0.01 && when > (E.lastClick ?? -1) + 0.02) { click(when, ((k % beatsPerBar()) + beatsPerBar()) % beatsPerBar() === 0); E.lastClick = when; }
      seg.metroNext++;
    }
  }
  const p = s2b(tlNow());
  S.pos = p;
  Bus.emit('pos');
}
function click(when, accent) {
  const ctx = E.ctx;
  const o = ctx.createOscillator(), g = ctx.createGain();
  o.frequency.value = accent ? 1760 : 1180;
  g.gain.setValueAtTime(0, when);
  g.gain.linearRampToValueAtTime(accent ? 0.9 : 0.55, when + 0.001);
  g.gain.exponentialRampToValueAtTime(0.0008, when + 0.045);
  o.connect(g); g.connect(E.metroGain); o.start(when); o.stop(when + 0.06);
}

/* --- écoute d'un son de la bibliothèque --- */
let _prev = null;
function preview(buf) {
  const ctx = ensureCtx();
  if (_prev) try { _prev.stop(); } catch (_) {}
  const s = ctx.createBufferSource(); s.buffer = buf; s.connect(E.previewGain); s.start(); _prev = s;
}

/* --- formes d'onde : min/max par blocs de 256 échantillons --- */
const PEAK_BLOCK = 256;
function computePeaks(buf) {
  const n = Math.ceil(buf.length / PEAK_BLOCK), out = new Float32Array(n * 2);
  const chs = []; for (let c = 0; c < buf.numberOfChannels; c++) chs.push(buf.getChannelData(c));
  for (let i = 0; i < n; i++) {
    let mn = 1, mx = -1; const a = i * PEAK_BLOCK, b = Math.min(buf.length, a + PEAK_BLOCK);
    for (const d of chs) for (let k = a; k < b; k++) { const v = d[k]; if (v < mn) mn = v; if (v > mx) mx = v; }
    out[i * 2] = mn; out[i * 2 + 1] = mx;
  }
  return out;
}
/* fin AUDIBLE d'un son : dernier bloc au-dessus de −40 dB sous la crête.
   Sert à coller « à la suite » sans compter la queue presque muette (un kick de 0,5 s sonne ~0,42 s). */
function audibleEnd(peaks, sr) {
  const n = peaks.length / 2; let pk = 0;
  for (let i = 0; i < peaks.length; i++) pk = Math.max(pk, Math.abs(peaks[i]));
  const th = pk * 0.01;
  for (let i = n - 1; i >= 0; i--) if (Math.max(-peaks[i * 2], peaks[i * 2 + 1]) > th) return (i + 1) * PEAK_BLOCK / sr;
  return 0;
}
function addBuffer(buf, name, id = uid('b')) {
  const peaks = computePeaks(buf);
  S.buffers.set(id, { buf, name, peaks, audEnd: audibleEnd(peaks, buf.sampleRate) });
  return id;
}
async function decodeFile(file) {
  const ctx = ensureCtx();
  const ab = await file.arrayBuffer();
  return await ctx.decodeAudioData(ab);
}

/* --- rendu hors-ligne du mix (export WAV) --- */
async function renderMix(fromBeat, toBeat, sr = 48000) {
  const tlA = b2s(fromBeat), tlB = b2s(toBeat);
  const len = Math.ceil((tlB - tlA) * sr) + 1;
  const oc = new OfflineAudioContext(2, len, sr);
  const mIn = oc.createGain(); const mG = oc.createGain(); mG.gain.value = E.masterGain ? E.masterGain.gain.value : 0.9;
  mIn.connect(mG); mG.connect(oc.destination);
  const map = new Map();
  for (const t of S.tracks) {
    const n = buildTrackNodes(oc, mIn);
    n.fader.gain.value = audible(t) ? t.vol : 0; n.pan.pan.value = t.pan;
    map.set(t.id, n);
  }
  scheduleRange(oc, map, tlA, tlB, 0, []);
  return await oc.startRendering();
}

/* --- encodage WAV (PCM 16 ou 24 bits) --- */
function encodeWav(buf, bits = 24) {
  const nch = buf.numberOfChannels, sr = buf.sampleRate, n = buf.length, bps = bits / 8;
  const data = n * nch * bps, ab = new ArrayBuffer(44 + data), v = new DataView(ab);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, 'RIFF'); v.setUint32(4, 36 + data, true); w(8, 'WAVE'); w(12, 'fmt ');
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, nch, true); v.setUint32(24, sr, true);
  v.setUint32(28, sr * nch * bps, true); v.setUint16(32, nch * bps, true); v.setUint16(34, bits, true);
  w(36, 'data'); v.setUint32(40, data, true);
  const chs = []; for (let c = 0; c < nch; c++) chs.push(buf.getChannelData(c));
  let o = 44; const max = bits === 16 ? 32767 : 8388607;
  for (let i = 0; i < n; i++) for (let c = 0; c < nch; c++) {
    const s = Math.round(clamp(chs[c][i], -1, 1) * max);
    if (bits === 16) { v.setInt16(o, s, true); o += 2; }
    else { v.setUint8(o, s & 255); v.setUint8(o + 1, (s >> 8) & 255); v.setUint8(o + 2, (s >> 16) & 255); o += 3; }
  }
  return new Blob([ab], { type: 'audio/wav' });
}
