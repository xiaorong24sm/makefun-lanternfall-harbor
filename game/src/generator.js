// Seeded harbour generation for Lanternfall Harbor.
//
// Nights 19-124, the Daily Harbor, Endless Fog and the Time Trial are all
// built here from a seed string: same seed, same harbour, every run, on
// every machine. Two families:
//
//   open harbour — a winding main road from keeper to gate with branch
//     roads to oil dead-ends, loops, quay islands, and the night's
//     mechanics (fog banks, tide gate, sails, storm, drift, rooftops,
//     warden beats) laid over it;
//   mirror / prism harbour — the proven house-wall geometry of the hand
//     nights (the only road east is folded light), with seeded west-side
//     branches, oil placement and weather, so the reflection always works.
//
// Solvability is by construction, then proven by tests/validate.mjs:
// the main road always connects keeper, checkpoint and gate; every oil
// sits on a branch off that road; tall blockers (houses, sails) are only
// placed where the straight line from the lighthouse to every road cell
// stays clear, so every bridge cell can be lit directly (mirror/prism
// nights keep their proven east geometry untouched).

import { makeRng, hashSeed, clamp } from './prng.js';

export const W = 20;
export const H = 13;

// Six night palettes, cycled across all 124 nights (see render-world.js).
export const PALETTE_NAMES = [
  'Indigo Watch', 'Verdigris Hour', 'Ember Dusk',
  'Violet Squall', 'Jade Fog', 'Rosewater Dawn',
];

const key = (x, y) => y * W + x;
const inBounds = (x, y) => x >= 0 && y >= 0 && x < W && y < H;

// Distance from point (px,py) to segment (ax,ay)-(bx,by).
function segDist(px, py, ax, ay, bx, by) {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy || 1;
  const t = clamp(((px - ax) * dx + (py - ay) * dy) / len2, 0, 1);
  return Math.hypot(px - (ax + dx * t), py - (ay + dy * t));
}

