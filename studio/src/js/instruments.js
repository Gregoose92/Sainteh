'use strict';
/* ============================================================
   INSTRUMENTS À NOTES : basse 303 et synthé lead (moteurs et réglages du Saint Teh)
   + panneau de son commun (préréglages, options, potards) utilisé par
     l'éditeur en pas et par le piano roll.
   ============================================================ */
const fmtPct = (v) => Math.round(v * 100) + ' %';
const fmtMs = (s) => Math.round(s * 1000) + ' ms';
const INSTR = {
  bass: {
    label: 'Basse', trackName: 'Basse', render: renderBass, def: SYNTH_DEF, presets: BPRESETS, preset0: 'classic',
    octBase: 2, hasSlide: true, hasGen: true, color: '--c2',
    knobs: [
      ['tuneK', 'Tune', (v) => { const s = tuneSt(v); return (s > 0 ? '+' : '') + s + ' st'; }],
      ['cutoff', 'Cutoff', (v) => Math.round(cutHz(v)) + ' Hz'], ['res', 'Résonance', fmtPct], ['env', 'Env Mod', fmtPct],
      ['decay', 'Decay filtre', (v) => fmtMs(decS(v))], ['accent', 'Accent', fmtPct],
      ['att', 'Attaque', (v) => fmtMs(atkS(v))], ['adec', 'Decay ampli', fmtPct], ['rel', 'Release', (v) => fmtMs(relTau(v) * 3)],
      ['drive', 'Disto', fmtPct], ['sub', 'Sub', fmtPct],
      ['pump', 'Pompe', fmtPct], ['pumpr', 'Souffle', (v) => Math.round((0.08 + v * 0.9) * 100) + ' % du temps'],
      ['lfoRate', 'LFO vitesse', (v) => lfoHz(v).toFixed(1) + ' Hz'], ['lfoDepth', 'LFO prof.', fmtPct],
      ['dly', 'Delay', fmtPct], ['rev', 'Reverb', fmtPct], ['vol', 'Volume', fmtPct],
    ],
    segs: [
      ['wave', 'Onde', [['sawtooth', '◣ Saw'], ['square', '⊓ Sq'], ['triangle', '△ Tri']]],
      ['ftype', 'Filtre', [['lowpass', 'Passe-bas'], ['bandpass', 'Passe-bande'], ['highpass', 'Passe-haut']]],
      ['lfoT', 'LFO vers', [['cut', 'Filtre'], ['pitch', 'Hauteur']]],
    ],
  },
  synth: {
    label: 'Synthé', trackName: 'Synthé', render: renderLead, def: YDEF, presets: YPRESETS, preset0: 'lead',
    octBase: 3, hasSlide: true, hasGen: false, color: '--c4',
    knobs: [
      ['yoct', 'Octave', (v) => { const o = Math.round((v - 0.5) * 4); return (o > 0 ? '+' : '') + o + ' oct'; }],
      ['ydet', 'Détune', (v) => Math.round(v * 50) + ' ct'], ['ycut', 'Cutoff', (v) => Math.round(ycutHz(v)) + ' Hz'],
      ['yres', 'Résonance', fmtPct], ['yenv', 'Env Mod', fmtPct], ['yatt', 'Attaque', (v) => fmtMs(yatk(v))],
      ['ydec', 'Decay', fmtPct], ['ysus', 'Sustain', fmtPct], ['yrel', 'Release', (v) => fmtMs(relTau(v) * 3)],
      ['ygl', 'Glide', (v) => Math.round(v * v * 450) + ' ms'],
      ['yint', 'Intervalle', (v) => { const i = YINT[Math.round(v * 6)]; return (i > 0 ? '+' : '') + i + ' st'; }],
      ['ysub', 'Sub', fmtPct], ['ynoise', 'Bruit', fmtPct],
      ['ylfor', 'LFO vitesse', (v) => lfoHz(v).toFixed(1) + ' Hz'], ['ylfod', 'LFO prof.', fmtPct],
      ['ydrv', 'Disto', fmtPct], ['ydly', 'Delay', fmtPct], ['yrev', 'Reverb', fmtPct], ['yvol', 'Volume', fmtPct],
    ],
    segs: [
      ['wave', 'Onde', [['sawtooth', '◣ Saw'], ['square', '⊓ Sq'], ['triangle', '△ Tri'], ['sine', '∿ Sin']]],
      ['ftype', 'Filtre', [['lowpass', 'Passe-bas'], ['bandpass', 'Passe-bande'], ['highpass', 'Passe-haut']]],
      ['lfoT', 'LFO vers', [['cut', 'Filtre'], ['pitch', 'Hauteur']]],
      ['chord', 'Accord', [['off', 'Off'], ['5', '5te'], ['min', 'Min'], ['maj', 'Maj'], ['m7', 'm7'], ['sus', 'Sus']]],
    ],
  },
};
/* percussions : un clip = un instrument (c.inst). Potards communs + ceux du kick. */
INSTR.drum = {
  label: 'Rythme', trackName: 'Rythme', render: renderDrum, def: DRUM_DEF, preset0: 'classic',
  octBase: 0, hasSlide: false, hasGen: false, hasRoll: false, notes: false, color: '--c1',
  knobs: (c) => [
    ['lv', 'Niveau', fmtPct], ['tu', 'Tune', (v) => { const s = Math.round((v - 0.5) * 24); return (s > 0 ? '+' : '') + s + ' st'; }],
    ['de', 'Longueur', fmtPct],
    ...(c && c.inst === 'bd' ? [
      ['kpunch', 'Punch', fmtPct], ['kdrop', 'Chute', (v) => fmtMs(kDropS(v))], ['khold', 'Tenue', (v) => fmtMs(v * 0.18)],
      ['kclick', 'Click', fmtPct], ['kclickTone', 'Ton click', (v) => Math.round(kClickHz(v)) + ' Hz'], ['kbeep', 'Beep 909', fmtPct],
      ['knoise', 'Grain', fmtPct], ['kdrive', 'Disto', fmtPct],
      ['ktone', 'Tonalité', (v) => Math.round(kToneHz(v)) + ' Hz'], ['khp', 'Coupe-bas', (v) => Math.round(kHpHz(v)) + ' Hz'],
      ['ksub', 'Sub 808', fmtPct], ['ksubLen', 'Long. sub', fmtPct],
      ['krumble', 'Rumble', fmtPct], ['krumbleTone', 'Ton rumble', (v) => Math.round(kRumbleHz(v)) + ' Hz']] : []),
    ['vol', 'Volume', fmtPct],
  ],
  presets: (c) => (c && c.inst === 'bd' ? KPRESETS : []),
  segs: (c) => (c && c.inst === 'bd' ? [
    ['kwave', 'Onde', [['sine', '∿ Sinus'], ['triangle', '△ Triangle'], ['square', '⊓ Carré']]],
    ['kdist', 'Disto', [['soft', 'Douce'], ['hard', 'Dure'], ['fold', 'Pliage'], ['crush', 'Bitcrush']]],
  ] : []),
};
INSTR.bass.notes = INSTR.synth.notes = true;
INSTR.bass.hasRoll = INSTR.synth.hasRoll = true;
const instrOf = (c) => INSTR[c && c.kind] || INSTR.bass;
/* potards et préréglages peuvent dépendre du clip (percussions) */
const knobsOf = (c) => { const k = instrOf(c).knobs; return typeof k === 'function' ? k(c) : k; };
const presetsOf = (c) => { const p = instrOf(c).presets; return typeof p === 'function' ? p(c) : p; };
const segsOf = (c) => { const g = instrOf(c).segs; return typeof g === 'function' ? g(c) : (g || []); };
/* applique un préréglage du Saint Teh : tout le son, sauf le volume */
function applyPreset(c, id) {
  const I = instrOf(c), p = presetsOf(c).find((x) => x[0] === id); if (!p) return false;
  const vk = c.kind === 'synth' ? 'yvol' : 'vol', vol = c.synth[vk] ?? I.def[vk];
  c.synth = { ...I.def, ...p[3], [vk]: vol }; c.preset = id;
  return true;
}

