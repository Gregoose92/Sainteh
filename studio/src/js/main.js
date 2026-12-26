'use strict';
/* ============================================================
   CÂBLAGE DE L'INTERFACE + RACCOURCIS CLAVIER
   ============================================================ */
function setLoop(on) {
  S.loop.on = on; $('bLoop').setAttribute('aria-pressed', on); TL.dirty = true;
  // en activant la boucle, la lecture rejoint la zone si elle est ailleurs
  const moved = on && keepInLoop();
  if (moved) status(`Boucle active : lecture ramenée à ${fmtPos(S.pos)}`, 2500);
  if (!moved) relaunch();
  markDirty();
}
/* Marqueur de fin : posé à la tête de lecture arrondie à la mesure supérieure.
   Tête au tout début → fin du contenu arrondie à la mesure (4 mesures minimum). */
function setEnd(beat) {
  History.push();
  S.end = beat; Bus.emit('end'); relaunch(); markDirty();
  status(beat == null ? 'Fin du morceau retirée' : `Fin du morceau au début de la mesure ${Math.round(beat / beatsPerBar()) + 1} — la lecture repart au début ici`);
}
function toggleEnd() {
  if (S.end != null) { setEnd(null); return; }
  const bpb = beatsPerBar();
  let b;
  if (S.pos > 0.01) b = Math.max(bpb, Math.ceil(S.pos / bpb - 1e-6) * bpb);
  // fin du contenu : on ignore les petites queues de son (< 1/4 de temps) qui déborderaient sur la mesure suivante
  else b = Math.max(bpb * 4, Math.ceil((s2b(projectEndSec()) - 0.25) / bpb) * bpb);
  setEnd(b);
}
/* nouvelle piste « Basse » avec une bassline vierge de 16 pas à la tête de lecture (arrondie à la mesure), éditeur ouvert */
function addBassTrack(kind = 'bass', inst = 'bd') {
  History.push();
  const t = newTrack(Bass.trackName(kind, inst)); S.tracks.push(t);
  const bpb = beatsPerBar(), at = Math.floor(S.pos / bpb + 1e-6) * bpb;
  const c = Bass.makeEmpty(16, at, kind, inst); t.clips.push(c); S.sel.clear(); S.sel.add(c.id);
  syncTrackNodes(); selectTrack(t.id); Bus.emit('tracks'); Bus.emit('edit');
  BEd.open(c.id);
  status(kind === 'drum' ? `${drumName(inst)} · 16 pas — clic sur un pas = coup, clic droit = accent`
    : `${kind === 'synth' ? 'Synthé' : 'Bassline'} vierge de 16 pas — touche un pas, puis une note du clavier`);
}
function setTool(t) { S.tool = t; $('tPtr').setAttribute('aria-pressed', t === 'ptr'); $('tCut').setAttribute('aria-pressed', t === 'cut'); TL.dirty = true; }
function setBpm(v, push = true) {
  v = Math.round(clamp(v, 40, 300) * 10) / 10; if (v === S.bpm) return;
  if (push) History.push();
  S.bpm = v; Bus.emit('tempo'); relaunch();
}
function togglePlay() {
  if (Live.rec) { Live.recStop(); return; }
  if (S.recording) { Rec.stop(); return; }
  if (S.playing) stop(true); else play(S.pos);
}

/* boîte de saisie maison (prompt() n'existe pas dans Electron)
   Entrée = valider, Échap = annuler.
   opts.numeric : seuls les chiffres et UN séparateur décimal (, ou .) passent ; bornes min/max vérifiées. */
