// ArtNetGen — analyse du son (micro / son du PC). Même code dans la télécommande téléphone.
'use strict';
/**
 * Chaîne d'analyse (analyse → conditionnement → sortie), réglée au banc de mesure (sons purs + morceau test) :
 *  1. Bandes Sub / Basses / Médiums / Aigus : BANC DE FILTRES sur le fil audio dédié (24 dB/octave,
 *     limites exactes), énergie toutes les ≈ 5 ms. (Repli FFT si le navigateur n'a pas d'AudioWorklet.)
 *  2. Chaque bande sur sa propre échelle : plancher = bruit de fond (suivi par le bas, remonte lentement),
 *     plafond = pics récents (redescend lentement) → 0 = rien dans la bande, 1 = aussi fort que ses derniers pics.
 *     La vitesse de ces suivis = le « gain automatique » (lent / normal / rapide).
 *  3. Porte de silence sur le niveau ABSOLU (sous ≈ −62 dBFS → 0) : un son tenu n'est plus coupé.
 *  4. Attaques (toutes les 5 ms) : kick = montée brusque de Sub+Basses ; charley = montée brusque des Aigus.
 *     BPM = intervalles entre kicks (médiane, affinée par la moyenne des intervalles proches).
 *  5. Égaliseur 12 bandes (FFT 2048 points) et énergie brute (dB) pour la détection break / drop côté PC.
 * Chaque mesure porte `lat` (ms) : retard propre à l'analyse, que le PC retire pour caler la grille tempo.
 *
 * acReady : contexte audio créé AU MOMENT du clic (obligatoire sur iPhone).
 * Le graphe est relié à la sortie via un volume à 0 (sinon Safari ne le fait pas tourner) : on n'entend rien.
 */