/* écouter le son courant du clip */
function auditionClip(c) { if (c.kind === 'drum') Bass.previewDrum(c.inst, c.synth); else Bass.previewNote(c, St(1, 9, 0)); }
/* 🎲 : mélange au hasard de deux préréglages (toujours musical) + une pincée de variation */
function randomSound(c, list) {
  const I = instrOf(c), a = list[Math.floor(Math.random() * list.length)][3], b = list[Math.floor(Math.random() * list.length)][3], m = Math.random();
  const vk = c.kind === 'synth' ? 'yvol' : 'vol', vol = c.synth[vk] ?? I.def[vk];
  const out = { ...I.def };
  for (const k of Object.keys(I.def)) {
    const va = a[k] ?? I.def[k], vb = b[k] ?? I.def[k];
    out[k] = typeof va === 'number' ? Math.max(0, Math.min(1, va + (vb - va) * m + (Math.random() - 0.5) * 0.06)) : (Math.random() < 0.5 ? va : vb);
  }
  out[vk] = vol; c.synth = out; c.preset = '';
}

/* ---------- édition groupée : le clip édité fait partie d'une sélection → les autres suivent ---------- */
function soundGroup(c) {   // autres clips de notes/percussions sélectionnés avec le clip édité
  if (!c || !S.sel.has(c.id) || S.sel.size < 2) return [];
  return [...S.sel].map((id) => findClip(id)).filter((f) => f && f.clip !== c && Bass.isBass(f.clip)).map((f) => f.clip);
}
const sameInstr = (a, b) => a.kind === b.kind && (a.kind !== 'drum' || (a.inst || 'bd') === (b.inst || 'bd'));
const hasKnob = (c, k) => knobsOf(c).some((x) => x[0] === k);
function groupApply(c, fn, test = sameInstr) { const g = soundGroup(c).filter((o) => test(o, c)); g.forEach(fn); return g.length; }