function bfsDist(grid, start) {
  const dist = new Map([[key(start.x, start.y), 0]]);
  const queue = [start];
  while (queue.length) {
    const { x, y } = queue.shift();
    const d = dist.get(key(x, y));
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (!inBounds(nx, ny) || dist.has(key(nx, ny))) continue;
      if ('#KCX*.FGoTUI'.includes(grid[ny][nx])) {
        dist.set(key(nx, ny), d + 1);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return dist;
}

// ---- Open harbour ---------------------------------------------------------

function openHarbour(rng, opts) {
  const grid = Array.from({ length: H }, () => Array(W).fill('~'));
  const road = new Set();
  const startY = rng.int(2, 4);
  const exitY = rng.int(4, 8);
  const lighthouse = { x: 0, y: 0 };
  const start = { x: 0, y: startY };
  const exit = { x: 19, y: exitY };

  const carve = (x, y, ch = '.') => {
    if (!inBounds(x, y)) return;
    if (grid[y][x] === '~' || grid[y][x] === '.') grid[y][x] = ch;
    road.add(key(x, y));
  };
  const carvePath = (ax, ay, bx, by) => {
    // Manhattan road, vertical/horizontal order shuffled per segment so
    // the road bends differently from seed to seed.
    let x = ax;
    let y = ay;
    carve(x, y);
    const verticalFirst = rng.chance(0.5);
    const stepX = () => { while (x !== bx) { x += Math.sign(bx - x); carve(x, y); } };
    const stepY = () => { while (y !== by) { y += Math.sign(by - y); carve(x, y); } };
    if (verticalFirst) { stepY(); stepX(); } else { stepX(); stepY(); }
  };

  // Waypoints east, y wandering; the last approach is a straight run so a
  // warden beat (and a readable final dash) always fits.
  const waypoints = [{ x: 1, y: startY }];
  let y = startY;
  for (const wx of [4, 7, 10, 13]) {
    y = clamp(y + rng.int(-3, 3), 1, 11);
    waypoints.push({ x: wx, y });
  }
  waypoints.push({ x: 14, y: exitY }, { x: 18, y: exitY });
  for (let i = 1; i < waypoints.length; i++) {
    carvePath(waypoints[i - 1].x, waypoints[i - 1].y, waypoints[i].x, waypoints[i].y);
  }
  carve(1, startY);
  // A flat opening run too: the second warden of the late nights beats it.
  for (let x = 1; x <= 4; x++) carve(x, startY);

  // Checkpoint lamp on a mid waypoint; quay islands (solid rest stops)
  // on some others.
  const checkpoint = waypoints[3];
  for (const wp of waypoints.slice(1, 5)) {
    if (rng.chance(0.55)) grid[wp.y][wp.x] = '#';
  }
  grid[checkpoint.y][checkpoint.x] = 'C';

  // Branch roads to oil dead-ends.
  const roadCells = () => [...road].map((k) => ({ x: k % W, y: Math.floor(k / W) }));
  const oils = [];
  const branchCount = 5 + (opts.tier >= 3 ? 1 : 0) + (opts.oilRich ? 2 : 0);
  for (let b = 0; b < branchCount; b++) {
    const cells = roadCells().filter((c) => c.x >= 2 && c.x <= 16);
    let { x, y: by } = rng.pick(cells);
    const dir = rng.pick([[0, -1], [0, 1], [1, 0], [-1, 0]]);
    const len = rng.int(2, 4);
    let end = null;
    for (let i = 0; i < len; i++) {
      const nx = x + dir[0];
      const ny = by + dir[1];
      if (!inBounds(nx, ny) || nx === 0 || nx === 19) break;
      x = nx; by = ny;
      if (grid[by][x] === '~') { carve(x, by); end = { x, y: by }; }
      else if (road.has(key(x, by))) { end = null; break; }
    }
    if (end && grid[end.y][end.x] === '.') {
      grid[end.y][end.x] = rng.chance(0.3) ? '*' : 'o';
      if (grid[end.y][end.x] === '*') road.add(key(end.x, end.y));
      oils.push(end);
    }
  }
  // Waypoint plazas: 2x2 light-decks where roads meet, so the harbour
  // reads as a network of quays, not a single thread over water.
  for (const wp of waypoints.slice(1, 5)) {
    for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [-1, 0]]) {
      const px = wp.x + dx;
      const py = wp.y + dy;
      if (inBounds(px, py) && grid[py][px] === '~' && rng.chance(0.75)) carve(px, py);
    }
  }
  // A parallel lane shadowing part of the main road, joined at both ends.
  {
    const a = waypoints[1];
    const b = waypoints[3];
    const laneY = clamp(a.y + (rng.chance(0.5) ? 2 : -2), 1, 11);
    carvePath(a.x, a.y, a.x, laneY);
    carvePath(a.x, laneY, b.x, laneY);
    carvePath(b.x, laneY, b.x, b.y);
  }
  // Loop shortcuts: second roads between columns of the main road.
  for (let loop = 0; loop < 2; loop++) {
    const cells = roadCells().filter((c) => c.x >= 3 && c.x <= 9);
    const a = rng.pick(cells);
    const cells2 = roadCells().filter((c) => c.x >= a.x + 4 && c.x <= 15 && Math.abs(c.y - a.y) <= 4);
    if (cells2.length) {
      const b = rng.pick(cells2);
      carvePath(a.x, a.y, b.x, b.y);
    }
  }
  // Oil on the road itself if branches came up short: 4-6 flasks a night.
  let guard = 0;
  while (oils.length < 4 && guard++ < 60) {
    const c = rng.pick(roadCells().filter((cell) => cell.x >= 3 && cell.x <= 17));
    if (grid[c.y][c.x] === '.') { grid[c.y][c.x] = 'o'; oils.push(c); }
  }

  // Mechanics laid over the road (never on start/checkpoint/gate/oil,
  // never on the flat warden runs).
  const flatRun = new Set();
  for (let x = 14; x <= 18; x++) flatRun.add(key(x, exitY));
  for (let x = 1; x <= 4; x++) flatRun.add(key(x, startY));
  const plainRoad = () => roadCells().filter((c) =>
    grid[c.y][c.x] === '.' && !flatRun.has(key(c.x, c.y)) && c.x >= 3 && c.x <= 16);
  if (opts.fog) {
    const clusters = opts.tier >= 5 ? 3 : 2;
    for (let i = 0; i < clusters; i++) {
      // Fog stays east of x=6 and in small banks: a bank near the lens
      // would drink the beam before it reaches the far shore at all.
      const cells = plainRoad().filter((cell) => cell.x >= 6);
      if (!cells.length) break;
      let c = rng.pick(cells);
      for (let j = 0; j < rng.int(2, 3); j++) {
        if (grid[c.y][c.x] === '.' && !flatRun.has(key(c.x, c.y))) grid[c.y][c.x] = 'F';
        const next = [[1, 0], [-1, 0], [0, 1], [0, -1]]
          .map(([dx, dy]) => ({ x: c.x + dx, y: c.y + dy }))
          .filter((n) => inBounds(n.x, n.y) && grid[n.y][n.x] === '.' && !flatRun.has(key(n.x, n.y)));
        if (!next.length) break;
        c = rng.pick(next);
      }
    }
  }
  if (opts.gate) {
    const cells = plainRoad().filter((c) => c.x >= 6 && c.x <= 13);
    if (cells.length) {
      const c = rng.pick(cells);
      grid[c.y][c.x] = 'G';
    }
  }

  // Scenery that must not shadow the road: houses and sails are placed
  // only where no lighthouse-to-road sight line passes near them.
  const shadowFree = (bx, by) => {
    for (const k of road) {
      const cx = k % W;
      const cy = Math.floor(k / W);
      if (segDist(bx + 0.5, by + 0.5, 0.5, 0.5, cx + 0.5, cy + 0.5) < 1.05 &&
          Math.hypot(cx - bx, cy - by) > 1.01) return false;
    }
    return true;
  };
  const scatter = (ch, count, nearRoadOnly) => {
    let placed = 0;
    guard = 0;
    while (placed < count && guard++ < 300) {
      const x = rng.int(1, 18);
      const yy = rng.int(0, 12);
      if (grid[yy][x] !== '~') continue;
      const nearRoad = [[1, 0], [-1, 0], [0, 1], [0, -1]]
        .some(([dx, dy]) => inBounds(x + dx, yy + dy) && road.has(key(x + dx, yy + dy)));
      if (nearRoadOnly && !nearRoad) continue;
      if ((ch === 'H' || ch === 'S') && !shadowFree(x, yy)) continue;
      grid[yy][x] = ch;
      placed++;
    }
  };
  scatter('S', opts.sail ? 5 : 3, true);
  scatter('H', 4, false);
  scatter('R', 7, false);
  scatter('#', opts.rooftops ? 12 : 8, true);

  // Lightability repair: simulate the straight ray from the lens to
  // every road cell (distance falloff + fog drink, as beam.js marches
  // it). If a cell would arrive too dim, clear the fog banks on its
  // sight line. The validator then proves the full cone sweep.
  for (let pass = 0; pass < 3; pass++) {
    let repaired = false;
    for (const k of road) {
      const cx = k % W;
      const cy = Math.floor(k / W);
      if (!'.FGo'.includes(grid[cy][cx])) continue;
      const dx = cx - lighthouse.x;
      const dy = cy - lighthouse.y;
      const dist = Math.hypot(dx, dy);
      const steps = Math.max(1, Math.ceil(dist / 0.07));
      let energy = 1;
      const fogOnLine = [];
      for (let i = 1; i <= steps; i++) {
        const sx = Math.floor(lighthouse.x + 0.5 + (dx * i) / steps);
        const sy = Math.floor(lighthouse.y + 0.5 + (dy * i) / steps);
        energy -= 0.07 / 26;
        if (inBounds(sx, sy) && grid[sy][sx] === 'F') {
          energy -= 0.07 * 0.07;
          fogOnLine.push([sx, sy]);
        }
      }
      if (energy <= 0.20 && fogOnLine.length) {
        for (const [fx, fy] of fogOnLine) {
          if (grid[fy][fx] === 'F') { grid[fy][fx] = '.'; repaired = true; }
        }
      }
    }
    if (!repaired) break;
  }

  // Ice slick: a straight run of road frozen pale. Step on it and you
  // slide until stone, a wall, or the end of the ice stops you.
  if (opts.ice) {
    const runs = [];
    for (let yy = 0; yy < H; yy++) {
      let run = [];
      for (let xx = 0; xx <= W; xx++) {
        const ok = xx < W && grid[yy][xx] === '.' && !flatRun.has(key(xx, yy)) &&
          xx >= 3 && xx <= 16;
        if (ok) run.push([xx, yy]);
        else { if (run.length >= 3) runs.push(run); run = []; }
      }
    }
    for (let xx = 0; xx < W; xx++) {
      let run = [];
      for (let yy = 0; yy <= H; yy++) {
        const ok = yy < H && grid[yy][xx] === '.' && !flatRun.has(key(xx, yy)) &&
          xx >= 3 && xx <= 16;
        if (ok) run.push([xx, yy]);
        else { if (run.length >= 3) runs.push(run); run = []; }
      }
    }
    if (runs.length) {
      const run = rng.pick(runs);
      const len = Math.min(run.length, rng.int(3, 5));
      const startAt = rng.int(0, run.length - len);
      for (let i = 0; i < len; i++) {
        const [ix, iy] = run[startAt + i];
        grid[iy][ix] = 'I';
      }
    }
  }
  // Twin portal pads: violet rings on the road, west and east. Step on
  // one and you arrive at its twin. Optional shortcut, never required:
  // the road itself always connects, so no night hinges on the jump.
  if (opts.portal) {
    const west = [];
    const east = [];
    for (const k of road) {
      const cx = k % W;
      const cy = Math.floor(k / W);
      if (flatRun.has(k)) continue;
      if (!'.#'.includes(grid[cy][cx])) continue;
      if (cx >= 3 && cx <= 8) west.push([cx, cy]);
      if (cx >= 12 && cx <= 17) east.push([cx, cy]);
    }
    if (west.length && east.length) {
      const [tx, ty] = rng.pick(west);
      const far = east.filter(([ex, ey]) => Math.hypot(ex - tx, ey - ty) >= 6);
      const [ux, uy] = rng.pick(far.length ? far : east);
      grid[ty][tx] = 'T';
      grid[uy][ux] = 'U';
    }
  }

  grid[lighthouse.y][lighthouse.x] = 'L';
  grid[start.y][start.x] = 'K';
  grid[exit.y][exit.x] = 'X';
  if (!'o*'.includes(grid[exitY][18])) grid[exitY][18] = '.';

  const wardens = [];
  if (opts.warden) {
    wardens.push({ from: [14, exitY], to: [17, exitY], phase: rng.range(0, 1) });
  }
  if (opts.warden2) {
    wardens.push({ from: [1, startY], to: [4, startY], phase: rng.range(0, 1) });
  }
  return { grid, start, exit, lighthouse, wardens };
}

