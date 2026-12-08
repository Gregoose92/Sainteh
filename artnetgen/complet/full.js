// ArtNetGen — télécommande « Version complète » (tablette), v2.6.
// Comme la light : la page envoie des ORDRES au PC par Firebase et affiche l'état que le PC publie.
// Rien ne passe par PeerJS, aucun écran n'est transmis. Il faut ArtNet Generator v2.6.0 ou plus sur le PC.
//   st_<CODE décalé d'un cran> : ordres numérotés écrits ici   { q: [{ n, o, … }] }  (app = artnetgen-ctl)
//   st_<CODE à l'envers>       : état publié par le PC          (app = artnetgen-state, champ « full »)
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFirestore, doc, onSnapshot, setDoc, getDoc, Timestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const fb = initializeApp({ apiKey: 'AIzaSyD-A0dSbAfp74Ma9V2mjJNpiTaixVatykQ', projectId: 'duo-couleur' });
const db = getFirestore(fb);
const $ = (id) => document.getElementById(id);
const rev = (s) => s.split('').reverse().join('');
const clean = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const show = (c) => c.replace(/(.{4})(?=.)/g, '$1-');
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* */ } };
const esc = (t) => String(t ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const el = (tag, cls, html) => { const e = document.createElement(tag); if (cls) e.className = cls; if (html !== undefined) e.innerHTML = html; return e; };
/** Même calcul que le PC (remote-entry.js) : le code décalé d'un cran. */
function opsId(code) {
  for (let k = 1; k < code.length; k++) { const c = code.slice(k) + code.slice(0, k); if (c !== code && c !== rev(code)) return c; }
  return code.slice(0, -1) + (code.slice(-1) === 'A' ? 'B' : 'A');
}
const PRESETS = ['#ff0000', '#ff8000', '#ffd000', '#00ff00', '#00ffff', '#0000ff', '#8000ff', '#ff00ff', '#ffc880', '#ffffff'];
const ZC = ['#888', '#ff5a4f', '#2ecc71', '#3aa0ff', '#f5c518'];
const MEMN = 16;
function toast(t) { const e = $('toast'); e.textContent = t; e.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => e.classList.remove('on'), 2200); }

// Modificateurs : mêmes définitions que le PC (ui.js, MODS / RECIPES) — à garder identiques
const pct = (v) => v + ' %';
const MODS = [
  ['Mouvement', [
    { k: 'dir', l: 'Sens', o: [[1, '▶ Avant'], [-1, '◀ Arrière']], d: 1 },
    { k: 'mir', l: 'Miroir', o: [['', 'Aucun'], ['out', '◀● ●▶ Du centre'], ['in', '▶ ● ◀ Vers le centre']], d: '' },
    { k: 'seg', l: 'Répéter', min: 1, max: 8, d: 1, f: (v) => (v > 1 ? '×' + v : 'non') },
    { k: 'grp', l: 'Grouper', min: 1, max: 8, d: 1, f: (v) => (v > 1 ? 'par ' + v : 'non') },
    { k: 'off', l: 'Décalage', min: 0, max: 99, d: 0, f: pct },
    { k: 'wave', l: 'Vague', min: 0, max: 40, d: 0, f: (v) => (v ? (v / 10).toFixed(1) + ' s' : 'non') }
  ]],
  ['Temps', [
    { k: 'steps', l: 'Pas à pas', min: 0, max: 32, d: 0, f: (v) => (v ? v / 2 + ' pas/s' : 'fluide') },
    { k: 'xf', l: 'Fondu des pas', min: 0, max: 100, d: 0, f: pct, need: 'steps' },
    { k: 'trail', l: 'Rémanence', min: 0, max: 30, d: 0, f: (v) => (v ? (v / 10).toFixed(1) + ' s' : 'non') },
    { k: 'chop', l: 'Hachage', min: 0, max: 25, d: 0, f: (v) => (v ? v + ' Hz' : 'non') },
    { k: 'flk', l: 'Scintillement', min: 0, max: 100, d: 0, f: pct }
  ]],
  ['Lumière', [
    { k: 'max', l: 'Intensité max', min: 0, max: 100, d: 100, f: pct },
    { k: 'fond', l: 'Fond', min: 0, max: 60, d: 0, f: pct },
    { k: 'gam', l: 'Punch', min: 4, max: 40, d: 10, f: (v) => (v === 10 ? 'normal' : v > 10 ? 'contrasté ' + (v / 10).toFixed(1) : 'doux ' + (v / 10).toFixed(1)) },
    { k: 'hue', l: 'Teinte', min: -180, max: 180, d: 0, f: (v) => (v > 0 ? '+' : '') + v + '°' },
    { k: 'sat', l: 'Saturation', min: 0, max: 100, d: 100, f: pct }
  ]]
];
const MOD_ALL = MODS.flatMap(([, l]) => l);
const RECIPES = [['🦋 Papillon', { mir: 'out' }], ['🎯 Convergence', { mir: 'in' }], ['🌊 Vague', { wave: 15 }], ['🧱 Blocs', { grp: 3 }],
  ['🔁 ×2', { seg: 2 }], ['🎞 Saccadé', { steps: 8 }], ['☁ Doux', { trail: 8, gam: 7 }], ['☄ Traînée', { trail: 12, gam: 16 }],
  ['⚡ Haché', { chop: 12 }], ['🌙 Tamisé', { max: 35, sat: 70 }]];

// ------------------------------------------------------------------ code d'appairage
let code = clean(location.hash.slice(1));
if (code.length !== 16) code = clean(lsGet('agr-code'));
if (location.hash) history.replaceState(null, '', location.pathname);
$('toLight').onclick = () => lsSet('agr-mode-fixed', null);
$('pairGo').onclick = () => {
  const c = clean($('pairCode').value);
  if (c.length !== 16) { toast('Le code fait 16 caractères'); return; }
  code = c; lsSet('agr-code', code); $('pair').hidden = true; connect();
};
$('unpair').onclick = () => { if (!confirm('Relier à un autre PC ? (code actuel : ' + show(code) + ')')) return; lsSet('agr-code', null); location.reload(); };

