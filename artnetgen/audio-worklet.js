// ArtNetGen — analyse du son sur le FIL AUDIO dédié (AudioWorklet).
//  · Banc de filtres (pente 24 dB/octave, Linkwitz-Riley) : une chaîne passe-haut + passe-bas par bande
//    (Sub, Basses, Médiums, Aigus) → limites de bandes EXACTES, indépendantes de la finesse de la FFT.
//    Énergie de chaque bande envoyée toutes les 256 échantillons (≈ 5 ms à 48 kHz) → réaction rapide.
//  · FFT 2048 points (Blackman) toutes les 1024 échantillons, pour l'égaliseur 12 bandes.
//  · Les limites de bandes se changent à chaud : port.postMessage({ bands: { s:[lo,hi], b:…, m:…, h:… } }).
class AgnFFT extends AudioWorkletProcessor {
  constructor() {
    super();
    const N = 2048;
    this.sr = typeof sampleRate === 'number' ? sampleRate : 48000;
    this.N = N; this.ring = new Float32Array(N); this.pos = 0; this.fftCnt = 0;
    this.re = new Float32Array(N); this.im = new Float32Array(N);
    this.win = new Float32Array(N);
    for (let i = 0; i < N; i++) this.win[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (N - 1));
    this.rev = new Uint32Array(N);
    for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < 11; b++) { r = (r << 1) | (x & 1); x >>= 1; } this.rev[i] = r; }
    this.cs = new Float32Array(N / 2); this.sn = new Float32Array(N / 2);
    for (let k = 0; k < N / 2; k++) { this.cs[k] = Math.cos(2 * Math.PI * k / N); this.sn[k] = -Math.sin(2 * Math.PI * k / N); }

    this.BLK = 256; this.cnt = 0; this.sq = 0;
    this.acc = new Float64Array(4);
    this.edges = { s: [20, 55], b: [55, 160], m: [300, 2500], h: [3500, 12000] };
    this.setupFilters();
    this.pending = null;
    this.port.onmessage = (e) => { if (e.data && e.data.bands) { Object.assign(this.edges, e.data.bands); this.setupFilters(); } };
  }

  /** Biquad Butterworth (formules RBJ), forme directe transposée. */
  bq(type, f) {
    const w = 2 * Math.PI * Math.min(f, this.sr * 0.45) / this.sr, c = Math.cos(w), al = Math.sin(w) / (2 * Math.SQRT1_2);
    const a0 = 1 + al;
    const b0 = (type === 'lp' ? (1 - c) / 2 : (1 + c) / 2) / a0, b1 = (type === 'lp' ? 1 - c : -(1 + c)) / a0;
    return { b0, b1, b2: b0, a1: (-2 * c) / a0, a2: (1 - al) / a0, z1: 0, z2: 0 };
  }

  setupFilters() {
    this.chains = ['s', 'b', 'm', 'h'].map((k) => {
      const [lo, hi] = this.edges[k], L = [];
      if (lo > 15) L.push(this.bq('hp', lo), this.bq('hp', lo));            // 2 × 12 dB/oct = Linkwitz-Riley 24 dB/oct
      if (hi < this.sr * 0.45) L.push(this.bq('lp', hi), this.bq('lp', hi));
      return L;
    });
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (!ch) return true;
    const chains = this.chains, acc = this.acc;
    for (let i = 0; i < ch.length; i++) {
      const x = ch[i];
      this.ring[this.pos] = x; this.pos = (this.pos + 1) % this.N;
      this.sq += x * x;
      for (let c = 0; c < 4; c++) {
        let y = x;
        const L = chains[c];
        for (let j = 0; j < L.length; j++) {
          const f = L[j], o = f.b0 * y + f.z1;
          f.z1 = f.b1 * y - f.a1 * o + f.z2;
          f.z2 = f.b2 * y - f.a2 * o;
          y = o;
        }
        acc[c] += y * y;
      }
      if (++this.fftCnt >= 1024) { this.fftCnt = 0; this.pending = this.fft(); }
      if (++this.cnt >= this.BLK) {
        const n = this.cnt;
        const msg = { e: [acc[0] / n, acc[1] / n, acc[2] / n, acc[3] / n], r: Math.sqrt(this.sq / n), n };
        if (this.pending) { msg.p = this.pending; this.pending = null; }
        this.port.postMessage(msg, msg.p ? [msg.p.buffer] : []);
        acc.fill(0); this.sq = 0; this.cnt = 0;
      }
    }
    return true;
  }

  fft() {
    const N = this.N, re = this.re, im = this.im;
    for (let i = 0; i < N; i++) { const j = this.rev[i]; re[j] = this.ring[(this.pos + i) % N] * this.win[i]; im[j] = 0; }
    for (let size = 2; size <= N; size <<= 1) {
      const half = size >> 1, step = N / size;
      for (let i = 0; i < N; i += size) {
        for (let k = 0; k < half; k++) {
          const c = this.cs[k * step], sn = this.sn[k * step], a = i + k, b = a + half;
          const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        }
      }
    }
    const p = new Float32Array(N / 2), k2 = 1 / (N * N);
    for (let i = 0; i < N / 2; i++) p[i] = (re[i] * re[i] + im[i] * im[i]) * k2;
    return p;
  }
}
registerProcessor('agn-fft', AgnFFT);