function ask(title, value = '', opts = {}) {
  return new Promise((res) => {
    const d = $('dlgPrompt'), inp = $('prInput'), hint = $('prHint'), ok = $('prOk');
    const { numeric = false, min = -Infinity, max = Infinity, decimals = 1 } = opts;
    $('askTitle').textContent = title;
    inp.value = String(value);
    inp.inputMode = numeric ? 'decimal' : 'text';
    inp.style.textAlign = numeric ? 'right' : '';
    const showHint = (msg, err) => { hint.hidden = !msg; hint.textContent = msg || ''; hint.style.color = err ? 'var(--led)' : ''; };
    const parse = () => parseFloat(inp.value.replace(',', '.'));
    const valid = () => !numeric || (inp.value !== '' && !isNaN(parse()) && parse() >= min && parse() <= max);
    const refresh = () => {
      if (!numeric) { showHint(''); ok.disabled = false; return; }
      const v = parse();
      if (inp.value === '' || isNaN(v)) showHint(`Entre un nombre entre ${min} et ${max}`, false);
      else if (v < min || v > max) showHint(`Hors limites : entre ${min} et ${max}`, true);
      else showHint(`Entre ${min} et ${max}`, false);
      ok.disabled = !valid();
    };
    // filtrage à la frappe : on retire tout ce qui n'est pas chiffre / séparateur
    inp.oninput = () => {
      if (numeric) {
        const pos = inp.selectionStart, before = inp.value;
        let s = before.replace(/[^0-9.,]/g, '');
        const i = s.search(/[.,]/);
        if (i >= 0) s = s.slice(0, i + 1) + s.slice(i + 1).replace(/[.,]/g, '').slice(0, decimals);
        if (s !== before) { inp.value = s; const p = Math.max(0, pos - (before.length - s.length)); inp.setSelectionRange(p, p); }
      }
      refresh();
    };
    let result = null;
    const finish = (r) => { result = r; d.close(); };
    inp.onkeydown = (e) => {
      if (e.key === 'Enter') { e.preventDefault(); if (valid()) finish(numeric ? String(parse()) : inp.value); }
      else if (e.key === 'Escape') { e.preventDefault(); finish(null); }
    };
    ok.onclick = (e) => { e.preventDefault(); if (valid()) finish(numeric ? String(parse()) : inp.value); };
    $('prCancel').onclick = () => finish(null);
    d.oncancel = (e) => { e.preventDefault(); finish(null); };
    d.onclose = () => res(result);
    refresh();
    d.showModal(); inp.focus(); inp.select();
  });
}

function updateLcd() {
  $('lcdPos').textContent = fmtPos(S.pos);
  $('lcdTime').textContent = fmtTime(b2s(S.pos));
}
function updateTransportUi() {
  $('bFollow').setAttribute('aria-pressed', S.follow && !TL.followPaused);
  $('bFollow').title = TL.followPaused ? 'La vue reste où tu travailles — clic (ou P) pour revenir sur la tête de lecture'
    : S.follow ? 'La vue suit la tête de lecture (elle s\'arrête dès que tu déplaces la vue)' : 'La vue ne suit pas la lecture';
  $('bPlay').setAttribute('aria-pressed', S.playing);
  $('bPlay').textContent = S.playing ? '❚❚' : '▶';
  $('bRec').setAttribute('aria-pressed', S.recording);
  $('bRec').classList.toggle('armed', S.tracks.some((t) => t.arm));
}