// ---- Mirror / prism harbour -------------------------------------------------
// The house wall at x=11 with its gap at y=5, lighthouse west at (0,5):
// the proven skeleton of The Mirror Quay / Prism Split / Dawn Watch.
// Seeds vary the west branches, oil spots, scenery and weather; the east
// geometry the folded beam must light is never touched.

function foldedHarbour(rng, opts) {
  // Exact proven geometry: west approach + house wall from the hand
  // nights, east rooms per kind. Seeds vary oil spots, one west spur,
  // fog/gate on the approach, scenery and warden phase — never the
  // cells the folded beam must light.
  const WEST = [
    '#~~....~~~~',
    '~~#.~~~~..#',
    'K#.....#..~',
    '##.....#.o~',
    '~.~~~~~...~',
    'L.#~~~~...C',
    '~.~~o.o.~~~',
    '~.~~....~~~',
    '~.#~~~~.~~~',
    '~.#~~~~.~~~',
    '~.#~~~~.~~~',
    '~.~~~~~.~~~',
    '~#..~R~#~H~',
  ];
  const EAST = {
    mirror: [
      'R.~..~~~~', 'H~~..##X~', 'H~~..~~~~', 'H~~..~~~~', 'H#~..~~~~',
      '....M~~~~', 'H~~~~~~~~', 'H~~~~~~~~', 'H~~~~~~~~', 'H~#~~~~~~',
      'H~~~~~~~~', 'H~~~~~~~~', 'H~R~~~~~~',
    ],
    'double-mirror': [
      'H~~.M...X', 'H~~..##~~', 'H~~..~~~~', 'H~~..~~~~', 'H#~..~~~~',
      '....M~~~~', 'H~~~~~~~~', 'H~~~~~~~~', 'H~~~~~~~~', 'H~#~~~~~~',
      'H~~~~~~~~', 'H~~~~~~~~', 'H~R~~~~~~',
    ],
    prism: [
      'H~~~~~R~~', 'H~~~~*~~~', 'H~~~~##~~', 'H~~~~##~~', 'H#.##..~~',
      '....P..#~', 'H#.##..~~', 'H####..~~', 'H~~~~..#~', 'H~#~~..X~',
      'H~~~~.##~', 'H~~~~~~~~', 'H~R~~~H~~',
    ],
    'prism-mirror': [
      'H~~~~~R~~', 'H~~~~*~~~', 'H~~~~##o~', 'H~~~~#..~', 'H#.##..M~',
      '....P..#~', 'H#.##..~~', 'H####..~~', 'H~~~~..#~', 'H~#~~..X~',
      'H~~~~.##~', 'H~~~~~~~~', 'H~R~~~H~~',
    ],
  };
  const kind = opts.kind;
  const grid = WEST.map((row, y) => (row + EAST[kind][y]).split(''));
  const put = (x, y, ch) => { grid[y][x] = ch; };

  // Seeded west spur: a short oil dead-end off an existing road cell.
  const spurs = [
    [[7, 0], [8, 0]], [[8, 6]], [[2, 11]], [[6, 8], [5, 8]],
    [[7, 12], [8, 12]], [[3, 1]], [[8, 3]],
  ];
  const spur = rng.pick(spurs);
  spur.forEach(([x, y], i) => put(x, y, i === spur.length - 1 ? 'o' : '.'));
  // Oil spots seeded among proven reachable west cells (two of four).
  const oilSpots = [[9, 3], [4, 6], [6, 6], [5, 0]];
  const shuffled = [...oilSpots];
  // Fisher-Yates with the seeded stream: sort(() => rng.next() - 0.5)
  // is implementation-defined and made Node and Chrome generate
  // different harbours from the same seed.
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  for (const [x, y] of oilSpots) if (grid[y][x] === 'o') put(x, y, '.');
  for (const [x, y] of shuffled.slice(0, 2)) put(x, y, 'o');
  // Fog never sits on the approach beam row: folded light arrives at
  // the far shore with little to spare, and a bank at the lens would
  // leave the east road dark. It crowds the north branch instead.
  if (opts.fog) { put(8, 2, 'F'); put(9, 2, 'F'); }
  if (opts.gate) put(9, 5, 'G');
  if (kind === 'prism' && rng.chance(0.6)) {
    put(17, 8, 'o'); // east oil on the south road
  }
  const wardens = opts.warden
    ? [{ from: [11, 5], to: [14, 5], phase: rng.range(0, 1) }]
    : [];
  return {
    grid,
    start: { x: 0, y: 2 },
    exit: kind === 'mirror' ? { x: 18, y: 1 }
      : kind === 'double-mirror' ? { x: 19, y: 0 } : { x: 18, y: 9 },
    lighthouse: { x: 0, y: 5 },
    wardens,
  };
}

