// Isometric harbour diorama renderer for Lanternfall Harbor.
//
// Everything is procedural Canvas 2D: tapered striped lighthouse with
// gallery and lens room, fisher houses with pitched tile roofs and warm
// windows, moored boats with lantern reflections, reef rocks with foam,
// piers, buoys, stone quays with brick sides, and light-bridges that
// crystallise out of fog-water. One palette throughout: deep indigo night,
// fog teal-grey, warm lamp yellow, and a single vermilion accent that
// always means "the way out".

import { cellAt } from './levels.js';
import { clamp, lerp, makeRng } from './prng.js';
import { guardianAt, guardianPreview } from './guardian.js';

export const PAL = {
  ink: '#0B1D2E',
  deep: '#0E2739',
  water: '#123146',
  waterHi: '#1B4258',
  fog: '#7FA7A6',
  fogDim: '#4E6E72',
  stone: '#5D6B73',
  stoneDark: '#3E4C55',
  stoneLit: '#93A0A0',
  roof: '#31485C',
  roofLit: '#4A657C',
  wall: '#6B7A80',
  wallLit: '#A8B2AC',
  lamp: '#F6E7A8',
  lampDeep: '#E8B95C',
  vermilion: '#E2543C',
  vermilionDark: '#A83A28',
  wood: '#5C4632',
  woodLit: '#8A6B4A',
  paper: '#EFE6CF',
};

// Six night palettes cycled across the 124 nights: sky, water and the
// fog tint shift together so consecutive nights never look alike, while
// lamp gold and exit vermilion stay constant — colour language first.
export const NIGHT_PALETTES = [
  { sky: ['#081826', '#0B2233', '#102E42', '#0A1F30'], water: '#123146', waterHi: '#1B4258', fog: '127,167,166' },
  { sky: ['#06201E', '#0A2E2A', '#12403A', '#082622'], water: '#0F3833', waterHi: '#1B544A', fog: '140,190,175' },
  { sky: ['#1A1226', '#2A1A30', '#3A2438', '#160F22'], water: '#241A38', waterHi: '#382A52', fog: '190,160,175' },
  { sky: ['#120E2E', '#1D1742', '#2A2154', '#100C26'], water: '#1C1844', waterHi: '#2E2866', fog: '165,160,205' },
  { sky: ['#07242A', '#0C3438', '#14464A', '#082A2E'], water: '#103E42', waterHi: '#1D5E60', fog: '145,200,195' },
  { sky: ['#22344E', '#4E5468', '#96705E', '#27455C'], water: '#27455C', waterHi: '#3E647C', fog: '215,185,170' },
];
export const paletteFor = (level) =>
  NIGHT_PALETTES[(level.palette || 0) % NIGHT_PALETTES.length];

// Fit the 20x13 board into the canvas so the harbour itself fills the
// frame edge to edge: the maze spans ~97% of the width at 1280x720 and
// the dark-water corners shrink to slivers. The HUD rides over the
// corners; the lighthouse and exit pillar stay clear of the top.
export function makeView(w, h, level, safe = null) {
  // Safe-area insets (notch / home bar, read from CSS env() in main.js)
  // shrink and shift the design box; with no insets this is exactly
  // the old full-frame layout. One scaling policy everywhere: the
  // 1180x660 design box fits inside the safe box, centred.
  const sl = Math.min(Math.max(safe?.l || 0, 0), w * 0.2);
  const sr = Math.min(Math.max(safe?.r || 0, 0), w * 0.2);
  const st = Math.min(Math.max(safe?.t || 0, 0), h * 0.2);
  const sb = Math.min(Math.max(safe?.b || 0, 0), h * 0.2);
  const sw = w - sl - sr;
  const sh = h - st - sb;
  const scale = Math.min(sw / 1180, sh / 660);
  const sum = level.w + level.h;
  const tw = Math.min((sw * 0.995 * 2) / sum, (sh * 0.93 * 4) / sum);
  const th = tw / 2;
  const boardH = sum * th / 2;
  return {
    w, h, scale, tw, th,
    safe: { l: sl, r: sr, t: st, b: sb },
    ox: sl + sw / 2 - ((level.w - level.h) * tw / 4) - 18 * scale,
    oy: st + sh / 2 - boardH / 2 + 8 * scale,
  };
}

// Grid (x east, y south, z up) to screen. Cell centres sit at x+0.5.
export function project(view, x, y, z = 0) {
  return {
    x: view.ox + (x - y) * view.tw / 2,
    y: view.oy + (x + y) * view.th / 2 - z * view.scale,
  };
}

// Inverse projection onto the ground plane, for mouse aim and clicks.
export function unproject(view, sx, sy) {
  const a = (sx - view.ox) / (view.tw / 2);
  const b = (sy - view.oy) / (view.th / 2);
  return { x: (a + b) / 2, y: (b - a) / 2 };
}

function diamond(ctx, view, x, y, z, inset = 0) {
  const c = project(view, x + 0.5, y + 0.5, z);
  const hw = view.tw / 2 - inset;
  const hh = view.th / 2 - inset / 2;
  ctx.beginPath();
  ctx.moveTo(c.x, c.y - hh);
  ctx.lineTo(c.x + hw, c.y);
  ctx.lineTo(c.x, c.y + hh);
  ctx.lineTo(c.x - hw, c.y);
  ctx.closePath();
  return c;
}

function poly(ctx, points, fill) {
  ctx.beginPath();
  ctx.moveTo(points[0].x, points[0].y);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x, points[i].y);
  ctx.closePath();
  if (fill) { ctx.fillStyle = fill; ctx.fill(); }
}

// Mix two hex colours; t=0 gives a, t=1 gives b.
export function mix(a, b, t) {
  const pa = [1, 3, 5].map((i) => parseInt(a.substr(i, 2), 16));
  const pb = [1, 3, 5].map((i) => parseInt(b.substr(i, 2), 16));
  const c = pa.map((v, i) => Math.round(lerp(v, pb[i], clamp(t, 0, 1))));
  return `rgb(${c[0]},${c[1]},${c[2]})`;
}

// Seeded decoration for one level: boats, rocks, buoys, stars, window
// patterns, stone noise. Same seed, same harbour, every run.
export function makeDecor(level) {
  const rng = makeRng(`lanternfall-${level.index}-${level.name}`);
  const boats = [];
  for (let i = 0; i < 7; i++) {
    let bx = rng.range(-3.4, level.w + 2.4);
    const by = rng.pick([-1.15, -0.75, level.h + 0.7, level.h + 1.5]) + rng.range(-0.3, 0.3);
    if (by < 0 && bx > 2.5 && bx < 10.5) bx -= 7.5; // keep the lighthouse skyline clear
    boats.push({
      x: bx,
      y: by,
      s: rng.range(0.7, 1.25),
      flip: rng.chance(0.5) ? -1 : 1,
      phase: rng.range(0, 6.28),
      hue: rng.pick(['#7A4A3A', '#3E5A66', '#6B5A3E', '#54423A']),
    });
  }
  const rocks = [];
  for (let i = 0; i < 16; i++) {
    rocks.push({
      x: rng.range(-3.2, level.w + 2.2),
      y: rng.pick([-1.4, -0.8, level.h + 0.4, level.h + 1.4]) + rng.range(-0.5, 0.5),
      s: rng.range(0.35, 1.0),
      seed: rng.int(1, 9999),
    });
  }
  const buoys = [];
  for (let i = 0; i < 5; i++) {
    buoys.push({
      x: rng.range(-2.5, level.w + 1.5),
      y: rng.pick([-1.6, level.h + 1.0]) + rng.range(-0.4, 0.4),
      phase: rng.range(0, 6.28),
      red: i % 2 === 0,
    });
  }
  const stars = [];
  for (let i = 0; i < 130; i++) {
    stars.push({ x: rng.next(), y: rng.next() * 0.42, r: rng.range(0.5, 1.6), tw: rng.range(0, 6.28) });
  }
  const windows = new Map();
  const noise = new Map();
  for (let y = 0; y < level.h; y++) {
    for (let x = 0; x < level.w; x++) {
      const key = y * level.w + x;
      windows.set(key, [rng.chance(0.8), rng.chance(0.65), rng.chance(0.5), rng.range(0, 6.28)]);
      const dots = [];
      for (let i = 0; i < 7; i++) dots.push([rng.range(-0.36, 0.36), rng.range(-0.36, 0.36), rng.range(0.5, 1.4)]);
      noise.set(key, dots);
    }
  }
  const waves = [];
  for (let i = 0; i < 90; i++) {
    waves.push({ x: rng.range(-4, level.w + 3), y: rng.range(-3, level.h + 2.4), len: rng.range(0.3, 0.9), phase: rng.range(0, 6.28) });
  }
  return { boats, rocks, buoys, stars, windows, noise, waves };
}

function drawSkyAndSea(ctx, state, view, t) {
  const { w, h } = view;
  const dawn = state.level.dawn;
  const pal = paletteFor(state.level);
  const grad = ctx.createLinearGradient(0, 0, 0, h);
  grad.addColorStop(0, pal.sky[0]);
  grad.addColorStop(0.45, pal.sky[1]);
  grad.addColorStop(0.62, pal.sky[2]);
  grad.addColorStop(1, pal.sky[3]);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);

  // Stars and a low moon (or the first dawn glow) behind the harbour.
  if (!dawn) {
    for (const s of state.decor.stars) {
      const a = 0.25 + 0.55 * (0.5 + 0.5 * Math.sin(t * 1.3 + s.tw));
      ctx.fillStyle = `rgba(230,238,240,${a.toFixed(3)})`;
      ctx.beginPath();
      ctx.arc(s.x * w, s.y * h, s.r, 0, 6.283);
      ctx.fill();
    }
    const mx = w * 0.905;
    const my = h * 0.26;
    const glow = ctx.createRadialGradient(mx, my, 4, mx, my, 90 * view.scale);
    glow.addColorStop(0, 'rgba(240,240,220,0.20)');
    glow.addColorStop(1, 'rgba(240,240,220,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(mx - 100 * view.scale, my - 100 * view.scale, 200 * view.scale, 200 * view.scale);
    ctx.fillStyle = '#E9EAD8';
    ctx.beginPath(); ctx.arc(mx, my, 17 * view.scale, 0, 6.283); ctx.fill();
    ctx.fillStyle = 'rgba(11,29,46,0.85)';
    ctx.beginPath(); ctx.arc(mx + 9 * view.scale, my - 5 * view.scale, 14 * view.scale, 0, 6.283); ctx.fill();
  } else {
    const gx = w * 0.82;
    const gy = h * 0.52;
    const glow = ctx.createRadialGradient(gx, gy, 6, gx, gy, 340 * view.scale);
    glow.addColorStop(0, 'rgba(246,205,140,0.55)');
    glow.addColorStop(0.5, 'rgba(226,140,90,0.18)');
    glow.addColorStop(1, 'rgba(226,140,90,0)');
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, w, h);
  }

  // Three depth layers, atmospheric perspective throughout: the far
  // headland is lifted toward the fog colour (pale, low contrast), the
  // near headland sits darker, and the board itself (drawn later) keeps
  // full contrast — distance reads as air, not just overlap.
  const fogRgb = pal.fog;
  ctx.fillStyle = dawn ? 'rgba(120,110,118,0.55)' : `rgba(${fogRgb},0.34)`;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.40);
  ctx.quadraticCurveTo(w * 0.16, h * 0.26, w * 0.34, h * 0.38);
  ctx.quadraticCurveTo(w * 0.5, h * 0.30, w * 0.68, h * 0.40);
  ctx.quadraticCurveTo(w * 0.86, h * 0.28, w, h * 0.38);
  ctx.lineTo(w, h * 0.46); ctx.lineTo(0, h * 0.46);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = dawn ? 'rgba(70,72,92,0.72)' : `rgba(${fogRgb},0.20)`;
  ctx.beginPath();
  ctx.moveTo(0, h * 0.47);
  ctx.quadraticCurveTo(w * 0.22, h * 0.36, w * 0.44, h * 0.46);
  ctx.quadraticCurveTo(w * 0.66, h * 0.38, w * 0.88, h * 0.47);
  ctx.lineTo(w, h * 0.52); ctx.lineTo(0, h * 0.52);
  ctx.closePath(); ctx.fill();

  // Fog sheet between the far shore and the board: the middle layer.
  {
    const mist = ctx.createLinearGradient(0, h * 0.34, 0, h * 0.58);
    mist.addColorStop(0, `rgba(${fogRgb},0)`);
    mist.addColorStop(0.55, `rgba(${fogRgb},${dawn ? 0.20 : 0.16})`);
    mist.addColorStop(1, `rgba(${fogRgb},0)`);
    ctx.fillStyle = mist;
    ctx.fillRect(0, h * 0.34, w, h * 0.24);
    // Foreground water falls darker toward the viewer (near layer).
    const fg = ctx.createLinearGradient(0, h * 0.62, 0, h);
    fg.addColorStop(0, 'rgba(2,10,18,0)');
    fg.addColorStop(1, 'rgba(2,10,18,0.34)');
    ctx.fillStyle = fg;
    ctx.fillRect(0, h * 0.62, w, h * 0.38);
  }

  // Moon (or dawn) reflection: a broken column of glints on the water
  // under the light source, widening and dimming toward the viewer.
  {
    const rx = dawn ? w * 0.82 : w * 0.905;
    const top = h * 0.40;
    for (let i = 0; i < 26; i++) {
      const f = i / 26;
      const y = top + f * h * 0.52;
      const spread = (14 + f * 66) * view.scale;
      const wob = Math.sin(t * 1.7 + i * 2.39) * spread * 0.55;
      const len = (10 + f * 34) * view.scale *
        (0.55 + 0.45 * Math.sin(t * 2.3 + i * 1.71));
      const alpha = (dawn ? 0.34 : 0.26) * (1 - f * 0.72) *
        (0.6 + 0.4 * Math.sin(t * 3.1 + i * 2.87));
      if (alpha <= 0.02) continue;
      ctx.strokeStyle = dawn
        ? `rgba(246,205,140,${alpha.toFixed(3)})`
        : `rgba(233,234,216,${alpha.toFixed(3)})`;
      ctx.lineWidth = (1.3 + f * 1.6) * view.scale;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.moveTo(rx + wob - len / 2, y);
      ctx.lineTo(rx + wob + len / 2, y);
      ctx.stroke();
    }
  }

  // Layered wave strokes on the open water around the board.
  ctx.lineCap = 'round';
  for (const wave of state.decor.waves) {
    const p = project(view, wave.x, wave.y, 0);
    if (p.x < -40 || p.x > w + 40 || p.y < h * 0.34 || p.y > h + 20) continue;
    const sway = Math.sin(t * 0.9 + wave.phase) * 3 * view.scale;
    const len = wave.len * view.tw * 0.5;
    ctx.strokeStyle = 'rgba(127,167,166,0.20)';
    ctx.lineWidth = 1.4 * view.scale;
    ctx.beginPath();
    ctx.moveTo(p.x - len / 2 + sway, p.y);
    ctx.quadraticCurveTo(p.x + sway, p.y - 2.4 * view.scale, p.x + len / 2 + sway, p.y);
    ctx.stroke();
  }
}

// Brightness of a cell: beam energy now, or the fading residual afterglow.
export function cellLight(state, x, y) {
  const key = y * state.level.w + x;
  const lit = state.lit.get(key) || 0;
  const residual = state.residual.get(key) || 0;
  const residualFrac = state.residualMax > 0 ? clamp(residual / state.residualMax, 0, 1) : 0;
  return { lit, residualFrac, glow: Math.max(lit, residualFrac * 0.72) };
}