// ------------------------------------------------------------------ ordres vers le PC
let opsRef = null, OPS = [], lastN = 0, wT = 0, wTimer = null;
/** Ajoute un ordre. key : un réglage continu (fader…) remplace son ordre précédent encore dans la file. */
function op(o, key) {
  lastN = Math.max(lastN + 1, Date.now());
  if (key) OPS = OPS.filter((x) => x.key !== key);
  OPS.push({ ...o, n: lastN, key });
  if (OPS.length > 40) OPS = OPS.slice(-40);
  const now = Date.now();
  if (now - wT >= 150) write();
  else if (!wTimer) wTimer = setTimeout(() => { wTimer = null; write(); }, 150 - (now - wT));
}
function write() {
  if (!opsRef) return;
  wT = Date.now();
  const q = OPS.map(({ key, ...o }) => o);
  setDoc(opsRef, { app: 'artnetgen-ctl', at: Timestamp.now(), data: JSON.stringify({ v: 1, q }) })
    .catch((e) => toast(e.code === 'permission-denied' ? 'Refusé par Firebase (règle « sainteh »)' : 'Envoi impossible : ' + (e.code || e.message)));
}
// Ce que l'utilisateur vient de toucher n'est pas écrasé par l'écho du PC pendant 3 s
const touched = {};
const touch = (k) => { touched[k] = Date.now(); };
const recently = (k) => Date.now() - (touched[k] || 0) < 3000;

// ------------------------------------------------------------------ état reçu du PC
let ST = null, F = null, stAt = 0;
let zEdit = 0;                    // zone réglée ici : -1 toutes, 0 Tous, 1…N
const SEL = new Set();            // projos sélectionnés sur la tablette
let page = 'fx';
const NZ = () => (ST && ST.zones ? ST.zones.length - 1 : 0);
const zcol = (z) => (z === -1 ? '#fff' : ((ST && ST.zc) || ZC)[z] || '#888');
const znm = (z) => (ST && ST.zones && ST.zones[z] && ST.zones[z].nm) || '';
const zname = (z) => (z === -1 ? 'Toutes les zones' : z ? znm(z) || 'Zone ' + z : (fixMode() ? 'Tous (hors zones)' : 'Tous'));
const zshort = (z) => (z ? znm(z) || 'Z' + z : '—');
const fixMode = () => !ST || ST.out === 'fixtures';
const FXS = () => (F && F.fxm) || {};
const seqs = () => (F && F.seqs) || [];
const fxName = (id) => {
  const m = FXS()[id];
  if (m) return m.i + ' ' + m.n;
  if (typeof id === 'string' && id.startsWith('seq:')) { const q = seqs().find((s) => s.id === id.slice(4)); return '🎬 ' + (q ? q.name : 'effet supprimé'); }
  return id || '—';
};
/** Réglages d'effet de la zone affichée (pour -1 « toutes » : ceux de Tous, comme le PC). */
function zcfg(z) {
  const Z = ST && ST.zones ? ST.zones[Math.max(0, z)] : null;
  return Z || { mode: 'rainbow', color: '#ff0000', speed: 1, band: 'bass', w: 8, opt: '', mods: '{}' };
}
const modsOf = (Z) => { try { const all = JSON.parse(Z.mods || '{}'); return (all && all[Z.mode]) || {}; } catch { return {}; } };

function connect() {
  if (code.length !== 16) { $('pair').hidden = false; return; }
  lsSet('agr-code', code);
  opsRef = doc(db, 'sainteh', 'st_' + opsId(code));
  // les numéros d'ordres doivent dépasser ceux déjà dans le document (autre tablette, horloge en retard…)
  getDoc(opsRef).then((s) => {
    try { const d = s.exists() ? JSON.parse(s.data().data) : null; for (const o of (d && d.q) || []) if (o.n > lastN) lastN = o.n; } catch { /* */ }
  }).catch(() => {});
  onSnapshot(doc(db, 'sainteh', 'st_' + rev(code)), (snap) => {
    if (!snap.exists()) { ST = null; F = null; pill(); renderAll(); return; }
    const d = snap.data();
    if (d.app !== 'artnetgen-state') return;
    try { ST = JSON.parse(d.data); } catch { return; }
    F = ST.full || null;
    stAt = d.at ? d.at.toMillis() : Date.now();
    pill(); renderAll();
  }, (e) => { $('pill').textContent = e.code === 'permission-denied' ? 'Refusé (règles)' : 'Hors ligne'; $('pill').className = 'pill bad'; });
  setInterval(pill, 5000);
}
function pill() {
  const p = $('pill');
  if (!ST) { p.textContent = 'En attente du PC…'; p.className = 'pill bad'; return; }
  if ((Date.now() - stAt) / 1000 > 150) { p.textContent = 'PC hors ligne ?'; p.className = 'pill bad'; return; }
  p.textContent = (ST.sending ? '● PC en émission' : '● PC relié (arrêté)') + (ST.ver ? ' · v' + ST.ver : '');
  p.className = 'pill ok';
}

// ------------------------------------------------------------------ rendu
function renderAll() {
  const w = $('warn');
  w.hidden = !ST || !!F;
  if (ST && !F) w.textContent = '⚠ Le PC a ArtNet Generator v' + (ST.ver || '?') + '. La version complète demande la v2.6.0 ou plus : mets à jour l\'appli sur le PC.';
  renderTop();
  if (!ST) return;
  for (const i of [...SEL]) if (!ST.fx || !ST.fx[i]) SEL.delete(i);
  if (zEdit > NZ()) zEdit = 0;
  if (!F) return;
  if (page === 'fx') renderFx();
  if (page === 'pj') renderPj();
  if (page === 'mem') renderMem();
  if (page === 'seq') renderSeq();
  if (page === 'fad') renderFad();
}

