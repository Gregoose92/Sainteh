'use strict';
/* ============================================================
   CLAVIER LIVE (AZERTY) + ENREGISTREMENT DE NOTES
   Blanches : Q S D F G H J K L M = Do Ré Mi Fa Sol La Si Do Ré Mi
   Noires   : Z E   T Y U   O P   = Do# Ré#  Fa# Sol# La#  Do# Ré#
   W / X = octave − / +   ·   Maj maintenue = accent
   Le son vient de la même voix que le rendu (bassVoice / leadVoice), en direct,
   dans la piste du clip (donc avec son volume, son pan, ses solos/mutes).
   REC : la boucle tourne sur le clip ; chaque note jouée s'écrit au pas le plus proche,
   une touche tenue pose des liaisons, jouer lié (legato) pose un slide (basse).
   ============================================================ */
const LIVE_MAP = { q: 0, z: 1, s: 2, e: 3, d: 4, f: 5, t: 6, g: 7, y: 8, h: 9, u: 10, j: 11, k: 12, o: 13, l: 14, p: 15, m: 16 };

const Live = {
  on: false, oct: 0, held: [], voice: null, vkey: '', rec: null,

  clip() { return Bass.editing ? BEd.clip() : null; },
  toggle(v = !this.on) {
    this.on = v; if (!v) this.allOff();
    status(v ? 'Clavier live : Q→M = notes, Z E T Y U O P = dièses, W/X = octave, Maj = accent' : 'Clavier live désactivé', v ? 6000 : 2000);
    J.act('clavier live ' + (v ? 'activé' : 'désactivé'));
    this.ui();
  },
  ui() {
    document.querySelectorAll('[data-live]').forEach((b) => b.setAttribute('aria-pressed', this.on));
    document.querySelectorAll('[data-liverec]').forEach((b) => b.setAttribute('aria-pressed', !!this.rec));
    document.querySelectorAll('[data-liveoct]').forEach((el) => { el.textContent = `Oct ${this.oct > 0 ? '+' : ''}${this.oct} · W/X`; });
  },
  // voix live : recréée quand l'instrument ou le son change
  getVoice() {
    const c = this.clip(); if (!c) return null;
    const ctx = ensureCtx(), f = findClip(c.id), key = JSON.stringify([c.id, c.kind, c.synth]);
    if (this.voice && this.vkey === key) return this.voice;
    if (this.voice) this.voice.dispose();
    const n = f && E.nodes.get(f.track.id), dest = n ? n.input : E.masterIn;
    const mk = c.kind === 'synth' ? leadVoice : c.kind === 'drum' ? (o, sy, b, d) => drumVoice(o, sy, b, d, c.inst) : bassVoice;
    this.voice = mk(ctx, c.synth, S.bpm, dest); this.voice.start(ctx.currentTime); this.vkey = key;
    return this.voice;
  },
  pitchSt(semi, accent) { const p = semi + 12 * this.oct; return St(1, ((p % 12) + 12) % 12, clamp(Math.floor(p / 12), -1, 2), accent); },
  allOff() { if (this.voice) this.voice.off(E.ctx.currentTime); this.held = []; this.lightKeys(); },

  down(key, accent) {
    const v = this.getVoice(); if (!v) return;
    const c = this.clip(), st = this.pitchSt(LIVE_MAP[key], accent), t = E.ctx.currentTime;
    const legato = this.held.length > 0;
    this.held = this.held.filter((h) => h.key !== key); this.held.push({ key, st });
    if (c.kind === 'drum') { v.on({ a: accent }, t + 0.005); if (this.rec) this.recHit(accent); this.lightKeys(); return; }   // percussion : chaque touche frappe
    v.on(st, t, legato);
    if (this.rec) this.recDown(st, legato);
    this.lightKeys();
  },
  up(key) {
    const i = this.held.findIndex((h) => h.key === key); if (i < 0) return;
    const was = this.held[i], sounding = i === this.held.length - 1; this.held.splice(i, 1);
    const v = this.voice, t = E.ctx.currentTime, c = this.clip();
    if (!sounding) { this.lightKeys(); return; }     // une touche plus ancienne relâchée : la note qui sonne continue
    if (this.rec) this.recUp(was);
    if (!v) return;
    if (this.held.length) {         // on revient à la note encore tenue (legato)
      const last = this.held[this.held.length - 1];
      v.on(last.st, t, true);
      if (this.rec) this.recDown(last.st, true);
    } else v.off(t);
    this.lightKeys();
  },
  lightKeys() {   // touches allumées sur le clavier de l'éditeur en pas
    const on = new Set(this.held.map((h) => h.st.n + (h.st.o - this.oct) * 12));
    if (!document.querySelector('#bKeys .bkey')) return;
    document.querySelectorAll('#bKeys .bkey').forEach((b, i) => b.classList.toggle('lit', on.has(i)));
  },

  /* ---------- enregistrement ---------- */
  stepNow(c) { const L = c.pat.length; return ((Math.round((S.pos - c.start + c.offB) * 4) % L) + L) % L; },
  /* REC en attente : rien ne bouge tant que tu n'as pas joué. La 1re note jouée démarre la boucle
     sur le clip et s'écrit au pas 1 ; ensuite tout se cale sur la grille. */
  async recStart() {
    const c = this.clip(); if (!c) return;
    if (S.recording) return;
    if (!this.on) this.toggle(true);
    if (S.playing) stop(false);
    History.push();                                          // tout l'enregistrement s'annule d'un Ctrl+Z
    this.rec = { clipId: c.id, cur: null, wrote: 0, waiting: true, prevLoop: { ...S.loop } };
    S.loop.a = c.start; S.loop.b = c.start + c.lenB; S.loop.on = true; $('bLoop').setAttribute('aria-pressed', true);
    S.noteRec = true; S.pos = c.start; Bus.emit('pos');
    status('● REC prêt — la première note jouée démarre l\'enregistrement au pas 1', 0);
    J.act('REC notes armé (attente de la 1re note)'); this.ui();
  },
  // 1re note : on lance la boucle à partir du début du clip, la note est au pas 1
  recGo(st) {
    const c = this.clip(); if (!c || !this.rec) return;
    this.rec.waiting = false;
    // le moteur démarre 60 ms après l'appel : on part 60 ms plus loin pour que « maintenant » = pas 1 pile
    play(c.start + s2b(0.06)); E.playFrom = c.start;
    const P = c.pat; P[0].g = 1; P[0].n = st.n || 0; P[0].o = st.o || 0; P[0].a = !!st.a; P[0].s = false;
    this.rec.cur = c.kind === 'drum' ? null : { st, start: 0, last: 0 }; this.rec.wrote++;
    status('● REC — enregistrement en cours (REC, ² ou Espace pour arrêter)', 0);
    this.view();
  },
  recStop() {
    if (!this.rec) return;
    const r = this.rec; this.rec = null; S.noteRec = false; E.countInEnd = -Infinity;
    if (S.playing) stop(true); else { S.pos = r.prevPos ?? S.pos; Bus.emit('transport'); }
    Object.assign(S.loop, r.prevLoop); $('bLoop').setAttribute('aria-pressed', S.loop.on);
    Bus.emit('edit');                                          // re-rendu du clip avec les notes jouées
    status(r.wrote ? `REC terminé : ${r.wrote} note(s) écrite(s) — Ctrl+Z pour annuler` : 'REC terminé : aucune note jouée');
    J.act('REC notes arrêté, ' + r.wrote + ' note(s)'); this.ui();
  },
  recToggle() { this.rec ? this.recStop() : this.recStart(); },
  recDown(st, legato) {
    if (this.rec.waiting) { this.recGo(st); return; }
    const c = this.clip(); if (!c || !S.playing) return;
    const k = this.stepNow(c), P = c.pat;
    if (legato && this.rec.cur && c.kind === 'bass') {        // jeu lié : slide sur le pas d'avant
      const pk = (k + P.length - 1) % P.length; if (P[pk].g) P[pk].s = true;
    }
    if (this.rec.cur && this.rec.cur.last === k) {           // deux notes sur le même pas : la dernière gagne
    }
    P[k].g = 1; P[k].n = st.n; P[k].o = st.o; P[k].a = !!st.a; P[k].s = false;
    this.rec.cur = { st, start: k, last: k };
    this.rec.wrote++; this.view();
  },
  // percussion : un coup au pas le plus proche (la 1re frappe démarre au pas 1)
  recHit(accent) {
    if (this.rec.waiting) { this.recGo({ n: 0, o: 0, a: accent }); return; }
    const c = this.clip(); if (!c || !S.playing) return;
    const s = c.pat[this.stepNow(c)]; s.g = 1; s.a = !!accent; s.n = 0; s.o = 0;
    this.rec.wrote++; this.view();
  },
  recUp(h) { if (this.rec && this.rec.cur && this.rec.cur.st.n === h.st.n && this.rec.cur.st.o === h.st.o) this.rec.cur = null; },
  // pendant la lecture : la touche tenue prolonge la note (liaisons)
  recTick() {
    const r = this.rec, c = this.clip(); if (!r || r.waiting || !r.cur || !c || !S.playing) return;
    // liaison : un pas n'est ajouté que quand on l'a vraiment atteint (arrondi vers le bas), pas à mi-chemin
    const L = c.pat.length, k = ((Math.floor((S.pos - c.start + c.offB) * 4) % L) + L) % L;
    if (k === (r.cur.start + L - 1) % L && r.cur.last === r.cur.start) return;   // juste avant le pas joué (note jouée un poil en avance)
    let i = (r.cur.last + 1) % L, guard = 0;
    while (r.cur.last !== k && guard++ < L) {
      if (i === r.cur.start) break;                            // on a fait le tour : on n'écrase pas le début
      const s = c.pat[i]; s.g = 2; s.n = r.cur.st.n; s.o = r.cur.st.o; s.a = false; s.s = false;
      r.cur.last = i; i = (i + 1) % L;
    }
    this.view();
  },
  _vt: 0,
  view() {   // rafraîchir les éditeurs sans re-rendre l'audio pendant l'enregistrement
    cancelAnimationFrame(this._vt);
    this._vt = requestAnimationFrame(() => { if (Bass.editing) BEd.render(); if (PR.open) PR.draw(); TL.dirty = true; });
  },
};
Bus.on('pos', () => { if (Live.rec) Live.recTick(); });
Bus.on('tempo', () => { Live.vkey = ''; });
Bus.on('edit', () => { if (Live.on && !Bass.editing) Live.allOff(); });

