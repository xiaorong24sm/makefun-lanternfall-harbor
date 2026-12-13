// Headless-Chrome logic tests: real game, real input paths.
// Run: node tests/browser.mjs
import assert from 'node:assert';
import { launch } from './cdp.mjs';

const page = await launch();
try {
  await page.goto('');
  let text = JSON.parse(await page.ev('window.render_game_to_text()'));
  assert.equal(text.nights, 124);
  assert.equal(text.mode, 'title');
  assert.deepEqual(page.errors(), [], 'no page errors on title');

  // Walk east on night 1 with the beam aimed along the road.
  await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0); g.state.beamAngle = g.state.beamTarget = 0.35;
    g.step(0.05); return true; })()`);
  const walked = await page.ev(`(() => { const g = window.__lanternfall;
    let moved = 0;
    for (let i = 0; i < 40 && moved < 3; i++) {
      g.state.beamTarget = Math.atan2(g.state.keeper.y - 0, g.state.keeper.x - 0 + 4);
      g.step(0.05);
      if (g.tryMove(1, 0)) { moved++; g.step(0.45); }
    }
    return moved; })()`);
  assert.ok(walked >= 1, `keeper walked east (${walked} cells)`);

  // Every tool fires, spends a charge, and changes the simulation.
  const toolReport = await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(34); // The Long Watch: two wardens, fog, gate
    const before = { ...g.state.tools };
    const litBefore = g.state.lit.size;
    const results = {};
    results.anchor = g.useTool('anchor'); // keeper starts on solid K
    results.anchorSet = !!g.state.anchor;
    results.prism = g.useTool('prism');
    results.prismFx = g.state.toolFx.prism > 0;
    results.prismLit = g.state.lit.size;
    const residualBefore = g.state.residualMax;
    results.oil = g.useTool('oil');
    results.oilGain = g.state.residualMax - residualBefore;
    results.bell = g.useTool('bell');
    results.bellFx = g.state.toolFx.bell > 0 && g.state.fogBlobs.length === 0;
    results.wedge = g.useTool('wedge');
    results.decoy = g.useTool('decoy');
    const wardenAt = g.state.wardenTime;
    g.step(0.5);
    results.decoyFreezes = g.state.wardenTime === wardenAt;
    const chartedBefore = g.state.explored.size;
    results.flare = g.useTool('flare');
    results.flareCharted = g.state.explored.size - chartedBefore;
    results.boots = g.useTool('boots');
    results.spent = Object.keys(before).every((id) => g.state.tools[id] === before[id] - 1);
    results.litBefore = litBefore;
    return results; })()`);
  for (const id of ['anchor', 'prism', 'oil', 'bell', 'wedge', 'decoy', 'flare', 'boots']) {
    assert.equal(toolReport[id], true, `tool ${id} fires`);
  }
  assert.ok(toolReport.anchorSet && toolReport.prismFx && toolReport.bellFx);
  assert.ok(toolReport.oilGain > 2, 'oil draught lengthens afterglow');
  assert.ok(toolReport.decoyFreezes, 'gull decoy freezes wardens');
  assert.ok(toolReport.flareCharted > 0, 'chart flare charts harbour');
  assert.ok(toolReport.spent, 'each tool spent exactly one charge');
  assert.ok(toolReport.prismLit >= toolReport.litBefore, 'prism fork lights more');

  // Anchor refuses bridge cells (no death-loop checkpoints).
  const anchorRefused = await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0);
    // find a bridge cell and stand on it
    outer: for (let y = 0; y < 13; y++) for (let x = 0; x < 20; x++) {
      if (g.state.level.cells[y * 20 + x] === '.') {
        g.state.keeper.x = x; g.state.keeper.y = y; break outer;
      }
    }
    return g.useTool('anchor') === false && g.state.tools.anchor === 2; })()`);
  assert.ok(anchorRefused, 'anchor needs stone');

  // Portal rings teleport; ice slicks slide.
  const mechanics = await page.ev(`(() => { const g = window.__lanternfall;
    const out = {};
    g.startLevel(36); // The Violet Rings
    const t = g.state.level.portals.T;
    const u = g.state.level.portals.U;
    g.state.keeper.x = t.x - 1; g.state.keeper.y = t.y;
    g.state.keeper.rx = t.x - 1; g.state.keeper.ry = t.y;
    g.state.beamAngle = g.state.beamTarget = 0.4; g.step(0.05);
    g.tryMove(1, 0);
    for (let i = 0; i < 12; i++) g.step(0.05);
    out.portal = g.state.keeper.x === u.x && g.state.keeper.y === u.y;
    g.startLevel(37); // First Ice: slick at row 7, x 7-10
    g.state.keeper.x = 6; g.state.keeper.y = 7;
    g.state.keeper.rx = 6; g.state.keeper.ry = 7;
    g.state.beamAngle = g.state.beamTarget = Math.atan2(7, 10);
    g.step(0.05);
    g.tryMove(1, 0);
    for (let i = 0; i < 40; i++) g.step(0.05);
    out.ice = { x: g.state.keeper.x, y: g.state.keeper.y };
    return out; })()`);
  assert.ok(mechanics.portal, 'portal ring teleports to its twin');
  assert.ok(mechanics.ice.x >= 10 && mechanics.ice.y === 7,
    `ice slick slides the keeper (${JSON.stringify(mechanics.ice)})`);

  // Title floor pagination reaches Floor 12 / night 124.
  const paging = await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0, 'title');
    g.activate('page-11');
    return g.state.titlePage; })()`);
  assert.equal(paging, 11, 'floor tabs page to Floor 12');

  // Modes: daily / endless / trial start, complete, and advance.
  const modes = await page.ev(`(() => { const g = window.__lanternfall;
    const out = {};
    g.startDaily('2026-12-13');
    out.daily = g.state.runMode + ':' + g.state.level.name;
    const finish = () => {
      g.state.keeper.x = g.state.level.exit.x - 1;
      g.state.keeper.y = g.state.level.exit.y;
      g.state.keeper.rx = g.state.keeper.x; g.state.keeper.ry = g.state.keeper.y;
      g.tryMove(1, 0);
      for (let i = 0; i < 12 && g.state.mode === 'playing'; i++) g.step(0.05);
      return g.state.mode;
    };
    out.dailyDone = finish();
    g.startEndless(1, 0, 'browser-test');
    out.endless = g.state.runMode + ':' + g.state.endlessDepth;
    g.state.time = 80;
    out.endlessDone = finish();
    out.endlessScore = g.state.endlessScore;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    out.endlessNext = g.state.runMode + ':' + g.state.endlessDepth + ':' + g.state.mode;
    g.startTrial(1, 0, 'browser-test');
    g.state.time = 90;
    out.trialDone = finish();
    out.trialTotal = g.state.trialTotal;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    out.trialNext = g.state.runMode + ':' + g.state.trialStage;
    return out; })()`);
  assert.equal(modes.daily, 'daily:Daily Harbor');
  assert.equal(modes.dailyDone, 'complete');
  assert.equal(modes.endless, 'endless:1');
  assert.equal(modes.endlessDone, 'complete');
  assert.ok(modes.endlessScore > 0, 'endless scores');
  assert.equal(modes.endlessNext, 'endless:2:playing');
  assert.equal(modes.trialDone, 'complete');
  assert.ok(modes.trialTotal >= 90, 'trial accumulates');
  assert.equal(modes.trialNext, 'trial:2');
  assert.deepEqual(page.errors(), [], 'no page errors in modes');

  // Regression: pause renders (no crash) and freezes the simulation.
  await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0); g.state.residual.set(5, 3);
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return g.state.mode; })()`);
  await new Promise((r) => setTimeout(r, 500));
  assert.deepEqual(page.errors(), [], 'no page errors while paused');
  const pauseFrozen = await page.ev(`(() => { const g = window.__lanternfall;
    const before = g.state.residual.get(5);
    g.step(1);
    const frozen = g.state.residual.get(5) === before && g.state.mode === 'paused';
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    return frozen && g.state.mode === 'playing'; })()`);
  assert.ok(pauseFrozen, 'pause freezes residual decay and resumes');

  // Regression: tools refuse to waste a charge with nothing to do.
  const waste = await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0); // no wardens, no tide gates
    const decoy = g.useTool('decoy');
    const wedge = g.useTool('wedge');
    g.state.residualMax = 12;
    const oil = g.useTool('oil');
    const prism1 = g.useTool('prism');
    const prism2 = g.useTool('prism');
    return { decoy, wedge, oil, prism1, prism2,
      counts: [g.state.tools.decoy, g.state.tools.wedge,
        g.state.tools.oil, g.state.tools.prism] }; })()`);
  assert.deepEqual([waste.decoy, waste.wedge, waste.oil, waste.prism2],
    [false, false, false, false], 'useless tools refuse');
  assert.equal(waste.prism1, true);
  assert.deepEqual(waste.counts, [2, 2, 2, 1], 'refused tools keep their charge');

  // Regression: undo rewinds tool effects with the charge.
  const undoTool = await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0);
    g.state.beamAngle = g.state.beamTarget = 0.35; g.step(0.05);
    let moved = false;
    for (let i = 0; i < 20 && !moved; i++) {
      g.state.beamTarget = Math.atan2(g.state.keeper.y, g.state.keeper.x + 4);
      g.step(0.05); moved = g.tryMove(1, 0);
    }
    for (let i = 0; i < 12; i++) g.step(0.05);
    g.useTool('prism');
    const burning = g.state.toolFx.prism > 0;
    g.undo();
    return { moved, burning, fx: g.state.toolFx.prism, count: g.state.tools.prism }; })()`);
  assert.ok(undoTool.moved && undoTool.burning);
  assert.equal(undoTool.fx, 0, 'undo extinguishes the prism fork');
  assert.equal(undoTool.count, 2, 'undo refunds the charge with the effect');

  // advanceTime drives the simulation deterministically.
  await page.ev('window.__lanternfall.startLevel(0)');
  const advanced = JSON.parse(await page.ev('window.advanceTime(2000)'));
  assert.ok(advanced.time >= 1.9, `advanceTime moved the clock (${advanced.time})`);

  // Comfort: shake toggle persists across reload, volume keys work,
  // pause decays trauma, Tab focus activates zones, completion
  // focuses the next-night button.
  const comfort = await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0, 'title');
    const before = g.state.settings.reduceShake;
    g.activate('toggle-shake');
    const toggled = g.state.settings.reduceShake === !before;
    const saved = JSON.parse(localStorage.getItem('lanternfall-harbor-v1'));
    const persisted = saved.settings.reduceShake === !before;
    g.activate('toggle-shake'); // restore for the reload check below
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '+' }));
    const volumeUp = g.state.settings.volume;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: '-' }));
    return { toggled, persisted, volumeUp,
      volumeBack: g.state.settings.volume,
      shakeScale: g.comfortScale({ reduceShake: true }).shake };
  })()`);
  assert.ok(comfort.toggled && comfort.persisted, 'comfort toggle persists');
  assert.ok(comfort.volumeUp > comfort.volumeBack, 'volume keys adjust');
  assert.equal(comfort.shakeScale, 0, 'reduced shake is no shake');
  await page.goto('');
  const reloaded = JSON.parse(await page.ev('window.render_game_to_text()'));
  assert.ok(reloaded.comfort && typeof reloaded.comfort.volume === 'number',
    'comfort settings survive reload');
  const focusFlow = await page.ev(`(() => { const g = window.__lanternfall;
    const tab = () => window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Tab' }));
    const first = g.state.focusId; // boot focus: Begin the watch
    tab(); const second = g.state.focusId;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
    return { first, second, mode: g.state.mode, runMode: g.state.runMode };
  })()`);
  assert.equal(focusFlow.first, 'play', 'title opens focused on Begin the watch');
  assert.equal(focusFlow.second, 'daily', 'Tab cycles to Daily Harbor');
  assert.equal(focusFlow.runMode, 'daily', 'Enter activates the focused zone');
  assert.equal(focusFlow.mode, 'playing');
  const pauseDecay = await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0);
    g.state.trauma = 0.8; g.state.hurtFlash = 0.8;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    const focus = g.state.focusId;
    g.step(0.2);
    const decayed = g.state.trauma < 0.8 && g.state.hurtFlash < 0.8;
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    g.state.keeper.x = g.state.level.exit.x - 1;
    g.state.keeper.y = g.state.level.exit.y;
    g.state.keeper.rx = g.state.keeper.x; g.state.keeper.ry = g.state.keeper.y;
    g.tryMove(1, 0);
    for (let i = 0; i < 16 && g.state.mode === 'playing'; i++) g.step(0.05);
    return { focus, decayed, mode: g.state.mode, completeFocus: g.state.focusId };
  })()`);
  assert.equal(pauseDecay.focus, 'resume', 'pause focuses Resume');
  assert.ok(pauseDecay.decayed, 'pause decays shake/flash instead of freezing them');
  assert.equal(pauseDecay.mode, 'complete');
  assert.equal(pauseDecay.completeFocus, 'next', 'completion focuses Next night');
  assert.deepEqual(page.errors(), [], 'no page errors in comfort/focus flow');


  // Regression: teach banner lifetime, key-repeat guard, P pause,
  // portal fresh-press, undo-after-fall, anchor-on-gate, daily best.
  const hunt = await page.ev(`(() => { const g = window.__lanternfall;
    const out = {};
    const key = (k, repeat = false) => window.dispatchEvent(
      new KeyboardEvent('keydown', { key: k, repeat }));
    // Teach banner: 8 seconds, not ~57.
    g.startLevel(0);
    out.teachStart = g.state.teachFade;
    for (let i = 0; i < 20; i++) g.step(0.5);
    out.teachAfter10s = g.state.teachFade;
    // Holding M (OS repeat) flips mute exactly once.
    const mutedBefore = g.state.settings.muted;
    key('m'); key('m', true); key('m', true); key('m', true);
    out.muteOnce = g.state.settings.muted === !mutedBefore;
    key('m'); // restore
    // Holding a tool key does not re-spend after the effect ends.
    g.startLevel(34);
    key('2');
    const prismAfterFirst = g.state.tools.prism;
    g.state.toolFx.prism = 0;
    key('2', true); key('2', true);
    out.toolRepeatSafe = g.state.tools.prism === prismAfterFirst;
    // P pauses and resumes; the console pause chip exists in play.
    g.startLevel(0);
    g.step(0.05); g.draw();
    out.pauseChip = g.state.hitZones.some((z) => z.id === 'pause');
    key('p');
    out.pPaused = g.state.mode === 'paused';
    key('p');
    out.pResumed = g.state.mode === 'playing';
    // Portal: a direction held through the jump is dropped, so the
    // keeper stays on the far pad until a fresh press.
    g.startLevel(36);
    const t = g.state.level.portals.T;
    const u = g.state.level.portals.U;
    g.state.keeper.x = t.x - 1; g.state.keeper.y = t.y;
    g.state.keeper.rx = t.x - 1; g.state.keeper.ry = t.y;
    g.state.beamAngle = g.state.beamTarget = 0.4; g.step(0.05);
    g.state.heldMoves = [{ key: 'd', dx: 1, dy: 0 }];
    g.tryMove(1, 0);
    for (let i = 0; i < 20; i++) g.step(0.05);
    out.portalHeldDropped = g.state.keeper.x === u.x &&
      g.state.keeper.y === u.y && g.state.heldMoves.length === 0;
    // Anchor refuses the exit gate itself.
    g.state.keeper.x = g.state.level.exit.x;
    g.state.keeper.y = g.state.level.exit.y;
    out.anchorGateRefused = g.useTool('anchor') === false;
    // Daily best: a faster 1-lamp run must not overwrite 3 lamps.
    g.startDaily('2026-12-13');
    g.state.progress.daily['2026-12-13'] = { lamps: 3, time: 300 };
    g.state.time = 10; // fast, but oil missing -> 2 lamps at most
    g.state.keeper.x = g.state.level.exit.x - 1;
    g.state.keeper.y = g.state.level.exit.y;
    g.state.keeper.rx = g.state.keeper.x; g.state.keeper.ry = g.state.keeper.y;
    g.tryMove(1, 0);
    for (let i = 0; i < 12 && g.state.mode === 'playing'; i++) g.step(0.05);
    out.dailyBestKept = g.state.progress.daily['2026-12-13'].lamps === 3 &&
      g.state.progress.daily['2026-12-13'].time === 300;
    return out; })()`);
  assert.ok(hunt.teachStart <= 8 && hunt.teachAfter10s === 0,
    `teach banner fades in seconds (${hunt.teachStart} -> ${hunt.teachAfter10s})`);
  assert.ok(hunt.muteOnce, 'held M flips mute once');
  assert.ok(hunt.toolRepeatSafe, 'held tool key does not re-spend');
  assert.ok(hunt.pauseChip && hunt.pPaused && hunt.pResumed,
    'pause chip present, P pauses/resumes');
  assert.ok(hunt.portalHeldDropped, 'held direction dropped at portal arrival');
  assert.ok(hunt.anchorGateRefused, 'anchor refuses the exit gate');
  assert.ok(hunt.dailyBestKept, 'daily best keeps lamps over raw speed');

  // Regression: falling clears the undo stack (the +5s is final),
  // and urgent flips exactly at 90% of par and off at par.
  const fallUndo = await page.ev(`(() => { const g = window.__lanternfall;
    g.startLevel(0);
    g.state.beamAngle = g.state.beamTarget = 0.35; g.step(0.05);
    let moved = false;
    for (let i = 0; i < 20 && !moved; i++) {
      g.state.beamTarget = Math.atan2(g.state.keeper.y, g.state.keeper.x + 4);
      g.step(0.05); moved = g.tryMove(1, 0);
    }
    for (let i = 0; i < 12; i++) g.step(0.05);
    const stackBefore = g.state.undoStack.length;
    // Stand on a bridge cell with no light and no afterglow: splash.
    outer: for (let y = 0; y < 13; y++) for (let x = 0; x < 20; x++) {
      if (g.state.level.cells[y * 20 + x] === '.') {
        g.state.keeper.x = x; g.state.keeper.y = y;
        g.state.keeper.rx = x; g.state.keeper.ry = y; break outer;
      }
    }
    g.state.residual.clear();
    g.state.beamAngle = g.state.beamTarget = Math.PI; // beam away
    const timeBefore = g.state.time;
    for (let i = 0; i < 10 && g.state.falls === 0; i++) g.step(0.05);
    const penalty = g.state.time - timeBefore >= 5;
    const par = g.state.level.par;
    g.state.time = par * 0.9 - 0.2; g.step(0.1);
    const beforeUrgent = g.state.urgent;
    g.step(0.2);
    const atUrgent = g.state.urgent;
    g.state.time = par - 0.05; g.step(0.1);
    const overPar = g.state.urgent;
    return { moved, stackBefore, falls: g.state.falls,
      stackAfter: g.state.undoStack.length,
      penalty,
      beforeUrgent, atUrgent, overPar }; })()`);
  assert.ok(fallUndo.moved && fallUndo.stackBefore > 0);
  assert.equal(fallUndo.falls, 1, 'dark bridge splashes');
  assert.equal(fallUndo.stackAfter, 0, 'fall clears undo stack');
  assert.ok(fallUndo.penalty, 'fall costs +5s');
  assert.deepEqual([fallUndo.beforeUrgent, fallUndo.atUrgent, fallUndo.overPar],
    [false, true, false], 'urgency is exactly the last 10% before par');

  // Save hardening: corrupt / out-of-range / old saves load safely,
  // comfort choices persist per-field.
  await page.ev(`localStorage.setItem('lanternfall-harbor-v1', '{not json')`);
  await page.goto('');
  let saveText = JSON.parse(await page.ev('window.render_game_to_text()'));
  assert.equal(saveText.mode, 'title', 'corrupt save still boots to title');
  await page.ev(`localStorage.setItem('lanternfall-harbor-v1', JSON.stringify({
    unlocked: 99999, lamps: [9, -2, 'x', null], endlessBest: -5,
    trialBest: 'soon', daily: { '2020-01-01': { lamps: 9, time: -3 },
      bogus: { lamps: 3, time: 1 } },
    settings: { reduceShake: true, volume: 7 } }))`);
  await page.goto('');
  const hardened = await page.ev(`(() => { const g = window.__lanternfall;
    g.activate('toggle-flash');
    const saved = JSON.parse(localStorage.getItem('lanternfall-harbor-v1'));
    return { unlocked: g.state.progress.unlocked,
      lamps: g.state.progress.lamps.slice(0, 4),
      volume: g.state.settings.volume,
      shakeKept: saved.settings.reduceShake,
      flashSaved: typeof saved.settings.reduceFlash,
      dailyKeys: Object.keys(g.state.progress.daily) }; })()`);
  assert.equal(hardened.unlocked, 123, 'unlocked clamps to last night');
  assert.deepEqual(hardened.lamps, [3, 0, 0, 0], 'lamps clamp to 0-3');
  assert.equal(hardened.volume, 1, 'volume clamps to 1');
  assert.equal(hardened.shakeKept, true, 'chosen shake survives flash toggle');
  assert.equal(hardened.flashSaved, 'boolean', 'flash choice now saved');
  assert.deepEqual(hardened.dailyKeys, ['2020-01-01'], 'bogus daily keys dropped');
  assert.deepEqual(page.errors(), [], 'no page errors in save hardening');

  // Viewport sweep: hit zones stay inside the frame at desktop,
  // small-window and portrait sizes, title and playing alike.
  for (const [w, h, dpr] of [[1920, 1080, 1], [800, 450, 1],
      [1280, 720, 2], [390, 844, 2]]) {
    await page.resize(w, h, dpr);
    const zones = await page.ev(`(() => { const g = window.__lanternfall;
      const check = () => g.state.hitZones.every((z) =>
        z.x >= -1 && z.y >= -1 && z.x + z.w <= innerWidth + 1 &&
        z.y + z.h <= innerHeight + 1);
      g.startLevel(0, 'title'); g.draw();
      const titleOk = check();
      const titleZones = g.state.hitZones.length;
      g.startLevel(123); g.draw();
      return { titleOk, titleZones, playOk: check(),
        playZones: g.state.hitZones.length }; })()`);
    assert.ok(zones.titleOk && zones.playOk,
      `hit zones inside ${w}x${h}@${dpr} (${JSON.stringify(zones)})`);
    assert.ok(zones.titleZones > 20 && zones.playZones >= 9,
      `zones present at ${w}x${h}`);
  }
  await page.resize(1280, 720, 1);
  assert.deepEqual(page.errors(), [], 'no page errors in viewport sweep');

  console.log('browser tests: all pass');
} finally {
  await page.close();
}
