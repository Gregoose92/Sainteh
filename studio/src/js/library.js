'use strict';
/* ============================================================
   BIBLIOTHÈQUE : sons de départ synthétisés (aucun fichier à fournir)
   Fabriqués à la volée avec un OfflineAudioContext. Les boucles sont
   rendues AU TEMPO DU PROJET, donc toujours calées sur la grille.
   ============================================================ */
const LIB_SR = 44100;

async function renderSynth(dur, fn) {
  const oc = new OfflineAudioContext(2, Math.ceil(dur * LIB_SR), LIB_SR);
  const out = oc.createGain(); out.gain.value = 0.62; out.connect(oc.destination);   // marge pour le mix
  fn(oc, out);
  return await oc.startRendering();
}
function noiseBuf(ctx, dur = 1) {
  const b = ctx.createBuffer(1, Math.ceil(dur * ctx.sampleRate), ctx.sampleRate), d = b.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  return b;
}
const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

/* ---------- voix de batterie (planifiables à un instant t) ---------- */
const V = {
  kick(c, o, t, lvl = 1) {
    const s = c.createOscillator(), g = c.createGain();
    s.frequency.setValueAtTime(160, t); s.frequency.exponentialRampToValueAtTime(48, t + 0.11);
    g.gain.setValueAtTime(lvl, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.42);
    s.connect(g); g.connect(o); s.start(t); s.stop(t + 0.45);
    const n = c.createBufferSource(); n.buffer = noiseBuf(c, 0.02);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 2500;
    const ng = c.createGain(); ng.gain.setValueAtTime(0.35 * lvl, t); ng.gain.exponentialRampToValueAtTime(0.001, t + 0.012);
    n.connect(hp); hp.connect(ng); ng.connect(o); n.start(t);
  },
  k808(c, o, t) {
    const s = c.createOscillator(), g = c.createGain(), ws = c.createWaveShaper();
    const cv = new Float32Array(256); for (let i = 0; i < 256; i++) { const x = i / 128 - 1; cv[i] = Math.tanh(2.2 * x); } ws.curve = cv;
    s.frequency.setValueAtTime(95, t); s.frequency.exponentialRampToValueAtTime(46, t + 0.18);
    g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1.4);
    s.connect(ws); ws.connect(g); g.connect(o); s.start(t); s.stop(t + 1.5);
  },
  snare(c, o, t, lvl = 1) {
    const n = c.createBufferSource(); n.buffer = noiseBuf(c, 0.3);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1900; bp.Q.value = 0.7;
    const g = c.createGain(); g.gain.setValueAtTime(0.7 * lvl, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.2);
    n.connect(bp); bp.connect(g); g.connect(o); n.start(t);
    const s = c.createOscillator(), sg = c.createGain(); s.type = 'triangle';
    s.frequency.setValueAtTime(220, t); s.frequency.exponentialRampToValueAtTime(170, t + 0.08);
    sg.gain.setValueAtTime(0.5 * lvl, t); sg.gain.exponentialRampToValueAtTime(0.001, t + 0.12);
    s.connect(sg); sg.connect(o); s.start(t); s.stop(t + 0.15);
  },
  clap(c, o, t, lvl = 1) {
    const n = c.createBufferSource(); n.buffer = noiseBuf(c, 0.4);
    const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.frequency.value = 1300; bp.Q.value = 1.2;
    const g = c.createGain(); g.gain.setValueAtTime(0, t);
    [0, 0.011, 0.022].forEach((d) => { g.gain.setValueAtTime(0.8 * lvl, t + d); g.gain.exponentialRampToValueAtTime(0.1, t + d + 0.009); });
    g.gain.setValueAtTime(0.6 * lvl, t + 0.031); g.gain.exponentialRampToValueAtTime(0.001, t + 0.26);
    n.connect(bp); bp.connect(g); g.connect(o); n.start(t);
  },
  hat(c, o, t, open = false, lvl = 1) {
    const n = c.createBufferSource(); n.buffer = noiseBuf(c, 0.5);
    const hp = c.createBiquadFilter(); hp.type = 'highpass'; hp.frequency.value = 7200;
    const pk = c.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 10000; pk.gain.value = 6;
    const g = c.createGain(); const d = open ? 0.38 : 0.055;
    g.gain.setValueAtTime(0.45 * lvl, t); g.gain.exponentialRampToValueAtTime(0.001, t + d);
    n.connect(hp); hp.connect(pk); pk.connect(g); g.connect(o); n.start(t); n.stop(t + d + 0.02);
  },
  rim(c, o, t) {
    const s = c.createOscillator(), g = c.createGain(), bp = c.createBiquadFilter();
    s.type = 'square'; s.frequency.value = 1700; bp.type = 'bandpass'; bp.frequency.value = 1700; bp.Q.value = 4;
    g.gain.setValueAtTime(0.6, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    s.connect(bp); bp.connect(g); g.connect(o); s.start(t); s.stop(t + 0.05);
  },
  tom(c, o, t, f = 140) {
    const s = c.createOscillator(), g = c.createGain();
    s.frequency.setValueAtTime(f * 1.4, t); s.frequency.exponentialRampToValueAtTime(f, t + 0.08);
    g.gain.setValueAtTime(0.8, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.45);
    s.connect(g); g.connect(o); s.start(t); s.stop(t + 0.5);
  },
};

