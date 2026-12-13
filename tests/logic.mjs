// Pure-logic tests: generator determinism, tool belt, warden preview,
// beam fog immunity. Run: node tests/logic.mjs
import assert from 'node:assert';
import { LEVELS, parseLevelDef } from '../game/src/levels.js';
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

console.log('logic tests: all pass');
