// Autoplayer: actually walks every night to completion in headless
// Chrome — not just connectivity. For each level it plans a route that
// visits every oil flask then the exit (Dijkstra over the real movement
// rules: portal jumps, ice slides, warden-beat penalties), picks a beam
// angle that lights each step from a 720-angle sweep, then drives the
// real game (tryMove + step) with warden-timing waits. A level passes
// only if the keeper reaches the gate with all oil, no falls, no catches.
// Run: node tests/solve.mjs   (SOLVE_ONLY=0,36,123 for a subset)
import { LEVELS, parseLevel, cellAt, SOLID, BRIDGE } from '../game/src/levels.js';
import { traceBeam } from '../game/src/beam.js';
import { guardiansForLevel } from '../game/src/guardian.js';
import { launch } from './cdp.mjs';

const key = (x, y) => y * 20 + x;
const walkable = (level, x, y) => {
  const ch = cellAt(level, x, y);
  return SOLID.has(ch) || BRIDGE.has(ch);
};

// One player move from (x,y) in direction (dx,dy), resolved through
// ice slides and portal jumps exactly as the game resolves them.
function transition(level, x, y, dx, dy) {
  let cx = x + dx;
  let cy = y + dy;
  if (!walkable(level, cx, cy)) return null;
  const cells = [[cx, cy]];
  while (cellAt(level, cx, cy) === 'I' && walkable(level, cx + dx, cy + dy)) {
    cx += dx; cy += dy;
    cells.push([cx, cy]);
  }
  const here = cellAt(level, cx, cy);
  if ((here === 'T' || here === 'U') && level.portals.T && level.portals.U) {
    const dest = here === 'T' ? level.portals.U : level.portals.T;
    cells.push([dest.x, dest.y]);
    cx = dest.x; cy = dest.y;
  }
  return { dir: [dx, dy], cells, to: [cx, cy] };
}

function beatCells(level) {
  const set = new Set();
  for (const patrol of guardiansForLevel(level.index, level)) {
    const [x1, y1] = patrol.from;
    const [x2, y2] = patrol.to;
    const steps = Math.max(Math.abs(x2 - x1), Math.abs(y2 - y1));
    for (let i = 0; i <= steps; i++) {
      set.add(key(Math.round(x1 + (x2 - x1) * i / steps),
        Math.round(y1 + (y2 - y1) * i / steps)));
    }
  }
  return set;
}

function dijkstra(level, from, targets, beat) {
  const dist = new Map([[key(from.x, from.y), 0]]);
  const prev = new Map();
  const queue = [[0, from.x, from.y]];
  const targetSet = new Set(targets.map((t) => key(t.x, t.y)));
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0]);
    const [d, x, y] = queue.shift();
    if (d > (dist.get(key(x, y)) ?? Infinity)) continue;
    if (targetSet.has(key(x, y)) && !(x === from.x && y === from.y)) {
      const path = [];
      let cur = key(x, y);
      while (prev.has(cur)) {
        path.unshift(prev.get(cur).trans);
        cur = prev.get(cur).from;
      }
      return { path, end: { x, y }, cost: d };
    }
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const trans = transition(level, x, y, dx, dy);
      if (!trans) continue;
      let cost = trans.cells.length;
      for (const [cx, cy] of trans.cells) {
        if (beat.has(key(cx, cy))) cost += 7;
        if (cellAt(level, cx, cy) === 'G') cost += 2;
      }
      const nd = d + cost;
      const k = key(trans.to[0], trans.to[1]);
      if (nd < (dist.get(k) ?? Infinity)) {
        dist.set(k, nd);
        prev.set(k, { from: key(x, y), trans });
        queue.push([nd, trans.to[0], trans.to[1]]);
      }
    }
  }
  return null;
}

// Best beam angle per bridge cell from a full sweep.
function angleMap(level) {
  const best = new Map();
  for (let i = 0; i < 720; i++) {
    const angle = (i / 720) * Math.PI * 2;
    const { lit } = traceBeam(level, angle);
    for (const [k, energy] of lit) {
      if (!best.has(k) || energy > best.get(k).energy) best.set(k, { angle, energy });
    }
  }
  return best;
}

