// Pure-logic tests: generator determinism, tool belt, warden preview,
// beam fog immunity. Run: node tests/logic.mjs
import assert from 'node:assert';
import { LEVELS, parseLevel, parseLevelDef } from '../game/src/levels.js';
import { generateLevelDef, dailyDef, endlessDef, trialDef } from '../game/src/generator.js';
import { TOOLS, freshToolBelt, toolByKey } from '../game/src/tools.js';
import { guardianAt, guardianPreview, guardiansForLevel } from '../game/src/guardian.js';
import { traceBeam, reflect } from '../game/src/beam.js';

assert.equal(LEVELS.length, 124, '124 nights');
assert.equal(new Set(LEVELS.map((l) => l.name)).size, 124, 'unique night names');
const patrols = LEVELS.reduce((n, l, i) => n + guardiansForLevel(i, l).length, 0);
assert.equal(patrols, 66, '66 warden patrols');
assert.equal(LEVELS.filter((l) => l.map.join('').includes('T')).length, 47, '47 portal nights');
assert.equal(LEVELS.filter((l) => l.map.join('').includes('I')).length, 37, '37 ice nights');

// Same seed, same harbour; different seed, different harbour.
const a = generateLevelDef({ seed: 'logic-a', name: 'A', sub: 'a', teach: 'a', tier: 3, fog: true, gate: true, warden: true });
const b = generateLevelDef({ seed: 'logic-a', name: 'A', sub: 'a', teach: 'a', tier: 3, fog: true, gate: true, warden: true });
const c = generateLevelDef({ seed: 'logic-b', name: 'A', sub: 'a', teach: 'a', tier: 3, fog: true, gate: true, warden: true });
assert.deepEqual(a.map, b.map, 'seeded generation is deterministic');
assert.notDeepEqual(a.map, c.map, 'different seeds differ');
assert.deepEqual(dailyDef('2026-12-13').map, dailyDef('2026-12-13').map, 'daily is stable');
assert.notDeepEqual(dailyDef('2026-12-13').map, dailyDef('2026-12-14').map, 'daily rotates');
assert.ok(endlessDef('r', 9).residual <= endlessDef('r', 1).residual, 'endless residual shrinks');
assert.equal(trialDef('2026-W50', 2).name, 'Time Trial II');

// Tool belt: eight tools, keys 1-8, positive counts.
assert.equal(TOOLS.length, 8);
assert.deepEqual(TOOLS.map((t) => t.key), ['1', '2', '3', '4', '5', '6', '7', '8']);
const belt = freshToolBelt();
for (const tool of TOOLS) assert.ok(belt[tool.id] >= 1, `${tool.id} stocked`);
assert.equal(toolByKey('2').id, 'prism');
assert.equal(toolByKey('9'), null);

// Warden preview agrees with the patrol function.
const patrol = { from: [14, 6], to: [17, 6], phase: 0.3 };
const preview = guardianPreview(patrol, 10, 2.2);
assert.equal(preview.points.length, 10);
assert.deepEqual(preview.next, guardianAt(patrol, 12.2));

// Mirror reflection + Fog Bell immunity in the beam trace.
assert.deepEqual(reflect(1, 0, '/'), [0, -1]);
assert.deepEqual(reflect(1, 0, '\\'), [0, 1]);
const foggy = parseLevelDef(generateLevelDef({
  seed: 'logic-fog', name: 'F', sub: 'f', teach: 'f', tier: 4, fog: true, gate: true,
}));
const plain = traceBeam(foggy, 0.3).lit.size;
const belled = traceBeam(foggy, 0.3, [], { fogImmune: true }).lit.size;
assert.ok(belled >= plain, `fog bell lights at least as much (${belled} >= ${plain})`);

// Regression: portal jump is free in the decision preview (1572 cell
// positions overcounted by one before the fix), time never reads :60,
// and mode/floor edges clamp instead of producing undefined names.
import { decisionPreview } from '../game/src/decision.js';
import { floorForNight, trialDef as trialEdge, endlessDef as endlessEdge } from '../game/src/generator.js';
import { formatTime } from '../game/src/hud.js';
const violet = parseLevel(36);
const violetPreview = decisionPreview(violet, violet.start, 0);
assert.ok(violetPreview.portalSaves >= 1, 'portal saves real steps');
assert.equal(formatTime(59.96), '1:00.0');
assert.equal(formatTime(119.97), '2:00.0');
assert.equal(floorForNight(0).index, 0);
assert.equal(floorForNight(999).index, 11);
assert.equal(trialEdge('2026-W01', 9).name, 'Time Trial III');
assert.equal(endlessEdge('x', 0).name, 'Endless Fog 1');

console.log('logic tests: all pass');

// Juice tiers + comfort scaling + HUD contrast (worst case: panel
// composited over pure white, as when the beam sits behind it).
import { JUICE, comfortScale } from '../game/src/render-fx.js';
import { HUD_LABEL, HUD_DIM } from '../game/src/hud.js';
assert.ok(JUICE.tiny.particles < JUICE.small.particles);
assert.ok(JUICE.small.particles < JUICE.big.particles);
assert.ok(JUICE.big.particles < JUICE.huge.particles);
assert.ok(JUICE.big.hitStop > 0 && JUICE.big.hitStop <= 0.06, 'hit-stop stays brief');
assert.equal(JUICE.tiny.trauma, 0, 'tiny events never shake');
const calm = comfortScale({});
assert.deepEqual([calm.shake, calm.flash, calm.hitStop, calm.particles], [1, 1, 1, 1]);
const reduced = comfortScale({ reduceShake: true, reduceFlash: true });
assert.deepEqual([reduced.shake, reduced.flash, reduced.hitStop], [0, 0, 0],
  'reduced comfort removes shake, flash and hit-stop');
assert.ok(reduced.particles < 1 && reduced.popupMotion < 1);
const luminance = (rgb) => {
  const f = (c) => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * f(rgb[0]) + 0.7152 * f(rgb[1]) + 0.0722 * f(rgb[2]);
};
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
};
const hex = (h) => [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16));
const panelOverWhite = [10, 26, 40].map((c) => Math.round(0.92 * c + 0.08 * 255));
for (const colour of [HUD_LABEL, HUD_DIM, '#EFE6CF', '#F6E7A8', '#FF9A6B', '#9ADCF2']) {
  assert.ok(contrast(hex(colour), panelOverWhite) >= 4.5,
    `${colour} on panel-over-white is ${contrast(hex(colour), panelOverWhite).toFixed(2)}:1`);
}
assert.ok(contrast(hex('#FFF6E0'), hex('#A83A28')) >= 4.5, 'primary button text');
assert.ok(contrast(hex('#FFF6E0'), hex('#B8432E')) >= 4.5, 'primary button hover text');
console.log('juice/comfort/contrast tests: all pass');
