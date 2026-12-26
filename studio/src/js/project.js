'use strict';
/* ============================================================
   PROJET : nouveau / ouvrir / sauver / export WAV
   Fichier .ststudio = JSON (pistes, clips, réglages) + audio embarqué
   (WAV 24 bits en base64) → un seul fichier à copier, rien ne se perd.
   ============================================================ */
const Proj = {
  handle: null, path: null,     // fichier ouvert (pour Ctrl+S sans redemander)

  blank() {
    stop(); S.tracks = []; S.sel.clear(); S.selTrack = null; if (typeof BEd !== 'undefined') BEd.close();
    S.bpm = 130; S.sigNum = 4; S.sigDen = 4; S.loop = { on: false, a: 0, b: 16 }; S.end = null; S.autoLoop = true; S.pos = 0;
    // projet vide : les pistes se créent en déposant un son (ou + Piste / Ctrl+T)
    S.view.scrollX = 0; S.view.scrollY = 0; S.view.pxPerBeat = 32;
    S.name = 'Nouveau projet'; this.handle = null; this.path = null;
    History.undo = []; History.redo = [];
    syncTrackNodes(); Bus.emit('tracks'); Bus.emit('tempo'); Bus.emit('edit'); Bus.emit('pos'); Bus.emit('end');
    markDirty(false);
  },
  async newProject() {
    if (S.dirty && !confirm('Le projet n\'est pas sauvegardé. Créer un nouveau projet quand même ?')) return;
    this.blank(); this.clearAutosave(); status('Nouveau projet');
  },

  async serialize() {
    const used = new Set(); S.tracks.forEach((t) => t.clips.forEach((c) => { if (!Bass.isBass(c)) used.add(c.buf); }));   // basslines : recalculées au chargement
    const buffers = [];
    for (const id of used) {
      const B = S.buffers.get(id); if (!B) continue;
      buffers.push({ id, name: B.name, data: await blobToDataURL(encodeWav(B.buf, 24)) });
    }
    return JSON.stringify({
      app: 'SaintTehStudio', v: 1, name: S.name, bpm: S.bpm, sigNum: S.sigNum, sigDen: S.sigDen,
      loop: S.loop, end: S.end, autoLoop: S.autoLoop, metro: S.metro, view: S.view, tracks: S.tracks,
      master: E.masterGain ? E.masterGain.gain.value : 0.9, buffers,
    });
  },
  host() { return window.studioHost && window.studioHost.saveFile ? window.studioHost : null; },

  /* ---------- copie de secours automatique ----------
     Toutes les 2 minutes, si le projet a changé et qu'on ne joue pas, une copie est écrite dans le dossier
     du logiciel (recuperation-auto.ststudio). Au démarrage, on propose de la récupérer. Effacée dès qu'on
     sauvegarde pour de bon ou qu'on crée un nouveau projet. */
  startAutosave() {
    const H = this.host(); if (!H || !H.autosave) return;
    setInterval(async () => {
      if (!S.dirty || S.playing || S.recording || !S.tracks.some((t) => t.clips.length)) return;
      try { const json = await this.serialize(); await H.autosave(new TextEncoder().encode(json)); J.info('copie de secours écrite'); }
      catch (err) { J.err('copie de secours : ' + err.message); }
    }, 120000);
  },
  clearAutosave() { const H = this.host(); if (H && H.autosave) H.autosave(null).catch(() => {}); },
  async offerRecovery() {
    const H = this.host(); if (!H || !H.autosaveRead) return;
    let r = null; try { r = await H.autosaveRead(); } catch (_) {}
    if (!r || !r.bytes) return;
    const when = new Date(r.when).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' });
    if (!confirm(`Un projet non sauvegardé a été retrouvé (copie automatique du ${when}).\n\nLe récupérer ?`)) { this.clearAutosave(); return; }
    try { await this.load(new File([r.data], 'recuperation-auto.ststudio')); markDirty(true); status('Projet récupéré — sauvegarde-le avec Ctrl+S', 10000); }
    catch (err) { status('Récupération impossible : ' + err.message, 9000); }
  },
  async save(as = false) {
    if (S.recording) return;
    status('Sauvegarde…', 0);
    try {
      const json = await this.serialize();
      const H = this.host();
      if (H) {                                  // application Windows : vraie boîte de dialogue, écriture par le logiciel
        const data = new TextEncoder().encode(json);
        const r = await H.saveFile({ name: safeName(S.name) + '.ststudio', data, path: as ? null : this.path,
          filters: [{ name: 'Projet Saint Teh Studio', extensions: ['ststudio'] }] });
        if (r.canceled) { status('Sauvegarde annulée'); return; }
        if (r.error) throw new Error(r.error);
        this.path = r.path; S.name = r.name.replace(/\.ststudio$/i, '');
      } else {
        const blob = new Blob([json], { type: 'application/json' });
        if (window.showSaveFilePicker) {
          if (!this.handle || as) {
            this.handle = await window.showSaveFilePicker({ suggestedName: safeName(S.name) + '.ststudio',
              types: [{ description: 'Projet Saint Teh Studio', accept: { 'application/json': ['.ststudio'] } }] });
          }
          const w = await this.handle.createWritable(); await w.write(blob); await w.close();
          S.name = this.handle.name.replace(/\.ststudio$/i, '');
        } else downloadBlob(blob, safeName(S.name) + '.ststudio');
      }
      markDirty(false); this.clearAutosave(); status(`Projet sauvegardé ✓${this.path ? ' — ' + this.path : ''}`, 6000);
    } catch (err) { if (err.name !== 'AbortError') { status('Erreur de sauvegarde : ' + err.message, 10000); J.err('sauvegarde : ' + (err.stack || err.message)); } else status('Sauvegarde annulée'); }
  },
  async open() {
    if (S.dirty && !confirm('Le projet n\'est pas sauvegardé. Ouvrir un autre projet quand même ?')) return;
    const H = this.host();
    if (H) {
      const r = await H.openFile({ filters: [{ name: 'Projet Saint Teh Studio', extensions: ['ststudio', 'json'] }] });
      if (r.canceled) return;
      if (r.error) { status('Erreur : ' + r.error, 8000); return; }
      try { await this.load(new File([r.data], r.name)); this.path = r.path; }
      catch (err) { status(err.message, 8000); J.err('ouverture : ' + (err.stack || err.message)); }
      return;
    }
    if (window.showOpenFilePicker) {
      try {
        const [h] = await window.showOpenFilePicker({ types: [{ description: 'Projet Saint Teh Studio', accept: { 'application/json': ['.ststudio', '.json'] } }] });
        await this.load(await h.getFile()); this.handle = h;
      } catch (err) { if (err.name !== 'AbortError') status('Erreur : ' + err.message, 8000); }
    } else $('fileProj').click();
  },
  async load(file) {
    status('Chargement…', 0);
    const o = JSON.parse(await file.text());
    if (o.app !== 'SaintTehStudio') throw new Error('Ce fichier n\'est pas un projet Saint Teh Studio');
    stop();
    const ctx = ensureCtx();
    S.buffers.clear(); Lib.cache.clear(); Lib.user = []; Bass.cache.clear(); Bass.pending.clear(); BEd.close();
    for (const b of o.buffers) {
      const ab = await (await fetch(b.data)).arrayBuffer();
      const buf = await ctx.decodeAudioData(ab);
      addBuffer(buf, b.name, b.id); Lib.user.push({ bufferId: b.id, name: b.name });
    }
    Object.assign(S, { autoLoop: o.autoLoop !== false, end: o.end ?? null, bpm: o.bpm, sigNum: o.sigNum, sigDen: o.sigDen, loop: o.loop, metro: !!o.metro, tracks: o.tracks, name: o.name || file.name.replace(/\.[^.]+$/, '') });
    Object.assign(S.view, o.view || {});
    S.sel.clear(); S.selTrack = S.tracks[0] ? S.tracks[0].id : null; S.pos = 0;
    S.tracks.forEach((t) => { t.arm = false; });
    if (E.masterGain && o.master != null) E.masterGain.gain.value = o.master;
    History.undo = []; History.redo = [];
    syncTrackNodes(); Lib.render();
    Bus.emit('tracks'); Bus.emit('tempo'); Bus.emit('edit'); Bus.emit('pos'); Bus.emit('transport'); Bus.emit('end');
    Mix.refreshMaster && Mix.master && Mix.refreshMaster();
    markDirty(false); status(`Projet « ${S.name} » ouvert`);
  },

  async exportWav() {
    if (S.recording) return;
    let a = 0, b = s2b(projectEndSec());
    if (S.loop.on && S.loop.b > S.loop.a) { a = S.loop.a; b = S.loop.b; }
    else if (S.end) b = S.end;                 // début → marqueur de fin
    else b = b + beatsPerBar() * 0.5;      // un peu de marge pour les queues de son
    if (b - a <= 0.01) { status('Rien à exporter : la timeline est vide'); return; }
    status('Rendu du mix…', 0);
    await Bass.ready();
    const t0 = performance.now();
    const buf = await renderMix(a, b);
    // anti-saturation : on signale si ça clippe
    let pk = 0; for (let c = 0; c < buf.numberOfChannels; c++) { const d = buf.getChannelData(c); for (let i = 0; i < d.length; i++) { const v = Math.abs(d[i]); if (v > pk) pk = v; } }
    const blob = encodeWav(buf, 24);
    const name = safeName(S.name) + (S.loop.on ? ' (boucle)' : '') + '.wav';
    try {
      const H = this.host();
      if (H) {
        const r = await H.saveFile({ name, data: new Uint8Array(await blob.arrayBuffer()), filters: [{ name: 'Audio WAV', extensions: ['wav'] }] });
        if (r.canceled) { status('Export annulé'); return; }
        if (r.error) throw new Error(r.error);
      } else if (window.showSaveFilePicker) {
        const h = await window.showSaveFilePicker({ suggestedName: name, types: [{ description: 'Audio WAV', accept: { 'audio/wav': ['.wav'] } }] });
        const w = await h.createWritable(); await w.write(blob); await w.close();
      } else downloadBlob(blob, name);
      status(`Export OK : ${buf.duration.toFixed(1)} s, crête ${fmtDb(pk)} dB${pk > 1 ? ' ⚠ saturation : baisse le master' : ''} (${Math.round(performance.now() - t0)} ms)`, 9000);
    } catch (err) { if (err.name === 'AbortError') status('Export annulé'); else { status('Erreur export : ' + err.message, 9000); J.err('export : ' + (err.stack || err.message)); } }
  },
};

const safeName = (s) => (s || 'projet').replace(/[\\/:*?"<>|•]+/g, '').trim() || 'projet';
function blobToDataURL(blob) { return new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(blob); }); }
function downloadBlob(blob, name) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
