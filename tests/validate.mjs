// Level validator: every campaign night plus sampled Daily / Endless /
// Time Trial harbours must be connected, oil-reachable and lightable.
// Lightability is proven by a 360-angle beam sweep (strided order, early
// exit once every reachable bridge cell has been lit at some angle).
// Run: node tests/validate.mjs
import {
  LEVELS, parseLevel, parseLevelDef, floodReachable, shortestPath, BRIDGE, cellAt,
} from '../game/src/levels.js';
import { traceBeam } from '../game/src/beam.js';
import { dailyDef, endlessDef, trialDef } from '../game/src/generator.js';
import { guardiansForLevel } from '../game/src/guardian.js';

let failures = 0;
let checked = 0;

function check(level, label) {
  checked++;
  const errs = [];
  if (level.w !== 20 || level.h !== 13) errs.push(`dims ${level.w}x${level.h}`);
  const counts = {};
  for (const ch of level.cells) counts[ch] = (counts[ch] || 0) + 1;
  for (const ch of ['K', 'X', 'L']) {
    if (counts[ch] !== 1) errs.push(`${ch} count ${counts[ch] || 0}`);
  }
  if ((counts.T || 0) !== (counts.U || 0) || (counts.T || 0) > 1) {
    errs.push(`portal pads T=${counts.T || 0} U=${counts.U || 0}`);
  }
  if (level.portal && !counts.T) errs.push('portal night without rings');
  if (level.ice && (counts.I || 0) < 3) errs.push('ice night without a slick');
  const reach = floodReachable(level);
  const key = (x, y) => y * level.w + x;
  if (!reach.has(key(level.exit.x, level.exit.y))) errs.push('exit unreachable');
  for (const oil of level.oils) {
    if (!reach.has(key(oil.x, oil.y))) errs.push(`oil ${oil.x},${oil.y} unreachable`);
  }
  if (level.oils.length < 3) errs.push(`only ${level.oils.length} oils`);
  const shortest = shortestPath(level);
  if (shortest < 15) errs.push(`shortest path ${shortest}`);
  for (const patrol of guardiansForLevel(level.index, level)) {
    for (const [x, y] of [patrol.from, patrol.to]) {
      const ch = cellAt(level, x, y);
      if (!'.#KCXo*FGI'.includes(ch)) errs.push(`warden beat on ${ch} at ${x},${y}`);
      if ((x === level.start.x && y === level.start.y) ||
          (x === level.exit.x && y === level.exit.y)) errs.push('warden beat on start/exit');
    }
  }
  const need = new Set([...reach].filter((k) =>
    BRIDGE.has(cellAt(level, k % level.w, Math.floor(k / level.w)))));
  const litUnion = new Set();
  for (let i = 0; i < 360 && litUnion.size < need.size; i++) {
    const angle = (((i * 137) % 360) / 360) * Math.PI * 2;
    const { lit } = traceBeam(level, angle);
    for (const k of lit.keys()) if (need.has(k)) litUnion.add(k);
  }
  const dark = [...need].filter((k) => !litUnion.has(k))
    .map((k) => `${k % level.w},${Math.floor(k / level.w)}`);
  if (dark.length) errs.push(`dark bridge cells ${dark.join(' ')}`);
  if (errs.length) {
    failures++;
    console.log(`FAIL ${label} ${level.name}: ${errs.join('; ')}`);
  }
  return { shortest, oils: level.oils.length };
}

LEVELS.forEach((def, i) => {
  const level = parseLevel(i);
  const { shortest, oils } = check(level, `night ${i + 1}`);
  console.log(`night ${String(i + 1).padStart(2)} ${level.name.padEnd(26)} par ${level.par} ` +
    `residual ${level.residual} oils ${oils} shortest ${shortest} ` +
    `wardens ${guardiansForLevel(i, level).length}`);
});
for (let d = 1; d <= 31; d++) {
  check(parseLevelDef(dailyDef(`2026-12-${String(d).padStart(2, '0')}`)), `daily 12-${d}`);
}
for (let depth = 1; depth <= 24; depth++) {
  check(parseLevelDef(endlessDef('validator', depth), depth - 1), `endless ${depth}`);
}
for (const week of ['2026-W50', '2026-W51', '2027-W01', '2027-W02']) {
  for (let stage = 1; stage <= 3; stage++) {
    check(parseLevelDef(trialDef(week, stage), stage - 1), `trial ${week}/${stage}`);
  }
}
console.log(`\n${checked} harbours checked, ${failures} failures`);
process.exit(failures ? 1 : 0);