// ---- Public entry -----------------------------------------------------------

// Internal solvability gate: connectivity (portal edge included), oil
// reachability, shortest path, requested mechanics actually placed, and
// a straight-ray lightability estimate for open harbours. A seed that
// fails is discarded and the next seed in line is tried — generation
// never hands out an unproven harbour. tests/validate.mjs then proves
// the full 360-angle cone sweep over every shipped night.
function builtIsSound(built, opts) {
  const { grid, start, exit } = built;
  const flat = grid.flat().join('');
  const oils = [...flat].filter((c) => c === 'o' || c === '*').length;
  if (oils < 3) return false;
  const open = !opts.kind || opts.kind === 'open';
  if (open && opts.portal && !(flat.includes('T') && flat.includes('U'))) return false;
  if (open && opts.ice && [...flat].filter((c) => c === 'I').length < 3) return false;
  // BFS with the portal edge.
  let portalA = null;
  let portalB = null;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if (grid[y][x] === 'T') portalA = { x, y };
    if (grid[y][x] === 'U') portalB = { x, y };
  }
  const dist = new Map([[key(start.x, start.y), 0]]);
  const queue = [start];
  while (queue.length) {
    const { x, y } = queue.shift();
    const d = dist.get(key(x, y));
    const next = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
    if (portalA && portalB) {
      if (x === portalA.x && y === portalA.y) next.push([portalB.x, portalB.y]);
      if (x === portalB.x && y === portalB.y) next.push([portalA.x, portalA.y]);
    }
    for (const [nx, ny] of next) {
      if (!inBounds(nx, ny) || dist.has(key(nx, ny))) continue;
      if ('#KCX*.FGoTUI'.includes(grid[ny][nx])) {
        dist.set(key(nx, ny), d + 1);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  if (!dist.has(key(exit.x, exit.y))) return false;
  if (dist.get(key(exit.x, exit.y)) < 17) return false; // portal must not trivialise
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    if ((grid[y][x] === 'o' || grid[y][x] === '*') && !dist.has(key(x, y))) return false;
  }
  if (open) {
    // Straight-ray energy to every bridge cell must clear the floor the
    // cone sweep needs; fog repair normally guarantees this already.
    const lh = built.lighthouse;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
      if (!'.FGoI'.includes(grid[y][x]) || !dist.has(key(x, y))) continue;
      const dx = x - lh.x;
      const dy = y - lh.y;
      const steps = Math.max(1, Math.ceil(Math.hypot(dx, dy) / 0.07));
      let energy = 1;
      for (let i = 1; i <= steps; i++) {
        const sx = Math.floor(lh.x + 0.5 + (dx * i) / steps);
        const sy = Math.floor(lh.y + 0.5 + (dy * i) / steps);
        energy -= 0.07 / 26;
        if (inBounds(sx, sy) && grid[sy][sx] === 'F') energy -= 0.07 * 0.07;
        if (inBounds(sx, sy) && 'HS'.includes(grid[sy][sx]) &&
            !(sx === x && sy === y)) { energy = 0; break; }
      }
      if (energy <= 0.12) return false;
    }
  }
  return true;
}