function renderTop() {
  const on = !!(ST && ST.sending);
  $('go').textContent = on ? '■ STOP' : '▶ START'; $('go').classList.toggle('on', on);
  const bo = !!(ST && ST.bo);
  $('bo').textContent = bo ? 'BLACKOUT ACTIF' : 'BLACKOUT'; $('bo').classList.toggle('on', bo);
  if (ST && !recently('master')) $('master').value = Math.round((ST.master ?? 1) * 100);
  $('masterV').textContent = $('master').value + ' %';
}
$('go').onclick = () => { if (!ST) return; op({ o: 'send', on: !ST.sending }); };
$('bo').onclick = () => { if (!ST) return; op({ o: 'bo', on: !ST.bo }); ST.bo = !ST.bo; renderTop(); };
$('master').oninput = () => { touch('master'); $('masterV').textContent = $('master').value + ' %'; op({ o: 'master', v: +$('master').value }, 'master'); };

// ------------------------------------------------------------------ onglets
document.querySelectorAll('#tabs button').forEach((b) => b.onclick = () => {
  page = b.dataset.p;
  document.querySelectorAll('#tabs button').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.page').forEach((s) => s.classList.toggle('on', s.id === 'p-' + page));
  if (page === 'fad') op({ o: 'dmxView', u: +$('fadU').value || 1, p: +$('fadP').value || 1 }, 'dmxView');
  renderAll();
});

// ------------------------------------------------------------------ plan des projecteurs (3 endroits)
/** colorOf(i, f) : couleur de remplissage d'un rond (null = sombre). */
function renderPlan(box, colorOf, onTap) {
  const list = (ST && ST.fx) || [];
  box.innerHTML = '';
  if (!fixMode()) { box.innerHTML = '<span class="hint">Sortie « Pixels » : pas de projecteurs à sélectionner.</span>'; return; }
  if (!list.length) { box.innerHTML = '<span class="hint">Aucun projecteur dans le patch du PC.</span>'; return; }
  list.forEach((f, i) => {
    const b = el('button', 'rd' + (SEL.has(i) ? ' sel' : ''));
    const c = colorOf(i, f);
    b.style.borderColor = zcol(f.z || 0);
    if (c) b.style.background = c;
    b.innerHTML = `<span>${esc(f.p)}</span><small>${esc(f.z ? zshort(f.z) : f.t || '')}</small>`;
    b.title = f.n || '';
    b.onclick = () => { if (SEL.has(i)) SEL.delete(i); else SEL.add(i); (onTap || renderAll)(); };
    box.appendChild(b);
  });
}
function selBar(box) {
  box.innerHTML = '';
  const n = SEL.size;
  box.appendChild(el('span', 'hint', n ? `${n} sélectionné${n > 1 ? 's' : ''}` : 'Rien de sélectionné'));
  const btn = (t, fn) => { const b = el('button', '', t); b.onclick = () => { fn(); renderAll(); }; box.appendChild(b); };
  btn('Tout', () => { (ST.fx || []).forEach((_, i) => SEL.add(i)); });
  btn('Rien', () => SEL.clear());
  for (let z = 1; z <= NZ(); z++) {
    const b = el('button', '', esc(zshort(z)));
    b.style.borderColor = zcol(z);
    b.onclick = () => { SEL.clear(); (ST.fx || []).forEach((f, i) => { if ((f.z || 0) === z) SEL.add(i); }); renderAll(); };
    box.appendChild(b);
  }
}

// ------------------------------------------------------------------ EFFETS
function swatches(box, onPick, black) {
  box.innerHTML = '';
  for (const c of black ? [...PRESETS, '#000000'] : PRESETS) {
    const b = el('button', c === '#000000' ? 'blk' : '');
    b.style.background = c; b.title = c === '#000000' ? 'Noir (éteint)' : c;
    b.onclick = (e) => { e.preventDefault(); onPick(c); };
    box.appendChild(b);
  }
}
swatches($('colorSw'), (c) => { $('color').value = c; sendColor(); });
function sendColor() { touch('color' + zEdit); op({ o: 'color', z: zEdit, c: $('color').value }, 'color' + zEdit); }
$('color').oninput = sendColor;
$('speed').oninput = () => { touch('speed' + zEdit); $('speedV').textContent = '×' + ($('speed').value / 20).toFixed(2); op({ o: 'speed', z: zEdit, v: +$('speed').value }, 'speed' + zEdit); };
$('fade').oninput = () => { touch('fade'); $('fadeV').textContent = fadeTxt($('fade').value); op({ o: 'fade', v: +$('fade').value }, 'fade'); };
const fadeTxt = (v) => (+v ? (v / 10).toFixed(1) + ' s' : 'aucun');
$('width').onchange = () => { touch('width' + zEdit); op({ o: 'width', z: zEdit, v: +$('width').value || 1 }); };
$('bandSeg').querySelectorAll('button').forEach((b) => b.onclick = () => { touch('band' + zEdit); op({ o: 'band', z: zEdit, b: b.dataset.b }); markSeg($('bandSeg'), 'b', b.dataset.b); });
const markSeg = (box, k, v) => box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x.dataset[k] === String(v)));

