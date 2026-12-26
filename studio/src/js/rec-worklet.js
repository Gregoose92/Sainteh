// Processeur de capture micro (thread audio)
class RecTap extends AudioWorkletProcessor {
  constructor(){ super(); this.on=false; this.n=0; this.L=new Float32Array(2048); this.R=new Float32Array(2048); this.f0=0;
    this.port.onmessage=(e)=>{ this.on=e.data; this.n=0; }; }
  process(inputs){
    const inp=inputs[0];
    if(this.on && inp && inp[0]){
      const l=inp[0], r=inp[1]||inp[0];
      if(this.n===0) this.f0=currentFrame;
      this.L.set(l,this.n); this.R.set(r,this.n); this.n+=l.length;
      if(this.n>=2048){ this.port.postMessage({f:this.f0,l:this.L.slice(0,this.n),r:this.R.slice(0,this.n)}); this.n=0; }
    }
    return true;
  }
}
registerProcessor('rec-tap', RecTap);
