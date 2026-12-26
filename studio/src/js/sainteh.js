'use strict';
/* ============================================================
   IMPORT DEPUIS L'APPLI « LE SAINT TEH » (téléphone)
   Sur le téléphone : Pads → ⬇ Exporter → Enregistrer / 📤 Envoyer → un fichier le-saint-teh_….json
   Ici : bouton « 📱 Saint Teh » (bibliothèque) ou glisser le fichier sur la fenêtre.
   On récupère : le morceau en cours (3 basses + 3 synthés, notes ET son) et tous les pads de basse / synthé.
   Les pas ont exactement le même format (g, n, o, a, s), les potards la même échelle 0..1 et les moteurs
   les mêmes fréquences de base : une basse importée sonne comme sur le téléphone.
   ============================================================ */
const ST_BASSK = { cutoff: 'cutoff', res: 'res', env: 'env', decay: 'decay', accent: 'accent', att: 'att', adec: 'adec', rel: 'rel', drive: 'drive', bsub: 'sub', blfor: 'lfoRate', blfod: 'lfoDepth', bdly: 'dly', brev: 'rev', vol: 'vol', tune: 'tuneK', pump: 'pump', pumpr: 'pumpr' };
const ST_SYNK = ['yoct', 'ydet', 'ycut', 'yres', 'yenv', 'yatt', 'ydec', 'ysus', 'yrel', 'ygl', 'ydly', 'yrev', 'yint', 'ysub', 'ynoise', 'ylfor', 'ylfod', 'ydrv', 'yvol'];
const stOne = (v, list, d) => (list.includes(v) ? v : d);
const stNum = (v) => { const x = +v; return x >= 0 && x <= 1 ? x : undefined; };
const stLen = (n) => ([16, 32, 64].includes(+n) ? +n : 16);
function stSteps(pat, len) {
  if (!Array.isArray(pat)) return null;
  const out = [];
  for (let i = 0; i < len; i++) {
    const s = pat[i] || {};
    out.push({ g: [0, 1, 2].includes(s.g) ? s.g : 0, n: Number.isInteger(s.n) ? ((s.n % 12) + 12) % 12 : 9, o: clamp(Number.isInteger(s.o) ? s.o : 0, -1, 2), a: !!s.a, s: !!s.s });
  }
  // une liaison sans note devant devient une note (sécurité)
  out.forEach((s, i) => { if (s.g === 2 && (i === 0 || out[i - 1].g === 0)) s.g = 1; });
  return out;
}
const notesIn = (pat) => pat.filter((s) => s.g === 1).length;

/* un élément importable → réglages Studio */
function stBass(p, pat, len, opt) {
  const synth = { ...SYNTH_DEF };
  for (const [k, d] of Object.entries(ST_BASSK)) { const v = stNum(p && p[k]); if (v !== undefined) synth[d] = v; }
  synth.wave = stOne(opt.wave, ['sawtooth', 'square', 'triangle'], 'sawtooth');
  synth.ftype = stOne(opt.ftype, ['lowpass', 'bandpass', 'highpass'], 'lowpass');
  synth.lfoT = stOne(opt.lfoT, ['cut', 'pitch'], 'cut');
  const steps = stSteps(pat, stLen(len)); if (!steps) return null;
  const preset = BPRESETS.some((x) => x[0] === opt.preset) ? opt.preset : '';
  return { kind: 'bass', pat: steps, synth, preset };
}
function stSynth(p, Y) {
  if (!Y || typeof Y !== 'object') return null;
  const synth = { ...YDEF };
  ST_SYNK.forEach((k) => { const v = stNum(p && p[k]); if (v !== undefined) synth[k] = v; });
  synth.wave = stOne(Y.wave, ['sawtooth', 'square', 'triangle', 'sine'], 'sawtooth');
  synth.ftype = stOne(Y.ftype, ['lowpass', 'bandpass', 'highpass'], 'lowpass');
  synth.lfoT = stOne(Y.lfoT, ['cut', 'pitch'], 'cut');
  synth.chord = stOne(Y.chord, ['off', '5', 'min', 'maj', 'm7', 'sus'], 'off');
  const steps = stSteps(Y.pat, stLen(Y.len)); if (!steps) return null;
  const preset = YPRESETS.some((x) => x[0] === Y.preset) ? Y.preset : '';
  return { kind: 'synth', pat: steps, synth, preset, gtr: Y.eng === 'gtr' };
}