function SoundAnalyzer(stream, onFrame, acReady, cfg) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const ac = acReady || new AC();
  if (ac.state !== 'running') ac.resume().catch(() => {});
  const src = ac.createMediaStreamSource(stream);
  const mute = ac.createGain();
  mute.gain.value = 0;
  mute.connect(ac.destination);
  const SR = ac.sampleRate, hz = SR / 2048;
  let stopped = false, mode = 'analyser';

  // ---------------------------------------------------------------- réglages
  const P = { agc: 0.02 };
  const BANDS = { s: [20, 55], b: [55, 160], m: [300, 2500], h: [3500, 12000] };
  const applyCfg = (c) => {
    if (!c) return;
    const nb = c.bands || c;
    for (const k of ['s', 'b', 'm', 'h']) if (Array.isArray(nb[k])) BANDS[k] = [nb[k][0], nb[k][1]];
    if (c.agc) P.agc = c.agc;
  };
  applyCfg(cfg);
  const toDb = (p) => 10 * Math.log10(p + 1e-14);
  const K = ['s', 'b', 'm', 'h'];

  // ---------------------------------------------------------------- états
  const sc = () => P.agc / 0.02;                         // vitesse relative du gain automatique
  const mkN = () => ({ floor: null, peak: null });
  /** Échelle auto : plancher (remonte ≈ 0,6 dB/s) / plafond (redescend ≈ 2 dB/s), écart mini 18 dB. */
  const normFP = (s, db, dt) => {
    if (s.floor === null) { s.floor = db; s.peak = db + 18; }
    s.floor = db < s.floor ? db : s.floor + 0.6 * sc() * dt;
    s.peak = db > s.peak ? db : s.peak - 2 * sc() * dt;
    if (s.peak < s.floor + 18) s.peak = s.floor + 18;
    return Math.min(1, Math.max(0, (db - s.floor - 4) / (s.peak - s.floor - 4)));
  };
  const NB = { s: mkN(), b: mkN(), m: mkN(), h: mkN() }, LVL = mkN();
  const KN = mkN(), HN = mkN();                          // échelles dédiées aux attaques (kick, charley)
  const ENV = { s: 0, b: 0, m: 0, h: 0 };
  const EQN = 12, EQE = Array.from({ length: EQN + 1 }, (_, i) => 40 * Math.pow(14000 / 40, i / EQN));
  const EQS = Array.from({ length: EQN }, mkN), EQV = new Array(EQN).fill(0);
  const histK = [], histH = [];                          // énergies récentes (dB) pour les attaques
  // Lissage d'énergie par bande : une mesure de 5 ms est plus courte qu'une période de basse (18 ms à 55 Hz),
  // sans lissage l'énergie « ondule » et ressemble à des attaques. Plus long dans les graves.
  const TAU = [0.025, 0.02, 0.01, 0.006], PS = [0, 0, 0, 0];
  let EP = 0;                                            // énergie globale lissée (≈ 100 ms) pour break / drop
  // Présence : une bande à plus de 40 dB sous la bande la plus forte est « muette » (sinon l'échelle auto
  // gonfle le simple bruit de fond). Référence = maximum tenu, qui redescend de 20 dB/s.
  let MX = -140, MXE = -140;
  const pres = (db, ref) => Math.min(1, Math.max(0, (db - ref + 55) / 15));   // −55 dB → 0 · −40 dB → 1
  let lastBeat = -1e9, beats = 0, bpm = 0, lastHi = -1e9, hiN = 0, lastT = null, latMs = 6;
  let hiCand = null, kickNear = false;                   // attaque d'aigu en attente de confirmation (15 ms)
  const iv = [];

  /** Une mesure : pw = énergie des 4 bandes, rms = niveau global, now = ms, spec = spectre FFT (facultatif). */
  function frame(pw, rms, now, spec) {
    if (stopped) return;
    const dt = lastT === null ? 0.005 : Math.min(0.2, Math.max(0.001, (now - lastT) / 1000));
    lastT = now;
    const dbR = toDb(rms * rms);
    EP += (rms * rms - EP) * (1 - Math.exp(-dt / 0.1));
    const gate = Math.min(1, Math.max(0, (dbR + 62) / 12));   // −62 dBFS → 0 · −50 dBFS → 1
    const lvl = normFP(LVL, dbR, dt) * gate;
    const rel = Math.exp(-dt / 0.05);                          // retombée courte (50 ms) ; le lissage réglable est côté PC
    const out = { lvl };
    const NAMES = { s: 'sub', b: 'bass', m: 'mid', h: 'high' };
    for (let i = 0; i < 4; i++) PS[i] += (pw[i] - PS[i]) * (1 - Math.exp(-dt / TAU[i]));
    const dbs = PS.map(toDb);
    MX = Math.max(Math.max(...dbs, dbR), MX - 20 * dt);     // réf = bande la plus forte ou niveau global
    for (let i = 0; i < 4; i++) {
      const k = K[i], v = normFP(NB[k], dbs[i], dt) * gate * pres(dbs[i], MX);
      ENV[k] = Math.max(v, ENV[k] * rel);
      out[NAMES[k]] = ENV[k];
    }
    if (spec) {
      const eqDb = [];
      for (let k = 0; k < EQN; k++) {
        let p = 0;
        const a = Math.max(1, Math.round(EQE[k] / hz)), b = Math.min(spec.length - 1, Math.max(a, Math.round(EQE[k + 1] / hz) - 1));
        for (let j = a; j <= b; j++) p += spec[j];
        eqDb.push(toDb(p));
      }
      MXE = Math.max(Math.max(...eqDb), MXE - 20 * 1024 / SR);
      for (let k = 0; k < EQN; k++) EQV[k] = normFP(EQS[k], eqDb[k], 1024 / SR) * gate * pres(eqDb[k], MXE);
    }

    // ---- attaques : montée brusque par rapport au minimum des ≈ 20 ms précédentes
    const dbK = toDb(PS[0] + PS[1]), dbH = toDb(PS[3]);
    histK.push(dbK); histH.push(dbH);
    const win = Math.max(2, Math.round(0.04 / dt));        // fenêtre de référence ≈ 40 ms
    while (histK.length > win + 1) histK.shift();
    while (histH.length > win + 1) histH.shift();
    const riseK = dbK - Math.min(...histK.slice(0, -1)), riseH = dbH - Math.min(...histH.slice(0, -1));
    // Le niveau atteint doit être proche des PICS récents de la bande : une note de basse (plus faible que le kick)
    // ou la retombée bruitée d'une charley ne déclenchent plus.
    const kLvl = normFP(KN, dbK, dt), hLvl = normFP(HN, dbH, dt);
    if (riseK > 6 && kLvl > 0.85 && gate > 0.5 && now - lastBeat > 250) {
      if (now - lastBeat < 1500) { iv.push(now - lastBeat); if (iv.length > 16) iv.shift(); }
      lastBeat = now; beats++;
      if (iv.length >= 4) {
        const s = [...iv].sort((a, b) => a - b), med = s[s.length >> 1];
        const near = iv.filter((x) => Math.abs(x - med) < med * 0.06);  // affine : moyenne des intervalles proches
        let b = 60000 / (near.reduce((a, x) => a + x, 0) / near.length);
        while (b < 70) b *= 2;
        while (b > 190) b /= 2;
        bpm = Math.round(b * 10) / 10;
      }
    }
    // Charley / cymbale : attaque d'aigus SANS montée des graves dans les 15 ms (sinon c'est le « clic » d'un kick)
    if (hiCand !== null) {
      if (riseK > 4) kickNear = true;
      if (now - hiCand >= 15) { if (!kickNear) { lastHi = hiCand; hiN++; } hiCand = null; }
    }
    if (hiCand === null && riseH > 10 && hLvl > 0.6 && gate > 0.5 && now - lastHi > 75) { hiCand = now; kickNear = riseK > 4; }

    if (ac.state !== 'running') ac.resume().catch(() => {});
    onFrame({ ...out, eq: EQV.slice(), beats, hiN, bpm, e: toDb(EP), raw: rms, lat: latMs, mode, state: ac.state });
  }

  // ---------------------------------------------------------------- source A : AnalyserNode (repli, ≈ 30 mesures/s)
  const an = ac.createAnalyser();
  an.fftSize = 2048; an.smoothingTimeConstant = 0; an.minDecibels = -120; an.maxDecibels = -10;
  src.connect(an); an.connect(mute);
  const fd = new Float32Array(an.frequencyBinCount), td = new Float32Array(an.fftSize), pwr = new Float32Array(an.frequencyBinCount);
  const bp = (lo, hi) => { let p = 0; const a = Math.max(1, Math.round(lo / hz)), b = Math.min(pwr.length - 1, Math.max(a, Math.round(hi / hz) - 1)); for (let i = a; i <= b; i++) p += pwr[i]; return p; };
  let timer = setInterval(() => {
    an.getFloatFrequencyData(fd);
    an.getFloatTimeDomainData(td);
    let r = 0;
    for (let i = 0; i < td.length; i++) r += td[i] * td[i];
    for (let i = 0; i < fd.length; i++) pwr[i] = fd[i] > -200 ? Math.pow(10, fd[i] / 10) : 0;
    latMs = 30;
    frame(K.map((k) => bp(...BANDS[k])), Math.sqrt(r / td.length), performance.now(), pwr);
  }, 33);

  // ---------------------------------------------------------------- source B : AudioWorklet (banc de filtres + FFT)
  let node = null;
  if (ac.audioWorklet && typeof AudioWorkletNode !== 'undefined') {
    ac.audioWorklet.addModule(SoundAnalyzer.workletUrl || 'audio-worklet.js').then(() => {
      if (stopped) return;
      node = new AudioWorkletNode(ac, 'agn-fft', { numberOfInputs: 1, numberOfOutputs: 1, outputChannelCount: [1] });
      node.port.postMessage({ bands: BANDS });
      let tAudio = performance.now();
      node.port.onmessage = (e) => {
        const d = e.data;
        if (!d.e) return;
        // temps « audio » régulier (n échantillons par message) plutôt que l'heure d'arrivée du message
        tAudio += (d.n / SR) * 1000;
        const real = performance.now();
        if (Math.abs(real - tAudio) > 300) tAudio = real;
        latMs = 10;                                     // retard mesuré au banc (kick) avec le banc de filtres
        frame(d.e, d.r, tAudio, d.p || null);
      };
      src.connect(node); node.connect(mute);
      clearInterval(timer); timer = null;
      try { src.disconnect(an); } catch { /* */ }
      mode = 'worklet';
    }).catch(() => { /* on garde l'AnalyserNode */ });
  }

  return {
    setBands(nb) { this.setConfig({ bands: nb }); },
    /** { bands: {s,b,m,h}, agc } — une bande dont la plage change repart de zéro. */
    setConfig(c) {
      if (!c) return;
      if (c.agc) P.agc = c.agc;
      const nb = c.bands;
      if (!nb) return;
      let changed = false;
      for (const k of K) {
        const v = nb[k];
        if (!Array.isArray(v) || (v[0] === BANDS[k][0] && v[1] === BANDS[k][1])) continue;
        BANDS[k] = [v[0], v[1]]; NB[k] = mkN(); ENV[k] = 0; changed = true;
      }
      if (changed && node) node.port.postMessage({ bands: BANDS });
    },
    get mode() { return mode; },
    stop() {
      stopped = true;
      if (timer) clearInterval(timer);
      if (node) try { node.port.onmessage = null; node.disconnect(); } catch { /* */ }
      stream.getTracks().forEach((t) => t.stop());
      try { ac.close(); } catch { /* */ }
    }
  };
}
