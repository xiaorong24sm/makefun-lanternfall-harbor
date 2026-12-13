// Juice layer for Lanternfall Harbor: particles, rain that only shines
// inside the beam, floating score pops, ripples, film grain and vignette.
//
// Verbs table (action · frequency · tier): footfall/bump/crystallise ·
// constant · tiny (sound + 3 sparks, no shake); oil flask / tool fire ·
// a few per night · small (burst + ring + popup + squash + pitched
// chime); portal jump / last flask · rare · big (twin rings, whoosh,
// a breath of trauma); caught / road melted · rare · big (hit-stop,
// trauma^2 shake, edge flash, popup, alarm/splash); gate reached ·
// once · huge (staggered rings + two particle waves + capped flash +
// bells + lamp pops). Most frames stay calm; effects fire on the
// input/arrival frame and never change rules, hitboxes or timing —
// hit-stop is the one deliberate exception and stays under 60ms.
// The HUD is drawn after the shake transform is restored, so panels
// and numbers never shake. Flashes are single decays, never strobes
// (the urgency pulse runs ~1.4Hz); comfort settings scale or remove
// shake, flash, hit-stop, popup motion and particle counts.

import { project } from './render-world.js';
import { clamp, makeRng } from './prng.js';

// One table for every tier so feedback size is a deliberate choice at
// each call site, not a scatter of magic numbers. `particles` is the
// burst size before comfort scaling; trauma feeds the trauma^2 shake.
export const JUICE = {
  tiny: { particles: 3, trauma: 0, hitStop: 0, flash: 0 },
  small: { particles: 16, trauma: 0, hitStop: 0, flash: 0 },
  big: { particles: 30, trauma: 0.5, hitStop: 0.05, flash: 0 },
  huge: { particles: 60, trauma: 0, hitStop: 0.04, flash: 0.5 },
};

// Comfort scaling: reduced shake/flash (set by hand or inherited from
// prefers-reduced-motion) removes shake and hit-stop outright, kills
// the full-screen flash, and thins particles — the words, rings and
// sounds that carry the information stay.
export function comfortScale(settings = {}) {
  const reduced = !!(settings.reduceShake || settings.reduceFlash);
  return {
    reduced,
    shake: settings.reduceShake ? 0 : 1,
    flash: settings.reduceFlash ? 0 : 1,
    hitStop: reduced ? 0 : 1,
    particles: reduced ? 0.4 : 1,
    popupMotion: reduced ? 0.25 : 1,
  };
}

export class Particles {
  constructor() {
    this.items = [];
    this.rng = makeRng('lanternfall-fx');
  }

  spawn(x, y, z, opts = {}) {
    const {
      count = 10, color = '#F6E7A8', speed = 1.6, life = 0.7,
      size = 2.4, gravity = -3.2, spread = 1, delay = 0,
    } = opts;
    const n = Math.max(1, Math.round(count * (this.countScale || 1)));
    for (let i = 0; i < n; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const v = this.rng.range(0.25, 1) * speed;
      this.items.push({
        x, y, z,
        vx: Math.cos(a) * v * spread,
        vy: Math.sin(a) * v * spread,
        vz: this.rng.range(0.4, 1.5) * speed,
        life: life * this.rng.range(0.6, 1.15),
        age: -delay,
        color,
        size: size * this.rng.range(0.6, 1.3),
        gravity,
      });
    }
    if (this.items.length > 650) this.items.splice(0, this.items.length - 650);
  }

  ripple(x, y) {
    this.items.push({
      x, y, z: 1, vx: 0, vy: 0, vz: 0, life: 0.85, age: 0,
      color: 'rgba(210,228,224,0.8)', size: 3, gravity: 0, ripple: true,
    });
  }

  // Expanding ground ring: the shape layer of small/big/huge events.
  // It reads even with particles thinned and colour ignored, and a
  // delay staggers twin/triple rings without timers in game logic.
  ring(x, y, opts = {}) {
    const { color = '#F6E7A8', life = 0.55, delay = 0, radius = 30 } = opts;
    this.items.push({
      x, y, z: 1, vx: 0, vy: 0, vz: 0, life, age: -delay,
      color, size: radius, gravity: 0, ring: true,
    });
    if (this.items.length > 650) this.items.splice(0, this.items.length - 650);
  }

  update(dt) {
    for (const p of this.items) {
      p.age += dt;
      if (p.age < 0) continue; // delayed wave has not fired yet
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      p.vz += p.gravity * dt;
      if (p.z < 0 && !p.ripple) { p.z = 0; p.vz *= -0.35; }
    }
    this.items = this.items.filter((p) => p.age < p.life);
  }

  draw(ctx, view) {
    const s = view.scale;
    for (const p of this.items) {
      if (p.age < 0) continue;
      const f = 1 - p.age / p.life;
      const pos = project(view, p.x, p.y, p.z * 14);
      if (p.ring) {
        const grow = 1 - f * f;
        ctx.globalAlpha = clamp(f * 1.2, 0, 1);
        ctx.strokeStyle = p.color;
        ctx.lineWidth = (1 + f * 2.2) * s;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, (4 + grow * p.size) * s,
          (4 + grow * p.size) * 0.42 * s, 0, 0, 6.283);
        ctx.stroke();
        ctx.globalAlpha = 1;
      } else if (p.ripple) {
        ctx.strokeStyle = `rgba(210,228,224,${0.5 * f})`;
        ctx.lineWidth = 1.6 * s;
        ctx.beginPath();
        ctx.ellipse(pos.x, pos.y, (1 - f) * 26 * s + 4 * s, ((1 - f) * 26 * s + 4 * s) * 0.42, 0, 0, 6.283);
        ctx.stroke();
      } else {
        ctx.globalAlpha = clamp(f * 1.4, 0, 1);
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(pos.x, pos.y, p.size * s * (0.5 + f * 0.5), 0, 6.283);
        ctx.fill();
        ctx.globalAlpha = 1;
      }
    }
  }
}

