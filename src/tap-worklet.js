// Copies whatever flows through it to the main thread as 16-bit stereo, in blocks of 2048 frames.
class Tap extends AudioWorkletProcessor {
  constructor() { super(); this.buf = new Int16Array(4096); this.n = 0; }
  process(inputs) {
    const inp = inputs[0];
    if (!inp || !inp.length) return true;
    const L = inp[0], R = inp[1] || inp[0];
    for (let i = 0; i < L.length; i++) {
      const l = Math.max(-1, Math.min(1, L[i])), r = Math.max(-1, Math.min(1, R[i]));
      this.buf[this.n * 2] = l < 0 ? l * 32768 : l * 32767;
      this.buf[this.n * 2 + 1] = r < 0 ? r * 32768 : r * 32767;
      if (++this.n === 2048) { this.port.postMessage(this.buf.buffer, [this.buf.buffer]); this.buf = new Int16Array(4096); this.n = 0; }
    }
    return true;
  }
}
registerProcessor('tap', Tap);