function renderFx() {
  // zones
  const zb = $('zones'); zb.innerHTML = '';
  const cnt = new Array(NZ() + 1).fill(0);
  (ST.fx || []).forEach((f) => { if ((f.z || 0) < cnt.length) cnt[f.z || 0]++; });
  const order = fixMode() ? [-1, ...Array.from({ length: NZ() }, (_, k) => k + 1), 0] : [0];
  for (const z of order) {
    const Z = z >= 0 ? ST.zones[z] : null;
    const card = el('button', 'zc' + (z === zEdit ? ' on' : '') + (z > 0 && !cnt[z] ? ' empty' : ''));
    const n = z === -1 ? (ST.fx || []).length : cnt[z];
    card.innerHTML = `<i style="background:${z === -1 ? 'conic-gradient(' + ((ST.zc || ZC).slice(0, Math.max(2, NZ() + 1)).join(',')) + ')' : zcol(z)}"></i>` +
      `<span class="t"><b>${esc(zname(z))}</b><small>${fixMode() ? n + ' projo' + (n > 1 ? 's' : '') + ' · ' : ''}${esc(z === -1 ? '' : z > 0 && !cnt[z] ? 'vide' : fxName(Z.mode))}</small></span>`;
    if (z > 0) {
      const r = el('button', 'a', '✎'), d = el('button', 'a', '✕');
      r.onclick = (e) => { e.stopPropagation(); const v = prompt('Nom de la zone ' + z + ' (vide = « Zone ' + z + ' »)', znm(z)); if (v !== null) op({ o: 'zRen', z, n: v }); };
      d.onclick = (e) => { e.stopPropagation(); if (confirm(`Supprimer « ${zname(z)} » ?` + (cnt[z] ? ` Ses ${cnt[z]} projos repassent dans « Tous ».` : ''))) { op({ o: 'zDel', z }); if (zEdit >= z) zEdit = zEdit === z ? 0 : zEdit - 1; } };
      card.append(r, d);
    }
    card.onclick = () => { zEdit = z; renderFx(); };
    zb.appendChild(card);
  }
  const add = $('zAdd');
  add.hidden = !fixMode();
  add.disabled = NZ() >= (F.zmax || 16);
  add.textContent = NZ() >= (F.zmax || 16) ? 'Nombre maximum de zones atteint' : SEL.size ? `＋ Nouvelle zone avec les ${SEL.size} projo${SEL.size > 1 ? 's' : ''} sélectionné${SEL.size > 1 ? 's' : ''}` : '＋ Ajouter une zone';
  add.onclick = () => { op({ o: 'zAdd', sel: [...SEL] }); zEdit = NZ() + 1; SEL.clear(); };
  const nSel = [...SEL].filter((i) => ST.fx[i] && (ST.fx[i].z || 0) !== zEdit).length;
  const zs = $('zSet');
  zs.hidden = !fixMode() || zEdit === -1;
  zs.disabled = !nSel;
  zs.textContent = !nSel ? 'Sélectionne des projos ci-dessous' : zEdit ? `↓ Mettre les ${nSel} projos dans « ${zname(zEdit)} »` : `↓ Remettre ${nSel} projos dans « Tous »`;
  zs.onclick = () => { op({ o: 'zSet', z: zEdit, sel: [...SEL] }); SEL.clear(); };
  renderPlan($('planFx'), (i, f) => f.c || null);

  // réglages de l'effet de la zone affichée
  const Z = zcfg(zEdit), m = FXS()[Z.mode] || {};
  $('tgtZ').textContent = zname(zEdit); $('tgtZ').style.color = zEdit ? zcol(zEdit) : '';
  $('tgtFx').textContent = zEdit === -1 && !allSame() ? 'effets différents' : fxName(Z.mode);
  if (!recently('color' + zEdit) && document.activeElement !== $('color')) $('color').value = Z.color || '#ff0000';
  if (!recently('speed' + zEdit)) { $('speed').value = Math.round((+Z.speed || 1) * 20); $('speedV').textContent = '×' + (+Z.speed || 1).toFixed(2); }
  if (!recently('fade')) { $('fade').value = Math.round((ST.fade ?? 1) * 10); $('fadeV').textContent = fadeTxt($('fade').value); }
  if (!recently('width' + zEdit) && document.activeElement !== $('width')) $('width').value = Z.w || 8;
  $('widthU').textContent = fixMode() ? '(projecteurs)' : '(pixels)';
  $('kColor').classList.toggle('off', !m.c);
  $('kWidth').classList.toggle('off', !m.w);
  $('kBand').hidden = !m.b;
  if (!recently('band' + zEdit)) markSeg($('bandSeg'), 'b', Z.band || 'bass');
  $('kOpt').hidden = !m.o;
  if (m.o) {
    $('optLbl').textContent = m.ol || 'Option';
    const cur = m.o.some(([v]) => v === Z.opt) ? Z.opt : m.od;
    const box = $('optSeg'); box.innerHTML = '';
    for (const [v, l] of m.o) { const b = el('button', v === cur ? 'on' : '', esc(l)); b.onclick = () => { op({ o: 'opt', z: zEdit, v }); markSeg(box, 'v', v); b.classList.add('on'); }; b.dataset.v = v; box.appendChild(b); }
  }
  renderMods(Z);
  renderTiles(Z.mode);
}
function allSame() { const used = new Set(); (ST.fx || []).forEach((f) => used.add(zcfg(f.z || 0).mode)); return used.size <= 1; }

