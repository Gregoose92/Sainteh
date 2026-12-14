// ArtNetGen — télécommande « Version complète » (tablette), v3 : l'ÉCRAN DU PC, à l'identique.
// La page (index.html + style.css copiés du PC) reprend la barre de menu, la preview et les onglets du PC,
// chaque bouton au même endroit. Le fonctionnement ne change pas (v2.6) : la page envoie des ORDRES au PC
// par Firebase et affiche l'état que le PC publie. Aucun écran n'est transmis.
//   st_<CODE décalé d'un cran> : ordres numérotés écrits ici   { q: [{ n, o, … }] }  (app = artnetgen-ctl)
//   st_<CODE à l'envers>       : état publié par le PC          (app = artnetgen-state, champ « full »)
// Seul l'onglet Écoute utilise PeerJS : la tablette peut servir de « micro du téléphone » (comme la light),
// son envoyé en direct au PC, sans passer par Firebase.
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

// ------------------------------------------------------------------ mise à l'échelle : l'écran du PC sur la tablette
const DESIGN_W = 1366;                    // largeur de l'écran du PC reproduit (px CSS)
function fitScreen() {
  const s = window.innerWidth / DESIGN_W;
  document.body.style.transform = `scale(${s})`;
  document.body.style.height = Math.round(window.innerHeight / s) + 'px';
}
window.addEventListener('resize', fitScreen);
window.addEventListener('orientationchange', () => setTimeout(fitScreen, 300));
fitScreen();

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

// ------------------------------------------------------------------ menus du haut (comme le PC : toucher pour ouvrir, toucher ailleurs pour fermer)
const mbMenus = [...document.querySelectorAll('#menubar .mb-menu:not(.pcOnly)')];
const mbClose = () => mbMenus.forEach((m) => m.classList.remove('open'));
for (const m of mbMenus) m.querySelector('.mb-top').addEventListener('click', () => { const o = m.classList.contains('open'); mbClose(); if (!o) m.classList.add('open'); });
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('#menubar')) mbClose(); });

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
let zEdit = 'all';                // v2.11 : repère de la cible (sélection) pour « ne pas écraser ce qu'on vient de toucher »
// v2.11 (comme le PC) : les réglages d'effet partent sur la SÉLECTION (rien = tous) ; le PC en fait un effet continu.
const useSel = () => !!(ST && fixMode() && (ST.fx || []).length);
const T = () => (useSel() ? { z: -1, i: [...SEL], sel: 1 } : { z: 0 });
const tIds = () => { const s = [...SEL].filter((i) => ST.fx[i]).sort((a, b) => a - b); return s.length ? s : (ST.fx || []).map((_, i) => i); };
/** Réglages qui pilotent un projo : son groupe de sélection, sinon sa zone. */
const ownerCfg = (f) => (f && f.g != null && F && F.grps && F.grps[f.g]) || zcfg(f ? f.z || 0 : 0);
/** Réglages affichés pour la sélection : zone entière seule → la zone ; groupe exact → le groupe ; sinon le 1er projo. */
function tgtCfg() {
  if (!useSel()) return zcfg(0);
  const ids = tIds(), set = new Set(ids), list = ST.fx;
  const zs = new Set(ids.map((i) => list[i].z || 0)), z = zs.size === 1 ? [...zs][0] : -2;
  if (z >= 0 && list.every((f, i) => ((f.z || 0) === z) === set.has(i)) && ids.every((i) => list[i].g == null)) return zcfg(z);
  return ownerCfg(list[ids[0]]);
}
function tLabel() {
  if (!useSel()) return 'Tous';
  const sel = [...SEL].filter((i) => ST.fx[i]);
  if (!sel.length || sel.length === ST.fx.length) return 'Tous';
  const set = new Set(sel), zs = [...new Set(sel.map((i) => ST.fx[i].z || 0))].sort((a, b) => a - b);
  if (zs.length <= 3 && zs.every((z) => ST.fx.every((f, i) => (f.z || 0) !== z || set.has(i)))) return zs.map((z) => (z ? zoneLabel(z) : 'hors zones')).join(' + ');
  return sel.length + ' projo' + (sel.length > 1 ? 's' : '');
}
let SEL = new Set();              // projos sélectionnés sur la tablette
let inspQuiet = false;            // sélection faite par une carte de zone : pas de panneau individuel (comme le PC)
let curTab = 'fxlib';
const NZ = () => (ST && ST.zones ? ST.zones.length - 1 : 0);
const zcol = (z) => (z === -1 ? '#ffffff' : ((ST && ST.zc) || ZC)[z] || '#888');
const znm = (z) => (ST && ST.zones && ST.zones[z] && ST.zones[z].nm) || '';
const zoneLabel = (z) => znm(z) || 'Zone ' + z;
const zname = (z) => (z === -1 ? 'Tous' : z ? zoneLabel(z) : (fixMode() ? 'Tous (hors zones)' : 'Tous'));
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
/** Réglages d'effet de la zone affichée (pour -1 « Tous » : ceux de la zone 0, comme le PC). */
function zcfg(z) {
  const Z = ST && ST.zones ? ST.zones[Math.max(0, z)] : null;
  return Z || { mode: 'rainbow', color: '#ff0000', speed: 1, band: 'bass', w: 8, opt: '', mods: '{}' };
}
const modsOf = (Z) => { try { const all = JSON.parse(Z.mods || '{}'); return (all && all[Z.mode]) || {}; } catch { return {}; } };

function connect() {
  if (code.length !== 16) { $('pair').hidden = false; return; }
  lsSet('agr-code', code);
  $('remCode').textContent = show(code);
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
  }, (e) => { $('pill').textContent = e.code === 'permission-denied' ? 'Refusé (règles)' : 'Hors ligne'; $('pill').className = 'mb-file bad'; });
  setInterval(pill, 5000);
}
function pill() {
  const p = $('pill');
  if (!ST) { p.textContent = 'En attente du PC…'; p.className = 'mb-file bad'; return; }
  if ((Date.now() - stAt) / 1000 > 150) { p.textContent = 'PC hors ligne ?'; p.className = 'mb-file bad'; return; }
  p.textContent = (ST.sending ? '● PC en émission' : '● PC relié (arrêté)');
  p.className = 'mb-file ok';
}

// ------------------------------------------------------------------ rendu
function renderAll() {
  const w = $('warn');
  w.hidden = !ST || !!F;
  if (ST && !F) w.textContent = '⚠ Le PC a ArtNet Generator v' + (ST.ver || '?') + '. La version complète demande la v2.6.0 ou plus : mets à jour l\'appli sur le PC.';
  renderTop();
  if (!ST) return;
  document.body.classList.toggle('out-fixtures', fixMode());
  document.body.classList.toggle('out-pixels', !fixMode());
  for (const i of [...SEL]) if (!ST.fx || !ST.fx[i]) SEL.delete(i);
  zEdit = useSel() ? 's' + tIds().join(',') : 'all';
  $('fixCount').textContent = (ST.fx || []).length;
  if (!F) return;
  $('memCount').textContent = (F.mm || []).filter((m) => m.h).length;
  renderFx(); renderInsp(); renderTable(); renderSnd(); renderMem(); renderSeq(); renderFad();
}
const selChanged = () => { if (ST && F) { zoneUI(); renderInsp(); renderTable(); if (curTab === 'seq') renderSeq(); } };

function renderTop() {
  const on = !!(ST && ST.sending);
  $('ver').textContent = ST && ST.ver ? 'v' + ST.ver : '';
  $('go').textContent = on ? '■ STOP' : '▶ START'; $('go').classList.toggle('on', on);
  $('mbLive').classList.toggle('on', on); $('mbLive').title = on ? 'En émission' : 'Arrêté';
  $('status').textContent = !ST ? 'PC non relié' : on ? 'Émission en cours (PC)' : 'Arrêté';
  $('status').className = 'status' + (on ? ' on' : '');
  const bo = !!(ST && ST.bo);
  $('bo').textContent = bo ? 'BLACKOUT ACTIF' : 'BLACKOUT'; $('bo').classList.toggle('on', bo);
  if (ST && !recently('master')) $('master').value = Math.round((ST.master ?? 1) * 100);
  $('masterVal').textContent = $('master').value + ' %';
}
$('go').onclick = () => { if (!ST) return; op({ o: 'send', on: !ST.sending }); };
$('bo').onclick = () => { if (!ST) return; op({ o: 'bo', on: !ST.bo }); ST.bo = !ST.bo; renderTop(); };
$('master').oninput = () => { touch('master'); $('masterVal').textContent = $('master').value + ' %'; op({ o: 'master', v: +$('master').value }, 'master'); };