// opts: { seed, name, sub, teach, tier 1..6, kind 'open'|'mirror'|
// 'double-mirror'|'prism'|'prism-mirror', fog, gate, sail, storm, drift,
// rooftops, dawn, warden, warden2, oilRich, portal, ice, palette,
// residualBonus }
export function generateLevelDef(opts) {
  for (let attempt = 0; attempt < 40; attempt++) {
    const seed = attempt === 0 ? opts.seed : `${opts.seed}-retry${attempt}`;
    const def = buildLevelDef({ ...opts, seed });
    if (def) return def;
  }
  // Practically unreachable; the last build is returned rather than
  // crashing the game, and the validator would flag it in tests.
  return buildLevelDef({ ...opts, seed: `${opts.seed}-final` }, true);
}

function buildLevelDef(opts, force = false) {
  const rng = makeRng(`lanternfall-gen-${opts.seed}`);
  const tier = clamp(opts.tier || 1, 1, 6);
  const built = (opts.kind && opts.kind !== 'open')
    ? foldedHarbour(rng, opts)
    : openHarbour(rng, { ...opts, tier });
  if (!force && !builtIsSound(built, opts)) return null;
  const map = built.grid.map((row) => row.join(''));
  const dist = bfsDist(built.grid, built.start);
  const steps = dist.get(key(built.exit.x, built.exit.y)) || 30;
  const oilCount = map.join('').split('').filter((c) => c === 'o' || c === '*').length;
  const par = Math.round(40 + steps * 3.8 + oilCount * 8 + tier * 7 +
    (opts.storm ? 14 : 0) + (built.wardens.length * 12));
  const residual = clamp(5.6 - tier * 0.22 - (opts.storm ? 0.7 : 0) +
    (opts.residualBonus || 0), 3.4, 6.2);
  return {
    name: opts.name,
    sub: opts.sub,
    teach: opts.teach,
    par,
    residual: Math.round(residual * 10) / 10,
    map,
    storm: !!opts.storm,
    drift: !!opts.drift,
    rooftops: !!opts.rooftops,
    dawn: !!opts.dawn,
    wardens: built.wardens,
    palette: opts.palette != null ? opts.palette : hashSeed(String(opts.seed)) % 6,
    generated: true,
    seed: String(opts.seed),
    tier,
    // Folded harbours keep their proven east geometry, so portal/ice
    // requests there are dropped — and the flags say so honestly.
    portal: !!opts.portal && (!opts.kind || opts.kind === 'open'),
    ice: !!opts.ice && (!opts.kind || opts.kind === 'open'),
  };
}