window.addEventListener('DOMContentLoaded', () => {
  // chronométrage du démarrage (noté dans journal.txt) pour trouver ce qui est lent
  const t0 = performance.now(), lap = []; const T = (n) => lap.push(`${n} ${Math.round(performance.now() - t0)}ms`);
  TL.init(); T('timeline'); Mix.init(); T('mixeur'); SynthUI.init();
  Proj.blank(); T('projet');
  Lib.render(); T('bibliothèque');
  setTimeout(() => J.info(`démarrage : ${lap.join(' · ')} · total ${Math.round(performance.now() - t0)}ms (page chargée à ${Math.round(t0)}ms)`), 0);

  Bus.on('pos', updateLcd);
  Bus.on('transport', updateTransportUi);
  Bus.on('arm', updateTransportUi);
  Bus.on('tempo', () => { $('bpmVal').textContent = S.bpm.toFixed(1); $('selSig').value = `${S.sigNum}/${S.sigDen}`; updateLcd(); TL.dirty = true; });
  Bus.on('edit', () => markDirty());

  /* ---- transport ---- */
  $('bPlay').onclick = togglePlay;
  $('bStop').onclick = () => { if (Live.rec) Live.recStop(); else if (S.recording) Rec.stop(); else stop(true); };
  $('bHome').onclick = () => {   // boucle active : retour au début de la BOUCLE
    S.pos = loopOn() ? S.loop.a : 0;
    if (S.playing && !S.recording) play(S.pos);
    Bus.emit('pos'); S.view.scrollX = Math.max(0, S.pos * S.view.pxPerBeat - TL.w * 0.1); TL.clampScroll(); TL.dirty = true; Bus.emit('scroll');
  };
  $('bRec').onclick = () => Rec.toggle();

  /* ---- BPM : glisser ou double-clic ---- */
  const bpmEl = $('lcdBpm');
  bpmEl.addEventListener('pointerdown', (e) => {
    e.preventDefault(); bpmEl.setPointerCapture(e.pointerId);
    const y0 = e.clientY, v0 = S.bpm; let pushed = false;
    const mv = (ev) => { const d = (y0 - ev.clientY) * (ev.shiftKey ? 0.1 : 0.5); if (Math.abs(d) < 0.1) return; if (!pushed) { History.push(); pushed = true; } setBpm(v0 + d, false); };
    const up = () => { bpmEl.removeEventListener('pointermove', mv); bpmEl.removeEventListener('pointerup', up); };
    bpmEl.addEventListener('pointermove', mv); bpmEl.addEventListener('pointerup', up);
  });
  bpmEl.addEventListener('dblclick', async () => { const v = await ask('Tempo (BPM)', S.bpm, { numeric: true, min: 40, max: 300, decimals: 1 }); if (v != null) setBpm(parseFloat(v)); });
  bpmEl.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); bpmEl.dispatchEvent(new MouseEvent('dblclick')); } });
  $('selSig').onchange = (e) => { History.push(); const [n, d] = e.target.value.split('/').map(Number); S.sigNum = n; S.sigDen = d; Bus.emit('tempo'); relaunch(); };

  /* ---- bascules ---- */
  const tg = (id, key, after) => { $(id).onclick = () => { S[key] = !S[key]; $(id).setAttribute('aria-pressed', S[key]); after && after(); }; };
  tg('bMetro', 'metro'); tg('bCount', 'countIn');
  // SUIVRE : rallumé, il ramène la vue sur la tête de lecture ; il s'éteint tout seul dès que tu déplaces la vue
  $('bFollow').onclick = () => {
    if (S.follow && TL.followPaused) { TL.showPlayhead(); status('La vue suit de nouveau la lecture'); return; }
    S.follow = !S.follow; TL.followPaused = false;
    if (S.follow && S.playing) TL.showPlayhead(); else Bus.emit('transport');
    status(S.follow ? 'La vue suit la lecture' : 'La vue reste où tu travailles');
  };
  $('bMon').onclick = () => { Rec.monitor = !Rec.monitor; $('bMon').setAttribute('aria-pressed', Rec.monitor); if (Rec.monitor) Rec.prepare().then(() => Rec.routeMonitor()); else Rec.routeMonitor(); };
  $('bLoop').onclick = () => setLoop(!S.loop.on);
  $('bEnd').onclick = toggleEnd;
  Bus.on('end', () => { $('bEnd').setAttribute('aria-pressed', S.end != null); TL.dirty = true; });

  /* ---- outils ---- */
  $('tPtr').onclick = () => setTool('ptr'); $('tCut').onclick = () => setTool('cut');
  $('selSnap').onchange = (e) => { S.snap = parseFloat(e.target.value); TL.dirty = true; };
  $('bUndo').onclick = () => History.doUndo(); $('bRedo').onclick = () => History.doRedo();
  $('bZoomIn').onclick = () => TL.setZoom(S.view.pxPerBeat * 1.4, 0);
  $('bZoomOut').onclick = () => TL.setZoom(S.view.pxPerBeat / 1.4, 0);
  $('bZoomFit').onclick = () => TL.zoomFit();
  $('bAddTrack').onclick = () => addTrack();
  $('bAddBass').onclick = () => addBassTrack('bass');
  $('bAddSynth').onclick = () => addBassTrack('synth');
  $('bAddDrum').onclick = () => addBassTrack('drum', 'bd');
 $('bEdClose').onclick = () => BEd.close();
  $('bMixToggle').onclick = () => { const m = $('mixer'); m.classList.toggle('closed'); $('bMixToggle').setAttribute('aria-pressed', !m.classList.contains('closed')); $('bMixToggle').textContent = m.classList.contains('closed') ? '▴' : '▾'; };

  /* ---- fichiers ---- */
  $('bNew').onclick = () => Proj.newProject();
  $('bOpen').onclick = () => Proj.open();
  $('bSave').onclick = () => Proj.save();
  $('bExport').onclick = () => Proj.exportWav();
  $('fileProj').onchange = async (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) try { await Proj.load(f); } catch (err) { status(err.message, 8000); } };
  $('bImport').onclick = () => $('fileAudio').click();
  $('bImpST').onclick = () => STImp.open();
  $('fileST').onchange = (e) => { const f = e.target.files[0]; if (f) STImp.load(f); };
  $('stTL').onclick = () => { const it = STImp.chosen(); if (!it.length) { status('Coche au moins un élément'); return; } $('dlgST').close(); STImp.toTimeline(it); };
  $('stLib').onclick = () => { const it = STImp.chosen(); if (!it.length) { status('Coche au moins un élément'); return; } $('dlgST').close(); STImp.toLibrary(it); };
  $('fileAudio').onchange = async (e) => {
    const files = [...e.target.files]; e.target.value = '';
    for (const f of files) { try { const buf = await decodeFile(f); const n = f.name.replace(/\.[^.]+$/, ''); Lib.addUser(addBuffer(buf, n), n); } catch (_) { status('Impossible de lire ' + f.name); } }
    if (files.length) status(`${files.length} son(s) dans « Mes sons » — glisse-les sur la timeline`);
  };

  /* ---- thème ---- */
  const savedTheme = (() => { try { return localStorage.getItem('sts-theme'); } catch (_) { return null; } })();
  if (savedTheme) document.documentElement.dataset.theme = savedTheme;
  TL.readColors();
  $('bTheme').onclick = () => {
    const r = document.documentElement; r.dataset.theme = r.dataset.theme === 'dark' ? 'light' : 'dark';
    try { localStorage.setItem('sts-theme', r.dataset.theme); } catch (_) {}
    TL.readColors();
  };

  /* ---- réglages audio ---- */
  $('bSettings').onclick = async () => {
    const d = $('dlgSettings'), sel = $('selMic');
    $('inLat').value = S.rec.latencyMs; $('inStereo').checked = S.rec.stereo; $('inAutoLoop').checked = S.autoLoop;
    try {
      const devs = (await navigator.mediaDevices.enumerateDevices()).filter((x) => x.kind === 'audioinput');
      sel.innerHTML = '<option value="">Par défaut</option>' + devs.map((x) => `<option value="${x.deviceId}">${esc(x.label || 'Entrée ' + x.deviceId.slice(0, 5))}</option>`).join('');
      sel.value = S.rec.deviceId;
    } catch (_) {}
    const c = ensureCtx();
    $('audioInfo').textContent = `Fréquence : ${c.sampleRate} Hz · latence de sortie ≈ ${Math.round(((c.baseLatency || 0) + (c.outputLatency || 0)) * 1000)} ms` + (Rec.stream ? ` · entrée ≈ ${Math.round(Rec.inputLatency() * 1000)} ms` : '');
    d.showModal();
  };
  $('dlgSettings').addEventListener('close', () => {
    S.rec.latencyMs = parseFloat($('inLat').value) || 0; S.rec.stereo = $('inStereo').checked;
    if (S.autoLoop !== $('inAutoLoop').checked) { S.autoLoop = $('inAutoLoop').checked; markDirty(); relaunch(); TL.dirty = true; }
    const dev = $('selMic').value; if (dev !== S.rec.deviceId) { S.rec.deviceId = dev; Rec.reset(); }
  });

  /* ---- pas de navigation si on lâche un fichier hors de la timeline ---- */
  ['dragover', 'drop'].forEach((ev) => document.addEventListener(ev, (e) => e.preventDefault()));
  document.addEventListener('pointerdown', (e) => {
    if (!$('ctxMenu').contains(e.target)) hideCtx();
    if (e.target.closest?.('#mixer, #prWin')) S.focus = 'editor';
    else if (e.target.closest?.('#lane, #heads')) S.focus = 'timeline';
  }, true);
  window.addEventListener('blur', hideCtx);

  /* ---- clavier ---- */
  document.addEventListener('keydown', (e) => {
    if (e.target.closest?.('input,select,textarea,dialog')) return;
    const k = e.key, ctrl = e.ctrlKey || e.metaKey;
    const run = (fn) => { e.preventDefault(); fn(); };
    if (k === ' ') return run(togglePlay);
    if (ctrl && k.toLowerCase() === 'z') return run(() => (e.shiftKey ? History.doRedo() : History.doUndo()));
    if (ctrl && k.toLowerCase() === 'y') return run(() => History.doRedo());
    if (ctrl && k.toLowerCase() === 's') return run(() => Proj.save(e.shiftKey));
    if (ctrl && k.toLowerCase() === 'o') return run(() => Proj.open());
    if (ctrl && k.toLowerCase() === 'd') return run(duplicateSel);
    if (ctrl && k.toLowerCase() === 'c') return run(copySel);
    if (ctrl && k.toLowerCase() === 'v') return run(() => {
      if (e.shiftKey) {   // Ctrl+Maj+V : coller sur la piste sélectionnée, à la tête de lecture
        const t = trackById(S.selTrack) || S.tracks[0];
        if (!t) { status('Aucune piste'); return; }
        pasteAt(S.pos, t); status(`Collé sur « ${t.name} » à ${fmtPos(S.pos)}`);
      } else pasteAt(null);
    });
    if (ctrl && k.toLowerCase() === 'e') return run(splitSelAtPlayhead);
    if (ctrl && k.toLowerCase() === 't') return run(() => addTrack());
    if (ctrl && k.toLowerCase() === 'a') return run(() => { S.sel = new Set(S.tracks.flatMap((t) => t.clips.map((c) => c.id))); Bus.emit('sel'); });
    if (ctrl) return;
    // ² (touche en haut à gauche, AZERTY) = REC : notes si un éditeur de basse/synthé est ouvert, sinon micro
    if (e.key === '²' || e.code === 'Backquote') return run(() => (Bass.editing ? Live.recToggle() : Rec.toggle()));
    switch (k.toLowerCase()) {
      case 'r': return run(() => Rec.toggle());
      case 'm': return run(() => $('bMetro').click());
      case 'l': return run(() => setLoop(!S.loop.on));
      case 'e': return run(toggleEnd);
      case 'b': return run(() => addBassTrack('bass'));
      case 'y': return run(() => addBassTrack('synth'));
      case 'k': return run(() => addBassTrack('drum', 'bd'));
      case 'p': return run(() => TL.showPlayhead());
      case 'v': return run(() => setTool('ptr'));
      case 'c': return run(() => setTool(S.tool === 'cut' ? 'ptr' : 'cut'));
      case 's': return run(splitSelAtPlayhead);
      case 'x': return run(() => $('bMixToggle').click());
      case 'delete': case 'backspace': return run(() => {
        if (!S.sel.size) { status(Bass.editing ? 'Clique d\'abord sur un clip de la timeline (ou sur un pas pour effacer une note)' : 'Sélectionne un clip à supprimer'); return; }
        deleteSel();
      });
      case 'home': case 'enter': return run(() => $('bHome').click());
      case 'escape': return run(() => { if (Bass.editing) { BEd.close(); return; } S.sel.clear(); Bus.emit('sel'); setTool('ptr'); hideCtx(); });
      case '+': case '=': return run(() => TL.setZoom(S.view.pxPerBeat * 1.4, TL.bx(S.pos)));
      case '-': return run(() => TL.setZoom(S.view.pxPerBeat / 1.4, TL.bx(S.pos)));
      case 'arrowup': return run(() => { if (e.altKey) moveSelTracks(-1); else { S.view.scrollY -= S.view.trackH; TL.clampScroll(); TL.dirty = true; Bus.emit('scroll'); } });
      case 'arrowdown': return run(() => { if (e.altKey) moveSelTracks(1); else { S.view.scrollY += S.view.trackH; TL.clampScroll(); TL.dirty = true; Bus.emit('scroll'); } });
      case 'arrowleft': return run(() => { S.pos = clampToLoop(Math.max(0, S.pos - (e.shiftKey ? 1 : beatsPerBar()))); if (S.playing && !S.recording) play(S.pos); Bus.emit('pos'); });
      case 'arrowright': return run(() => { S.pos = clampToLoop(S.pos + (e.shiftKey ? 1 : beatsPerBar())); if (S.playing && !S.recording) play(S.pos); Bus.emit('pos'); });
    }
  });

  fetch('package.json').then((r) => r.json()).then((p) => { S.version = p.version; const h = document.querySelector('.plate h1'); h.insertAdjacentHTML('beforeend', ` <small class="ver">v${p.version}</small>`); }).catch(() => {});
  updateLcd(); updateTransportUi(); Bus.emit('tempo');
  status('Prêt. Glisse un son de la bibliothèque sur une piste, puis Espace pour jouer.', 8000);
  Proj.startAutosave(); Proj.offerRecovery();
});