/* ---------- 303 : dent de scie + passe-bas résonant, accent et glissé ---------- */
function acidLine(c, o, t0, steps, stepDur, opts = {}) {
  const osc = c.createOscillator(); osc.type = opts.wave || 'sawtooth';
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = opts.res ?? 17;
  const amp = c.createGain(); amp.gain.value = 0;
  const ws = c.createWaveShaper(); const cv = new Float32Array(512);
  for (let i = 0; i < 512; i++) { const x = i / 256 - 1; cv[i] = Math.tanh(1.6 * x); } ws.curve = cv;
  osc.connect(lp); lp.connect(ws); ws.connect(amp); amp.connect(o);
  const cut = opts.cutoff ?? 380, env = opts.env ?? 2600;
  steps.forEach((st, i) => {
    if (!st) return;
    const t = t0 + i * stepDur, acc = st.a ? 1.5 : 1;
    const prev = steps[i - 1];
    if (prev && prev.s) { osc.frequency.setValueAtTime(mtof(prev.n), t); osc.frequency.linearRampToValueAtTime(mtof(st.n), t + stepDur * 0.5); }
    else osc.frequency.setValueAtTime(mtof(st.n), t);
    lp.frequency.cancelScheduledValues(t);
    lp.frequency.setValueAtTime(cut + env * acc, t);
    lp.frequency.exponentialRampToValueAtTime(cut, t + (st.a ? 0.14 : 0.24));
    if (!(prev && prev.s)) { amp.gain.setValueAtTime(0, t); amp.gain.linearRampToValueAtTime(0.32 * acc, t + 0.003); }
    const len = st.s ? stepDur * 1.02 : stepDur * 0.62;
    if (!st.s) { amp.gain.setValueAtTime(0.32 * acc, t + len - 0.006); amp.gain.linearRampToValueAtTime(0, t + len); }
  });
  osc.start(t0); osc.stop(t0 + steps.length * stepDur + 0.05);
}

function chord(c, o, t, notes, dur, { type = 'sawtooth', att = 0.004, rel = 0.3, cut = 2400, envAmt = 3000, lvl = 0.16, det = 9 } = {}) {
  const lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.Q.value = 3;
  lp.frequency.setValueAtTime(cut + envAmt, t); lp.frequency.exponentialRampToValueAtTime(cut, t + Math.min(0.35, dur));
  const g = c.createGain(); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(lvl, t + att);
  g.gain.setValueAtTime(lvl, t + dur); g.gain.linearRampToValueAtTime(0, t + dur + rel);
  lp.connect(g); g.connect(o);
  for (const n of notes) for (const d of [-det, 0, det]) {
    const s = c.createOscillator(); s.type = type; s.frequency.value = mtof(n); s.detune.value = d;
    const p = c.createStereoPanner(); p.pan.value = d / (det * 1.6 || 1);
    s.connect(p); p.connect(lp); s.start(t); s.stop(t + dur + rel + 0.05);
  }
}

/* ---------- motifs ---------- */
const ACID_PAT = [
  { n: 33, a: 1 }, null, { n: 45 }, { n: 33, s: 1 }, { n: 36 }, null, { n: 33, a: 1 }, { n: 43, s: 1 },
  { n: 45 }, null, { n: 33 }, { n: 31, a: 1 }, null, { n: 33, s: 1 }, { n: 36 }, { n: 40, a: 1 },
];

