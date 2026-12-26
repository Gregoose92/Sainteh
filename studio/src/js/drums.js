'use strict';
/* ============================================================
   BOÎTE À RYTHME — un clip = UN instrument (kick, clap, charley…), ses pas et son son.
   Moteur repris du Saint Teh : chaque coup est fabriqué à la volée (oscillateurs + bruit filtré).
   Le kick a sa chaîne complète : chute de hauteur, saturation, passe-bas, click, sub 808.
   Les pas utilisent le même format que la basse : g = 0 silence / 1 coup, a = accent (fort).
   ============================================================ */
const DRUMS = [
  ['bd', 'Kick'], ['sd', 'Caisse claire 909'], ['s8', 'Caisse claire 808'], ['cp', 'Clap'],
  ['rs', 'Rimshot'], ['cl', 'Clave'], ['ch', 'Charley fermé'], ['oh', 'Charley ouvert'],
  ['sh', 'Shaker'], ['tb', 'Tambourin'], ['lt', 'Tom bas'], ['mt', 'Tom médium'], ['ht', 'Tom haut'],
  ['cg', 'Conga'], ['cb', 'Cowbell'], ['rd', 'Ride'], ['cr', 'Crash'], ['zp', 'Zap laser'], ['ns', 'Souffle filtré'],
];
const drumName = (id) => (DRUMS.find((d) => d[0] === id) || [0, id])[1];

/* réglages du kick (mêmes courbes que le Saint Teh) */
const kToneHz = (v) => 400 * Math.pow(30, v);
const kDropS = (v) => 0.015 + 0.2 * Math.pow(v, 1.5);
const DRUM_DEF = { lv: 0.8, tu: 0.5, de: 0.5, vol: 0.8, kpunch: 0.3, kdrive: 0.1, kclick: 0.2, ktone: 0.77, kdrop: 0.3, ksub: 0,
  // kick avancé (valeurs neutres = son d'origine)
  khold: 0, kclickTone: 0.5, kbeep: 0, knoise: 0, khp: 0, ksubLen: 0.5, krumble: 0, krumbleTone: 0.3, kwave: 'sine', kdist: 'soft' };