// Nights 19-36: eighteen seeded harbours, mechanics stacking as the
// watch deepens. Fixed seeds: the same nights for everyone, then the
// deep watch (37-124) below carries the count to one hundred and
// twenty-four across twelve floors.
export const GENERATED_NIGHTS = [
  { seed: 'night-19-copperline', name: 'Copperline Quay', sub: 'fog on a new road', tier: 1, fog: true,
    teach: 'Beyond the first eighteen nights the harbour keeps going. Fog banks crowd a road no keeper has charted — push close, light it short, leapfrog through.' },
  { seed: 'night-20-gull-stairs', name: 'The Gull Stairs', sub: 'sails and a red coat', tier: 1, sail: true, warden: true,
    teach: 'Tall sails cut the beam and a warden beats the final run. Angle the light past the canvas, then time the gap in his patrol.' },
  { seed: 'night-21-tide-ledger', name: 'The Tide Ledger', sub: 'the gate keeps accounts', tier: 2, fog: true, gate: true,
    teach: 'A tide gate in fog: the beam arrives half-drunk and must still hold the gate open. Stand close and hurry through.' },
  { seed: 'night-22-mirror-weather', name: 'Mirror Weather', sub: 'folded light, rising wind', tier: 2, kind: 'mirror', storm: true,
    teach: 'The house wall again, in storm light. Thread the gap, strike the mirror, and climb the reflected road before the afterglow dies young.' },
  { seed: 'night-23-prism-postern', name: 'Prism Postern', sub: 'two roads, one beam', tier: 2, kind: 'prism',
    teach: 'A prism in the postern gate forks the beam north to the oil loft and south to the exit. Choose your road; the other fades.' },
  { seed: 'night-24-rooftop-ledger', name: 'Rooftop Ledger', sub: 'roofs, sails, warden', tier: 3, rooftops: true, sail: true, warden: true,
    teach: 'Roof to roof over the alleys, sail-shadow across the tiles, and the warden waiting on the last run home.' },
  { seed: 'night-25-drifting-customs', name: 'Drifting Customs', sub: 'the fog itself moves', tier: 3, drift: true, fog: true, gate: true,
    teach: 'Drifting fog, banked fog, and a tide gate behind both. Watch the banks cross your road and spend the beam between them.' },
  { seed: 'night-26-storm-postern', name: 'Storm Postern', sub: 'rain on the gate', tier: 3, storm: true, gate: true, sail: true, warden: true,
    teach: 'Storm, sail-shadow and a gate that only light can hold — with the warden pacing the far shore. Short roads, quick feet.' },
  { seed: 'night-27-double-mirror', name: 'The Double Mirror', sub: 'east, north, east again', tier: 4, kind: 'double-mirror',
    teach: 'Two mirrors chain the beam east, north, then east to the gate. Hold the whole crooked bridge lit and walk it in one breath.' },
  { seed: 'night-28-prism-fog', name: 'Prism in the Fog', sub: 'a fork through murk', tier: 4, kind: 'prism', fog: true,
    teach: 'Fog drinks the beam before it ever reaches the prism. Feed the fork what light is left and take the southern road.' },
  { seed: 'night-29-wardens-round', name: "The Warden's Round", sub: 'two red coats', tier: 4, warden: true, warden2: true, fog: true,
    teach: 'Two wardens tonight — one on the opening run, one on the last. Their beats are dashed in red; the gaps are yours to time.' },
  { seed: 'night-30-harbor-bells', name: 'Harbor of Bells', sub: 'gate, fog, sail, warden', tier: 4, gate: true, fog: true, sail: true, warden: true,
    teach: 'Everything rings at once: fog on the gate, sails over the road, the warden on the final run. The Fog Bell tool earns its keep here.' },
  { seed: 'night-31-mirror-storm', name: 'Mirror Storm', sub: 'reflections in the rain', tier: 5, kind: 'mirror', storm: true, drift: true, fog: true,
    teach: 'A mirror road in a drifting storm. The reflection wavers, the fog crosses, the afterglow is short — commit and move.' },
  { seed: 'night-32-oilweather', name: 'Oilweather', sub: 'every flask, short glow', tier: 5, oilRich: true, rooftops: true, residualBonus: -0.8,
    teach: 'The afterglow is starved and the flasks are scattered to every roof. Make the full round or swim.' },
  { seed: 'night-33-teeth-tide', name: 'Teeth of the Tide', sub: 'the harbour bites', tier: 5, fog: true, gate: true, sail: true, storm: true, warden: true,
    teach: 'Sail, fog, gate and storm on one road, and the warden at the end of it. Every tooth the harbour has, in one night.' },
  { seed: 'night-34-prism-mirror', name: 'Prism Mirror Reprise', sub: 'catch the fork again', tier: 5, kind: 'prism-mirror', warden: true,
    teach: 'The prism forks, the mirror catches the north fork, and the warden paces the approach. Light the loft, then run the south road.' },
  { seed: 'night-35-long-watch', name: 'The Long Watch', sub: 'two wardens, drifting fog', tier: 6, warden: true, warden2: true, drift: true, gate: true, fog: true,
    teach: 'The longest watch: two wardens, drifting fog and a tide gate. Anchor early, spend tools late, and do not dawdle mid-span.' },
  { seed: 'night-36-second-dawn', name: 'Second Dawn', sub: 'the last watch, again', tier: 6, kind: 'mirror', dawn: true, fog: true, gate: true, warden: true,
    teach: 'Dawn comes up behind the gate one final time — fog, gate, mirror and warden between you and the morning. Walk the light home, keeper.' },
];