function renderMods(Z) {
  const raw = (F.raw || []).includes(Z.mode), seq = typeof Z.mode === 'string' && Z.mode.startsWith('seq:');
  $('modsBox').hidden = raw;
  if (raw) return;
  const m = modsOf(Z), fx = FXS()[Z.mode] || {};
  let n = 0;
  const grid = $('modGrid');
  if (!grid.children.length) buildMods();
  for (const d of MOD_ALL) {
    const row = grid.querySelector(`.mrow[data-k="${d.k}"]`), v = m[d.k] ?? d.d, act = v !== d.d;
    if (act) n++;
    row.classList.toggle('act', act);
    row.classList.toggle('dis', (seq && ['dir', 'mir', 'seg', 'grp', 'off', 'wave', 'steps', 'xf'].includes(d.k)) || (d.need && !m[d.need]) || (d.k === 'fond' && !fx.c));
    if (d.o) row.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
    else if (!recently('mod' + zEdit + d.k)) { row.querySelector('input').value = v; row.querySelector('b').textContent = d.f(v); }
  }
  $('modsN').textContent = n ? '· ' + n + ' actif' + (n > 1 ? 's' : '') : '';
}
function buildMods() {
  const grid = $('modGrid');
  for (const [g, list] of MODS) {
    const box = el('div', '', `<h5>${g}</h5>`);
    for (const d of list) {
      const row = el('div', 'mrow'); row.dataset.k = d.k;
      if (d.o) {
        row.innerHTML = `<span>${d.l}</span><span class="seg">${d.o.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('')}</span>`;
        row.querySelectorAll('button').forEach((b) => b.onclick = () => {
          op({ o: 'mod', z: zEdit, k: d.k, v: d.o.find(([x]) => String(x) === b.dataset.v)[0] });
          row.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        });
      } else {
        row.innerHTML = `<span>${d.l}</span><input type="range" min="${d.min}" max="${d.max}" value="${d.d}"><b></b>`;
        const r = row.querySelector('input');
        r.oninput = () => { touch('mod' + zEdit + d.k); row.querySelector('b').textContent = d.f(+r.value); op({ o: 'mod', z: zEdit, k: d.k, v: +r.value }, 'mod' + zEdit + d.k); };
        r.ondblclick = () => op({ o: 'mod', z: zEdit, k: d.k, v: null });
      }
      box.appendChild(row);
    }
    grid.appendChild(box);
  }
  const rec = $('recipes');
  for (const [l, m] of RECIPES) { const b = el('button', '', l); b.onclick = () => op({ o: 'mods', z: zEdit, m, add: true }); rec.appendChild(b); }
  const rnd = el('button', '', '🎲 Surprise'); rnd.onclick = () => op({ o: 'modsRnd', z: zEdit }); rec.appendChild(rnd);
  const rs = el('button', '', '↺ Cet effet'); rs.onclick = () => op({ o: 'mods', z: zEdit, m: {} }); rec.appendChild(rs);
  const ra = el('button', '', '✕ Enlever tous les modificateurs');
  ra.onclick = () => { if (confirm('Enlever les modificateurs de TOUS les effets, dans toutes les zones ?')) op({ o: 'modsNone' }); };
  rec.appendChild(ra);
}
function renderTiles(cur) {
  const box = $('tiles'); box.innerHTML = '';
  const add = (title, items) => {
    if (!items.length) return;
    const c = el('div', 'cat', `<h4>${esc(title)}</h4>`), g = el('div', 'grid');
    for (const [id, ic, nm, usesC] of items) {
      const b = el('button', 'tile' + (id === cur ? ' on' : ''), `<span class="ic">${ic}</span><span class="nm">${esc(nm)}</span>${usesC ? '<i></i>' : ''}`);
      b.onclick = () => { op({ o: 'fx', z: zEdit, id }); box.querySelectorAll('.tile').forEach((t) => t.classList.toggle('on', t === b)); };
      g.appendChild(b);
    }
    c.appendChild(g); box.appendChild(c);
  };
  add('Mes effets', seqs().map((q) => ['seq:' + q.id, '🎬', q.name, 0]));
  for (const [cat, ids] of F.fcats || []) {
    if (cat === 'Tests' && zEdit !== 0) continue;               // effets de test : seulement pour « Tous »
    add(cat, ids.filter((id) => FXS()[id]).map((id) => [id, FXS()[id].i, FXS()[id].n, FXS()[id].c]));
  }
}

// ------------------------------------------------------------------ PROJECTEURS
swatches($('inspSw'), (c) => { $('inspColor').value = c; $('inspOwn').checked = true; op({ o: 'fix', i: [...SEL], c }); });
$('inspColor').oninput = () => { $('inspOwn').checked = true; touch('insp'); op({ o: 'fix', i: [...SEL], c: $('inspColor').value }, 'inspC'); };
$('inspOwn').onchange = () => op({ o: 'fix', i: [...SEL], c: $('inspOwn').checked ? $('inspColor').value : null });
$('inspDim').oninput = () => { touch('insp'); $('inspDimV').textContent = $('inspDim').value + ' %'; op({ o: 'fix', i: [...SEL], d: +$('inspDim').value }, 'inspD'); };
$('inspReset').onclick = () => op({ o: 'fix', i: [...SEL], c: null, d: 100 });
$('inspX').onclick = () => { SEL.clear(); renderAll(); };
function renderPj() {
  selBar($('selbarPj'));
  renderPlan($('planPj'), (i, f) => f.c || null);
  const list = [...SEL].map((i) => ST.fx[i]).filter(Boolean);
  $('insp').hidden = !list.length || !fixMode();
  if (!list.length) return;
  const f = list[0];
  $('inspT').textContent = list.length === 1 ? `${f.n} · ${f.p}` : `${list.length} projecteurs sélectionnés`;
  if (!recently('insp')) {
    $('inspOwn').checked = !!f.c;
    if (f.c) $('inspColor').value = f.c;
    $('inspDim').value = f.d ?? 100; $('inspDimV').textContent = (f.d ?? 100) + ' %';
  }
  const zs = new Set(list.map((x) => x.z || 0)), one = zs.size === 1 ? [...zs][0] : -1;
  const box = $('inspZ'); box.innerHTML = '';
  for (let z = 0; z <= NZ(); z++) {
    const b = el('button', z === one ? 'on' : '', esc(z ? zshort(z) : '—'));
    b.title = z ? zname(z) : 'Aucune zone (suit « Tous »)';
    if (z) { b.style.borderColor = zcol(z); if (z !== one) b.style.color = zcol(z); }
    b.onclick = () => op({ o: 'fix', i: [...SEL], z });
    box.appendChild(b);
  }
}