const kHpHz = (v) => 20 * Math.pow(2, v * 4.3);            // coupe-bas 20 → 400 Hz
const kClickHz = (v) => 900 * Math.pow(2, v * 3.2);        // ton du click 900 → 8 400 Hz
const kRumbleHz = (v) => 40 * Math.pow(2, v * 3);          // ton du rumble 40 → 320 Hz
/* courbes de distorsion du kick */
function distCurve(type, drive) {
  const n = 2048, c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = i * 2 / (n - 1) - 1;
    if (type === 'hard') { const k = 1 + drive * 30; c[i] = Math.max(-1, Math.min(1, x * k)) * 0.92; }
    else if (type === 'fold') { const k = 1 + drive * 6; c[i] = Math.sin(x * k * Math.PI / 2); }
    else if (type === 'crush') { const steps = Math.pow(2, 16 - drive * 13); const y = Math.tanh((1 + drive * 8) * x) / Math.tanh(1 + drive * 8); c[i] = Math.round(y * steps) / steps; }
    else { const k = 1 + drive * 28; c[i] = Math.tanh(k * x) / Math.tanh(k); }
  }
  return c;
}
let _lim = null;
function softLimitCurve() {   // linéaire jusqu'à 0,8, puis arrondi vers un plafond de 1 (entrée jusqu'à ±3)
  if (_lim) return _lim; const n = 4096, c = new Float32Array(n);
  for (let i = 0; i < n; i++) { const x = (i * 2 / (n - 1) - 1) * 3, a = Math.abs(x); c[i] = Math.sign(x) * (a <= 0.8 ? a : 0.8 + 0.2 * Math.tanh((a - 0.8) / 0.2)); }
  return (_lim = c);
}
let _rumIR = null;
function rumbleIR(oc) {   // réverbe sombre et longue pour le « rumble » techno
  const sr = oc.sampleRate; if (_rumIR && _rumIR.sampleRate === sr) return _rumIR;
  const n = Math.floor(sr * 1.6), b = new AudioBuffer({ numberOfChannels: 2, length: n, sampleRate: sr });
  for (let ch = 0; ch < 2; ch++) { const d = b.getChannelData(ch); let lp = 0; for (let i = 0; i < n; i++) { lp += 0.08 * ((Math.random() * 2 - 1) - lp); d[i] = lp * 4 * Math.pow(1 - i / n, 1.6); } }
  return (_rumIR = b);
}
const kp = (a) => ({ kpunch: a[0], kdrive: a[1], kclick: a[2], tu: a[4], de: a[5], ktone: a[6], kdrop: a[7], ksub: a[8] });
/* raccourci : K('genre', 'nom', {réglages}) — tout ce qui n'est pas précisé reprend la valeur neutre */
const K = (id, g, n, o) => [id, g, n, o];
const KICKS_EXTRA = [
  K('tk_classic', 'Techno', 'Techno classique', { tu: 0.5, de: 0.5, kpunch: 0.35, kdrop: 0.3, kclick: 0.2, kdrive: 0.15, ktone: 0.75 }),
  K('tk_peak', 'Techno', 'Peak time', { tu: 0.52, de: 0.5, kpunch: 0.5, kdrop: 0.25, kclick: 0.35, kdrive: 0.45, ktone: 0.85, ksub: 0.1 }),
  K('tk_berlin', 'Techno', 'Berlin sombre', { tu: 0.42, de: 0.6, kpunch: 0.3, kdrop: 0.35, kclick: 0.1, kdrive: 0.35, ktone: 0.5, krumble: 0.35, krumbleTone: 0.25 }),
  K('tk_rumble', 'Techno', 'Rumble profond', { tu: 0.45, de: 0.55, kpunch: 0.4, kdrop: 0.3, kdrive: 0.4, ktone: 0.55, krumble: 0.75, krumbleTone: 0.3, khp: 0.05 }),
  K('tk_hypno', 'Techno', 'Hypnotique', { tu: 0.5, de: 0.45, kpunch: 0.25, kdrop: 0.35, kclick: 0.15, kdrive: 0.2, ktone: 0.6, krumble: 0.4 }),
  K('tk_warehouse', 'Techno', 'Warehouse', { tu: 0.46, de: 0.6, kpunch: 0.45, kdrop: 0.3, kdrive: 0.5, ktone: 0.65, krumble: 0.5, khold: 0.2 }),
  K('tk_indus', 'Techno', 'Industriel', { tu: 0.48, de: 0.5, kpunch: 0.55, kdrop: 0.25, kclick: 0.5, kdrive: 0.75, kdist: 'hard', ktone: 0.7, knoise: 0.3 }),
  K('ht_schranz', 'Hard techno', 'Schranz', { tu: 0.55, de: 0.45, kpunch: 0.6, kdrop: 0.2, kclick: 0.6, kdrive: 0.9, kdist: 'hard', ktone: 0.9, knoise: 0.4, khp: 0.15 }),
  K('ht_distorted', 'Hard techno', 'Distordu', { tu: 0.5, de: 0.5, kpunch: 0.55, kdrop: 0.25, kclick: 0.4, kdrive: 0.85, kdist: 'fold', ktone: 0.8, krumble: 0.3 }),
  K('ht_groove', 'Hard techno', 'Hardgroove', { tu: 0.52, de: 0.4, kpunch: 0.45, kdrop: 0.22, kclick: 0.45, kdrive: 0.6, ktone: 0.8 }),
  K('ht_rave', 'Hard techno', 'Rave 90s', { tu: 0.55, de: 0.55, kpunch: 0.6, kdrop: 0.3, kclick: 0.3, kdrive: 0.7, kdist: 'hard', ktone: 0.7, kwave: 'triangle' }),
  K('hs_deep', 'House', 'Deep house', { tu: 0.45, de: 0.6, kpunch: 0.2, kdrop: 0.4, kclick: 0.05, kdrive: 0, ktone: 0.5, ksub: 0.15, khold: 0.15 }),
  K('hs_tech', 'House', 'Tech house', { tu: 0.5, de: 0.45, kpunch: 0.35, kdrop: 0.25, kclick: 0.35, kclickTone: 0.7, kdrive: 0.2, ktone: 0.8, khp: 0.05 }),
  K('hs_909', 'House', '909', { tu: 0.55, de: 0.5, kpunch: 0.5, kdrop: 0.22, kclick: 0.25, kbeep: 0.45, kdrive: 0.2, ktone: 0.85, kwave: 'triangle' }),
  K('hs_disco', 'House', 'Disco', { tu: 0.58, de: 0.35, kpunch: 0.25, kdrop: 0.2, kclick: 0.2, kdrive: 0.1, ktone: 0.9, kwave: 'triangle' }),
  K('hs_garage', 'House', 'UK garage', { tu: 0.55, de: 0.4, kpunch: 0.4, kdrop: 0.2, kclick: 0.3, kbeep: 0.3, kdrive: 0.15, ktone: 0.85 }),
  K('hs_lofi', 'House', 'House lo-fi', { tu: 0.48, de: 0.5, kpunch: 0.3, kdrop: 0.3, kclick: 0.1, kdrive: 0.3, kdist: 'crush', ktone: 0.45 }),
  K('hc_gabber', 'Hardcore', 'Gabber', { tu: 0.55, de: 0.6, kpunch: 0.8, kdrop: 0.35, kclick: 0.6, kdrive: 1, kdist: 'hard', ktone: 0.85, knoise: 0.3 }),
  K('hc_hardstyle', 'Hardcore', 'Hardstyle', { tu: 0.5, de: 0.7, kpunch: 0.85, kdrop: 0.45, kclick: 0.5, kdrive: 0.9, kdist: 'fold', ktone: 0.75, khold: 0.35, knoise: 0.4 }),
  K('hc_rawstyle', 'Hardcore', 'Rawstyle (tok)', { tu: 0.52, de: 0.55, kpunch: 0.7, kdrop: 0.3, kclick: 0.8, kclickTone: 0.3, kdrive: 0.95, kdist: 'fold', knoise: 0.7, ktone: 0.7 }),
  K('hc_frenchcore', 'Hardcore', 'Frenchcore', { tu: 0.6, de: 0.45, kpunch: 0.9, kdrop: 0.25, kclick: 0.7, kdrive: 1, kdist: 'hard', ktone: 0.9, knoise: 0.5, khp: 0.1 }),
  K('hc_terror', 'Hardcore', 'Terror', { tu: 0.62, de: 0.35, kpunch: 0.9, kdrop: 0.15, kclick: 0.7, kdrive: 1, kdist: 'crush', ktone: 0.95, khp: 0.2 }),
  K('hh_808long', 'Hip-hop / Trap', '808 long', { tu: 0.38, de: 0.9, kpunch: 0.15, kdrop: 0.5, kclick: 0.05, kdrive: 0.1, ktone: 0.55, ksub: 0.8, ksubLen: 0.9, khold: 0.1 }),
  K('hh_808punch', 'Hip-hop / Trap', '808 punchy', { tu: 0.42, de: 0.7, kpunch: 0.3, kdrop: 0.35, kclick: 0.25, kdrive: 0.35, ktone: 0.6, ksub: 0.6, ksubLen: 0.6 }),
  K('hh_trap', 'Hip-hop / Trap', 'Trap distordu', { tu: 0.4, de: 0.9, kpunch: 0.25, kdrop: 0.55, kclick: 0.15, kdrive: 0.6, ktone: 0.6, ksub: 1, ksubLen: 1 }),
  K('hh_drill', 'Hip-hop / Trap', 'Drill', { tu: 0.36, de: 1, kpunch: 0.2, kdrop: 0.7, kclick: 0.1, kdrive: 0.5, ktone: 0.55, ksub: 0.9, ksubLen: 1 }),
  K('hh_boombap', 'Hip-hop / Trap', 'Boom bap', { tu: 0.5, de: 0.45, kpunch: 0.3, kdrop: 0.25, kclick: 0.4, kclickTone: 0.4, knoise: 0.25, kdrive: 0.3, kdist: 'crush', ktone: 0.55 }),
  K('hh_lofi', 'Hip-hop / Trap', 'Lo-fi', { tu: 0.46, de: 0.5, kpunch: 0.2, kdrop: 0.3, kclick: 0.2, kdrive: 0.4, kdist: 'crush', ktone: 0.35 }),
  K('db_tight', 'Drum and bass', 'DnB serré', { tu: 0.58, de: 0.35, kpunch: 0.55, kdrop: 0.2, kclick: 0.5, kclickTone: 0.7, kdrive: 0.25, ktone: 0.9, khp: 0.08 }),
  K('db_roller', 'Drum and bass', 'Roller', { tu: 0.5, de: 0.5, kpunch: 0.45, kdrop: 0.25, kclick: 0.35, kdrive: 0.35, ktone: 0.8, ksub: 0.2 }),
  K('db_neuro', 'Drum and bass', 'Neurofunk', { tu: 0.55, de: 0.4, kpunch: 0.6, kdrop: 0.2, kclick: 0.55, kdrive: 0.7, kdist: 'fold', ktone: 0.85 }),
  K('br_breaks', 'Drum and bass', 'Breakbeat', { tu: 0.52, de: 0.4, kpunch: 0.35, kdrop: 0.25, kclick: 0.45, knoise: 0.3, kdrive: 0.3, kdist: 'crush', ktone: 0.6 }),
  K('mn_click', 'Minimal', 'Click minimal', { tu: 0.55, de: 0.25, kpunch: 0.3, kdrop: 0.15, kclick: 0.5, kclickTone: 0.8, kdrive: 0.05, ktone: 0.85, khp: 0.15 }),
  K('mn_micro', 'Minimal', 'Micro', { tu: 0.6, de: 0.2, kpunch: 0.2, kdrop: 0.12, kclick: 0.35, kdrive: 0, ktone: 0.9, khp: 0.2, kwave: 'triangle' }),
  K('mn_dub', 'Minimal', 'Dub techno', { tu: 0.45, de: 0.55, kpunch: 0.2, kdrop: 0.35, kclick: 0.05, kdrive: 0.1, ktone: 0.4, krumble: 0.6, krumbleTone: 0.2 }),
  K('tr_psy', 'Trance / Psy', 'Psytrance', { tu: 0.56, de: 0.3, kpunch: 0.55, kdrop: 0.18, kclick: 0.45, kclickTone: 0.75, kdrive: 0.3, ktone: 0.9, khp: 0.1 }),
  K('tr_prog', 'Trance / Psy', 'Progressive', { tu: 0.5, de: 0.5, kpunch: 0.4, kdrop: 0.28, kclick: 0.3, kdrive: 0.25, ktone: 0.8, ksub: 0.1 }),
  K('tr_uplift', 'Trance / Psy', 'Uplifting', { tu: 0.53, de: 0.55, kpunch: 0.5, kdrop: 0.3, kclick: 0.35, kbeep: 0.2, kdrive: 0.35, ktone: 0.85 }),
  K('el_808', 'Electro', 'Electro 808 court', { tu: 0.5, de: 0.45, kpunch: 0.25, kdrop: 0.3, kclick: 0.1, kdrive: 0.15, ktone: 0.6, ksub: 0.3, ksubLen: 0.3 }),
  K('el_miami', 'Electro', 'Miami bass', { tu: 0.4, de: 0.8, kpunch: 0.2, kdrop: 0.45, kdrive: 0.2, ktone: 0.5, ksub: 0.7, ksubLen: 0.8 }),
  K('el_robot', 'Electro', 'Électro robot', { tu: 0.5, de: 0.4, kpunch: 0.6, kdrop: 0.2, kclick: 0.3, kbeep: 0.4, kdrive: 0.5, kdist: 'crush', ktone: 0.8, kwave: 'square' }),
  K('rk_acoustic', 'Pop / Rock', 'Acoustique', { tu: 0.58, de: 0.35, kpunch: 0.3, kdrop: 0.15, kclick: 0.5, kclickTone: 0.45, knoise: 0.35, kdrive: 0.1, ktone: 0.7 }),
  K('rk_punchy', 'Pop / Rock', 'Rock punchy', { tu: 0.55, de: 0.4, kpunch: 0.4, kdrop: 0.2, kclick: 0.55, kclickTone: 0.6, knoise: 0.25, kdrive: 0.3, ktone: 0.8 }),
  K('rk_metal', 'Pop / Rock', 'Metal (clic)', { tu: 0.6, de: 0.3, kpunch: 0.45, kdrop: 0.15, kclick: 0.9, kclickTone: 0.85, kdrive: 0.2, ktone: 0.95, khp: 0.1 }),
  K('pp_pop', 'Pop / Rock', 'Pop moderne', { tu: 0.5, de: 0.5, kpunch: 0.4, kdrop: 0.25, kclick: 0.3, kdrive: 0.25, ktone: 0.8, ksub: 0.25 }),
  K('fx_zap', 'Effets', 'Zap', { tu: 0.5, de: 0.5, kpunch: 1, kdrop: 0.9, kclick: 0, kdrive: 0.2, ktone: 0.7 }),
  K('fx_laser', 'Effets', 'Laser', { tu: 0.7, de: 0.35, kpunch: 1, kdrop: 0.7, kwave: 'square', kdrive: 0.3, ktone: 0.9 }),
  K('fx_boom', 'Effets', 'Boom cinéma', { tu: 0.35, de: 1, kpunch: 0.4, kdrop: 0.6, kdrive: 0.3, ktone: 0.4, ksub: 0.8, ksubLen: 1, krumble: 0.8, krumbleTone: 0.2, khold: 0.3 }),
  K('fx_tom', 'Effets', 'Kick tom', { tu: 0.7, de: 0.4, kpunch: 0.2, kdrop: 0.3, kclick: 0.1, kwave: 'triangle', ktone: 0.8 }),
];
/* les 13 kicks du Saint Teh */
const KPRESETS_ST = [
  ['classic', 'Kick', 'Classique', kp([0.3, 0.1, 0.2, 0.3, 0.5, 0.5, 0.77, 0.3, 0])],
  ['hard', 'Kick', 'Dur', kp([0.5, 0.5, 0.4, 0.45, 0.45, 0.6, 0.7, 0.25, 0])],
  ['acid', 'Kick', 'Acid', kp([0.8, 0.9, 0.6, 0.6, 0.5, 0.85, 0.8, 0.35, 0])],
  ['dark', 'Techno', 'Sombre', kp([0.35, 0.4, 0.2, 0.5, 0.42, 0.75, 0.5, 0.3, 0.4])],
  ['minimal', 'Techno', 'Minimal', kp([0.35, 0.05, 0.35, 0.2, 0.55, 0.3, 0.75, 0.15, 0])],
  ['deep', 'House', 'Deep', kp([0.25, 0, 0.05, 0.35, 0.45, 0.55, 0.55, 0.35, 0.15])],
  ['gabber', 'Hardcore', 'Gabber', kp([0.9, 0.85, 0.7, 0.5, 0.55, 0.35, 0.85, 0.4, 0])],
  ['k808', 'Hip-hop', '808', kp([0.15, 0.05, 0.05, 0.3, 0.45, 0.9, 0.6, 0.55, 0.7])],
  ['trap', 'Hip-hop', 'Trap', kp([0.2, 0.3, 0.1, 0.2, 0.4, 1, 0.55, 0.6, 1])],
  ['dnb', 'Bass music', 'Drum and bass', kp([0.55, 0.25, 0.5, 0.35, 0.55, 0.4, 0.85, 0.2, 0.1])],
  ['dubstep', 'Bass music', 'Dubstep', kp([0.6, 0.45, 0.45, 0.55, 0.45, 0.6, 0.7, 0.3, 0.35])],
  ['zap', 'Effets', 'Zap', kp([1, 0.2, 0, 0.3, 0.5, 0.5, 0.7, 0.9, 0.2])],
  ['rock', 'Rock', 'Rock', kp([0.45, 0.1, 0.6, 0, 0.6, 0.35, 0.9, 0.1, 0])],
].map(([id, , n, o]) => [id, 'Saint Teh (téléphone)', n, o]);
const KPRESETS = [...KICKS_EXTRA, ...KPRESETS_ST];   // ~60 kicks, rangés par genre