/* ---------- catalogue ---------- */
const LIB = [
  { cat: 'Batterie', items: [
    ['kick', 'Kick techno', () => renderSynth(0.5, (c, o) => V.kick(c, o, 0))],
    ['k808', 'Kick 808 long', () => renderSynth(1.5, (c, o) => V.k808(c, o, 0))],
    ['snare', 'Caisse claire', () => renderSynth(0.3, (c, o) => V.snare(c, o, 0))],
    ['clap', 'Clap', () => renderSynth(0.35, (c, o) => V.clap(c, o, 0))],
    ['hatc', 'Charley fermé', () => renderSynth(0.1, (c, o) => V.hat(c, o, 0, false))],
    ['hato', 'Charley ouvert', () => renderSynth(0.45, (c, o) => V.hat(c, o, 0, true))],
    ['rim', 'Rimshot', () => renderSynth(0.08, (c, o) => V.rim(c, o, 0))],
    ['tom', 'Tom', () => renderSynth(0.5, (c, o) => V.tom(c, o, 0))],
  ] },
  { cat: 'Boucles (au tempo)', loop: true, items: [
    ['lkick', 'Kick 4/4 · 1 mes.', (bpm) => { const q = 60 / bpm; return renderSynth(q * 4, (c, o) => { for (let i = 0; i < 4; i++) V.kick(c, o, i * q); }); }],
    ['lhats', 'Charleys · 1 mes.', (bpm) => { const q = 60 / bpm, s = q / 4; return renderSynth(q * 4, (c, o) => {
        for (let i = 0; i < 16; i++) { if (i % 4 === 2) V.hat(c, o, i * s, true, 0.8); else if (i % 2 === 1) V.hat(c, o, i * s, false, 0.55 + 0.2 * (i % 4 === 3)); } }); }],
    ['lclap', 'Clap 2 & 4 · 1 mes.', (bpm) => { const q = 60 / bpm; return renderSynth(q * 4, (c, o) => { V.clap(c, o, q); V.clap(c, o, q * 3); }); }],
    ['lgroove', 'Groove techno · 2 mes.', (bpm) => { const q = 60 / bpm, s = q / 4; return renderSynth(q * 8, (c, o) => {
        for (let i = 0; i < 32; i++) { const t = i * s;
          if (i % 4 === 0) V.kick(c, o, t);
          if (i % 8 === 4) V.clap(c, o, t, 0.8);
          if (i % 4 === 2) V.hat(c, o, t, true, 0.6); else V.hat(c, o, t, false, i % 2 ? 0.5 : 0.25);
          if (i === 30 || i === 14) V.rim(c, o, t); } }); }],
    ['lacid', 'Acid 303 · 1 mes.', (bpm) => { const q = 60 / bpm; return renderSynth(q * 4 + 0.1, (c, o) => acidLine(c, o, 0, ACID_PAT, q / 4)); }],
    ['lacid2', 'Acid 303 ouvert · 2 mes.', (bpm) => { const q = 60 / bpm; return renderSynth(q * 8 + 0.1, (c, o) => acidLine(c, o, 0, [...ACID_PAT, ...ACID_PAT.map((s) => s && { ...s, n: s.n + (s.a ? 12 : 0) })], q / 4, { cutoff: 700, env: 3800, res: 20 })); }],
    ['lchords', 'Accords dub · 2 mes.', (bpm) => { const q = 60 / bpm; return renderSynth(q * 8 + 0.6, (c, o) => {
        const fb = c.createDelay(2); fb.delayTime.value = q * 0.75; const fg = c.createGain(); fg.gain.value = 0.42; const lp = c.createBiquadFilter(); lp.frequency.value = 1800;
        const bus = c.createGain(); bus.connect(o); bus.connect(fb); fb.connect(lp); lp.connect(fg); fg.connect(fb); fg.connect(o);
        [[0, [57, 60, 64]], [3, [57, 60, 64]], [4.5, [55, 59, 62]]].forEach(([b, n]) => chord(c, bus, b * q, n, q * 0.3, { cut: 700, envAmt: 2200, rel: 0.15 })); }); }],
  ] },
  { cat: 'Basses & synthés', items: [
    ['acidA', 'Acid note (La)', () => renderSynth(0.4, (c, o) => acidLine(c, o, 0, [{ n: 45, a: 1 }], 0.3))],
    ['sub', 'Sub basse (La)', () => renderSynth(1.2, (c, o) => { const s = c.createOscillator(), g = c.createGain(); s.frequency.value = mtof(33);
        g.gain.setValueAtTime(0, 0); g.gain.linearRampToValueAtTime(0.7, 0.01); g.gain.setValueAtTime(0.7, 0.9); g.gain.linearRampToValueAtTime(0, 1.15); s.connect(g); g.connect(o); s.start(0); s.stop(1.2); })],
    ['stab', 'Stab mineur', () => renderSynth(0.8, (c, o) => chord(c, o, 0, [57, 60, 64], 0.18, { cut: 900 }))],
    ['pad', 'Pad (La m)', () => renderSynth(5, (c, o) => chord(c, o, 0, [45, 57, 60, 64, 67], 3.2, { att: 1.2, rel: 1.6, cut: 1200, envAmt: 200, lvl: 0.09, det: 14 }))],
    ['pluck', 'Pluck (Mi)', () => renderSynth(0.6, (c, o) => chord(c, o, 0, [76], 0.05, { type: 'square', cut: 800, envAmt: 5000, lvl: 0.2, rel: 0.4, det: 4 }))],
  ] },
  { cat: 'FX', items: [
    ['riser', 'Montée · 2 mes.', (bpm) => { const L = 60 / bpm * 8; return renderSynth(L, (c, o) => {
        const n = c.createBufferSource(); n.buffer = noiseBuf(c, L); const bp = c.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 3;
        bp.frequency.setValueAtTime(200, 0); bp.frequency.exponentialRampToValueAtTime(9000, L); const g = c.createGain();
        g.gain.setValueAtTime(0.001, 0); g.gain.exponentialRampToValueAtTime(0.7, L - 0.02); g.gain.linearRampToValueAtTime(0, L);
        n.connect(bp); bp.connect(g); g.connect(o); n.start(0); }); }, true],
    ['impact', 'Impact', () => renderSynth(2.5, (c, o) => { V.k808(c, o, 0);
        const n = c.createBufferSource(); n.buffer = noiseBuf(c, 2.5); const lp = c.createBiquadFilter(); lp.frequency.setValueAtTime(6000, 0); lp.frequency.exponentialRampToValueAtTime(200, 2);
        const g = c.createGain(); g.gain.setValueAtTime(0.6, 0); g.gain.exponentialRampToValueAtTime(0.001, 2.4); n.connect(lp); lp.connect(g); g.connect(o); n.start(0); })],
    ['down', 'Descente', () => renderSynth(1.5, (c, o) => { const s = c.createOscillator(), g = c.createGain(); s.type = 'sawtooth';
        s.frequency.setValueAtTime(1200, 0); s.frequency.exponentialRampToValueAtTime(40, 1.4); const lp = c.createBiquadFilter(); lp.frequency.value = 1500;
        g.gain.setValueAtTime(0.25, 0); g.gain.linearRampToValueAtTime(0, 1.45); s.connect(lp); lp.connect(g); g.connect(o); s.start(0); s.stop(1.5); })],
  ] },
];