// ------------------------------------------------------------------ MÉMOIRES
const goFromSlider = (v) => Math.round((v / 100) ** 2 * 100) / 10;
const goToSlider = (t) => Math.round(Math.sqrt(Math.min(10, t) / 10) * 100);
const memEls = [];
(function buildMems() {
  for (let k = 0; k < MEMN; k++) {
    const d = el('div', 'mem');
    d.innerHTML = `<div class="nm"><span></span><em></em><button class="small ren">✎</button></div>
      <div class="sl"><input type="range" class="lvl need" min="0" max="100" value="0"><span class="lv">0</span></div>
      <div class="row need"><button class="flash">FLASH</button><button class="go">GO ▶</button></div>
      <div class="sl need"><label>Temps GO</label><input type="range" class="gt" min="0" max="100" value="20"><output>2.0 s</output></div>
      <div class="sl rate" hidden><label>Vitesse</label><input type="range" class="rt" min="-100" max="100" value="0"><output>×1</output></div>
      <div class="row"><button class="small rec">● REC</button><span style="flex:1"></span><button class="small clr need">✕ effacer</button></div>`;
    const q = (s) => d.querySelector(s);
    q('.lvl').oninput = () => { touch('lvl' + k); q('.lv').textContent = q('.lvl').value; op({ o: 'memLvl', k, v: +q('.lvl').value }, 'lvl' + k); };
    const fl = q('.flash');
    const down = (e) => { e.preventDefault(); fl.classList.add('on'); op({ o: 'memFlash', k, on: true }); };
    const up = () => { if (!fl.classList.contains('on')) return; fl.classList.remove('on'); op({ o: 'memFlash', k, on: false }); };
    fl.addEventListener('pointerdown', down); fl.addEventListener('pointerup', up); fl.addEventListener('pointerleave', up); fl.addEventListener('pointercancel', up);
    q('.go').onclick = () => op({ o: 'memGo', k });
    q('.gt').oninput = () => { touch('gt' + k); const t = goFromSlider(+q('.gt').value); q('.gt + output').textContent = t ? t.toFixed(1) + ' s' : 'cut'; op({ o: 'memGoT', k, t }, 'gt' + k); };
    q('.rt').oninput = () => { touch('rt' + k); q('.rt + output').textContent = '×' + Math.pow(2, +q('.rt').value / 33.3333).toFixed(2); op({ o: 'memRate', k, v: +q('.rt').value }, 'rt' + k); };
    q('.ren').onclick = () => { const m = F && F.mm[k]; if (!m || !m.h) return; const v = prompt('Nom de la mémoire ' + (k + 1), m.n); if (v !== null) op({ o: 'memName', k, n: v }); };
    q('.rec').onclick = () => recOpen(k);
    q('.clr').onclick = () => { const m = F && F.mm[k]; if (m && m.h && confirm(`Effacer la mémoire ${k + 1} « ${m.n} » ?`)) op({ o: 'memClr', k }); };
    $('mems').appendChild(d);
    memEls.push(d);
  }
})();
$('memAll0').onclick = () => op({ o: 'memAll0' });
function renderMem() {
  memEls.forEach((d, k) => {
    const m = F.mm[k] || {}, q = (s) => d.querySelector(s);
    const lvl = (F.fl || []).includes(k) ? 100 : Math.round(((ST.lv || [])[k] || 0) * 100);
    d.classList.toggle('empty', !m.h);
    d.classList.toggle('live', !!m.h && lvl > 0);
    q('.nm span').textContent = m.h ? m.n : `${k + 1} · vide`;
    q('.nm em').textContent = m.h ? (k + 1) + ' · ' + ({ fx: 'effets', img: 'image', seq: 'FX Editor' }[m.t] || '') : '';
    q('.ren').hidden = !m.h;
    if (!recently('lvl' + k)) { q('.lvl').value = lvl; q('.lv').textContent = lvl; }
    q('.go').classList.toggle('run', (F.run || []).includes(k));
    if (!recently('gt' + k)) { q('.gt').value = goToSlider(m.go ?? 2); q('.gt + output').textContent = m.go ? (+m.go).toFixed(1) + ' s' : 'cut'; }
    q('.rate').hidden = m.t !== 'seq';
    if (m.t === 'seq' && !recently('rt' + k)) { q('.rt').value = m.r || 0; q('.rt + output').textContent = '×' + Math.pow(2, (m.r || 0) / 33.3333).toFixed(2); }
  });
}
// Fenêtre REC
let recK = -1;
function recOpen(k) {
  if (!F) return;
  const m = F.mm[k];
  if (m && m.h && !confirm(`Écraser la mémoire ${k + 1} « ${m.n} » ?`)) return;
  recK = k;
  $('recT').textContent = `Enregistrer dans la mémoire ${k + 1}`;
  const box = $('recZ'); box.innerHTML = '';
  const cnt = new Array(NZ() + 1).fill(0);
  (ST.fx || []).forEach((f) => { if ((f.z || 0) < cnt.length) cnt[f.z || 0]++; });
  const list = fixMode() ? [...Array.from({ length: NZ() }, (_, i) => i + 1), 0] : [0];
  for (const z of list) {
    const l = el('label', 'zl', `<input type="checkbox" data-z="${z}"${!fixMode() || cnt[z] ? ' checked' : ''}><i style="background:${zcol(z)}"></i><b>${esc(zname(z))}</b><span class="hint">${esc(fxName(zcfg(z).mode))}${fixMode() ? ' · ' + cnt[z] + ' projo' + (cnt[z] > 1 ? 's' : '') : ''}</span>`);
    box.appendChild(l);
  }
  $('recFx').checked = true; recUI();
  $('recDlg').hidden = false;
}
function recUI() { const img = $('recImg').checked; $('recZW').classList.toggle('off', img); $('recOk').disabled = !img && !$('recZ').querySelector('input:checked'); }
$('recFx').onchange = recUI; $('recImg').onchange = recUI; $('recZ').onchange = recUI;
$('recAll').onclick = () => { $('recZ').querySelectorAll('input').forEach((c) => { c.checked = true; }); recUI(); };
$('recNone').onclick = () => { $('recZ').querySelectorAll('input').forEach((c) => { c.checked = false; }); recUI(); };
$('recNo').onclick = () => { $('recDlg').hidden = true; };
$('recOk').onclick = () => {
  const img = $('recImg').checked, zones = [...$('recZ').querySelectorAll('input:checked')].map((c) => +c.dataset.z);
  op({ o: 'memRec', k: recK, img, zones });
  $('recDlg').hidden = true;
};

