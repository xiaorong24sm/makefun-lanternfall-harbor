// Decision preview: the shortest road to the gate from where the keeper
// stands, priced live. Dijkstra over the real movement rules (portal
// jumps, ice slides), so the HUD can show EXIT in n steps, the two best
// directions at a junction with their step costs, and how many steps a
// portal ring saves versus walking. Pure logic, shared by HUD, world
// renderer and tests.

import { cellAt, SOLID, BRIDGE } from './levels.js';

const cellKey = (level, x, y) => y * level.w + x;
const walkable = (level, x, y) => {
  const ch = cellAt(level, x, y);
  return SOLID.has(ch) || BRIDGE.has(ch);
};

export function moveTransition(level, x, y, dx, dy, usePortal = true) {
  let cx = x + dx;
  let cy = y + dy;
  if (!walkable(level, cx, cy)) return null;
  const cells = [[cx, cy]];
  while (cellAt(level, cx, cy) === 'I' && walkable(level, cx + dx, cy + dy)) {
    cx += dx; cy += dy;
    cells.push([cx, cy]);
  }
  const here = cellAt(level, cx, cy);
  let teleported = false;
  if (usePortal && (here === 'T' || here === 'U') &&
      level.portals && level.portals.T && level.portals.U) {
    const dest = here === 'T' ? level.portals.U : level.portals.T;
    cells.push([dest.x, dest.y]);
    cx = dest.x; cy = dest.y;
    teleported = true;
  }
  // The ring jump itself is free: stepping onto the pad is the step,
  // arriving at its twin costs nothing (matching tryMove/arriveKeeper).
  return { dir: [dx, dy], cells, to: [cx, cy],
    cost: cells.length - (teleported ? 1 : 0) };
}

function dijkstra(level, from, usePortal = true) {
  const dist = new Map([[cellKey(level, from.x, from.y), 0]]);
  const prev = new Map();
  const queue = [[0, from.x, from.y]];
  while (queue.length) {
    queue.sort((a, b) => a[0] - b[0]);
    const [d, x, y] = queue.shift();
    if (d > (dist.get(cellKey(level, x, y)) ?? Infinity)) continue;
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const trans = moveTransition(level, x, y, dx, dy, usePortal);
      if (!trans) continue;
      const nd = d + trans.cost;
      const k = cellKey(level, trans.to[0], trans.to[1]);
      if (nd < (dist.get(k) ?? Infinity)) {
        dist.set(k, nd);
        prev.set(k, { from: cellKey(level, x, y), trans });
        queue.push([nd, trans.to[0], trans.to[1]]);
      }
    }
  }
  return { dist, prev };
}

const DIR_LABELS = { '1,0': 'EAST', '-1,0': 'WEST', '0,1': 'SOUTH', '0,-1': 'NORTH' };

// Full decision snapshot from the keeper's cell.
export function decisionPreview(level, keeper, oilLeft = 0) {
  const { dist, prev } = dijkstra(level, keeper, true);
  const exitKey = cellKey(level, level.exit.x, level.exit.y);
  const steps = dist.has(exitKey) ? dist.get(exitKey) : -1;
  const path = [];
  if (steps >= 0) {
    let cur = exitKey;
    const cells = [];
    while (prev.has(cur)) {
      const { from, trans } = prev.get(cur);
      cells.unshift(...trans.cells);
      cur = from;
    }
    path.push([keeper.x, keeper.y], ...cells);
  }
  // Junction options: price each first move by total steps to the gate.
  const options = [];
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const trans = moveTransition(level, keeper.x, keeper.y, dx, dy, true);
    if (!trans) continue;
    const rest = dist.get(cellKey(level, trans.to[0], trans.to[1]));
    // dist is from keeper, so recompute remaining via a fresh run only
    // when needed: total = cost + distFromLanding. Landing dist in the
    // keeper-rooted tree is not the remainder, so price by path length
    // of the optimal continuation from the landing cell.
    void rest;
    const sub = dijkstra(level, { x: trans.to[0], y: trans.to[1] }, true);
    const remain = sub.dist.get(exitKey);
    if (remain == null) continue;
    options.push({
      dir: [dx, dy],
      label: DIR_LABELS[`${dx},${dy}`],
      steps: trans.cost + remain,
      viaPortal: trans.cells.some(([cx, cy]) => 'TU'.includes(cellAt(level, cx, cy))),
      viaIce: trans.cells.some(([cx, cy]) => cellAt(level, cx, cy) === 'I'),
    });
  }
  options.sort((a, b) => a.steps - b.steps);
  // Portal savings versus walking the long way.
  let portalSaves = 0;
  if (level.portals && level.portals.T && steps >= 0) {
    const noPortal = dijkstra(level, keeper, false).dist.get(exitKey);
    if (noPortal != null) portalSaves = Math.max(0, noPortal - steps);
  }
  return { steps, path, options: options.slice(0, 2), portalSaves, oilLeft };
}
