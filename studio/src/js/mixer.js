'use strict';
/* ============================================================
   EN-TÊTES DE PISTES + MIXEUR
   Fader : position p ∈ [0,1] → gain = 1,41·p²  (haut = +3 dB, 0 dB vers 84 %)
   ============================================================ */
const VMAX = 1.4125;
const volToPos = (g) => Math.sqrt(clamp(g, 0, VMAX) / VMAX);
const posToVol = (p) => VMAX * clamp(p, 0, 1) ** 2;
const fmtDb = (g) => { const d = gainToDb(g); return d === -Infinity ? '−∞' : (d > 0 ? '+' : '') + d.toFixed(1); };
const fmtPan = (p) => Math.abs(p) < 0.01 ? 'C' : (p < 0 ? 'G' : 'D') + Math.round(Math.abs(p) * 100);

/* glisser vertical/horizontal générique (potards, faders) */
function dragValue(el, { get, set, axis = 'y', range = 160, fine = 4, reset, onStart, onEnd }) {
  el.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    e.preventDefault(); e.stopPropagation(); el.setPointerCapture(e.pointerId);
    const v0 = get(), p0 = axis === 'y' ? e.clientY : e.clientX;
    onStart && onStart();
    const mv = (ev) => {
      const d = axis === 'y' ? p0 - ev.clientY : ev.clientX - p0;
      set(clamp(v0 + d / (range * (ev.shiftKey ? fine : 1)), 0, 1));
    };
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); onEnd && onEnd(); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  });
  if (reset) el.addEventListener('dblclick', (e) => { e.stopPropagation(); reset(); });
}

