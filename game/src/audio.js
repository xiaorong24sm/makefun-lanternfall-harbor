// Synthesised harbour audio: no samples, no network, everything is
// oscillators and filtered noise. Layers: surf and foghorn ambience, a
// slow chord-pad + bass + sparse melody score that changes mood per night
// (calm / storm / dawn) and tightens in the last 10% before par, plus
// footsteps, crystallising bridges, mirror chimes, gates and bells.

export class HarbourAudio {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.volume = 0.8; // comfort level, 0..1 (mute is separate)
    this.master = null;
    this.waveGain = null;
    this.hornTimer = 14;
    this.mood = 'calm';       // calm | storm | dawn
    this.tension = false;     // last 10% before par
    this.barTimer = 0;        // seconds until the next chord bar
    this.barIndex = 0;
    this.musicGain = null;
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
    this.master.gain.value = this.muted ? 0 : this.volume;
    this.master.connect(this.ctx.destination);
    this.musicGain = this.ctx.createGain();
    this.musicGain.gain.value = 0.9;
    this.musicGain.connect(this.master);
    this.startWaves();
    this.barTimer = 0.1;
  }

  setMuted(muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : this.volume;
  }

  setVolume(volume) {
    this.volume = Math.min(1, Math.max(0, Number(volume) || 0));
    if (this.master && !this.muted) this.master.gain.value = this.volume;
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

  tone(freq, { type = 'sine', dur = 0.3, gain = 0.12, slideTo = null, delay = 0, bus = null, attack = 0.012 } = {}) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, t0 + dur);
    g.gain.setValueAtTime(0, t0);
    g.gain.linearRampToValueAtTime(gain, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g).connect(bus || this.master);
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
    // One soft footfall; two of these sound per cell walked.
    if (onBridge) {
      this.tone(1180 + Math.random() * 240, { type: 'triangle', dur: 0.13, gain: 0.028 });
      this.noiseBurst({ dur: 0.08, gain: 0.018, freq: 2400 });
    } else {
      this.noiseBurst({ dur: 0.07, gain: 0.032, freq: 500 });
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

  oilPickup(step = 0) {
    // Pitch ladder: each flask this night rings a semitone-step
    // higher, so progress is audible without looking at the counter.
    const k = Math.pow(2, Math.min(Math.max(step, 0), 8) / 12);
    this.tone(660 * k, { type: 'triangle', dur: 0.18, gain: 0.09, slideTo: 990 * k });
    this.tone(1320 * k, { type: 'sine', dur: 0.3, gain: 0.06, delay: 0.08 });
  }

  portal() {
    // Whoosh through the ring: a rising sweep folded back down,
    // distinct from the prism shimmer it used to borrow.
    this.tone(440, { type: 'sine', dur: 0.34, gain: 0.07, slideTo: 1320 });
    this.tone(1320, { type: 'sine', dur: 0.3, gain: 0.05, slideTo: 660, delay: 0.16 });
    this.noiseBurst({ dur: 0.3, gain: 0.03, freq: 1800, q: 1.4 });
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


  gateClose() {
    this.tone(587, { type: 'triangle', dur: 0.32, gain: 0.045 });
    this.tone(392, { type: 'triangle', dur: 0.38, gain: 0.05, delay: 0.08 });
    this.noiseBurst({ dur: 0.14, gain: 0.025, freq: 600 });
  }

  meltWarning() {
    // The afterglow under the keeper is about to die: a soft double tick.
    this.tone(1560, { type: 'sine', dur: 0.07, gain: 0.035 });
    this.tone(1175, { type: 'sine', dur: 0.09, gain: 0.035, delay: 0.11 });
  }

  heartbeat() {
    this.tone(62, { type: 'sine', dur: 0.16, gain: 0.16, slideTo: 48 });
    this.tone(58, { type: 'sine', dur: 0.13, gain: 0.11, slideTo: 45, delay: 0.17 });
  }

  overPar() {
    // One low, resigned toll: the lamp for par is gone, no more flashing.
    this.tone(262, { type: 'triangle', dur: 0.9, gain: 0.07 });
    this.tone(196, { type: 'triangle', dur: 1.1, gain: 0.06, delay: 0.16 });
  }

  alarm() {
    // Caught by the warden: two hard brass notes, no splash.
    this.tone(466, { type: 'square', dur: 0.16, gain: 0.045 });
    this.tone(466, { type: 'square', dur: 0.22, gain: 0.045, delay: 0.18 });
    this.tone(233, { type: 'triangle', dur: 0.5, gain: 0.06, delay: 0.05, slideTo: 175 });
  }

  fail() {
    // Falling in: a descending sigh under the splash.
    this.tone(392, { type: 'triangle', dur: 0.55, gain: 0.06, slideTo: 196 });
    this.tone(294, { type: 'sine', dur: 0.7, gain: 0.045, slideTo: 147, delay: 0.12 });
  }

  victory(lamps = 1, finale = false) {
    // Exit bell plus a rising jingle; more lamps, brighter and longer.
    this.bell();
    const scale = [523.25, 587.33, 659.25, 783.99, 880, 1046.5];
    const notes = finale ? scale : scale.slice(0, 2 + lamps);
    notes.forEach((f, i) => {
      this.tone(f, { type: 'triangle', dur: 0.55, gain: 0.07, delay: 0.1 + i * 0.13 });
      this.tone(f * 2, { type: 'sine', dur: 0.35, gain: 0.025, delay: 0.1 + i * 0.13 });
    });
    if (lamps >= 3 || finale) {
      [261.63, 329.63, 392, 523.25].forEach((f) =>
        this.tone(f, { type: 'triangle', dur: 1.8, gain: 0.04, delay: 0.85, attack: 0.05 }));
    }
    if (finale) {
      // The whole watch, resolved: a slow dawn cadence over the bell.
      [[349.23, 440, 523.25], [392, 493.88, 587.33], [261.63, 329.63, 392, 523.25]]
        .forEach((chord, i) => chord.forEach((f) =>
          this.tone(f, { type: 'triangle', dur: 2.4, gain: 0.038, delay: 1.5 + i * 0.9, attack: 0.08 })));
    }
  }

  setMood(mood) { this.mood = mood; }
  setTension(on) { this.tension = !!on; }

  // One bar of the score: pad chord + bass root + sparse melody notes.
  // Progressions (Hz): calm Dm-Bb-F-A, storm Dm-Eb-Bb-A (faster, darker),
  // dawn F-C-Dm-Bb (major lift). Tension adds a heartbeat pulse layer.
  playBar() {
    if (!this.ctx) return;
    const PROG = {
      calm: { bar: 4.6, chords: [[146.83, 220, 293.66, 349.23], [116.54, 174.61, 233.08, 293.66],
                                  [174.61, 261.63, 349.23, 440], [110, 164.81, 220, 277.18]] },
      storm: { bar: 3.4, chords: [[146.83, 220, 293.66, 349.23], [155.56, 233.08, 311.13, 392],
                                   [116.54, 174.61, 233.08, 293.66], [110, 164.81, 220, 277.18]] },
      dawn: { bar: 4.2, chords: [[174.61, 261.63, 349.23, 440], [130.81, 196, 261.63, 329.63],
                                  [146.83, 220, 293.66, 440], [116.54, 174.61, 233.08, 349.23]] },
    };
    const prog = PROG[this.mood] || PROG.calm;
    const chord = prog.chords[this.barIndex % prog.chords.length];
    const bus = this.musicGain;
    // Pad: two detuned triangles per chord tone, slow attack, low gain.
    for (const f of chord) {
      this.tone(f, { type: 'triangle', dur: prog.bar * 1.05, gain: 0.020, bus, attack: 0.7 });
      this.tone(f * 1.003, { type: 'sine', dur: prog.bar * 1.05, gain: 0.014, bus, attack: 0.9 });
    }
    // Bass root, then a fifth halfway through the bar.
    this.tone(chord[0] / 2, { type: 'sine', dur: prog.bar * 0.55, gain: 0.075, bus, attack: 0.04 });
    this.tone(chord[0] * 0.75, { type: 'sine', dur: prog.bar * 0.4, gain: 0.045, bus, delay: prog.bar / 2, attack: 0.04 });
    // Sparse melody: pentatonic plucks on chord tones, never every bar.
    const melody = [chord[2] * 2, chord[3] * 2, chord[1] * 2, chord[2] * 2.5];
    const pattern = [0, -1, 1, -1, 2, -1, 1, 3][this.barIndex % 8];
    if (pattern >= 0) {
      this.tone(melody[pattern], { type: 'sine', dur: 1.4, gain: 0.032, bus, delay: prog.bar * 0.25, attack: 0.02 });
      if (this.barIndex % 3 === 2) {
        this.tone(melody[(pattern + 1) % melody.length], { type: 'sine', dur: 1.1, gain: 0.024, bus, delay: prog.bar * 0.62, attack: 0.02 });
      }
    }
    if (this.tension) {
      // Nervous eighth-note pulse under the pad, heartbeat at bar start.
      this.heartbeat();
      for (let i = 0; i < 8; i++) {
        this.tone(chord[0] * 2, { type: 'triangle', dur: 0.09, gain: i % 2 ? 0.016 : 0.026, bus, delay: i * prog.bar / 8 });
      }
    }
    this.barIndex++;
    this.barTimer = prog.bar;
  }

  // Ambient scheduler: foghorn, surf already looping, and the score.
  update(dt) {
    if (!this.ctx || this.muted) return;
    this.barTimer -= dt;
    if (this.barTimer <= 0) this.playBar();
    this.hornTimer -= dt;
    if (this.hornTimer <= 0) {
      this.foghorn();
      this.hornTimer = 18 + Math.random() * 22;
    }
  }
}