/* ---------- panneau de son (préréglage + options + potards) ---------- */
const SynthUI = {
  mount(el, getClip, cols = 4) {
    const c = getClip(); if (!c) return;
    const I = instrOf(c), KN = knobsOf(c), PRE = presetsOf(c);
    const groups = {}; PRE.forEach((p) => (groups[p[1]] ||= []).push(p));
    el.innerHTML = `<div class="sgroup" hidden></div>
      ${PRE.length ? `<label class="field spre"><span class="lbl">${c.kind === 'drum' ? 'Préréglage (par genre)' : 'Préréglage (Saint Teh)'}</span>
        <select data-preset><option value="">Réglage perso</option>${Object.entries(groups).map(([g, l]) => `<optgroup label="${esc(g)}">${l.map((p) => `<option value="${p[0]}">${esc(p[2])}</option>`).join('')}</optgroup>`).join('')}</select></label>
      <div class="pnav"><button class="btn sm" data-pnav="-1" title="Préréglage précédent">◀</button><button class="btn sm" data-pnav="1" title="Préréglage suivant">▶</button>
        <button class="btn sm" data-pnav="rnd" title="Un son au hasard : mélange de deux préréglages">🎲 Hasard</button><span class="pcount"></span></div>` : ''}
      ${segsOf(c).map(([k, lbl, opts]) => `<div class="srow"><span class="lbl">${lbl}</span><div class="seg">${opts.map(([v, t]) => `<button class="btn sm" data-seg="${k}" data-v="${v}">${t}</button>`).join('')}</div></div>`).join('')}
      <div class="sknobs" style="grid-template-columns:repeat(${cols},minmax(48px,1fr))">${KN.map(([k, l]) => `<div class="kw" title="${l} — glisser haut/bas (Maj = fin), double-clic = valeur du préréglage"><div class="knob" data-k="${k}"></div><span class="lbl">${l}</span><span class="kv" data-v="${k}"></span></div>`).join('')}</div>`;
    if (el.querySelector('[data-preset]')) el.querySelector('[data-preset]').onchange = (e) => {
      const c = getClip(); if (!c || !e.target.value) return;
      History.push(); applyPreset(c, e.target.value); const n = groupApply(c, (o) => applyPreset(o, e.target.value)); Bus.emit('edit');
      auditionClip(c); status('Préréglage : ' + e.target.selectedOptions[0].textContent + (n ? ` — appliqué à ${n + 1} clips` : ''));
    };
    el.querySelectorAll('[data-pnav]').forEach((b) => b.onclick = () => {
      const c = getClip(); if (!c) return; const list = presetsOf(c); if (!list.length) return;
      History.push();
      let n = 0;
      if (b.dataset.pnav === 'rnd') {
        randomSound(c, list); const vk = c.kind === 'synth' ? 'yvol' : 'vol';
        n = groupApply(c, (o) => { const keep = o.synth[vk]; o.synth = { ...c.synth, [vk]: keep ?? c.synth[vk] }; o.preset = ''; });
        status('🎲 Son au hasard (mélange de deux préréglages)' + (n ? ` — appliqué à ${n + 1} clips` : '') + ' — Ctrl+Z pour revenir');
      } else {
        let i = list.findIndex((p) => p[0] === c.preset); i = ((i < 0 ? (b.dataset.pnav > 0 ? -1 : 0) : i) + +b.dataset.pnav + list.length) % list.length;
        applyPreset(c, list[i][0]); n = groupApply(c, (o) => applyPreset(o, list[i][0]));
        status(`Préréglage ${i + 1}/${list.length} : ${list[i][1]} · ${list[i][2]}` + (n ? ` — appliqué à ${n + 1} clips` : ''));
      }
      Bus.emit('edit'); auditionClip(c);
    });
    el.querySelectorAll('[data-seg]').forEach((b) => b.onclick = () => {
      const c = getClip(); if (!c) return; History.push(); const k = b.dataset.seg, v = b.dataset.v; c.synth[k] = v; c.preset = '';
      groupApply(c, (o) => { o.synth[k] = v; o.preset = ''; }, (o) => segsOf(o).some((x) => x[0] === k)); Bus.emit('edit'); auditionClip(c);
    });
    el.querySelectorAll('.knob[data-k]').forEach((kn) => {
      const k = kn.dataset.k;
      dragValue(kn, {
        range: 150,
        get: () => { const c = getClip(); return c ? (c.synth[k] ?? instrOf(c).def[k]) : 0; },
        set: (v) => { const c = getClip(); if (!c) return; c.synth[k] = v; c.preset = ''; groupApply(c, (o) => { o.synth[k] = v; o.preset = ''; }, (o) => hasKnob(o, k)); SynthUI.refreshAll(); BEd.knobDirty(); },
        onStart: () => History.push(),
        reset: () => { const c = getClip(); if (!c) return; History.push(); const I = instrOf(c), p = presetsOf(c).find((x) => x[0] === c.preset); c.synth[k] = (p && p[3][k] != null) ? p[3][k] : I.def[k]; const v = c.synth[k]; groupApply(c, (o) => { o.synth[k] = v; o.preset = ''; }, (o) => hasKnob(o, k)); Bus.emit('edit'); },
      });
    });
    this.refresh(el, c);
  },
  refresh(el, c) {
    if (!el || !c || !el.firstElementChild) return;
    const I = instrOf(c);
    knobsOf(c).forEach(([k, , fmt]) => {
      const v = c.synth[k] ?? I.def[k];
      const kn = el.querySelector(`.knob[data-k="${k}"]`); if (kn) kn.style.setProperty('--a', (v * 270 - 135) + 'deg');
      const kv = el.querySelector(`.kv[data-v="${k}"]`); if (kv) kv.textContent = fmt(v);
    });
    el.querySelectorAll('[data-seg]').forEach((b) => b.setAttribute('aria-pressed', (c.synth[b.dataset.seg] ?? I.def[b.dataset.seg]) === b.dataset.v));
    const sel = el.querySelector('[data-preset]'); if (sel && sel.value !== (c.preset || '')) sel.value = c.preset || '';
    const gb = el.querySelector('.sgroup'); if (gb) {
      const g = soundGroup(c), same = g.filter((o) => sameInstr(o, c)).length;
      gb.hidden = !g.length;
      gb.textContent = g.length ? `⧉ Édition groupée : ${g.length + 1} clips sélectionnés` + (same < g.length ? ` (préréglages : ${same + 1} du même instrument, potards communs pour les autres)` : '') : '';
    }
    const pc = el.querySelector('.pcount'); if (pc) { const l = presetsOf(c), i = l.findIndex((p) => p[0] === c.preset); pc.textContent = i >= 0 ? `${i + 1} / ${l.length}` : `${l.length} préréglages`; }
  },
  init() { Bus.on('sel', () => this.refreshAll()); },
  refreshAll() { const c = BEd.clip(); document.querySelectorAll('.spanel').forEach((el) => this.refresh(el, c)); },
};