// ------------------------------------------------------------------ onglets (mêmes que le PC)
function showTab(name) {
  curTab = name;
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.tab === name));
  document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.id === 'tab-' + name));
  if (name === 'fad') op({ o: 'dmxView', u: fadU(), p: fadP0() / 16 + 1 }, 'dmxView');
  renderAll();
}
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => showTab(b.dataset.tab)));

// ------------------------------------------------------------------ PREVIEW (dessinée comme sur le PC : grille ou plan de feu)
// Pas de flux vidéo : la couleur d'un rond = sa couleur propre, sinon la couleur de l'effet de sa zone
// (effets « couleur »), sinon gris. Dans l'onglet FX Editor : les couleurs de la Q affichée.
const cv = $('preview'), ctx = cv.getContext('2d');
let hits = [];
let planView = lsGet('agr-full-plan') === '1';
$('planGrid').onclick = () => { planView = false; lsSet('agr-full-plan', '0'); planBtns(); };
$('planOn').onclick = () => { planView = true; lsSet('agr-full-plan', '1'); planBtns(); };
function planBtns() { $('planGrid').classList.toggle('on', !planView); $('planOn').classList.toggle('on', planView); }
planBtns();
const hexRgb = (h) => { const m = /^#?([0-9a-f]{6})$/i.exec(h || ''); if (!m) return null; const n = parseInt(m[1], 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
function dotColor(f, i) {
  if (curTab === 'seq') {
    const sq = curSeq(), q = sq && sq.steps[qSel];
    if (q) return hexRgb((q.fx && q.fx[i]) || q.all || '#000000');
  }
  let c = hexRgb(f.c);
  if (!c) { const Z = ownerCfg(f), m = FXS()[Z.mode]; c = m && m.c ? hexRgb(Z.color) : [70, 70, 76]; }
  const d = (f.d ?? 100) / 100;
  return c.map((v) => Math.round(v * d));
}
function drawSelection(cx, cy, d) {
  const t = performance.now() / 1000;
  const pulse = 0.55 + 0.45 * Math.sin(t * 6);
  const r1 = d / 2 + 5, r2 = d / 2 + 10;
  ctx.save();
  const g = ctx.createRadialGradient(cx, cy, d / 2, cx, cy, r2 + 8);
  g.addColorStop(0, `rgba(255,140,0,${0.45 * pulse})`);
  g.addColorStop(1, 'rgba(255,140,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(cx, cy, r2 + 8, 0, Math.PI * 2); ctx.arc(cx, cy, d / 2, 0, Math.PI * 2, true); ctx.fill();
  ctx.lineWidth = 4; ctx.strokeStyle = '#ff8c00';
  ctx.beginPath(); ctx.arc(cx, cy, r1, 0, Math.PI * 2); ctx.stroke();
  ctx.lineWidth = 2; ctx.strokeStyle = `rgba(255,255,255,${0.6 + 0.4 * pulse})`;
  ctx.setLineDash([6, 5]); ctx.lineDashOffset = -t * 30;
  ctx.beginPath(); ctx.arc(cx, cy, r2, 0, Math.PI * 2); ctx.stroke();
  ctx.setLineDash([]);
  const bx = cx + (d / 2) * 0.72, by = cy - (d / 2) * 0.72, br = Math.max(8, Math.min(12, d * 0.12));
  ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2);
  ctx.fillStyle = '#ff8c00'; ctx.fill();
  ctx.lineWidth = 2; ctx.strokeStyle = '#000'; ctx.stroke();
  ctx.lineWidth = 2.5; ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(bx - br * 0.45, by); ctx.lineTo(bx - br * 0.1, by + br * 0.4); ctx.lineTo(bx + br * 0.5, by - br * 0.4); ctx.stroke();
  ctx.restore();
}
function infoInDot(f, cx, cy, d) {
  let showK;
  if (d >= 50) showK = ['zone', 'addr'];
  else if (d >= 24) showK = ['zone'];
  else return;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const fs = clamp(d * 0.19, 9, 18);
  const zfs = showK.length > 1 ? fs * 1.3 : clamp(d * 0.3, 9, 20);
  const rows = showK.map((k) => (k === 'zone' ? zfs * 1.25 : fs * 1.2));
  let y = cy - rows.reduce((a, b) => a + b, 0) / 2;
  ctx.save();
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
  showK.forEach((k, j) => {
    const h = rows[j], ym = y + h / 2;
    if (k === 'zone') {
      const label = f.z ? zshort(f.z) : 'Tous';
      ctx.font = `800 ${zfs}px Segoe UI, system-ui, sans-serif`;
      const w = Math.min(d * 0.82, ctx.measureText(label).width + zfs * 0.9), hh = zfs * 1.15;
      ctx.fillStyle = f.z ? zcol(f.z) : 'rgba(40,40,44,0.85)';
      ctx.strokeStyle = 'rgba(0,0,0,0.8)'; ctx.lineWidth = Math.max(1, zfs / 9);
      ctx.beginPath(); ctx.roundRect(cx - w / 2, ym - hh / 2, w, hh, hh / 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = f.z ? '#000' : '#ddd';
      ctx.fillText(label, cx, ym + 1, w * 0.9);
    } else {
      const [u, a] = String(f.p || '').split('.');
      const text = `U${u}·${String(a || '').padStart(3, '0')}`;
      ctx.font = `700 ${fs}px Consolas, monospace`;
      ctx.lineWidth = Math.max(2, fs / 4); ctx.strokeStyle = 'rgba(0,0,0,0.9)';
      ctx.strokeText(text, cx, ym, d * 0.86);
      ctx.fillStyle = '#fff';
      ctx.fillText(text, cx, ym, d * 0.86);
    }
    y += h;
  });
  ctx.restore();
}
function dot(f, i, cx, cy, d, halo) {
  const c = dotColor(f, i);
  if (c && (c[0] + c[1] + c[2]) > 30) {
    const g = ctx.createRadialGradient(cx, cy, d * 0.3, cx, cy, d * halo);
    g.addColorStop(0, `rgba(${c[0]},${c[1]},${c[2]},0.35)`);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(cx, cy, d * halo, 0, Math.PI * 2); ctx.fill();
  }
  ctx.beginPath(); ctx.arc(cx, cy, d / 2, 0, Math.PI * 2);
  ctx.fillStyle = c ? `rgb(${c[0]},${c[1]},${c[2]})` : '#300'; ctx.fill();
  ctx.lineWidth = SEL.has(i) ? 3 : 2; ctx.strokeStyle = '#46464c'; ctx.stroke();
  if (SEL.has(i)) drawSelection(cx, cy, d);
  infoInDot(f, cx, cy, d);
}
function drawFixtures(W, H) {
  const list = ST.fx || [], n = list.length;
  const pad = 12, top = 34, w = W - 2 * pad, h = H - 2 * pad - top;
  const cols = Math.max(1, Math.ceil(Math.sqrt(n * w / Math.max(1, h))));
  const rows = Math.ceil(n / cols);
  const cell = Math.min(w / cols, h / rows);
  if (cell < 4) return;
  const labels = cell >= 48;
  const nfs = Math.min(13, Math.max(9, cell / 7));
  const textH = labels ? nfs + 7 : 0;
  const d = Math.max(3, Math.min(cell - 26, cell - textH - 24));
  for (let i = 0; i < n; i++) {
    const f = list[i];
    const cx = pad + (i % cols) * cell + cell / 2;
    const cy = pad + top + Math.floor(i / cols) * cell + (cell - textH) / 2;
    hits.push({ x: cx, y: cy, r: Math.max(d / 2, 8), i });
    dot(f, i, cx, cy, d, 0.75);
    if (labels) {
      ctx.font = `${nfs}px Segoe UI, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      ctx.fillStyle = '#aaa';
      ctx.fillText(f.n || '', cx, cy + d / 2 + 5, cell - 6);
    }
  }
}
/** Plan de feu : même géométrie que plan.js (le fond importé reste sur le PC : trop lourd pour Firebase). */
function drawPlan(W, H) {
  const list = ST.fx || [];
  const pb = $('planBar'), top = pb.offsetTop + pb.offsetHeight + 10, pad = 12;
  const out = list.map((f, i) => i).filter((i) => !Number.isFinite(list[i].x));
  const trayW = out.length ? 140 : 0;
  const R = { x: pad + trayW, y: top, w: Math.max(10, W - pad - trayW - pad), h: Math.max(10, H - top - pad) };
  ctx.save();
  ctx.strokeStyle = '#3a3a40'; ctx.setLineDash([6, 6]); ctx.strokeRect(R.x + .5, R.y + .5, R.w - 1, R.h - 1);
  ctx.setLineDash([]); ctx.restore();
  const d = Math.max(14, Math.min(90, Math.min(R.w, R.h) / 14));
  list.forEach((f, i) => {
    if (!Number.isFinite(f.x)) return;
    const cx = R.x + f.x * R.w, cy = R.y + f.y * R.h;
    hits.push({ x: cx, y: cy, r: Math.max(d / 2, 9), i });
    dot(f, i, cx, cy, d, 0.9);
    if (d >= 22) {
      ctx.font = '11px Segoe UI, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'top'; ctx.fillStyle = '#aaa';
      ctx.fillText(f.n || '', cx, cy + d / 2 + 4, 120);
    }
  });
  if (trayW) {
    const tx = 12, tw = trayW - 10;
    ctx.fillStyle = 'rgba(255,255,255,.04)'; ctx.fillRect(tx, R.y, tw, H - R.y - 12);
    ctx.fillStyle = '#ff8c00'; ctx.font = '700 11px Segoe UI, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.fillText('À PLACER (PC)', tx + 8, R.y + 6);
    out.sort((a, b) => ((list[a].z || 99) - (list[b].z || 99)));
    let y = R.y + 30;
    for (const i of out) {
      if (y > H - 24) break;
      const f = list[i], cx = tx + 16, cy = y;
      hits.push({ x: cx, y: cy, r: 9, i, box: { x0: tx, x1: tx + tw, y0: cy - 11, y1: cy + 11 } });
      dot(f, i, cx, cy, 16, 0.9);
      ctx.font = '12px Segoe UI, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillStyle = SEL.has(i) ? '#ff8c00' : '#ccc';
      ctx.fillText(f.n || '', cx + 16, cy, tw - 40);
      y += 24;
    }
  }
}
function draw() {
  const dpr = (window.devicePixelRatio || 1) * (window.innerWidth / DESIGN_W);
  const W = cv.clientWidth, H = cv.clientHeight;
  if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  hits = [];
  ctx.fillStyle = '#777'; ctx.font = '15px Segoe UI, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'top';
  if (!ST) ctx.fillText('En attente du PC…', 20, 50);
  else if (!fixMode()) ctx.fillText('Sortie « Pixels » : l\'image des bandes reste sur le PC (pas de vidéo vers la tablette).', 20, 20);
  else if (!(ST.fx || []).length) ctx.fillText('Aucun projecteur — ajoute-les avec ＋ dans l\'onglet Projecteurs du PC', 20, 50);
  else if (planView) drawPlan(W, H); else drawFixtures(W, H);
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);

// Sélection : toucher un rond = le (dé)sélectionner (pas de Ctrl sur tablette) ; glisser = rectangle ; toucher le vide = rien
const cvPos = (e) => { const r = cv.getBoundingClientRect(), k = cv.clientWidth / (r.width || 1); return { x: (e.clientX - r.left) * k, y: (e.clientY - r.top) * k }; };
let band = null;
cv.addEventListener('pointerdown', (e) => {
  if (!ST || !fixMode()) return;
  const p = cvPos(e);
  band = { id: e.pointerId, x0: p.x, y0: p.y, x1: p.x, y1: p.y, on: false, base: [...SEL] };
});
cv.addEventListener('pointermove', (e) => {
  if (!band || e.pointerId !== band.id) return;
  const p = cvPos(e);
  band.x1 = Math.min(cv.clientWidth, Math.max(0, p.x)); band.y1 = Math.min(cv.clientHeight, Math.max(0, p.y));
  if (!band.on && Math.hypot(band.x1 - band.x0, band.y1 - band.y0) > 6) { band.on = true; try { cv.setPointerCapture(e.pointerId); } catch { /* */ } }
  if (!band.on) return;
  const xa = Math.min(band.x0, band.x1), xb = Math.max(band.x0, band.x1), ya = Math.min(band.y0, band.y1), yb = Math.max(band.y0, band.y1);
  SEL = new Set([...band.base, ...hits.filter((h) => !h.box && h.x + h.r * 0.6 >= xa && h.x - h.r * 0.6 <= xb && h.y + h.r * 0.6 >= ya && h.y - h.r * 0.6 <= yb).map((h) => h.i)]);
  const box = $('selBox');
  box.hidden = false;
  box.style.left = (cv.offsetLeft + xa) + 'px'; box.style.top = (cv.offsetTop + ya) + 'px';
  box.style.width = (xb - xa) + 'px'; box.style.height = (yb - ya) + 'px';
});
const bandEnd = (e) => {
  if (!band || e.pointerId !== band.id) return;
  const b = band; band = null;
  if (b.on) { $('selBox').hidden = true; inspQuiet = false; selChanged(); return; }
  const h = hits.find((p) => (b.x0 - p.x) ** 2 + (b.y0 - p.y) ** 2 <= p.r ** 2 || (p.box && b.x0 >= p.box.x0 && b.x0 <= p.box.x1 && b.y0 >= p.box.y0 && b.y0 < p.box.y1));
  if (!h) SEL.clear();
  else { if (SEL.has(h.i)) SEL.delete(h.i); else SEL.add(h.i); }
  inspQuiet = false;
  selChanged();
};
cv.addEventListener('pointerup', bandEnd);
cv.addEventListener('pointercancel', bandEnd);

// ------------------------------------------------------------------ INSPECTEUR (panneau du / des projos sélectionnés, dans la preview)
$('inspSw').querySelectorAll('button').forEach((b) => b.onclick = () => { $('inspColor').value = b.dataset.c; $('inspOwn').checked = true; touch('insp'); op({ o: 'fix', i: [...SEL], c: b.dataset.c }); });
$('inspColor').oninput = () => { $('inspOwn').checked = true; touch('insp'); op({ o: 'fix', i: [...SEL], c: $('inspColor').value }, 'inspC'); };
$('inspOwn').onchange = () => { touch('insp'); op({ o: 'fix', i: [...SEL], c: $('inspOwn').checked ? $('inspColor').value : null }); };
$('inspDim').oninput = () => { touch('insp'); $('inspDimVal').textContent = $('inspDim').value + ' %'; op({ o: 'fix', i: [...SEL], d: +$('inspDim').value }, 'inspD'); };
$('inspReset').onclick = () => op({ o: 'fix', i: [...SEL], c: null, d: 100 });
$('inspClose').onclick = () => { SEL.clear(); selChanged(); };
function renderInsp() {
  const list = [...SEL].map((i) => ST.fx[i]).filter(Boolean);
  const showI = list.length > 0 && fixMode() && !inspQuiet && curTab !== 'seq';
  $('insp').classList.toggle('hidden', !showI);
  if (!showI) return;
  const f = list[0];
  $('inspTitle').textContent = list.length === 1 ? `${f.n}  ·  ${f.p.split('.')[0]}.${String(f.p.split('.')[1] || '').padStart(3, '0')}` : `${list.length} projecteurs sélectionnés`;
  if (!recently('insp')) {
    $('inspOwn').checked = !!f.c;
    if (f.c) $('inspColor').value = f.c;
    $('inspDim').value = f.d ?? 100; $('inspDimVal').textContent = (f.d ?? 100) + ' %';
  }
  const zs = new Set(list.map((x) => x.z || 0)), one = zs.size === 1 ? [...zs][0] : -1;
  const box = $('inspZone');
  const sig = NZ() + '|' + (ST.zones || []).map((Z) => Z.nm).join('|');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig; box.innerHTML = '';
    for (let z = 0; z <= NZ(); z++) {
      const b = el('button');
      b.dataset.z = z; b.textContent = z ? zshort(z) : '—';
      b.title = z ? zoneLabel(z) : 'Aucune zone (suit « Tous »)';
      b.style.borderColor = z ? zcol(z) : ''; if (z) b.style.color = zcol(z);
      b.onclick = () => op({ o: 'fix', i: [...SEL], z });
      box.appendChild(b);
    }
  }
  box.querySelectorAll('button').forEach((b) => { const z = +b.dataset.z, on = z === one; b.classList.toggle('on', on); b.style.background = on ? (z ? zcol(z) : '#888') : ''; });
}

// ------------------------------------------------------------------ EFFETS : zones (« 1 Qui ? »)
function pickZone(z) {
  if (!fixMode()) return;
  // v2.11 (comme le PC) : carte de zone = cocher / décocher tous ses projos ; « Tous » = tout ou rien
  const list = ST.fx || [];
  const ids = list.map((f, i) => (z === -1 || (f.z || 0) === z ? i : -1)).filter((i) => i >= 0);
  if (z === -1) SEL = SEL.size === list.length ? new Set() : new Set(ids);
  else if (ids.length && ids.every((i) => SEL.has(i))) ids.forEach((i) => SEL.delete(i));
  else ids.forEach((i) => SEL.add(i));
  inspQuiet = true;
  renderAll();
}
function renameZone(z) { const v = prompt('Nom de la zone ' + z + ' (vide = « Zone ' + z + ' »)', znm(z)); if (v !== null) op({ o: 'zRen', z, n: v }); }
function buildZoneCards() {
  const box = $('zones');
  const sig = NZ() + '|' + ((ST.zc || ZC).join());
  if (box.dataset.sig === sig) return;
  box.dataset.sig = sig; box.innerHTML = '';
  const order = [-1, ...Array.from({ length: NZ() }, (_, k) => k + 1), 0];
  for (const z of order) {
    const b = el('div', 'zcard' + (z === -1 ? ' zall' : z === 0 ? ' zrest' : ''));
    b.dataset.z = z;
    const zc = ST.zc || ZC;
    const dotBg = z === -1 ? 'conic-gradient(' + zc.slice(0, Math.max(2, NZ() + 1)).join(',') + ')' : zcol(z);
    b.innerHTML = `<i style="background:${dotBg}"></i><b></b><span class="cnt"></span><small></small>` +
      (z > 0 ? '<span class="zact"><button class="zact-b" data-a="ren" title="Renommer">✎</button><button class="zact-b" data-a="del" title="Supprimer la zone">✕</button></span>' : '');
    b.addEventListener('click', (e) => {
      const a = e.target.closest('.zact-b');
      if (a) {
        e.stopPropagation();
        if (a.dataset.a === 'ren') renameZone(z);
        else {
          const n = (ST.fx || []).filter((f) => (f.z || 0) === z).length;
          if (confirm(`Supprimer « ${zname(z)} » ?` + (n ? ` Ses ${n} projos repassent dans « Tous ».` : ''))) { op({ o: 'zDel', z }); SEL.clear(); }
        }
        return;
      }
      pickZone(z);
    });
    b.addEventListener('dblclick', () => { if (z > 0) renameZone(z); });
    box.appendChild(b);
  }
}
function allSame() { return new Set((ST.fx || []).map((f) => ownerCfg(f).mode)).size <= 1; }
function zoneUI() {
  buildZoneCards();
  const fm = fixMode();
  const list = ST.fx || [];
  const cnt = new Array(NZ() + 1).fill(0);
  list.forEach((f) => { if ((f.z || 0) < cnt.length) cnt[f.z || 0]++; });
  const nSel = [...SEL].filter((i) => list[i]).length;
  const effOf = (ids) => { const ms = [...new Set(ids.map((i) => ownerCfg(list[i]).mode))]; return ms.length === 1 ? fxName(ms[0]) : 'effets différents'; };
  $('zones').querySelectorAll('.zcard').forEach((b) => {
    const z = +b.dataset.z;
    const ids = list.map((f, i) => (z === -1 || (f.z || 0) === z ? i : -1)).filter((i) => i >= 0);
    b.hidden = fm ? z === 0 : z !== 0;
    b.classList.toggle('on', !fm ? z === 0 : z === -1 ? !nSel || nSel === list.length : ids.length > 0 && ids.every((i) => SEL.has(i)));
    b.classList.toggle('empty', z > 0 && !cnt[z]);
    if (z === -1) {
      b.querySelector('b').textContent = 'Tous';
      b.querySelector('.cnt').textContent = list.length + ' projo' + (list.length > 1 ? 's' : '');
      b.querySelector('small').textContent = ids.length ? effOf(ids) : '';
      return;
    }
    b.querySelector('b').textContent = zname(z);
    b.querySelector('.cnt').textContent = fm ? cnt[z] + ' projo' + (cnt[z] > 1 ? 's' : '') : '';
    b.querySelector('small').textContent = z && !cnt[z] ? 'vide' : fm ? effOf(ids) : fxName(zcfg(0).mode);
  });
  $('zAssign').hidden = true;
  $('zHelp').textContent = fm ? 'Toucher une zone = la cocher / décocher · toucher un rond = l’ajouter / l’enlever · toucher le noir = rien. L’effet part sur la sélection (rien = tout), en un seul effet continu.'
    : 'Passe en sortie « Projecteurs » (sur le PC) pour découper en zones.';
  const zmax = F.zmax || 16, add = $('zAdd');
  add.hidden = !fm;
  add.disabled = NZ() >= zmax;
  add.textContent = NZ() >= zmax ? `${zmax} zones au maximum` : SEL.size ? `＋ Nouvelle zone avec les ${SEL.size} projo${SEL.size > 1 ? 's' : ''} sélectionné${SEL.size > 1 ? 's' : ''}` : '＋ Ajouter une zone';
  $('fxTarget').textContent = tLabel();
  $('fxTarget').style.color = '';
}
$('zAdd').onclick = () => { op({ o: 'zAdd', sel: [...SEL] }); SEL.clear(); };

// ------------------------------------------------------------------ EFFETS : réglages (« 2 Effet de … »)
function swatchesInto(box, list, onPick) {
  for (const c of list) {
    const b = el('button', c === '#000000' ? 'blk' : '');
    b.style.background = c; b.title = c === '#000000' ? 'Noir (éteint)' : c;
    b.onclick = (e) => { e.preventDefault(); onPick(c); };
    box.appendChild(b);
  }
}
swatchesInto($('fxSw'), PRESETS, (c) => { $('color').value = c; sendColor(); });
function sendColor() { touch('color' + zEdit); op({ o: 'color', ...T(), c: $('color').value }, 'color' + zEdit); }
$('color').oninput = sendColor;
$('speed').oninput = () => { touch('speed' + zEdit); $('speedVal').textContent = '×' + ($('speed').value / 20).toFixed(2); op({ o: 'speed', ...T(), v: +$('speed').value }, 'speed' + zEdit); };
$('fade').oninput = () => { touch('fade'); $('fadeVal').textContent = fadeTxt($('fade').value); op({ o: 'fade', v: +$('fade').value }, 'fade'); };
const fadeTxt = (v) => (+v ? (v / 10).toFixed(1) + ' s' : 'aucun');
$('width').onchange = () => { touch('width' + zEdit); op({ o: 'width', ...T(), v: +$('width').value || 1 }); };
document.querySelectorAll('.bandsel button').forEach((b) => b.onclick = (e) => { e.preventDefault(); touch('band' + zEdit); op({ o: 'band', ...T(), b: b.dataset.b }); markBand(b.dataset.b); });
const markBand = (v) => document.querySelectorAll('.bandsel button').forEach((x) => x.classList.toggle('on', x.dataset.b === v));

function renderFx() {
  zoneUI();
  const Z = tgtCfg(), m = FXS()[Z.mode] || {};
  const diff = useSel() && new Set(tIds().map((i) => ownerCfg(ST.fx[i]).mode)).size > 1;
  $('fxName').textContent = diff ? 'effets différents' : fxName(Z.mode);
  if (!recently('color' + zEdit) && document.activeElement !== $('color')) $('color').value = Z.color || '#ff0000';
  if (!recently('speed' + zEdit)) { $('speed').value = Math.round((+Z.speed || 1) * 20); $('speedVal').textContent = '×' + (+Z.speed || 1).toFixed(2); }
  if (!recently('fade')) { $('fade').value = Math.round((ST.fade ?? 1) * 10); $('fadeVal').textContent = fadeTxt($('fade').value); }
  if (!recently('width' + zEdit) && document.activeElement !== $('width')) $('width').value = Z.w || 8;
  $('widthUnit').textContent = fixMode() ? '(projecteurs)' : '(pixels)';
  $('kColor').classList.toggle('off', !m.c);
  $('kWidth').classList.toggle('off', !m.w);
  $('kBand').classList.toggle('off', !m.b);
  if (!recently('band' + zEdit)) markBand(Z.band || 'bass');
  $('kOpt').classList.toggle('off', !m.o);
  if (m.o) {
    $('optLbl').textContent = m.ol || 'Option';
    const box = $('optSel'), sig = m.o.map(([v]) => v).join();
    if (box.dataset.sig !== sig) {
      box.dataset.sig = sig;
      box.innerHTML = m.o.map(([v, l]) => `<button data-o="${esc(v)}">${esc(l)}</button>`).join('');
      box.querySelectorAll('button').forEach((b) => b.onclick = (e) => { e.preventDefault(); touch('opt' + zEdit); op({ o: 'opt', ...T(), v: b.dataset.o }); box.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b)); });
    }
    if (!recently('opt' + zEdit)) { const cur = m.o.some(([v]) => v === Z.opt) ? Z.opt : m.od; box.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.o === cur)); }
  }
  renderMods(Z);
  renderTiles(Z.mode);
}

// Modificateurs (même tableau que le PC)
function renderMods(Z) {
  const raw = (F.raw || []).includes(Z.mode), seq = typeof Z.mode === 'string' && Z.mode.startsWith('seq:');
  $('modsBox').hidden = raw;
  if (raw) return;
  const m = modsOf(Z), fx = FXS()[Z.mode] || {};
  let n = 0;
  for (const d of MOD_ALL) {
    const row = document.querySelector(`.modrow[data-k="${d.k}"]`), v = m[d.k] ?? d.d, act = v !== d.d;
    if (act) n++;
    row.classList.toggle('act', act);
    row.classList.toggle('dis', (seq && ['dir', 'mir', 'seg', 'grp', 'off', 'wave', 'steps', 'xf'].includes(d.k)) || (d.need && !m[d.need]) || (d.k === 'fond' && !fx.c));
    if (d.o) row.querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.v === String(v)));
    else if (!recently('mod' + zEdit + d.k)) { row.querySelector('input').value = v; row.querySelector('b').textContent = d.f(v); }
  }
  $('modsCount').textContent = n ? n + ' actif' + (n > 1 ? 's' : '') : '';
}
(function buildMods() {
  const grid = $('modGrid');
  for (const [g, list] of MODS) {
    const box = el('div', 'modgrp', `<h5>${g}</h5>`);
    for (const d of list) {
      const row = el('div', 'modrow'); row.dataset.k = d.k;
      if (d.o) {
        row.innerHTML = `<span>${d.l}</span><span class="optsel">${d.o.map(([v, l]) => `<button data-v="${v}">${l}</button>`).join('')}</span>`;
        row.querySelectorAll('button').forEach((b) => b.onclick = (e) => {
          e.preventDefault();
          op({ o: 'mod', ...T(), k: d.k, v: d.o.find(([x]) => String(x) === b.dataset.v)[0] });
          row.querySelectorAll('button').forEach((x) => x.classList.toggle('on', x === b));
        });
      } else {
        row.innerHTML = `<span>${d.l}</span><input type="range" min="${d.min}" max="${d.max}" value="${d.d}"><b></b>`;
        const r = row.querySelector('input');
        r.oninput = () => { touch('mod' + zEdit + d.k); row.querySelector('b').textContent = d.f(+r.value); op({ o: 'mod', ...T(), k: d.k, v: +r.value }, 'mod' + zEdit + d.k); };
        r.ondblclick = () => op({ o: 'mod', ...T(), k: d.k, v: null });
      }
      box.appendChild(row);
    }
    grid.appendChild(box);
  }
  const rec = $('modRecipes');
  for (const [l, m] of RECIPES) { const b = el('button', '', l); b.onclick = (e) => { e.preventDefault(); op({ o: 'mods', ...T(), m, add: true }); }; rec.appendChild(b); }
  const rnd = el('button', '', '🎲 Surprise'); rnd.onclick = (e) => { e.preventDefault(); op({ o: 'modsRnd', ...T() }); }; rec.appendChild(rnd);
  const rs = el('button', 'reset', '↺ Cet effet'); rs.onclick = (e) => { e.preventDefault(); op({ o: 'mods', ...T(), m: {} }); }; rec.appendChild(rs);
  const ra = el('button', 'resetall', '✕ Enlever tous les modificateurs');
  ra.onclick = (e) => { e.preventDefault(); if (confirm('Enlever les modificateurs de TOUS les effets, dans toutes les zones ?')) op({ o: 'modsNone' }); };
  rec.appendChild(ra);
  $('modsBox').open = lsGet('agr-full-mods') === '1';
  $('modsBox').addEventListener('toggle', () => lsSet('agr-full-mods', $('modsBox').open ? '1' : '0'));
})();

// Tuiles d'effets : construites une fois (et quand la liste change), comme le PC
function renderTiles(cur) {
  const sig = JSON.stringify([(F.fcats || []).map(([c, ids]) => c + ids.length), seqs().map((q) => q.id + q.name)]);
  const box = $('tiles');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    const g = document.querySelector('#myfx .grid'); g.innerHTML = '';
    $('myfx').hidden = !seqs().length;
    for (const q of seqs()) {
      const b = el('button', 'tile mine', '<span class="ic">🎬</span><span class="nm"></span>');
      b.dataset.mode = 'seq:' + q.id; b.querySelector('.nm').textContent = q.name;
      b.onclick = () => tileGo(b);
      g.appendChild(b);
    }
    box.querySelectorAll('.cat:not(#myfx)').forEach((c) => c.remove());
    for (const [cat, ids] of F.fcats || []) {
      const c = el('div', 'cat', `<h4>${esc(cat)}</h4><div class="grid"></div>`);
      c.dataset.cat = cat;
      for (const id of ids) {
        const m = FXS()[id]; if (!m) continue;
        const b = el('button', 'tile', `<span class="ic">${m.i}</span><span class="nm"></span>${m.c ? '<i class="usesc"></i>' : ''}`);
        b.dataset.mode = id; b.title = m.c ? 'Utilise la couleur choisie' : '';
        b.querySelector('.nm').textContent = m.n;
        b.onclick = () => tileGo(b);
        c.querySelector('.grid').appendChild(b);
      }
      box.appendChild(c);
    }
  }
  if (!recently('fx' + zEdit)) box.querySelectorAll('.tile').forEach((t) => t.classList.toggle('on', t.dataset.mode === cur));
  box.querySelectorAll('.cat[data-cat="Tests"]').forEach((c) => c.classList.toggle('hide', useSel()));
}
function tileGo(b) { touch('fx' + zEdit); op({ o: 'fx', ...T(), id: b.dataset.mode }); $('tiles').querySelectorAll('.tile').forEach((t) => t.classList.toggle('on', t === b)); }

// ------------------------------------------------------------------ ÉCOUTE 🎤 : réglages du PC (ordres « snd ») + micro de la tablette
const SND_IDS = ['sndSrc', 'sndGain', 'sndRel', 'sndAgc', 'sndSync', 'sndAdv', 'bSlo', 'bShi', 'bBlo', 'bBhi', 'bMlo', 'bMhi', 'bHlo', 'bHhi'];
const BAND_IDS = SND_IDS.slice(6);
function sndLabels() {
  $('sndGainV').textContent = '×' + ($('sndGain').value / 100).toFixed(2);
  const r = +$('sndRel').value;
  $('sndRelV').textContent = r < 25 ? 'nerveux' : r < 60 ? 'moyen' : 'doux';
  $('sndAdvV').textContent = $('sndAdv').value + ' ms';
  document.querySelectorAll('.gridOnly').forEach((x) => { x.style.display = $('sndSync').value === 'grid' ? '' : 'none'; });
}
const sndSend = (id) => { touch('snd' + id); sndLabels(); op({ o: 'snd', k: id, v: $(id).value }, 'snd' + id); };
for (const id of SND_IDS) $(id).addEventListener(BAND_IDS.includes(id) ? 'change' : 'input', () => sndSend(id));
$('bPreset').addEventListener('input', (e) => {
  const v = e.target.value.split(',').map(Number);
  if (v.length === 8) BAND_IDS.forEach((id, i) => { $(id).value = v[i]; sndSend(id); });
  e.target.value = '';
});
for (const b of ['tapBtn', 'bpmHalf', 'bpmDbl']) $(b).onclick = () => op({ o: 'sndBtn', b });
function renderSnd() {
  const S = F.snd;
  if (S) for (const id of SND_IDS) if (S[id] !== undefined && !recently('snd' + id) && document.activeElement !== $(id)) $(id).value = S[id];
  sndLabels();
  if (!mic) micSt(!S ? '⚠ Le PC doit être mis à jour pour régler l\'écoute depuis la tablette.'
    : S.sndSrc === 'phone' ? 'Le PC écoute le « micro du téléphone » : touche 🎤 pour que la tablette lui envoie le son.'
      : 'Réglages du PC. Pour utiliser le micro de la tablette : Source → « Micro du téléphone ».');
}
sndLabels();

// Micro de la tablette → PC en direct (WebRTC via PeerJS, comme la light) : rien ne passe par Firebase
let mic = null, mpeer = null, mconn = null, wake = null, mretry = 0, lastBeats = -1;
const micSt = (t) => { $('sndStatus').textContent = t; };
const r3 = (v) => Math.round(v * 1000) / 1000;
function peerClose() {
  if (mconn) try { mconn.close(); } catch { /* */ }
  if (mpeer) try { mpeer.destroy(); } catch { /* */ }
  mconn = mpeer = null;
}
function peerRetry() {
  if (!mic || mretry) return;
  mretry = setTimeout(() => { mretry = 0; if (mic) { peerClose(); peerConnect(); } }, 4000);
}
function peerConnect() {
  if (typeof Peer === 'undefined') { micSt('⚠ Liaison directe indisponible sur ce navigateur'); return; }
  const p = new Peer();
  mpeer = p;
  p.on('open', () => {
    const c = p.connect('agn-' + code.toLowerCase(), { reliable: false, serialization: 'json' });
    mconn = c;
    c.on('open', () => micSt('● Le PC reçoit le son de la tablette'));
    c.on('close', () => { micSt('Liaison perdue — nouvel essai…'); peerRetry(); });
    c.on('error', peerRetry);
  });
  p.on('error', (e) => {
    micSt(e.type === 'peer-unavailable' ? 'PC introuvable : Source du son → « Micro du téléphone »' : '⚠ ' + e.type + ' — nouvel essai…');
    peerRetry();
  });
}
async function micStart() {
  // Contexte audio créé TOUT DE SUITE, pendant l'appui (sinon l'iPad le laisse en pause)
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  ac.resume().catch(() => {});
  let st;
  try {
    st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    try { ac.close(); } catch { /* */ }
    micSt('⚠ Micro refusé (' + (e.name || e.message) + '). iPad : Réglages → Safari → Micro → Autoriser, puis recharge la page.');
    return;
  }
  // même envoi que la light : ≈ 60 paquets/s, maximum de chaque bande entre deux envois, âge du dernier coup
  let acc = null, lastSend = 0, beatAt = 0;
  window.SoundAnalyzer.workletUrl = '../audio-worklet.js';
  mic = window.SoundAnalyzer(st, (f) => {
    const now = performance.now();
    if (f.beats !== lastBeats) { lastBeats = f.beats; beatAt = now; const l = $('beatLamp'); l.classList.add('on'); setTimeout(() => l.classList.remove('on'), 90); }
    if (!acc) acc = { lvl: 0, sub: 0, bass: 0, mid: 0, high: 0, eq: new Array(f.eq.length).fill(0) };
    for (const k of ['lvl', 'sub', 'bass', 'mid', 'high']) acc[k] = Math.max(acc[k], f[k] || 0);
    f.eq.forEach((x, i) => { acc.eq[i] = Math.max(acc.eq[i], x); });
    if (now - lastSend < 16) return;
    lastSend = now;
    $('vuS').style.width = Math.round(acc.sub * 100) + '%';
    $('vuB').style.width = Math.round(acc.bass * 100) + '%';
    $('vuM').style.width = Math.round(acc.mid * 100) + '%';
    $('vuH').style.width = Math.round(acc.high * 100) + '%';
    $('sndBpm').textContent = f.bpm ? Math.round(f.bpm) + ' BPM' : '';
    if (mconn && mconn.open) try {
      mconn.send({ v: [r3(acc.lvl), r3(acc.sub), r3(acc.bass), r3(acc.mid), r3(acc.high)], q: acc.eq.map((x) => Math.round(x * 100)),
        b: f.beats, h: f.hiN, p: f.bpm, e: Math.round(f.e * 10) / 10, r: r3(f.raw || 0), l: Math.round((f.lat || 0) + now - beatAt) });
    } catch { /* */ }
    acc = null;
  }, ac, ST && ST.bands ? { bands: ST.bands, agc: ST.agc } : null);
  try { wake = await navigator.wakeLock.request('screen'); } catch { /* */ }
  $('micBtn').classList.add('on'); $('micBtn').textContent = '■ Arrêter l\'écoute de la tablette';
  micSt('Connexion au PC…');
  peerConnect();
}
function micStop() {
  if (mic) mic.stop();
  mic = null;
  clearTimeout(mretry); mretry = 0;
  peerClose();
  if (wake) try { wake.release(); } catch { /* */ }
  wake = null;
  $('micBtn').classList.remove('on'); $('micBtn').textContent = '🎤 Écouter la musique avec la tablette';
  ['vuS', 'vuB', 'vuM', 'vuH'].forEach((id) => { $(id).style.width = '0'; });
  $('sndBpm').textContent = '';
  micSt('Écoute de la tablette arrêtée.');
}
$('micBtn').onclick = () => (mic ? micStop() : micStart());
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && mic && !wake) try { wake = await navigator.wakeLock.request('screen'); } catch { /* */ }
});

// ------------------------------------------------------------------ PROJECTEURS (patch du PC, lecture seule)
function renderTable() {
  const tb = document.querySelector('#fixTable tbody'), list = ST.fx || [];
  const sig = JSON.stringify(list) + [...SEL].join() + NZ();
  if (tb.dataset.sig === sig) return;
  tb.dataset.sig = sig;
  tb.innerHTML = list.map((f, i) => {
    const [u, a] = String(f.p || '').split('.');
    const own = `<span class="own">${f.c ? `<i style="background:${esc(f.c)}"></i>` : '<span>effet</span>'}${(f.d ?? 100) < 100 ? ` ${f.d}%` : ''}</span>`;
    return `<tr class="${SEL.has(i) ? 'sel' : ''}"><td class="c-sel"><input type="checkbox" disabled${SEL.has(i) ? ' checked' : ''}></td><td class="c-num">${i + 1}</td>` +
      `<td><input class="name" value="${esc(f.n)}" readonly></td><td>${esc(f.t)}</td><td class="c-n">${esc(u)}</td><td class="c-n">${esc(a)}</td>` +
      `<td class="c-own">${own}</td><td class="c-zone" style="color:${zcol(f.z || 0)}">${esc(f.z ? zshort(f.z) : '—')}</td><td class="patch">${esc(u)}.${esc(String(a || '').padStart(3, '0'))}</td></tr>`;
  }).join('');
  $('emptyFix').style.display = list.length ? 'none' : 'block';
  $('selAll').checked = list.length > 0 && SEL.size === list.length;
}
$('selAll').onchange = () => { SEL = $('selAll').checked ? new Set((ST.fx || []).map((_, i) => i)) : new Set(); inspQuiet = false; selChanged(); };

// ------------------------------------------------------------------ MÉMOIRES (16 faders, même bandeau que le PC)
const goFromSlider = (v) => Math.round((v / 100) ** 2 * 100) / 10;
const goToSlider = (t) => Math.round(Math.sqrt(Math.min(10, t) / 10) * 100);
const rateTxt = (v) => '×' + Math.pow(2, v / 33.3333).toFixed(2);
const memEls = [];
// après GO / « à 0 », les faders reprennent tout de suite le niveau renvoyé par le PC (même juste après les avoir glissés)
const freeLvl = () => { for (let j = 0; j < MEMN; j++) delete touched['lvl' + j]; };
(function buildMems() {
  for (let k = 0; k < MEMN; k++) {
    const d = el('div', 'mem',
      `<div class="mname"></div>` +
      `<div class="mrate" title="Vitesse de défilement de l'effet (double-toucher = ×1)"><input type="range" min="-100" max="100" value="0"><span>×1</span></div>` +
      `<button class="rec" title="Enregistrer la sortie actuelle">● REC</button>` +
      `<input type="range" min="0" max="100" value="0">` +
      `<div class="lvl">0</div>` +
      `<button class="flash">FLASH</button>` +
      `<div class="mgo" title="Temps de fondu du GO (double-toucher = 2 s)"><input type="range" min="0" max="100" value="20"><span>2.0 s</span></div>` +
      `<button class="go" title="Monte cette mémoire à 100 % et descend les autres à 0, en fondu">GO ▶</button>` +
      `<button class="clr" title="Effacer la mémoire">✕ effacer</button>`);
    const q = (s) => d.querySelector(s);
    const lvl = q(':scope > input[type=range]');
    lvl.oninput = () => { touch('lvl' + k); q('.lvl').textContent = lvl.value; op({ o: 'memLvl', k, v: +lvl.value }, 'lvl' + k); };
    lvl.ondblclick = () => { lvl.value = 0; lvl.oninput(); };
    const fl = q('.flash');
    const down = (e) => { e.preventDefault(); fl.classList.add('down'); op({ o: 'memFlash', k, on: true }); };
    const up = () => { if (!fl.classList.contains('down')) return; fl.classList.remove('down'); op({ o: 'memFlash', k, on: false }); };
    fl.addEventListener('pointerdown', down); fl.addEventListener('pointerup', up); fl.addEventListener('pointerleave', up); fl.addEventListener('pointercancel', up);
    q('.go').onclick = () => { freeLvl(); op({ o: 'memGo', k }); };
    const gt = q('.mgo input');
    gt.oninput = () => { touch('gt' + k); const t = goFromSlider(+gt.value); q('.mgo span').textContent = t ? t.toFixed(1) + ' s' : 'cut'; op({ o: 'memGoT', k, t }, 'gt' + k); };
    gt.ondblclick = () => { gt.value = goToSlider(2); gt.oninput(); };
    const rt = q('.mrate input');
    rt.oninput = () => { touch('rt' + k); q('.mrate span').textContent = rateTxt(+rt.value); op({ o: 'memRate', k, v: +rt.value }, 'rt' + k); };
    rt.ondblclick = () => { rt.value = 0; rt.oninput(); };
    q('.mname').ondblclick = () => { const m = F && F.mm[k]; if (!m || !m.h) return; const v = prompt('Nom de la mémoire ' + (k + 1), m.n); if (v !== null) op({ o: 'memName', k, n: v }); };
    q('.rec').onclick = () => recOpen(k);
    q('.clr').onclick = () => { const m = F && F.mm[k]; if (m && m.h && confirm(`Effacer la mémoire ${k + 1} « ${m.n} » ?`)) op({ o: 'memClr', k }); };
    $('mems').appendChild(d);
    memEls.push(d);
  }
})();
$('memAll0').onclick = () => { freeLvl(); op({ o: 'memAll0' }); };
function renderMem() {
  memEls.forEach((d, k) => {
    const m = F.mm[k] || {}, q = (s) => d.querySelector(s), has = !!m.h;
    const lvl = (F.fl || []).includes(k) ? 100 : Math.round(((ST.lv || [])[k] || 0) * 100);
    d.classList.toggle('empty', !has);
    d.classList.toggle('live', has && lvl > 0);
    q('.mname').classList.toggle('seq', has && m.t === 'seq');
    q('.mname').classList.toggle('fxm', has && m.t === 'fx');
    q('.mname').textContent = has ? m.n : `${k + 1} · vide`;
    q('.mname').title = has ? m.n : '';
    q(':scope > input[type=range]').disabled = !has;
    q('.go').disabled = !has;
    if (!recently('lvl' + k)) { q(':scope > input[type=range]').value = lvl; q('.lvl').textContent = lvl; }
    q('.go').classList.toggle('run', (F.run || []).includes(k));
    if (!recently('gt' + k)) { q('.mgo input').value = goToSlider(m.go ?? 2); q('.mgo span').textContent = m.go ? (+m.go).toFixed(1) + ' s' : 'cut'; }
    q('.mrate').hidden = m.t !== 'seq';
    if (m.t === 'seq' && !recently('rt' + k)) { q('.mrate input').value = m.r || 0; q('.mrate span').textContent = rateTxt(m.r || 0); }
  });
}
// Fenêtre REC (même fenêtre que le PC)
let recK = -1;
function recOpen(k) {
  if (!F) return;
  const m = F.mm[k];
  if (m && m.h && !confirm(`Écraser la mémoire ${k + 1} « ${m.n} » ?`)) return;
  recK = k;
  $('recT').textContent = `Enregistrer dans la mémoire ${k + 1}`;
  const box = $('recZones'); box.innerHTML = '';
  const cnt = new Array(NZ() + 1).fill(0);
  (ST.fx || []).forEach((f) => { if ((f.z || 0) < cnt.length) cnt[f.z || 0]++; });
  const fm = fixMode(), list = fm ? [...Array.from({ length: NZ() }, (_, i) => i + 1), 0] : [0];
  for (const z of list) {
    const Z = zcfg(z), n = cnt[z];
    const l = el('label', n || !fm ? '' : 'off', '<input type="checkbox"><i></i><b></b><em></em><small></small>');
    const cb = l.querySelector('input');
    cb.dataset.z = z; cb.checked = !fm || n > 0;
    l.querySelector('i').style.background = z ? zcol(z) : '#888';
    l.querySelector('b').textContent = !fm ? 'Tous' : z ? zoneLabel(z) : 'Tous (hors zones)';
    l.querySelector('em').textContent = fxName(Z.mode);
    l.querySelector('small').textContent = fm ? n + ' projo' + (n > 1 ? 's' : '') : '';
    box.appendChild(l);
  }
  $('recFx').checked = true; recUI();
  $('recDlg').classList.remove('hidden');
}
function recUI() { const img = $('recImg').checked; $('recZWrap').classList.toggle('dis', img); $('recOk').disabled = !img && !$('recZones').querySelector('input:checked'); }
$('recFx').onchange = recUI; $('recImg').onchange = recUI; $('recZones').onchange = recUI;
$('recAll').onclick = () => { $('recZones').querySelectorAll('input').forEach((c) => { c.checked = true; }); recUI(); };
$('recNone').onclick = () => { $('recZones').querySelectorAll('input').forEach((c) => { c.checked = false; }); recUI(); };
const recClose = () => { $('recDlg').classList.add('hidden'); recK = -1; };
$('recCancel').onclick = recClose;
$('recDlg').addEventListener('click', (e) => { if (e.target === $('recDlg')) recClose(); });
$('recOk').onclick = () => {
  const img = $('recImg').checked, zones = [...$('recZones').querySelectorAll('input:checked')].map((c) => +c.dataset.z);
  op({ o: 'memRec', k: recK, img, zones });
  recClose();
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
$('seqRate').oninput = () => { touch('seqRate'); $('seqRateV').textContent = rateTxt(+$('seqRate').value); if (seqId) op({ o: 'seqRate', id: seqId, v: +$('seqRate').value }, 'seqRate'); };
$('seqRate').ondblclick = () => { $('seqRate').value = 0; $('seqRate').oninput(); };
$('seqLive').onchange = () => { live = $('seqLive').checked; if (!live) playing = false; sendLive(); renderSeq(); };
$('seqPlay').onclick = () => { playing = !playing; if (playing) { live = true; $('seqLive').checked = true; } sendLive(); renderSeq(); };
$('seqStore').onclick = () => {
  const sq = curSeq(); if (!sq) return;
  const k = +$('seqSlot').value, m = F.mm[k];
  if (m && m.h && !(m.t === 'seq' && m.n === sq.name) && !confirm(`Le fader ${k + 1} contient « ${m.n} ». Le remplacer ?`)) return;
  op({ o: 'seqStore', id: sq.id, k }); toast(`✔ Sur le fader ${k + 1}`);
};
const SW_SEQ = [...PRESETS, '#000000'];
swatchesInto($('qAllSw'), SW_SEQ, (c) => { $('qAll').value = c; touch('qAll'); op({ o: 'qAll', id: seqId, q: qSel, c }); });
swatchesInto($('qOneSw'), SW_SEQ, (c) => { $('qOne').value = c; if (SEL.size) op({ o: 'qFx', id: seqId, q: qSel, i: [...SEL], c }); });
$('qAll').oninput = () => { touch('qAll'); op({ o: 'qAll', id: seqId, q: qSel, c: $('qAll').value }, 'qAll'); };
$('qOne').oninput = () => { if (SEL.size) op({ o: 'qFx', id: seqId, q: qSel, i: [...SEL], c: $('qOne').value }, 'qOne'); };
$('qOneClr').onclick = () => { if (SEL.size) op({ o: 'qFx', id: seqId, q: qSel, i: [...SEL], c: null }); };
$('qCapture').onclick = () => op({ o: 'qCap', id: seqId, q: qSel });
$('qFade').onchange = () => op({ o: 'qFade', id: seqId, q: qSel, v: +$('qFade').value });
$('qHold').onchange = () => op({ o: 'qHold', id: seqId, q: qSel, v: +$('qHold').value });
$('qDup').onclick = () => { op({ o: 'qDup', id: seqId, q: qSel }); qSel++; };
$('qDel').onclick = () => { const sq = curSeq(); if (sq && sq.steps.length > 1 && confirm('Supprimer la Q' + (qSel + 1) + ' ?')) { op({ o: 'qDel', id: seqId, q: qSel }); qSel = Math.max(0, qSel - 1); } };
$('qrow').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const sq = curSeq(); if (!sq) return;
  if (b.id === 'qAdd') { op({ o: 'qAdd', id: sq.id }); qSel = sq.steps.length; return; }
  qSel = +b.dataset.k; playing = false; if (live) sendLive(); renderSeq();
});
function renderSeq() {
  const list = seqs();
  if (seqId && !list.some((s) => s.id === seqId) && !list.length) seqId = null;
  if (!seqId && list.length) seqId = (F.ed && list.some((s) => s.id === F.ed.id)) ? F.ed.id : list[0].id;
  const sq = curSeq();
  $('seqSel').innerHTML = list.map((q) => `<option value="${esc(q.id)}">${esc(q.name)}</option>`).join('') || '<option value="">— aucun effet —</option>';
  $('seqSel').value = sq ? sq.id : '';
  $('seqEmpty').style.display = sq ? 'none' : 'block';
  $('seqBody').style.display = sq ? '' : 'none';
  for (const id of ['seqName', 'seqDel', 'seqLoop', 'seqPlay', 'seqStore', 'seqSlot', 'seqRate', 'seqLive']) $(id).disabled = !sq;
  $('seqSlot').innerHTML = (F.mm || []).map((m, k) => `<option value="${k}">${k + 1} · ${esc(m.h ? (m.t === 'seq' ? '▶ ' : '') + m.n : 'vide')}</option>`).join('');
  if (!recently('seqLive')) { live = !!(F.ed && F.ed.live && F.ed.id === seqId); playing = live && !!(F.ed && F.ed.play); }
  $('seqLive').checked = live;
  if (!sq) return;
  if (document.activeElement !== $('seqName')) $('seqName').value = sq.name;
  $('seqLoop').checked = !!sq.loop;
  if (!recently('seqRate')) { $('seqRate').value = Math.round(33.3333 * Math.log2(sq.rate || 1)); $('seqRateV').textContent = '×' + (sq.rate || 1).toFixed(2); }
  $('seqPlay').textContent = playing ? '■ Stop' : '▶ Lire';
  qSel = Math.min(qSel, sq.steps.length - 1);
  const fx = ST.fx || [], nFx = fixMode() ? Math.min(24, fx.length) : 0;
  $('qrow').innerHTML = sq.steps.map((q, k) => {
    const cols = nFx ? Array.from({ length: nFx }, (_, i) => (q.fx && q.fx[i]) || q.all || '#000000') : [q.all || '#000000'];
    return `<button class="qchip${k === qSel ? ' on' : ''}" data-k="${k}"><b>Q${k + 1}</b>` +
      `<div class="strip">${cols.map((c) => `<i style="background:${esc(c)}"></i>`).join('')}</div>` +
      `<small>fondu ${(+q.fade).toFixed(1)} s · ${(+q.hold).toFixed(1)} s</small></button>`;
  }).join('') + '<button class="qadd" id="qAdd" title="Ajouter une Q">＋</button>';
  const q = sq.steps[qSel];
  document.querySelectorAll('.qn').forEach((e) => { e.textContent = 'Q' + (qSel + 1); });
  if (!recently('qAll') && document.activeElement !== $('qAll')) $('qAll').value = q.all || '#000000';
  if (document.activeElement !== $('qFade')) $('qFade').value = q.fade;
  if (document.activeElement !== $('qHold')) $('qHold').value = q.hold;
  $('qDel').disabled = sq.steps.length < 2;
  const sel = [...SEL];
  $('qSelN').textContent = fixMode() ? `(${sel.length})` : '(sortie Pixels : couleur de toute la Q seulement)';
  $('qOne').disabled = $('qOneClr').disabled = !fixMode() || !sel.length;
  $('qCapture').disabled = !fixMode() || !fx.length;
  if (sel.length && q.fx && q.fx[sel[0]]) $('qOne').value = q.fx[sel[0]];
}

// ------------------------------------------------------------------ FADERS DMX (16 par page, comme le PC)
const fadEls = [];
const freeDmx = () => { for (let j = 0; j < 16; j++) delete touched['dmx' + j]; };   // même principe pour les faders DMX
const fadU = () => Math.max(1, Math.min(64, +$('fadUni').value || 1));
const fadP0 = () => (Math.max(1, Math.min(32, +$('page').value || 1)) - 1) * 16;
(function buildFaders() {
  for (let i = 0; i < 16; i++) {
    const d = el('div', 'fader', '<span class="num"></span><span class="lbl"></span><input type="range" min="0" max="255" value="0"><span class="val">0</span>');
    const r = d.querySelector('input');
    r.oninput = () => {
      touch('dmx' + i); d.querySelector('.val').textContent = r.value; d.classList.add('own');
      op({ o: 'dmx', u: fadU(), ch: fadP0() + i + 1, v: +r.value }, 'dmx' + fadU() + '.' + (fadP0() + i));
    };
    d.querySelector('.num').ondblclick = () => { freeDmx(); op({ o: 'dmxRel', u: fadU(), a: fadP0() + i + 1, b: fadP0() + i + 1 }); };
    $('faders').appendChild(d); fadEls.push(d);
  }
})();
const fadView = () => { op({ o: 'dmxView', u: fadU(), p: fadP0() / 16 + 1 }, 'dmxView'); if (F) renderFad(); };
$('fadUni').addEventListener('input', fadView); $('page').addEventListener('input', fadView);
$('p0').onclick = () => { freeDmx(); op({ o: 'dmxFill', u: fadU(), a: fadP0() + 1, b: fadP0() + 16, v: 0 }); };
$('p255').onclick = () => { freeDmx(); op({ o: 'dmxFill', u: fadU(), a: fadP0() + 1, b: fadP0() + 16, v: 255 }); };
$('u0').onclick = () => { freeDmx(); op({ o: 'dmxFill', u: fadU(), a: 1, b: 512, v: 0 }); };
$('u255').onclick = () => { freeDmx(); op({ o: 'dmxFill', u: fadU(), a: 1, b: 512, v: 255 }); };
$('relPage').onclick = () => { freeDmx(); op({ o: 'dmxRel', u: fadU(), a: fadP0() + 1, b: fadP0() + 16 }); };
$('relAll').onclick = () => { freeDmx(); op({ o: 'dmxRelAll' }); };
function renderFad() {
  const D = F && F.dmx;
  if (D) $('fadUni').max = D.nu || 1;
  const same = D && D.u === fadU() && D.p === fadP0() / 16 + 1;
  fadEls.forEach((d, i) => {
    d.querySelector('.num').textContent = fadP0() + i + 1;
    if (!same) return;
    d.querySelector('.lbl').textContent = D.l[i] || ''; d.querySelector('.lbl').title = D.l[i] || '';
    if (!recently('dmx' + i)) { d.querySelector('input').value = D.v[i]; d.querySelector('.val').textContent = D.v[i]; d.classList.toggle('own', !!D.own[i]); }
  });
  const info = $('manInfo');
  info.textContent = !D ? '' : !same ? 'Chargement de la page…'
    : D.held ? `${D.held} canal${D.held > 1 ? 'aux' : ''} tenu${D.held > 1 ? 's' : ''} par les faders (orange) — ils passent devant l'effet. Double-toucher un numéro = libérer ce canal.`
      : 'Bouge un fader : son canal passe devant l\'effet en cours (comme sur une console).';
  info.style.color = D && D.held ? 'var(--accent)' : '';
}

// ------------------------------------------------------------------ démarrage
// retour au premier plan : rien à refaire, Firestore se reconnecte tout seul
if (code.length !== 16) $('pair').hidden = false; else connect();