/* clavier : priorité sur tous les raccourcis quand le clavier live est actif et qu'un éditeur de notes est ouvert */
document.addEventListener('keydown', (e) => {
  if (!Live.on || !Bass.editing || e.target.closest?.('input,select,textarea,dialog') || e.ctrlKey || e.altKey || e.metaKey) return;
  const k = e.key.toLowerCase();
  if (k in LIVE_MAP) { e.preventDefault(); e.stopImmediatePropagation(); if (!e.repeat) Live.down(k, e.shiftKey); return; }
  if (k === 'w' || k === 'x') { e.preventDefault(); e.stopImmediatePropagation(); Live.allOff(); Live.oct = clamp(Live.oct + (k === 'x' ? 1 : -1), -1, 2); Live.ui(); status(`Octave ${Live.oct > 0 ? '+' : ''}${Live.oct}`, 1200); return; }
  if (k === 'r') { e.preventDefault(); e.stopImmediatePropagation(); Live.recToggle(); return; }
  if (k === ' ' && Live.rec) { e.preventDefault(); e.stopImmediatePropagation(); Live.recStop(); return; }
}, true);
document.addEventListener('keyup', (e) => {
  if (!Live.on) return;
  const k = e.key.toLowerCase();
  if (k in LIVE_MAP) { e.preventDefault(); Live.up(k); }
  else if (k === 'shift') { /* l'accent ne concerne que l'attaque */ }
}, true);
window.addEventListener('blur', () => Live.allOff());

/* boutons ⌨ / ● REC (dans l'éditeur en pas et dans le piano roll) */
document.addEventListener('click', (e) => {
  if (e.target.closest?.('[data-live]')) { Live.toggle(); }
  else if (e.target.closest?.('[data-liverec]')) { Live.recToggle(); }
});