const Lib = {
  cache: new Map(),                // clé (+bpm si boucle) -> bufferId
  user: [],                        // sons importés : {bufferId,name}
  find(key) { for (const g of LIB) for (const it of g.items) if (it[0] === key) return { it, loop: g.loop || it[3] }; return null; },
  async getBufferId(key) {
    if (key.startsWith('buf:')) return key.slice(4);
    const f = this.find(key); if (!f) return null;
    const ck = f.loop ? `${key}@${S.bpm}` : key;
    if (this.cache.has(ck)) return this.cache.get(ck);
    const buf = await f.it[2](S.bpm);
    const id = addBuffer(buf, f.it[1]);
    if (f.loop) {   // une boucle fait un nombre entier de mesures : on coupe la petite queue de son pour qu'elle s'enchaîne pile
      const bpb = beatsPerBar(), beats = s2b(buf.duration), bars = Math.max(1, Math.round(beats / bpb));
      S.buffers.get(id).loopDur = Math.min(buf.duration, b2s(bars * bpb));
    }
    this.cache.set(ck, id);
    return id;
  },
  render() {
    const root = $('libList'); root.innerHTML = '';
    const add = (key, name, color, extra, cls = '') => {
      const d = document.createElement('div'); d.className = 'libitem ' + cls; d.draggable = true;
      d.innerHTML = `<i style="background:var(${color})"></i><span>${name}</span>${extra ? `<small>${extra}</small>` : ''}`;
      d.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-lib', key); e.dataTransfer.effectAllowed = 'copy'; });
      d.addEventListener('click', async () => { const id = await this.getBufferId(key); if (id) preview(S.buffers.get(id).buf); });
      root.appendChild(d);
    };
    if (this.user.length) {
      const h = document.createElement('div'); h.className = 'libcat'; h.textContent = 'Mes sons'; root.appendChild(h);
      this.user.forEach((u) => { const B = S.buffers.get(u.bufferId); if (B) add('buf:' + u.bufferId, u.name, '--c5', B.buf.duration.toFixed(1) + 's', 'user'); });
    }
    if (typeof STImp !== 'undefined' && STImp.folders.length) {     // dossiers importés du téléphone
      const h = document.createElement('div'); h.className = 'libcat'; h.textContent = '📱 Du Saint Teh'; root.appendChild(h);
      STImp.folders.forEach((f) => {
        const fh = document.createElement('div'); fh.className = 'libfolder'; fh.title = 'Clic = ouvrir / fermer · double-clic = renommer';
        fh.innerHTML = `<span>${f.open ? '▾' : '▸'} 📁</span><span class="fn">${esc(f.name)}</span><small>${f.items.length}</small><button class="fx" data-ren title="Renommer">✎</button><button class="fx" data-del title="Supprimer le dossier">✕</button>`;
        fh.onclick = (e) => {
          if (e.target.closest('[data-ren]')) { STImp.renameFolder(f); return; }
          if (e.target.closest('[data-del]')) { STImp.deleteFolder(f); return; }
          f.open = !f.open; STImp.saveFolders(); this.render();
        };
        fh.ondblclick = (e) => { e.preventDefault(); STImp.renameFolder(f); };
        root.appendChild(fh);
        if (f.open) f.items.forEach((it) => {
          const d = document.createElement('div'); d.className = 'libitem st'; d.draggable = true; d.title = `Depuis ${it.src} — glisse sur la timeline, clic = écouter`;
          d.innerHTML = `<i style="background:var(${it.kind === 'synth' ? '--c4' : isVoice(it) ? '--c6' : '--c2'})"></i><span>${esc(it.label.replace(' (morceau)', ''))}</span><small>${isVoice(it) ? '🗣 ' : ''}${it.pat.length} pas</small>`;
          d.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-lib', 'st:' + it.id); e.dataTransfer.effectAllowed = 'copy'; });
          d.addEventListener('click', async () => { ensureCtx(); preview(await itemBuffer(it)); });
          root.appendChild(d);
        });
      });
    }
    { const h = document.createElement('div'); h.className = 'libcat'; h.textContent = 'Boîte à rythme (tes pas)'; root.appendChild(h);
      DRUMS.forEach(([id, name]) => {
        const d = document.createElement('div'); d.className = 'libitem bass'; d.draggable = true;
        d.innerHTML = `<i style="background:var(--c1)"></i><span>${name}</span><small>🥁</small>`;
        d.title = 'Glisse sur la timeline : la boîte à rythme s\'ouvre pour ce seul instrument (16 pas)';
        d.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-lib', 'drumE:' + id + ':16'); e.dataTransfer.effectAllowed = 'copy'; });
        d.addEventListener('click', () => Bass.previewDrum(id));
        root.appendChild(d);
      }); }
    [['bass', 'Basse 303 (tes notes)', 'Bassline vierge', '--c2'], ['synth', 'Synthé (tes notes)', 'Synthé vierge', '--c4']].forEach(([kind, cat, name, col]) => {
      const h = document.createElement('div'); h.className = 'libcat'; h.textContent = cat; root.appendChild(h);
      [16, 32, 64].forEach((n) => {
        const d = document.createElement('div'); d.className = 'libitem bass'; d.draggable = true;
        d.innerHTML = `<i style="background:var(${col})"></i><span>${name}</span><small>${n} pas</small>`;
        d.title = 'Glisse sur la timeline : l\'éditeur s\'ouvre pour écrire tes notes (pas + piano roll)';
        d.addEventListener('dragstart', (e) => { e.dataTransfer.setData('text/x-lib', `noteE:${kind}:${n}`); e.dataTransfer.effectAllowed = 'copy'; });
        d.addEventListener('click', () => status('Glisse-le sur la timeline, l\'éditeur s\'ouvre'));
        root.appendChild(d);
      });
    });
    LIB.forEach((g, gi) => {
      const h = document.createElement('div'); h.className = 'libcat'; h.textContent = g.cat; root.appendChild(h);
      g.items.forEach((it) => add(it[0], it[1], TRACK_COLORS[gi % 6], (g.loop || it[3]) ? '♩' : ''));
    });
  },
  addUser(bufferId, name) { this.user.unshift({ bufferId, name }); this.render(); },
};
