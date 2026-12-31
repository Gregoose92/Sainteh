'use strict';
/* ============================================================
   TIMELINE (arrangement) — un seul <canvas> redessiné à chaque image
   Haut : bande de boucle (12 px) + règle (24 px). Dessous : une voie par piste.
   x = temps × pxParTemps − scrollX      y = 36 + index × hauteurPiste − scrollY
   ============================================================ */
const HEAD_H = TEL ? 44 : 36, LOOP_H = TEL ? 20 : 12, EDGE = TEL ? 14 : 7, FADE_R = TEL ? 12 : 7, CLIP_BAR = 15;

const TL = {
  cv: null, g: null, w: 0, h: 0, dpr: 1, C: {}, dirty: true,
  drag: null, hover: null, band: null, cutX: null, clipboard: null,

  init() {
    this.cv = $('cv'); this.g = this.cv.getContext('2d');
    new ResizeObserver(() => this.resize()).observe($('lane'));
    this.readColors();
    const cv = this.cv;
    cv.addEventListener('pointerdown', (e) => this.down(e));
    cv.addEventListener('pointermove', (e) => this.move(e));
    cv.addEventListener('pointerup', (e) => this.up(e));
    cv.addEventListener('pointercancel', (e) => this.up(e));
    cv.addEventListener('pointerleave', () => { this.cutX = null; this.hover = null; this.dirty = true; });
    cv.addEventListener('wheel', (e) => this.wheel(e), { passive: false });
    cv.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    cv.addEventListener('auxclick', (e) => { if (e.button === 1) e.preventDefault(); });
    // même geste sur les en-têtes de pistes (défilement vertical) + molette
    const hl = $('headList');
    hl.addEventListener('mousedown', (e) => { if (e.button === 1) e.preventDefault(); });
    hl.addEventListener('pointerdown', (e) => {
      if (e.button !== 1) return;
      e.preventDefault(); hl.setPointerCapture(e.pointerId); hl.style.cursor = 'grabbing';
      const cy = e.clientY, sy = S.view.scrollY;
      const mv = (ev) => { S.view.scrollY = sy - (ev.clientY - cy); this.clampScroll(); this.dirty = true; Bus.emit('scroll'); };
      const up = () => { hl.style.cursor = ''; hl.removeEventListener('pointermove', mv); hl.removeEventListener('pointerup', up); };
      hl.addEventListener('pointermove', mv); hl.addEventListener('pointerup', up);
    });
    hl.addEventListener('wheel', (e) => { e.preventDefault(); S.view.scrollY += e.deltaY; this.clampScroll(); this.dirty = true; Bus.emit('scroll'); }, { passive: false });
    cv.addEventListener('contextmenu', (e) => this.context(e));
    cv.addEventListener('dblclick', (e) => this.dbl(e));
    const lane = $('lane');
    lane.addEventListener('dragover', (e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; lane.classList.add('dragover'); });
    lane.addEventListener('dragleave', (e) => { if (!lane.contains(e.relatedTarget)) lane.classList.remove('dragover'); });
    lane.addEventListener('drop', (e) => { e.preventDefault(); lane.classList.remove('dragover'); this.drop(e); });
    Bus.on('pos', () => { this.dirty = true; this.followPlayhead(); });
    ['tracks', 'edit', 'tempo', 'transport', 'sel'].forEach((ev) => Bus.on(ev, () => { this.dirty = true; }));
    // la boucle se replanifie AVANT de dessiner : une erreur de dessin ne peut plus figer la timeline
    let lastErr = '';
    const loop = () => {
      requestAnimationFrame(loop);
      if (!(this.dirty || S.recording)) return;
      this.dirty = false;
      try { this.draw(); }
      catch (err) { const m = String(err && err.message); if (m !== lastErr) { lastErr = m; J.err('dessin timeline : ' + (err.stack || m)); } }
    };
    requestAnimationFrame(loop);
  },
  readColors() {
    const C = this.C;
    ['--lane', '--lane-alt', '--gridline', '--gridbar', '--led', '--ink', '--ink-soft', '--panel', '--panel-2', '--well', '--well-ink', '--clipink', '--line', '--slide', '--page']
      .forEach((n) => { C[n] = cssVar(n); });
    TRACK_COLORS.forEach((n) => { C[n] = cssVar(n); });
    this.dirty = true;
  },
  resize() {
    const r = $('lane').getBoundingClientRect();
    this.dpr = window.devicePixelRatio || 1;
    this.w = r.width; this.h = r.height;
    this.cv.width = Math.round(r.width * this.dpr); this.cv.height = Math.round(r.height * this.dpr);
    this.clampScroll(); this.dirty = true; Bus.emit('scroll');
  },

  /* ---------- conversions ---------- */
  bx(beat) { return beat * S.view.pxPerBeat - S.view.scrollX; },
  xb(x) { return (x + S.view.scrollX) / S.view.pxPerBeat; },
  ty(i) { return HEAD_H + i * S.view.trackH - S.view.scrollY; },
  trackAt(y) { const i = Math.floor((y - HEAD_H + S.view.scrollY) / S.view.trackH); return i >= 0 && i < S.tracks.length ? i : -1; },
  rawTrackAt(y) { return Math.floor((y - HEAD_H + S.view.scrollY) / S.view.trackH); },
  gridStep() { return S.snap >= 4 ? beatsPerBar() : S.snap; },
  snapB(b, ev) { const st = this.gridStep(); if (!st || (ev && ev.altKey)) return b; return Math.round(b / st) * st; },
  local(e) { const r = this.cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; },
  clipRect(c, i) { const x = this.bx(c.start), x2 = this.bx(clipEnd(c)), y = this.ty(i) + 1; return { x, y, w: x2 - x, h: S.view.trackH - 3 }; },
  clipAt(x, y) {
    const i = this.trackAt(y); if (i < 0 || y < HEAD_H) return null;
    const t = S.tracks[i];
    for (let k = t.clips.length - 1; k >= 0; k--) { const c = t.clips[k], r = this.clipRect(c, i); if (x >= r.x && x <= r.x + Math.max(r.w, 3)) return { clip: c, track: t, i, r }; }
    return null;
  },
  /* bande de boucle : bord gauche, bord droit, milieu (déplacer) ou vide (tracer).
     La zone des bords vaut 11 px, mais jamais plus du tiers de la zone pour garder le milieu attrapable. */
  loopZone(x) {
    if (S.loop.b <= S.loop.a) return '';
    const la = this.bx(S.loop.a), lb = this.bx(S.loop.b), edge = Math.max(4, Math.min(11, (lb - la) / 3));
    if (Math.abs(x - la) <= edge) return 'a';
    if (Math.abs(x - lb) <= edge) return 'b';
    if (x > la && x < lb) return 'mid';
    return '';
  },
  clampScroll() {
    const v = S.view;
    v.scrollX = Math.max(0, v.scrollX);
    const maxY = Math.max(0, S.tracks.length * v.trackH + 120 - (this.h - HEAD_H));
    v.scrollY = clamp(v.scrollY, 0, maxY);
  },
  setZoom(ppb, anchorX = this.w / 2) {
    const b = this.xb(anchorX);
    S.view.pxPerBeat = clamp(ppb, 2, 600);
    S.view.scrollX = b * S.view.pxPerBeat - anchorX;
    this.clampScroll(); this.dirty = true;
  },
  zoomFit() {
    const end = Math.max(beatsPerBar() * 8, s2b(projectEndSec()) + beatsPerBar());
    S.view.pxPerBeat = clamp((this.w - 20) / end, 2, 600); S.view.scrollX = 0; this.dirty = true;
  },
  // La vue reste où tu travailles : dès que tu la déplaces, le suivi s'arrête et ne reprend QUE sur demande
  // (touche P, onglet ⟵ de la tête, bouton SUIVRE, ou clic dans la règle).
  pauseFollow() { if (this.followPaused) return; this.followPaused = true; Bus.emit('transport'); },
  // ramène la vue sur la tête de lecture (25 % depuis la gauche)
  showPlayhead() {
    S.view.scrollX = Math.max(0, S.pos * S.view.pxPerBeat - this.w * 0.25);
    this.followPaused = false; this.clampScroll(); this.dirty = true; Bus.emit('scroll'); Bus.emit('transport');
  },
  followPlayhead() {
    if (!S.follow || !S.playing || this.drag) return;
    const x = this.bx(S.pos);
    // après un déplacement manuel, le suivi reprend quand la tête revient dans l'écran
    if (this.followPaused) return;
    if (x > this.w * 0.92 || x < 0) { S.view.scrollX = Math.max(0, S.pos * S.view.pxPerBeat - this.w * 0.08); Bus.emit('scroll'); }
  },

  /* ================== DESSIN ================== */
  draw() {
    const g = this.g, C = this.C, v = S.view, W = this.w, H = this.h;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.fillStyle = C['--page']; g.fillRect(0, 0, W, H);

    // voies
    S.tracks.forEach((t, i) => {
      const y = this.ty(i); if (y > H || y + v.trackH < HEAD_H) return;
      g.fillStyle = i % 2 ? C['--lane-alt'] : C['--lane']; g.fillRect(0, y, W, v.trackH);
      if (S.selTrack === t.id) { g.fillStyle = C[t.color] + '10'; g.fillRect(0, y, W, v.trackH); }
      if (t.arm) { g.fillStyle = C['--led'] + '12'; g.fillRect(0, y, W, v.trackH); }
      g.fillStyle = C['--line']; g.fillRect(0, y + v.trackH - 1, W, 1);
    });

    // grille
    const bpb = beatsPerBar();
    let step = 0.25; while (step * v.pxPerBeat < 9) step *= 2;
    const b0 = Math.floor(this.xb(0) / step) * step, b1 = this.xb(W);
    for (let b = b0; b <= b1; b += step) {
      const x = Math.round(this.bx(b)) + 0.5;
      const bar = Math.abs(b / bpb - Math.round(b / bpb)) < 1e-6;
      const beat = Math.abs(b - Math.round(b)) < 1e-6;
      g.fillStyle = bar ? C['--gridbar'] : C['--gridline'];
      if (!bar && !beat && step < 1) g.globalAlpha = 0.6;
      g.fillRect(x - 0.5, HEAD_H, 1, H - HEAD_H); g.globalAlpha = 1;
    }

    // zone de boucle sur les voies
    const la = this.bx(S.loop.a), lb = this.bx(S.loop.b);
    if (S.loop.b > S.loop.a) {
      g.fillStyle = S.loop.on ? C['--slide'] + '14' : C['--ink-soft'] + '08';
      g.fillRect(la, HEAD_H, lb - la, H - HEAD_H);
    }

    // clips
    g.save(); g.beginPath(); g.rect(0, HEAD_H, W, H - HEAD_H); g.clip();
    S.tracks.forEach((t, i) => {
      const y = this.ty(i); if (y > H || y + v.trackH < HEAD_H) return;
      for (const c of t.clips) this.drawClip(c, t, i);
    });
    // après la fin du morceau : zone voilée (par-dessus les clips, pour bien voir ce qui ne sera pas joué)
    if (S.end != null) {
      const xe = this.bx(S.end);
      if (xe < W) { g.fillStyle = C['--page'] + 'b0'; g.fillRect(Math.max(0, xe), HEAD_H, W - Math.max(0, xe), H - HEAD_H); }
    }
    // enregistrement en cours : clip rouge qui grandit
    if (S.recording && Rec.live) this.drawLive();
    // rectangle de sélection
    if (this.band) {
      const { x0, y0, x1, y1 } = this.band;
      g.fillStyle = C['--ink'] + '14'; g.strokeStyle = C['--ink-soft']; g.setLineDash([4, 3]);
      g.fillRect(Math.min(x0, x1), Math.min(y0, y1), Math.abs(x1 - x0), Math.abs(y1 - y0));
      g.strokeRect(Math.min(x0, x1) + 0.5, Math.min(y0, y1) + 0.5, Math.abs(x1 - x0), Math.abs(y1 - y0)); g.setLineDash([]);
    }
    // ciseaux : ligne de coupe
    if (this.cutX != null) { g.fillStyle = C['--ink']; g.fillRect(Math.round(this.cutX), HEAD_H, 1, H - HEAD_H); }
    g.restore();

    // invitation sous la dernière piste
    const yEnd = this.ty(S.tracks.length);
    if (yEnd < H - 30 && !TEL) {
      g.fillStyle = C['--ink-soft']; g.globalAlpha = 0.5; g.font = '600 12px "Barlow Semi Condensed"';
      g.fillText('Dépose un son ici pour créer une piste', 12, yEnd + 24); g.globalAlpha = 1;
    }

    this.drawRuler();

    // fin automatique (ni boucle ni FIN) : ligne pointillée discrète, la lecture y revient au début
    if (S.end == null && S.autoLoop && !S.recording) {
      const ab = autoEndBeat();
      if (ab) {
        const xa = Math.round(this.bx(ab)) + 0.5;
        if (xa > -1 && xa < W) {
          g.strokeStyle = C['--ink-soft']; g.globalAlpha = 0.55; g.setLineDash([3, 5]);
          g.beginPath(); g.moveTo(xa, HEAD_H); g.lineTo(xa, H); g.stroke(); g.setLineDash([]);
          g.font = '10px "Share Tech Mono"'; g.fillStyle = C['--well-ink']; g.fillText('⟲', xa + 3, HEAD_H - 4); g.globalAlpha = 1;
        }
      }
    }
    // marqueur de fin : ligne pointillée + drapeau sur la règle
    if (S.end != null) {
      const xe = Math.round(this.bx(S.end)) + 0.5;
      if (xe > -40 && xe < W + 2) {
        g.strokeStyle = C['--led']; g.lineWidth = 1.5; g.setLineDash([6, 4]);
        g.beginPath(); g.moveTo(xe, HEAD_H); g.lineTo(xe, H); g.stroke(); g.setLineDash([]); g.lineWidth = 1;
        g.fillStyle = C['--led']; g.fillRect(xe - 1, LOOP_H, 2, HEAD_H - LOOP_H);
        g.beginPath(); g.moveTo(xe, LOOP_H + 1); g.lineTo(xe - 34, LOOP_H + 1); g.lineTo(xe - 30, LOOP_H + 7); g.lineTo(xe - 34, LOOP_H + 13); g.lineTo(xe, LOOP_H + 13); g.closePath(); g.fill();
        g.fillStyle = '#fff'; g.font = '700 10px "Barlow Semi Condensed"'; g.fillText('FIN', xe - 24, LOOP_H + 11);
      }
    }

    // tête de lecture hors de l'écran : onglet rouge au bord de la règle (clic = y aller)
    this.offTab = null;
    const pxr = this.bx(S.pos);
    if (pxr < 0 || pxr > W) {
      const left = pxr < 0, label = (left ? '◀ ' : '') + fmtPos(S.pos) + (left ? '' : ' ▶');
      g.font = '12px "Share Tech Mono"'; const tw = g.measureText(label).width + 14;
      const tx = left ? 2 : W - tw - 2, ty = LOOP_H + 2, th = HEAD_H - LOOP_H - 5;
      g.fillStyle = C['--led']; this.rr(tx, ty, tw, th, 3); g.fill();
      g.fillStyle = '#fff'; g.textBaseline = 'middle'; g.fillText(label, tx + 7, ty + th / 2 + 1); g.textBaseline = 'alphabetic';
      this.offTab = { x: tx, y: ty, w: tw, h: th };
    }

    // tête de lecture
    const px = Math.round(this.bx(S.pos)) + 0.5;
    if (px >= -1 && px <= W + 1) {
      g.fillStyle = C['--led']; g.fillRect(px - 0.5, LOOP_H, 1.5, H - LOOP_H);
      g.beginPath(); g.moveTo(px - 6, LOOP_H); g.lineTo(px + 6, LOOP_H); g.lineTo(px, LOOP_H + 8); g.closePath(); g.fill();
    }
  },

  drawRuler() {
    const g = this.g, C = this.C, v = S.view, W = this.w, bpb = beatsPerBar();
    g.fillStyle = C['--well']; g.fillRect(0, 0, W, HEAD_H);
    // bande de boucle
    g.fillStyle = C['--panel-2']; g.globalAlpha = 0.25; g.fillRect(0, 0, W, LOOP_H); g.globalAlpha = 1;
    if (S.loop.b > S.loop.a) {
      const la = this.bx(S.loop.a), lb = this.bx(S.loop.b);
      g.fillStyle = S.loop.on ? C['--slide'] : C['--ink-soft'];
      g.globalAlpha = S.loop.on ? 1 : 0.5;
      g.fillRect(la, 1, lb - la, LOOP_H - 2);
      g.fillStyle = C['--well']; g.fillRect(la, 1, 3, LOOP_H - 2); g.fillRect(lb - 3, 1, 3, LOOP_H - 2);
      g.fillStyle = C['--well-ink']; g.globalAlpha = S.loop.on ? 0.9 : 0.4;
      [la + 1, lb - 2].forEach((x) => g.fillRect(x, 3, 1, LOOP_H - 6));   // encoches : ici on étire
      g.globalAlpha = 1;
    }
    // graduations
    let barStep = 1; while (barStep * bpb * v.pxPerBeat < 44) barStep *= 2;
    const firstBar = Math.max(0, Math.floor(this.xb(0) / bpb / barStep) * barStep);
    g.font = '12px "Share Tech Mono"'; g.textBaseline = 'middle';
    for (let bar = firstBar; this.bx(bar * bpb) < W; bar += barStep) {
      const x = Math.round(this.bx(bar * bpb)) + 0.5;
      g.fillStyle = C['--well-ink']; g.globalAlpha = 0.75; g.fillRect(x - 0.5, LOOP_H, 1, HEAD_H - LOOP_H);
      g.globalAlpha = 1; g.fillStyle = C['--well-ink']; g.fillText(String(bar + 1), x + 4, LOOP_H + 9);
      // temps
      if (barStep === 1 && bpb * v.pxPerBeat > 60) for (let q = 1; q < bpb; q++) {
        const xq = Math.round(this.bx(bar * bpb + q)) + 0.5; g.globalAlpha = 0.35; g.fillRect(xq - 0.5, HEAD_H - 7, 1, 7); g.globalAlpha = 1;
      }
    }
    g.fillStyle = C['--line']; g.fillRect(0, HEAD_H - 1, W, 1);
    g.textBaseline = 'alphabetic';
  },

  drawClip(c, t, i) {
    const g = this.g, C = this.C, r = this.clipRect(c, i);
    if (r.x > this.w || r.x + r.w < 0) return;
    const col = C[t.color] || C['--c1'];
    const sel = S.sel.has(c.id), muted = !audible(t);
    g.globalAlpha = muted ? 0.45 : 1;
    // corps
    g.fillStyle = col + (sel ? '55' : '33'); this.rr(r.x, r.y, r.w, r.h, 4); g.fill();
    // bandeau titre
    g.save(); this.rr(r.x, r.y, r.w, r.h, 4); g.clip();
    g.fillStyle = col; g.fillRect(r.x, r.y, r.w, CLIP_BAR);
    if (r.w > 24) {
      g.fillStyle = C['--clipink']; g.font = '600 11px "Barlow Semi Condensed"';
      g.fillText(c.name || '', r.x + 5, r.y + 11, Math.max(0, r.w - 10));
    }
    // forme d'onde (audio) ou mini piano roll (bassline)
    if (Bass.isBass(c)) drawBassNotes(g, c, r, col, C); else this.drawWave(c, r, col);
    // fondus
    const fi = c.fadeIn * S.bpm / 60 * S.view.pxPerBeat, fo = c.fadeOut * S.bpm / 60 * S.view.pxPerBeat;
    g.fillStyle = '#00000040'; g.strokeStyle = C['--ink'];
    if (fi > 2) { g.beginPath(); g.moveTo(r.x, r.y + CLIP_BAR); g.lineTo(r.x + fi, r.y + CLIP_BAR); g.lineTo(r.x, r.y + r.h); g.closePath(); g.fill(); g.beginPath(); g.moveTo(r.x, r.y + r.h); g.lineTo(r.x + fi, r.y + CLIP_BAR); g.stroke(); }
    if (fo > 2) { const xe = r.x + r.w; g.beginPath(); g.moveTo(xe, r.y + CLIP_BAR); g.lineTo(xe - fo, r.y + CLIP_BAR); g.lineTo(xe, r.y + r.h); g.closePath(); g.fill(); g.beginPath(); g.moveTo(xe, r.y + r.h); g.lineTo(xe - fo, r.y + CLIP_BAR); g.stroke(); }
    g.restore();
    // poignées de fondu (clip survolé ou sélectionné)
    const hov = this.hover && this.hover.clip === c;
    if ((sel || hov) && r.w > 30) {
      g.fillStyle = C['--well-ink']; g.strokeStyle = C['--well'];
      const hx1 = r.x + Math.max(4, fi), hx2 = r.x + r.w - Math.max(4, fo);
      [hx1, hx2].forEach((hx) => { g.fillRect(hx - 3.5, r.y + CLIP_BAR - 3.5, 7, 7); g.strokeRect(hx - 3.5, r.y + CLIP_BAR - 3.5, 7, 7); });
    }
    // contour
    g.lineWidth = sel ? 2 : 1; g.strokeStyle = sel ? C['--ink'] : col;
    this.rr(r.x + 0.5, r.y + 0.5, r.w - 1, r.h - 1, 4); g.stroke(); g.lineWidth = 1;
    g.globalAlpha = 1;
  },

  drawWave(c, r, col) {
    const B = S.buffers.get(c.buf); if (!B) return;
    const g = this.g, pk = B.peaks, sr = B.buf.sampleRate, nb = pk.length / 2;
    const top = r.y + CLIP_BAR + 2, hh = r.h - CLIP_BAR - 4, mid = top + hh / 2, amp = hh / 2 * Math.min(2.5, c.gain);
    const x0 = Math.max(r.x, 0), x1 = Math.min(r.x + r.w, this.w);
    const secPerPx = 60 / S.bpm / S.view.pxPerBeat;
    const a0 = g.globalAlpha;
    g.fillStyle = this.C['--ink']; g.globalAlpha = a0 * 0.8;
    g.beginPath();
    for (let x = Math.floor(x0); x < x1; x++) {
      const s0 = c.offset + (x - r.x) * secPerPx, s1 = s0 + secPerPx;
      let a = Math.floor(s0 * sr / PEAK_BLOCK), b = Math.max(a + 1, Math.ceil(s1 * sr / PEAK_BLOCK));
      a = clamp(a, 0, nb - 1); b = clamp(b, 1, nb);
      let mn = 0, mx = 0;
      for (let k = a; k < b; k++) { const lo = pk[k * 2], hi = pk[k * 2 + 1]; if (lo < mn) mn = lo; if (hi > mx) mx = hi; }
      const yA = mid - clamp(mx * amp, 0, hh / 2), yB = mid - clamp(mn * amp, -hh / 2, 0);
      g.rect(x, yA, 1, Math.max(1, yB - yA));
    }
    g.fill(); g.globalAlpha = a0;
  },

  drawLive() {
    const L = Rec.live, i = S.tracks.findIndex((t) => t.id === L.trackId); if (i < 0) return;
    const g = this.g, C = this.C;
    const x = this.bx(L.start), len = s2b(L.samples / L.sr), w = len * S.view.pxPerBeat, y = this.ty(i) + 1, h = S.view.trackH - 3;
    if (w <= 0) return;
    g.fillStyle = C['--led'] + '40'; this.rr(x, y, w, h, 4); g.fill();
    g.fillStyle = C['--led']; g.fillRect(x, y, w, CLIP_BAR);
    g.fillStyle = '#fff'; g.font = '600 11px "Barlow Semi Condensed"'; g.fillText('● Enregistrement', x + 5, y + 11, Math.max(0, w - 8));
    const mid = y + CLIP_BAR + (h - CLIP_BAR) / 2, amp = (h - CLIP_BAR - 4) / 2;
    const pxPerPeak = (L.block / L.sr) * S.bpm / 60 * S.view.pxPerBeat;
    g.fillStyle = C['--ink'];
    const step = Math.max(1, Math.floor(1 / Math.max(pxPerPeak, 1e-6)));
    for (let k = 0; k < L.peaks.length; k += step) {
      let p = 0; for (let j = k; j < Math.min(L.peaks.length, k + step); j++) p = Math.max(p, L.peaks[j]);
      const px = x + k * pxPerPeak; if (px < -2 || px > this.w) continue;
      const a = Math.min(1, p) * amp; g.fillRect(px, mid - a, Math.max(1, pxPerPeak * step), a * 2 || 1);
    }
  },

  rr(x, y, w, h, r) { const g = this.g; w = Math.max(0, w); h = Math.max(0, h); r = Math.max(0, Math.min(r, w / 2, h / 2)); g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); },

  /* ================== SOURIS ================== */
  hitClipZone(x, y) {
    const h = this.clipAt(x, y); if (!h) return null;
    const { r, clip: c } = h;
    const fi = c.fadeIn * S.bpm / 60 * S.view.pxPerBeat, fo = c.fadeOut * S.bpm / 60 * S.view.pxPerBeat;
    if (r.w > 30 && Math.abs(y - (r.y + CLIP_BAR)) < FADE_R) {
      if (Math.abs(x - (r.x + Math.max(4, fi))) < FADE_R) return { ...h, zone: 'fadeIn' };
      if (Math.abs(x - (r.x + r.w - Math.max(4, fo))) < FADE_R) return { ...h, zone: 'fadeOut' };
    }
    const edge = Math.min(EDGE, r.w / 3);
    if (x - r.x < edge) return { ...h, zone: 'left' };
    if (r.x + r.w - x < edge) return { ...h, zone: 'right' };
    return { ...h, zone: 'body' };
  },

  down(e) {
    hideCtx(); S.focus = 'timeline';
    if (e.button === 2) return;
    // clic molette maintenu = main : on fait glisser la vue (horizontal + vertical)
    if (e.button === 1) {
      e.preventDefault(); this.cv.setPointerCapture(e.pointerId);
      this.drag = { kind: 'pan', cx: e.clientX, cy: e.clientY, sx: S.view.scrollX, sy: S.view.scrollY };
      this.cv.style.cursor = 'grabbing';
      return;
    }
    const p = this.local(e); ensureCtx();
    this.cv.setPointerCapture(e.pointerId);
    // --- bande de boucle ---
    if (p.y < LOOP_H) {
      const b = this.xb(p.x), z = this.loopZone(p.x);
      History.push();
      if (z === 'a') this.drag = { kind: 'loopA' };
      else if (z === 'b') this.drag = { kind: 'loopB' };
      else if (z === 'mid') this.drag = { kind: 'loopMove', b0: b, a: S.loop.a, bb: S.loop.b };
      else { const s = this.snapB(b, e); S.loop.a = s; S.loop.b = s; this.drag = { kind: 'loopB', fresh: true }; }
      return;
    }
    // --- règle : positionner la tête de lecture ---
    if (p.y < HEAD_H) {
      const o = this.offTab;
      if (o && p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h) { this.showPlayhead(); return; }
      if (S.end != null && Math.abs(p.x - this.bx(S.end)) < 9) { History.push(); this.drag = { kind: 'end' }; return; }   // attraper le drapeau FIN
      this.drag = { kind: 'seek' }; this.followPaused = false; Bus.emit('transport'); this.seekTo(p.x, e); return;
    }
    // --- voies ---
    const ti = this.trackAt(p.y);
    if (ti >= 0) selectTrack(S.tracks[ti].id);
    const hit = this.hitClipZone(p.x, p.y);
    if (S.tool === 'cut' && hit) { this.split(hit.clip, hit.track, this.snapB(this.xb(p.x), e)); return; }
    if (hit) {
      const c = hit.clip;
      if (e.shiftKey) { if (S.sel.has(c.id)) { S.sel.delete(c.id); Bus.emit('sel'); return; } S.sel.add(c.id); }
      else if (!S.sel.has(c.id)) { S.sel.clear(); S.sel.add(c.id); }
      Bus.emit('sel');
      const base = { x0: p.x, y0: p.y, clip: c, track: hit.track, ti: hit.i, pushed: false, copy: e.ctrlKey };
      if (hit.zone === 'body') {
        base.kind = 'move';
        base.orig = [...S.sel].map((id) => { const f = findClip(id); return f && { id, start: f.clip.start, ti: S.tracks.indexOf(f.track) }; }).filter(Boolean);
      } else {
        base.kind = hit.zone;
        base.o = { start: c.start, offset: c.offset, dur: c.dur, fadeIn: c.fadeIn, fadeOut: c.fadeOut };
      }
      this.drag = base;
      return;
    }
    // vide : rectangle de sélection (ou clic simple = tête de lecture)
    if (!e.shiftKey) { S.sel.clear(); Bus.emit('sel'); }
    this.drag = { kind: 'band', x0: p.x, y0: p.y, moved: false, base: new Set(S.sel) };
  },

  seekTo(x, e) {
    S.pos = clampToLoop(Math.max(0, this.snapB(this.xb(x), e)));
    if (S.playing && !S.recording) { play(S.pos); }
    Bus.emit('pos');
  },

  move(e) {
    const p = this.local(e), d = this.drag;
    if (!d) { this.updateHover(p, e); return; }
    const C = (fn) => { if (!d.pushed) { History.push(); d.pushed = true; } fn(); this.dirty = true; Bus.emit('edit'); };
    const b = this.xb(p.x);
    switch (d.kind) {
      case 'pan':
        S.view.scrollX = d.sx - (e.clientX - d.cx);
        S.view.scrollY = d.sy - (e.clientY - d.cy);
        this.clampScroll(); this.dirty = true; Bus.emit('scroll');
        if (S.playing) this.pauseFollow();     // ne pas ramener la vue de force pendant qu'on explore
        return;
      case 'seek': this.seekTo(p.x, e); break;
      case 'end': S.end = Math.max(this.gridStep() || 0.25, this.snapB(b, e)); Bus.emit('end'); this.dirty = true; break;
      case 'loopA': S.loop.a = Math.max(0, Math.min(this.snapB(b, e), S.loop.b - (this.gridStep() || 0.25))); this.dirty = true; break;
      case 'loopB': {
        const s = Math.max(0, this.snapB(b, e));
        if (d.fresh) { d.anchor ??= S.loop.a; S.loop.a = Math.min(d.anchor, s); S.loop.b = Math.max(d.anchor, s); if (S.loop.b > S.loop.a) setLoop(true); }
        else S.loop.b = Math.max(S.loop.a + (this.gridStep() || 0.25), s);
        this.dirty = true; break;
      }
      case 'loopMove': { const dl = this.snapB(d.a + (b - d.b0), e) - d.a; const nd = Math.max(-d.a, dl); S.loop.a = d.a + nd; S.loop.b = d.bb + nd; this.dirty = true; break; }
      case 'move': {
        if (!d.moved && Math.hypot(p.x - d.x0, p.y - d.y0) < 3) return;
        C(() => {
          if (!d.moved && d.copy) {      // Ctrl+glisser = dupliquer
            const ids = [];
            d.orig.forEach((o) => { const f = findClip(o.id); const cp = cloneClip(f.clip); f.track.clips.push(cp); ids.push(cp.id); o.id = cp.id; });
            S.sel = new Set(ids); const f = findClip(ids[0]); if (f) d.clip = f.clip;
          }
          d.moved = true;
          const anchor = d.orig.find((o) => o.id === d.clip.id) || d.orig[0];
          const target = this.snapB(anchor.start + (b - this.xb(d.x0)), e);
          let db = target - anchor.start;
          const minStart = Math.min(...d.orig.map((o) => o.start)); if (minStart + db < 0) db = -minStart;
          let dti = this.rawTrackAt(p.y) - anchor.ti;
          const minTi = Math.min(...d.orig.map((o) => o.ti)), maxTi = Math.max(...d.orig.map((o) => o.ti));
          dti = clamp(dti, -minTi, S.tracks.length - 1 - maxTi);
          for (const o of d.orig) {
            const f = findClip(o.id); if (!f) continue;
            f.clip.start = o.start + db;
            const nt = S.tracks[o.ti + dti];
            if (nt !== f.track) { f.track.clips.splice(f.track.clips.indexOf(f.clip), 1); nt.clips.push(f.clip); }
          }
        });
        break;
      }
      case 'left': C(() => {
        const c = d.clip, o = d.o, endB = o.start + s2b(o.dur);
        let ns = this.snapB(b, e);
        const minS = o.start - s2b(o.offset);                // pas avant le début du fichier
        ns = clamp(ns, Math.max(0, minS), endB - 0.0625);
        const dsec = b2s(ns - o.start);
        c.start = ns; c.offset = o.offset + dsec; c.dur = o.dur - dsec;
        c.fadeIn = Math.min(o.fadeIn, c.dur / 2);
      }); break;
      case 'right': C(() => {
        const c = d.clip, o = d.o, B = S.buffers.get(c.buf);
        let ne = this.snapB(b, e);
        const maxE = Bass.isBass(c) ? o.start + 64 * beatsPerBar() : o.start + s2b(B.buf.duration - o.offset);   // bassline : le motif se répète
        ne = clamp(ne, o.start + 0.0625, maxE);
        c.dur = b2s(ne - o.start); c.fadeOut = Math.min(o.fadeOut, c.dur / 2);
      }); break;
      case 'fadeIn': C(() => { const c = d.clip; c.fadeIn = clamp(b2s(b - c.start), 0.002, c.dur - c.fadeOut); }); break;
      case 'fadeOut': C(() => { const c = d.clip; c.fadeOut = clamp(b2s(clipEnd(c) - b), 0.002, c.dur - c.fadeIn); }); break;
      case 'band': {
        if (!d.moved && Math.hypot(p.x - d.x0, p.y - d.y0) < 4) return;
        d.moved = true; this.band = { x0: d.x0, y0: d.y0, x1: p.x, y1: p.y };
        const bx0 = Math.min(d.x0, p.x), bx1 = Math.max(d.x0, p.x), by0 = Math.min(d.y0, p.y), by1 = Math.max(d.y0, p.y);
        S.sel = new Set(d.base);
        S.tracks.forEach((t, i) => t.clips.forEach((c) => {
          const r = this.clipRect(c, i);
          if (r.x < bx1 && r.x + r.w > bx0 && r.y < by1 && r.y + r.h > by0) S.sel.add(c.id);
        }));
        Bus.emit('sel'); break;
      }
    }
  },

  up(e) {
    const d = this.drag; this.drag = null;
    if (!d) return;
    if (d.kind === 'band') {
      if (!d.moved && !e.shiftKey) { S.pos = Math.max(0, this.snapB(this.xb(d.x0), e)); if (S.playing && !S.recording) play(S.pos); Bus.emit('pos'); }
      this.band = null; this.dirty = true;
    }
    if (d.kind && (d.kind.startsWith('loop') || d.kind === 'end')) {
      const moved = d.kind.startsWith('loop') && S.loop.on && keepInLoop();   // la tête doit rester dans la zone
      markDirty(); if (!moved) relaunch();
    }
    if (d.pushed) { relaunch(); }
    this.updateHover(this.local(e), e);
  },

  updateHover(p, e) {
    const cv = this.cv;
    if (p.y < LOOP_H) { const z = this.loopZone(p.x); cv.style.cursor = z === 'a' || z === 'b' ? 'ew-resize' : z === 'mid' ? 'grab' : 'crosshair'; return; }
    const o = this.offTab;
    if (o && p.x >= o.x && p.x <= o.x + o.w && p.y >= o.y && p.y <= o.y + o.h) { cv.style.cursor = 'pointer'; return; }
    if (p.y < HEAD_H) { cv.style.cursor = S.end != null && Math.abs(p.x - this.bx(S.end)) < 9 ? 'ew-resize' : 'text'; return; }
    const h = this.hitClipZone(p.x, p.y);
    const prev = this.hover && this.hover.clip; this.hover = h;
    if ((h && h.clip) !== prev) this.dirty = true;
    if (S.tool === 'cut') { cv.style.cursor = 'crosshair'; this.cutX = h ? this.bx(this.snapB(this.xb(p.x), e)) : null; this.dirty = true; return; }
    this.cutX = null;
    cv.style.cursor = !h ? 'default' : h.zone === 'left' || h.zone === 'right' ? 'ew-resize' : h.zone.startsWith('fade') ? 'col-resize' : 'grab';
  },

  wheel(e) {
    e.preventDefault();
    const p = this.local(e), v = S.view;
    if (e.ctrlKey) { this.setZoom(v.pxPerBeat * Math.pow(1.0018, -e.deltaY), p.x); if (S.playing) this.pauseFollow(); }
    else if (e.altKey) { v.trackH = clamp(v.trackH - Math.sign(e.deltaY) * 8, 44, 220); Bus.emit('tracks'); }
    else if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) { v.scrollX += (e.shiftKey ? e.deltaY : e.deltaX); if (S.playing) this.pauseFollow(); }
    else v.scrollY += e.deltaY;
    this.clampScroll(); this.dirty = true; Bus.emit('scroll');
  },

  dbl(e) {
    const p = this.local(e);
    if (p.y < LOOP_H) { setLoop(!S.loop.on); return; }
    const h = this.clipAt(p.x, p.y);
    if (h && Bass.isBass(h.clip)) { BEd.open(h.clip.id, true); return; }   // double-clic : éditeur en pas + piano roll
    if (h) { // double-clic : boucler la zone du clip
      History.push(); S.loop.a = h.clip.start; S.loop.b = clipEnd(h.clip); setLoop(true); status('Boucle réglée sur le clip'); return;
    }
    if (p.y > HEAD_H && this.trackAt(p.y) < 0) addTrack();
  },

  context(e) {
    e.preventDefault();
    const p = this.local(e), h = this.clipAt(p.x, p.y), atB = this.snapB(this.xb(p.x), e);
    if (h) {
      if (!S.sel.has(h.clip.id)) { S.sel.clear(); S.sel.add(h.clip.id); Bus.emit('sel'); }
      const bass = Bass.isBass(h.clip);
      showCtx(e.clientX, e.clientY, [
        ...(bass ? [['Piano roll + éditeur en pas', 'double-clic', () => BEd.open(h.clip.id, true)], ['Éditeur en pas seul', '', () => { PR.hide(); BEd.open(h.clip.id); }], null] : []),
        ['Couper ici', 'C', () => this.split(h.clip, h.track, atB)],
        ['Dupliquer', 'Ctrl+D', duplicateSel],
        ['Copier', 'Ctrl+C', copySel],
        ['Monter d\'une piste', 'Alt+↑', () => moveSelTracks(-1)],
        ['Descendre d\'une piste', 'Alt+↓', () => moveSelTracks(1)],
        ['Renommer…', '', async () => { const n = await ask('Nom du clip', h.clip.name); if (n != null) { History.push(); h.clip.name = n; Bus.emit('edit'); } }],
        null,
        ['Normaliser', '', () => normalizeSel(), bass ? 'off' : ''],
        ['Gain +3 dB', '', () => gainSel(3)],
        ['Gain −3 dB', '', () => gainSel(-3)],
        ['Inverser (reverse)', '', () => reverseSel(), bass ? 'off' : ''],
        ['Boucler sur ce clip', '', () => { History.push(); S.loop.a = h.clip.start; S.loop.b = clipEnd(h.clip); setLoop(true); }],
        null,
        ['Supprimer', 'Suppr', deleteSel, 'danger'],
      ]);
    } else {
      const ti = this.trackAt(p.y);
      showCtx(e.clientX, e.clientY, [
        ['Coller ici (cette piste)', '', () => pasteAt(atB, ti >= 0 ? S.tracks[ti] : null), this.clipboard ? '' : 'off'],
        ['Placer la tête de lecture ici', '', () => { S.pos = atB; Bus.emit('pos'); }],
        ['Fin du morceau ici', 'E', () => setEnd(Math.max(TL.gridStep() || 0.25, atB))],
        [(S.autoLoop ? '✓ ' : '') + 'Boucler à la fin du son', '', () => { S.autoLoop = !S.autoLoop; markDirty(); relaunch(); TL.dirty = true; status(S.autoLoop ? 'La lecture revient au début quand il n\'y a plus de son' : 'La lecture continue après la fin du son'); }],
        ...(S.end != null ? [['Retirer la fin du morceau', '', () => setEnd(null)]] : []),
        ['Ajouter une piste', 'Ctrl+T', () => addTrack()],
      ]);
    }
  },

  split(c, t, atB) {
    if (atB <= c.start + 0.01 || atB >= clipEnd(c) - 0.01) return;
    History.push();
    const dsec = b2s(atB - c.start);
    const right = cloneClip(c, { start: atB, offset: c.offset + dsec, dur: c.dur - dsec, fadeIn: 0.004 });
    c.dur = dsec; c.fadeOut = 0.004;
    t.clips.push(right);
    Bus.emit('edit'); relaunch(); status('Clip coupé');
  },

  /* ---------- dépôt de fichiers / sons de la bibliothèque ---------- */
  async drop(e) {
    const p = this.local(e);
    let ti = this.rawTrackAt(p.y);
    const at = Math.max(0, this.snapB(this.xb(p.x), e));
    const libKey = e.dataTransfer.getData('text/x-lib');
    const items = [];
    if (libKey && libKey.startsWith('st:')) {        // basse / synthé venu du Saint Teh
      const it = STImp.findItem(libKey.slice(3)); if (!it) return;
      History.push();
      let t = S.tracks[ti]; if (!t || ti < 0) { t = newTrack(isVoice(it) ? 'Voix' : Bass.trackName(it.kind)); S.tracks.push(t); }
      const c = isVoice(it) ? await voiceClip(it, at) : STImp.makeClip(it, at); t.clips.push(c); S.sel.clear(); S.sel.add(c.id);
      syncTrackNodes(); Bus.emit('tracks'); Bus.emit('edit'); if (isVoice(it)) relaunch();
      status(`${c.name} posé — double-clic pour l'éditer`);
      return;
    }
    if (libKey && libKey.startsWith('drumE:')) {     // percussion : un instrument, des pas à cocher
      const [, inst, n] = libKey.split(':');
      History.push();
      let t = S.tracks[ti]; if (!t || ti < 0) { t = newTrack(Bass.trackName('drum', inst)); S.tracks.push(t); }
      const c = Bass.makeEmpty(+n, at, 'drum', inst); t.clips.push(c); S.sel.clear(); S.sel.add(c.id);
      syncTrackNodes(); Bus.emit('tracks'); Bus.emit('edit');
      BEd.open(c.id);
      status(`${drumName(inst)} · 16 pas — clic sur un pas = coup, clic droit = accent`);
      return;
    }
    if (libKey && libKey.startsWith('noteE:')) {     // basse / synthé vierge à écrire
      const [, kind, n] = libKey.split(':');
      History.push();
      let t = S.tracks[ti]; if (!t || ti < 0) { t = newTrack(Bass.trackName(kind)); S.tracks.push(t); }
      const c = Bass.makeEmpty(+n, at, kind); t.clips.push(c); S.sel.clear(); S.sel.add(c.id);
      syncTrackNodes(); Bus.emit('tracks'); Bus.emit('edit');
      BEd.open(c.id);
      status(`${kind === 'synth' ? 'Synthé' : 'Bassline'} vierge de ${c.pat.length} pas — touche un pas, puis une note du clavier`);
      return;
    }
    if (libKey) {
      const id = await Lib.getBufferId(libKey); if (id) items.push(id);
    } else {
      const json = [...e.dataTransfer.files].find((f) => /\.(json|midi?)$/i.test(f.name));
      if (json) { await STImp.load(json); return; }             // export du Saint Teh déposé ici
      const files = [...e.dataTransfer.files].filter((f) => /audio|\.(wav|mp3|ogg|flac|m4a|aiff?)$/i.test(f.type + f.name));
      if (!files.length) { status('Format non reconnu'); return; }
      status(`Import de ${files.length} fichier(s)…`, 0);
      for (const f of files) {
        try { const buf = await decodeFile(f); const id = addBuffer(buf, f.name.replace(/\.[^.]+$/, '')); Lib.addUser(id, f.name.replace(/\.[^.]+$/, '')); items.push(id); }
        catch (err) { status(`Impossible de lire ${f.name}`); }
      }
    }
    if (!items.length) return;
    History.push();
    items.forEach((id, k) => {
      let t = S.tracks[ti + k];
      if (!t || ti + k < 0) { t = newTrack(); S.tracks.push(t); }
      const c = newClip(id, at); t.clips.push(c);
      S.sel.clear(); S.sel.add(c.id);
    });
    syncTrackNodes(); Bus.emit('tracks'); Bus.emit('edit'); relaunch();
    status(items.length > 1 ? `${items.length} sons ajoutés` : 'Son ajouté');
  },
};