/* lit un export (banque) ou une sauvegarde du Saint Teh → liste d'éléments importables */
function parseSaintTeh(j) {
  const items = [];
  const song = j && j.app === 'le-saint-teh' ? j.song : (j && Array.isArray(j.pat) && j.P ? j : null);
  if (!song && !(j && j.pads)) return null;
  // group = la voix du téléphone : b1..b3 (basses), y1..y3 (synthés) — sert à tout cocher d'un coup
  const add = (label, it, from, group) => { if (it && notesIn(it.pat)) items.push({ label, from, group, ...it }); };
  if (song) {
    const vc = song.vc || { b: 0, y: 0 }, P = song.P || {}, vs = song.vs || {};
    for (let v = 0; v < 3; v++) {
      if (v === (vc.b || 0)) add(`Basse ${v + 1} (morceau)`, stBass(P, song.pat, song.BL, { wave: song.wave, ...(song.B || {}) }), 'morceau', 'b' + (v + 1));
      else { const a = vs.b && vs.b[v]; if (a) add(`Basse ${v + 1} (morceau)`, stBass(a.p, a.pat, a.BL, a), 'morceau', 'b' + (v + 1)); }
    }
    for (let v = 0; v < 3; v++) {
      if (v === (vc.y || 0)) add(`Synthé ${v + 1} (morceau)`, stSynth(P, song.Y), 'morceau', 'y' + (v + 1));
      else { const a = vs.y && vs.y[v]; if (a) add(`Synthé ${v + 1} (morceau)`, stSynth(a.p, a.o), 'morceau', 'y' + (v + 1)); }
    }
  }
  const vx = j && vxClean(j.vox);
  if (vx) items.push(voiceItem(vx, song && song.P, 'Voix (morceau)', 'morceau'));
  const pads = j && j.pads;
  if (pads && typeof pads === 'object') {
    if (pads.b && !pads.b0) pads.b0 = pads.b; if (pads.y && !pads.y0) pads.y0 = pads.y;
    ['b0', 'b1', 'b2', 'y0', 'y1', 'y2'].forEach((r) => (Array.isArray(pads[r]) ? pads[r] : []).forEach((d, i) => {
      if (!d || !d.s) return;
      const voice = +r[1] + 1;
      if (r[0] === 'b' && d.s.pat) add(`Pad basse ${voice} · ${i + 1}`, stBass(d.p, d.s.pat.pat, d.s.pat.BL, d.s.B || {}), 'pads', 'b' + voice);
      if (r[0] === 'y' && d.s.Y) add(`Pad synthé ${voice} · ${i + 1}`, stSynth(d.p, d.s.Y), 'pads', 'y' + voice);
    }));
  }
  return items;
}

const ST_GROUPS = [['b1', 'Basse 1'], ['b2', 'Basse 2'], ['b3', 'Basse 3'], ['y1', 'Synthé 1'], ['y2', 'Synthé 2'], ['y3', 'Synthé 3'], ['v', 'Voix'], ['x', 'Piste importée']];
/* élément « voix » : rendu en audio au moment de l'écoute / du dépôt (pat = repères des mots, pour l'affichage) */
function voiceItem(vx, P, label, from) {
  const pat = []; vx.words.forEach((w) => { pat.push(St(1, w.n % 12, 0)); for (let k = 1; k < w.len; k++) pat.push(St(0, 0, 0)); });
  return { kind: 'voice', label, from, group: 'v', vox: vx, P: vxPick(P), pat, preset: '' };
}
const isVoice = (it) => it && it.kind === 'voice';
async function itemBuffer(it) { return isVoice(it) ? renderVoice(it.vox, it.P, S.bpm) : INSTR[it.kind].render(it.pat, it.synth, it.pat.length, S.bpm); }
/* une voix devient un clip audio (rendu au tempo actuel) */
async function voiceClip(it, at) {
  const buf = await renderVoice(it.vox, it.P, S.bpm), id = addBuffer(buf, it.label.replace(' (morceau)', ''));
  const total = it.vox.words.reduce((a, w) => a + w.len, 0);
  return newClip(id, at, { dur: Math.min(buf.duration, b2s(total / 4) + 1.5), name: '🗣 ' + it.vox.words.map((w) => w.w).join(' ').slice(0, 40) });
}

