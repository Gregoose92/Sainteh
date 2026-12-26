'use strict';
/* ============================================================
   ENREGISTREUR (micro → clip)
   Capture brute par AudioWorklet : chaque bloc arrive avec son numéro
   d'échantillon sur l'horloge audio, on peut donc découper exactement au
   point d'entrée (punch) et compenser la latence aller-retour.
   ============================================================ */
// le processeur de capture est dans js/rec-worklet.js (chargé par audioWorklet.addModule)

const Rec = {
  stream: null, src: null, node: null, monGain: null, inMeter: null, monitor: false,
  live: null, L: [], R: [], startFrame: 0, take: 1, ready: null,

  async prepare() {
    if (this.node) return true;
    if (this.ready) return this.ready;
    this.ready = (async () => {
      const ctx = ensureCtx();
      try {
        const c = { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } };
        if (S.rec.deviceId) c.deviceId = { exact: S.rec.deviceId };
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: c });
      } catch (err) {
        status('Micro inaccessible : ' + (err.message || err.name), 8000); this.ready = null; return false;
      }
      await ctx.audioWorklet.addModule('js/rec-worklet.js');
      this.src = ctx.createMediaStreamSource(this.stream);
      this.node = new AudioWorkletNode(ctx, 'rec-tap', { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 2, channelCountMode: 'explicit' });
      const sink = ctx.createGain(); sink.gain.value = 0;
      this.src.connect(this.node); this.node.connect(sink); sink.connect(ctx.destination);
      this.node.port.onmessage = (e) => this.onChunk(e.data);
      this.monGain = ctx.createGain(); this.monGain.gain.value = 0; this.src.connect(this.monGain);
      this.inMeter = makeMeter(ctx, this.src);
      this.routeMonitor();
      const tr = this.stream.getAudioTracks()[0];
      status('Micro prêt : ' + (tr ? tr.label : ''), 4000);
      return true;
    })();
    return this.ready;
  },
  async reset() {   // changement de micro
    if (this.stream) this.stream.getTracks().forEach((t) => t.stop());
    if (this.src) this.src.disconnect();
    this.stream = this.src = this.node = null; this.ready = null;
    if (S.tracks.some((t) => t.arm)) await this.prepare();
  },
  routeMonitor() {
    if (!this.monGain) return;
    this.monGain.disconnect();
    const t = S.tracks.find((x) => x.arm);
    if (t && E.nodes.get(t.id)) this.monGain.connect(E.nodes.get(t.id).input);
    this.monGain.gain.setTargetAtTime(this.monitor && t ? 1 : 0, E.ctx.currentTime, 0.01);
  },
  inputLatency() {
    const tr = this.stream && this.stream.getAudioTracks()[0];
    const s = tr && tr.getSettings ? tr.getSettings() : {};
    return (typeof s.latency === 'number' ? s.latency : 0.01);
  },

  async start() {
    if (S.recording) return;
    let t = S.tracks.find((x) => x.arm) || trackById(S.selTrack);
    if (!t) t = addTrack('Voix');
    if (!t.arm) armTrack(t, true);
    if (!(await this.prepare())) return;
    const ctx = E.ctx, sr = ctx.sampleRate;
    if (S.playing) stop(false);
    const punch = S.pos, pre = S.countIn ? beatsPerBar() : 0;
    S.recording = true;
    E.countInEnd = pre ? punch : -Infinity;
    const { t0, tlA } = play(punch, pre); E.playFrom = punch;
    const recStart = t0 + (b2s(punch) - tlA);
    const lat = (ctx.baseLatency || 0) + (ctx.outputLatency || 0) + this.inputLatency() + S.rec.latencyMs / 1000;
    this.startFrame = Math.round((recStart + lat) * sr);
    this.L = []; this.R = [];
    this.live = { trackId: t.id, start: punch, samples: 0, sr, peaks: [], block: 1024, acc: 0, accN: 0 };
    this.node.port.postMessage(true);
    Bus.emit('transport');
    if (pre) this.countdown(punch);
    status(pre ? 'Décompte…' : '● Enregistrement', 0);
  },
  onChunk({ f, l, r }) {
    if (!S.recording || !this.live) return;
    const end = f + l.length; if (end <= this.startFrame) return;
    const k = Math.max(0, this.startFrame - f);
    const L = k ? l.subarray(k) : l, R = k ? r.subarray(k) : r;
    this.L.push(L); this.R.push(R);
    const lv = this.live;
    for (let i = 0; i < L.length; i++) {
      const v = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      if (v > lv.acc) lv.acc = v;
      if (++lv.accN >= lv.block) { lv.peaks.push(lv.acc); lv.acc = 0; lv.accN = 0; }
    }
    lv.samples += L.length;
    if (lv.samples > 0 && $('status').textContent.startsWith('Décompte')) status('● Enregistrement', 0);
  },
  countdown(punch) {
    const ov = document.createElement('div'); ov.className = 'countin'; ov.innerHTML = '<b></b>'; document.body.appendChild(ov);
    const b = ov.firstChild;
    const step = () => {
      if (!S.recording || S.pos >= punch - 0.02) { ov.remove(); return; }
      b.textContent = String(Math.ceil(punch - S.pos));
      requestAnimationFrame(step);
    };
    step();
  },
  stop() {
    if (!S.recording) return;
    this.node.port.postMessage(false);
    const lv = this.live; this.live = null;
    S.recording = false; E.countInEnd = -Infinity;
    stop(true);
    const n = lv ? lv.samples : 0;
    if (!lv || n < lv.sr * 0.05) { status('Enregistrement trop court, ignoré'); Bus.emit('transport'); return; }
    const ctx = E.ctx, ch = S.rec.stereo ? 2 : 1;
    const buf = ctx.createBuffer(ch, n, lv.sr);
    let o = 0;
    for (let i = 0; i < this.L.length; i++) {
      const a = this.L[i], b = this.R[i];
      if (ch === 1) { const d = buf.getChannelData(0); for (let j = 0; j < a.length && o + j < n; j++) d[o + j] = (a[j] + b[j]) * 0.5; }
      else { buf.getChannelData(0).set(a.subarray(0, Math.min(a.length, n - o)), o); buf.getChannelData(1).set(b.subarray(0, Math.min(b.length, n - o)), o); }
      o += a.length;
    }
    this.L = []; this.R = [];
    const t = trackById(lv.trackId);
    const name = `${t ? t.name : 'Prise'} · prise ${this.take++}`;
    const id = addBuffer(buf, name);
    History.push();
    const c = newClip(id, lv.start, { fadeIn: 0.006, fadeOut: 0.01 });
    if (t) t.clips.push(c);
    S.sel.clear(); S.sel.add(c.id);
    Lib.addUser(id, name);
    Bus.emit('edit'); Bus.emit('transport');
    status(`Prise enregistrée : ${(n / lv.sr).toFixed(1)} s`);
  },
  toggle() { if (S.recording) this.stop(); else this.start(); },
};
Bus.on('arm', () => Rec.routeMonitor());
Bus.on('tracks', () => Rec.routeMonitor());
