// ArtNetGen — analyse du son sur le FIL AUDIO dédié (AudioWorklet) : cadence parfaitement régulière,
// indépendante de l'interface. FFT 2048 points (fenêtre de Blackman), un spectre toutes les 1024 échantillons
// (≈ 47 fois/s à 48 kHz). Envoie au fil principal : puissance par case de fréquence + niveau RMS.
class AgnFFT extends AudioWorkletProcessor {
  constructor() {
    super();
    const N = 2048;
    this.N = N; this.hop = 1024;
    this.ring = new Float32Array(N); this.pos = 0; this.cnt = 0;
    this.re = new Float32Array(N); this.im = new Float32Array(N);
    this.win = new Float32Array(N);
    for (let i = 0; i < N; i++) this.win[i] = 0.42 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1)) + 0.08 * Math.cos(4 * Math.PI * i / (N - 1));
    this.rev = new Uint32Array(N);
    for (let i = 0; i < N; i++) { let r = 0, x = i; for (let b = 0; b < 11; b++) { r = (r << 1) | (x & 1); x >>= 1; } this.rev[i] = r; }
    this.cs = new Float32Array(N / 2); this.sn = new Float32Array(N / 2);
    for (let k = 0; k < N / 2; k++) { this.cs[k] = Math.cos(2 * Math.PI * k / N); this.sn[k] = -Math.sin(2 * Math.PI * k / N); }
  }

  process(inputs) {
    const ch = inputs[0] && inputs[0][0];
    if (ch) {
      for (let i = 0; i < ch.length; i++) {
        this.ring[this.pos] = ch[i];
        this.pos = (this.pos + 1) % this.N;
        if (++this.cnt >= this.hop) { this.cnt = 0; this.run(); }
      }
    }
    return true;
  }

  run() {
    const N = this.N, re = this.re, im = this.im;
    let s = 0;
    for (let i = 0; i < N; i++) {
      const x = this.ring[(this.pos + i) % N];
      s += x * x;
      const j = this.rev[i];
      re[j] = x * this.win[i]; im[j] = 0;
    }
    for (let size = 2; size <= N; size <<= 1) {               // FFT radix-2 en place
      const half = size >> 1, step = N / size;
      for (let i = 0; i < N; i += size) {
        for (let k = 0; k < half; k++) {
          const c = this.cs[k * step], sn = this.sn[k * step], a = i + k, b = a + half;
          const tr = re[b] * c - im[b] * sn, ti = re[b] * sn + im[b] * c;
          re[b] = re[a] - tr; im[b] = im[a] - ti;
          re[a] += tr; im[a] += ti;
        }
      }
    }
    const p = new Float32Array(N / 2), k2 = 1 / (N * N);
    for (let i = 0; i < N / 2; i++) p[i] = (re[i] * re[i] + im[i] * im[i]) * k2;
    this.port.postMessage({ p, r: Math.sqrt(s / N) }, [p.buffer]);
  }
}
registerProcessor('agn-fft', AgnFFT);