/* ---------- piste seule exportée du téléphone (⬇ Exporter dans une basse / un synthé) : .json « piste » ou .mid ---------- */
function parsePiste(j) {
  const s = j.son || {}, sec = s.sections || {}, kn = s.potards || {};
  let it = null;
  if (j.type === 'basse' && sec.pat) it = stBass(kn, sec.pat.pat, sec.pat.BL, { ...(sec.B || {}) });
  if (j.type === 'synthe' && sec.Y) it = stSynth(kn, sec.Y);
  return it && notesIn(it.pat) ? [{ label: j.name || (it.kind === 'synth' ? 'Synthé' : 'Basse'), from: 'piste', group: 'x', ...it }] : [];
}
/* MIDI (format 0 ou 1) → motif de pas (double-croches). Monophonique : la note la plus grave d'un même pas. */
function parseMidi(bytes, name) {
  const b = new Uint8Array(bytes); let p = 0;
  const u32 = () => (b[p++] << 24 | b[p++] << 16 | b[p++] << 8 | b[p++]) >>> 0, u16 = () => (b[p++] << 8) | b[p++];
  const vlq = () => { let v = 0, c; do { c = b[p++]; v = (v << 7) | (c & 127); } while (c & 128 && p < b.length); return v; };
  if (String.fromCharCode(b[0], b[1], b[2], b[3]) !== 'MThd') return null;
  p = 4; const hl = u32(); u16(); const ntr = u16(), ppq = u16(); p = 8 + hl;
  const notes = [], open = {}; let bpm = 0;
  for (let tr = 0; tr < ntr && p < b.length; tr++) {
    if (String.fromCharCode(b[p], b[p + 1], b[p + 2], b[p + 3]) !== 'MTrk') break;
    p += 4; const L = u32(), stop = p + L; let t = 0, run = 0;
    while (p < stop) {
      t += vlq(); let st = b[p];
      if (st & 128) p++; else st = run;
      if (st === 0xFF) { const ty = b[p++], l = vlq(); if (ty === 0x51 && l === 3) bpm = Math.round(60000000 / (b[p] << 16 | b[p + 1] << 8 | b[p + 2])); p += l; continue; }
      if (st === 0xF0 || st === 0xF7) { p += vlq(); continue; }
      run = st; const hi = st & 0xF0, d1 = b[p++], d2 = (hi === 0xC0 || hi === 0xD0) ? 0 : b[p++];
      if (hi === 0x90 && d2 > 0) open[d1] = { m: d1, t, v: d2 };
      else if (hi === 0x80 || (hi === 0x90 && d2 === 0)) { const o = open[d1]; if (o) { notes.push({ m: o.m, a: o.t, b: t, v: o.v }); delete open[d1]; } }
    }
    p = stop;
  }
  if (!notes.length) return null;
  const q = ppq / 4, kind = /synth/i.test(name || '') ? 'synth' : 'bass', base = kind === 'synth' ? 48 : 36;
  const last = Math.max(...notes.map((n) => Math.round(n.b / q))), len = last <= 16 ? 16 : last <= 32 ? 32 : 64;
  const pat = []; for (let i = 0; i < len; i++) pat.push(St(0, 9, 0));
  notes.sort((x, y) => x.a - y.a || x.m - y.m);
  notes.forEach((n, i) => {
    const s0 = Math.round(n.a / q); if (s0 >= len || pat[s0].g === 1) return;
    const s1 = Math.max(s0 + 1, Math.round(n.b / q)), nx = notes.slice(i + 1).find((x) => Math.round(x.a / q) > s0);
    pat[s0] = St(1, ((n.m % 12) + 12) % 12, clamp(Math.floor((n.m - base) / 12), -1, 2), n.v >= 110, !!(nx && n.b > nx.a));
    for (let k = s0 + 1; k < Math.min(s1, len); k++) if (pat[k].g === 0) pat[k] = St(2, pat[s0].n, pat[s0].o);
  });
  const it = kind === 'synth' ? stSynth({}, { pat, len, wave: 'sawtooth' }) : stBass({}, pat, len, {});
  return it ? { bpm, items: [{ label: (name || 'MIDI').replace(/\.mid$/i, ''), from: 'piste', group: 'x', ...it }] } : null;
}
const STImp = {
  items: [],
  /* dossiers de la colonne de gauche : [{id, name, open, items:[…]}], gardés d'une session à l'autre */
  folders: (() => { try { return JSON.parse(localStorage.getItem('sts-stfolders') || '[]'); } catch (_) { return []; } })(),
  saveFolders() { try { localStorage.setItem('sts-stfolders', JSON.stringify(this.folders)); } catch (_) {} },
  findItem(id) { for (const f of this.folders) { const it = f.items.find((x) => x.id === id); if (it) return it; } return null; },
  open() { $('fileST').value = ''; $('fileST').click(); },
  async load(file) {
    if (/\.midi?$/i.test(file.name)) {
      const r = parseMidi(await file.arrayBuffer(), file.name);
      if (!r) { status('Fichier MIDI illisible ou sans notes', 7000); return false; }
      this.items = r.items; this.file = file.name; J.act(`import MIDI : ${file.name}${r.bpm ? ' (' + r.bpm + ' BPM)' : ''}`);
      this.dialog(); if (r.bpm && r.bpm !== Math.round(S.bpm)) status(`Ce MIDI est à ${r.bpm} BPM (projet : ${Math.round(S.bpm)} BPM)`, 7000);
      return true;
    }
    let j = null; try { j = JSON.parse(await file.text()); } catch (_) {}
    const items = j && (j.app === 'le-saint-teh' && j.kind === 'piste' ? parsePiste(j) : parseSaintTeh(j));
    if (!items) { status('Ce fichier n\'est pas un export du Saint Teh (Pads → Exporter, ou ⬇ Exporter dans une basse / un synthé)', 7000); return false; }
    if (!items.length) { status('Export du Saint Teh lu, mais aucune basse ni synthé ne contient de notes', 7000); return false; }
    this.items = items; this.file = file.name;
    J.act(`import Saint Teh : ${file.name}, ${items.length} élément(s)`);
    this.dialog();
    return true;
  },
  defaultName() {
    const m = /(\d{4})-(\d\d)-(\d\d)_(\d\d)h(\d\d)/.exec(this.file || '');
    return m ? `Saint Teh ${m[3]}/${m[2]} ${m[4]}h${m[5]}` : 'Saint Teh ' + new Date().toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }).replace(' ', ' ').replace(':', 'h');
  },
  dialog() {
    const d = $('dlgST'), list = $('stList');
    $('stFile').textContent = this.file;
    $('stName').value = this.defaultName();
    const pre = (it) => it.preset ? (presetsOf(it).find((p) => p[0] === it.preset) || [])[2] : 'réglage perso';
    const row = (it, i) => `<label class="stitem"><input type="checkbox" data-i="${i}" data-g="${it.group}" data-from="${it.from}" ${it.from === 'morceau' || it.from === 'piste' ? 'checked' : ''}>
        <i style="background:var(${it.kind === 'synth' ? '--c4' : isVoice(it) ? '--c6' : '--c2'})"></i>
        <b>${esc(it.label)}</b><span>${isVoice(it) ? `${it.vox.words.length} mots · ${it.pat.length} pas · ${esc((VXV[it.vox.voice] || VXV.robot).n)}` : `${it.pat.length} pas · ${notesIn(it.pat)} notes · ${esc(pre(it) || '')}${it.gtr ? ' · (guitare → synthé)' : ''}`}</span>
        <button type="button" class="btn sm" data-play="${i}" title="Écouter">▶</button></label>`;
    // une section par voix du téléphone, avec sa case « tout »
    list.innerHTML = ST_GROUPS.map(([g, name]) => {
      const its = this.items.map((it, i) => [it, i]).filter(([it]) => it.group === g); if (!its.length) return '';
      return `<div class="stgroup"><label class="sthead"><input type="checkbox" data-all="${g}"><b>Tout ${name}</b><span>${its.length} élément(s)</span></label>${its.map(([it, i]) => row(it, i)).join('')}</div>`;
    }).join('');
    const sync = () => list.querySelectorAll('[data-all]').forEach((h) => {
      const boxes = [...list.querySelectorAll(`input[data-g="${h.dataset.all}"]`)], n = boxes.filter((b) => b.checked).length;
      h.checked = n === boxes.length; h.indeterminate = n > 0 && n < boxes.length;
    });
    list.querySelectorAll('[data-all]').forEach((h) => h.onchange = () => { list.querySelectorAll(`input[data-g="${h.dataset.all}"]`).forEach((b) => { b.checked = h.checked; }); this.count(); sync(); });
    list.querySelectorAll('input[data-i]').forEach((b) => b.onchange = () => { this.count(); sync(); });
    const setAll = (fn) => { list.querySelectorAll('input[data-i]').forEach((b) => { b.checked = fn(b); }); this.count(); sync(); };
    $('stAll').onclick = () => setAll(() => true);
    $('stNone').onclick = () => setAll(() => false);
    $('stSong').onclick = () => setAll((b) => b.dataset.from === 'morceau');
    $('stPads').onclick = () => setAll((b) => b.dataset.from === 'pads');
    list.querySelectorAll('[data-play]').forEach((b) => b.onclick = async (e) => {
      e.preventDefault(); const it = this.items[+b.dataset.play]; ensureCtx();
      preview(await itemBuffer(it));
    });
    sync(); this.count();
    d.showModal(); $('stName').select();
  },
  count() { const n = this.chosen().length; $('stCount').textContent = n ? `${n} élément(s) coché(s)` : 'rien de coché'; },
  chosen() { return [...$('stList').querySelectorAll('input[data-i]:checked')].map((x) => this.items[+x.dataset.i]); },
  // chaque import crée un dossier (nommé dans la fenêtre) dans la colonne de gauche
  toFolder(items) {
    const name = ($('stName').value || '').trim() || this.defaultName();
    const f = { id: uid('f'), name, open: true, items: items.map((it) => ({ ...deep(it), id: uid('st'), src: this.file })) };
    this.folders.unshift(f); this.saveFolders(); Lib.render();
    return f;
  },
  // un clip par élément, une piste par élément, à la tête de lecture (arrondie à la mesure)
  async toTimeline(items) {
    if (!items.length) { status('Coche au moins une basse ou un synthé'); return; }
    const f = this.toFolder(items);
    History.push();
    const bpb = beatsPerBar(), at = Math.floor(S.pos / bpb + 1e-6) * bpb;
    let first = null;
    for (const it of f.items) {
      const t = newTrack(isVoice(it) ? 'Voix' : Bass.trackName(it.kind)); S.tracks.push(t);
      const c = isVoice(it) ? await voiceClip(it, at) : this.makeClip(it, at); t.clips.push(c); first ||= c;
    }
    syncTrackNodes(); Bus.emit('tracks'); Bus.emit('edit');
    S.sel = new Set([first.id]); Bus.emit('sel');
    status(`${items.length} élément(s) posé(s) et rangé(s) dans le dossier « ${f.name} »`);
  },
  makeClip(it, at) {
    const c = Bass.makeEmpty(it.pat.length, at, it.kind);
    c.pat = deep(it.pat); c.synth = deep(it.synth); c.preset = it.preset; c.name = (it.kind === 'synth' ? '♫ ' : '♪ ') + it.label.replace(' (morceau)', '');
    return c;
  },
  toLibrary(items) {
    if (!items.length) { status('Coche au moins une basse ou un synthé'); return; }
    const f = this.toFolder(items);
    status(`${items.length} élément(s) rangé(s) dans le dossier « ${f.name} » — glisse-les sur la timeline`);
  },
  async renameFolder(f) { const n = await ask('Nom du dossier', f.name); if (n != null && n.trim()) { f.name = n.trim(); this.saveFolders(); Lib.render(); } },
  deleteFolder(f) {
    if (!confirm(`Supprimer le dossier « ${f.name} » et ses ${f.items.length} élément(s) de la bibliothèque ?\n(Les clips déjà posés sur la timeline restent.)`)) return;
    this.folders = this.folders.filter((x) => x !== f); this.saveFolders(); Lib.render();
  },
};