// ------------------------------------------------------------------ FX EDITOR
let seqId = null, qSel = 0, live = false, playing = false;
const curSeq = () => seqs().find((s) => s.id === seqId) || null;
function sendLive() { touch('seqLive'); op({ o: 'seqLive', id: seqId, on: live, q: qSel, play: playing }, 'seqLive'); }
$('seqSel').onchange = () => { seqId = $('seqSel').value || null; qSel = 0; playing = false; if (live) sendLive(); renderSeq(); };
$('seqName').onchange = () => { if (seqId) op({ o: 'seqName', id: seqId, n: $('seqName').value }); };
$('seqNew').onclick = () => {
  const id = 's' + Date.now().toString(36);
  op({ o: 'seqNew', id, n: 'Effet ' + (seqs().length + 1) });
  seqId = id; qSel = 0; toast('Effet créé — il apparaît dans un instant');
};
$('seqDel').onclick = () => {
  const sq = curSeq(); if (!sq) return;
  const used = ((F && F.mm) || []).map((m, k) => (m.t === 'seq' && m.n === sq.name ? k + 1 : 0)).filter(Boolean);
  if (!confirm(`Supprimer l'effet « ${sq.name} » ?` + (used.length ? `\nIl sera aussi retiré du fader ${used.join(', ')}.` : ''))) return;
  op({ o: 'seqDel', id: sq.id }); seqId = null;
};
$('seqLoop').onchange = () => { if (seqId) op({ o: 'seqLoop', id: seqId, on: $('seqLoop').checked }); };
$('seqRate').oninput = () => { touch('seqRate'); $('seqRateV').textContent = '×' + Math.pow(2, +$('seqRate').value / 33.3333).toFixed(2); if (seqId) op({ o: 'seqRate', id: seqId, v: +$('seqRate').value }, 'seqRate'); };
$('seqRate').ondblclick = () => { $('seqRate').value = 0; $('seqRate').oninput(); };
$('seqLive').onchange = () => { live = $('seqLive').checked; if (!live) playing = false; sendLive(); renderSeq(); };
$('seqPlay').onclick = () => { playing = !playing; if (playing) { live = true; $('seqLive').checked = true; } sendLive(); renderSeq(); };
$('seqStore').onclick = () => {
  const sq = curSeq(); if (!sq) return;
  const k = +$('seqSlot').value, m = F.mm[k];
  if (m && m.h && !(m.t === 'seq' && m.n === sq.name) && !confirm(`Le fader ${k + 1} contient « ${m.n} ». Le remplacer ?`)) return;
  op({ o: 'seqStore', id: sq.id, k }); toast(`✔ Sur le fader ${k + 1}`);
};
swatches($('qAllSw'), (c) => { $('qAll').value = c; op({ o: 'qAll', id: seqId, q: qSel, c }); }, true);
swatches($('qOneSw'), (c) => { $('qOne').value = c; if (SEL.size) op({ o: 'qFx', id: seqId, q: qSel, i: [...SEL], c }); }, true);
$('qAll').oninput = () => { touch('qAll'); op({ o: 'qAll', id: seqId, q: qSel, c: $('qAll').value }, 'qAll'); };
$('qOne').oninput = () => { if (SEL.size) op({ o: 'qFx', id: seqId, q: qSel, i: [...SEL], c: $('qOne').value }, 'qOne'); };
$('qOneClr').onclick = () => { if (SEL.size) op({ o: 'qFx', id: seqId, q: qSel, i: [...SEL], c: null }); };
$('qCap').onclick = () => op({ o: 'qCap', id: seqId, q: qSel });
$('qFade').onchange = () => op({ o: 'qFade', id: seqId, q: qSel, v: +$('qFade').value });
$('qHold').onchange = () => op({ o: 'qHold', id: seqId, q: qSel, v: +$('qHold').value });
$('qDup').onclick = () => { op({ o: 'qDup', id: seqId, q: qSel }); qSel++; };
$('qDel').onclick = () => { const sq = curSeq(); if (sq && sq.steps.length > 1 && confirm('Supprimer la Q' + (qSel + 1) + ' ?')) { op({ o: 'qDel', id: seqId, q: qSel }); qSel = Math.max(0, qSel - 1); } };
function renderSeq() {
  const list = seqs();
  if (seqId && !list.some((s) => s.id === seqId) && !list.length) seqId = null;
  if (!seqId && list.length) seqId = (F.ed && list.some((s) => s.id === F.ed.id)) ? F.ed.id : list[0].id;
  const sq = curSeq();
  $('seqSel').innerHTML = list.map((q) => `<option value="${esc(q.id)}">${esc(q.name)}</option>`).join('') || '<option value="">— aucun effet —</option>';
  $('seqSel').value = sq ? sq.id : '';
  $('seqEmpty').hidden = !!sq; $('seqBody').hidden = !sq;
  for (const id of ['seqName', 'seqDel', 'seqLoop', 'seqPlay', 'seqStore', 'seqSlot', 'seqRate', 'seqLive']) $(id).disabled = !sq;
  $('seqSlot').innerHTML = (F.mm || []).map((m, k) => `<option value="${k}">${k + 1} · ${esc(m.h ? (m.t === 'seq' ? '▶ ' : '') + m.n : 'vide')}</option>`).join('');
  if (!recently('seqLive')) { live = !!(F.ed && F.ed.live && F.ed.id === seqId); playing = live && !!(F.ed && F.ed.play); }
  $('seqLive').checked = live;
  if (!sq) return;
  if (document.activeElement !== $('seqName')) $('seqName').value = sq.name;
  $('seqLoop').checked = !!sq.loop;
  if (!recently('seqRate')) { const v = Math.round(33.3333 * Math.log2(sq.rate || 1)); $('seqRate').value = v; $('seqRateV').textContent = '×' + (sq.rate || 1).toFixed(2); }
  $('seqPlay').textContent = playing ? '■ Stop' : '▶ Lire';
  qSel = Math.min(qSel, sq.steps.length - 1);
  const fx = (ST.fx || []), nFx = fixMode() ? Math.min(24, fx.length) : 0;
  const row = $('qrow'); row.innerHTML = '';
  sq.steps.forEach((q, k) => {
    const cols = nFx ? Array.from({ length: nFx }, (_, i) => (q.fx && q.fx[i]) || q.all || '#000000') : [q.all || '#000000'];
    const b = el('button', 'qc' + (k === qSel ? ' on' : ''), `<b>Q${k + 1}</b><div class="st">${cols.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</div><small>fondu ${(+q.fade).toFixed(1)} s · ${(+q.hold).toFixed(1)} s</small>`);
    b.onclick = () => { qSel = k; playing = false; if (live) sendLive(); renderSeq(); };
    row.appendChild(b);
  });
  const addQ = el('button', '', '＋'); addQ.title = 'Ajouter une Q'; addQ.onclick = () => { op({ o: 'qAdd', id: sq.id }); qSel = sq.steps.length; };
  row.appendChild(addQ);
  const q = sq.steps[qSel];
  document.querySelectorAll('.qn').forEach((e) => { e.textContent = 'Q' + (qSel + 1); });
  if (!recently('qAll') && document.activeElement !== $('qAll')) $('qAll').value = q.all || '#000000';
  if (document.activeElement !== $('qFade')) $('qFade').value = q.fade;
  if (document.activeElement !== $('qHold')) $('qHold').value = q.hold;
  $('qDel').disabled = sq.steps.length < 2;
  const sel = [...SEL];
  $('qSelN').textContent = fixMode() ? `(${sel.length})` : '(sortie Pixels : couleur de toute la Q seulement)';
  $('qOne').disabled = $('qOneClr').disabled = !fixMode() || !sel.length;
  $('qCap').disabled = !fixMode() || !fx.length;
  if (sel.length && q.fx && q.fx[sel[0]]) $('qOne').value = q.fx[sel[0]];
  selBar($('selbarSeq'));
  renderPlan($('planSeq'), (i) => (q.fx && q.fx[i]) || q.all || null);
}

