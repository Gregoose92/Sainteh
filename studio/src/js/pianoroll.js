'use strict';
/* ============================================================
   PIANO ROLL de la basse — une deuxième vue sur le MÊME motif que l'éditeur en pas.
   Une note du piano roll = un pas « note » + des pas « liaison » derrière.
   Slide = posé sur le dernier pas de la note (glisse vers la note qui suit).
   La basse est monophonique : une note posée par-dessus une autre la remplace.
   Toute modification passe par Bus 'edit' → les deux éditeurs et le son se mettent à jour.
   ============================================================ */
const PR_LO = -12, PR_HI = 35;                 // hauteurs n + 12·o, octaves −1 … +2 (Do1 … Si4)
const PR_KEYW = TEL ? 54 : 74, PR_RULER = 24, PR_LANE = TEL ? 26 : 20, PR_GRIP = TEL ? 14 : 7;   // PR_GRIP : bord droit d'une note = sa longueur

const PR = {
  open: false, cv: null, g: null, w: 0, h: 0, dpr: 1,
  v: { stepW: 26, rowH: 14, sx: 0, sy: 0 },
  sel: null, drag: null, lastLen: 1, hover: null,

  clip() { return BEd.clip(); },
  pitchOf: (s) => s.n + 12 * s.o,
  label(p) { const n = ((p % 12) + 12) % 12, o = Math.floor(p / 12), c = this.clip(); return `${NOTE_FR[n]}${o + (c ? instrOf(c).octBase : 2)}`; },
  lanes() { const c = this.clip(); return c && !instrOf(c).hasSlide ? [['Accent', 'a']] : [['Accent', 'a'], ['Slide', 'sl']]; },

  /* --- pas ⇄ notes --- */
  notes(c) {
    const out = [], P = c.pat;
    for (let i = 0; i < P.length; i++) {
      if (P[i].g !== 1) continue;
      let l = 1; while (i + l < P.length && P[i + l].g === 2) l++;
      out.push({ s: i, l, p: this.pitchOf(P[i]), a: P[i].a, sl: P[i + l - 1].s || (l === 1 && P[i].s) });
    }
    return out;
  },
  noteAt(c, step, p) { return this.notes(c).find((n) => step >= n.s && step < n.s + n.l && (p == null || n.p === p)); },
  clearRange(c, a, b) { for (let i = Math.max(0, a); i < Math.min(c.pat.length, b); i++) { const s = c.pat[i]; s.g = 0; s.a = false; s.s = false; } this.heal(c); },
  // une liaison orpheline (sa note a été écrasée) redevient une note de la même hauteur
  heal(c) { c.pat.forEach((s, i) => { if (s.g === 2 && (i === 0 || c.pat[i - 1].g === 0)) s.g = 1; }); },
  put(c, s, l, p, a = false, sl = false) {
    l = Math.max(1, Math.min(l, c.pat.length - s));
    const n = ((p % 12) + 12) % 12, o = clamp(Math.floor(p / 12), -1, 2);
    if (s + l < c.pat.length && c.pat[s + l].g === 2) c.pat[s + l].g = 1;       // la note suivante écrasée garde sa fin
    for (let i = s; i < s + l; i++) { const st = c.pat[i]; st.g = i === s ? 1 : 2; st.n = n; st.o = o; st.a = i === s && a; st.s = false; }
    c.pat[s + l - 1].s = sl;
  },
  remove(c, nt) { this.clearRange(c, nt.s, nt.s + nt.l); },

  /* --- fenêtre --- */
  show() {
    const c = this.clip(); if (!c) return;
    const w = $('prWin'); w.hidden = false; this.open = true;
    if (!this.cv) this.init();
    // centrer verticalement sur les notes (ou sur La)
    const ps = this.notes(c).map((n) => n.p), mid = ps.length ? (Math.min(...ps) + Math.max(...ps)) / 2 : 9;
    this.resize();
    this.v.sy = clamp((PR_HI - mid) * this.v.rowH - this.gridH() / 2, 0, this.maxSY());
    SynthUI.mount($('prSide'), () => this.clip(), 4); $('prSide').dataset.clip = c.id;
    this.v.sx = 0; this.fitX();
    $('prTitle').textContent = c.name; this.syncHead(); this.draw();
    $('bPR') && $('bPR').setAttribute('aria-pressed', true);
    J.act('piano roll ouvert');
  },
  hide() { $('prWin').hidden = true; this.open = false; $('bPR') && $('bPR').setAttribute('aria-pressed', false); },
  toggle() { this.open ? this.hide() : this.show(); },
  init() {
    this.cv = $('prCv'); this.g = this.cv.getContext('2d');
    new ResizeObserver(() => { if (this.open) { this.resize(); this.draw(); } }).observe($('prBody'));
    const cv = this.cv;
    cv.addEventListener('pointerdown', (e) => this.down(e));
    cv.addEventListener('pointermove', (e) => this.move(e));
    cv.addEventListener('pointerup', (e) => this.up(e));
    cv.addEventListener('contextmenu', (e) => e.preventDefault());
    cv.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    cv.addEventListener('wheel', (e) => {
      e.preventDefault();
      if (e.ctrlKey) { const p = this.local(e), st = this.xs(p.x); this.v.stepW = clamp(this.v.stepW * Math.pow(1.0018, -e.deltaY), 8, 80); this.v.sx = Math.max(0, st * this.v.stepW - (p.x - PR_KEYW)); }
      else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) this.v.sx = Math.max(0, this.v.sx + (e.shiftKey ? e.deltaY : e.deltaX));
      else this.v.sy = clamp(this.v.sy + e.deltaY, 0, this.maxSY());
      this.clampX(); this.draw();
    }, { passive: false });
    $('prClose').onclick = () => this.hide();
    $('prFit').onclick = () => { this.fitX(); this.draw(); };
    $('prPlay').onclick = () => this.playLoop();
    $('prAcc').onclick = () => this.toggleSel('a');
    $('prSld').onclick = () => this.toggleSel('sl');
    $('prDel').onclick = () => { const c = this.clip(), nt = this.selNote(c); if (nt) { History.push(); this.remove(c, nt); this.sel = null; Bus.emit('edit'); } };
    $('prLen').onchange = (e) => { this.lastLen = +e.target.value; };
    Bus.on('edit', () => { if (!this.open) return; const c = this.clip(); if (!c) return this.hide(); if ($('prSide').dataset.clip !== c.id) { $('prSide').dataset.clip = c.id; SynthUI.mount($('prSide'), () => this.clip(), 4); } this.syncHead(); this.draw(); });
    Bus.on('pos', () => { if (this.open) { this.follow(); this.draw(); } });
  },
  syncHead() { const c = this.clip(); if (!c) return; SynthUI.refresh($('prSide'), c); $('prSld').hidden = !instrOf(c).hasSlide; $('prTitle').textContent = c.name; $('prInfo').textContent = `${c.pat.length} pas · ${c.pat.length / 16} mesure(s)`; const nt = this.selNote(c); $('prAcc').setAttribute('aria-pressed', !!(nt && nt.a)); $('prSld').setAttribute('aria-pressed', !!(nt && nt.sl)); },
  selNote(c) { return this.sel == null ? null : this.notes(c).find((n) => n.s === this.sel) || null; },
  // sélectionner une note : écoute, la grille défile jusqu'à elle, et l'éditeur en pas suit
  select(n) {
    const c = this.clip(); if (!c || !n) return;
    this.sel = n.s; BEd.sel = new Set([n.s]); BEd.cursor = n.s; BEd.anchor = null;
    Bass.previewNote(c, St(1, ((n.p % 12) + 12) % 12, Math.floor(n.p / 12), n.a));
    const x = this.sx(n.s); if (x < PR_KEYW + 10 || x > this.w - 60) { this.v.sx = Math.max(0, n.s * this.v.stepW - (this.w - PR_KEYW) * 0.3); this.clampX(); }
    const y = this.py(n.p); if (y < PR_RULER || y > PR_RULER + this.gridH() - this.v.rowH) { this.v.sy = clamp((PR_HI - n.p) * this.v.rowH - this.gridH() / 2, 0, this.maxSY()); }
    BEd.render(); this.syncHead(); this.draw();
  },
  // place le curseur sur un pas : sélectionne la note qui y commence (et l'écoute), sinon juste la colonne
  cursorTo(c, i) {
    const s = c.pat[i], n = this.noteAt(c, i);
    BEd.cursor = i; BEd.sel = new Set([i]); BEd.anchor = null;
    this.sel = n && n.s === i ? n.s : null;
    if (this.sel != null) Bass.previewNote(c, St(1, ((n.p % 12) + 12) % 12, Math.floor(n.p / 12), n.a));
    const x = this.sx(i); if (x < PR_KEYW + 10 || x > this.w - 60) { this.v.sx = Math.max(0, i * this.v.stepW - (this.w - PR_KEYW) * 0.3); this.clampX(); }
    status(`Pas ${i + 1} : ` + (s.g === 1 ? 'note' : s.g === 2 ? 'liaison' : 'vide'), 900);
    BEd.render(); this.syncHead(); this.draw();
    const el = document.querySelector(`#bSteps .bstep[data-i="${i}"]`); if (el) el.scrollIntoView({ block: 'nearest' });
  },
  toggleSel(k) {
    const c = this.clip(), nt = this.selNote(c); if (!nt) { status('Sélectionne d\'abord une note'); return; }
    History.push(); this.put(c, nt.s, nt.l, nt.p, k === 'a' ? !nt.a : nt.a, k === 'sl' ? !nt.sl : nt.sl); Bus.emit('edit');
  },
  playLoop() {   // écouter la basse en boucle sur la zone du clip
    const c = this.clip(); if (!c) return;
    if (S.playing) { stop(true); return; }
    History.push(); S.loop.a = c.start; S.loop.b = c.start + c.lenB; setLoop(true); S.pos = c.start; play(c.start);
  },

  /* --- géométrie --- */
  resize() {
    const r = $('prBody').getBoundingClientRect(); this.dpr = devicePixelRatio || 1;
    this.w = r.width; this.h = r.height; this.cv.width = Math.round(r.width * this.dpr); this.cv.height = Math.round(r.height * this.dpr);
  },
  gridH() { return this.h - PR_RULER - this.lanes().length * PR_LANE; },
  maxSY() { return Math.max(0, (PR_HI - PR_LO + 1) * this.v.rowH - this.gridH()); },
  clampX() { const c = this.clip(); if (!c) return; this.v.sx = clamp(this.v.sx, 0, Math.max(0, c.pat.length * this.v.stepW - (this.w - PR_KEYW) + 40)); },
  fitX() { const c = this.clip(); if (!c) return; this.v.stepW = clamp((this.w - PR_KEYW - 16) / c.pat.length, 8, 80); this.v.sx = 0; },
  sx(step) { return PR_KEYW + step * this.v.stepW - this.v.sx; },
  xs(x) { return (x - PR_KEYW + this.v.sx) / this.v.stepW; },
  py(p) { return PR_RULER + (PR_HI - p) * this.v.rowH - this.v.sy; },
  yp(y) { return PR_HI - Math.floor((y - PR_RULER + this.v.sy) / this.v.rowH); },
  local(e) { const r = this.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; },
  playStep() { const c = this.clip(); if (!c || !S.playing || S.pos < c.start || S.pos >= c.start + c.lenB) return null; return ((S.pos - c.start + c.offB) * 4) % c.pat.length; },
  follow() {   // la grille défile avec la lecture
    const ps = this.playStep(); if (ps == null || this.drag) return;
    const x = this.sx(ps);
    if (x > this.w - 40 || x < PR_KEYW) { this.v.sx = Math.max(0, ps * this.v.stepW - (this.w - PR_KEYW) * 0.1); this.clampX(); }
  },

  /* --- dessin --- */
  draw() {
    const c = this.clip(); if (!c || !this.g) return;
    const g = this.g, W = this.w, H = this.h, v = this.v, C = TL.C, gh = this.gridH(), L = c.pat.length;
    const laneY = PR_RULER + gh;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = '#0b0d10'; g.fillRect(0, 0, W, H);
    // rangées (touches noires plus sombres)
    g.save(); g.beginPath(); g.rect(PR_KEYW, PR_RULER, W - PR_KEYW, gh); g.clip();
    for (let p = PR_HI; p >= PR_LO; p--) {
      const y = this.py(p); if (y > PR_RULER + gh || y + v.rowH < PR_RULER) continue;
      const black = [1, 3, 6, 8, 10].includes(((p % 12) + 12) % 12);
      g.fillStyle = black ? '#10141b' : '#151a22'; g.fillRect(PR_KEYW, y, W, v.rowH);
      g.fillStyle = (((p % 12) + 12) % 12) === 0 ? '#ffffff22' : '#ffffff08'; g.fillRect(PR_KEYW, y + v.rowH - 1, W, 1);
    }
    // colonnes : pas / temps / mesures, zone hors motif grisée
    for (let i = 0; i <= L; i++) {
      const x = Math.round(this.sx(i)) + 0.5; if (x < PR_KEYW - 1 || x > W + 1) continue;
      g.fillStyle = i % 16 === 0 ? '#ffffff40' : i % 4 === 0 ? '#ffffff1c' : '#ffffff0a'; g.fillRect(x - 0.5, PR_RULER, 1, gh);
    }
    const xEnd = this.sx(L); if (xEnd < W) { g.fillStyle = '#00000080'; g.fillRect(xEnd, PR_RULER, W - xEnd, gh); }
    if (BEd.cursor != null && BEd.cursor < L) {   // colonne du pas courant (curseur des flèches)
      const xc = this.sx(BEd.cursor); g.fillStyle = '#ff3b3b1f'; g.fillRect(xc, PR_RULER, v.stepW, gh + 40);
      g.fillStyle = '#ff3b3baa'; g.fillRect(xc, PR_RULER, 1, gh); g.fillRect(xc + v.stepW - 1, PR_RULER, 1, gh);
    }
    // notes : barres néon, couleur selon la hauteur
    const ns = this.notes(c);
    ns.forEach((n, k) => {
      const x = this.sx(n.s) + 1, w = n.l * v.stepW - 2, y = this.py(n.p) + 1, h = v.rowH - 2;
      if (x > W || x + w < PR_KEYW) return;
      const hue = 200 + (((n.p - PR_LO) * 23) % 160), col = `hsl(${hue} 95% ${n.a ? 70 : 60}%)`;
      g.shadowColor = col; g.shadowBlur = n.a ? 16 : 9;
      g.fillStyle = `hsl(${hue} 90% 50% / ${n.a ? 0.55 : 0.32})`; g.fillRect(x, y, w, h);
      g.shadowBlur = 0; g.strokeStyle = col; g.lineWidth = this.sel === n.s ? 2.5 : 1.3; g.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
      if (this.sel === n.s) { g.strokeStyle = '#fff'; g.lineWidth = 1; g.strokeRect(x - 1.5, y - 1.5, w + 3, h + 3); }
      g.fillStyle = '#ffffffd0'; g.fillRect(x + w - 3, y + 2, 2, h - 4);               // poignée de longueur
      if (w > 34 && h >= 11) { g.fillStyle = '#fff'; g.font = '600 10px "Barlow Semi Condensed"'; g.fillText(this.label(n.p), x + 4, y + h - 3); }
      // slide : courbe vers la note suivante collée
      const nx = ns[k + 1];
      if (n.sl && nx && nx.s === n.s + n.l) {
        g.strokeStyle = col; g.lineWidth = 2; g.beginPath();
        const x1 = x + w, y1 = y + h / 2, x2 = this.sx(nx.s) + 1, y2 = this.py(nx.p) + 1 + h / 2;
        g.moveTo(x1 - 4, y1); g.bezierCurveTo(x1 + 4, y1, x2 - 4, y2, x2 + 4, y2); g.stroke();
      }
    });
    g.lineWidth = 1; g.restore();
    // voies Accent / Slide
    this.lanes().map(([l, k], i) => [l, k, laneY + i * PR_LANE]).forEach(([lbl, k, y]) => {
      g.fillStyle = '#12161c'; g.fillRect(PR_KEYW, y, W, PR_LANE); g.fillStyle = '#ffffff14'; g.fillRect(PR_KEYW, y, W, 1);
      g.save(); g.beginPath(); g.rect(PR_KEYW, y, W - PR_KEYW, PR_LANE); g.clip();
      ns.forEach((n) => {
        const st = k === 'a' ? n.s : n.s + n.l - 1, x = this.sx(st) + v.stepW / 2;
        const on = k === 'a' ? n.a : n.sl;
        g.fillStyle = on ? (k === 'a' ? C['--led'] : C['--slide']) : '#ffffff22';
        g.beginPath(); g.arc(x, y + PR_LANE / 2, on ? 5 : 3, 0, Math.PI * 2); g.fill();
      });
      g.restore();
      g.fillStyle = '#1b2028'; g.fillRect(0, y, PR_KEYW, PR_LANE);
      g.fillStyle = '#a2a8aa'; g.font = '600 10px "Barlow Semi Condensed"'; g.fillText(lbl.toUpperCase(), 8, y + 14);
    });
    // règle (mesures)
    g.fillStyle = '#08090a'; g.fillRect(0, 0, W, PR_RULER);
    g.font = '11px "Share Tech Mono"'; g.textBaseline = 'middle';
    for (let i = 0; i < L; i += 4) {
      const x = this.sx(i); if (x < PR_KEYW - 30 || x > W) continue;
      if (i % 16 === 0) { g.fillStyle = '#d9ddd8'; g.fillRect(x, 4, 1, PR_RULER - 4); g.fillText(String(Math.floor((c.start * 4 + i) / 16) + 1), x + 4, PR_RULER / 2); }
      else { g.fillStyle = '#d9ddd855'; g.fillRect(x, PR_RULER - 7, 1, 7); }
    }
    g.textBaseline = 'alphabetic';
    // clavier vertical
    g.save(); g.beginPath(); g.rect(0, PR_RULER, PR_KEYW, gh); g.clip();
    for (let p = PR_HI; p >= PR_LO; p--) {
      const y = this.py(p); if (y > PR_RULER + gh || y + v.rowH < PR_RULER) continue;
      const pc = ((p % 12) + 12) % 12, black = [1, 3, 6, 8, 10].includes(pc), hov = this.hover === p;
      g.fillStyle = black ? (hov ? '#3a4048' : '#202326') : (hov ? '#d0d4d0' : '#eeeeea'); g.fillRect(0, y, black ? PR_KEYW * 0.62 : PR_KEYW, v.rowH);
      if (black) { g.fillStyle = '#eeeeea'; g.fillRect(PR_KEYW * 0.62, y, PR_KEYW * 0.38, v.rowH); }
      g.fillStyle = '#00000030'; g.fillRect(0, y + v.rowH - 1, PR_KEYW, 1);
      if (v.rowH >= 10 && (!black || pc === 1 || true)) { g.fillStyle = black ? '#f1f1ec' : '#1b1e20'; g.font = `${pc === 0 ? 700 : 500} ${Math.min(10, v.rowH - 3)}px "Barlow Semi Condensed"`; g.fillText(this.label(p), 5, y + v.rowH - 3); }
    }
    g.restore();
    g.fillStyle = '#08090a'; g.fillRect(0, 0, PR_KEYW, PR_RULER);
    // tête de lecture
    const ps = this.playStep();
    if (ps != null) { const x = this.sx(ps); if (x >= PR_KEYW) { g.fillStyle = C['--led']; g.fillRect(x, 0, 2, H); } }
  },

  /* --- souris --- */
  down(e) {
    const c = this.clip(); if (!c) return;
    S.focus = 'editor';
    const p = this.local(e); this.cv.setPointerCapture(e.pointerId);
    const L = c.pat.length, laneY = PR_RULER + this.gridH();
    if (e.button === 1) { this.drag = { kind: 'pan', cx: e.clientX, cy: e.clientY, sx: this.v.sx, sy: this.v.sy }; return; }
    if (p.y < PR_RULER) {   // règle : placer la tête de lecture dans le clip
      const st = clamp(Math.floor(this.xs(p.x)), 0, L - 1); S.pos = c.start + st / 4; if (S.playing && !S.recording) play(S.pos); Bus.emit('pos'); return;
    }
    if (p.x < PR_KEYW) {    // clavier : écouter la note
      if (p.y < laneY) { const pt = this.yp(p.y); Bass.previewNote(c, St(1, ((pt % 12) + 12) % 12, Math.floor(pt / 12))); this.hover = pt; this.draw(); }
      return;
    }
    const step = Math.floor(this.xs(p.x));
    if (step < 0 || step >= L) return;
    if (p.y >= laneY) {     // voies accent / slide
      const nt = this.noteAt(c, step); if (!nt) return;
      if (p.y >= laneY + this.lanes().length * PR_LANE) return;
      History.push(); const acc = p.y < laneY + PR_LANE;
      this.put(c, nt.s, nt.l, nt.p, acc ? !nt.a : nt.a, acc ? nt.sl : !nt.sl); this.sel = nt.s; Bus.emit('edit'); return;
    }
    const pitch = this.yp(p.y); if (pitch < PR_LO || pitch > PR_HI) return;
    const nt = this.noteAt(c, step, pitch);
    if (e.button === 2) { if (nt) { History.push(); this.remove(c, nt); if (this.sel === nt.s) this.sel = null; Bus.emit('edit'); } this.drag = { kind: 'erase' }; return; }
    if (nt) {
      this.sel = nt.s;
      if (e.altKey) { History.push(); this.put(c, nt.s, nt.l, nt.p, !nt.a, nt.sl); Bus.emit('edit'); return; }   // Alt+clic = accent
      const xr = this.sx(nt.s + nt.l);
      this.drag = { kind: xr - p.x < PR_GRIP ? 'resize' : 'move', nt: { ...nt }, step0: step, p0: pitch, pushed: false };
      Bass.previewNote(c, St(1, ((nt.p % 12) + 12) % 12, Math.floor(nt.p / 12), nt.a));
      this.syncHead(); this.draw(); return;
    }
    // case vide : nouvelle note (glisser vers la droite = plus longue)
    History.push();
    this.put(c, step, this.lastLen, pitch); this.sel = step;
    this.drag = { kind: 'create', s: step, p: pitch, pushed: true };
    Bass.previewNote(c, St(1, ((pitch % 12) + 12) % 12, Math.floor(pitch / 12)));
    Bus.emit('edit');
  },
  move(e) {
    const c = this.clip(); if (!c) return;
    const p = this.local(e), d = this.drag;
    if (!d) {   // survol : curseur adapté + touche du clavier allumée
      const L = c.pat.length, laneY = PR_RULER + this.gridH();
      let cur = 'crosshair', hov = null;
      if (p.x < PR_KEYW && p.y > PR_RULER && p.y < laneY) { cur = 'pointer'; hov = this.yp(p.y); }
      else if (p.y < PR_RULER) cur = 'text';
      else if (p.y >= laneY) cur = 'pointer';
      else { const st = Math.floor(this.xs(p.x)), nt = st >= 0 && st < L ? this.noteAt(c, st, this.yp(p.y)) : null; if (nt) cur = this.sx(nt.s + nt.l) - p.x < PR_GRIP ? 'ew-resize' : 'grab'; }
      this.cv.style.cursor = cur;
      if (hov !== this.hover) { this.hover = hov; this.draw(); }
      return;
    }
    const L = c.pat.length, step = clamp(Math.floor(this.xs(p.x)), 0, L - 1);
    if (d.kind === 'pan') { this.v.sx = Math.max(0, d.sx - (e.clientX - d.cx)); this.v.sy = clamp(d.sy - (e.clientY - d.cy), 0, this.maxSY()); this.clampX(); this.draw(); return; }
    if (d.kind === 'erase') { if (e.buttons & 2) { const nt = this.noteAt(c, step, this.yp(p.y)); if (nt) { this.remove(c, nt); Bus.emit('edit'); } } return; }
    if (d.kind === 'create') {
      const l = Math.max(1, step - d.s + 1);
      if (this.noteAt(c, d.s, d.p)?.l !== l) { this.put(c, d.s, l, d.p); Bus.emit('edit'); }
      return;
    }
    if (d.kind === 'resize') {
      const l = Math.max(1, Math.min(step - d.nt.s + 1, L - d.nt.s));
      if (l === (this.noteAt(c, d.nt.s, d.nt.p) || {}).l) return;
      if (!d.pushed) { History.push(); d.pushed = true; }
      const cur = this.noteAt(c, d.nt.s, d.nt.p); if (cur) this.remove(c, cur);
      this.put(c, d.nt.s, l, d.nt.p, d.nt.a, d.nt.sl); Bus.emit('edit'); return;
    }
    if (d.kind === 'move') {
      const ns = clamp(d.nt.s + (step - d.step0), 0, L - d.nt.l), np = clamp(d.nt.p + (this.yp(p.y) - d.p0), PR_LO, PR_HI);
      if (d.cur && d.cur.s === ns && d.cur.p === np) return;
      if (!d.pushed) { History.push(); d.pushed = true; d.base = deep(c.pat); }
      c.pat = deep(d.base);                                   // repartir de l'état d'avant le geste : rien n'est écrasé en chemin
      this.remove(c, { s: d.nt.s, l: d.nt.l }); this.put(c, ns, d.nt.l, np, d.nt.a, d.nt.sl);
      d.cur = { s: ns, p: np }; this.sel = ns;
      if (np !== (d.lastP ?? d.nt.p)) { d.lastP = np; Bass.previewNote(c, St(1, ((np % 12) + 12) % 12, Math.floor(np / 12))); }
      Bus.emit('edit');
    }
  },
  up() { this.drag = null; this.syncHead(); this.draw(); },
};