// Floating text pops ("+ oil", "+5s") with an overshoot rise.
export class Popups {
  constructor() {
    this.items = [];
    this.motionScale = 1; // comfort: reduced motion calms rise + pop
  }

  add(x, y, text, color = '#F6E7A8') {
    this.items.push({ x, y, text, color, age: 0, life: 1.25 });
    if (this.items.length > 12) this.items.splice(0, this.items.length - 12);
  }

  update(dt) {
    for (const p of this.items) p.age += dt;
    this.items = this.items.filter((p) => p.age < p.life);
  }

  draw(ctx, view) {
    const s = view.scale;
    ctx.textAlign = 'center';
    for (const p of this.items) {
      const f = p.age / p.life;
      const m = this.motionScale == null ? 1 : this.motionScale;
      const rise = Math.sin(Math.min(f * 1.6, 1) * Math.PI * 0.5) * 34 * s * m;
      const pop = 1 + Math.sin(Math.min(f * 3, 1) * Math.PI) * 0.22 * m;
      const pos = project(view, p.x, p.y, 30);
      ctx.globalAlpha = clamp(1.3 - f * 1.3, 0, 1);
      ctx.font = `700 ${17 * s * pop}px Georgia, serif`;
      // Dark plate behind the words: popup text keeps >=4.5:1 contrast
      // even over the bright beam, instead of relying on a shadow.
      const tw = ctx.measureText(p.text).width;
      ctx.fillStyle = 'rgba(8,20,32,0.88)';
      ctx.beginPath();
      ctx.roundRect(pos.x - tw / 2 - 9 * s, pos.y - rise - 15 * s,
        tw + 18 * s, 23 * s, 8 * s);
      ctx.fill();
      ctx.strokeStyle = 'rgba(232,185,92,0.45)';
      ctx.lineWidth = 1.1 * s;
      ctx.stroke();
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, pos.x, pos.y - rise);
      ctx.globalAlpha = 1;
    }
  }
}

// Storm rain: streaks everywhere faintly, bright where the beam catches
// them — the lit cells decide, so rain literally shows the light's shape.
export function drawRain(ctx, state, view, t) {
  if (!state.level.storm) return;
  const s = view.scale;
  const rng = makeRng('storm-rain');
  // Reduced motion: fewer, slower streaks — the storm still reads,
  // the peripheral flicker does not.
  const reduced = state.settings &&
    (state.settings.reduceShake || state.settings.reduceFlash);
  const count = reduced ? 90 : 240;
  const speed = reduced ? 1.1 : 2.6;
  ctx.lineCap = 'round';
  for (let i = 0; i < count; i++) {
    const gx = rng.range(-2, state.level.w + 1);
    const gy = rng.range(-2, state.level.h + 1);
    const fall = ((t * speed + rng.next() * 3) % 3);
    const z = 90 - fall * 34;
    if (z < 0) continue;
    const p = project(view, gx, gy, z);
    const cellKey = Math.floor(gy) * state.level.w + Math.floor(gx);
    const inBeam = (state.lit.get(cellKey) || 0) > 0.05;
    ctx.strokeStyle = inBeam ? 'rgba(246,231,168,0.75)' : 'rgba(160,190,198,0.28)';
    ctx.lineWidth = (inBeam ? 1.7 : 1.1) * s;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(p.x - 3.4 * s, p.y + 11 * s);
    ctx.stroke();
  }
}

let grainCanvas = null;
function makeGrain() {
  const c = document.createElement('canvas');
  c.width = 180;
  c.height = 180;
  const g = c.getContext('2d');
  const img = g.createImageData(180, 180);
  const rng = makeRng('paper-grain');
  for (let i = 0; i < img.data.length; i += 4) {
    const v = 118 + Math.floor(rng.next() * 90);
    img.data[i] = v;
    img.data[i + 1] = v;
    img.data[i + 2] = v;
    img.data[i + 3] = 255;
  }
  g.putImageData(img, 0, 0);
  return c;
}

// Vignette over the world only (called before the HUD, so panels and
// numbers stay crisp): corners fall to deep ink, the harbour centre —
// keeper, beam, gate — keeps the light.
export function drawVignette(ctx, view, reduceFlash) {
  const { w, h } = view;
  const vg = ctx.createRadialGradient(
    w / 2, h * 0.46, Math.min(w, h) * 0.40,
    w / 2, h * 0.52, Math.max(w, h) * 0.76);
  vg.addColorStop(0, 'rgba(3,10,18,0)');
  vg.addColorStop(0.72, 'rgba(3,10,18,0.10)');
  vg.addColorStop(1, `rgba(3,10,18,${reduceFlash ? 0.36 : 0.50})`);
  ctx.fillStyle = vg;
  ctx.fillRect(0, 0, w, h);
}

// Paper grain: the print finish. The pattern is scaled by 1/dpr so a
// grain pixel is one device pixel at any display density, not a
// blurred 2x2 block on retina.
export function drawFinish(ctx, view, reduceFlash) {
  const { w, h } = view;
  if (!grainCanvas) grainCanvas = makeGrain();
  ctx.save();
  ctx.globalAlpha = reduceFlash ? 0.025 : 0.04;
  ctx.globalCompositeOperation = 'overlay';
  const pattern = ctx.createPattern(grainCanvas, 'repeat');
  const dpr = view.dpr || 1;
  if (pattern && pattern.setTransform && dpr !== 1) {
    pattern.setTransform(new DOMMatrix().scale(1 / dpr, 1 / dpr));
  }
  ctx.fillStyle = pattern;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}
