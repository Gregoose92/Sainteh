'use strict';
/* ============================================================
   « MODE PC » SUR TÉLÉPHONE — Studio piloté au doigt (index.html?tel=1)
   Ouvert par Le Saint Teh (index.html à la racine) dans un cadre plein écran.
   Ce fichier ne refait pas Studio : il ajoute par-dessus les mêmes fonctions
     1. des onglets (une vue à la fois)        2. les gestes tactiles (défiler, pincer, appui long)
     3. des projets gardés dans le téléphone   4. le contenu du Saint Teh reçu en direct, sans Internet.
   Dans le logiciel Windows, TEL vaut false : rien de tout ça ne s'exécute.
   ============================================================ */
if (TEL) (function () {
  const root = document.documentElement;
  const TRACK_H = 60;
  const app = () => { try { return parent !== window ? parent.lstPc : null; } catch (_) { return null; } };   // l'appli autour de nous
  const mk = (tag, cls, txt) => { const e = document.createElement(tag); if (cls) e.className = cls; if (txt != null) e.textContent = txt; return e; };
  const btn = (txt, fn, cls = 'btn') => { const b = mk('button', cls, txt); b.type = 'button'; b.onclick = fn; return b; };
  S.view.trackH = TRACK_H;

  /* ============================================================
     1. VUES
     ============================================================ */
  const TABS = [['lib', '📚', 'Biblio'], ['arr', '☰', 'Pistes'], ['ed', '▦', 'Pas'], ['pr', '🎹', 'Piano'], ['son', '🎛', 'Potards'], ['mix', '🎚', 'Mixeur']];
  function view(v) {
    root.dataset.tv = v;
    document.querySelectorAll('.telrail [data-v]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.v === v));
    TL.dirty = true;
  }
  const isEd = () => ['ed', 'pr', 'son'].includes(root.dataset.tv);
  // le clip à éditer : celui qui est sélectionné, sinon celui déjà ouvert, sinon le premier de la piste choisie
  function needClip() {
    const sel = selClips().find((f) => Bass.isBass(f.clip));
    const t = trackById(S.selTrack), c = (sel && sel.clip) || BEd.clip() || (t && t.clips.find((x) => Bass.isBass(x)));
    if (!c) { status('Touche d\'abord un clip de basse, synthé ou batterie dans « Pistes »'); return null; }
    if (Bass.editing !== c.id) BEd.open(c.id);
    return c;
  }
  function tab(v) {
    if (v === 'pr') {
      const c = needClip(); if (!c) return;
      if (!instrOf(c).hasRoll) { status('Une batterie s\'écrit dans « Pas » (pas de piano roll)'); view('ed'); return; }
      view('pr'); PR.show(); return;
    }
    if ((v === 'ed' || v === 'son') && !needClip()) return;
    if (PR.open) PR.hide();
    view(v);
  }

  const edOpen = BEd.open, edClose = BEd.close, edBuild = BEd.build, prShow = PR.show, prHide = PR.hide, prInit = PR.init;
  BEd.open = function (id, roll) { edOpen.call(this, id, roll); view(PR.open ? 'pr' : 'ed'); };
  BEd.close = function () { edClose.call(this); if (isEd()) view('arr'); };
  BEd.build = function () {
    edBuild.call(this);
    document.querySelectorAll('#bassEd [data-live]').forEach((b) => { b.textContent = '🎹 En direct'; });
  };
  PR.show = function () { prShow.call(this); if (this.open) view('pr'); };
  PR.hide = function () { prHide.call(this); if (root.dataset.tv === 'pr') view('ed'); };

  /* ============================================================
     2. GESTES
     Un doigt : toucher = clic ; glisser = défiler, ou déplacer si le clip est DÉJÀ sélectionné (on ne dérègle
     rien en faisant défiler). Deux doigts : pincer = zoom. Appui long = clic droit. Deux touches = double-clic.
     Le geste n'est transmis au code de Studio que lorsqu'on sait ce que c'est.
     ============================================================ */
  const ev = (e, o) => ({ type: e.type, pointerId: e.pointerId, clientX: e.clientX, clientY: e.clientY, button: 0, buttons: 1, shiftKey: false, ctrlKey: false, altKey: false, metaKey: false, preventDefault() {}, stopPropagation() {}, ...o });
  function safeCapture(cv) { const f = cv.setPointerCapture.bind(cv); cv.setPointerCapture = (id) => { try { f(id); } catch (_) {} }; }
  function touchify(o, k) {
    const dn = o.down.bind(o), mv = o.move.bind(o), up = o.up.bind(o), pts = new Map();
    let mode = '', first = null, last = null, lp = 0;
    const two = () => { const [a, b] = [...pts.values()]; return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.max(30, Math.hypot(a.x - b.x, a.y - b.y)) }; };
    o.down = function (e) {
      if (e.pointerType !== 'touch') return dn(e);
      hideCtx(); clearTimeout(lp);
      const p = o.local(e); pts.set(e.pointerId, p); o.cv.setPointerCapture(e.pointerId);
      if (pts.size === 2) { if (mode === 'drag') up(ev(e, { clientX: first.lx, clientY: first.ly })); mode = 'pinch'; last = two(); return; }
      if (pts.size > 2) return;
      first = ev(e); first.p = p; first.lx = e.clientX; first.ly = e.clientY; last = p;
      if (k.now(p)) { mode = 'drag'; dn(first); return; }
      mode = 'pend';
      lp = setTimeout(() => { if (mode === 'pend') { mode = 'dead'; k.long(first, p); } }, 450);
    };
    o.move = function (e) {
      if (e.pointerType !== 'touch') return mv(e);
      if (!pts.has(e.pointerId)) return;
      const p = o.local(e); pts.set(e.pointerId, p);
      if (mode === 'pinch') { if (pts.size < 2) return; const n = two(); k.pinch(n.d / last.d, n); k.pan(n.x - last.x, n.y - last.y); last = n; return; }
      if (mode === 'pend' && Math.hypot(p.x - first.p.x, p.y - first.p.y) > 8) {
        clearTimeout(lp);
        if (k.drag(first.p)) { mode = 'drag'; dn(first); } else mode = 'pan';
      }
      if (mode === 'drag') { first.lx = e.clientX; first.ly = e.clientY; mv(ev(e)); }
      else if (mode === 'pan') { k.pan(p.x - last.x, p.y - last.y); last = p; }
    };
    o.up = function (e) {
      if (e.pointerType !== 'touch') return up(e);
      if (!pts.delete(e.pointerId)) return;
      clearTimeout(lp);
      if (mode === 'drag') { up(ev(e)); mode = ''; }
      else if (mode === 'pend') { mode = ''; if (e.type !== 'pointercancel' && !(k.tap && k.tap(first))) { dn(first); up(ev(e, { shiftKey: first.shiftKey })); } }
      else if (mode === 'pinch' && pts.size) { mode = 'pan'; last = [...pts.values()][0]; }
      if (!pts.size) mode = '';
    };
  }

  /* ---------- timeline ---------- */
  let multi = false;
  touchify(TL, {
    now: (p) => p.y >= LOOP_H && p.y < HEAD_H,                      // règle : la tête suit le doigt
    drag: (p) => { if (p.y < LOOP_H) return true; if (S.tool === 'cut') return false; const h = TL.clipAt(p.x, p.y); return !!h && S.sel.has(h.clip.id); },
    long: (e, p) => { if (p.y >= HEAD_H) TL.context(e); },
    tap: (e) => { if (e.p.y < LOOP_H) { setLoop(!S.loop.on); status(S.loop.on ? 'Boucle activée — glisse sur la bande pour choisir la zone' : 'Boucle désactivée'); return true; } e.shiftKey = multi; return false; },
    pan: (dx, dy) => { S.view.scrollX -= dx; S.view.scrollY -= dy; TL.clampScroll(); TL.dirty = true; Bus.emit('scroll'); if (S.playing) TL.pauseFollow(); },
    pinch: (f, c) => { TL.setZoom(S.view.pxPerBeat * f, c.x); if (S.playing) TL.pauseFollow(); },
  });
  const tlDbl = TL.dbl;
  TL.dbl = function (e) { if (this.local(e).y >= HEAD_H) tlDbl.call(this, e); };   // la bande de boucle réagit déjà au simple toucher

  /* ---------- piano roll : toucher = poser / choisir, glisser une note = déplacer (bord droit = longueur), appui long = effacer ---------- */
  const prNote = (p) => { const c = PR.clip(); return c && p.x >= PR_KEYW && p.y >= PR_RULER && p.y < PR_RULER + PR.gridH() ? PR.noteAt(c, Math.floor(PR.xs(p.x)), PR.yp(p.y)) : null; };
  let prFree = false;
  touchify(PR, {
    now: (p) => p.y < PR_RULER,
    drag: (p) => !!prNote(p),
    long: (e, p) => { const n = prNote(p), c = PR.clip(); if (!n) return; History.push(); PR.remove(c, n); if (PR.sel === n.s) PR.sel = null; Bus.emit('edit'); status('Note effacée (↶ pour annuler)', 1500); },
    pan: (dx, dy) => { PR.v.sx -= dx; PR.clampX(); PR.v.sy = clamp(PR.v.sy - dy, 0, PR.maxSY()); prFree = true; PR.draw(); },
    pinch: (f, c) => { const st = PR.xs(c.x); PR.v.stepW = clamp(PR.v.stepW * f, 8, 120); PR.v.sx = st * PR.v.stepW - (c.x - PR_KEYW); PR.clampX(); prFree = true; },
  });
  PR.v.rowH = 20;
  PR.init = function () { prInit.call(this); safeCapture(this.cv); this.cv.addEventListener('pointercancel', (e) => this.up(e)); };
  const prFollow = PR.follow;
  PR.follow = function () { if (!prFree) prFollow.call(this); };     // la grille ne repart pas toute seule si on l'a déplacée
  Bus.on('transport', () => { prFree = false; });

  /* ---------- double toucher, appui long, touches jouées en direct ----------
     L'iPhone n'envoie pas de clic droit et pas toujours de double-clic : on les fabrique, et on ignore ceux du navigateur. */
  let touch = false, d0 = null, tapLast = null, lpT = 0, eat = false;
  const keys = new Map();      // doigt → touche tenue
  const letterOf = (i) => Object.keys(LIVE_MAP).find((k) => LIVE_MAP[k] === i);
  document.addEventListener('pointerdown', (e) => {
    touch = e.pointerType === 'touch'; eat = false; clearTimeout(lpT);
    if (!touch) return;
    d0 = { x: e.clientX, y: e.clientY };
    const key = Live.on && e.target.closest('#bKeys .bkey, #bHit');
    if (key) {
      const i = key.id === 'bHit' ? 0 : [...key.parentNode.children].indexOf(key), l = letterOf(i);
      e.preventDefault(); Live.oct = BEd.oct; keys.set(e.pointerId, l); Live.down(l, false); return;
    }
    const st = e.target.closest('.bstep'), th = !e.target.closest('.tbtn,.hslider') && e.target.closest('.thead');
    if (st || th) lpT = setTimeout(() => {
      eat = true;
      if (st) st.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: e.clientX, clientY: e.clientY }));
      else { const t = S.tracks[[...th.parentNode.children].indexOf(th)]; if (t) trackMenu(t, e.clientX, e.clientY); }
    }, 450);
  }, true);
  document.addEventListener('pointermove', (e) => { if (d0 && Math.hypot(e.clientX - d0.x, e.clientY - d0.y) > 9) clearTimeout(lpT); }, true);
  const keyUp = (e) => { clearTimeout(lpT); const l = keys.get(e.pointerId); if (l) { keys.delete(e.pointerId); Live.up(l); } };
  document.addEventListener('pointercancel', (e) => { keyUp(e); d0 = null; tapLast = null; }, true);
  document.addEventListener('pointerup', keyUp, true);
  document.addEventListener('pointerup', (e) => {                    // après les réactions normales de l'élément
    if (e.pointerType !== 'touch' || !d0) return;
    const p = { x: e.clientX, y: e.clientY, t: performance.now() }, moved = Math.hypot(p.x - d0.x, p.y - d0.y) > 12 || eat; d0 = null;
    if (moved) { tapLast = null; return; }
    if (tapLast && p.t - tapLast.t < 330 && Math.hypot(p.x - tapLast.x, p.y - tapLast.y) < 26) {
      tapLast = null; const el = document.elementFromPoint(p.x, p.y);
      if (el) el.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y }));
    } else tapLast = p;
  });
  ['dblclick', 'contextmenu'].forEach((n) => document.addEventListener(n, (e) => { if (e.isTrusted && touch) { e.preventDefault(); e.stopImmediatePropagation(); } }, true));
  document.addEventListener('click', (e) => {
    const live = e.isTrusted && touch && Live.on && e.target.closest('#bKeys .bkey, #bHit');   // déjà jouée au toucher
    if (eat || live) { eat = false; e.preventDefault(); e.stopImmediatePropagation(); }
  }, true);

  function trackMenu(t, x, y) {
    selectTrack(t.id);
    menu(x, y, [
      ['✎ Renommer', () => renameTrack(t)],
      [t.arm ? '● Désarmer le micro' : '● Armer pour le micro', () => armTrack(t, !t.arm)],
      ['Son au centre', () => { History.push(); t.pan = 0; applyMix(); Mix.refresh(t.id); }],
      ['🗑 Supprimer la piste', () => deleteTrack(t), 'danger'],
    ]);
  }
  const menu = (x, y, items, wide) => {
    const m = $('ctxMenu'); m.classList.toggle('wide', !!wide); m.style.left = m.style.top = '0';   // mesuré depuis le coin, sinon il se tasse contre le bord
    showCtx(x, y, items.map((i) => i && [i[0], '', i[1], i[2]]));
  };
  const ctx0 = TL.context;
  TL.context = function (e) { const m = $('ctxMenu'); m.classList.remove('wide'); m.style.left = m.style.top = '0'; ctx0.call(this, e); };
  const at = (b) => { const r = b.getBoundingClientRect(); return [r.left, r.bottom + 4]; };

  /* ============================================================
     3. PROJETS GARDÉS DANS LE TÉLÉPHONE (IndexedDB) — remplace les boîtes « Ouvrir / Enregistrer » de Windows
     ============================================================ */
  const DB = {
    d: null,
    open() { return this.d ||= new Promise((ok, no) => { const r = indexedDB.open('saint-teh-pc', 1); r.onupgradeneeded = () => r.result.createObjectStore('f'); r.onsuccess = () => ok(r.result); r.onerror = () => { this.d = null; no(r.error); }; }); },
    async run(mode, fn) { const d = await this.open(); return new Promise((ok, no) => { const t = d.transaction('f', mode), q = fn(t.objectStore('f')); t.oncomplete = () => ok(q.result); t.onerror = t.onabort = () => no(t.error || new Error('mémoire du téléphone pleine ?')); }); },
    get(k) { return this.run('readonly', (s) => s.get(k)); },
    put(k, v) { return this.run('readwrite', (s) => s.put(v, k)); },
    del(k) { return this.run('readwrite', (s) => s.delete(k)); },
    keys() { return this.run('readonly', (s) => s.getAllKeys()); },
  };
  /* copie de travail : écrite 3 s après chaque modification, reprise telle quelle au prochain passage en mode PC */
  const Auto = {
    t: 0, need: false, busy: false, ready: false,
    soon() { this.need = true; clearTimeout(this.t); this.t = setTimeout(() => this.write(), 3000); },
    async write(now) {
      if (!this.ready || !this.need) return;
      if (this.busy || S.recording || S.noteRec || (S.playing && !now)) { this.soon(); return; }
      this.busy = true; this.need = false; clearTimeout(this.t);
      try {
        if (!S.tracks.length) await DB.del('auto');
        else { const data = await Proj.serialize(); await DB.put('auto', { data, name: S.name, path: Proj.path, dirty: S.dirty }); }
      } catch (err) { J.err('copie de travail : ' + (err && err.message)); }
      this.busy = false;
    },
  };
  function sheet(title, fill) {      // petite fenêtre ; renvoie la valeur passée à close()
    return new Promise((res) => {
      const d = mk('dialog', 'dlg'); d.append(mk('h2', '', title)); let val = null;
      const close = (v) => { val = v; d.close(); };
      d.onclose = () => { d.remove(); res(val); };
      fill(d, close); document.body.append(d); d.showModal();
    });
  }
  /* un fichier à sortir du téléphone : le partage de l'iPhone exige un toucher juste avant, d'où la fenêtre */
  function shareFile(f) {
    const can = navigator.canShare && navigator.canShare({ files: [f] });
    return sheet('Fichier prêt', (d, close) => {
      d.append(mk('p', 'hint', `${f.name} · ${(f.size / 1048576).toFixed(1)} Mo`));
      const a = mk('div', 'actions');
      a.append(btn('Fermer', () => close(false)), btn(can ? '📤 Envoyer / Enregistrer' : '⬇ Télécharger', async () => {
        if (!can) { downloadBlob(f, f.name); close(true); return; }
        try { await navigator.share({ files: [f] }); close(true); } catch (err) { if (err.name !== 'AbortError') { downloadBlob(f, f.name); close(true); } }
      }, 'btn primary'));
      d.append(a);
    });
  }
  let picked = null;                 // nom du projet choisi dans la liste
  window.studioHost = {
    isPhone: true, log() {}, setDirty() { Auto.soon(); },
    async saveFile({ name, data, path }) {
      if (!/\.ststudio$/.test(name)) return (await shareFile(new File([data], name, { type: 'audio/wav' }))) ? {} : { canceled: true };
      let n = path && path.replace(/^📱 /, '');
      if (!n) {
        n = await ask('Nom du projet', name.replace(/\.ststudio$/, '')); n = n && safeName(n);
        if (!n) return { canceled: true };
        if ((await DB.keys()).includes('p:' + n) && !confirm(`« ${n} » existe déjà. Le remplacer ?`)) return { canceled: true };
      }
      try { await DB.put('p:' + n, { data: new Blob([data]), when: Date.now() }); } catch (err) { return { error: err.message }; }
      return { path: '📱 ' + n, name: n + '.ststudio' };
    },
    async openFile() {
      const list = [];
      for (const k of await DB.keys()) if (String(k).startsWith('p:')) { const v = await DB.get(k); list.push({ k, n: k.slice(2), ...v }); }
      list.sort((a, b) => b.when - a.when);
      const r = await sheet('Mes projets (dans ce téléphone)', (d, close) => {
        if (!list.length) d.append(mk('p', 'hint', 'Aucun projet sauvegardé pour l\'instant : ☰ → Sauver.'));
        list.forEach((p) => {
          const row = mk('div', 'telproj');
          row.append(btn(`${p.n}  ·  ${new Date(p.when).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' })}`, () => close(p)),
            btn('🗑', async () => { if (confirm(`Supprimer « ${p.n} » du téléphone ?`)) { await DB.del(p.k); row.remove(); } }));
          d.append(row);
        });
        const a = mk('div', 'actions');
        a.append(btn('📂 Fichier du PC (.ststudio)', () => { close(null); $('fileProj').click(); }), btn('Fermer', () => close(null))); d.append(a);
      });
      if (!r) return { canceled: true };
      picked = r.n;
      return { data: r.data, name: r.n + '.ststudio', path: '📱 ' + r.n };
    },
  };
  Proj.startAutosave = () => {};
  Proj.clearAutosave = () => Auto.soon();       // sauver ne vide pas la copie de travail : on la garde à jour
  const load0 = Proj.load, ser0 = Proj.serialize;
  Proj.load = async function (f) {
    const mine = picked != null; picked = null;
    await load0.call(this, f);
    S.view.trackH = TRACK_H; TL.clampScroll(); Bus.emit('tracks');
    if (!/^recuperation-auto/.test(f.name)) { S.name = f.name.replace(/\.(ststudio|json)$/i, ''); if (!mine) this.path = null; }
    markDirty(false); view('arr');
  };
  Proj.serialize = async function () { return (await ser0.call(this)).replace(`"trackH":${TRACK_H}`, '"trackH":78'); };   // hauteur normale si le projet part sur le PC
  Proj.offerRecovery = async function () {
    try {
      const a = await DB.get('auto');
      if (a && a.data) { await Proj.load(new File([a.data], 'recuperation-auto.ststudio')); S.name = a.name; Proj.path = a.path; markDirty(a.dirty); status(`« ${a.name} » repris là où tu l'avais laissé`, 5000); }
    } catch (err) { status('Projet précédent illisible : ' + (err && err.message), 8000); }
    Auto.ready = true; Auto.need = false; clearTimeout(Auto.t);
    Phone.apply();
  };
  async function sendProject() {
    status('Préparation du projet…', 0);
    const f = new File([await Proj.serialize()], safeName(S.name) + '.ststudio', { type: 'application/json' });
    status('Sur le PC : Studio → Ouvrir', 6000); shareFile(f);
  }

  /* ============================================================
     4. LE SAINT TEH → MODE PC, en direct (même téléphone : pas besoin de code ni d'Internet)
     ============================================================ */
  const Phone = {
    str: '', done: '', song: [], bpm: 0,
    apply() {
      if (!Auto.ready || !this.str || this.str === this.done) return;
      this.done = this.str;
      try {
        const j = JSON.parse(this.str), items = parseSaintTeh(j) || [], tp = j.song && j.song.P && +j.song.P.tempo;
        this.song = items.filter((i) => i.from === 'morceau'); this.bpm = tp >= 0 && tp <= 1 ? Math.round(60 + tp * 140) : 0;
        STSync.toFolder(items);
        const f = STImp.folders.find((x) => x.cloud); if (f) { f.name = '📱 Mon Saint Teh'; Lib.render(); }
      } catch (err) { J.err('contenu du Saint Teh : ' + (err && err.message)); }
    },
    async pose() {                   // le morceau en cours : une piste par instrument
      if (!this.song.length) { status('Aucune note de basse, synthé ou voix dans Le Saint Teh pour l\'instant'); return; }
      History.push();
      if (!S.tracks.length && this.bpm) setBpm(this.bpm, false);
      const bpb = beatsPerBar(), at = Math.floor(S.pos / bpb + 1e-6) * bpb;
      S.sel.clear();
      for (const it of this.song) {
        const c = isVoice(it) ? await voiceClip(it, at) : STImp.makeClip(it, at);
        const t = newTrack(it.label.replace(' (morceau)', '')); S.tracks.push(t); t.clips.push(c);
      }
      syncTrackNodes(); Bus.emit('tracks'); Bus.emit('edit'); Bus.emit('sel'); relaunch();
      view('arr'); TL.zoomFit(); status(`${this.song.length} piste(s) posée(s) depuis Le Saint Teh`);
    },
  };
  STImp.saveFolders = function () { try { localStorage.setItem('sts-stfolders', JSON.stringify(this.folders.filter((f) => !f.cloud))); } catch (_) {} };   // le dossier direct est refait à chaque ouverture : il ne prend pas la place des sauvegardes de l'appli
  STSync.code = '';                  // ici la synchro par Internet ne sert pas

  /* ---------- bibliothèque : toucher = écouter, ＋ = poser (le glisser-déposer n'existe pas au doigt) ---------- */
  const lib0 = Lib.render;
  Lib.render = function () {
    lib0.call(this);
    $('libList').querySelectorAll('.libitem').forEach((d) => { d.draggable = false; const b = btn('＋', (e) => { e.stopPropagation(); addMenu(d, b); }, 'teladd'); b.setAttribute('aria-label', 'Poser sur la timeline'); d.append(b); });
  };
  function keyOf(d) {                // la clé que Studio aurait mise dans le glisser-déposer
    let k = ''; const e = new Event('dragstart'); e.dataTransfer = { setData(_, v) { k = v; } }; d.dispatchEvent(e); return k;
  }
  async function place(key, ti, beat) {
    const r = TL.cv.getBoundingClientRect(), was = root.dataset.tv;
    await TL.drop({ clientX: r.left + TL.bx(beat), clientY: r.top + TL.ty(ti) + S.view.trackH / 2, altKey: true, dataTransfer: { getData: () => key, files: [] } });
    if (root.dataset.tv === was) view('arr');
    if (S.tracks[ti]) selectTrack(S.tracks[ti].id);
    S.view.scrollY = clamp(S.view.scrollY, (ti + 1) * S.view.trackH - (TL.h - HEAD_H) + 50, ti * S.view.trackH); TL.clampScroll();
    const x = TL.bx(beat); if (x < 0 || x > TL.w - 40) S.view.scrollX = Math.max(0, beat * S.view.pxPerBeat - TL.w * 0.25);
    TL.dirty = true; Bus.emit('scroll'); relaunch();
  }
  function addMenu(d, b) {
    const key = keyOf(d); if (!key) return;
    const bpb = beatsPerBar(), at0 = Math.floor(S.pos / bpb + 1e-6) * bpb, t = trackById(S.selTrack), ti = t ? S.tracks.indexOf(t) : -1;
    if (ti < 0) { place(key, S.tracks.length, at0); return; }
    const st = TL.gridStep() || 0.25, end = t.clips.length ? Math.ceil(Math.max(...t.clips.map(clipAudEnd)) / st - 1e-6) * st : 0;
    menu(...at(b), [
      ['Nouvelle piste', () => place(key, S.tracks.length, at0)],
      [`« ${esc(t.name)} » · à la suite`, () => place(key, ti, end)],
      [`« ${esc(t.name)} » · mesure ${Math.floor(at0 / bpb) + 1}`, () => place(key, ti, at0)],
    ]);
  }

  /* ---------- son de l'iPhone : débloqué au toucher, même en mode silencieux ; micro rendu en sortant ---------- */
  let quiet = null, shown = true;
  const session = (type) => [window, parent].forEach((w) => { try { if (w.navigator.audioSession) w.navigator.audioSession.type = type; } catch (_) {} });
  function unlock() {
    if (!shown) return;
    if (E.ctx && E.ctx.state !== 'running' && E.ctx.state !== 'closed') E.ctx.resume().catch(() => {});
    try {
      if (!quiet) {
        const n = 4000, b = new Uint8Array(44 + n).fill(128), v = new DataView(b.buffer), w = (o, s) => [...s].forEach((c, i) => { b[o + i] = c.charCodeAt(0); });
        w(0, 'RIFF'); v.setUint32(4, 36 + n, true); w(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 8000, true); v.setUint32(28, 8000, true); v.setUint16(32, 1, true); v.setUint16(34, 8, true); w(36, 'data'); v.setUint32(40, n, true);
        quiet = new Audio(URL.createObjectURL(new Blob([b], { type: 'audio/wav' }))); quiet.loop = true; if (!Rec.stream) session('playback');
      }
      if (quiet.paused) quiet.play().catch(() => {});
    } catch (_) {}
  }
  ['touchend', 'click'].forEach((n) => document.addEventListener(n, unlock, true));
  const prep0 = Rec.prepare;
  Rec.prepare = function () { if (!this.node) session('play-and-record'); return prep0.call(this); };
  Bus.on('transport', () => { const a = app(); if (S.playing && a) a.stopApp(); });      // un seul des deux joue à la fois

  /* appelé par Le Saint Teh */
  window.telApi = {
    phone(str) { Phone.str = str; Phone.apply(); },
    show(playing) { shown = true; if (playing) status('Le Saint Teh continue de jouer : ▶ passe la main au mode PC', 5000); },
    hide() {
      if (Live.rec) Live.recStop(); else if (S.recording) Rec.stop();
      if (S.playing) stop(true); Live.allOff(); shown = false;
      if (Rec.stream) { S.tracks.forEach((t) => { t.arm = false; }); Rec.reset(); session('playback'); Mix.refreshAll(); Bus.emit('arm'); }
      try { if (quiet) quiet.pause(); } catch (_) {}
      Auto.write(true);
    },
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) Auto.write(true); });

  /* ============================================================
     5. HABILLAGE (une fois Studio démarré)
     ============================================================ */
  window.addEventListener('DOMContentLoaded', () => {
    safeCapture(TL.cv);
    /* onglets */
    const rail = mk('nav', 'telrail'), leave = () => { const a = app(); if (a) a.close(); else location.href = '../../'; };
    const add = (ico, txt, fn, cls) => { const b = mk('button', cls); b.type = 'button'; b.innerHTML = `<b>${ico}</b>${txt}`; b.onclick = fn; rail.append(b); return b; };
    add('📱', 'Appli', leave, 'telexit').title = 'Revenir au Saint Teh';
    TABS.forEach(([v, i, t]) => { add(i, t, () => tab(v)).dataset.v = v; });
    $('app').prepend(rail); view('arr');

    /* barre du haut */
    $('bLoop').textContent = '🔁'; $('bEnd').textContent = '⚑'; $('selSnap').title = 'Grille';
    const bm = btn('☑', () => { multi = !multi; bm.setAttribute('aria-pressed', multi); status(multi ? 'Sélection multiple : touche plusieurs clips' : 'Sélection simple', 1800); }); bm.setAttribute('aria-pressed', false); bm.title = 'Sélection multiple';
    $('tCut').after(bm);
    const more = btn('☰', () => mainMenu(more), 'btn telmenu'); document.querySelector('.top').append(more);

    /* pistes */
    const plus = btn('＋ Piste', () => newMenu(plus), 'btn sm'); document.querySelector('.headtop').prepend(plus);
    const hl = $('headList'); let hy = null;
    hl.addEventListener('pointerdown', (e) => { if (e.pointerType === 'touch') hy = e.clientY; });
    hl.addEventListener('pointermove', (e) => { if (hy == null || e.pointerType !== 'touch') return; S.view.scrollY -= e.clientY - hy; hy = e.clientY; TL.clampScroll(); TL.dirty = true; Bus.emit('scroll'); });
    ['pointerup', 'pointercancel'].forEach((n) => document.addEventListener(n, () => { hy = null; }, true));

    const lane = $('lane'), empty = mk('div', 'telempty'), bar = mk('div', 'telsel');
    empty.append(mk('p', '', 'Projet vide : par quoi on commence ?'), btn('📱 Poser mon morceau', () => Phone.pose(), 'btn primary'), btn('+ Kick', () => addBassTrack('drum', 'bd')), btn('+ Basse', () => addBassTrack('bass')), btn('+ Synthé', () => addBassTrack('synth')), btn('📚 Sons', () => tab('lib')));
    const act = (t, title, fn) => { const b = btn(t, fn); b.title = title; bar.append(b); return b; };
    const bEdit = act('✎', 'Éditer', () => tab('ed'));
    act('⧉', 'Dupliquer à la suite', duplicateSel);
    act('✂', 'Couper à la tête de lecture', () => { const n = S.tracks.reduce((a, t) => a + t.clips.length, 0); splitSelAtPlayhead(); if (S.tracks.reduce((a, t) => a + t.clips.length, 0) === n) status('Place d\'abord la tête de lecture (règle du haut) sur le clip'); });
    act('🔁', 'Boucler sur la sélection', () => { const l = selClips(); if (!l.length) return; History.push(); S.loop.a = Math.min(...l.map((f) => f.clip.start)); S.loop.b = Math.max(...l.map((f) => clipEnd(f.clip))); setLoop(true); });
    act('⋯', 'Plus', (e) => { const f = selClips()[0]; if (!f) return; const r = TL.cv.getBoundingClientRect(); TL.context(ev(e, { clientX: r.left + clamp(TL.bx(f.clip.start) + 6, 0, TL.w), clientY: r.top + TL.ty(S.tracks.indexOf(f.track)) + S.view.trackH / 2 })); });
    act('🗑', 'Supprimer', deleteSel);
    lane.append(empty, bar);
    const refresh = () => { const l = selClips(); empty.hidden = S.tracks.length > 0; bar.hidden = !l.length; bEdit.hidden = !l.some((f) => Bass.isBass(f.clip)); };
    ['sel', 'edit', 'tracks'].forEach((n) => Bus.on(n, refresh)); refresh();

    /* messages : bulle en haut, avec les mots du téléphone */
    const st = $('status'); document.body.append(st);
    const WORDS = [[/Ctrl\+Z/g, '↶'], [/Ctrl\+V les colle/g, 'appui long → Coller les met'], [/[Dd]ouble-clic/g, 'double toucher'], [/clic droit/g, 'appui long'], [/[Cc]lique/g, 'touche'], [/[Cc]lic sur /g, 'toucher '], [/[Cc]lic /g, 'toucher '], [/[Gg]lisse-(le|la|les) sur la timeline/g, 'touche ＋ pour le poser'], [/ \(REC, ² ou Espace pour arrêter\)/g, ' (● REC pour arrêter)'], [/Clavier live : .*/g, 'En direct : joue sur les touches, ● REC pour enregistrer'], [/avec Ctrl\+S/g, 'avec ☰ → Sauver']];
    const words = () => { const t = st.textContent, n = WORDS.reduce((a, [r, w]) => a.replace(r, w), t); if (n !== t) st.textContent = n; st.classList.toggle('off', !t || t.startsWith('Prêt')); };
    new MutationObserver(words).observe(st, { childList: true, characterData: true, subtree: true }); words();
    $('fileProj').removeAttribute('accept'); $('fileST').removeAttribute('accept');       // l'iPhone grise les extensions qu'il ne connaît pas
  });

  function newMenu(b) {
    menu(...at(b), [['Basse 303', () => addBassTrack('bass')], ['Synthé', () => addBassTrack('synth')], ['Boîte à rythme', () => addBassTrack('drum', 'bd')], ['Piste audio (micro, sons)', () => addTrack()], ['📱 Mon morceau du Saint Teh', () => Phone.pose()]]);
  }
  function mainMenu(b) {
    const a = app(), on = (v, t) => (v ? '✓ ' : '　') + t, press = (id) => () => $(id).click();
    menu(innerWidth, 4, [
      ['💾 Sauver', () => Proj.save()], ['💾 Sauver sous…', () => Proj.save(true)], ['📂 Mes projets…', () => Proj.open()], ['🆕 Nouveau projet', () => Proj.newProject()],
      ['📤 Envoyer vers le PC', sendProject], ['🎧 Exporter en WAV', () => Proj.exportWav()],
      ['📱 Poser mon morceau', () => Phone.pose()], ['🎵 Importer un son', press('bImport')], ['🎼 Importer .mid / .json', press('bImpST')],
      [on(S.metro, 'Métronome'), press('bMetro')], [on(S.countIn, 'Décompte avant ●'), press('bCount')], [on(Rec.monitor, 'Retour micro'), press('bMon')], [on(S.follow && !TL.followPaused, 'Suivre la lecture'), press('bFollow')],
      [`　Mesure ${S.sigNum}/${S.sigDen}…`, () => menu(innerWidth, 4, [...$('selSig').options].map((o) => [o.value, () => { $('selSig').value = o.value; $('selSig').dispatchEvent(new Event('change')); }]))],
      ['⚙ Réglages audio', press('bSettings')], ['◐ Thème clair / sombre', press('bTheme')],
      a && [on(a.auto(), 'Ouvrir en tournant l\'iPhone'), () => { a.setAuto(!a.auto()); status(a.auto() ? 'Le mode PC s\'ouvre quand tu tournes l\'iPhone' : 'Le mode PC s\'ouvre seulement avec le bouton « 🖥 Mode PC »', 5000); }],
    ].filter(Boolean), true);
  }
})();