// The twelve floors of the watch: 124 nights organised as a tower of
// harbours, each floor with its own theme palette and mechanic focus,
// difficulty rising floor by floor (tier, warden density, residual).
// Floors 1-4 hold eleven nights, floors 5-12 hold ten: 124 in all.
export const FLOORS = [
  { name: 'First Light', from: 0, to: 10, focus: 'beam, afterglow, first warden',
    blurb: 'Learn the road of light: aim, walk, cross on the afterglow.' },
  { name: 'Mirror Coast', from: 11, to: 21, focus: 'mirrors, prisms, tide gates',
    blurb: 'Folded light and gates held open by the beam itself.' },
  { name: 'Prism Deepening', from: 22, to: 32, focus: 'storm, drift, two wardens',
    blurb: 'Seeded harbours stack every mechanic the hand nights taught.' },
  { name: 'Violet Rings', from: 33, to: 43, focus: 'portal rings arrive',
    blurb: 'Twin violet rings jump the harbour; shortcuts for oil and par.' },
  { name: 'Icebound Quays', from: 44, to: 53, focus: 'ice slicks, fog banks',
    blurb: 'Pale ice slides you straight; light the landing first.' },
  { name: "Warden's Stairs", from: 54, to: 63, focus: 'warden beats thicken',
    blurb: 'Red coats on the stairs, NEXT rings showing every step.' },
  { name: 'Storm Ledger', from: 64, to: 73, focus: 'storm light, short afterglow',
    blurb: 'Rain in the beam and wind in the lens; keep roads short.' },
  { name: 'Fog Customs', from: 74, to: 83, focus: 'drifting fog, tide gates',
    blurb: 'The fog itself moves; spend the beam between the banks.' },
  { name: 'Teeth of the Tide', from: 84, to: 93, focus: 'sail, fog, gate, warden',
    blurb: 'Every tooth the harbour has, on one road at a time.' },
  { name: 'Ember Watch', from: 94, to: 103, focus: 'oil rounds, rooftops',
    blurb: 'Starved afterglow and flasks scattered to every roof.' },
  { name: 'Violet Squall', from: 104, to: 113, focus: 'portals and ice in storm',
    blurb: 'Rings, slicks and squalls: plan the jump and the slide.' },
  { name: 'The Last Dawn', from: 114, to: 123, focus: 'everything, at dawn',
    blurb: 'Every mechanic at once, all the way to the final morning.' },
];

export function floorForNight(night) {
  const n = clamp(Math.round(Number.isFinite(night) ? night : 1), 1, 124);
  const index = FLOORS.findIndex((f) => n - 1 >= f.from && n - 1 <= f.to);
  const floor = FLOORS[index] || FLOORS[FLOORS.length - 1];
  return { ...floor, index: index < 0 ? FLOORS.length - 1 : index, palette: (index < 0 ? 11 : index) % 6 };
}

const DEEP_FIRST = ['Amber', 'Brine', 'Cinder', 'Dagger', 'Ember', 'Fathom',
  'Gale', 'Hollow', 'Iron', 'Juniper', 'Kestrel', 'Lantern', 'Marrow',
  'Nettle', 'Obsidian', 'Pilgrim', 'Quarry', 'Raven', 'Sable', 'Tallow',
  'Umbral', 'Vesper', 'Widow', 'Zephyr'];
const DEEP_SECOND = ['Stairs', 'Ledger', 'Postern', 'Watch', 'Quay', 'Reach',
  'Bell', 'Gate', 'Road', 'Shore', 'Steps', 'Harbour', 'Crossing', 'Round'];

// Nights 37-124: eighty-eight seeded harbours. Mechanics rotate in
// combinations that deepen by floor — portals and ice from floor 4,
// wardens thickening through the middle floors, all stacked on 12 —
// while mirror/prism nights keep returning so folded light never
// leaves the game. Every seed passes the solvability gate above or
// is replaced by the next seed in line.
export function deepNightSpecs() {
  const combos = [
    { portal: true },
    { ice: true },
    { fog: true, portal: true },
    { gate: true, ice: true },
    { sail: true, warden: true, portal: true },
    { drift: true, fog: true, ice: true },
    { storm: true, gate: true, portal: true },
    { rooftops: true, ice: true, warden: true },
    { fog: true, gate: true, portal: true, ice: true },
    { warden: true, warden2: true, portal: true },
    { storm: true, sail: true, ice: true, warden: true },
    { oilRich: true, portal: true, ice: true, fog: true },
  ];
  const usedNames = new Set(GENERATED_NIGHTS.map((n) => n.name));
  const specs = [];
  for (let night = 37; night <= 124; night++) {
    const i = night - 37;
    const act = night <= 72 ? 2 : night <= 108 ? 3 : 4;
    const tier = night < 52 ? 2 : night < 67 ? 3 : night < 82 ? 4 : night < 109 ? 5 : 6;
    let kind = 'open';
    if (i % 18 === 13) kind = 'double-mirror';
    else if (i % 18 === 16) kind = 'prism-mirror';
    else if (i % 9 === 4) kind = 'mirror';
    else if (i % 9 === 7) kind = 'prism';
    let features;
    if (kind !== 'open') {
      features = [
        { fog: true }, { storm: true }, { gate: true, warden: true },
        { drift: true, fog: true }, { storm: true, warden: true },
      ][i % 5];
    } else {
      features = { ...combos[i % combos.length] };
      if (act >= 3 && i % 3 === 0) features.warden = true;
      if (act >= 4 && i % 5 === 0) { features.warden = true; features.warden2 = true; }
      if (act >= 4 && i % 4 === 2) features.storm = true;
    }
    let nameIndex = (i * 37 + 11) % (DEEP_FIRST.length * DEEP_SECOND.length);
    let name = '';
    do {
      name = `${DEEP_FIRST[nameIndex % DEEP_FIRST.length]} ` +
        DEEP_SECOND[Math.floor(nameIndex / DEEP_FIRST.length) % DEEP_SECOND.length];
      if (i % 4 === 0) name = `The ${name}`;
      nameIndex++;
    } while (usedNames.has(name));
    usedNames.add(name);
    const tags = [];
    if (features.portal) tags.push('portal rings');
    if (features.ice) tags.push('ice slick');
    if (features.fog) tags.push('fog');
    if (features.gate) tags.push('tide gate');
    if (features.storm) tags.push('storm');
    if (features.drift) tags.push('drifting fog');
    if (features.warden) tags.push('warden');
    if (kind !== 'open') tags.push(kind.replace('-', ' '));
    const teachBits = [];
    if (features.portal) {
      teachBits.push('Twin violet portal rings stand on the road: step on one and you arrive at its twin. A shortcut, never a requirement — the road itself always connects.');
    }
    if (features.ice) {
      teachBits.push('Pale ice slicks freeze stretches of road: step on and you slide until stone or the end of the ice stops you. Aim the beam past the landing.');
    }
    if (features.warden2) teachBits.push('Two wardens beat this harbour; their dashed red routes and NEXT rings show where each will stand.');
    else if (features.warden) teachBits.push('A warden beats the road — the dotted red preview shows his next steps, so time the gap.');
    if (kind === 'mirror' || kind === 'double-mirror') teachBits.push('The house wall again: only folded light reaches the far shore.');
    if (kind.startsWith('prism')) teachBits.push('A prism forks the beam; choose which road to spend it on.');
    if (features.storm) teachBits.push('Storm light: the afterglow dies young, so keep roads short.');
    if (!teachBits.length) teachBits.push('Light the road, gather the oil, and reach the vermilion gate before par.');
    specs.push({
      seed: `night-${night}-${name.toLowerCase().replace(/[^a-z]+/g, '-')}`,
      name,
      sub: tags.slice(0, 3).join(' · ') || 'a seeded harbour',
      tier,
      kind,
      ...features,
      teach: teachBits.slice(0, 2).join(' '),
    });
  }
  // Hand-placed bookends for the deep watch.
  Object.assign(specs[0], {
    name: 'The Violet Rings', sub: 'portal rings, first seen',
    teach: 'New in the deep watch: twin violet portal rings. Step on one ring and you arrive at its twin across the harbour — a shortcut for oil and par, never a requirement. The road itself always connects.',
  });
  Object.assign(specs[1], {
    name: 'First Ice', sub: 'the ice slick, first seen',
    teach: 'New in the deep watch: pale ice slicks freeze the road. Step on and you slide in a straight line until stone or the end of the ice stops you — light the landing before you commit.',
  });
  Object.assign(specs[specs.length - 1], {
    name: 'The Last Dawn', sub: 'everything, at dawn', kind: 'open', tier: 6,
    dawn: true, fog: true, gate: true, sail: true, portal: true, ice: true,
    warden: true, warden2: true, storm: false,
    teach: 'One hundred and twenty-four nights, and dawn comes up behind the gate for the last of them: fog, gate, sail, portal rings, ice and two wardens between you and the morning. Walk the light home, keeper.',
  });
  return specs;
}