const Mix = {
  els: new Map(),   // trackId -> {head, strip, ...}
  init() {
    Bus.on('tracks', () => this.render());
    Bus.on('mixval', (id) => this.refresh(id));
    Bus.on('scroll', () => { $('headInner') && ($('headInner').style.transform = `translateY(${-S.view.scrollY}px)`); });
    Bus.on('sel', () => this.refreshSel());
    const loop = () => { requestAnimationFrame(loop); try { this.meters(); } catch (_) {} };
    requestAnimationFrame(loop);
  },

  render() {
    const hl = $('headList'), st = $('strips');
    hl.innerHTML = '<div class="headinner" id="headInner"></div>'; st.innerHTML = '';
    const hi = $('headInner'); hi.style.transform = `translateY(${-S.view.scrollY}px)`;
    this.els.clear();
    S.tracks.forEach((t, i) => {
      const e = {};
      /* ----- en-tête dans l'arrangement ----- */
      const h = document.createElement('div');
      h.className = 'thead'; h.style.top = i * S.view.trackH + 'px'; h.style.height = S.view.trackH + 'px';
      h.style.setProperty('--tc', `var(${t.color})`);
      h.innerHTML = `<div class="stripe"></div><div class="tb">
        <div class="r1"><span class="tname" title="Double-clic pour renommer">${esc(t.name)}</span>
          <button class="tbtn m" title="Muet">M</button><button class="tbtn s" title="Solo">S</button>
          <button class="tbtn a" title="Armer pour l'enregistrement">●</button><button class="tbtn x" title="Supprimer la piste">✕</button></div>
        <div class="r2"><div class="hslider" title="Volume (double-clic : défaut)"><i></i><span></span></div><div class="knob sm" title="Panoramique (double-clic : centre)"></div></div>
        <div class="vu-h"><i></i></div></div>`;
      hi.appendChild(h);
      e.head = h; e.hs = h.querySelector('.hslider'); e.hpan = h.querySelector('.knob'); e.hvu = h.querySelector('.vu-h i');
      h.addEventListener('pointerdown', () => selectTrack(t.id));
      h.querySelector('.tname').addEventListener('dblclick', () => renameTrack(t));
      this.bindButtons(h, t);
      h.querySelector('.tbtn.x').onclick = (ev) => { ev.stopPropagation(); deleteTrack(t); };
      this.bindVol(e.hs, t, 'x');
      this.bindPan(e.hpan, t);

      /* ----- tranche de console ----- */
      const s = document.createElement('div');
      s.className = 'strip'; s.style.setProperty('--tc', `var(${t.color})`);
      s.innerHTML = `<div class="sname" title="${esc(t.name)}">${esc(t.name)}</div>
        <div class="knob" title="Panoramique"></div><div class="dbv pan"></div>
        <div class="fwrap"><div class="fader" title="Volume (Maj = précis, double-clic = défaut)"><i></i></div><div class="vu"><i></i><i></i></div></div>
        <div class="dbv vol"></div>
        <div class="ms"><button class="tbtn m">M</button><button class="tbtn s">S</button><button class="tbtn a">●</button></div>`;
      st.appendChild(s);
      e.strip = s; e.fader = s.querySelector('.fader'); e.span = s.querySelector('.knob'); e.vu = s.querySelectorAll('.vu i');
      s.addEventListener('pointerdown', () => selectTrack(t.id));
      s.querySelector('.sname').addEventListener('dblclick', () => renameTrack(t));
      this.bindButtons(s, t);
      this.bindVol(e.fader, t, 'y');
      this.bindPan(e.span, t);
      this.els.set(t.id, e);
      this.refresh(t.id);
    });
    // master
    const m = document.createElement('div'); m.className = 'strip master';
    m.innerHTML = `<div class="sname">MASTER</div><div class="fwrap"><div class="fader" title="Volume master"><i></i></div><div class="vu"><i></i><i></i></div></div><div class="dbv vol"></div>`;
    st.appendChild(m);
    this.master = { fader: m.querySelector('.fader'), vu: m.querySelectorAll('.vu i'), lbl: m.querySelector('.vol') };
    dragValue(this.master.fader, {
      get: () => volToPos(E.masterGain ? E.masterGain.gain.value : 0.9), range: 150,
      set: (p) => { ensureCtx(); E.masterGain.gain.value = posToVol(p); this.refreshMaster(); },
      reset: () => { ensureCtx(); E.masterGain.gain.value = 0.9; this.refreshMaster(); },
    });
    this.refreshMaster();
    this.refreshSel();
  },
  bindButtons(root, t) {
    root.querySelectorAll('.tbtn.m').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); t.mute = !t.mute; applyMix(); this.refreshAll(); markDirty(); });
    root.querySelectorAll('.tbtn.s').forEach((b) => b.onclick = (ev) => {
      ev.stopPropagation();
      if (ev.ctrlKey) t.solo = !t.solo; else { const on = !t.solo; S.tracks.forEach((o) => o.solo = false); t.solo = on; }   // Ctrl = solo additif
      applyMix(); this.refreshAll(); markDirty();
    });
    root.querySelectorAll('.tbtn.a').forEach((b) => b.onclick = (ev) => { ev.stopPropagation(); armTrack(t, !t.arm); });
  },
  bindVol(el, t, axis) {
    let pushed;
    dragValue(el, {
      axis, range: axis === 'y' ? 150 : 140,
      get: () => volToPos(t.vol),
      set: (p) => { t.vol = posToVol(p); applyMix(); this.refresh(t.id); },
      onStart: () => { pushed = false; History.push(); },
      reset: () => { History.push(); t.vol = 0.8; applyMix(); this.refresh(t.id); },
    });
  },
  bindPan(el, t) {
    dragValue(el, {
      range: 120,
      get: () => (t.pan + 1) / 2,
      set: (p) => { t.pan = Math.abs(p - 0.5) < 0.015 ? 0 : p * 2 - 1; applyMix(); this.refresh(t.id); },
      onStart: () => History.push(),
      reset: () => { History.push(); t.pan = 0; applyMix(); this.refresh(t.id); },
    });
  },
  refresh(id) {
    const t = trackById(id), e = this.els.get(id); if (!t || !e) return;
    const p = volToPos(t.vol);
    e.hs.firstElementChild.style.width = (p * 100) + '%';
    e.hs.lastElementChild.textContent = fmtDb(t.vol) + ' dB';
    e.fader.firstElementChild.style.top = `calc(6px + ${(1 - p)} * (100% - 12px))`;
    e.strip.querySelector('.vol').textContent = fmtDb(t.vol);
    e.strip.querySelector('.pan').textContent = fmtPan(t.pan);
    [e.hpan, e.span].forEach((k) => k.style.setProperty('--a', (t.pan * 135) + 'deg'));
    [e.head, e.strip].forEach((r) => {
      r.querySelectorAll('.tbtn.m').forEach((b) => b.setAttribute('aria-pressed', t.mute));
      r.querySelectorAll('.tbtn.s').forEach((b) => b.setAttribute('aria-pressed', t.solo));
      r.querySelectorAll('.tbtn.a').forEach((b) => b.setAttribute('aria-pressed', t.arm));
    });
    e.head.style.opacity = audible(t) ? 1 : 0.6;
  },
  refreshAll() { S.tracks.forEach((t) => this.refresh(t.id)); TL.dirty = true; },
  refreshMaster() {
    const g = E.masterGain ? E.masterGain.gain.value : 0.9, p = volToPos(g);
    this.master.fader.firstElementChild.style.top = `calc(6px + ${(1 - p)} * (100% - 12px))`;
    this.master.lbl.textContent = fmtDb(g);
  },
  refreshSel() { this.els.forEach((e, id) => { e.head.classList.toggle('sel', S.selTrack === id); }); },
  meters() {
    if (!E.ctx) return;
    const H = (el, v) => { el.style.height = Math.min(100, Math.max(0, (gainToDb(v) + 60) / 63 * 100)) + '%'; };
    this.els.forEach((e, id) => {
      const n = E.nodes.get(id); if (!n) return;
      let [l, r] = readMeter(n.meter);
      const t = trackById(id);
      if (t && t.arm && Rec.inMeter) { const [il, ir] = readMeter(Rec.inMeter); const m = Math.max(il, ir); l = Math.max(l, m); r = Math.max(r, m); }  // niveau d'entrée micro
      H(e.vu[0], l); H(e.vu[1], r);
      e.hvu.style.width = Math.min(100, Math.max(0, (gainToDb(Math.max(l, r)) + 60) / 63 * 100)) + '%';
    });
    if (this.master) { const [l, r] = readMeter(E.masterAn); H(this.master.vu[0], l); H(this.master.vu[1], r); }
  },
};

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

/* ---------- actions pistes ---------- */
function addTrack(name) {
  History.push();
  const t = newTrack(name); S.tracks.push(t);
  syncTrackNodes(); selectTrack(t.id); Bus.emit('tracks');
  return t;
}
function deleteTrack(t) {
  History.push();
  t.clips.forEach((c) => S.sel.delete(c.id));
  S.tracks.splice(S.tracks.indexOf(t), 1);
  syncTrackNodes(); Bus.emit('tracks'); relaunch();
  status(`Piste « ${t.name} » supprimée (Ctrl+Z pour annuler)`);
}
async function renameTrack(t) {
  const n = await ask('Nom de la piste', t.name);
  if (n != null && n.trim()) { History.push(); t.name = n.trim(); Bus.emit('tracks'); }
}
function selectTrack(id) { if (S.selTrack !== id) { S.selTrack = id; Bus.emit('sel'); TL.dirty = true; } }
function armTrack(t, on) {
  S.tracks.forEach((o) => { o.arm = false; });   // une seule piste armée à la fois
  t.arm = on;
  Mix.refreshAll(); Bus.emit('arm');
  if (on) Rec.prepare();
}
