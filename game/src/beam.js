// Beam tracing for Lanternfall Harbor.
//
// The lighthouse throws a cone of light. We march a fan of rays across the
// cone; each ray walks cell to cell, losing energy to distance and far more
// to fog, stops dead on houses and sails (their shadow is simply where no
// ray arrives), folds off mirrors, and forks at a prism. A bridge cell is
// lit when any ray crosses it with energy to spare. The same trace returns
// the polyline segments the renderer draws as the volumetric beam, so what
// you see is exactly what holds your weight.

import { cellAt, BLOCKERS } from './levels.js';

export const BEAM_RANGE = 26;      // cells, before fog (20-wide harbours)
export const BEAM_HALF_ANGLE = 0.15; // radians of cone half-width
const RAYS = 49;
const STEP = 0.07;                 // march step, in cells
const MIN_ENERGY = 0.1;

// Reflect a direction off a mirror plate.
//   '/' plate runs NE-SW: eastbound light turns north.
//   '\' plate runs NW-SE: eastbound light turns south.
export function reflect(dirX, dirY, plate) {
  return plate === '/' ? [-dirY, -dirX] : [dirY, dirX];
}

function marchRay(level, ox, oy, angle, energy, fogBlobs, lit, segments, depth, fogImmune = false, seenMirrors = null) {
  let dx = Math.cos(angle);
  let dy = Math.sin(angle);
  let x = ox;
  let y = oy;
  let e = energy;
  let segStart = { x, y };
  let segEnergy = energy;
  let lastMirror = -1;
  const maxSteps = Math.ceil(BEAM_RANGE / STEP) + 4;
  for (let i = 0; i < maxSteps && e > MIN_ENERGY; i++) {
    x += dx * STEP;
    y += dy * STEP;
    const cx = Math.floor(x);
    const cy = Math.floor(y);
    const ch = cellAt(level, cx, cy);
    // Distance falloff, then fog: banks and drifting blobs drink the beam.
    e -= STEP / BEAM_RANGE;
    if (ch === 'F' && !fogImmune) e -= STEP * 0.07; // Fog Bell tool: fog lets go
    for (const blob of fogBlobs) {
      const ddx = x - blob.x;
      const ddy = y - blob.y;
      if (!fogImmune && ddx * ddx + ddy * ddy < blob.r * blob.r) e -= STEP * 0.09;
    }
    if (e <= MIN_ENERGY) break;
    if (x < -1.6 || y < -1.6 || x > level.w + 1.6 || y > level.h + 1.6) break;
    const key = cy * level.w + cx;
    if (ch === 'M' || ch === 'N') {
      if (key !== lastMirror && !(seenMirrors && seenMirrors.includes(key)) && depth < 3) {
        (seenMirrors = seenMirrors || []).push(key);
        segments.push({ x1: segStart.x, y1: segStart.y, x2: x, y2: y, energy: segEnergy });
        const [rx, ry] = reflect(dx, dy, ch === 'M' ? '/' : '\\');
        dx = rx; dy = ry;
        lastMirror = key;
        segStart = { x, y };
        segEnergy = e;
        lit.set(key, Math.max(lit.get(key) || 0, e));
        continue;
      }
    } else if (ch === 'P' && key !== lastMirror && depth < 3) {
      segments.push({ x1: segStart.x, y1: segStart.y, x2: x, y2: y, energy: segEnergy });
      lastMirror = key;
      // The prism forks the ray; the two children carry slightly less light.
      marchRay(level, x, y, Math.atan2(dy, dx) - 0.42, e * 0.92, fogBlobs, lit, segments, depth + 1, fogImmune, seenMirrors ? [...seenMirrors] : null);
      marchRay(level, x, y, Math.atan2(dy, dx) + 0.42, e * 0.92, fogBlobs, lit, segments, depth + 1, fogImmune, seenMirrors ? [...seenMirrors] : null);
      return;
    } else if (BLOCKERS.has(ch) && !(cx === level.lighthouse.x && cy === level.lighthouse.y)) {
      break; // house, sail or tower: the shadow starts here
    }
    if (cx >= 0 && cy >= 0 && cx < level.w && cy < level.h) {
      if (e > (lit.get(key) || 0)) lit.set(key, e);
    }
  }
  segments.push({ x1: segStart.x, y1: segStart.y, x2: x, y2: y, energy: segEnergy });
}

// Trace the whole cone at `angle`. Returns { lit: Map<key, energy>,
// segments: [...] } where segments are the centre-ray paths (for drawing)
// and lit covers every cell any ray in the cone touched.
export function traceBeam(level, angle, fogBlobs = [], opts = {}) {
  const lit = new Map();
  const segments = [];
  const ox = level.lighthouse.x + 0.5;
  const oy = level.lighthouse.y + 0.5;
  for (let i = 0; i < RAYS; i++) {
    const t = RAYS === 1 ? 0 : (i / (RAYS - 1)) * 2 - 1;
    const a = angle + t * BEAM_HALF_ANGLE;
    const edgeFade = 1 - Math.abs(t) * 0.35;
    // Only the centre ray and the two rim rays contribute drawn segments;
    // the rest exist to decide which cells are lit.
    const sink = (i === 0 || i === RAYS - 1 || i === (RAYS - 1) / 2) ? segments : [];
    marchRay(level, ox, oy, a, edgeFade, fogBlobs, lit, sink, 0, !!opts.fogImmune);
  }
  return { lit, segments };
}

// Can this cell ever be lit, at any beam angle? Used by the level validator.
export function cellLightable(level, x, y, samples = 360) {
  const key = y * level.w + x;
  for (let i = 0; i < samples; i++) {
    const { lit } = traceBeam(level, (i / samples) * Math.PI * 2);
    if (lit.has(key)) return true;
  }
  return false;
}