function drawTile(ctx, state, view, x, y, t) {
  const level = state.level;
  const ch = cellAt(level, x, y);
  const { lit, residualFrac, glow } = cellLight(state, x, y);
  const s = view.scale;

  if (ch === '~') {
    // Deep channel: palette water, a foam lip, and two drifting ripple
    // strokes per tile (seeded phase) so the surface never sits still.
    const pal = paletteFor(level);
    const c = diamond(ctx, view, x, y, 0);
    ctx.fillStyle = mix(pal.water, pal.waterHi, glow * 0.85);
    ctx.fill();
    ctx.strokeStyle = `rgba(${pal.fog},0.10)`;
    ctx.lineWidth = 1;
    ctx.stroke();
    const phase = (x * 12.9898 + y * 78.233) % 6.283;
    ctx.lineCap = 'round';
    for (let i = 0; i < 2; i++) {
      const sway = Math.sin(t * 1.15 + phase + i * 2.4) * view.tw * 0.10;
      const ry = c.y + (i - 0.5) * view.th * 0.42 + Math.cos(t * 0.9 + phase) * 1.4 * s;
      const len = view.tw * (0.30 + 0.10 * Math.sin(phase + i));
      ctx.strokeStyle = `rgba(${pal.fog},${0.13 + glow * 0.30})`;
      ctx.lineWidth = 1.3 * s;
      ctx.beginPath();
      ctx.moveTo(c.x - len / 2 + sway, ry);
      ctx.quadraticCurveTo(c.x + sway, ry - 2.2 * s, c.x + len / 2 + sway, ry);
      ctx.stroke();
    }
    // Specular sparkles: seeded glints that twinkle even in darkness,
    // so the channel surface reads as water, not flat paint.
    for (let i = 0; i < 2; i++) {
      const tw = Math.sin(t * 2.6 + phase * 3.1 + i * 2.2);
      if (tw < 0.55) continue;
      const gx = c.x + Math.sin(phase * 5 + i * 3.7) * view.tw * 0.28;
      const gy = c.y + Math.cos(phase * 4 + i * 2.9) * view.th * 0.30;
      const gl = (3 + (tw - 0.55) * 9) * s;
      ctx.strokeStyle = `rgba(${pal.fog},${(0.16 + glow * 0.3) * tw})`;
      ctx.lineWidth = 1.2 * s;
      ctx.beginPath();
      ctx.moveTo(gx - gl, gy); ctx.lineTo(gx + gl, gy);
      ctx.moveTo(gx, gy - gl * 0.45); ctx.lineTo(gx, gy + gl * 0.45);
      ctx.stroke();
    }
    if (glow > 0.04) {
      // Beam reflection: a broken gold streak smeared toward the viewer.
      ctx.fillStyle = `rgba(246,231,168,${glow * 0.16})`;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + view.th * 0.30, view.tw * 0.30, view.th * 0.34, 0, 0, 6.283);
      ctx.fill();
      ctx.strokeStyle = `rgba(255,244,196,${glow * 0.35})`;
      ctx.lineWidth = 1.6 * s;
      const flick = Math.sin(t * 6 + phase * 3) * view.tw * 0.06;
      ctx.beginPath();
      ctx.moveTo(c.x - view.tw * 0.16 + flick, c.y + view.th * 0.18);
      ctx.lineTo(c.x + view.tw * 0.16 + flick, c.y + view.th * 0.18);
      ctx.stroke();
    }
    return;
  }

  const isBridge = '.FGoI'.includes(ch);
  const isSolid = '#KXC*TU'.includes(ch);

  if (isBridge) {
    // The fog-water base is always faintly visible so the maze reads even
    // in darkness; light crystallises it into a planked bridge.
    diamond(ctx, view, x, y, 0);
    ctx.fillStyle = ch === 'I'
      ? mix('#2A4A5E', '#7FB8CC', 0.35 + glow * 0.55)
      : mix('#16303F', '#2A4A56', glow);
    ctx.fill();
    ctx.strokeStyle = `rgba(150,190,188,${0.26 + glow * 0.3})`;
    ctx.lineWidth = 1;
    ctx.stroke();
    if (glow > 0.03) {
      const lift = 3 + glow * 5;
      const c = diamond(ctx, view, x, y, lift, 6 * s);
      const warm = ch === 'G' ? '#F2C879' : PAL.lamp;
      ctx.fillStyle = ch === 'I'
        ? mix('#5E8CA3', '#D8F2FA', 0.25 + glow * 0.7)
        : mix('#6E5A3E', '#E8CF96', 0.18 + glow * 0.72);
      ctx.globalAlpha = 0.30 + glow * 0.62;
      ctx.fill();
      ctx.globalAlpha = 1;
      if (ch === 'I') {
        // Ice cracks: seeded branching fractures across the slick.
        ctx.strokeStyle = `rgba(240,252,255,${0.45 + glow * 0.45})`;
        ctx.lineWidth = 1.2 * s;
        const seed = (x * 31 + y * 17) % 7;
        for (let i = 0; i < 3; i++) {
          const a = project(view, x + 0.18 + i * 0.28, y + 0.22 + ((seed + i) % 3) * 0.2, lift + 1);
          const b = project(view, x + 0.42 + i * 0.24, y + 0.55 + ((seed + i * 2) % 3) * 0.16, lift + 1);
          const c2 = project(view, x + 0.30 + i * 0.26, y + 0.82, lift + 1);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c2.x, c2.y); ctx.stroke();
        }
        ctx.fillStyle = `rgba(255,255,255,${0.20 + glow * 0.3})`;
        ctx.beginPath();
        ctx.ellipse(c.x - view.tw * 0.12, c.y - view.th * 0.14, view.tw * 0.20, view.th * 0.16, -0.4, 0, 6.283);
        ctx.fill();
      } else {
        // Plank seams across the bridge deck.
        ctx.strokeStyle = `rgba(92,70,50,${0.25 + glow * 0.45})`;
        ctx.lineWidth = 1.1 * s;
        for (const f of [-0.22, 0, 0.22]) {
          const a = project(view, x + 0.5 + f, y + 0.14, lift);
          const b = project(view, x + 0.5 + f, y + 0.86, lift);
          ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
        }
      }
      if (ch !== 'I') {
        // Wood grain: seeded wavy fibres + a knot, so lit decks read
        // as timber under light rather than flat gold paint.
        ctx.strokeStyle = `rgba(110,82,52,${0.18 + glow * 0.28})`;
        ctx.lineWidth = 0.9 * s;
        for (let gi = 0; gi < 3; gi++) {
          const gf = -0.30 + gi * 0.30 + (((x * 13 + y * 7 + gi * 5) % 5) - 2) * 0.03;
          const ga = project(view, x + 0.16, y + 0.5 + gf, lift);
          const gm = project(view, x + 0.5, y + 0.5 + gf + Math.sin(x * 3 + gi) * 0.05, lift);
          const gb = project(view, x + 0.84, y + 0.5 + gf, lift);
          ctx.beginPath(); ctx.moveTo(ga.x, ga.y);
          ctx.quadraticCurveTo(gm.x, gm.y, gb.x, gb.y); ctx.stroke();
        }
        if ((x * 7 + y * 11) % 4 === 0) {
          const kp = project(view, x + 0.38 + ((x + y) % 3) * 0.14, y + 0.44, lift);
          ctx.strokeStyle = `rgba(92,64,38,${0.35 + glow * 0.3})`;
          ctx.beginPath(); ctx.ellipse(kp.x, kp.y, 3.2 * s, 1.7 * s, -0.5, 0, 6.283); ctx.stroke();
          ctx.beginPath(); ctx.ellipse(kp.x, kp.y, 1.5 * s, 0.8 * s, -0.5, 0, 6.283); ctx.stroke();
        }
      }
      // Crystallised rim: bright edge while lit, ember edge on residual.
      diamond(ctx, view, x, y, lift, 6 * s);
      ctx.strokeStyle = lit > 0.03
        ? `rgba(255,244,196,${0.55 + lit * 0.45})`
        : `rgba(232,185,92,${residualFrac * 0.8})`;
      ctx.lineWidth = 1.8 * s;
      ctx.stroke();
      // Crystal facets: three seeded glints on a lit deck.
      if (lit > 0.25) {
        ctx.fillStyle = `rgba(255,250,220,${0.35 + lit * 0.45})`;
        for (let i = 0; i < 3; i++) {
          const fx = ((x * 7 + y * 13 + i * 29) % 10) / 10 - 0.5;
          const fy = ((x * 11 + y * 5 + i * 17) % 10) / 10 - 0.5;
          const fp = project(view, x + 0.5 + fx * 0.7, y + 0.5 + fy * 0.7, lift + 1);
          const tw2 = (1.6 + Math.sin(t * 5 + i * 2.1 + x) * 0.7) * s;
          ctx.beginPath();
          ctx.moveTo(fp.x, fp.y - tw2); ctx.lineTo(fp.x + tw2 * 0.6, fp.y);
          ctx.lineTo(fp.x, fp.y + tw2); ctx.lineTo(fp.x - tw2 * 0.6, fp.y);
          ctx.closePath(); ctx.fill();
        }
      }
      // Reflection smear under a lit bridge.
      ctx.fillStyle = `rgba(246,231,168,${glow * 0.10})`;
      ctx.beginPath();
      ctx.ellipse(c.x, c.y + view.th * 0.75, view.tw * 0.34, view.th * 0.3, 0, 0, 6.283);
      ctx.fill();
    }
    // Landing pulse: the bridge cell flares where the keeper's feet
    // touched down, then settles back into the afterglow.
    const pulse = state.landPulse;
    if (pulse && pulse.x === x && pulse.y === y) {
      const pf = clamp(1 - pulse.age / 0.5, 0, 1);
      const lift = 3 + Math.max(glow, 0.35) * 5;
      diamond(ctx, view, x, y, lift, 6 * s);
      ctx.fillStyle = `rgba(255,244,196,${0.5 * pf * pf})`;
      ctx.fill();
      ctx.strokeStyle = `rgba(255,250,220,${0.9 * pf})`;
      ctx.lineWidth = 2.4 * s;
      ctx.stroke();
    }
    if (ch === 'F') drawFogBank(ctx, view, x, y, t, glow);
    if (ch === 'G') drawTideGate(ctx, state, view, x, y, lit, t);
    return;
  }

  if (isSolid || ch === 'H' || ch === 'S' || ch === 'R' || ch === 'M' || ch === 'N' || ch === 'P' || ch === 'L') {
    // Stone quay block: brick sides, speckled top, brighter when lit.
    const lift = level.rooftops && ch === '#' ? 26 : 11;
    const top = project(view, x + 0.5, y + 0.5, lift);
    const hw = view.tw / 2;
    const hh = view.th / 2;
    const drop = lift * s;
    // South-west and south-east faces.
    poly(ctx, [
      { x: top.x - hw, y: top.y }, { x: top.x, y: top.y + hh },
      { x: top.x, y: top.y + hh + drop }, { x: top.x - hw, y: top.y + drop },
    ], mix('#2C3A42', '#54626A', glow));
    poly(ctx, [
      { x: top.x, y: top.y + hh }, { x: top.x + hw, y: top.y },
      { x: top.x + hw, y: top.y + drop }, { x: top.x, y: top.y + hh + drop },
    ], mix('#232F38', '#43525B', glow));
    // Brick courses on the faces.
    ctx.strokeStyle = `rgba(11,29,46,${0.35 - glow * 0.12})`;
    ctx.lineWidth = 1;
    for (const f of [0.36, 0.68]) {
      ctx.beginPath();
      ctx.moveTo(top.x - hw, top.y + drop * f);
      ctx.lineTo(top.x, top.y + hh + drop * f);
      ctx.lineTo(top.x + hw, top.y + drop * f);
      ctx.stroke();
    }
    diamond(ctx, view, x, y, lift);
    ctx.fillStyle = mix(level.rooftops && ch === '#' ? '#3A4E60' : '#46565F',
      level.rooftops && ch === '#' ? '#6E87A0' : PAL.stoneLit, glow);
    ctx.fill();
    ctx.strokeStyle = `rgba(11,29,46,0.5)`;
    ctx.lineWidth = 1;
    ctx.stroke();
    // Stone speckle / roof-tile noise from the seeded decor.
    const dots = state.decor.noise.get(y * level.w + x) || [];
    ctx.fillStyle = `rgba(239,230,207,${0.05 + glow * 0.13})`;
    for (const [dx, dy, r] of dots) {
      const p = project(view, x + 0.5 + dx, y + 0.5 + dy, lift);
      ctx.beginPath(); ctx.arc(p.x, p.y, r * s, 0, 6.283); ctx.fill();
    }
    // Hairline cracks + a lit top edge give the quay cut-stone weight.
    ctx.strokeStyle = `rgba(16,30,40,${0.30 + glow * 0.18})`;
    ctx.lineWidth = 1 * s;
    const crackSeed = (x * 17 + y * 29) % 5;
    const ca = project(view, x + 0.22 + crackSeed * 0.09, y + 0.30, lift);
    const cb = project(view, x + 0.42 + crackSeed * 0.07, y + 0.52, lift);
    const cc = project(view, x + 0.36 + crackSeed * 0.10, y + 0.74, lift);
    ctx.beginPath(); ctx.moveTo(ca.x, ca.y); ctx.lineTo(cb.x, cb.y); ctx.lineTo(cc.x, cc.y); ctx.stroke();
    ctx.strokeStyle = `rgba(226,238,232,${0.18 + glow * 0.35})`;
    ctx.lineWidth = 1.4 * s;
    ctx.beginPath();
    ctx.moveTo(top.x - hw, top.y); ctx.lineTo(top.x, top.y - hh); ctx.lineTo(top.x + hw, top.y);
    ctx.stroke();
    if (level.rooftops && ch === '#') {
      // Roof ridge line so rooftop cells read as roofs, not quays.
      const a = project(view, x + 0.16, y + 0.5, lift + 5);
      const b = project(view, x + 0.84, y + 0.5, lift + 5);
      ctx.strokeStyle = `rgba(20,34,46,${0.55 - glow * 0.2})`;
      ctx.lineWidth = 2.2 * s;
      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
    }
    // Foam where stone meets water.
    ctx.strokeStyle = `rgba(210,228,224,${0.16 + 0.1 * Math.sin(t * 1.7 + x * 1.3 + y)})`;
    ctx.lineWidth = 1.3 * s;
    ctx.beginPath();
    ctx.moveTo(top.x - hw, top.y + drop);
    ctx.lineTo(top.x, top.y + hh + drop);
    ctx.lineTo(top.x + hw, top.y + drop);
    ctx.stroke();
  }
}