/* ============================================================
   ☁ SYNCHRO AUTOMATIQUE AVEC LE TÉLÉPHONE
   Sur le téléphone : bouton « ☁ PC » → Activer → un code de 16 caractères.
   Le téléphone dépose tout (pads, morceau, voix) dans Firestore, document sainteh/st_<CODE>, 3 s après chaque modif.
   Ici : on tape le code une fois ; Studio relit le document à l'ouverture, quand la fenêtre revient au premier plan
   et toutes les 20 s. Ce qui a changé remplace le dossier « ☁ Téléphone » de la bibliothèque (les clips déjà posés
   sur la timeline ne bougent pas : on ne touche jamais au projet sans toi).
   ============================================================ */
const STSync = {
  FB: { p: 'duo-couleur', k: 'AIzaSyD-A0dSbAfp74Ma9V2mjJNpiTaixVatykQ' },
  code: (() => { try { return localStorage.getItem('sts-sync') || ''; } catch (_) { return ''; } })(),
  last: '', at: 0, busy: false, timer: 0, err: '',
  url() { return `https://firestore.googleapis.com/v1/projects/${this.FB.p}/databases/(default)/documents/sainteh/st_${this.code}?key=${this.FB.k}`; },
  clean(c) { return String(c || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); },
  show(c) { return c.replace(/(.{4})(?=.)/g, '$1-'); },
  ui() {
    const b = $('bSync'); if (!b) return;
    b.textContent = this.busy ? '☁ …' : this.err ? '☁ ⚠' : this.code ? '☁ ✔' : '☁ Téléphone';
    b.classList.toggle('ok', !!this.code && !this.err); b.classList.toggle('bad', !!this.err);
    b.title = !this.code ? 'Relier au téléphone : tape le code affiché par « ☁ PC » dans Le Saint Teh'
      : `Relié au téléphone (code ${this.show(this.code)})${this.at ? ' — reçu ' + new Date(this.at).toLocaleTimeString('fr-FR') : ''}${this.err ? ' — ' + this.err : ''}. Clic = relire maintenant · Maj+clic = changer de code`;
  },
  async setup() {
    const v = await ask('Code du téléphone (Le Saint Teh → ☁ PC)', this.code ? this.show(this.code) : '', { hint: 'Le code de 16 caractères affiché sur le téléphone. Laisse vide pour arrêter la synchro.' });
    if (v == null) return;
    const c = this.clean(v);
    if (!c) { this.code = ''; this.err = ''; try { localStorage.removeItem('sts-sync'); } catch (_) {} this.ui(); status('Synchro avec le téléphone arrêtée'); return; }
    if (!/^[A-Z0-9]{16}$/.test(c)) { status('Le code doit faire 16 caractères (lettres et chiffres)', 6000); return; }
    this.code = c; this.last = ''; try { localStorage.setItem('sts-sync', c); } catch (_) {}
    J.act('synchro téléphone : code enregistré'); this.ui(); this.pull(true);
  },
  async pull(manual) {
    if (!this.code || this.busy) return;
    this.busy = true; this.ui();
    try {
      const r = await fetch(this.url(), { cache: 'no-store' });
      if (r.status === 404) throw new Error(manual ? 'rien reçu pour ce code : sur le téléphone, ☁ PC → « Envoyer maintenant »' : 'pas encore de données');
      if (r.status === 403) throw new Error('refusé par Firebase (règle « sainteh » pas encore installée)');
      if (!r.ok) throw new Error('erreur ' + r.status);
      const doc = await r.json(), data = doc && doc.fields && doc.fields.data && doc.fields.data.stringValue;
      if (!data) throw new Error('document vide');
      this.err = '';
      if (data === this.last) { if (manual) status('☁ Déjà à jour avec le téléphone'); return; }
      const j = JSON.parse(data), items = parseSaintTeh(j) || [];
      this.last = data; this.at = Date.now();
      this.toFolder(items, doc.fields.at && doc.fields.at.timestampValue);
      J.act(`synchro téléphone : ${items.length} élément(s) reçus`);
      status(`☁ Reçu du téléphone : ${items.length} élément(s) dans le dossier « ☁ Téléphone » de la bibliothèque`, 6000);
    } catch (e) {
      this.err = (e && e.message) || 'réseau';
      if (manual || !/pas encore/.test(this.err)) status('☁ Synchro : ' + this.err, 7000);
      J.log('INFO', 'synchro téléphone : ' + this.err);
    } finally { this.busy = false; this.ui(); }
  },
  /* le dossier « ☁ Téléphone » est remplacé à chaque réception (il reste ouvert/fermé comme tu l'as laissé) */
  toFolder(items, when) {
    let f = STImp.folders.find((x) => x.cloud);
    const name = '☁ Téléphone' + (when ? ' · ' + new Date(when).toLocaleString('fr-FR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '');
    const its = items.map((it) => ({ ...deep(it), id: uid('st'), src: 'téléphone (synchro)' }));
    if (f) { f.items = its; f.name = name; STImp.folders = [f, ...STImp.folders.filter((x) => x !== f)]; }
    else STImp.folders.unshift({ id: uid('f'), cloud: true, name, open: true, items: its });
    STImp.saveFolders(); Lib.render();
  },
  init() {
    const b = $('bSync'); if (!b) return;
    b.onclick = (e) => { if (!this.code || e.shiftKey) this.setup(); else this.pull(true); };
    window.addEventListener('focus', () => this.pull(false));
    this.timer = setInterval(() => { if (document.visibilityState === 'visible') this.pull(false); }, 20000);
    this.ui(); if (this.code) setTimeout(() => this.pull(false), 1500);
  },
};
STSync.init();
