'use strict';
/* ============================================================
   ÉTAT DU PROJET
   Unités : positions sur la timeline en TEMPS (beats, noires).
            Durées et décalages dans le fichier audio en SECONDES.
   → changer le tempo garde les clips calés sur leur temps
     (comme un clip non-warpé dans Ableton).
   ============================================================ */
const S = {
  bpm: 130, sigNum: 4, sigDen: 4,
  tracks: [],                 // {id,name,color,vol,pan,mute,solo,arm,clips:[...]}
  buffers: new Map(),         // id -> {buf:AudioBuffer, name, peaks:Float32Array(min/max par 256 échantillons)}
  sel: new Set(),             // ids de clips sélectionnés
  selTrack: null,             // piste sélectionnée
  snap: 1,                    // en temps ; 0 = libre
  loop: { on: false, a: 0, b: 16 },
  end: null,                  // marqueur de fin du morceau (temps) ; null = aucun
  autoLoop: true,             // sans boucle ni marqueur FIN : revenir au début quand il n'y a plus de son
  metro: false, countIn: true, follow: true,
  tool: 'ptr',
  focus: 'timeline',          // où agissent Suppr et les flèches : 'timeline' (clips) ou 'editor' (pas / notes)
  pos: 0,                     // tête de lecture (temps)
  playing: false, recording: false,
  view: { pxPerBeat: 32, scrollX: 0, scrollY: 0, trackH: 78 },
  rec: { latencyMs: 0, deviceId: '', stereo: false },
  name: 'Nouveau projet', dirty: false,
};

/* true = « mode PC » affiché sur un téléphone (voir js/tel.js) : zones tactiles plus grandes */
const TEL = document.documentElement.classList.contains('tel');

const TRACK_COLORS = ['--c1', '--c2', '--c3', '--c4', '--c5', '--c6'];
let _id = 1;
const uid = (p) => p + (_id++).toString(36) + Math.random().toString(36).slice(2, 6);

const b2s = (b) => b * 60 / S.bpm;          // temps -> secondes
const s2b = (s) => s * S.bpm / 60;          // secondes -> temps
const beatsPerBar = () => S.sigNum * 4 / S.sigDen;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const dbToGain = (db) => db <= -60 ? 0 : Math.pow(10, db / 20);
const gainToDb = (g) => g <= 0.001 ? -Infinity : 20 * Math.log10(g);
const cssVar = (n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const $ = (id) => document.getElementById(id);

function fmtPos(beat) {
  const bpb = beatsPerBar();
  const b = Math.max(0, beat);
  const bar = Math.floor(b / bpb) + 1;
  const beatIn = b - (bar - 1) * bpb;
  const q = Math.floor(beatIn) + 1;
  const six = Math.floor((beatIn % 1) * 4) + 1;
  return `${bar}.${q}.${six}`;
}
function fmtTime(sec) {
  const s = Math.max(0, sec);
  const m = Math.floor(s / 60);
  return `${m}:${(s - m * 60).toFixed(3).padStart(6, '0')}`;
}

function findClip(id) {
  for (const t of S.tracks) for (const c of t.clips) if (c.id === id) return { clip: c, track: t };
  return null;
}
const trackById = (id) => S.tracks.find((t) => t.id === id);
const clipEnd = (c) => c.start + s2b(c.dur);   // fin en temps

function newTrack(name) {
  const n = S.tracks.length;
  return { id: uid('t'), name: name || `Piste ${n + 1}`, color: TRACK_COLORS[n % TRACK_COLORS.length],
           vol: 0.8, pan: 0, mute: false, solo: false, arm: false, clips: [] };
}
function newClip(bufferId, start, opts = {}) {
  const b = S.buffers.get(bufferId);
  return { id: uid('c'), buf: bufferId, start, offset: 0, dur: b.loopDur || b.buf.duration, gain: 1,
           fadeIn: 0.004, fadeOut: 0.004, name: b.name, ...opts };
}

/* copie profonde d'un clip (les basslines ont un motif : il ne doit pas être partagé entre copies) */
const cloneClip = (c, o = {}) => ({ ...JSON.parse(JSON.stringify(c)), id: uid('c'), ...o });

/* Boucle active : la tête de lecture reste toujours dans la zone [a, b[.
   Hors zone, on la ramène au bon endroit du tour (modulo), jamais pendant un enregistrement micro. */
function loopOn() { return S.loop.on && S.loop.b > S.loop.a && !S.recording; }
function clampToLoop(pos) {   // hors zone → début de la boucle (prévisible)
  if (!loopOn()) return pos;
  return (pos >= S.loop.a && pos < S.loop.b) ? pos : S.loop.a;
}
function keepInLoop() {
  if (!loopOn()) return false;
  const p = clampToLoop(S.pos);
  if (Math.abs(p - S.pos) < 1e-9) return false;
  S.pos = p; Bus.emit('pos');
  if (S.playing && !S.recording) play(S.pos);   // en pleine lecture : on saute dans la zone tout de suite
  return true;
}

/* ---------- petit bus d'évènements ---------- */
const Bus = {
  h: {},
  on(ev, fn) { (this.h[ev] ||= []).push(fn); },
  emit(ev, a) { (this.h[ev] || []).forEach((f) => f(a)); },
};

/* ---------- annuler / rétablir ----------
   On photographie les pistes (sans l'audio : les buffers restent en mémoire). */
const History = {
  undo: [], redo: [], max: 120,
  snap() { return JSON.stringify({ tracks: S.tracks, bpm: S.bpm, sigNum: S.sigNum, sigDen: S.sigDen, loop: S.loop, end: S.end }); },
  push() { this.undo.push(this.snap()); if (this.undo.length > this.max) this.undo.shift(); this.redo.length = 0; markDirty(); },
  restore(str) {
    const o = JSON.parse(str);
    S.tracks = o.tracks; S.bpm = o.bpm; S.sigNum = o.sigNum; S.sigDen = o.sigDen; S.loop = o.loop; S.end = o.end ?? null;
    S.sel.forEach((id) => { if (!findClip(id)) S.sel.delete(id); });
    Bus.emit('tracks'); Bus.emit('tempo'); Bus.emit('edit'); Bus.emit('end');
  },
  doUndo() { if (!this.undo.length) return; this.redo.push(this.snap()); this.restore(this.undo.pop()); markDirty(); status('Annulé'); },
  doRedo() { if (!this.redo.length) return; this.undo.push(this.snap()); this.restore(this.redo.pop()); markDirty(); status('Rétabli'); },
};

function markDirty(v = true) {
  S.dirty = v;
  if (window.studioHost) window.studioHost.setDirty(v);
  const p = $('projName'); if (p) p.textContent = S.name + (v ? ' •' : '');
}
let _stT;
function status(msg, ms = 3500) {
  const el = $('status'); if (!el) return;
  el.textContent = msg; clearTimeout(_stT);
  if (ms) _stT = setTimeout(() => { el.textContent = 'Prêt.'; }, ms);
}