/* ---------- opérations sur la sélection ---------- */
function selClips() { return [...S.sel].map(findClip).filter(Boolean); }
function deleteSel() {
  const l = selClips(); if (!l.length) return; History.push();
  l.forEach(({ clip, track }) => track.clips.splice(track.clips.indexOf(clip), 1));
  S.sel.clear(); Bus.emit('edit'); relaunch();
}
function duplicateSel() {
  const l = selClips(); if (!l.length) return; History.push();
  const { len } = blockLen(l);
  S.sel.clear();
  l.forEach(({ clip, track }) => { const c = cloneClip(clip, { start: clip.start + len }); track.clips.push(c); S.sel.add(c.id); });
  Bus.emit('edit'); relaunch();
}
/* Pas de répétition d'un bloc de clips (pour coller / dupliquer « à la suite »).
   - Un seul départ : longueur du bloc arrondie à la grille au-dessus.
   - Plusieurs départs (A … B) : on garde l'écart entre eux, même vide → la copie de A
     arrive après B avec le même écart que celui qui séparait A de B. Le rythme continue.
     Ex. A=0, B=2 → A' = 4, B' = 6.
   Jamais moins que la longueur du bloc (pas de chevauchement). */
// fin « musicale » d'un clip : sans la queue presque muette du son (les basslines et boucles gardent leur longueur exacte)
function clipAudEnd(c) {
  const B = S.buffers.get(c.buf);
  if (Bass.isBass(c) || !B || B.loopDur || B.audEnd == null) return clipEnd(c);
  const e = Math.min(c.offset + c.dur, B.audEnd) - c.offset;
  return c.start + s2b(Math.max(e, Math.min(c.dur, 0.02)));
}
function blockLen(l) {
  const a = Math.min(...l.map((f) => f.clip.start));
  const b = Math.max(...l.map((f) => clipEnd(f.clip)));          // fin visible
  const bAud = Math.max(...l.map((f) => clipAudEnd(f.clip)));    // fin audible (sans la queue quasi muette)
  const st = TL.gridStep();
  let len = b - a;
  if (st) {
    // arrondi à la grille la PLUS PROCHE (pas de vide pour un kick de 1,08 temps → collé au temps suivant)…
    len = Math.max(st, Math.round(len / st) * st);
    // …mais jamais par-dessus une partie encore audible (une voix, un long son) : là on arrondit au-dessus
    if (a + len < bAud - 1e-6) len = Math.ceil((bAud - a) / st - 1e-6) * st;
  }
  const starts = [...new Set(l.map((f) => Math.round(f.clip.start * 1000) / 1000))].sort((x, y) => x - y);
  if (starts.length >= 2) {
    const gap = starts[starts.length - 1] - starts[starts.length - 2];     // dernier écart entre deux départs
    const period = starts[starts.length - 1] - starts[0] + gap;
    if (period >= bAud - a - 1e-6) len = period;
    else if (st) len = Math.ceil((bAud - a) / gap - 1e-6) * gap;           // sons longs : multiple de l'écart qui couvre le bloc
  }
  return { a, len };
}
/* Copier : on retient les clips, leur piste d'origine et la position "à la suite" du bloc. */
function copySel() {
  const l = selClips(); if (!l.length) return;
  const { a, len } = blockLen(l);
  const ti0 = Math.min(...l.map((f) => S.tracks.indexOf(f.track)));
  TL.clipboard = {
    items: l.map(({ clip, track }) => ({ clip: cloneClip(clip, { start: clip.start - a }), dt: S.tracks.indexOf(track) - ti0 })),
    len, trackId: S.tracks[ti0].id, next: a + len,
  };
  status(`${l.length} clip(s) copié(s) — Ctrl+V les colle à la suite`);
}
/* Coller : sans position → à la suite du copié, sur sa piste d'origine.
   Ctrl+V répétés = les copies s'enchaînent bout à bout. Avec position (clic droit) → à cet endroit. */