export function generatedNights() {
  const specs = [...GENERATED_NIGHTS, ...deepNightSpecs()];
  return specs.map((opts, i) =>
    generateLevelDef({ ...opts, palette: floorForNight(19 + i).palette }));
}

// ---- Modes ------------------------------------------------------------------

const MODE_FEATURES = [
  { fog: true },
  { sail: true, warden: true },
  { gate: true, fog: true },
  { drift: true, fog: true },
  { storm: true, gate: true, warden: true },
  { kind: 'mirror', fog: true },
  { kind: 'prism' },
  { rooftops: true, warden: true },
  { portal: true, fog: true },
  { ice: true, gate: true },
];

export function dailyDef(dateStr) {
  const day = clamp(Number(String(dateStr).slice(8, 10)) || 1, 1, 31);
  const features = MODE_FEATURES[hashSeed(`daily-${dateStr}`) % MODE_FEATURES.length];
  return generateLevelDef({
    seed: `daily-${dateStr}`,
    name: 'Daily Harbor',
    sub: dateStr,
    tier: 2 + (day % 4),
    teach: `One harbour for ${dateStr}, the same for every keeper. Light the road, gather the oil, beat par — then come back tomorrow for a new one.`,
    ...features,
  });
}

export function endlessDef(runSeed, depth) {
  depth = Math.max(1, Math.floor(Number.isFinite(depth) ? depth : 1));
  const features = MODE_FEATURES[(depth - 1) % MODE_FEATURES.length];
  const extra = depth >= 4 ? { warden: true } : {};
  const def = generateLevelDef({
    seed: `endless-${runSeed}-${depth}`,
    name: `Endless Fog ${depth}`,
    sub: `depth ${depth} · the fog deepens`,
    tier: clamp(1 + Math.floor(depth / 2), 1, 6),
    teach: 'Endless Fog: harbour after harbour, each deeper than the last. Oil, chart and speed build your score; falls and wardens tax it.',
    ...features,
    ...extra,
    residualBonus: -Math.min(1.2, depth * 0.08),
  });
  return def;
}

export function trialDef(weekSeed, stage) {
  stage = clamp(Math.floor(Number.isFinite(stage) ? stage : 1), 1, 3);
  const features = [
    { fog: true, portal: true },
    { gate: true, sail: true, warden: true, ice: true },
    { storm: true, fog: true, gate: true, warden: true, portal: true, ice: true },
  ][stage - 1];
  return generateLevelDef({
    seed: `trial-${weekSeed}-${stage}`,
    name: `Time Trial ${['I', 'II', 'III'][stage - 1]}`,
    sub: `leg ${stage} of 3 · against the clock`,
    tier: 1 + stage,
    teach: 'Time Trial: three harbours back to back, one clock. Every second counts; falls cost five more.',
    ...features,
  });
}