// ------------------------------------------------------------------ FADERS DMX
const fadEls = [];
(function buildFaders() {
  for (let i = 0; i < 16; i++) {
    const d = el('div', 'fd', '<span class="n"></span><span class="l"></span><input type="range" min="0" max="255" value="0"><span class="v">0</span>');
    const r = d.querySelector('input');
    r.oninput = () => {
      touch('dmx' + i); d.querySelector('.v').textContent = r.value; d.classList.add('own');
      op({ o: 'dmx', u: fadU(), ch: fadP0() + i + 1, v: +r.value }, 'dmx' + fadU() + '.' + (fadP0() + i));
    };
    d.querySelector('.n').ondblclick = () => op({ o: 'dmxRel', u: fadU(), a: fadP0() + i + 1, b: fadP0() + i + 1 });
    $('fads').appendChild(d); fadEls.push(d);
  }
})();
const fadU = () => Math.max(1, Math.min(64, +$('fadU').value || 1));
const fadP0 = () => (Math.max(1, Math.min(32, +$('fadP').value || 1)) - 1) * 16;
const fadView = () => { op({ o: 'dmxView', u: fadU(), p: fadP0() / 16 + 1 }, 'dmxView'); renderFad(); };
$('fadU').onchange = fadView; $('fadP').onchange = fadView;
$('fadPrev').onclick = () => { $('fadP').value = Math.max(1, (+$('fadP').value || 1) - 1); fadView(); };
$('fadNext').onclick = () => { $('fadP').value = Math.min(32, (+$('fadP').value || 1) + 1); fadView(); };
$('p0').onclick = () => op({ o: 'dmxFill', u: fadU(), a: fadP0() + 1, b: fadP0() + 16, v: 0 });
$('p255').onclick = () => op({ o: 'dmxFill', u: fadU(), a: fadP0() + 1, b: fadP0() + 16, v: 255 });
$('u0').onclick = () => op({ o: 'dmxFill', u: fadU(), a: 1, b: 512, v: 0 });
$('u255').onclick = () => { if (confirm('Mettre les 512 canaux de l\'univers ' + fadU() + ' à 255 ?')) op({ o: 'dmxFill', u: fadU(), a: 1, b: 512, v: 255 }); };
$('relP').onclick = () => op({ o: 'dmxRel', u: fadU(), a: fadP0() + 1, b: fadP0() + 16 });
$('relA').onclick = () => op({ o: 'dmxRelAll' });
function renderFad() {
  const D = F && F.dmx;
  if (D) $('fadU').max = D.nu || 1;
  const same = D && D.u === fadU() && D.p === fadP0() / 16 + 1;
  fadEls.forEach((d, i) => {
    d.querySelector('.n').textContent = fadP0() + i + 1;
    if (!same) return;
    d.querySelector('.l').textContent = D.l[i] || ''; d.querySelector('.l').title = D.l[i] || '';
    if (!recently('dmx' + i)) { d.querySelector('input').value = D.v[i]; d.querySelector('.v').textContent = D.v[i]; d.classList.toggle('own', !!D.own[i]); }
  });
  $('fadInfo').textContent = !D ? '' : !same ? 'Chargement de la page…'
    : D.held ? `${D.held} canal${D.held > 1 ? 'aux' : ''} tenu${D.held > 1 ? 's' : ''} par les faders (orange) : ils passent devant l'effet. Double-clic sur un numéro = libérer ce canal.`
      : 'Bouge un fader : son canal passe devant l\'effet en cours (comme sur une console).';
}

// ------------------------------------------------------------------ démarrage
// retour au premier plan : rien à refaire, Firestore se reconnecte tout seul
if (code.length !== 16) $('pair').hidden = false; else connect();