function planRoute(level) {
  const beat = beatCells(level);
  const angles = angleMap(level);
  const remaining = level.oils.map((o) => ({ ...o }));
  const route = [];
  let at = { ...level.start };
  const visitedOil = new Set();
  while (remaining.length) {
    const leg = dijkstra(level, at, remaining, beat);
    if (!leg) return null;
    route.push(...leg.path);
    at = leg.end;
    for (const trans of leg.path) {
      for (const [cx, cy] of trans.cells) visitedOil.add(key(cx, cy));
    }
    for (let i = remaining.length - 1; i >= 0; i--) {
      if (visitedOil.has(key(remaining[i].x, remaining[i].y))) remaining.splice(i, 1);
    }
    if (remaining.length && leg.path.length === 0) return null;
  }
  const final = dijkstra(level, at, [level.exit], beat);
  if (!final) return null;
  route.push(...final.path);
  // Beam angle per transition: light the gate if present, else the
  // landing cell, else the last bridge cell crossed.
  for (const trans of route) {
    let chosen = null;
    for (const [cx, cy] of trans.cells) {
      if (cellAt(level, cx, cy) === 'G') chosen = angles.get(key(cx, cy));
    }
    if (!chosen) {
      const [lx, ly] = trans.cells[trans.cells.length - 1];
      if (BRIDGE.has(cellAt(level, lx, ly))) chosen = angles.get(key(lx, ly));
    }
    if (!chosen) {
      for (let i = trans.cells.length - 1; i >= 0 && !chosen; i--) {
        const [cx, cy] = trans.cells[i];
        if (BRIDGE.has(cellAt(level, cx, cy))) chosen = angles.get(key(cx, cy));
      }
    }
    trans.angle = chosen ? chosen.angle
      : Math.atan2(trans.to[1] - level.lighthouse.y, trans.to[0] - level.lighthouse.x);
    trans.need = trans.cells
      .filter(([cx, cy]) => BRIDGE.has(cellAt(level, cx, cy)))
      .map(([cx, cy]) => [cx, cy, cellAt(level, cx, cy) === 'G' ? 1 : 0]);
  }
  return route;
}

// In-page executor: drives the real game state.
const EXECUTOR = (index, route, attempt) => {
  const g = window.__lanternfall;
  const state = g.state;
  g.startLevel(index);
  // Phase-shift retries so warden timing windows differ per attempt.
  state.beamTarget = 0.4;
  for (let t = 0; t < attempt * 1.37; t += 0.05) g.step(0.05);
  const litOk = (need) => need.every(([x, y, gate]) => {
    const k = y * state.level.w + x;
    if (gate) return (state.lit.get(k) || 0) > 0.03;
    return (state.lit.get(k) || 0) > 0.03 || (state.residual.get(k) || 0) > 0.5;
  });
  const settle = (angle, need) => {
    // Try the planned angle, then small offsets: lens inertia and
    // drifting fog can leave the exact angle a hair short.
    for (const offset of [0, 0.05, -0.05, 0.1, -0.1, 0.18, -0.18]) {
      state.beamTarget = angle + offset;
      for (let t = 0; t < 1.4; t += 0.05) {
        g.step(0.05);
        if (litOk(need)) return true;
      }
      if (litOk(need)) return true;
    }
    return litOk(need);
  };
  const dangerAt = (x, y, dt) => state.guardians.some((patrol) => {
    const w = g.guardianAt(patrol, state.wardenTime + dt);
    return Math.hypot(w.x - x, w.y - y) < 0.52;
  });
  const moveDanger = (trans) => {
    // Destination cell is occupied from the moment tryMove starts.
    for (let dt = 0; dt <= 0.5; dt += 0.05) {
      if (dangerAt(trans.to[0], trans.to[1], dt)) return true;
      for (const [cx, cy] of trans.cells) {
        if (dangerAt(cx, cy, dt)) return true;
      }
    }
    return false;
  };
  for (let i = 0; i < route.length; i++) {
    const trans = route[i];
    if (state.mode !== 'playing') break;
    // Refresh the cell underfoot, then light the road ahead.
    const hereCh = state.level.cells[state.keeper.y * state.level.w + state.keeper.x];
    if ('.FGoI'.includes(hereCh)) {
      settle(Math.atan2(state.keeper.y - state.level.lighthouse.y,
        state.keeper.x - state.level.lighthouse.x),
      [[state.keeper.x, state.keeper.y, 0]]);
    }
    settle(trans.angle, trans.need);
    // Portal rings recharge for 1.4s after a jump; wait for the ring.
    if (trans.cells.some(([cx, cy]) => 'TU'.includes(
      state.level.cells[cy * state.level.w + cx]))) {
      for (let t = 0; t < 2 && state.portalCooldown > 0; t += 0.1) g.step(0.1);
      settle(trans.angle, trans.need);
    }
    // Beat crossing: wait for the warden to clear the crossing cells,
    // then fire the Gull Decoy (a real tool, two per night) to freeze
    // his clock while the keeper crosses. Timing is still planned;
    // the decoy is how a player buys a safe window on a long beat.
    const onBeat = ([cx, cy]) => state.guardians.some((patrol) =>
      cx >= Math.min(patrol.from[0], patrol.to[0]) &&
      cx <= Math.max(patrol.from[0], patrol.to[0]) &&
      cy >= Math.min(patrol.from[1], patrol.to[1]) &&
      cy <= Math.max(patrol.from[1], patrol.to[1]));
    // Pure timing first; the decoy is the fallback from attempt 2, so
    // levels that cross cleanly unaided keep proving it.
    if (attempt >= 2 && state.guardians.length && trans.cells.some(onBeat) &&
        state.toolFx.decoy <= 0 && (state.tools.decoy || 0) > 0) {
      const aheadCells = route.slice(i, i + 5).flatMap((r) => r.cells);
      for (let waited = 0; waited < 24; waited += 0.15) {
        const clear = aheadCells.every(([cx, cy]) => !dangerAt(cx, cy, 0));
        if (clear) break;
        if (dangerAt(state.keeper.x, state.keeper.y, 0.2)) break;
        g.step(0.15);
        if (!litOk(trans.need)) settle(trans.angle, trans.need);
      }
      if (aheadCells.every(([cx, cy]) => !dangerAt(cx, cy, 0))) {
        g.useTool('decoy');
      }
    }
    // Warden timing: look ahead over the next moves at walking cadence
    // before stepping onto a beat, and wait for a window that crosses
    // the whole beat safely while the current cell is safe to wait on.
    const crossingDanger = () => {
      if (moveDanger(trans)) return true;
      let simTime = 0.42;
      for (let j = i + 1; j < Math.min(route.length, i + 9); j++) {
        const ahead = route[j];
        for (let dt = 0; dt <= 0.42; dt += 0.07) {
          for (const [cx, cy] of ahead.cells) {
            if (dangerAt(cx, cy, simTime + dt)) return true;
          }
        }
        simTime += 0.42;
        // Once past the beat (no warden can reach the cell), stop.
        const [lx, ly] = ahead.to;
        const nearBeat = state.guardians.some((patrol) =>
          Math.hypot((patrol.from[0] + patrol.to[0]) / 2 - lx,
            (patrol.from[1] + patrol.to[1]) / 2 - ly) < 4);
        if (!nearBeat) break;
      }
      return false;
    };
    for (let waited = 0; waited < 20; waited += 0.15) {
      if (!crossingDanger()) break;
      if (dangerAt(state.keeper.x, state.keeper.y, 0.2)) break;
      g.step(0.15);
      if (state.mode !== 'playing') break;
      if (!litOk(trans.need)) settle(trans.angle, trans.need);
    }
    let moved = false;
    for (let retry = 0; retry < 6 && !moved; retry++) {
      moved = g.tryMove(trans.dir[0], trans.dir[1]);
      if (!moved) {
        settle(trans.angle, trans.need);
        g.step(0.2);
      }
    }
    if (!moved) {
      return { ok: false, why: `move ${i} refused toward ${trans.to}`, at: [state.keeper.x, state.keeper.y] };
    }
    for (let t = 0; t < 3 && state.moveAnim > 0; t += 0.05) g.step(0.05);
    if (state.caught > 0) return { ok: false, why: `caught at move ${i}`, at: [state.keeper.x, state.keeper.y] };
    if (state.falls > 0) return { ok: false, why: `fell at move ${i}`, at: [state.keeper.x, state.keeper.y] };
    if (state.mode === 'playing' &&
        (state.keeper.x !== trans.to[0] || state.keeper.y !== trans.to[1])) {
      return {
        ok: false,
        why: `move ${i} landed ${state.keeper.x},${state.keeper.y} expected ${trans.to}`,
        at: [state.keeper.x, state.keeper.y],
      };
    }
  }
  return {
    ok: state.mode === 'complete',
    why: state.mode === 'complete' ? '' : `ended in mode ${state.mode}`,
    oil: `${state.oil}/${state.level.oils.length}`,
    time: Math.round(state.time),
    steps: state.steps,
    lamps: state.earnedLamps,
  };
};