function drawFogBank(ctx, view, x, y, t, glow) {
  const s = view.scale;
  for (let i = 0; i < 4; i++) {
    const wob = Math.sin(t * 0.5 + i * 1.7 + x * 2.1 + y) * 4 * s;
    const p = project(view, x + 0.5 + (i - 1.5) * 0.17, y + 0.5 + ((i % 2) - 0.5) * 0.24, 10 + i * 3);
    const r = view.tw * (0.30 - i * 0.035);
    const g = ctx.createRadialGradient(p.x + wob, p.y, 2, p.x + wob, p.y, r);
    const a = 0.34 - glow * 0.16;
    g.addColorStop(0, `rgba(178,202,200,${a})`);
    g.addColorStop(1, 'rgba(178,202,200,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(p.x + wob, p.y, r, r * 0.42, 0, 0, 6.283);
    ctx.fill();
  }
}

function drawTideGate(ctx, state, view, x, y, lit, t) {
  const s = view.scale;
  const open = lit > 0.03 || (state.toolFx && state.toolFx.wedge > 0);
  const lift = open ? 26 : 7;
  for (const side of [-0.34, 0.34]) {
    const base = project(view, x + 0.5 + side, y + 0.5, 4);
    const topP = project(view, x + 0.5 + side, y + 0.5, 40);
    ctx.strokeStyle = mix('#3A2E22', PAL.woodLit, lit);
    ctx.lineWidth = 5 * s;
    ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(topP.x, topP.y); ctx.stroke();
    ctx.fillStyle = open ? PAL.lamp : '#5A6B72';
    ctx.beginPath(); ctx.arc(topP.x, topP.y - 3 * s, 3.4 * s, 0, 6.283); ctx.fill();
  }
  // The barred gate itself rises while the beam holds it.
  const a = project(view, x + 0.16, y + 0.5, lift);
  const b = project(view, x + 0.84, y + 0.5, lift);
  ctx.strokeStyle = open ? 'rgba(246,231,168,0.9)' : 'rgba(120,140,146,0.85)';
  ctx.lineWidth = 3 * s;
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.lineWidth = 2 * s;
  for (let i = 0; i <= 4; i++) {
    const gx = lerp(x + 0.2, x + 0.8, i / 4);
    const topP = project(view, gx, y + 0.5, lift);
    const botP = project(view, gx, y + 0.5, Math.max(2, lift - 16));
    ctx.beginPath(); ctx.moveTo(topP.x, topP.y); ctx.lineTo(botP.x, botP.y); ctx.stroke();
  }
  if (open) {
    const c = project(view, x + 0.5, y + 0.5, 16);
    const g = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, view.tw * 0.7);
    g.addColorStop(0, 'rgba(246,231,168,0.14)');
    g.addColorStop(1, 'rgba(246,231,168,0)');
    ctx.fillStyle = g;
    ctx.fillRect(c.x - view.tw * 0.7, c.y - view.tw * 0.7, view.tw * 1.4, view.tw * 1.4);
  }
}

// A long soft shadow thrown away from the lighthouse: this is the blind
// wedge that cuts a bridge, drawn so the player can plan around it.
function drawLongShadow(ctx, state, view, x, y, height) {
  const lh = state.level.lighthouse;
  const dx = x + 0.5 - (lh.x + 0.5);
  const dy = y + 0.5 - (lh.y + 0.5);
  const len = Math.hypot(dx, dy) || 1;
  const ux = dx / len;
  const uy = dy / len;
  const reach = height / 22;
  const px = -uy * 0.34;
  const py = ux * 0.34;
  const pts = [
    project(view, x + 0.5 + px, y + 0.5 + py, 1),
    project(view, x + 0.5 - px, y + 0.5 - py, 1),
    project(view, x + 0.5 - px + ux * reach, y + 0.5 - py + uy * reach, 1),
    project(view, x + 0.5 + px + ux * reach, y + 0.5 + py + uy * reach, 1),
  ];
  poly(ctx, pts, 'rgba(3,12,22,0.20)');
  const inner = pts.map((p, i) => ({
    x: lerp(p.x, pts[(i + 1) % 4].x, 0.12),
    y: lerp(p.y, pts[(i + 1) % 4].y, 0.12),
  }));
  poly(ctx, inner, 'rgba(3,12,22,0.16)');
}

// One light source for the whole harbour: the lighthouse lens. Every
// cast shadow falls away from it along the same rule — direction from
// lens through the object, length growing with object height — so
// keeper, warden, houses, sails and gates all agree about the light.
function castShadow(ctx, state, view, gx, gy, height, radius, alpha = 0.34) {
  const lh = state.level.lighthouse;
  const dx = gx - (lh.x + 0.5);
  const dy = gy - (lh.y + 0.5);
  // Grid direction projected to screen (isometric axes).
  let sx = (dx - dy) * view.tw / 2;
  let sy = (dx + dy) * view.th / 2;
  const len = Math.hypot(sx, sy) || 1;
  sx /= len; sy /= len;
  const s = view.scale;
  const c = project(view, gx, gy, 1);
  const reach = height * 0.42 * s;
  ctx.save();
  ctx.translate(c.x + sx * reach * 0.55, c.y + sy * reach * 0.55 + 2 * s);
  ctx.rotate(Math.atan2(sy, sx));
  ctx.fillStyle = `rgba(3,12,22,${alpha})`;
  ctx.beginPath();
  ctx.ellipse(0, 0, radius * s + reach * 0.55, radius * 0.40 * s, 0, 0, 6.283);
  ctx.fill();
  ctx.fillStyle = `rgba(3,12,22,${alpha * 0.45})`;
  ctx.beginPath();
  ctx.ellipse(reach * 0.35, 0, radius * s + reach * 0.8, radius * 0.30 * s, 0, 0, 6.283);
  ctx.fill();
  ctx.restore();
}

function drawHouse(ctx, state, view, x, y, t) {
  const s = view.scale;
  const { glow } = cellLight(state, x, y);
  drawLongShadow(ctx, state, view, x, y, 52);
  const base = 11;
  const wallH = 34;
  const inset = 0.14;
  const corners = [
    project(view, x + inset, y + inset, base),
    project(view, x + 1 - inset, y + inset, base),
    project(view, x + 1 - inset, y + 1 - inset, base),
    project(view, x + inset, y + 1 - inset, base),
  ];
  const tops = corners.map((p) => ({ x: p.x, y: p.y - wallH * s }));
  // South-west wall (with door) and south-east wall (with windows).
  poly(ctx, [corners[3], corners[2], tops[2], tops[3]], mix('#46545C', PAL.wallLit, glow * 0.85));
  poly(ctx, [corners[2], corners[1], tops[1], tops[2]], mix('#39474F', '#8E9C96', glow * 0.85));
  // Timber framing.
  ctx.strokeStyle = `rgba(40,30,20,${0.5 - glow * 0.18})`;
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.moveTo(corners[3].x, corners[3].y); ctx.lineTo(tops[3].x, tops[3].y);
  ctx.moveTo(corners[2].x, corners[2].y); ctx.lineTo(tops[2].x, tops[2].y);
  ctx.moveTo(corners[1].x, corners[1].y); ctx.lineTo(tops[1].x, tops[1].y);
  ctx.stroke();
  // Plaster weather streaks under the eaves.
  ctx.strokeStyle = `rgba(30,42,48,${0.22 - glow * 0.08})`;
  ctx.lineWidth = 1.1 * s;
  for (const fx of [0.24, 0.52, 0.78]) {
    const wa = project(view, x + fx, y + 0.87, base + wallH - 2);
    const wb = project(view, x + fx, y + 0.87, base + wallH * 0.45);
    ctx.beginPath(); ctx.moveTo(wa.x, wa.y); ctx.lineTo(wb.x, wb.y); ctx.stroke();
  }
  // Warm windows, breathing faintly; lit even in darkness so the maze
  // structure never disappears.
  const win = state.decor.windows.get(y * state.level.w + x) || [true, true, false, 0];
  const flicker = 0.82 + 0.18 * Math.sin(t * 2.2 + win[3]);
  const windowAt = (fx, fy, on) => {
    const p = project(view, x + fx, y + fy, base + wallH * 0.55);
    const ww = 7.5 * s;
    const wh = 10 * s;
    ctx.fillStyle = on ? `rgba(246,205,120,${0.92 * flicker})` : 'rgba(24,40,54,0.9)';
    ctx.fillRect(p.x - ww / 2, p.y - wh / 2, ww, wh);
    ctx.strokeStyle = 'rgba(40,30,20,0.8)';
    ctx.lineWidth = 1.2 * s;
    ctx.strokeRect(p.x - ww / 2, p.y - wh / 2, ww, wh);
    ctx.beginPath();
    ctx.moveTo(p.x, p.y - wh / 2); ctx.lineTo(p.x, p.y + wh / 2);
    ctx.stroke();
    if (on) {
      const g = ctx.createRadialGradient(p.x, p.y, 1, p.x, p.y, 22 * s);
      g.addColorStop(0, 'rgba(246,205,120,0.10)');
      g.addColorStop(1, 'rgba(246,205,120,0)');
      ctx.fillStyle = g;
      ctx.fillRect(p.x - 22 * s, p.y - 22 * s, 44 * s, 44 * s);
    }
  };
  windowAt(0.30, 0.87, win[0]);
  windowAt(0.68, 0.87, win[1]);
  windowAt(0.87, 0.38, win[2]);
  // Door on the south-west face.
  const door = project(view, x + 0.5, y + 0.87, base);
  ctx.fillStyle = mix('#2E2118', '#5C4632', glow);
  ctx.fillRect(door.x - 5 * s, door.y - 17 * s, 10 * s, 17 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.beginPath(); ctx.arc(door.x + 3 * s, door.y - 8 * s, 1.3 * s, 0, 6.283); ctx.fill();

  // Pitched tile roof with ridge, eaves and a chimney.
  const ridgeY = base + wallH + 17;
  const r1 = project(view, x + 0.5, y + 0.06, ridgeY);
  const r2 = project(view, x + 0.5, y + 0.94, ridgeY);
  const eave = 0.04;
  const e1 = project(view, x + eave, y + eave, base + wallH);
  const e2 = project(view, x + 1 - eave, y + eave, base + wallH);
  const e3 = project(view, x + 1 - eave, y + 1 - eave, base + wallH);
  const e4 = project(view, x + eave, y + 1 - eave, base + wallH);
  poly(ctx, [e4, e3, r2], mix('#263A4C', '#58748C', glow));
  poly(ctx, [e3, e2, r1, r2], mix('#1E3040', '#48647C', glow));
  poly(ctx, [e2, e1, r1], mix('#22364A', '#506C84', glow));
  // Roof tile courses.
  ctx.strokeStyle = `rgba(11,29,46,${0.4 - glow * 0.15})`;
  ctx.lineWidth = 1.1 * s;
  for (const f of [0.33, 0.66]) {
    const a = { x: lerp(e4.x, r2.x, f), y: lerp(e4.y, r2.y, f) };
    const b = { x: lerp(e3.x, r2.x, f), y: lerp(e3.y, r2.y, f) };
    const c = { x: lerp(e2.x, r1.x, f), y: lerp(e2.y, r1.y, f) };
    ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.lineTo(c.x, c.y); ctx.stroke();
  }
  // Shingle arcs along the south roof slope.
  ctx.strokeStyle = `rgba(150,180,196,${0.16 + glow * 0.22})`;
  ctx.lineWidth = 1 * s;
  for (let si = 0; si < 5; si++) {
    const sf = 0.14 + si * 0.18;
    const sp = { x: lerp(e4.x, e3.x, sf), y: lerp(e4.y, e3.y, sf) };
    const sq = { x: lerp(sp.x, r2.x, 0.42), y: lerp(sp.y, r2.y, 0.42) };
    ctx.beginPath(); ctx.moveTo(sp.x, sp.y);
    ctx.quadraticCurveTo(sq.x + 4 * s, sq.y, sq.x, sq.y - 3 * s); ctx.stroke();
  }
  ctx.strokeStyle = mix('#16242F', '#7E97A8', glow);
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath(); ctx.moveTo(r1.x, r1.y); ctx.lineTo(r2.x, r2.y); ctx.stroke();
  // Chimney with a thread of smoke.
  const chBase = project(view, x + 0.72, y + 0.30, ridgeY - 4);
  ctx.fillStyle = mix('#4A3A34', '#8A6E62', glow);
  ctx.fillRect(chBase.x - 4 * s, chBase.y - 13 * s, 8 * s, 13 * s);
  ctx.fillStyle = 'rgba(200,216,214,0.20)';
  for (let i = 0; i < 3; i++) {
    const drift = ((t * 0.14 + i / 3 + (x * 7 + y * 3) % 1) % 1);
    ctx.beginPath();
    ctx.arc(chBase.x + drift * 16 * s, chBase.y - 16 * s - drift * 30 * s, (3 + drift * 7) * s, 0, 6.283);
    ctx.fill();
  }
}

export function lighthouseLens(state, view) {
  const lh = state.level.lighthouse;
  return project(view, lh.x + 0.5, lh.y + 0.5, 118);
}

function drawLighthouse(ctx, state, view, x, y, t) {
  const s = view.scale;
  const c = project(view, x + 0.5, y + 0.5, 11);
  const towerH = 90 * s;
  const baseW = 21 * s;
  const topW = 13 * s;
  // Tapered tower with vermilion and cream bands, shaded on the east side.
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const f0 = i / bands;
    const f1 = (i + 1) / bands;
    const w0 = lerp(baseW, topW, f0);
    const w1 = lerp(baseW, topW, f1);
    const y0 = c.y - towerH * f0;
    const y1 = c.y - towerH * f1;
    const band = i % 2 === 0 ? PAL.vermilion : '#E8E0CC';
    const bandDark = i % 2 === 0 ? PAL.vermilionDark : '#B8AE96';
    poly(ctx, [
      { x: c.x - w0, y: y0 }, { x: c.x, y: y0 }, { x: c.x, y: y1 }, { x: c.x - w1, y: y1 },
    ], band);
    poly(ctx, [
      { x: c.x, y: y0 }, { x: c.x + w0, y: y0 }, { x: c.x + w1, y: y1 }, { x: c.x, y: y1 },
    ], bandDark);
  }
  // Stone plinth and a small door with a lamp.
  ctx.fillStyle = '#3E4C55';
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 2 * s, baseW * 1.25, baseW * 0.42, 0, 0, 6.283);
  ctx.fill();
  ctx.fillStyle = '#2E2118';
  ctx.fillRect(c.x - 4.5 * s, c.y - 16 * s, 9 * s, 16 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.beginPath(); ctx.arc(c.x + 9 * s, c.y - 20 * s, 2.4 * s, 0, 6.283); ctx.fill();
  // Gallery deck with railing posts.
  const gy = c.y - towerH;
  ctx.fillStyle = '#26343F';
  ctx.beginPath();
  ctx.ellipse(c.x, gy, topW * 1.65, topW * 0.55, 0, 0, 6.283);
  ctx.fill();
  ctx.strokeStyle = 'rgba(220,228,226,0.75)';
  ctx.lineWidth = 1.4 * s;
  for (let i = -3; i <= 3; i++) {
    const px = c.x + i * topW * 0.42;
    const py = gy + Math.abs(i) * 1.1 * s;
    ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - 8 * s); ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(c.x, gy - 8 * s, topW * 1.55, topW * 0.5, 0, 0.15, Math.PI - 0.15);
  ctx.stroke();
  // Lens room: glass, Fresnel rings, the burning lamp at its heart.
  const lensY = gy - 17 * s;
  const pulse = 0.9 + 0.1 * Math.sin(t * 2.4);
  const halo = ctx.createRadialGradient(c.x, lensY, 2, c.x, lensY, 74 * s);
  halo.addColorStop(0, `rgba(246,231,168,${0.5 * pulse})`);
  halo.addColorStop(0.4, 'rgba(246,205,120,0.16)');
  halo.addColorStop(1, 'rgba(246,205,120,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(c.x - 74 * s, lensY - 74 * s, 148 * s, 148 * s);
  ctx.fillStyle = 'rgba(246,231,168,0.92)';
  ctx.fillRect(c.x - topW * 0.72, lensY - 10 * s, topW * 1.44, 20 * s);
  ctx.strokeStyle = 'rgba(120,84,30,0.85)';
  ctx.lineWidth = 1.6 * s;
  for (const f of [-0.45, -0.15, 0.15, 0.45]) {
    ctx.beginPath();
    ctx.moveTo(c.x + f * topW * 1.44, lensY - 10 * s);
    ctx.lineTo(c.x + f * topW * 1.44, lensY + 10 * s);
    ctx.stroke();
  }
  ctx.strokeRect(c.x - topW * 0.72, lensY - 10 * s, topW * 1.44, 20 * s);
  // Cap roof and finial.
  poly(ctx, [
    { x: c.x - topW * 1.05, y: lensY - 10 * s },
    { x: c.x + topW * 1.05, y: lensY - 10 * s },
    { x: c.x, y: lensY - 27 * s },
  ], '#22364A');
  ctx.fillStyle = PAL.vermilion;
  ctx.beginPath(); ctx.arc(c.x, lensY - 29 * s, 2.8 * s, 0, 6.283); ctx.fill();
}

function drawSailBoat(ctx, state, view, x, y, t, decorBoat = null) {
  const s = view.scale * (decorBoat ? decorBoat.s : 1);
  const flip = decorBoat ? decorBoat.flip : 1;
  const phase = decorBoat ? decorBoat.phase : x * 1.7 + y;
  const bob = Math.sin(t * 1.1 + phase) * 2.2 * s;
  const c = project(view, x + 0.5, y + 0.5, 2);
  c.y += bob;
  if (!decorBoat) drawLongShadow(ctx, state, view, x, y, 58);
  const hull = decorBoat ? decorBoat.hue : '#6B4232';
  // Hull with a raised bow, waterline stripe and foam collar.
  ctx.strokeStyle = 'rgba(210,228,224,0.35)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 7 * s, 30 * s, 8 * s, 0, 0, 6.283);
  ctx.stroke();
  poly(ctx, [
    { x: c.x - 27 * s * flip, y: c.y - 4 * s },
    { x: c.x + 30 * s * flip, y: c.y - 9 * s },
    { x: c.x + 20 * s * flip, y: c.y + 7 * s },
    { x: c.x - 17 * s * flip, y: c.y + 7 * s },
  ], hull);
  poly(ctx, [
    { x: c.x - 27 * s * flip, y: c.y - 4 * s },
    { x: c.x + 30 * s * flip, y: c.y - 9 * s },
    { x: c.x + 28 * s * flip, y: c.y - 5 * s },
    { x: c.x - 25 * s * flip, y: c.y },
  ], mix(hull, '#E8E0CC', 0.35));
  // Mast, boom and a bellying sail that cuts the beam.
  const mastTop = { x: c.x + 2 * s * flip, y: c.y - 58 * s };
  ctx.strokeStyle = '#3A2C20';
  ctx.lineWidth = 2.6 * s;
  ctx.beginPath(); ctx.moveTo(c.x + 2 * s * flip, c.y - 4 * s); ctx.lineTo(mastTop.x, mastTop.y); ctx.stroke();
  const belly = Math.sin(t * 0.8 + phase) * 2.5 * s;
  ctx.beginPath();
  ctx.moveTo(mastTop.x, mastTop.y + 3 * s);
  ctx.quadraticCurveTo(c.x - 20 * s * flip - belly, c.y - 30 * s, c.x - 19 * s * flip, c.y - 8 * s);
  ctx.lineTo(c.x + 2 * s * flip, c.y - 8 * s);
  ctx.closePath();
  ctx.fillStyle = decorBoat ? 'rgba(214,206,188,0.92)' : 'rgba(232,224,204,0.96)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(92,70,50,0.55)';
  ctx.lineWidth = 1.2 * s;
  ctx.stroke();
  // Vermilion pennant and the stern lantern with its reflection.
  poly(ctx, [
    mastTop,
    { x: mastTop.x + 13 * s * flip, y: mastTop.y + 3.5 * s },
    { x: mastTop.x, y: mastTop.y + 7 * s },
  ], PAL.vermilion);
  const lampP = { x: c.x - 24 * s * flip, y: c.y - 13 * s };
  ctx.fillStyle = PAL.lamp;
  ctx.beginPath(); ctx.arc(lampP.x, lampP.y, 3 * s, 0, 6.283); ctx.fill();
  const refl = ctx.createLinearGradient(0, c.y + 8 * s, 0, c.y + 34 * s);
  refl.addColorStop(0, 'rgba(246,205,120,0.4)');
  refl.addColorStop(1, 'rgba(246,205,120,0)');
  ctx.fillStyle = refl;
  ctx.fillRect(lampP.x - 2 * s, c.y + 8 * s, 4 * s, 26 * s);
}

function drawMirror(ctx, state, view, x, y, plate, t) {
  const s = view.scale;
  castShadow(ctx, state, view, x + 0.5, y + 0.5, 40, 12, 0.30);
  const { lit } = cellLight(state, x, y);
  const base = project(view, x + 0.5, y + 0.5, 6);
  // Stone post on a small rock, brass frame, silvered plate.
  poly(ctx, [
    { x: base.x - 13 * s, y: base.y + 4 * s },
    { x: base.x + 13 * s, y: base.y + 4 * s },
    { x: base.x + 7 * s, y: base.y - 5 * s },
    { x: base.x - 7 * s, y: base.y - 5 * s },
  ], '#43525B');
  ctx.strokeStyle = '#3A2C20';
  ctx.lineWidth = 4 * s;
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - 26 * s); ctx.stroke();
  const c = { x: base.x, y: base.y - 38 * s };
  const wHalf = 12.5 * s;
  const hHalf = 16 * s;
  const lean = plate === '/' ? -0.32 : 0.32;
  const corners = [
    { x: c.x - wHalf, y: c.y - hHalf + lean * wHalf },
    { x: c.x + wHalf, y: c.y - hHalf - lean * wHalf },
    { x: c.x + wHalf, y: c.y + hHalf - lean * wHalf },
    { x: c.x - wHalf, y: c.y + hHalf + lean * wHalf },
  ];
  poly(ctx, corners, lit > 0.03 ? '#F2E8C4' : '#9FB6BC');
  const sheen = ctx.createLinearGradient(c.x - wHalf, c.y - hHalf, c.x + wHalf, c.y + hHalf);
  sheen.addColorStop(0, 'rgba(255,255,255,0.65)');
  sheen.addColorStop(0.45, 'rgba(255,255,255,0.05)');
  sheen.addColorStop(0.7, `rgba(246,231,168,${0.15 + lit * 0.6})`);
  sheen.addColorStop(1, 'rgba(70,100,112,0.35)');
  poly(ctx, corners, sheen);
  ctx.strokeStyle = '#8A6B3A';
  ctx.lineWidth = 3 * s;
  ctx.beginPath();
  ctx.moveTo(corners[0].x, corners[0].y);
  for (const p of corners.slice(1)) ctx.lineTo(p.x, p.y);
  ctx.closePath(); ctx.stroke();
  if (lit > 0.03) {
    // Star glint where the beam strikes.
    const r = (10 + 4 * Math.sin(t * 5)) * s;
    ctx.strokeStyle = `rgba(255,248,214,${0.55 + lit * 0.45})`;
    ctx.lineWidth = 1.8 * s;
    ctx.beginPath();
    ctx.moveTo(c.x - r, c.y); ctx.lineTo(c.x + r, c.y);
    ctx.moveTo(c.x, c.y - r); ctx.lineTo(c.x, c.y + r);
    ctx.stroke();
  }
}