/* raccourcis quand le piano roll est ouvert : Suppr = effacer la note, A = accent, S = slide, ←/→ = déplacer */
document.addEventListener('keydown', (e) => {
  if (!PR.open || S.focus !== 'editor' || e.target.closest?.('input,select,textarea,dialog') || e.ctrlKey) return;
  const c = PR.clip(); if (!c) return;
  const nt = PR.selNote(c), k = e.key.toLowerCase();
  if (typeof Live !== 'undefined' && Live.on && k.length === 1) return;     // clavier live actif : les lettres jouent des notes
  const run = (fn) => { e.preventDefault(); e.stopImmediatePropagation(); fn(); };
  if (k === 'escape') return run(() => PR.hide());
  // ← → = pas par pas (vides et liaisons compris) · Maj+← → = saut de note en note — synchronisé avec l'éditeur en pas
  if (k === 'arrowleft' || k === 'arrowright') return run(() => {
    const right = k === 'arrowright', L = c.pat.length;
    if (e.shiftKey) {
      const ns = PR.notes(c); if (!ns.length) { status('Aucune note : clique dans la grille pour en poser une', 1500); return; }
      const cu = BEd.cursor ?? 0;
      let i = nt ? ns.findIndex((n) => n.s === nt.s) + (right ? 1 : -1) : (right ? ns.findIndex((n) => n.s > cu) : ns.map((n) => n.s < cu).lastIndexOf(true));
      if (i < 0) i = right ? 0 : ns.length - 1; else if (i >= ns.length) i = 0;
      return PR.select(ns[i]);
    }
    const cur = BEd.cursor ?? (nt ? nt.s : 0);
    PR.cursorTo(c, ((cur + (right ? 1 : -1)) % L + L) % L);
  });
  if (!nt) return;
  if (k === 'delete' || k === 'backspace') return run(() => { History.push(); PR.remove(c, nt); PR.sel = null; Bus.emit('edit'); });
  if (k === 'a') return run(() => PR.toggleSel('a'));
  if (k === 's' && instrOf(c).hasSlide) return run(() => PR.toggleSel('sl'));
  if (k === 'arrowup' || k === 'arrowdown') return run(() => { const np = clamp(nt.p + (k === 'arrowup' ? 1 : -1) * (e.shiftKey ? 12 : 1), PR_LO, PR_HI); History.push(); PR.remove(c, nt); PR.put(c, nt.s, nt.l, np, nt.a, nt.sl); Bass.previewNote(c, St(1, ((np % 12) + 12) % 12, Math.floor(np / 12))); Bus.emit('edit'); });
}, true);