const only = process.env.SOLVE_ONLY
  ? process.env.SOLVE_ONLY.split(',').map(Number)
  : LEVELS.map((_, i) => i);
const page = await launch();
let passed = 0;
const failures = [];
try {
  await page.goto('');
  for (const index of only) {
    const level = parseLevel(index);
    const route = planRoute(level);
    if (!route) {
      failures.push(`${index + 1} ${level.name}: no route planned`);
      console.log(`FAIL ${index + 1} ${level.name}: no route planned`);
      continue;
    }
    let result = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      result = await page.ev(
        `(${EXECUTOR.toString()})(${index}, ${JSON.stringify(route)}, ${attempt})`);
      if (result.ok && result.oil === `${level.oils.length}/${level.oils.length}`) break;
    }
    if (result.ok && result.oil === `${level.oils.length}/${level.oils.length}`) {
      passed++;
      console.log(`PASS ${String(index + 1).padStart(3)} ${level.name.padEnd(26)} ` +
        `moves ${route.length} oil ${result.oil} time ${result.time}s lamps ${result.lamps}`);
    } else {
      failures.push(`${index + 1} ${level.name}: ${result.why} oil ${result.oil || '?'}`);
      console.log(`FAIL ${index + 1} ${level.name}: ${result.why} oil ${result.oil || '?'}`);
    }
  }
} finally {
  await page.close();
}
console.log(`\nSOLVED ${passed}/${only.length}`);
if (failures.length) console.log(failures.join('\n'));
process.exit(failures.length ? 1 : 0);