function drawPrism(ctx, state, view, x, y, t) {
  const s = view.scale;
  castShadow(ctx, state, view, x + 0.5, y + 0.5, 42, 12, 0.30);
  const { lit } = cellLight(state, x, y);
  const base = project(view, x + 0.5, y + 0.5, 6);
  poly(ctx, [
    { x: base.x - 14 * s, y: base.y + 5 * s },
    { x: base.x + 14 * s, y: base.y + 5 * s },
    { x: base.x + 8 * s, y: base.y - 4 * s },
    { x: base.x - 8 * s, y: base.y - 4 * s },
  ], '#43525B');
  ctx.strokeStyle = '#3A2C20';
  ctx.lineWidth = 4 * s;
  ctx.beginPath(); ctx.moveTo(base.x, base.y); ctx.lineTo(base.x, base.y - 20 * s); ctx.stroke();
  const c = { x: base.x, y: base.y - 40 * s + Math.sin(t * 1.6) * 2 * s };
  const r = 17 * s;
  const facets = [
    [{ x: c.x, y: c.y - r }, { x: c.x + r * 0.82, y: c.y + r * 0.62 }, { x: c.x, y: c.y + r * 0.3 }],
    [{ x: c.x, y: c.y - r }, { x: c.x, y: c.y + r * 0.3 }, { x: c.x - r * 0.82, y: c.y + r * 0.62 }],
    [{ x: c.x - r * 0.82, y: c.y + r * 0.62 }, { x: c.x, y: c.y + r * 0.3 }, { x: c.x + r * 0.82, y: c.y + r * 0.62 }],
  ];
  const cols = lit > 0.03
    ? ['rgba(246,231,168,0.95)', 'rgba(178,220,214,0.9)', 'rgba(226,140,110,0.85)']
    : ['rgba(150,190,196,0.85)', 'rgba(110,150,160,0.85)', 'rgba(90,124,138,0.85)'];
  facets.forEach((f, i) => poly(ctx, f, cols[i]));
  ctx.strokeStyle = 'rgba(239,230,207,0.8)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(c.x, c.y - r);
  ctx.lineTo(c.x + r * 0.82, c.y + r * 0.62);
  ctx.lineTo(c.x - r * 0.82, c.y + r * 0.62);
  ctx.closePath(); ctx.stroke();
  if (lit > 0.03) {
    const g = ctx.createRadialGradient(c.x, c.y, 2, c.x, c.y, 46 * s);
    g.addColorStop(0, 'rgba(246,231,168,0.18)');
    g.addColorStop(1, 'rgba(246,231,168,0)');
    ctx.fillStyle = g;
    ctx.fillRect(c.x - 46 * s, c.y - 46 * s, 92 * s, 92 * s);
  }
}

function drawRock(ctx, view, x, y, seed = 7, scaleMul = 1) {
  const s = view.scale * scaleMul;
  const rng = makeRng(seed * 131 + Math.round(x * 10) + Math.round(y * 17));
  const c = project(view, x + 0.5, y + 0.5, 0);
  ctx.strokeStyle = 'rgba(210,228,224,0.4)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 5 * s, 24 * s, 7.5 * s, 0, 0, 6.283);
  ctx.stroke();
  const pts = [];
  const n = 7;
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI - Math.PI;
    pts.push({
      x: c.x + Math.cos(a) * rng.range(13, 22) * s,
      y: c.y + Math.sin(a) * rng.range(9, 20) * s + 4 * s,
    });
  }
  poly(ctx, pts, '#3C4A52');
  poly(ctx, [pts[1], pts[2], pts[3], { x: c.x, y: c.y + 5 * s }], '#55666F');
  poly(ctx, [pts[3], pts[4], pts[5], { x: c.x, y: c.y + 5 * s }], '#2E3B44');
}

