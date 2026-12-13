// Juice layer for Lanternfall Harbor: particles, rain that only shines
// inside the beam, floating score pops, ripples, film grain and vignette.
// Feedback is tiered — small (step, crystallise), medium (oil, mirror),
// large (fall, dawn bell) — and every tier fires sound, motion and light
// together from the game logic; this module only draws the result.

import { project } from './render-world.js';
import { clamp, makeRng } from './prng.js';

export class Particles {
  constructor() {
    this.items = [];
    this.rng = makeRng('lanternfall-fx');
  }

  spawn(x, y, z, opts = {}) {
    const {
      count = 10, color = '#F6E7A8', speed = 1.6, life = 0.7,
      size = 2.4, gravity = -3.2, spread = 1,
    } = opts;
    for (let i = 0; i < count; i++) {
      const a = this.rng.range(0, Math.PI * 2);
      const v = this.rng.range(0.25, 1) * speed;
      this.items.push({
        x, y, z,
        vx: Math.cos(a) * v * spread,
        vy: Math.sin(a) * v * spread,
        vz: this.rng.range(0.4, 1.5) * speed,
        life: life * this.rng.range(0.6, 1.15),
        age: 0,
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

  update(dt) {
    for (const p of this.items) {
      p.age += dt;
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
      const f = 1 - p.age / p.life;
      const pos = project(view, p.x, p.y, p.z * 14);
      if (p.ripple) {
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
  }

  add(x, y, text, color = '#F6E7A8') {
    this.items.push({ x, y, text, color, age: 0, life: 1.25 });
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
      const rise = Math.sin(Math.min(f * 1.6, 1) * Math.PI * 0.5) * 34 * s;
      const pop = 1 + Math.sin(Math.min(f * 3, 1) * Math.PI) * 0.22;
      const pos = project(view, p.x, p.y, 30);
      ctx.globalAlpha = clamp(1.3 - f * 1.3, 0, 1);
      ctx.font = `700 ${17 * s * pop}px Georgia, serif`;
      ctx.fillStyle = 'rgba(6,18,30,0.75)';
      ctx.fillText(p.text, pos.x + 1.5, pos.y - rise + 1.5);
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
  ctx.lineCap = 'round';
  for (let i = 0; i < 240; i++) {
    const gx = rng.range(-2, state.level.w + 1);
    const gy = rng.range(-2, state.level.h + 1);
    const fall = ((t * 2.6 + rng.next() * 3) % 3);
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
