// Synthesised harbour audio: no samples, no network, everything is
// oscillators and filtered noise shaped into waves, foghorn, footsteps,
// crystallising light-bridges, mirror chimes and the exit bell.

export class HarbourAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
    this.waveGain = null;
    this.hornTimer = 14;
  }

  // Browsers require a gesture; call from the first click or keypress.
  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return;
    }
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    this.ctx = new AC();
    this.master = this.ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.8;
    this.master.connect(this.ctx.destination);
    this.startWaves();
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.8;
  }

  noiseBuffer(seconds = 2) {
    const ctx = this.ctx;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * seconds, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      // Pinkish noise: white noise through a one-pole lowpass.
      const white = Math.random() * 2 - 1;
      last = last * 0.94 + white * 0.06;
      data[i] = last * 3.2;
    }
    return buffer;
  }

  startWaves() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(4);
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 420;
    this.waveGain = ctx.createGain();
    this.waveGain.gain.value = 0.05;
    // Slow swell: an LFO breathing on the gain, like surf on the quay.
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 0.09;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 0.028;
    lfo.connect(lfoGain).connect(this.waveGain.gain);
    src.connect(filter).connect(this.waveGain).connect(this.master);
    src.start();
    lfo.start();
  }

  tone(freq, { type = 'sine', dur = 0.3, gain = 0.12, slideTo = null, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  noiseBurst({ dur = 0.25, gain = 0.1, freq = 900, q = 0.8, delay = 0 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer(1);
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(filter).connect(g).connect(this.master);
    src.start(t0);
    src.stop(t0 + dur + 0.05);
  }

  step(onBridge) {
    if (onBridge) {
      this.tone(1180 + Math.random() * 240, { type: 'triangle', dur: 0.16, gain: 0.045 });
      this.noiseBurst({ dur: 0.1, gain: 0.03, freq: 2400 });
    } else {
      this.noiseBurst({ dur: 0.09, gain: 0.05, freq: 500 });
    }
  }

  crystallise() {
    // A bridge cell freezing into light near the keeper.
    this.tone(1560, { type: 'sine', dur: 0.35, gain: 0.035 });
    this.tone(2340, { type: 'sine', dur: 0.28, gain: 0.02, delay: 0.04 });
  }

  mirrorChime() {
    this.tone(1046, { type: 'triangle', dur: 0.5, gain: 0.07 });
    this.tone(1568, { type: 'triangle', dur: 0.45, gain: 0.05, delay: 0.07 });
  }

  prismShimmer() {
    for (let i = 0; i < 4; i++) {
      this.tone(880 * Math.pow(1.335, i), { type: 'sine', dur: 0.4, gain: 0.04, delay: i * 0.06 });
    }
  }

  oilPickup() {
    this.tone(660, { type: 'triangle', dur: 0.18, gain: 0.09, slideTo: 990 });
    this.tone(1320, { type: 'sine', dur: 0.3, gain: 0.06, delay: 0.08 });
  }

  splash() {
    this.noiseBurst({ dur: 0.55, gain: 0.16, freq: 700, q: 0.5 });
    this.tone(220, { type: 'sine', dur: 0.4, gain: 0.08, slideTo: 90 });
  }

  bump() {
    this.tone(140, { type: 'triangle', dur: 0.12, gain: 0.06 });
  }

  gateOpen() {
    this.tone(392, { type: 'triangle', dur: 0.4, gain: 0.06 });
    this.tone(587, { type: 'triangle', dur: 0.4, gain: 0.05, delay: 0.09 });
  }

  bell() {
    // The exit bell: a struck bronze partial stack, three tolls.
    for (let i = 0; i < 3; i++) {
      const delay = i * 0.42;
      this.tone(523, { dur: 1.6, gain: 0.11, delay });
      this.tone(784, { dur: 1.1, gain: 0.05, delay });
      this.tone(1175, { dur: 0.7, gain: 0.03, delay });
    }
  }

  foghorn() {
    this.tone(98, { type: 'sawtooth', dur: 1.8, gain: 0.035 });
    this.tone(147, { type: 'sawtooth', dur: 1.8, gain: 0.02 });
  }

  uiClick() {
    this.tone(840, { type: 'triangle', dur: 0.08, gain: 0.04 });
  }

  // Ambient scheduler: a distant foghorn now and then.
  update(dt) {
    if (!this.ctx || this.muted) return;
    this.hornTimer -= dt;
    if (this.hornTimer <= 0) {
      this.foghorn();
      this.hornTimer = 18 + Math.random() * 22;
    }
  }
}
