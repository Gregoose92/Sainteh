// ArtNetGen — télécommande « Version light » (module : Firebase + liaison micro).
import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import { getFirestore, doc, onSnapshot, setDoc, Timestamp } from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

/* Même projet Firebase que la synchro Saint Teh. Deux documents dans « sainteh » :
   st_<CODE> = commandes du téléphone ; st_<CODE à l'envers> = état publié par le PC. */
const fb = initializeApp({ apiKey: 'AIzaSyD-A0dSbAfp74Ma9V2mjJNpiTaixVatykQ', projectId: 'duo-couleur' });
const db = getFirestore(fb);
const $ = (id) => document.getElementById(id);
const rev = (s) => s.split('').reverse().join('');
const clean = (s) => (s || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
const show = (c) => c.replace(/(.{4})(?=.)/g, '$1-');
const PRESETS = ['#ff0000','#ff8000','#ffd000','#00ff00','#00ffff','#0000ff','#8000ff','#ff00ff','#ffc880','#ffffff'];
const MEM = 16;

const HASH = location.hash.slice(1);
const fromLight = HASH === 'light';                    // retour depuis la version complète
const scanned = !fromLight && clean(HASH).length === 16; // arrivée par le QR code
let code = (scanned ? clean(HASH) : '') || (() => { try { return localStorage.getItem('agr-code') || ''; } catch { return ''; } })();
if (location.hash) history.replaceState(null, '', location.pathname); // le code ne reste pas dans l'adresse
const lsGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSet = (k, v) => { try { if (v === null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch {} };
if (code) lsSet('agr-code', code);
// Choix de la version : demandé à chaque scan du QR code (sauf « toujours ce choix »)
function chooseVersion() {
  const fixed = lsGet('agr-mode-fixed');
  if (fixed === 'full') { location.replace('complet/'); return true; }
  if (fixed === 'light') return false;
  $('choose').hidden = false;
  return true;
}
$('chFull').onclick = () => { if ($('chKeep').checked) lsSet('agr-mode-fixed', 'full'); location.href = 'complet/'; };
$('chLight').onclick = () => { if ($('chKeep').checked) lsSet('agr-mode-fixed', 'light'); $('choose').hidden = true; connect(); };
$('toFull').onclick = () => { lsSet('agr-mode-fixed', null); location.href = 'complet/'; };

function toast(t) { const el = $('toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200); }

// ------------------------------------------------------------------ appairage
function showPair() { $('pair').hidden = false; $('app').hidden = true; $('nav').hidden = true; $('pill').textContent = 'Non relié'; $('pill').className = 'pill'; }
$('pairGo').onclick = () => {
  const c = clean($('pairCode').value);
  if (c.length !== 16) { toast('Le code fait 16 caractères'); return; }
  code = c; try { localStorage.setItem('agr-code', code); } catch {}
  connect();
};
$('unpair').onclick = () => {
  if (!confirm('Relier à un autre PC ? (code actuel : ' + show(code) + ')')) return;
  try { localStorage.removeItem('agr-code'); } catch {}
  location.reload();
};

// ------------------------------------------------------------------ état
let ST = null;           // état reçu du PC
let stAt = 0;            // date de l'état (ms)
const CTL = { v: 1, master: 1, bo: false, mode: 'rainbow', color: '#ff0000', speed: 1, fade: 1, band: 'bass', mem: Array(MEM).fill(0), memT: Array(MEM).fill(0), goT: Array(MEM).fill(0), flash: [], fx: {}, send: null, zones: {} };
let zEdit = 0; // zone réglée sur le téléphone (0 = Tous)
const ZC = ['#888', '#ff5a4f', '#2ecc71', '#3aa0ff', '#f5c518'];
const zcol = (z) => (z === -1 ? '#fff' : ((ST && ST.zc) || ZC)[z] || '#888');
const NZ = () => (ST && ST.zones ? ST.zones.length - 1 : 0);          // nombre de zones (choisi sur le PC)
const ZIDS = () => Array.from({ length: NZ() }, (_, k) => k + 1);       // 1…N
const znm = (z) => (ST && ST.zones && ST.zones[z] && ST.zones[z].nm) || '';
const zname = (z) => (z === -1 ? 'Toutes les zones' : z ? znm(z) || 'Zone ' + z : 'Tous');
const zshort = (z) => (z ? znm(z) || 'Z' + z : 'Tous');
/** Réglages de la zone affichée : 0 = champs historiques (mode, color, speed), 1…N = CTL.zones[z]. */
function zget(z) {
  if (z <= 0) return { mode: CTL.mode, color: CTL.color, speed: CTL.speed, band: CTL.band };
  if (!CTL.zones[z]) { const s = ST && ST.zones ? ST.zones[z] : null; CTL.zones[z] = { mode: s ? s.mode : 'rainbow', color: s ? s.color : '#ff0000', speed: s ? s.speed : 1, band: s && s.band ? s.band : 'bass', t: 0 }; }
  return CTL.zones[z];
}
function zset(k, v) {
  touch('z' + zEdit + k);
  if (zEdit <= 0) { CTL[k] = v; touch(k); }
  if (zEdit === -1) { // toutes les zones : même réglage partout
    const t = Date.now();
    for (const z of ZIDS()) { const Z = zget(z); Z[k] = v; Z.t = t + z / 1000; touch('z' + z + k); }
  } else if (zEdit > 0) { const Z = zget(zEdit); Z[k] = v; Z.t = Date.now(); }
  send();
}
const touched = {};      // dernière action locale par réglage (pour ne pas être écrasé par l'écho du PC)
let ctlRef = null, inited = false, sel = new Set();

const recently = (k) => Date.now() - (touched[k] || 0) < 3000;
function touch(k) { touched[k] = Date.now(); }

// Écriture des commandes : 1 toutes les 150 ms maximum
let wT = 0, wTimer = null;
function send() {
  const now = Date.now();
  if (now - wT >= 150) write();
  else if (!wTimer) wTimer = setTimeout(() => { wTimer = null; write(); }, 150 - (now - wT));
}
function write() {
  wT = Date.now();
  setDoc(ctlRef, { app: 'artnetgen-ctl', at: Timestamp.now(), data: JSON.stringify(CTL) })
    .catch((e) => toast(e.code === 'permission-denied' ? 'Refusé par Firebase (règle « sainteh »)' : 'Envoi impossible : ' + (e.code || e.message)));
}

function connect() {
  $('pair').hidden = true; $('app').hidden = false; $('nav').hidden = false;
  try { localStorage.setItem('agr-code', code); } catch {}
  ctlRef = doc(db, 'sainteh', 'st_' + code);
  onSnapshot(doc(db, 'sainteh', 'st_' + rev(code)), (snap) => {
    if (!snap.exists()) { ST = null; pill(); renderAll(); return; }
    const d = snap.data();
    if (d.app !== 'artnetgen-state') return;
    try { ST = JSON.parse(d.data); } catch { return; }
    stAt = d.at ? d.at.toMillis() : Date.now();
    if (mic && mic.setConfig && ST.bands) mic.setConfig({ bands: ST.bands, agc: ST.agc }); // réglages d'analyse faits sur le PC
    syncFromPC();
    pill();
    renderAll();
  }, (e) => { $('pill').textContent = e.code === 'permission-denied' ? 'Refusé (règles)' : 'Hors ligne'; $('pill').className = 'pill bad'; });
  setInterval(pill, 5000);
}

function pill() {
  const p = $('pill');
  if (!ST) { p.textContent = 'En attente du PC…'; p.className = 'pill bad'; return; }
  const age = (Date.now() - stAt) / 1000;
  if (age > 150) { p.textContent = 'PC hors ligne ?'; p.className = 'pill bad'; return; }
  p.textContent = ST.sending ? '● PC en émission' : '● PC relié (arrêté)';
  p.className = 'pill ok';
}

/** Recopie l'état du PC dans les commandes, sauf ce que l'utilisateur vient de toucher. */
function syncFromPC() {
  if (!ST) return;
  for (const k of ['master', 'bo', 'mode', 'color', 'speed']) if (!inited || !recently(k)) CTL[k] = ST[k];
  if (ST.band && (!inited || !recently('band'))) CTL.band = ST.band;
  if (ST.fade !== undefined && (!inited || !recently('fade'))) CTL.fade = ST.fade;
  (ST.zones || []).forEach((z, i) => {
    if (!i) return;
    const Z = zget(i);
    for (const k of ['mode', 'color', 'speed', 'band']) if (z[k] !== undefined && !recently('z' + i + k)) Z[k] = z[k];
  });
  (ST.lv || []).forEach((v, k) => { if (!inited || !recently('mem' + k)) CTL.mem[k] = v; });
  inited = true;
}

// ------------------------------------------------------------------ rendu
function renderAll() { renderLive(); renderMems(); renderFx(); }

function renderLive() {
  renderZones();
  renderMini();
  if (!recently('fade')) $('fade').value = Math.round(CTL.fade * 10);
  $('fadeV').textContent = CTL.fade ? (+CTL.fade).toFixed(1) + ' s' : 'aucun';
  if (!recently('master')) { $('master').value = Math.round(CTL.master * 100); }
  $('masterV').textContent = Math.round(CTL.master * 100);
  const Z = zget(zEdit);
  if (!recently('z' + zEdit + 'speed')) $('speed').value = Math.round(Z.speed * 20);
  $('speedV').textContent = (+Z.speed).toFixed(2);
  if (!recently('z' + zEdit + 'color')) $('color').value = Z.color;
  $('bo').classList.toggle('on', !!CTL.bo);
  $('bo').textContent = CTL.bo ? 'BLACKOUT ACTIF' : 'BLACKOUT';
  const on = ST ? ST.sending : false;
  $('go').classList.toggle('on', on);
  $('go').textContent = on ? '■ STOP' : '▶ START';
  markSw('swLive', Z.color);
}

/** Zones (Tous / Z1…ZN, avec leurs noms) + tuiles d'effets, comme sur le PC. */
function renderZones() {
  const zs = ST && ST.zones ? ST.zones : [{ n: 0 }];
  const hasZones = zs.length > 1 && ST.out === 'fixtures';
  if (!hasZones || zEdit > NZ()) zEdit = 0;   // (zone supprimée sur le PC)
  $('zrow').hidden = !hasZones;
  const total = zs.reduce((a, z) => a + (z.n || 0), 0);
  const chip = (i, label, n) =>
    `<button class="zchip${i === zEdit ? ' on' : ''}" data-z="${i}" style="border-color:${i === zEdit ? zcol(i) : 'var(--line)'}">` +
    `<span style="color:${zcol(i)}">● ${esc(label)}</span><small>${n} projo${n > 1 ? 's' : ''}</small></button>`;
  $('zrow').innerHTML = hasZones ? chip(-1, 'Toutes', total) + zs.map((z, i) => (i ? chip(i, zshort(i), z.n) : '')).join('') + chip(0, 'Hors zones', zs[0].n) : '';
  const Z = zget(zEdit);
  const all = ST && ST.cats ? ST.cats : ST && ST.modes ? [['Effets', ST.modes.map(([id, l]) => [id, '', l, 1])]] : []; // PC ancienne version : simple liste
  const meta = all.flatMap(([, l]) => l).find(([id]) => id === Z.mode);
  $('zName').textContent = zname(zEdit);
  $('zName').style.color = zEdit ? zcol(zEdit) : '';
  $('fxNow').textContent = meta ? meta[1] + ' ' + meta[2] : Z.mode;
  $('colWrap').classList.toggle('off', !!meta && !meta[3]); // couleur seulement si l'effet l'utilise
  $('bandRow').hidden = Z.mode !== 'snd_band';                // choix de la bande pour « Réagit à une bande »
  $('bandRow').querySelectorAll('button').forEach((b) => b.classList.toggle('on', b.dataset.b === (Z.band || 'bass')));
  const sig = JSON.stringify(all) + zEdit;
  const box = $('tiles');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.innerHTML = all.filter(([cat]) => !(zEdit !== 0 && cat === 'Tests')).map(([cat, l]) =>
      `<div class="cat"><h4>${esc(cat)}</h4><div class="tiles">` +
      l.map(([id, ic, n, c]) => `<button class="tl" data-m="${esc(id)}"><span>${esc(ic)}</span>${esc(n)}${c ? '<i></i>' : ''}</button>`).join('') +
      `</div></div>`).join('');
  }
  box.querySelectorAll('.tl').forEach((b) => b.classList.toggle('on', b.dataset.m === Z.mode));
}

function markSw(id, hex) {
  document.querySelectorAll('#' + id + ' button').forEach((b) => b.classList.toggle('sel', b.dataset.c === (hex || '').toLowerCase()));
}

function renderMems() {
  const box = $('mems');
  const list = ST ? ST.mem : [];
  const used = list.map((m, k) => ({ ...m, k })).filter((m) => m.h);
  if (!used.length) { box.innerHTML = '<div class="empty">Aucune mémoire enregistrée sur le PC.<br>Onglet Mémoires → ● REC.</div>'; return; }
  // reconstruit seulement si la liste a changé (sinon on garde le fader en cours de glisse)
  const sig = used.map((m) => m.k + ':' + m.n).join('|');
  if (box.dataset.sig !== sig) {
    box.dataset.sig = sig;
    box.innerHTML = used.map((m) =>
      `<div class="mem" data-k="${m.k}"><div class="nm"></div><input type="range" min="0" max="100" value="0"><output>0</output><button class="mgo" title="Bascule en fondu sur cette mémoire">GO</button><button class="flash">FLASH</button></div>`).join('');
    box.querySelectorAll('.mem').forEach((row) => {
      const k = +row.dataset.k, r = row.querySelector('input'), fl = row.querySelector('.flash');
      row.querySelector('.nm').textContent = list[k].n;
      r.oninput = () => { touch('mem' + k); CTL.memT[k] = Date.now(); CTL.mem[k] = r.value / 100; row.querySelector('output').textContent = r.value; row.classList.toggle('live', r.value > 0); send(); };
      // GO : comme sur le PC (cette mémoire à 100 %, les autres à 0, sur son temps) ; les faders suivent l'état du PC
      row.querySelector('.mgo').onclick = () => { for (let j = 0; j < MEM; j++) delete touched['mem' + j]; CTL.goT[k] = Date.now(); send(); };
      const down = (e) => { e.preventDefault(); fl.classList.add('down'); if (!CTL.flash.includes(k)) CTL.flash.push(k); send(); };
      const up = () => { if (!fl.classList.contains('down')) return; fl.classList.remove('down'); CTL.flash = CTL.flash.filter((x) => x !== k); send(); };
      fl.addEventListener('pointerdown', down); fl.addEventListener('pointerup', up);
      fl.addEventListener('pointercancel', up); fl.addEventListener('pointerleave', up);
    });
  }
  box.querySelectorAll('.mem').forEach((row) => {
    const k = +row.dataset.k, v = Math.round((CTL.mem[k] || 0) * 100);
    if (!recently('mem' + k)) { row.querySelector('input').value = v; row.querySelector('output').textContent = v; }
    row.classList.toggle('live', v > 0 || CTL.flash.includes(k));
  });
}

/** Zone d'un projo (un changement fait sur le téléphone l'emporte tant que le PC ne l'a pas renvoyé). */
function fxZone(i) {
  const p = CTL.fx[i];
  if (p && p.z !== undefined && Date.now() - p.t < 3000) return p.z;
  return (ST && ST.fx[i] && ST.fx[i].z) || 0;
}
const inZone = (i, z) => z === -1 || fxZone(i) === z;
const zoneSet = (z) => (ST ? ST.fx : []).map((_, i) => i).filter((i) => inZone(i, z));
const sameSet = (a) => a.length === sel.size && a.every((i) => sel.has(i));

function renderFx() {
  const box = $('fx');
  const list = ST ? ST.fx : [];
  renderMini();
  if (!list.length) {
    box.innerHTML = '<div class="empty" style="grid-column:1/-1">Aucun projecteur dans la liste du PC.</div>';
    $('zsel').innerHTML = ''; $('selbar').innerHTML = ''; $('sheet').classList.add('hidden'); return;
  }
  // Choix par zone (comme un clic sur une zone dans l'appli PC)
  const cnt = new Array(NZ() + 1).fill(0);
  list.forEach((_, i) => { const z = fxZone(i); if (z < cnt.length) cnt[z]++; });
  const chip = (z, label, n) => {
    const on = n > 0 && sameSet(zoneSet(z));
    return `<button data-z="${z}" class="${on ? 'on' : ''}" style="border-color:${on ? zcol(z) : 'var(--line)'}"${n ? '' : ' disabled'}>` +
      `<span style="color:${z > 0 ? zcol(z) : z === -1 ? '#fff' : 'var(--fg)'}">● ${esc(label)}</span><small>${n} projo${n > 1 ? 's' : ''}</small></button>`;
  };
  $('zsel').innerHTML = chip(-1, 'Tous', list.length) + ZIDS().map((z) => chip(z, zname(z), cnt[z])).join('') + chip(0, 'Hors zone', cnt[0]);
  // Résumé de la sélection
  if (sel.size) {
    const by = new Array(NZ() + 1).fill(0);
    for (const i of sel) if (list[i] && fxZone(i) < by.length) by[fxZone(i)]++;
    const parts = [...ZIDS(), 0].filter((z) => by[z]).map((z) => `<span style="color:${z ? zcol(z) : 'var(--mute)'}">${z ? esc(zshort(z)) : 'hors zone'} ×${by[z]}</span>`);
    $('selbar').innerHTML = `<span><b>${sel.size}</b> sélectionné${sel.size > 1 ? 's' : ''} · ${parts.join(' · ')}</span><button class="btn" data-a="none">Désélectionner</button>`;
  } else $('selbar').innerHTML = '<span>Touchez des projos ou une zone pour les sélectionner.</span>';

  box.innerHTML = list.map((f, i) => {
    const pend = CTL.fx[i] && Date.now() - CTL.fx[i].t < 3000 ? CTL.fx[i] : null; // réglage local pas encore revenu
    const c = okCol(pend ? pend.c : f.c), d = Math.min(100, Math.max(0, +(pend ? pend.d : f.d) || 0)), z = fxZone(i);
    const style = c ? `background:${c};opacity:${0.35 + 0.65 * d / 100}` : `opacity:${0.35 + 0.65 * d / 100}`;
    const [u, a] = String(f.p || '').split('.');
    const zp = `<span class="zp${z ? '' : ' none'}" style="${z ? 'background:' + zcol(z) : ''}">${esc(zshort(z))}</span>`;
    const ad = u ? `<span class="ad">U${+u || 0}·${String(+a || 0).padStart(3, '0')}</span>` : '';
    return `<div class="fxi${sel.has(i) ? ' sel' : ''}" data-i="${i}"><div class="dot${c ? '' : ' eff'}" style="${style}">${zp}${ad}</div>` +
      `<div>${esc(f.n)}</div>${f.t ? `<div class="ty">${esc(f.t)}</div>` : ''}<div class="dim">${d < 100 ? d + ' %' : ''}</div></div>`;
  }).join('');
  sheetUI();
}

/** Onglet Live : petit plan des projos — ceux de la zone réglée sont allumés, la sélection est entourée. */
function renderMini() {
  const box = $('mini'), list = ST ? ST.fx : [];
  if (!list.length || !ST || ST.out !== 'fixtures') { box.innerHTML = ''; return; }
  const n = zoneSet(zEdit).length;
  box.innerHTML = list.map((f, i) => {
    const z = fxZone(i);
    return `<i class="${inZone(i, zEdit) ? 'in' : ''}${sel.has(i) ? ' s' : ''}" style="border-color:${z ? zcol(z) : '#888'}${inZone(i, zEdit) && z ? ';background:' + zcol(z) + '55' : ''}"></i>`;
  }).join('') + `<span>${n} projo${n > 1 ? 's' : ''} dans ${esc(zEdit > 0 ? '« ' + zname(zEdit) + ' »' : zname(zEdit).toLowerCase())}</span>`;
}

const okCol = (c) => (typeof c === 'string' && /^#[0-9a-f]{6}$/i.test(c) ? c : null); // couleur reçue : #rrggbb sinon rien
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function sheetUI() {
  const sh = $('sheet');
  if (!sel.size || !ST) { sh.classList.add('hidden'); return; }
  sh.classList.remove('hidden');
  const i = [...sel][0], f = ST.fx[i];
  if (!f) { sel.clear(); sh.classList.add('hidden'); return; }
  $('sheetT').textContent = sel.size === 1 ? `${f.n} · ${f.p}` : `${sel.size} projecteurs`;
  const pend = CTL.fx[i] && Date.now() - CTL.fx[i].t < 3000 ? CTL.fx[i] : null;
  const c = pend ? pend.c : f.c, d = pend ? pend.d : f.d;
  if (!recently('fxDim')) { $('fxDim').value = d; $('fxDimV').textContent = d; }
  if (c && !recently('fxColor')) $('fxColor').value = c;
  markSw('swFx', c);
  const zf = sel.size === 1 ? (f.z || 0) : -1;
  $('zas').innerHTML = [0, ...ZIDS()].map((z) =>
    `<button data-z="${z}" style="border-color:${z === zf ? zcol(z) : 'var(--line)'};color:${zcol(z)}">${z ? esc(zshort(z)) : 'Aucune'}</button>`).join('');
}

// ------------------------------------------------------------------ actions
function buildSw(id, onPick) {
  $(id).innerHTML = PRESETS.map((c) => `<button data-c="${c}" style="background:${c}"></button>`).join('');
  $(id).querySelectorAll('button').forEach((b) => (b.onclick = () => onPick(b.dataset.c)));
}

$('bo').onclick = () => { touch('bo'); CTL.bo = !CTL.bo; renderLive(); send(); };
$('go').onclick = () => {
  const on = ST && ST.sending;
  if (on && !confirm('Arrêter l\'émission Art-Net sur le PC ?')) return;
  CTL.send = { on: !on, t: Date.now() }; send(); toast(on ? 'Arrêt demandé' : 'Démarrage demandé');
};
$('master').oninput = (e) => { touch('master'); CTL.master = e.target.value / 100; $('masterV').textContent = e.target.value; send(); };
$('speed').oninput = (e) => { const v = e.target.value / 20; $('speedV').textContent = v.toFixed(2); zset('speed', v); };
$('fade').oninput = (e) => { touch('fade'); CTL.fade = e.target.value / 10; $('fadeV').textContent = CTL.fade ? CTL.fade.toFixed(1) + ' s' : 'aucun'; send(); };
const setLiveColor = (c) => { $('color').value = c; markSw('swLive', c); zset('color', c); };
$('zrow').addEventListener('click', (e) => { const b = e.target.closest('.zchip'); if (!b) return; zEdit = +b.dataset.z; sel = new Set(zoneSet(zEdit)); renderLive(); renderFx(); });
$('bandRow').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; zset('band', b.dataset.b); renderLive(); });
$('tiles').addEventListener('click', (e) => { const b = e.target.closest('.tl'); if (!b) return; zset('mode', b.dataset.m); renderLive(); });
$('color').oninput = (e) => setLiveColor(e.target.value);
buildSw('swLive', setLiveColor);
$('memAll0').onclick = () => { for (let k = 0; k < MEM; k++) { CTL.mem[k] = 0; CTL.memT[k] = Date.now(); touch('mem' + k); } CTL.flash = []; $('mems').querySelectorAll('.mem').forEach((row) => { row.querySelector('input').value = 0; row.querySelector('output').textContent = 0; }); renderMems(); send(); };

// Projecteurs : sélection + couleur / dimmer
$('fx').addEventListener('click', (e) => {
  const it = e.target.closest('.fxi'); if (!it) return;
  const i = +it.dataset.i;
  if (sel.has(i)) sel.delete(i); else sel.add(i);
  renderFx();
});
$('zsel').addEventListener('click', (e) => { const b = e.target.closest('button'); if (!b) return; sel = new Set(zoneSet(+b.dataset.z)); renderFx(); });
$('selbar').addEventListener('click', (e) => { if (e.target.closest('[data-a="none"]')) { sel.clear(); renderFx(); } });
$('sheetX').onclick = () => { sel.clear(); renderFx(); };

function setFx(fn) {
  const t = Date.now();
  for (const i of sel) {
    const f = ST.fx[i]; if (!f) continue;
    const cur = CTL.fx[i] && t - CTL.fx[i].t < 3000 ? CTL.fx[i] : { c: f.c, d: f.d };
    const nx = fn({ c: cur.c, d: cur.d });
    CTL.fx[i] = { c: nx.c, d: nx.d, t: t + i / 1000 };
  }
  renderFx(); send();
}
const setFxColor = (c) => { touch('fxColor'); $('fxColor').value = c; setFx((v) => ({ c, d: v.d })); };
buildSw('swFx', setFxColor);
$('fxColor').oninput = (e) => setFxColor(e.target.value);
$('fxFollow').onclick = () => setFx(() => ({ c: null, d: 100 }));
$('zas').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const z = +b.dataset.z, t = Date.now();
  for (const i of sel) if (ST.fx[i]) {
    const p = CTL.fx[i] && t - CTL.fx[i].t < 3000 ? CTL.fx[i] : ST.fx[i];
    CTL.fx[i] = { c: p.c ?? null, d: p.d ?? 100, z, t: t + i / 1000 };
    ST.fx[i].z = z;
  }
  toast(sel.size + ' projo' + (sel.size > 1 ? 's' : '') + ' → ' + zname(z));
  renderFx(); send();
});
$('fxDim').oninput = (e) => { touch('fxDim'); $('fxDimV').textContent = e.target.value; const d = +e.target.value; setFx((v) => ({ c: v.c, d })); };

// Onglets
document.querySelectorAll('nav button[data-p]').forEach((b) => (b.onclick = () => {
  document.querySelectorAll('nav button[data-p]').forEach((x) => x.classList.toggle('on', x === b));
  document.querySelectorAll('.page').forEach((p) => p.classList.toggle('on', p.id === 'p-' + b.dataset.p));
}));

// ------------------------------------------------------------------ écoute 🎤 (micro → PC en direct, WebRTC)
let mic = null, mpeer = null, mconn = null, wake = null, mretry = 0, lastBeats = -1;
const micSt = (t) => { $('micSt').textContent = t; };
const r3 = (v) => Math.round(v * 1000) / 1000;
function peerClose() {
  if (mconn) try { mconn.close(); } catch {}
  if (mpeer) try { mpeer.destroy(); } catch {}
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
    c.on('open', () => micSt('● Le PC reçoit le son'));
    c.on('close', () => { micSt('Liaison perdue — nouvel essai…'); peerRetry(); });
    c.on('error', peerRetry);
  });
  p.on('error', (e) => {
    micSt(e.type === 'peer-unavailable' ? 'PC introuvable : sur le PC, Écoute → Source « Micro du téléphone »' : '⚠ ' + e.type + ' — nouvel essai…');
    peerRetry();
  });
}
async function micStart() {
  // Contexte audio créé TOUT DE SUITE, pendant l'appui (sinon l'iPhone le laisse en pause)
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = new AC();
  ac.resume().catch(() => {});
  let st;
  try {
    st = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
  } catch (e) {
    try { ac.close(); } catch {}
    micSt('⚠ Micro refusé (' + (e.name || e.message) + '). iPhone : Réglages → Safari → Micro → Autoriser, puis recharge la page.');
    toast('Micro refusé');
    return;
  }
  let heard = 0, frames = 0;
  setTimeout(() => { // diagnostic après 3 s
    if (!mic) return;
    if (!frames) micSt('⚠ L\'analyse ne démarre pas (moteur audio : ' + ac.state + '). Arrête puis relance l\'écoute.');
    else if (!heard) micSt('⚠ Le micro ne capte que du silence : vérifie qu\'aucune autre appli n\'utilise le micro.');
  }, 3000);
  // L'analyse sort ≈ 190 mesures/s : on n'en envoie qu'une toutes les 16 ms (≈ 60/s) en gardant le MAXIMUM
  // de chaque bande entre deux envois (aucune attaque perdue) et la date exacte du dernier coup.
  let acc = null, lastSend = 0, beatAt = 0;
  mic = SoundAnalyzer(st, (f) => {
    frames++;
    if ((f.raw || 0) > 0.002) heard++;
    const now = performance.now();
    if (f.beats !== lastBeats) { lastBeats = f.beats; beatAt = now; const l = $('pLamp'); l.classList.add('on'); setTimeout(() => l.classList.remove('on'), 90); }
    if (!acc) acc = { lvl: 0, sub: 0, bass: 0, mid: 0, high: 0, eq: new Array(f.eq.length).fill(0) };
    for (const k of ['lvl', 'sub', 'bass', 'mid', 'high']) acc[k] = Math.max(acc[k], f[k] || 0);
    f.eq.forEach((x, i) => { acc.eq[i] = Math.max(acc.eq[i], x); });
    if (now - lastSend < 16) return;
    lastSend = now;
    $('pvS').style.width = Math.round(acc.sub * 100) + '%';
    $('pvB').style.width = Math.round(acc.bass * 100) + '%';
    $('pvM').style.width = Math.round(acc.mid * 100) + '%';
    $('pvH').style.width = Math.round(acc.high * 100) + '%';
    // v : niveau, sub, basses, médiums, aigus · q : égaliseur 12 bandes (0–100) · b : coups · h : attaques d'aigus
    // e : énergie (dB) · l : âge du dernier coup en ms (retard d'analyse + attente d'envoi), pour caler le tempo du PC
    if (mconn && mconn.open) try {
      mconn.send({ v: [r3(acc.lvl), r3(acc.sub), r3(acc.bass), r3(acc.mid), r3(acc.high)], q: acc.eq.map((x) => Math.round(x * 100)),
        b: f.beats, h: f.hiN, p: f.bpm, e: Math.round(f.e * 10) / 10, r: r3(f.raw || 0), l: Math.round((f.lat || 0) + now - beatAt) });
    } catch {}
    acc = null;
  }, ac, ST && ST.bands ? { bands: ST.bands, agc: ST.agc } : null);
  try { wake = await navigator.wakeLock.request('screen'); } catch {}
  $('micBtn').classList.add('on'); $('micBtn').textContent = '■ Arrêter l\'écoute';
  micSt('Connexion au PC…');
  peerConnect();
}
function micStop() {
  if (mic) mic.stop();
  mic = null;
  clearTimeout(mretry); mretry = 0;
  peerClose();
  if (wake) try { wake.release(); } catch {}
  wake = null;
  $('micBtn').classList.remove('on'); $('micBtn').textContent = '🎤 Écouter la musique';
  ['pvS', 'pvB', 'pvM', 'pvH'].forEach((id) => { $(id).style.width = '0'; });
  micSt('Écoute arrêtée.');
}
$('micBtn').onclick = () => (mic ? micStop() : micStart());
document.addEventListener('visibilitychange', async () => {
  if (!document.hidden && mic && !wake) try { wake = await navigator.wakeLock.request('screen'); } catch {}
});

// ------------------------------------------------------------------ démarrage
if (code.length !== 16) showPair(); else if (!((scanned || lsGet('agr-mode-fixed')) && chooseVersion())) connect();
