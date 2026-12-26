'use strict';
/* ============================================================
   JOURNAL → journal.txt (dans le dossier du logiciel)
   Note les erreurs, les actions (transport, édition, touches, souris,
   messages d'état) et une photo de l'état quand quelque chose plante.
   Sert au diagnostic : Claude le lit directement dans le dossier.
   ============================================================ */
const J = {
  lines: [],                       // copie mémoire (200 dernières lignes)
  log(level, msg) {
    const line = `[${level}] ${msg}`;
    this.lines.push(line); if (this.lines.length > 200) this.lines.shift();
    if (window.studioHost && window.studioHost.log) window.studioHost.log(level, msg);
  },
  info(m) { this.log('INFO', m); },
  act(m) { this.log('ACTION', m); },
  err(m) { this.log('ERREUR', m); this.log('ETAT', this.snapshot()); },
  snapshot() {
    try {
      const clips = S.tracks.reduce((n, t) => n + t.clips.length, 0);
      return [
        `pos=${fmtPos(S.pos)} (${S.pos.toFixed(3)} t)`, `lecture=${S.playing}`, `rec=${S.recording}`, `bpm=${S.bpm}`,
        `pistes=${S.tracks.length}`, `clips=${clips}`, `sel=${S.sel.size}`, `outil=${S.tool}`, `grille=${S.snap}`,
        `boucle=${S.loop.on ? S.loop.a + '→' + S.loop.b : 'off'}`, `fin=${S.end ?? 'aucune'}`,
        `vue x=${Math.round(S.view.scrollX)} y=${Math.round(S.view.scrollY)} zoom=${S.view.pxPerBeat.toFixed(1)}px/t`,
        `suivi=${S.follow}${typeof TL !== 'undefined' && TL.followPaused ? '(pause)' : ''}`,
        `audio=${E.ctx ? E.ctx.state : 'non démarré'}`, `sources=${E.sources.length}`,
      ].join(' · ');
    } catch (e) { return 'photo impossible : ' + e.message; }
  },
};

/* ---------- erreurs ---------- */
window.addEventListener('error', (e) => J.err(`${e.message} @ ${(e.filename || '').split('/').pop()}:${e.lineno}:${e.colno}${e.error && e.error.stack ? '\n' + e.error.stack : ''}`));
window.addEventListener('unhandledrejection', (e) => J.err('promesse rejetée : ' + (e.reason && (e.reason.stack || e.reason.message) || e.reason)));
['error', 'warn'].forEach((k) => {
  const orig = console[k].bind(console);
  console[k] = (...a) => { orig(...a); J.log(k === 'error' ? 'ERREUR' : 'ALERTE', a.map((x) => (x && x.stack) || (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(' ')); };
});

/* ---------- branchements (une fois tout le code chargé) ---------- */
window.addEventListener('DOMContentLoaded', () => {
  J.info(`interface prête · écran ${screen.width}×${screen.height} @${devicePixelRatio} · fenêtre ${innerWidth}×${innerHeight}`);

  // messages d'état = la plupart des actions de l'utilisateur
  const st = window.status;
  window.status = function (msg, ms) { if (msg && msg !== 'Prêt.') J.act('état : ' + msg); return st(msg, ms); };
  status = window.status;

  // annuler / rétablir / modifications
  const push = History.push.bind(History);
  History.push = () => { push(); J.log('EDIT', `modification (annulable n°${History.undo.length})`); };

  // transport
  let was = { p: false, r: false };
  Bus.on('transport', () => {
    if (S.playing !== was.p || S.recording !== was.r) J.act(`${S.recording ? 'ENREGISTREMENT' : S.playing ? 'LECTURE' : 'STOP'} à ${fmtPos(S.pos)}`);
    was = { p: S.playing, r: S.recording };
  });
  const later = (fn) => { let t; return () => { clearTimeout(t); t = setTimeout(fn, 400); }; };
  Bus.on('end', later(() => J.act(`fin du morceau = ${S.end ?? 'aucune'}`)));
  Bus.on('tempo', later(() => J.act(`tempo ${S.bpm} · mesure ${S.sigNum}/${S.sigDen}`)));
  let nT = -1; Bus.on('tracks', () => { if (S.tracks.length !== nT) { J.act(`pistes : ${S.tracks.length}`); nT = S.tracks.length; } });

  // touches (hors saisie de texte)
  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,select,textarea,dialog') || ['Control', 'Shift', 'Alt', 'Meta'].includes(e.key)) return;
    J.log('TOUCHE', (e.ctrlKey ? 'Ctrl+' : '') + (e.shiftKey ? 'Maj+' : '') + (e.altKey ? 'Alt+' : '') + (e.key === ' ' ? 'Espace' : e.key));
  }, true);

  // gestes souris sur la timeline (à la fin du geste)
  const up = TL.up.bind(TL);
  TL.up = function (e) {
    const d = this.drag;
    if (d && d.kind) J.log('SOURIS', `${d.kind}${d.moved ? ' (déplacé)' : ''}${d.kind === 'move' ? ' · ' + d.orig.length + ' clip(s)' : ''} → pos ${fmtPos(S.pos)}`);
    return up(e);
  };
  // boutons de l'interface
  document.addEventListener('click', (e) => {
    const b = e.target.closest?.('button'); if (!b || b.closest('.ctx')) return;
    J.log('CLIC', (b.title || b.textContent || b.id).split('—')[0].trim().slice(0, 60));
  }, true);
  document.addEventListener('click', (e) => { const b = e.target.closest?.('.ctx button'); if (b) J.log('MENU', b.querySelector('span').textContent); }, true);

  // infos audio au premier démarrage du moteur
  const ens = window.ensureCtx; let told = false;
  window.ensureCtx = ensureCtx = function () {
    const c = ens(); if (!told && c) { told = true; J.info(`audio : ${c.sampleRate} Hz · latence sortie ≈ ${Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000)} ms`); }
    return c;
  };
});