function drawExitGate(ctx, state, view, x, y, t) {
  const s = view.scale;
  castShadow(ctx, state, view, x + 0.5, y + 0.5, 52, 20, 0.30);
  const { glow } = cellLight(state, x, y);
  const c = project(view, x + 0.5, y + 0.5, 11);
  // A pillar of vermilion-tinged light: the exit is worth finding, and
  // findable, from anywhere in the harbour.
  const pillar = ctx.createLinearGradient(0, c.y - 215 * s, 0, c.y);
  pillar.addColorStop(0, 'rgba(226,84,60,0)');
  pillar.addColorStop(0.75, `rgba(246,205,140,${0.10 + glow * 0.12})`);
  pillar.addColorStop(1, `rgba(246,231,168,${0.20 + glow * 0.18})`);
  ctx.fillStyle = pillar;
  ctx.fillRect(c.x - 17 * s, c.y - 215 * s, 34 * s, 215 * s);
  const halo = ctx.createRadialGradient(c.x, c.y - 34 * s, 2, c.x, c.y - 34 * s, 58 * s);
  halo.addColorStop(0, `rgba(246,205,140,${0.32 + glow * 0.25})`);
  halo.addColorStop(1, 'rgba(246,205,140,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(c.x - 58 * s, c.y - 92 * s, 116 * s, 116 * s);
  // Twin vermilion pillars, double lintel, hanging lanterns, EXIT plaque.
  for (const side of [-1, 1]) {
    const px = c.x + side * 19 * s;
    ctx.fillStyle = PAL.vermilionDark;
    ctx.fillRect(px - 3.4 * s, c.y - 52 * s, 6.8 * s, 52 * s);
    ctx.fillStyle = PAL.vermilion;
    ctx.fillRect(px - 3.4 * s, c.y - 52 * s, 3.2 * s, 52 * s);
    const lampY = c.y - 40 * s + Math.sin(t * 1.8 + side) * 1.6 * s;
    ctx.strokeStyle = 'rgba(40,30,20,0.8)';
    ctx.lineWidth = 1.2 * s;
    ctx.beginPath(); ctx.moveTo(px, c.y - 47 * s); ctx.lineTo(px, lampY - 5 * s); ctx.stroke();
    ctx.fillStyle = PAL.lamp;
    ctx.beginPath();
    ctx.ellipse(px, lampY, 4.6 * s, 5.6 * s, 0, 0, 6.283);
    ctx.fill();
    ctx.strokeStyle = PAL.vermilionDark;
    ctx.stroke();
  }
  ctx.fillStyle = PAL.vermilion;
  ctx.fillRect(c.x - 30 * s, c.y - 58 * s, 60 * s, 6.5 * s);
  ctx.fillStyle = PAL.vermilionDark;
  ctx.fillRect(c.x - 30 * s, c.y - 53.5 * s, 60 * s, 2 * s);
  ctx.fillRect(c.x - 24 * s, c.y - 47 * s, 48 * s, 4.5 * s);
  // Plaque: EXIT plus the live shortest-road step count.
  const exitSteps = state.decision && state.decision.steps >= 0
    ? `EXIT ${state.decision.steps}` : 'EXIT';
  const plaqueW = (exitSteps.length > 4 ? 76 : 54) * s;
  ctx.fillStyle = '#1C2E3E';
  ctx.fillRect(c.x - plaqueW / 2, c.y - 45 * s, plaqueW, 19 * s);
  ctx.strokeStyle = PAL.lampDeep;
  ctx.lineWidth = 1.6 * s;
  ctx.strokeRect(c.x - plaqueW / 2, c.y - 45 * s, plaqueW, 19 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${15.5 * s}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(exitSteps, c.x, c.y - 35.2 * s);
  // Vermilion banner snapping in the harbour wind.
  const wave = Math.sin(t * 3.1) * 3 * s;
  poly(ctx, [
    { x: c.x + 24 * s, y: c.y - 47 * s },
    { x: c.x + 42 * s, y: c.y - 43 * s + wave },
    { x: c.x + 24 * s, y: c.y - 38 * s },
  ], PAL.vermilion);
}

function entityTag(ctx, x, y, text, colour, s, state) {
  if (state && state.mode === 'title') return;
  ctx.save();
  ctx.font = `700 ${10.5 * s}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const w = ctx.measureText(text).width + 12 * s;
  ctx.fillStyle = 'rgba(8,20,32,0.82)';
  ctx.beginPath(); ctx.roundRect(x - w / 2, y - 8 * s, w, 16 * s, 5 * s); ctx.fill();
  ctx.strokeStyle = colour;
  ctx.lineWidth = 1.2 * s; ctx.stroke();
  ctx.fillStyle = colour;
  ctx.fillText(text, x, y + 0.5 * s);
  ctx.restore();
}

function drawCheckpoint(ctx, state, view, x, y, t) {
  const s = view.scale;
  castShadow(ctx, state, view, x + 0.5, y + 0.5, 34, 8, 0.30);
  const c = project(view, x + 0.5, y + 0.5, 11);
  ctx.strokeStyle = '#2C3A42';
  ctx.lineWidth = 4.6 * s;
  ctx.beginPath(); ctx.moveTo(c.x, c.y); ctx.lineTo(c.x, c.y - 34 * s); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(c.x, c.y - 34 * s); ctx.quadraticCurveTo(c.x + 10 * s, c.y - 38 * s, c.x + 13 * s, c.y - 31 * s); ctx.stroke();
  const lampY = c.y - 25 * s;
  const g = ctx.createRadialGradient(c.x + 13 * s, lampY, 1, c.x + 13 * s, lampY, 30 * s);
  g.addColorStop(0, 'rgba(246,231,168,0.20)');
  g.addColorStop(1, 'rgba(246,231,168,0)');
  ctx.fillStyle = g;
  ctx.fillRect(c.x - 17 * s, lampY - 30 * s, 60 * s, 60 * s);
  ctx.fillStyle = '#22364A';
  ctx.fillRect(c.x + 8 * s, lampY - 7 * s, 10 * s, 13 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.fillRect(c.x + 10 * s, lampY - 4.5 * s, 6 * s, 8 * s);
  entityTag(ctx, c.x + 6 * s, c.y - 46 * s, 'LAMP', PAL.lamp, s, state);
}

// Twin violet portal ring: rune stones, a swirling disc and a light
// pillar. Both twins share the colour so the pair reads at a glance.
function drawPortal(ctx, state, view, x, y, t) {
  const s = view.scale;
  castShadow(ctx, state, view, x + 0.5, y + 0.5, 22, 15, 0.28);
  const c = project(view, x + 0.5, y + 0.5, 11);
  const pulse = 0.5 + 0.5 * Math.sin(t * 3.2 + x);
  const glow = ctx.createRadialGradient(c.x, c.y - 12 * s, 2, c.x, c.y - 12 * s, 42 * s);
  glow.addColorStop(0, `rgba(178,140,255,${0.16 + pulse * 0.08})`);
  glow.addColorStop(1, 'rgba(178,140,255,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(c.x - 42 * s, c.y - 54 * s, 84 * s, 84 * s);
  // Light pillar.
  const pillar = ctx.createLinearGradient(c.x, c.y - 52 * s, c.x, c.y);
  pillar.addColorStop(0, 'rgba(201,168,255,0)');
  pillar.addColorStop(1, `rgba(201,168,255,${0.30 + pulse * 0.16})`);
  ctx.fillStyle = pillar;
  ctx.fillRect(c.x - 7 * s, c.y - 52 * s, 14 * s, 52 * s);
  // Ground ring with rune ticks.
  ctx.strokeStyle = `rgba(201,168,255,${0.75 + pulse * 0.25})`;
  ctx.lineWidth = 2.8 * s;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 2 * s, 16 * s, 6.8 * s, 0, 0, 6.283);
  ctx.stroke();
  ctx.fillStyle = '#DCC8FF';
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * 6.283 + t * 0.7;
    ctx.beginPath();
    ctx.arc(c.x + Math.cos(a) * 16 * s, c.y + 2 * s + Math.sin(a) * 6.8 * s, 1.7 * s, 0, 6.283);
    ctx.fill();
  }
  // Swirling disc above the pad.
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = `rgba(220,200,255,${0.75 - i * 0.2})`;
    ctx.lineWidth = (2.4 - i * 0.5) * s;
    ctx.beginPath();
    ctx.ellipse(c.x, c.y - 16 * s, (11 - i * 3) * s, (5 - i * 1.2) * s, 0,
      t * (1.6 + i * 0.5) + i * 2.1, t * (1.6 + i * 0.5) + i * 2.1 + 4.2);
    ctx.stroke();
  }
  ctx.fillStyle = '#F2E8FF';
  ctx.beginPath(); ctx.arc(c.x, c.y - 16 * s, 2.4 * s, 0, 6.283); ctx.fill();
  entityTag(ctx, c.x, c.y - 58 * s, 'PORTAL', '#C9A8FF', s, state);
}

function drawOilFlask(ctx, state, view, x, y, t, glow) {
  const s = view.scale;
  const bob = Math.sin(t * 2.3 + x * 2 + y) * 2 * s;
  const c = project(view, x + 0.5, y + 0.5, 12);
  c.y += bob;
  const g = ctx.createRadialGradient(c.x, c.y, 1, c.x, c.y, 24 * s);
  g.addColorStop(0, `rgba(232,185,92,${0.16 + glow * 0.14})`);
  g.addColorStop(1, 'rgba(232,185,92,0)');
  ctx.fillStyle = g;
  ctx.fillRect(c.x - 24 * s, c.y - 24 * s, 48 * s, 48 * s);
  // Amber glass flask with a cork and a bright meniscus.
  ctx.fillStyle = 'rgba(196,124,44,0.95)';
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 3 * s, 6.4 * s, 7.6 * s, 0, 0, 6.283);
  ctx.fill();
  ctx.fillRect(c.x - 2.4 * s, c.y - 9 * s, 4.8 * s, 6 * s);
  ctx.fillStyle = '#C8A878';
  ctx.fillRect(c.x - 2.8 * s, c.y - 12 * s, 5.6 * s, 3.6 * s);
  ctx.fillStyle = 'rgba(255,240,200,0.85)';
  ctx.beginPath();
  ctx.ellipse(c.x - 2.2 * s, c.y, 1.8 * s, 4.4 * s, 0.3, 0, 6.283);
  ctx.fill();
  entityTag(ctx, c.x, c.y - 24 * s, 'OIL', PAL.lamp, s, state);
}

function drawKeeper(ctx, state, view, t) {
  const s = view.scale * 1.30; // hero scale: face and scarf read at thumbnail size
  const k = state.keeper;
  const anim = state.keeperAnim
    || { gait: 0, stride: 0, bob: 0, sway: 0, lean: 0, speed: 0, moving: false, dirX: 1, dirY: 0 };
  const lift = state.keeperOnBridge ? 8 : 11;
  // Bump nudge: lean a fraction of a cell into a refused step.
  let bumpX = 0;
  let bumpY = 0;
  if (state.bumpAnim) {
    const bp = Math.sin(Math.PI * Math.min(state.bumpAnim.age / 0.2, 1)) * 0.07;
    bumpX = state.bumpAnim.dx * bp;
    bumpY = state.bumpAnim.dy * bp;
  }
  const c = project(view, k.rx + 0.5 + bumpX, k.ry + 0.5 + bumpY, lift);
  castShadow(ctx, state, view, k.rx + 0.5 + bumpX, k.ry + 0.5 + bumpY, 34, 11);
  const pool = ctx.createRadialGradient(c.x, c.y - 8 * s, 2, c.x, c.y - 8 * s, 52 * s);
  pool.addColorStop(0, 'rgba(246,231,168,0.34)');
  pool.addColorStop(1, 'rgba(246,231,168,0)');
  ctx.fillStyle = pool;
  ctx.fillRect(c.x - 52 * s, c.y - 60 * s, 104 * s, 104 * s);
  // Gold ring under the keeper: YOU, here, unmistakable at any size.
  ctx.strokeStyle = `rgba(246,231,168,${0.75 + 0.25 * Math.sin(t * 4)})`;
  ctx.lineWidth = 2.8 * s;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 2 * s, 16 * s, 6.6 * s, 0, 0, 6.283);
  ctx.stroke();
  if (state.catchGrace > 0 && state.mode === 'playing') {
    // Grace after a catch/splash, drawn as a dashed outer ring that
    // shrinks as it runs out — shape and size, not colour alone.
    const gf = clamp(state.catchGrace / 3, 0, 1);
    ctx.strokeStyle = 'rgba(255,248,214,0.9)';
    ctx.lineWidth = 2 * s;
    ctx.setLineDash([5 * s, 4 * s]);
    ctx.beginPath();
    ctx.ellipse(c.x, c.y + 2 * s, (16 + gf * 9) * s, (6.6 + gf * 3.6) * s, 0, 0, 6.283);
    ctx.stroke();
    ctx.setLineDash([]);
  }
  // Walking pose: gait phase locked to distance, stride envelope for
  // starting and stopping. Body bobs twice a cell and sways over the
  // stance foot; at rest it just breathes.
  const gait = anim.gait || 0;
  const stride = clamp(anim.stride || 0, 0, 1);
  const breathe = anim.moving ? 0 : Math.sin(t * 1.8) * 0.8 * s;
  // Screen direction of the walk, for feet, sway and arm swing.
  const dirX = anim.dirX ?? 1;
  const dirY = anim.dirY ?? 0;
  let vx = (dirX - dirY) * view.tw / 2;
  let vy = (dirX + dirY) * view.th / 2;
  const vlen = Math.hypot(vx, vy) || 1;
  vx /= vlen; vy /= vlen;
  const swayPx = (anim.sway || 0) * 1.6 * s * stride;
  const bodyX = c.x - vy * swayPx;
  const bodyY = c.y - (anim.bob || 0) * 1.7 * s * stride - breathe + vx * swayPx * 0.4;
  // Facing blends through the front on a turn instead of mirror-flipping.
  const face = clamp(k.faceBlend ?? k.face ?? 1, -1, 1);
  // One boot: planted flat in stance, lifted and toe-down in swing.
  // Feet sit on the ground line (c), never bobbing with the body.
  const stridePx = vlen * 0.24 * stride;
  const footPose = (phase, side) => {
    const along = Math.sin(gait + phase) * stridePx;
    const liftPx = Math.max(0, Math.cos(gait + phase)) * 4 * s * stride;
    return {
      x: c.x + vx * along - vy * side * 4.2 * s,
      y: c.y + vy * along + vx * side * 4.2 * s - liftPx,
      lift: liftPx,
      side,
    };
  };
  const feet = [footPose(0, 1), footPose(Math.PI, -1)];
  const drawLeg = (foot) => {
    // Trouser leg from under the cloak hem to the boot.
    ctx.strokeStyle = '#1B2E3E';
    ctx.lineWidth = 4 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(bodyX + foot.side * 2.6 * s, bodyY - 7 * s);
    ctx.lineTo(foot.x, foot.y - 1.6 * s);
    ctx.stroke();
    // Boot: dark leather, toe pointing along the walk.
    ctx.save();
    ctx.translate(foot.x, foot.y);
    ctx.rotate(Math.atan2(vy, vx) + (foot.lift > 0.4 * s ? 0.35 : 0));
    ctx.fillStyle = '#2E2015';
    ctx.beginPath();
    ctx.ellipse(1.4 * s, 0, 5.4 * s, 2.5 * s, 0, 0, 6.283);
    ctx.fill();
    ctx.fillStyle = 'rgba(232,195,154,0.55)';
    ctx.beginPath();
    ctx.ellipse(3 * s, -0.8 * s, 2.6 * s, 1 * s, 0, 0, 6.283);
    ctx.fill();
    ctx.restore();
  };
  // Both legs draw over the cloak hem (far first) so neither boot
  // ever disappears behind the cloak mid-stride.
  const farFirst = feet[0].y <= feet[1].y ? feet : [feet[1], feet[0]];
  // A whisper of squash for bumps and oil; walking adds none.
  const squashAmt = clamp((state.keeperSquash || 0)
    + (anim.moving ? 0 : Math.sin(t * 1.8) * 0.01), -0.08, 0.08);
  ctx.save();
  ctx.translate(bodyX, bodyY);
  ctx.rotate(anim.lean || 0);
  ctx.scale(1 - 0.55 * squashAmt, 1 + squashAmt);
  ctx.translate(-bodyX, -bodyY);
  // Cloak: a tapered bell ending above the boots so the legs show,
  // with a vermilion scarf trailing gently behind.
  const speedF = clamp((anim.speed || 0) / 5, 0, 1);
  const scarfWave = Math.sin(t * 3.4) * 2 * s + (anim.bob || 0) * 1.2 * s * stride;
  const scarfLen = (15 + speedF * 4) * s;
  poly(ctx, [
    { x: bodyX - 2 * s * face, y: bodyY - 24 * s },
    { x: bodyX - scarfLen * face, y: bodyY - 19 * s + scarfWave - speedF * 2 * s },
    { x: bodyX - (scarfLen - 4 * s) * face, y: bodyY - 14 * s + scarfWave },
    { x: bodyX - 1 * s * face, y: bodyY - 19 * s },
  ], PAL.vermilion);
  ctx.beginPath();
  ctx.moveTo(bodyX - 11.4 * s, bodyY - 5 * s);
  ctx.quadraticCurveTo(bodyX - 10.4 * s, bodyY - 24 * s, bodyX, bodyY - 30 * s);
  ctx.quadraticCurveTo(bodyX + 10.4 * s, bodyY - 24 * s, bodyX + 11.4 * s, bodyY - 5 * s);
  ctx.quadraticCurveTo(bodyX, bodyY - 2 * s, bodyX - 11.4 * s, bodyY - 5 * s);
  ctx.closePath();
  const cloakGrad = ctx.createLinearGradient(bodyX - 12 * s, bodyY - 30 * s, bodyX + 12 * s, bodyY);
  cloakGrad.addColorStop(0, '#33566E');
  cloakGrad.addColorStop(0.55, '#27455C');
  cloakGrad.addColorStop(1, '#182E40');
  ctx.fillStyle = cloakGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(6,18,30,0.85)';
  ctx.lineWidth = 2.2 * s;
  ctx.stroke();
  // Cloak folds: three seam curves from shoulder to hem, catching the
  // lantern light on the facing side.
  ctx.lineWidth = 1.3 * s;
  for (const f of [-0.55, 0, 0.55]) {
    ctx.strokeStyle = f * face > 0 ? 'rgba(140,175,190,0.35)' : 'rgba(8,22,36,0.45)';
    ctx.beginPath();
    ctx.moveTo(bodyX + f * 5 * s, bodyY - 25 * s);
    ctx.quadraticCurveTo(bodyX + f * 9.5 * s, bodyY - 15 * s,
      bodyX + f * 10.5 * s, bodyY - 5.5 * s);
    ctx.stroke();
  }
  // Belt with a brass buckle, and a hem trim line.
  ctx.strokeStyle = 'rgba(46,32,21,0.9)';
  ctx.lineWidth = 2.6 * s;
  ctx.beginPath();
  ctx.moveTo(bodyX - 9.6 * s, bodyY - 13 * s);
  ctx.quadraticCurveTo(bodyX, bodyY - 11.4 * s, bodyX + 9.6 * s, bodyY - 13 * s);
  ctx.stroke();
  ctx.fillStyle = PAL.lampDeep;
  ctx.fillRect(bodyX + 1.5 * s * face - 1.8 * s, bodyY - 14.2 * s, 3.6 * s, 3 * s);
  ctx.strokeStyle = 'rgba(232,185,92,0.5)';
  ctx.lineWidth = 1.2 * s;
  ctx.beginPath();
  ctx.moveTo(bodyX - 10.8 * s, bodyY - 6.4 * s);
  ctx.quadraticCurveTo(bodyX, bodyY - 3.6 * s, bodyX + 10.8 * s, bodyY - 6.4 * s);
  ctx.stroke();
  // Scarf stripes and fringe at the trailing tip.
  ctx.strokeStyle = 'rgba(255,214,190,0.65)';
  ctx.lineWidth = 1.4 * s;
  for (const f of [0.45, 0.68]) {
    const sx = bodyX - scarfLen * f * face;
    const sy = bodyY - 19 * s + scarfWave * f;
    ctx.beginPath(); ctx.moveTo(sx, sy - 2.4 * s); ctx.lineTo(sx, sy + 2.8 * s); ctx.stroke();
  }
  ctx.strokeStyle = PAL.vermilion;
  for (let i = 0; i < 3; i++) {
    const tx = bodyX - scarfLen * face;
    const ty = bodyY - 19 * s + scarfWave - speedF * 2 * s + i * 2.2 * s;
    ctx.beginPath(); ctx.moveTo(tx, ty);
    ctx.lineTo(tx - 3.4 * s * face, ty + 1.6 * s); ctx.stroke();
  }
  // Hood and face in lantern light.
  const headY = bodyY - 32 * s;
  ctx.fillStyle = '#1E3648';
  ctx.beginPath(); ctx.arc(bodyX, headY, 9.2 * s, 0, 6.283); ctx.fill();
  const skinGrad = ctx.createRadialGradient(
    bodyX + 3.4 * s * face, headY - 1 * s, 1, bodyX + 1.9 * s * face, headY + 1.4 * s, 7 * s);
  skinGrad.addColorStop(0, '#F4D7B2');
  skinGrad.addColorStop(0.65, '#E8C39A');
  skinGrad.addColorStop(1, '#C99B72');
  ctx.fillStyle = skinGrad;
  ctx.beginPath(); ctx.arc(bodyX + 1.9 * s * face, headY + 1.4 * s, 5.6 * s, 0, 6.283); ctx.fill();
  // Ear, hair tuft escaping the hood, and a blinking eye with catchlight.
  ctx.fillStyle = '#D9AE82';
  ctx.beginPath(); ctx.arc(bodyX - 0.6 * s * face, headY + 1.8 * s, 1.7 * s, 0, 6.283); ctx.fill();
  ctx.strokeStyle = 'rgba(90,64,44,0.9)';
  ctx.lineWidth = 1.5 * s; ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(bodyX + 0.4 * s * face, headY - 3.6 * s);
  ctx.quadraticCurveTo(bodyX + 3.2 * s * face, headY - 5.2 * s, bodyX + 5.4 * s * face, headY - 3.4 * s);
  ctx.stroke();
  const keeperBlink = (t % 3.7) > 3.58 ? 0.15 : 1;
  ctx.fillStyle = '#22364A';
  ctx.beginPath();
  ctx.ellipse(bodyX + 3.4 * s * face, headY + 0.6 * s, 1.05 * s, 1.05 * keeperBlink * s, 0, 0, 6.283);
  ctx.fill();
  if (keeperBlink > 0.5) {
    ctx.fillStyle = 'rgba(255,250,235,0.95)';
    ctx.beginPath(); ctx.arc(bodyX + 3.75 * s * face, headY + 0.25 * s, 0.34 * s, 0, 6.283); ctx.fill();
  }
  // Mouth line above the beard.
  ctx.strokeStyle = 'rgba(130,80,58,0.85)';
  ctx.lineWidth = 1.1 * s;
  ctx.beginPath();
  ctx.moveTo(bodyX + 3.6 * s * face, headY + 4.1 * s);
  ctx.quadraticCurveTo(bodyX + 4.8 * s * face, headY + 4.5 * s, bodyX + 5.8 * s * face, headY + 4.0 * s);
  ctx.stroke();
  // Hood rim, brow, nose, cheek warmth and a short keeper's beard.
  ctx.strokeStyle = 'rgba(150,185,195,0.55)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath(); ctx.arc(bodyX + 0.8 * s * face, headY, 8.2 * s, -1.9, 1.5); ctx.stroke();
  ctx.strokeStyle = 'rgba(60,42,30,0.8)';
  ctx.lineWidth = 1.3 * s;
  ctx.beginPath();
  ctx.moveTo(bodyX + 1.8 * s * face, headY - 1.6 * s);
  ctx.lineTo(bodyX + 4.6 * s * face, headY - 1.9 * s);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(160,105,70,0.8)';
  ctx.beginPath();
  ctx.moveTo(bodyX + 5.2 * s * face, headY + 1.2 * s);
  ctx.lineTo(bodyX + 6.1 * s * face, headY + 2.8 * s);
  ctx.stroke();
  ctx.fillStyle = 'rgba(226,140,110,0.35)';
  ctx.beginPath(); ctx.arc(bodyX + 2.6 * s * face, headY + 3.4 * s, 1.9 * s, 0, 6.283); ctx.fill();
  ctx.fillStyle = 'rgba(90,72,58,0.85)';
  ctx.beginPath();
  ctx.ellipse(bodyX + 3.2 * s * face, headY + 5.6 * s, 3.4 * s, 2.2 * s, 0.3 * face, 0, Math.PI);
  ctx.fill();
  ctx.strokeStyle = 'rgba(210,190,165,0.55)';
  ctx.lineWidth = 0.9 * s;
  for (const bf of [-1.6, 0, 1.6]) {
    ctx.beginPath();
    ctx.moveTo(bodyX + (3.2 + bf) * s * face, headY + 5.8 * s);
    ctx.quadraticCurveTo(bodyX + (3.4 + bf) * s * face, headY + 7.4 * s,
      bodyX + (3.0 + bf * 0.7) * s * face, headY + 8.2 * s);
    ctx.stroke();
  }
  // Free arm swinging opposite the lantern arm, mitten at the end.
  const freeSwing = Math.sin(gait) * 3.4 * s * stride;
  const freeHandX = bodyX - 8.6 * s * face + vx * freeSwing;
  const freeHandY = bodyY - 12 * s + vy * freeSwing;
  ctx.strokeStyle = '#1E3648';
  ctx.lineWidth = 3.6 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(bodyX - 5.5 * s * face, bodyY - 20 * s);
  ctx.quadraticCurveTo(bodyX - 9.5 * s * face, bodyY - 16 * s, freeHandX, freeHandY);
  ctx.stroke();
  ctx.fillStyle = '#8A5A44';
  ctx.beginPath(); ctx.arc(freeHandX, freeHandY, 2.3 * s, 0, 6.283); ctx.fill();
  // The lantern arm swings against the stride, like a walker's arm;
  // the lantern itself hangs from the fist on its own pendulum.
  const armSwing = -Math.sin(gait) * 3.2 * s * stride;
  const handX = bodyX + 7.5 * s * face + vx * armSwing;
  const handY = bodyY - 17 * s + vy * armSwing;
  const swing = state.lanternAngle || 0;
  const hang = 10.5 * s;
  const lx = handX + Math.sin(swing) * hang + 4.5 * s * face;
  const ly = handY + Math.cos(swing) * hang;
  ctx.strokeStyle = 'rgba(40,30,20,0.9)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.moveTo(bodyX + 5 * s * face, bodyY - 19 * s);
  ctx.lineTo(handX, handY);
  ctx.lineTo(lx, ly - 6.5 * s);
  ctx.stroke();
  const lg = ctx.createRadialGradient(lx, ly, 1, lx, ly, 26 * s);
  lg.addColorStop(0, 'rgba(246,231,168,0.65)');
  lg.addColorStop(1, 'rgba(246,231,168,0)');
  ctx.fillStyle = lg;
  ctx.fillRect(lx - 26 * s, ly - 26 * s, 52 * s, 52 * s);
  ctx.save();
  ctx.translate(lx, ly - 6.5 * s);
  ctx.rotate(swing * 0.85);
  ctx.fillStyle = '#22364A';
  ctx.fillRect(-4.4 * s, 0, 8.8 * s, 11 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.fillRect(-2.8 * s, 2 * s, 5.6 * s, 7 * s);
  // Cage bars, cap ring and a flickering flame teardrop.
  ctx.strokeStyle = 'rgba(20,34,48,0.9)';
  ctx.lineWidth = 1.1 * s;
  for (const bx of [-2.8, 0, 2.8]) {
    ctx.beginPath(); ctx.moveTo(bx * s, 1.4 * s); ctx.lineTo(bx * s, 9.6 * s); ctx.stroke();
  }
  ctx.beginPath(); ctx.arc(0, -1.6 * s, 2.2 * s, Math.PI, 0); ctx.stroke();
  const flick = 1 + Math.sin(t * 11 + swing * 4) * 0.14;
  ctx.fillStyle = '#FFF6DC';
  ctx.beginPath();
  ctx.ellipse(0, 5.6 * s, 1.5 * s, 2.7 * s * flick, swing * 0.4, 0, 6.283);
  ctx.fill();
  ctx.restore();
  ctx.restore();
  drawLeg(farFirst[0]);
  drawLeg(farFirst[1]);
  if (state.mode === 'title') return;
  // YOU tag floating over the keeper's hood.
  ctx.font = `700 ${12.5 * s}px Georgia, serif`;
  const youLabel = 'YOU';
  const youW = ctx.measureText(youLabel).width + 16 * s;
  const youX = bodyX - youW / 2;
  const youY = bodyY - 66 * s + Math.sin(t * 2.6) * 1.6 * s;
  ctx.fillStyle = 'rgba(10,26,40,0.92)';
  ctx.beginPath();
  ctx.roundRect(youX, youY, youW, 19 * s, 9 * s);
  ctx.fill();
  ctx.strokeStyle = PAL.lampDeep;
  ctx.lineWidth = 1.5 * s;
  ctx.stroke();
  poly(ctx, [
    { x: bodyX - 4 * s, y: youY + 19 * s },
    { x: bodyX + 4 * s, y: youY + 19 * s },
    { x: bodyX, y: youY + 25 * s },
  ], 'rgba(10,26,40,0.92)');
  ctx.fillStyle = PAL.lamp;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(youLabel, bodyX, youY + 10 * s);
  ctx.textBaseline = 'alphabetic';
}


// The shortest road ahead: cyan dashed preview from keeper to gate,
// chevrons showing direction, portal jumps drawn as arcs. This is the
// decision the player is making, drawn on the harbour itself.
function drawDecisionPath(ctx, state, view, t) {
  if (state.mode === 'title' || state.mode === 'complete') return;
  const d = state.decision;
  if (!d || !d.path || d.path.length < 2) return;
  const s = view.scale;
  const pts = d.path.map(([x, y]) => project(view, x + 0.5, y + 0.5, 10));
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([9 * s, 7 * s]);
  ctx.lineDashOffset = -(t * 26 % 16) * s;
  ctx.strokeStyle = 'rgba(120,220,245,0.9)';
  ctx.lineWidth = 3.6 * s;
  ctx.beginPath();
  ctx.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) {
    const jump = Math.abs(d.path[i][0] - d.path[i - 1][0]) +
      Math.abs(d.path[i][1] - d.path[i - 1][1]) > 1;
    if (jump) {
      const mx = (pts[i - 1].x + pts[i].x) / 2;
      const my = Math.min(pts[i - 1].y, pts[i].y) - 46 * s;
      ctx.quadraticCurveTo(mx, my, pts[i].x, pts[i].y);
    } else {
      ctx.lineTo(pts[i].x, pts[i].y);
    }
  }
  ctx.stroke();
  ctx.setLineDash([]);
  // Chevrons every few cells.
  ctx.strokeStyle = 'rgba(210,245,255,0.95)';
  ctx.lineWidth = 2.6 * s;
  for (let i = 2; i < pts.length; i += 3) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    const len = Math.hypot(dx, dy) || 1;
    const ux = dx / len, uy = dy / len;
    ctx.beginPath();
    ctx.moveTo(pts[i].x - ux * 7 * s - uy * 5 * s, pts[i].y - uy * 7 * s + ux * 5 * s);
    ctx.lineTo(pts[i].x, pts[i].y);
    ctx.lineTo(pts[i].x - ux * 7 * s + uy * 5 * s, pts[i].y - uy * 7 * s - ux * 5 * s);
    ctx.stroke();
  }
  ctx.restore();
}

// The charted route: every cell the keeper has walked, drawn as a
// thick gold road over the harbour so progress reads at thumbnail
// size — where you came from, and how far the gate still is.
function drawRoute(ctx, state, view) {
  if (state.mode === 'title') return;
  const route = state.route || [];
  if (route.length < 2) return;
  const s = view.scale;
  const pts = route.map((cell) => project(view, cell.x + 0.5, cell.y + 0.5, 9));
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.strokeStyle = 'rgba(232,185,92,0.55)';
  ctx.lineWidth = 11 * s;
  const traceRoute = () => {
    ctx.beginPath();
    pts.forEach((pt, i) => {
      const prev = route[i - 1];
      const jump = prev &&
        Math.abs(route[i].x - prev.x) + Math.abs(route[i].y - prev.y) > 1;
      if (i === 0 || jump) ctx.moveTo(pt.x, pt.y); else ctx.lineTo(pt.x, pt.y);
    });
    ctx.stroke();
  };
  traceRoute();
  ctx.strokeStyle = 'rgba(255,240,190,0.92)';
  ctx.lineWidth = 4.6 * s;
  traceRoute();
  // Footprint ticks along the road: motion evidence in a still.
  ctx.fillStyle = 'rgba(255,248,214,0.95)';
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i].x - pts[i - 1].x;
    const dy = pts[i].y - pts[i - 1].y;
    const len = Math.hypot(dx, dy) || 1;
    const side = i % 2 ? 1 : -1;
    ctx.beginPath();
    ctx.ellipse(pts[i].x - dy / len * 5 * s * side, pts[i].y + dx / len * 5 * s * side,
      3.4 * s, 1.9 * s, Math.atan2(dy, dx), 0, 6.283);
    ctx.fill();
  }
  // Start pin.
  ctx.fillStyle = PAL.lamp;
  ctx.beginPath(); ctx.arc(pts[0].x, pts[0].y, 4.4 * s, 0, 6.283); ctx.fill();
  ctx.strokeStyle = '#7A5A20';
  ctx.lineWidth = 1.4 * s;
  ctx.stroke();
  ctx.restore();
}

// The harbour warden: red coat, tall hat, swinging cudgel lantern.
// His beat is drawn as a dashed red line so the danger zone — and
// the gap you must time — is visible before he ever catches you.
function drawGuardian(ctx, state, view, patrol, t) {
  const s = view.scale * 1.24; // matches keeper hero scale
  const wt = state.wardenTime != null ? state.wardenTime : state.time;
  const g = guardianAt(patrol, wt);
  const a = project(view, patrol.from[0] + 0.5, patrol.from[1] + 0.5, 9);
  const b = project(view, patrol.to[0] + 0.5, patrol.to[1] + 0.5, 9);
  ctx.save();
  ctx.strokeStyle = 'rgba(255,120,90,0.9)';
  ctx.lineWidth = 4 * s;
  ctx.setLineDash([7 * s, 6 * s]);
  ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
  ctx.setLineDash([]);
  for (const end of [a, b]) {
    ctx.fillStyle = 'rgba(226,84,60,0.8)';
    ctx.beginPath(); ctx.arc(end.x, end.y, 3.6 * s, 0, 6.283); ctx.fill();
  }
  ctx.restore();
  // Next-step preview: dotted red route for the next 2.2 seconds and a
  // ghost ring where he will stand — plan the gap before he moves.
  const preview = guardianPreview(patrol, wt, 2.2);
  ctx.save();
  ctx.fillStyle = 'rgba(255,150,120,0.85)';
  preview.points.forEach((pt, i) => {
    if (i === 0) return;
    const pp = project(view, pt.x + 0.5, pt.y + 0.5, 9);
    ctx.globalAlpha = 0.25 + (i / preview.points.length) * 0.65;
    ctx.beginPath(); ctx.arc(pp.x, pp.y, (1.6 + i * 0.22) * s, 0, 6.283); ctx.fill();
  });
  ctx.globalAlpha = 1;
  const ghost = project(view, preview.next.x + 0.5, preview.next.y + 0.5, 9);
  ctx.strokeStyle = 'rgba(255,170,140,0.95)';
  ctx.lineWidth = 2.2 * s;
  ctx.setLineDash([4 * s, 3.4 * s]);
  ctx.beginPath();
  ctx.ellipse(ghost.x, ghost.y + 2 * s, 13 * s, 5.6 * s, 0, 0, 6.283);
  ctx.stroke();
  ctx.setLineDash([]);
  // NEXT on a dark plate: bare pale text vanished over lit bridges.
  ctx.font = `700 ${11 * s}px Georgia, serif`;
  const nextW = ctx.measureText('NEXT').width + 12 * s;
  ctx.fillStyle = 'rgba(60,16,10,0.92)';
  ctx.beginPath();
  ctx.roundRect(ghost.x - nextW / 2, ghost.y - 24 * s, nextW, 16 * s, 5 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,190,160,0.8)';
  ctx.lineWidth = 1.1 * s;
  ctx.stroke();
  ctx.fillStyle = '#FFE8DC';
  ctx.textAlign = 'center';
  ctx.fillText('NEXT', ghost.x, ghost.y - 12 * s);
  ctx.restore();
  const lift = 8;
  const c = project(view, g.x + 0.5, g.y + 0.5, lift);
  // Vision cone: where he is looking is where the danger is.
  const ahead = project(view, g.x + 0.5 + (patrol.to[0] - patrol.from[0]) * 0.001 + g.face * 1.9,
    g.y + 0.5 + (patrol.to[1] - patrol.from[1]) * 0.001, lift);
  const coneGrad = ctx.createRadialGradient(c.x, c.y, 4 * s, c.x, c.y, 74 * s);
  coneGrad.addColorStop(0, 'rgba(226,84,60,0.15)');
  coneGrad.addColorStop(1, 'rgba(226,84,60,0)');
  ctx.fillStyle = coneGrad;
  ctx.beginPath();
  ctx.moveTo(c.x, c.y);
  ctx.lineTo(ahead.x - 26 * s, ahead.y + 12 * s);
  ctx.lineTo(ahead.x + 26 * s, ahead.y + 12 * s);
  ctx.closePath(); ctx.fill();
  const stride = Math.sin(wt * 7.2) * 3.4 * s;
  const bob = Math.abs(Math.sin(wt * 7.2)) * 1.6 * s;
  // Danger ring on his cell.
  ctx.strokeStyle = `rgba(226,84,60,${0.55 + 0.3 * Math.sin(t * 5)})`;
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.ellipse(c.x, c.y + 2 * s, 15 * s, 6 * s, 0, 0, 6.283);
  ctx.stroke();
  castShadow(ctx, state, view, g.x + 0.5, g.y + 0.5, 36, 11);
  // Boots mid-stride.
  ctx.fillStyle = '#241812';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(c.x + side * stride * g.face, c.y - Math.max(0, side * Math.cos(wt * 7.2)) * 2 * s,
      5 * s, 2.4 * s, 0, 0, 6.283);
    ctx.fill();
  }
  const bodyY = c.y - bob;
  // Red coat, bell-shaped like the keeper's cloak but unmistakably his.
  ctx.beginPath();
  ctx.moveTo(c.x - 12.4 * s, bodyY - 4 * s);
  ctx.quadraticCurveTo(c.x - 11.2 * s, bodyY - 25 * s, c.x, bodyY - 31 * s);
  ctx.quadraticCurveTo(c.x + 11.2 * s, bodyY - 25 * s, c.x + 12.4 * s, bodyY - 4 * s);
  ctx.quadraticCurveTo(c.x, bodyY - 1 * s, c.x - 12.4 * s, bodyY - 4 * s);
  ctx.closePath();
  const coatGrad = ctx.createLinearGradient(c.x - 12 * s, bodyY - 31 * s, c.x + 12 * s, bodyY);
  coatGrad.addColorStop(0, '#C04A32');
  coatGrad.addColorStop(0.55, '#A83A28');
  coatGrad.addColorStop(1, '#742416');
  ctx.fillStyle = coatGrad;
  ctx.fill();
  ctx.strokeStyle = 'rgba(40,8,4,0.9)';
  ctx.lineWidth = 2.2 * s;
  ctx.stroke();
  // Coat folds and a darker skirt hem.
  ctx.lineWidth = 1.3 * s;
  for (const f of [-0.55, 0.55]) {
    ctx.strokeStyle = f * g.face > 0 ? 'rgba(255,180,150,0.30)' : 'rgba(60,14,8,0.45)';
    ctx.beginPath();
    ctx.moveTo(c.x + f * 5 * s, bodyY - 27 * s);
    ctx.quadraticCurveTo(c.x + f * 10 * s, bodyY - 16 * s, c.x + f * 11 * s, bodyY - 5 * s);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(255,205,170,0.4)';
  ctx.beginPath();
  ctx.moveTo(c.x - 11.6 * s, bodyY - 6.2 * s);
  ctx.quadraticCurveTo(c.x, bodyY - 3.4 * s, c.x + 11.6 * s, bodyY - 6.2 * s);
  ctx.stroke();
  // Brass buttons, belt and buckle; white collar at the throat.
  ctx.fillStyle = PAL.lampDeep;
  for (let i = 0; i < 3; i++) {
    ctx.beginPath(); ctx.arc(c.x + 1.2 * s * g.face, bodyY - (22 - i * 5) * s, 1.5 * s, 0, 6.283); ctx.fill();
  }
  ctx.fillStyle = '#3A2418';
  ctx.fillRect(c.x - 9.4 * s, bodyY - 11.6 * s, 18.8 * s, 3 * s);
  ctx.fillStyle = PAL.lampDeep;
  ctx.fillRect(c.x - 2 * s, bodyY - 11.9 * s, 4 * s, 3.6 * s);
  ctx.fillStyle = '#EFE6CF';
  poly(ctx, [
    { x: c.x - 4.6 * s, y: bodyY - 29.5 * s },
    { x: c.x + 4.6 * s, y: bodyY - 29.5 * s },
    { x: c.x, y: bodyY - 24.5 * s },
  ], '#EFE6CF');
  // Head, tall hat with a vermilion band.
  const headY = bodyY - 34 * s;
  const wSkin = ctx.createRadialGradient(c.x + 3 * s * g.face, headY - 1.4 * s, 1, c.x + 1.4 * s * g.face, headY, 6.4 * s);
  wSkin.addColorStop(0, '#F0D0A8'); wSkin.addColorStop(1, '#C79A70');
  ctx.fillStyle = wSkin;
  ctx.beginPath(); ctx.arc(c.x + 1.4 * s * g.face, headY, 5 * s, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#D9AE82';
  ctx.beginPath(); ctx.arc(c.x - 1.2 * s * g.face, headY + 0.6 * s, 1.5 * s, 0, 6.283); ctx.fill();
  ctx.fillStyle = 'rgba(214,120,96,0.32)';
  ctx.beginPath(); ctx.arc(c.x + 2.4 * s * g.face, headY + 2.2 * s, 1.7 * s, 0, 6.283); ctx.fill();
  const wardenBlink = ((t + 1.9) % 4.3) > 4.18 ? 0.15 : 1;
  ctx.fillStyle = '#22364A';
  ctx.beginPath();
  ctx.ellipse(c.x + 3.2 * s * g.face, headY - 0.4 * s, 1.05 * s, 1.05 * wardenBlink * s, 0, 0, 6.283);
  ctx.fill();
  if (wardenBlink > 0.5) {
    ctx.fillStyle = 'rgba(255,250,235,0.95)';
    ctx.beginPath(); ctx.arc(c.x + 3.55 * s * g.face, headY - 0.75 * s, 0.32 * s, 0, 6.283); ctx.fill();
  }
  // Brow, nose and the warden's moustache.
  ctx.strokeStyle = 'rgba(50,34,24,0.85)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(c.x + 1.4 * s * g.face, headY - 2.2 * s);
  ctx.lineTo(c.x + 4.8 * s * g.face, headY - 1.7 * s);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(160,105,70,0.85)';
  ctx.lineWidth = 1.2 * s;
  ctx.beginPath();
  ctx.moveTo(c.x + 5.4 * s * g.face, headY + 0.6 * s);
  ctx.lineTo(c.x + 6.3 * s * g.face, headY + 2.2 * s);
  ctx.stroke();
  ctx.fillStyle = 'rgba(70,52,40,0.92)';
  ctx.beginPath();
  ctx.ellipse(c.x + 3.8 * s * g.face, headY + 3.6 * s, 3.2 * s, 1.5 * s, 0.25 * g.face, 0, 6.283);
  ctx.fill();
  ctx.fillStyle = '#1C2E3E';
  ctx.fillRect(c.x - 6.4 * s, headY - 15 * s, 12.8 * s, 11 * s);
  ctx.fillRect(c.x - 8.6 * s, headY - 5.4 * s, 17.2 * s, 2.4 * s);
  ctx.fillStyle = PAL.vermilion;
  ctx.fillRect(c.x - 6.4 * s, headY - 8.4 * s, 12.8 * s, 3 * s);
  ctx.fillStyle = 'rgba(190,214,224,0.28)';
  ctx.fillRect(c.x - 6.4 * s, headY - 15 * s, 3.2 * s, 11 * s);
  ctx.fillStyle = PAL.lampDeep;
  ctx.fillRect(c.x + 2.6 * s * g.face - 1.6 * s, headY - 8.7 * s, 3.2 * s, 3.6 * s);
  // Cudgel arm swinging against the stride.
  const handX = c.x + 8.6 * s * g.face;
  const handY = bodyY - 16 * s + Math.sin(wt * 7.2) * 2.4 * s;
  ctx.strokeStyle = '#5C4632';
  ctx.lineWidth = 3 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(c.x + 5 * s * g.face, bodyY - 20 * s);
  ctx.lineTo(handX, handY);
  ctx.lineTo(handX + 5 * s * g.face, handY - 8 * s);
  ctx.stroke();
  ctx.fillStyle = '#8A6B4A';
  ctx.beginPath(); ctx.arc(handX + 5.6 * s * g.face, handY - 9 * s, 2.8 * s, 0, 6.283); ctx.fill();
  // His own red lantern, swinging against the stride in the free hand.
  const lhX = c.x - 10.5 * s * g.face - Math.sin(wt * 7.2) * 2.2 * s;
  const lhY = bodyY - 13 * s + Math.cos(wt * 7.2) * 1.4 * s;
  ctx.strokeStyle = '#7A2E20';
  ctx.lineWidth = 3.2 * s;
  ctx.beginPath();
  ctx.moveTo(c.x - 5.5 * s * g.face, bodyY - 21 * s);
  ctx.quadraticCurveTo(c.x - 10 * s * g.face, bodyY - 17 * s, lhX, lhY - 5 * s);
  ctx.stroke();
  const lg2 = ctx.createRadialGradient(lhX, lhY, 1, lhX, lhY, 20 * s);
  lg2.addColorStop(0, 'rgba(255,140,100,0.55)');
  lg2.addColorStop(1, 'rgba(255,140,100,0)');
  ctx.fillStyle = lg2;
  ctx.fillRect(lhX - 20 * s, lhY - 20 * s, 40 * s, 40 * s);
  ctx.fillStyle = '#2A1A14';
  ctx.fillRect(lhX - 3.6 * s, lhY - 5 * s, 7.2 * s, 9.4 * s);
  ctx.fillStyle = '#FF9A6B';
  ctx.fillRect(lhX - 2.2 * s, lhY - 3.4 * s, 4.4 * s, 6.2 * s);
  if (state.toolFx && state.toolFx.decoy > 0) {
    // Gull Decoy: he stops and stares up at the circling gull.
    const gx2 = c.x + Math.sin(t * 2.6) * 16 * s;
    const gy2 = headY - 30 * s + Math.cos(t * 3.4) * 3 * s;
    ctx.strokeStyle = '#EFE6CF';
    ctx.lineWidth = 2 * s;
    ctx.lineCap = 'round';
    const flap = Math.sin(t * 14) * 3.4 * s;
    ctx.beginPath();
    ctx.moveTo(gx2 - 8 * s, gy2 - flap);
    ctx.quadraticCurveTo(gx2 - 2 * s, gy2 + 2 * s, gx2, gy2);
    ctx.quadraticCurveTo(gx2 + 2 * s, gy2 + 2 * s, gx2 + 8 * s, gy2 - flap);
    ctx.stroke();
    ctx.fillStyle = '#FFF3C4';
    ctx.font = `700 ${13 * s}px Georgia, serif`;
    ctx.textAlign = 'center';
    ctx.fillText('?', c.x + 9 * s, headY - 12 * s);
  }
  // WARDEN label, same language as the keeper's YOU tag.
  ctx.font = `700 ${11 * s}px Georgia, serif`;
  const label = 'WARDEN';
  const tw = ctx.measureText(label).width + 14 * s;
  const lx = c.x - tw / 2;
  const ly = headY - 34 * s;
  ctx.fillStyle = 'rgba(120,28,18,0.92)';
  ctx.beginPath();
  ctx.roundRect(lx, ly, tw, 17 * s, 8 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,190,160,0.8)';
  ctx.lineWidth = 1.2 * s;
  ctx.stroke();
  ctx.fillStyle = '#FFE8DC';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, c.x, ly + 9 * s);
  ctx.textBaseline = 'alphabetic';
}

function drawBuoy(ctx, view, buoy, t) {
  const s = view.scale;
  const bob = Math.sin(t * 1.4 + buoy.phase) * 2.4 * s;
  const c = project(view, buoy.x, buoy.y, 0);
  c.y += bob;
  ctx.strokeStyle = 'rgba(210,228,224,0.35)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath(); ctx.ellipse(c.x, c.y + 5 * s, 13 * s, 4 * s, 0, 0, 6.283); ctx.stroke();
  poly(ctx, [
    { x: c.x - 7 * s, y: c.y + 4 * s }, { x: c.x + 7 * s, y: c.y + 4 * s },
    { x: c.x + 3.4 * s, y: c.y - 9 * s }, { x: c.x - 3.4 * s, y: c.y - 9 * s },
  ], buoy.red ? PAL.vermilion : '#3E7A6E');
  ctx.fillStyle = '#E8E0CC';
  ctx.fillRect(c.x - 5.4 * s, c.y - 3 * s, 10.8 * s, 3 * s);
  const blink = (Math.sin(t * 2.1 + buoy.phase * 3) > 0.72) ? 1 : 0.15;
  ctx.fillStyle = `rgba(246,231,168,${blink})`;
  ctx.beginPath(); ctx.arc(c.x, c.y - 12 * s, 2.6 * s, 0, 6.283); ctx.fill();
}

// The volumetric beam: additive cones along every traced segment, with
// rolling fog noise inside and a lens flare at the source. Segments come
// from the same trace that decides which bridges hold, so the picture and
// the rules never disagree.
function drawBeam(ctx, state, view, t) {
  const s = view.scale;
  const lens = lighthouseLens(state, view);
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const seg of state.beamSegments) {
    const a = project(view, seg.x1, seg.y1, 0);
    const b = project(view, seg.x2, seg.y2, 0);
    // The beam leaves the lens high and settles onto the water.
    const startZ = seg.fromLens ? lens.y : a.y - 34 * s;
    const start = { x: seg.fromLens ? lens.x : a.x, y: startZ };
    const end = { x: b.x, y: b.y - 6 * s };
    const dx = end.x - start.x;
    const dy = end.y - start.y;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len;
    const ny = dx / len;
    const w0 = 7 * s;
    const w1 = (26 + seg.energy * 30) * s;
    const vis = seg.fromLens ? seg.energy : Math.min(1, seg.energy * 1.9);
    const grad = ctx.createLinearGradient(start.x, start.y, end.x, end.y);
    grad.addColorStop(0, `rgba(246,231,168,${0.23 * vis + 0.07})`);
    grad.addColorStop(0.55, `rgba(246,219,150,${0.11 * vis + 0.03})`);
    grad.addColorStop(1, 'rgba(246,219,150,0)');
    poly(ctx, [
      { x: start.x + nx * w0, y: start.y + ny * w0 },
      { x: end.x + nx * w1, y: end.y + ny * w1 },
      { x: end.x - nx * w1, y: end.y - ny * w1 },
      { x: start.x - nx * w0, y: start.y - ny * w0 },
    ], grad);
    // Volumetric bands: slow god-ray stripes drifting along the cone,
    // so the light has texture and depth, not just a flat wedge.
    for (let band = 0; band < 5; band++) {
      const bf = ((band / 5 + t * 0.018) % 1);
      const bx = start.x + dx * bf;
      const by = start.y + dy * bf;
      const bw2 = (w0 + (w1 - w0) * bf) * 0.92;
      const bandAlpha = Math.sin(bf * Math.PI) * 0.055 * vis;
      ctx.strokeStyle = `rgba(255,240,200,${bandAlpha.toFixed(3)})`;
      ctx.lineWidth = (7 + bf * 13) * s;
      ctx.beginPath();
      ctx.moveTo(bx - nx * bw2, by - ny * bw2);
      ctx.lineTo(bx + nx * bw2, by + ny * bw2);
      ctx.stroke();
    }
    // Bright core.
    const core = ctx.createLinearGradient(start.x, start.y, end.x, end.y);
    core.addColorStop(0, `rgba(255,248,214,${0.26 * vis + 0.08})`);
    core.addColorStop(1, 'rgba(255,248,214,0)');
    ctx.strokeStyle = core;
    ctx.lineWidth = 4 * s;
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(start.x, start.y); ctx.lineTo(end.x, end.y); ctx.stroke();
    // Dust and fog motes drifting inside the light.
    ctx.fillStyle = 'rgba(255,244,196,0.5)';
    const motes = 16;
    for (let i = 0; i < motes; i++) {
      const f = ((i * 0.618 + t * 0.045) % 1);
      const spread = (Math.sin(i * 12.9898) * 0.5) * w1 * f;
      const mx = lerp(start.x, end.x, f) + nx * spread;
      const my = lerp(start.y, end.y, f) + ny * spread + Math.sin(t * 1.7 + i * 2.3) * 2 * s;
      ctx.globalAlpha = 0.35 * (1 - f) * seg.energy + 0.05;
      ctx.beginPath(); ctx.arc(mx, my, (1 + f * 1.8) * s, 0, 6.283); ctx.fill();
    }
    ctx.globalAlpha = 1;
  }
  // Lens flare: a horizontal streak and a soft ring at the lamp.
  const streak = ctx.createLinearGradient(lens.x - 90 * s, lens.y, lens.x + 90 * s, lens.y);
  streak.addColorStop(0, 'rgba(246,231,168,0)');
  streak.addColorStop(0.5, 'rgba(255,248,214,0.55)');
  streak.addColorStop(1, 'rgba(246,231,168,0)');
  ctx.fillStyle = streak;
  ctx.fillRect(lens.x - 90 * s, lens.y - 1.6 * s, 180 * s, 3.2 * s);
  ctx.strokeStyle = 'rgba(246,231,168,0.35)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath(); ctx.arc(lens.x, lens.y, 21 * s, 0, 6.283); ctx.stroke();
  ctx.restore();
}

// Drifting fog banks (levels with drift) plus ambient harbour mist.
function drawDriftFog(ctx, state, view, t) {
  const s = view.scale;
  for (const blob of state.fogBlobs) {
    const p = project(view, blob.x, blob.y, 14);
    const r = blob.r * view.tw * 0.62;
    const g = ctx.createRadialGradient(p.x, p.y, 4, p.x, p.y, r);
    g.addColorStop(0, 'rgba(186,208,206,0.42)');
    g.addColorStop(0.65, 'rgba(160,188,188,0.22)');
    g.addColorStop(1, 'rgba(160,188,188,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 0.44, 0, 0, 6.283);
    ctx.fill();
  }
  // A second, denser core inside each drifting bank, offset downwind.
  for (const blob of state.fogBlobs) {
    const p = project(view, blob.x + 0.35, blob.y + 0.2, 18);
    const r = blob.r * view.tw * 0.40;
    const g = ctx.createRadialGradient(p.x, p.y, 3, p.x, p.y, r);
    g.addColorStop(0, 'rgba(205,226,224,0.40)');
    g.addColorStop(1, 'rgba(205,226,224,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(p.x, p.y, r, r * 0.46, 0, 0, 6.283);
    ctx.fill();
  }
  // Foreground mist along the near edge: depth in front of the board,
  // kept below the HUD stack and very faint.
  {
    const fy = view.h * 0.985;
    const g = ctx.createLinearGradient(0, fy - 90 * s, 0, view.h);
    g.addColorStop(0, 'rgba(150,180,182,0)');
    g.addColorStop(1, 'rgba(150,180,182,0.13)');
    ctx.fillStyle = g;
    ctx.fillRect(0, fy - 90 * s, view.w, 90 * s);
  }
  // Slow mist sheets crossing the whole harbour.
  for (let i = 0; i < 3; i++) {
    const speed = 9 + i * 5;
    const mx = ((t * speed + i * 430) % (view.w + 520)) - 260;
    const my = view.h * (0.34 + i * 0.19) + Math.sin(t * 0.22 + i * 2) * 14 * s;
    const g = ctx.createRadialGradient(mx, my, 10, mx, my, 300 * s);
    g.addColorStop(0, `rgba(150,180,182,${0.10 - i * 0.02})`);
    g.addColorStop(1, 'rgba(150,180,182,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(mx, my, 300 * s, 52 * s, 0, 0, 6.283);
    ctx.fill();
  }
}

// Multiply lighting map: the whole harbour is painted first, then one
// offscreen light map is multiplied over it. Ambient night dims
// everything to a blue-grey floor; light is added back (in the map,
// with 'lighter') only where the single source actually reaches — the
// lens, the traced beam segments, lit/residual bridge cells — plus the
// two other focal points the eye is meant to find: the keeper's hand
// lantern and the vermilion exit. Additive glow in the scene itself is
// reserved for those same three focals; everything else is lit, not
// glowing. The map canvas is cached and sized at device pixels, so the
// multiply stays crisp on retina displays.
let lightCanvas = null;
let lightCtx = null;
function drawLightingMap(ctx, state, view, t) {
  // Half resolution: light is soft, the upscale is invisible, and the
  // multiply costs a quarter of a full-screen pass.
  const dpr = (view.dpr || 1) * 0.5;
  const bw = Math.max(2, Math.round(view.w * dpr));
  const bh = Math.max(2, Math.round(view.h * dpr));
  if (!lightCanvas) {
    lightCanvas = document.createElement('canvas');
    lightCtx = lightCanvas.getContext('2d');
  }
  if (lightCanvas.width !== bw || lightCanvas.height !== bh) {
    lightCanvas.width = bw;
    lightCanvas.height = bh;
  }
  const g = lightCtx;
  const s = view.scale;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.globalCompositeOperation = 'source-over';
  g.globalAlpha = 1;
  // Ambient floor: dawn is brighter and warmer than deep night.
  g.fillStyle = state.level.dawn ? 'rgb(196,186,184)' : 'rgb(150,162,190)';
  g.fillRect(0, 0, view.w, view.h);
  g.globalCompositeOperation = 'lighter';
  const pool = (x, y, r, rgba) => {
    const grad = g.createRadialGradient(x, y, 2, x, y, r);
    grad.addColorStop(0, rgba);
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = grad;
    g.fillRect(x - r, y - r, r * 2, r * 2);
  };
  // Focal 1: the lens and every traced beam segment.
  const lens = lighthouseLens(state, view);
  pool(lens.x, lens.y, 250 * s, 'rgba(255,224,160,0.85)');
  g.lineCap = 'round';
  for (const seg of state.beamSegments) {
    const a = project(view, seg.x1, seg.y1, 0);
    const b = project(view, seg.x2, seg.y2, 0);
    const start = seg.fromLens ? lens : { x: a.x, y: a.y - 34 * s };
    const end = { x: b.x, y: b.y - 6 * s };
    g.strokeStyle = `rgba(255,216,150,${0.34 * Math.min(1, seg.energy + 0.25)})`;
    g.lineWidth = 58 * s;
    g.beginPath(); g.moveTo(start.x, start.y); g.lineTo(end.x, end.y); g.stroke();
    g.strokeStyle = `rgba(255,232,180,${0.30 * Math.min(1, seg.energy + 0.25)})`;
    g.lineWidth = 26 * s;
    g.beginPath(); g.moveTo(start.x, start.y); g.lineTo(end.x, end.y); g.stroke();
  }
  // Lit and afterglow bridge cells hold their light in the map, so the
  // road reads even where the beam cone has swept past.
  const roadKeys = new Set([...state.lit.keys(), ...state.residual.keys()]);
  for (const key of roadKeys) {
    const x = key % state.level.w;
    const y = Math.floor(key / state.level.w);
    if (!'.FGoI'.includes(cellAt(state.level, x, y))) continue;
    const { glow } = cellLight(state, x, y);
    if (glow < 0.05) continue;
    const c = project(view, x + 0.5, y + 0.5, 4);
    g.fillStyle = `rgba(255,220,160,${0.30 * glow})`;
    g.beginPath();
    g.ellipse(c.x, c.y, view.tw * 0.58, view.th * 0.72, 0, 0, 6.283);
    g.fill();
  }
  // Focal 2: the keeper's hand lantern.
  const kp = project(view, state.keeper.rx + 0.5, state.keeper.ry + 0.5, 16);
  pool(kp.x, kp.y, 125 * s, 'rgba(255,226,170,0.62)');
  // Focal 3: the exit gate.
  const ep = project(view, state.level.exit.x + 0.5, state.level.exit.y + 0.5, 22);
  pool(ep.x, ep.y, 150 * s, 'rgba(255,196,150,0.58)');
  void t;
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.imageSmoothingEnabled = true;
  ctx.drawImage(lightCanvas, 0, 0, view.w, view.h);
  ctx.restore();
}

// Full world render: sky and sea, tiles back-to-front, entities sorted by
// depth, then the beam and fog over everything.
export function drawWorld(ctx, state, view, t) {
  const level = state.level;
  drawSkyAndSea(ctx, state, view, t);

  for (let sum = 0; sum <= level.w + level.h - 2; sum++) {
    for (let x = 0; x < level.w; x++) {
      const y = sum - x;
      if (y < 0 || y >= level.h) continue;
      drawTile(ctx, state, view, x, y, t);
    }
  }

  // Atmospheric depth wash over the board plane: far (top) cells lift
  // toward fog, near (bottom) cells deepen — the board's own three
  // layers inside the harbour, before entities stand on it.
  {
    const pal = paletteFor(level);
    const wash = ctx.createLinearGradient(0, view.h * 0.10, 0, view.h * 0.96);
    wash.addColorStop(0, `rgba(${pal.fog},0.15)`);
    wash.addColorStop(0.45, `rgba(${pal.fog},0)`);
    wash.addColorStop(1, 'rgba(2,10,18,0.16)');
    ctx.fillStyle = wash;
    ctx.fillRect(0, view.h * 0.10, view.w, view.h * 0.86);
  }

  drawRoute(ctx, state, view);
  drawDecisionPath(ctx, state, view, t);
  if (state.anchor && state.mode !== 'title') {
    // Dropped anchor: gold ring, anchor glyph and label at the checkpoint.
    const s = view.scale;
    const a = project(view, state.anchor.x + 0.5, state.anchor.y + 0.5, 11);
    ctx.strokeStyle = `rgba(246,231,168,${0.65 + 0.3 * Math.sin(t * 4)})`;
    ctx.lineWidth = 2.4 * s;
    ctx.beginPath();
    ctx.ellipse(a.x, a.y + 2 * s, 15 * s, 6.2 * s, 0, 0, 6.283);
    ctx.stroke();
    ctx.strokeStyle = PAL.lamp;
    ctx.lineWidth = 2.6 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(a.x, a.y - 20 * s); ctx.lineTo(a.x, a.y - 4 * s);
    ctx.moveTo(a.x - 5 * s, a.y - 15 * s); ctx.lineTo(a.x + 5 * s, a.y - 15 * s);
    ctx.moveTo(a.x - 7 * s, a.y - 9 * s);
    ctx.quadraticCurveTo(a.x, a.y - 1 * s, a.x + 7 * s, a.y - 9 * s);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(a.x, a.y - 22.5 * s, 2.6 * s, 0, 6.283); ctx.stroke();
    ctx.fillStyle = 'rgba(10,26,40,0.9)';
    ctx.font = `700 ${9.5 * s}px Georgia, serif`;
    const aw = ctx.measureText('ANCHOR').width + 12 * s;
    ctx.beginPath(); ctx.roundRect(a.x - aw / 2, a.y - 40 * s, aw, 15 * s, 7 * s); ctx.fill();
    ctx.strokeStyle = PAL.lampDeep; ctx.lineWidth = 1.2 * s; ctx.stroke();
    ctx.fillStyle = PAL.lamp;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('ANCHOR', a.x, a.y - 32 * s);
    ctx.textBaseline = 'alphabetic';
  }

  const entities = [];
  for (const boat of state.decor.boats) {
    entities.push({ depth: boat.x + boat.y, draw: () => drawSailBoat(ctx, state, view, boat.x - 0.5, boat.y - 0.5, t, boat) });
  }
  for (const rock of state.decor.rocks) {
    entities.push({ depth: rock.x + rock.y, draw: () => drawRock(ctx, view, rock.x - 0.5, rock.y - 0.5, rock.seed, rock.s) });
  }
  for (const buoy of state.decor.buoys) {
    entities.push({ depth: buoy.x + buoy.y, draw: () => drawBuoy(ctx, view, buoy, t) });
  }
  for (let y = 0; y < level.h; y++) {
    for (let x = 0; x < level.w; x++) {
      const ch = cellAt(level, x, y);
      const key = y * level.w + x;
      const depth = x + y + 0.5;
      if (ch === 'H') entities.push({ depth, draw: () => drawHouse(ctx, state, view, x, y, t) });
      else if (ch === 'L') entities.push({ depth, draw: () => drawLighthouse(ctx, state, view, x, y, t) });
      else if (ch === 'S') entities.push({ depth, draw: () => drawSailBoat(ctx, state, view, x, y, t) });
      else if (ch === 'M') entities.push({ depth, draw: () => drawMirror(ctx, state, view, x, y, '/', t) });
      else if (ch === 'N') entities.push({ depth, draw: () => drawMirror(ctx, state, view, x, y, '\\', t) });
      else if (ch === 'P') entities.push({ depth, draw: () => drawPrism(ctx, state, view, x, y, t) });
      else if (ch === 'R') entities.push({ depth, draw: () => drawRock(ctx, view, x, y, x * 31 + y * 7, 0.95) });
      else if (ch === 'X') entities.push({ depth, draw: () => drawExitGate(ctx, state, view, x, y, t) });
      else if (ch === 'C') entities.push({ depth, draw: () => drawCheckpoint(ctx, state, view, x, y, t) });
      else if (ch === 'T' || ch === 'U') entities.push({ depth, draw: () => drawPortal(ctx, state, view, x, y, t) });
      if ((ch === 'o' || ch === '*') && !state.oilsTaken.has(key)) {
        const { glow } = cellLight(state, x, y);
        entities.push({ depth: depth + 0.1, draw: () => drawOilFlask(ctx, state, view, x, y, t, glow) });
      }
    }
  }
  for (const patrol of state.guardians || []) {
    const g = guardianAt(patrol, state.wardenTime != null ? state.wardenTime : state.time);
    entities.push({ depth: g.x + g.y + 0.55, draw: () => drawGuardian(ctx, state, view, patrol, t) });
  }
  entities.push({
    depth: state.keeper.rx + state.keeper.ry + 0.6,
    draw: () => drawKeeper(ctx, state, view, t),
  });
  entities.sort((a, b) => a.depth - b.depth);
  for (const e of entities) e.draw();

  drawBeam(ctx, state, view, t);
  drawLightingMap(ctx, state, view, t);
  // Foreground fog is the nearest layer: it drifts in front of the
  // lit harbour, unlit itself, which is what sells the depth.
  drawDriftFog(ctx, state, view, t);
}