function noiseOf(oc) {
  const sr = oc.sampleRate;
  if (!_noise || _noise.sampleRate !== sr) { _noise = new AudioBuffer({ numberOfChannels: 1, length: sr * 2, sampleRate: sr }); const d = _noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }
  return _noise;
}

/* une voix de percussion : hit(t, vel) fabrique un coup à l'instant t */
function drumVoice(oc, synth, bpm, dest, inst = 'bd') {
  const P = { ...DRUM_DEF, ...synth };
  const out = oc.createGain(); out.gain.value = P.vol;
  if (inst === 'bd') { const pre = oc.createGain(), lim = oc.createWaveShaper(); pre.gain.value = 1 / 3; lim.curve = softLimitCurve(); lim.oversample = '2x'; out.connect(pre); pre.connect(lim); lim.connect(dest); }   // limiteur doux du kick
  else out.connect(dest);
  // chaîne du kick : distorsion (4 types) → coupe-bas → passe-bas → sortie, + envoi « rumble » (réverbe sombre filtrée)
  const kin = oc.createGain(), shp = oc.createWaveShaper(), khp = oc.createBiquadFilter(), klp = oc.createBiquadFilter();
  shp.oversample = '4x'; shp.curve = distCurve(P.kdist, P.kdrive);
  khp.type = 'highpass'; khp.frequency.value = kHpHz(P.khp); khp.Q.value = 0.7;
  klp.type = 'lowpass'; klp.frequency.value = kToneHz(P.ktone);
  kin.connect(shp); shp.connect(khp); khp.connect(klp); klp.connect(out);
  if (inst === 'bd') kin.gain.value = 1 / (1 + P.ksub * 0.6 + P.knoise * 0.4);
  if (inst === 'bd' && P.krumble > 0.001) {
    const cv = oc.createConvolver(), rlp = oc.createBiquadFilter(), rg = oc.createGain(), rdr = oc.createWaveShaper();
    cv.buffer = rumbleIR(oc); rlp.type = 'lowpass'; rlp.frequency.value = kRumbleHz(P.krumbleTone); rlp.Q.value = 1.2;
    rdr.curve = distCurve('soft', 0.3); rg.gain.value = P.krumble * 0.55;
    klp.connect(cv); cv.connect(rlp); rlp.connect(rdr); rdr.connect(rg); rg.connect(out);
  }
  let ohG = null, kLast = null;
  function hit(t, vel = 1) {
    const lv = P.lv * vel, tu = Math.pow(2, P.tu - 0.5), de = 0.4 + P.de * 1.2;
    if (lv < 0.002) return;
    const nodes = [];
    const G = () => { const x = oc.createGain(); x.connect(out); nodes.push(x); return x; };
    const O = (type, f0, f1, ft, dur) => { const x = oc.createOscillator(); x.type = type; x.frequency.setValueAtTime(f0, t); if (f1) x.frequency.exponentialRampToValueAtTime(f1, t + ft); x.start(t); x.stop(t + dur + 0.05); return x; };
    const N = (dur) => { const x = oc.createBufferSource(); x.buffer = noiseOf(oc); x.loop = true; x.start(t, Math.random()); x.stop(t + dur + 0.05); return x; };
    const F = (type, fr, q) => { const x = oc.createBiquadFilter(); x.type = type; x.frequency.value = fr; if (q) x.Q.value = q; return x; };
    const E = (x, pk, dc) => { pk = Math.max(pk, 0.0002); x.gain.setValueAtTime(pk, t); x.gain.exponentialRampToValueAtTime(0.0001, t + dc); };
    let g, g2, f, dec;
    switch (inst) {
      case 'bd': {
        // corps : oscillateur à chute de hauteur (punch / chute), tenue puis décroissance
        const pu = P.kpunch, fb = 50 * tu, kd = 0.4 * de * (1 + P.ksub * 1.5), hold = P.khold * 0.18;
        if (kLast) { try { if (kLast.gain.cancelAndHoldAtTime) kLast.gain.cancelAndHoldAtTime(t); else kLast.gain.cancelScheduledValues(t); kLast.gain.setTargetAtTime(0, t, 0.003); } catch (_) {} }
        g = oc.createGain(); g.connect(kin); nodes.push(g);
        g.gain.setValueAtTime(Math.max(lv, 0.0002), t); g.gain.setValueAtTime(Math.max(lv, 0.0002), t + hold); g.gain.exponentialRampToValueAtTime(0.0001, t + hold + kd);
        const wave = ['sine', 'triangle', 'square'].includes(P.kwave) ? P.kwave : 'sine';
        O(wave, fb * (1 + pu * pu * 14), fb, kDropS(P.kdrop) + 0.03 * pu, hold + kd).connect(g); kLast = g;
        // sub 808 : sa propre longueur
        if (P.ksub > 0) {
          const sl = (hold + kd) * (0.5 + P.ksubLen * 2.5), gs = oc.createGain(); gs.connect(kin); nodes.push(gs);
          gs.gain.setValueAtTime(lv * P.ksub * 0.55, t); gs.gain.setValueAtTime(lv * P.ksub * 0.55, t + hold); gs.gain.exponentialRampToValueAtTime(0.0001, t + hold + sl);
          O('sine', fb * 1.5, fb, 0.04, hold + sl).connect(gs);
        }
        // grain : bruit filtré dans le corps (passe par la disto → « tok » hardstyle, kick acoustique)
        if (P.knoise > 0) { const gn = oc.createGain(); gn.connect(kin); nodes.push(gn); E(gn, lv * P.knoise * 0.6, 0.05 + kd * 0.25); f = F('bandpass', 350 * tu, 0.9); N(0.05 + kd * 0.25).connect(f); f.connect(gn); }
        // click : bruit aigu très court, hors filtres (garde son mordant)
        if (P.kclick > 0) { g2 = oc.createGain(); g2.connect(out); nodes.push(g2); E(g2, lv * P.kclick * 0.5, 0.012); f = F('highpass', kClickHz(P.kclickTone)); N(0.012).connect(f); f.connect(g2); }
        // beep : petite attaque tonale façon 909
        if (P.kbeep > 0) { const gb = oc.createGain(); gb.connect(out); nodes.push(gb); E(gb, lv * P.kbeep * 0.25, 0.007); O('square', 1700 * tu, 900 * tu, 0.006, 0.008).connect(gb); }
        break;
      }
      case 'sd': g = G(); E(g, lv * 0.55, 0.13 * de); O('triangle', 210 * tu, 150 * tu, 0.05, 0.13 * de).connect(g);
        g2 = G(); E(g2, lv * 0.6, 0.2 * de); f = F('highpass', 1400); N(0.2 * de).connect(f); f.connect(g2); break;
      case 's8': g = G(); E(g, lv * 0.6, 0.16 * de); O('sine', 180 * tu, 0, 0, 0.16 * de).connect(g); O('sine', 330 * tu, 0, 0, 0.16 * de).connect(g);
        g2 = G(); E(g2, lv * 0.45, 0.14 * de); f = F('highpass', 2500); N(0.14 * de).connect(f); f.connect(g2); break;
      case 'cp': g = G(); f = F('bandpass', 1150 * tu, 1.3); N(0.05 + 0.25 * de).connect(f); f.connect(g);
        for (let b = 0; b < 3; b++) { g.gain.setValueAtTime(lv * 0.8, t + b * 0.011); g.gain.exponentialRampToValueAtTime(Math.max(lv * 0.12, 0.0002), t + b * 0.011 + 0.009); }
        g.gain.setValueAtTime(lv * 0.8, t + 0.033); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.033 + 0.22 * de); break;
      case 'rs': g = G(); E(g, lv * 0.3, 0.035 * de); f = F('bandpass', 1700 * tu, 1.5); O('square', 1680 * tu, 0, 0, 0.035 * de).connect(f); O('triangle', 470 * tu, 0, 0, 0.035 * de).connect(f); f.connect(g); break;
      case 'cl': g = G(); E(g, lv * 0.5, 0.04 * de); O('sine', 2500 * tu, 0, 0, 0.04 * de).connect(g); break;
      case 'lt': g = G(); E(g, lv * 0.85, 0.32 * de); O('sine', 125 * tu, 82 * tu, 0.12, 0.32 * de).connect(g); break;
      case 'mt': g = G(); E(g, lv * 0.8, 0.28 * de); O('sine', 165 * tu, 112 * tu, 0.11, 0.28 * de).connect(g); break;
      case 'ht': g = G(); E(g, lv * 0.8, 0.24 * de); O('sine', 215 * tu, 150 * tu, 0.1, 0.24 * de).connect(g); break;
      case 'cg': g = G(); E(g, lv * 0.7, 0.16 * de); O('sine', 330 * tu, 250 * tu, 0.03, 0.16 * de).connect(g); break;
      case 'cb': g = G(); E(g, lv * 0.3, 0.25 * de); f = F('bandpass', 800 * tu, 3); O('square', 540 * tu, 0, 0, 0.25 * de).connect(f); O('square', 800 * tu, 0, 0, 0.25 * de).connect(f); f.connect(g); break;
      case 'rd': dec = 0.9 * de; g = G(); E(g, lv * 0.07, dec); f = F('highpass', 4000 * tu); [263, 400, 421, 474, 587, 845].forEach((fr) => O('square', fr * 4.2 * tu, 0, 0, dec).connect(f)); f.connect(g); break;
      case 'cr': dec = 1.4 * de; g = G(); E(g, lv * 0.2, dec); f = F('highpass', 4500 * tu); N(dec).connect(f); [400, 587, 845].forEach((fr) => O('square', fr * 5.1 * tu, 0, 0, dec * 0.6).connect(f)); f.connect(g); break;
      case 'sh': dec = 0.09 * de; g = G(); g.gain.setValueAtTime(0.0002, t); g.gain.linearRampToValueAtTime(lv * 0.35, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.02 + dec);
        f = F('highpass', 5000 * tu); N(dec + 0.03).connect(f); f.connect(g); break;
      case 'tb': dec = 0.12 * de; g = G(); E(g, lv * 0.2, dec); f = F('bandpass', 8500 * tu, 2); N(dec).connect(f); O('square', 6200 * tu, 0, 0, dec).connect(f); O('square', 9100 * tu, 0, 0, dec).connect(f); f.connect(g); break;
      case 'zp': g = G(); E(g, lv * 0.5, 0.12 * de); O('sawtooth', 3500 * tu, 90 * tu, 0.1 * de, 0.12 * de).connect(g); break;
      case 'ns': dec = 0.3 * de; g = G(); E(g, lv * 0.4, dec); f = F('lowpass', 9000 * tu); f.frequency.setValueAtTime(9000 * tu, t); f.frequency.exponentialRampToValueAtTime(400, t + dec); N(dec).connect(f); f.connect(g); break;
      default: {   // charleys : un charley fermé coupe le charley ouvert en cours
        if (ohG) { try { if (ohG.gain.cancelAndHoldAtTime) ohG.gain.cancelAndHoldAtTime(t); else ohG.gain.cancelScheduledValues(t); ohG.gain.setTargetAtTime(0, t, 0.004); } catch (_) {} ohG = null; }
        dec = (inst === 'oh' ? 0.34 : 0.05) * de; g = G(); E(g, lv * 0.42, dec); f = F('highpass', 7200 * tu); N(dec).connect(f); f.connect(g); if (inst === 'oh') ohG = g;
      }
    }
    if (oc.currentTime !== undefined && dest.context === oc) setTimeout(() => nodes.forEach((x) => { try { x.disconnect(); } catch (_) {} }), (t - oc.currentTime + 4) * 1000);
  }
  return {
    gate: false,
    on(st, t) { hit(t, st && st.a ? 1 : 0.62); },
    off() {},
    start() {}, stop() {},
    dispose() { setTimeout(() => { try { out.disconnect(); } catch (_) {} }, 2500); },
  };
}

async function renderDrum(pat, synth, totalSteps, bpm, sr = 44100, inst = 'bd') {
  const dur = 60 / bpm / 4, len = totalSteps * dur, tail = 2;
  const oc = new OfflineAudioContext(2, Math.ceil((len + tail) * sr), sr);
  const v = drumVoice(oc, synth, bpm, oc.destination, inst);
  const L = pat.length;
  for (let i = 0; i < totalSteps; i++) { const st = pat[i % L]; if (st.g) v.on(st, i * dur); }
  return await oc.startRendering();
}