function pasteAt(beat, track) {
  const cb = TL.clipboard; if (!cb) return;
  const chained = beat == null;
  if (chained) { beat = cb.next; track = trackById(cb.trackId) || track; }
  const t0 = track || trackById(S.selTrack) || S.tracks[0]; if (!t0) return;
  History.push(); S.sel.clear();
  const i0 = S.tracks.indexOf(t0);
  cb.items.forEach(({ clip, dt }) => {
    let t = S.tracks[i0 + dt]; if (!t) { t = newTrack(); S.tracks.push(t); }
    const c = cloneClip(clip, { start: beat + clip.start }); t.clips.push(c); S.sel.add(c.id);
  });
  cb.next = beat + cb.len; cb.trackId = t0.id;          // le prochain Ctrl+V se met derrière celui-ci
  // garder le collage visible
  const xe = TL.bx(cb.next);
  if (xe > TL.w - 20) { S.view.scrollX += xe - TL.w * 0.7; TL.clampScroll(); Bus.emit('scroll'); }
  syncTrackNodes(); Bus.emit('tracks'); Bus.emit('edit'); relaunch();
}
/* déplacer les clips sélectionnés d'une piste vers le haut (-1) ou vers le bas (+1) */
function moveSelTracks(d) {
  const l = selClips(); if (!l.length) { status('Sélectionne un clip'); return; }
  const idx = l.map((f) => S.tracks.indexOf(f.track));
  if (d < 0 && Math.min(...idx) === 0) { status('Déjà sur la première piste'); return; }
  History.push();
  if (d > 0 && Math.max(...idx) === S.tracks.length - 1) S.tracks.push(newTrack());   // descendre depuis la dernière : nouvelle piste
  l.forEach(({ clip, track }) => {
    const nt = S.tracks[S.tracks.indexOf(track) + d]; if (!nt) return;
    track.clips.splice(track.clips.indexOf(clip), 1); nt.clips.push(clip);
  });
  const t0 = findClip(l[0].clip.id); if (t0) selectTrack(t0.track.id);
  syncTrackNodes(); Bus.emit('tracks'); Bus.emit('edit'); relaunch();
  status(`${l.length} clip(s) ${d < 0 ? 'montés' : 'descendus'} d'une piste`);
}
function splitSelAtPlayhead() {
  const l = selClips().filter(({ clip }) => S.pos > clip.start && S.pos < clipEnd(clip));
  const targets = l.length ? l : S.tracks.flatMap((t) => (S.selTrack === t.id ? t.clips : []).filter((c) => S.pos > c.start && S.pos < clipEnd(c)).map((c) => ({ clip: c, track: t })));
  targets.forEach(({ clip, track }) => TL.split(clip, track, S.pos));
}
function normalizeSel() {
  const l = selClips().filter((f) => !Bass.isBass(f.clip)); if (!l.length) return; History.push();
  l.forEach(({ clip }) => {
    const B = S.buffers.get(clip.buf), sr = B.buf.sampleRate; let pk = 0;
    const a = Math.floor(clip.offset * sr), b = Math.min(B.buf.length, Math.ceil((clip.offset + clip.dur) * sr));
    for (let ch = 0; ch < B.buf.numberOfChannels; ch++) { const d = B.buf.getChannelData(ch); for (let i = a; i < b; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; } }
    if (pk > 0) clip.gain = 0.98 / pk;
  });
  Bus.emit('edit'); status('Normalisé (−0,2 dB)');
}
function gainSel(db) {
  const l = selClips(); if (!l.length) return; History.push();
  l.forEach(({ clip }) => { clip.gain = clamp(clip.gain * dbToGain(db), 0.01, 16); });
  Bus.emit('edit'); status(`Gain ${db > 0 ? '+' : ''}${db} dB`);
}
function reverseSel() {
  const l = selClips().filter((f) => !Bass.isBass(f.clip)); if (!l.length) return; History.push();
  const done = new Map();
  l.forEach(({ clip }) => {
    const B = S.buffers.get(clip.buf);
    let nid = done.get(clip.buf);
    if (!nid) {
      const ctx = ensureCtx(), src = B.buf, r = ctx.createBuffer(src.numberOfChannels, src.length, src.sampleRate);
      for (let ch = 0; ch < src.numberOfChannels; ch++) { const a = src.getChannelData(ch), b = r.getChannelData(ch); for (let i = 0, n = a.length; i < n; i++) b[i] = a[n - 1 - i]; }
      nid = addBuffer(r, B.name + ' (rev)'); done.set(clip.buf, nid);
    }
    clip.offset = B.buf.duration - (clip.offset + clip.dur); clip.buf = nid;
    [clip.fadeIn, clip.fadeOut] = [clip.fadeOut, clip.fadeIn];
  });
  Bus.emit('edit'); relaunch(); status('Inversé');
}

/* ---------- menu contextuel ---------- */
function showCtx(x, y, items) {
  const m = $('ctxMenu'); m.innerHTML = '';
  items.forEach((it) => {
    if (!it) { m.appendChild(document.createElement('hr')); return; }
    const [label, kbd, fn, cls] = it;
    if (cls === 'off') return;
    const b = document.createElement('button'); if (cls) b.className = cls;
    b.innerHTML = `<span>${label}</span><kbd>${kbd || ''}</kbd>`;
    b.onclick = () => { hideCtx(); fn(); };
    m.appendChild(b);
  });
  m.hidden = false;
  const r = m.getBoundingClientRect();
  m.style.left = Math.min(x, innerWidth - r.width - 6) + 'px';
  m.style.top = Math.min(y, innerHeight - r.height - 6) + 'px';
}
function hideCtx() { $('ctxMenu').hidden = true; }
