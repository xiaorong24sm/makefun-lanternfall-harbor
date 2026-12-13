// Lanternfall Harbor — game state, input and the main loop.
//
// You are the night keeper. The lighthouse beam is the only road: fog-water
// crystallises into a light-bridge while the beam holds it, keeps a fading
// afterglow for a few seconds, then melts back into the harbour. Turn the
// beam (mouse aim with lens inertia, or Q/E), walk the road (WASD, arrows,
// or click a neighbouring cell), bend light off mirrors and prisms, dodge
// sail-shadow and fog, gather oil to lengthen the afterglow, and reach the
// vermilion gate. Every run is timed, step-counted, oil-counted and charted
// on a map that fills as you explore.

import { LEVELS, parseLevel, cellAt, SOLID, BRIDGE } from './levels.js';
import { traceBeam } from './beam.js';
import { makeView, drawWorld, makeDecor, unproject, project } from './render-world.js';
import { drawHud, formatTime } from './hud.js';
import { Particles, Popups, drawRain, drawFinish } from './render-fx.js';
import { HarbourAudio } from './audio.js';
import { guardiansForLevel, guardianAt, guardianCatches } from './guardian.js';
import { clamp, lerp, angleDelta } from './prng.js';

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const statusEl = document.getElementById('status');
const audio = new HarbourAudio();
const particles = new Particles();
const popups = new Popups();
const params = new URLSearchParams(location.search);

const SAVE_KEY = 'lanternfall-harbor-v1';
function loadProgress() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      return {
        unlocked: clamp(data.unlocked || 0, 0, LEVELS.length - 1),
        lamps: Array.isArray(data.lamps) ? data.lamps : [],
        best: data.best || {},
      };
    }
  } catch { /* private mode: play without saving */ }
  return { unlocked: 0, lamps: [], best: {} };
}
function saveProgress() {
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state.progress)); } catch { /* ignore */ }
}

const state = {
  mode: 'title',
  level: parseLevel(0),
  decor: null,
  keeper: { x: 0, y: 0, rx: 0, ry: 0, face: 1, faceBlend: 1 },
  keeperOnBridge: false,
  // A whisper of squash spring for bumps and oil — walking itself is
  // plain gait, no bounce. Positive = stretched, negative = compressed.
  keeperSquash: 0,
  keeperSquashVel: 0,
  // Cell-to-cell walking. moveAnim counts 1 -> 0 over moveDur seconds;
  // each cell is two footsteps, and the render pose (gait phase, stride
  // envelope, bob, sway) is derived from it into keeperAnim.
  moveAnim: 0,
  moveDur: 0.36,
  moveFrom: null,
  moveTo: null,
  moveDir: { x: 1, y: 0 },
  moveChained: false,     // this stride started the instant the last ended
  moveFootfalls: 0,       // footsteps already landed in this cell (0..2)
  landFx: null,           // oil celebration, fired on arrival at the cell
  bufferedMove: null,     // {dx, dy, age} pressed mid-stride, runs on arrival
  heldMoves: [],          // movement keys currently down, last pressed wins
  heldRetry: 0,           // cooldown before re-trying a held step into darkness
  pendingUndo: false,
  bumpAnim: null,         // {dx, dy, age} lean into a refused step
  landPulse: null,        // {x, y, age} bridge cell glowing underfoot
  lanternAngle: 0,        // hand-lantern pendulum, lags a little behind
  lanternVel: 0,
  // gait: phase in radians, one full cycle (two footsteps) per cell.
  // stride: 0..1 envelope so steps shorten as he starts and stops.
  keeperAnim: {
    gait: 0, stride: 0, bob: 0, sway: 0, lean: 0,
    speed: 0, moving: false, dirX: 1, dirY: 0,
  },
  beamAngle: 0.5,
  beamTarget: 0.5,
  beamVel: 0,
  lit: new Map(),
  beamSegments: [],
  residual: new Map(),
  residualMax: 5,
  explored: new Set(),
  oilsTaken: new Set(),
  oil: 0,
  steps: 0,
  time: 0,
  checkpoint: null,
  route: [],            // charted route: every cell walked, drawn gold
  guardians: [],        // warden patrols on this night (see guardian.js)
  caught: 0,            // times marched back by a warden
  catchGrace: 0,        // seconds of grace after a catch / splash
  undoStack: [],
  fogBlobs: [],
  teachFade: 0,
  completeAge: 0,
  earnedLamps: 0,
  lampPreview: 1,
  trauma: 0,
  hitStop: 0,
  flash: 0,
  hoverId: null,
  hitZones: [],
  progress: loadProgress(),
  settings: { reduceShake: false, reduceFlash: false, muted: false },
  photo: params.has('shot'),
  mirrorWasLit: false,
  prismWasLit: false,
  gateWasOpen: false,
  urgent: false,          // last 10% before par
  overParAnnounced: false,
  lastTickSecond: -1,
  meltWarnCooldown: 0,
  crystalliseCooldown: 0,
  keys: new Set(),
  mouse: { x: 0, y: 0, down: false },
};
state.decor = makeDecor(state.level);

let view = makeView(1280, 720, state.level);
let clock = 0;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = `${innerWidth}px`;
  canvas.style.height = `${innerHeight}px`;
  view = makeView(innerWidth, innerHeight, state.level);
  view.dpr = dpr;
}
addEventListener('resize', resize);
resize();

function announce(text) {
  if (statusEl) statusEl.textContent = text;
}

function fogBlobsAt(time) {
  if (!state.level.drift) return [];
  const level = state.level;
  return [
    { x: level.w * 0.38 + Math.sin(time * 0.11) * 2.6, y: level.h * 0.34 + Math.cos(time * 0.09) * 1.5, r: 1.55 },
    { x: level.w * 0.66 + Math.cos(time * 0.083 + 2) * 2.9, y: level.h * 0.62 + Math.sin(time * 0.13 + 1) * 1.4, r: 1.8 },
    { x: level.w * 0.52 + Math.sin(time * 0.07 + 4) * 3.4, y: level.h * 0.82 + Math.cos(time * 0.1) * 1.1, r: 1.35 },
  ];
}

function exploreAround(x, y, radius = 2.6) {
  const level = state.level;
  for (let cy = 0; cy < level.h; cy++) {
    for (let cx = 0; cx < level.w; cx++) {
      const d = Math.hypot(cx - x, cy - y);
      if (d <= radius) state.explored.add(cy * level.w + cx);
    }
  }
}

function updateBeam() {
  state.fogBlobs = fogBlobsAt(clock);
  const jitter = state.level.storm && !state.photo
    ? Math.sin(clock * 7.3) * 0.006 + Math.sin(clock * 13.1) * 0.004
    : 0;
  const { lit, segments } = traceBeam(state.level, state.beamAngle + jitter, state.fogBlobs);
  const lh = state.level.lighthouse;
  for (const seg of segments) {
    seg.fromLens = Math.hypot(seg.x1 - (lh.x + 0.5), seg.y1 - (lh.y + 0.5)) < 0.01;
  }
  // Newly crystallised bridge cells near the keeper sparkle and chime.
  if (state.mode === 'playing' && !state.photo) {
    let fresh = 0;
    for (const key of lit.keys()) {
      if (!state.lit.has(key)) {
        const x = key % state.level.w;
        const y = Math.floor(key / state.level.w);
        if (BRIDGE.has(cellAt(state.level, x, y)) &&
            Math.hypot(x - state.keeper.x, y - state.keeper.y) < 3.4 && fresh < 3) {
          particles.spawn(x + 0.5, y + 0.5, 0.25, { count: 3, color: '#FFF2C0', speed: 0.7, life: 0.5, size: 1.8 });
          fresh++;
        }
      }
    }
    if (fresh > 0 && state.crystalliseCooldown <= 0) {
      audio.crystallise();
      state.crystalliseCooldown = 0.4;
    }
  }
  state.lit = lit;
  state.beamSegments = segments;
  // Refresh the afterglow of every lit bridge cell (tide gates excluded:
  // they only stand while the light itself holds them).
  for (const key of lit.keys()) {
    const x = key % state.level.w;
    const y = Math.floor(key / state.level.w);
    if (BRIDGE.has(cellAt(state.level, x, y)) && cellAt(state.level, x, y) !== 'G') {
      state.residual.set(key, state.residualMax);
    }
  }
  // Mirror / prism / gate feedback on the rising edge.
  let mirrorLit = false;
  let prismLit = false;
  let gateOpen = false;
  for (const key of lit.keys()) {
    const ch = cellAt(state.level, key % state.level.w, Math.floor(key / state.level.w));
    if (ch === 'M' || ch === 'N') mirrorLit = true;
    if (ch === 'P') prismLit = true;
    if (ch === 'G') gateOpen = true;
  }
  if (state.mode === 'playing' && !state.photo) {
    if (mirrorLit && !state.mirrorWasLit) audio.mirrorChime();
    if (prismLit && !state.prismWasLit) audio.prismShimmer();
    if (gateOpen && !state.gateWasOpen) audio.gateOpen();
    if (!gateOpen && state.gateWasOpen) audio.gateClose();
  }
  state.mirrorWasLit = mirrorLit;
  state.prismWasLit = prismLit;
  state.gateWasOpen = gateOpen;
}

function cellWalkable(x, y) {
  const ch = cellAt(state.level, x, y);
  if (SOLID.has(ch)) return true;
  if (!BRIDGE.has(ch)) return false;
  const key = y * state.level.w + x;
  if ((state.lit.get(key) || 0) > 0.03) return true;
  if (ch === 'G') return false;
  return (state.residual.get(key) || 0) > 0;
}

function startLevel(index, mode = 'playing') {
  state.level = parseLevel(clamp(index, 0, LEVELS.length - 1));
  state.decor = makeDecor(state.level);
  state.mode = mode;
  state.keeper = {
    x: state.level.start.x, y: state.level.start.y,
    rx: state.level.start.x, ry: state.level.start.y, face: 1, faceBlend: 1,
  };
  resetKeeperAnim();
  state.checkpoint = { ...state.level.start };
  state.route = [{ ...state.level.start }];
  state.guardians = guardiansForLevel(state.level.index);
  state.caught = 0;
  state.catchGrace = 0;
  state.residualMax = state.level.residual;
  state.residual = new Map();
  state.explored = new Set();
  state.oilsTaken = new Set();
  state.oil = 0;
  state.steps = 0;
  state.time = 0;
  state.undoStack = [];
  state.teachFade = 9;
  state.completeAge = 0;
  state.trauma = 0;
  state.hitStop = 0;
  // Aim the beam at the first bridge east of the keeper.
  const lh = state.level.lighthouse;
  state.beamAngle = state.beamTarget = Math.atan2(
    state.level.start.y - lh.y + 0.6, state.level.start.x - lh.x + 3.2);
  state.beamVel = 0;
  state.urgent = false;
  state.overParAnnounced = false;
  state.lastTickSecond = -1;
  state.meltWarnCooldown = 0;
  audio.setTension(false);
  audio.setMood(state.level.dawn ? 'dawn' : state.level.storm ? 'storm' : 'calm');
  exploreAround(state.keeper.x, state.keeper.y, 3);
  exploreAround(state.level.exit.x, state.level.exit.y, 1.2); // the gate glows: charted from afar
  updateBeam();
  updateLampPreview();
  announce(`${state.level.name}. ${state.level.teach}` +
    (state.guardians.length ? ' A red warden patrols the road: time the gap, or be marched back to the lamp.' : ''));
}

function updateLampPreview() {
  let lamps = 1;
  if (state.oil >= state.level.oils.length) lamps++;
  if (state.time <= state.level.par) lamps++;
  state.lampPreview = lamps;
}

function snapshot() {
  return {
    x: state.keeper.x, y: state.keeper.y,
    steps: state.steps, oil: state.oil,
    oilsTaken: [...state.oilsTaken],
    residualMax: state.residualMax,
    checkpoint: { ...state.checkpoint },
    routeLength: state.route.length,
  };
}

// ---- Keeper walking ------------------------------------------------------
// Normal walking, nothing fancy: each cell is two footsteps. The gait
// phase is locked to distance travelled (one full cycle per cell), so
// the planted foot never skates however the speed eases; feet alternate
// fore and aft with a small lift on the swing, the body bobs twice a
// cell and sways over the stance foot, and the lantern arm swings
// against the stride with a slight pendulum lag. Starting and stopping
// ease over a fraction of a cell and the stride envelope shortens the
// steps to match; holding a key chains cells into one continuous gait,
// and a press mid-stride buffers to the cell boundary.

const MOVE_DUR_REST = 0.36;    // one cell, two footsteps, from a standstill
const MOVE_DUR_CHAIN = 0.30;   // chained cells keep a brisker cadence
const BUFFER_WINDOW = 0.35;    // seconds a mid-stride press stays valid
const FOOTFALLS = [0.25, 0.75]; // distance fractions where each foot lands

// Gentle ease: a short acceleration away and deceleration into the
// cell centre, but never a dead stop mid-gait, so chained cells flow.
function easeWalk(p) {
  const smoother = p * p * p * (p * (p * 6 - 15) + 10);
  return 0.55 * p + 0.45 * smoother;
}

function resetKeeperAnim() {
  state.moveAnim = 0;
  state.moveFrom = null;
  state.moveTo = null;
  state.moveChained = false;
  state.moveFootfalls = 0;
  state.landFx = null;
  state.bufferedMove = null;
  state.pendingUndo = false;
  state.bumpAnim = null;
  state.landPulse = null;
  state.keeperSquash = 0;
  state.keeperSquashVel = 0;
  state.lanternAngle = 0;
  state.lanternVel = 0;
  state.keeperAnim = {
    gait: 0, stride: 0, bob: 0, sway: 0, lean: 0,
    speed: 0, moving: false, dirX: 1, dirY: 0,
  };
}

function tryMove(dx, dy, chained = false) {
  if (state.mode !== 'playing') return false;
  if (state.moveAnim > 0) {
    // Mid-stride: remember the press and run it at the cell boundary.
    state.bufferedMove = { dx, dy, age: 0 };
    return true;
  }
  const nx = state.keeper.x + dx;
  const ny = state.keeper.y + dy;
  if (dx !== 0) state.keeper.face = dx;
  if (!cellWalkable(nx, ny)) {
    audio.bump();
    state.heldRetry = 0.3;
    state.keeperSquashVel -= 0.35;
    state.bumpAnim = { dx, dy, age: 0 };
    state.lanternVel += dx * 0.5;
    const ch = cellAt(state.level, nx, ny);
    if (BRIDGE.has(ch)) {
      popups.add(nx + 0.5, ny + 0.5, ch === 'G' ? 'gate needs light' : 'no light, no road', '#BFD8D4');
    }
    return false;
  }
  state.undoStack.push(snapshot());
  if (state.undoStack.length > 240) state.undoStack.shift();
  state.moveFrom = { x: state.keeper.x, y: state.keeper.y };
  state.moveTo = { x: nx, y: ny };
  state.moveDir = { x: dx, y: dy };
  state.moveChained = chained;
  state.moveFootfalls = 0;
  state.moveDur = chained ? MOVE_DUR_CHAIN : MOVE_DUR_REST;
  state.moveAnim = 1;
  state.keeperAnim.dirX = dx;
  state.keeperAnim.dirY = dy;
  state.keeper.x = nx;
  state.keeper.y = ny;
  state.route.push({ x: nx, y: ny });
  state.steps++;
  const ch = cellAt(state.level, nx, ny);
  state.keeperOnBridge = BRIDGE.has(ch);
  exploreAround(nx, ny);
  if (ch === 'C' || ch === 'K') state.checkpoint = { x: nx, y: ny };
  // The oil celebration waits until he actually arrives at the flask.
  state.landFx = { x: nx, y: ny, onBridge: state.keeperOnBridge, oil: false };
  const key = ny * state.level.w + nx;
  if ((ch === 'o' || ch === '*') && !state.oilsTaken.has(key)) {
    state.oilsTaken.add(key);
    state.oil++;
    state.residualMax = Math.min(state.residualMax + 1.4, 12);
    state.landFx.oil = true;
  }
  updateLampPreview();
  if (ch === 'X') completeLevel();
  return true;
}

// One foot lands: a soft step sound, a small ripple or dust puff at the
// boot, and — on the second foot, over a bridge — the cell glowing
// briefly underfoot. Fired from the gait phase, so sound and picture
// stay in step at any frame rate.
function footfall(which) {
  if (state.mode !== 'playing' || !state.moveFrom) return;
  const f = FOOTFALLS[which];
  const dir = state.moveDir;
  // Boot position: body at this distance fraction, foot planted a
  // stride ahead, offset to its own side of the line of walk.
  const side = which === 0 ? 1 : -1;
  const fx = state.moveFrom.x + 0.5 + dir.x * (f + 0.24) - dir.y * side * 0.07;
  const fy = state.moveFrom.y + 0.5 + dir.y * (f + 0.24) + dir.x * side * 0.07;
  const onBridge = BRIDGE.has(cellAt(state.level, Math.floor(fx), Math.floor(fy)));
  audio.step(onBridge);
  if (onBridge) {
    particles.ripple(fx, fy);
    particles.spawn(fx, fy, 0.1,
      { count: 3, color: '#FFF2C0', speed: 0.5, life: 0.35, size: 1.4, gravity: -0.8 });
    if (which === 1 && state.landFx && state.landFx.onBridge) {
      state.landPulse = { x: state.landFx.x, y: state.landFx.y, age: 0 };
    }
  } else {
    particles.spawn(fx, fy, 0.06,
      { count: 3, color: '#9FB4B2', speed: 0.45, life: 0.32, size: 1.5, gravity: -0.7 });
  }
}

// Arrival at the cell centre: only the oil celebration lives here now;
// the footsteps already sounded as each boot landed.
function arriveKeeper() {
  const fx = state.landFx;
  state.landFx = null;
  if (!fx || !fx.oil) return;
  audio.oilPickup();
  particles.spawn(fx.x + 0.5, fx.y + 0.5, 0.7, { count: 16, color: '#E8B95C', speed: 1.5, life: 0.8, size: 2.6 });
  popups.add(fx.x + 0.5, fx.y + 0.5, '+ oil · afterglow grows');
  state.keeperSquashVel += 0.5;
}

// Advance the walk by dt (frame-rate independent; leftover time after
// reaching a cell carries into the chained cell so low frame rates
// never add a dead frame or skip a footstep).
function updateKeeperMove(dt) {
  let remaining = dt;
  let guard = 0;
  while (remaining > 0 && state.moveAnim > 0 && guard++ < 4) {
    const fPrev = easeWalk(1 - state.moveAnim);
    const slice = Math.min(remaining, state.moveAnim * state.moveDur);
    state.moveAnim -= slice / state.moveDur;
    remaining -= slice;
    const fNew = easeWalk(1 - Math.max(state.moveAnim, 0));
    while (state.moveFootfalls < FOOTFALLS.length
        && fPrev < FOOTFALLS[state.moveFootfalls]
        && fNew >= FOOTFALLS[state.moveFootfalls]) {
      footfall(state.moveFootfalls);
      state.moveFootfalls++;
    }
    if (state.moveAnim > 0) break;
    state.moveAnim = 0;
    state.keeper.rx = state.keeper.x;
    state.keeper.ry = state.keeper.y;
    arriveKeeper();
    if (state.mode !== 'playing') { state.bufferedMove = null; break; }
    if (state.pendingUndo) {
      state.pendingUndo = false;
      undo();
      break;
    }
    // Chain: a fresh buffered press first, else the held direction.
    let next = null;
    if (state.bufferedMove && state.bufferedMove.age <= BUFFER_WINDOW) {
      next = state.bufferedMove;
    } else if (state.heldMoves.length > 0) {
      next = state.heldMoves[state.heldMoves.length - 1];
    }
    state.bufferedMove = null;
    if (!next || !tryMove(next.dx, next.dy, true)) break;
  }
  // Pose from gait phase. Phase is locked to distance: feet land at a
  // quarter and three quarters of the cell, pass each other at the
  // halfway mark, and come together at the cell centre.
  const anim = state.keeperAnim;
  if (state.moveAnim > 0 && state.moveFrom && state.moveTo) {
    const f = easeWalk(1 - state.moveAnim);
    state.keeper.rx = lerp(state.moveFrom.x, state.moveTo.x, f);
    state.keeper.ry = lerp(state.moveFrom.y, state.moveTo.y, f);
    anim.gait = f * Math.PI * 2;
    anim.bob = 0.5 - 0.5 * Math.cos(anim.gait * 2);
    anim.sway = Math.sin(anim.gait);
    // A slight forward lean while walking, scaled by the stride.
    anim.lean = 0.045 * (state.moveDir.x - state.moveDir.y) * anim.stride;
    anim.moving = true;
  } else {
    anim.gait = 0;
    anim.bob = 0;
    anim.sway = 0;
    anim.lean *= Math.pow(0.0001, dt);
    anim.moving = false;
    if (state.bumpAnim) {
      // A light lean into the refused step, no bounce.
      const bp = state.bumpAnim.age / 0.2;
      anim.lean = 0.05 * (state.bumpAnim.dx - state.bumpAnim.dy) * Math.sin(Math.PI * Math.min(bp, 1));
    }
  }
}

function undo() {
  if (state.mode !== 'playing') return;
  if (state.moveAnim > 0) {
    // Let him reach the cell centre first, then step back.
    state.pendingUndo = true;
    state.bufferedMove = null;
    return;
  }
  const snap = state.undoStack.pop();
  if (!snap) return;
  if (snap.x !== state.keeper.x) state.keeper.face = Math.sign(snap.x - state.keeper.x);
  state.keeper.x = snap.x;
  state.keeper.y = snap.y;
  state.keeper.rx = snap.x;
  state.keeper.ry = snap.y;
  state.keeperSquashVel -= 0.4;
  state.lanternVel -= state.keeper.face * 0.6;
  state.steps = snap.steps;
  state.oil = snap.oil;
  state.oilsTaken = new Set(snap.oilsTaken);
  state.residualMax = snap.residualMax;
  state.checkpoint = snap.checkpoint;
  if (snap.routeLength) state.route.length = snap.routeLength;
  audio.uiClick();
  updateLampPreview();
}

function fallInHarbour() {
  const { x, y } = state.keeper;
  audio.splash();
  audio.fail();
  particles.spawn(x + 0.5, y + 0.5, 0.3, { count: 34, color: '#BFD8D4', speed: 2.1, life: 0.9, size: 2.8 });
  particles.ripple(x + 0.5, y + 0.5);
  popups.add(x + 0.5, y + 0.5, 'the road melted · +5s', '#E8A37C');
  state.time += 5;
  state.trauma = Math.min(1, state.trauma + 0.55);
  state.hitStop = state.settings.reduceFlash ? 0 : 0.055;
  state.keeper.x = state.checkpoint.x;
  state.keeper.y = state.checkpoint.y;
  state.keeper.rx = state.checkpoint.x;
  state.keeper.ry = state.checkpoint.y;
  resetKeeperAnim();
  state.catchGrace = 3;
  state.route.push({ ...state.checkpoint });
  state.keeperSquashVel -= 0.6;
  state.lanternVel += 1.2;
  state.keeperOnBridge = false;
  exploreAround(state.keeper.x, state.keeper.y);
  updateLampPreview();
  announce('The bridge melted under you. Back to the last lamp, plus five seconds.');
}

// Marched back by the warden: same price as falling in (+5s, back to
// the checkpoint lamp), different story. Grace time afterwards so a
// patrol crossing the checkpoint can never chain-catch.
function caughtByGuardian() {
  const { x, y } = state.keeper;
  audio.alarm();
  particles.spawn(x + 0.5, y + 0.5, 0.9, { count: 26, color: '#E2543C', speed: 2.0, life: 0.8, size: 2.6 });
  popups.add(x + 0.5, y + 0.5, 'caught by the warden · +5s', '#FF9A6B');
  state.time += 5;
  state.caught++;
  state.trauma = Math.min(1, state.trauma + 0.5);
  state.hitStop = state.settings.reduceFlash ? 0 : 0.05;
  state.keeper.x = state.checkpoint.x;
  state.keeper.y = state.checkpoint.y;
  state.keeper.rx = state.checkpoint.x;
  state.keeper.ry = state.checkpoint.y;
  resetKeeperAnim();
  state.catchGrace = 3;
  state.route.push({ ...state.checkpoint });
  state.keeperSquashVel -= 0.6;
  state.lanternVel += 1.2;
  state.keeperOnBridge = false;
  exploreAround(state.keeper.x, state.keeper.y);
  updateLampPreview();
  announce('Caught by the warden. Back to the last lamp, plus five seconds. Time the gap in his patrol.');
}

function completeLevel() {
  state.mode = 'complete';
  state.completeAge = 0;
  let lamps = 1;
  if (state.oil >= state.level.oils.length) lamps++;
  if (state.time <= state.level.par) lamps++;
  state.earnedLamps = lamps;
  const i = state.level.index;
  state.progress.lamps[i] = Math.max(state.progress.lamps[i] || 0, lamps);
  state.progress.unlocked = Math.max(state.progress.unlocked, Math.min(i + 1, LEVELS.length - 1));
  const prevBest = state.progress.best[i];
  if (!prevBest || state.time < prevBest) state.progress.best[i] = Math.round(state.time * 10) / 10;
  saveProgress();
  audio.setTension(false);
  state.urgent = false;
  audio.victory(lamps, i >= LEVELS.length - 1);
  state.flash = state.settings.reduceFlash ? 0 : 0.5;
  const exit = state.level.exit;
  particles.spawn(exit.x + 0.5, exit.y + 0.5, 1.6, { count: 60, color: '#F6E7A8', speed: 2.6, life: 1.5, size: 3 });
  particles.spawn(exit.x + 0.5, exit.y + 0.5, 1.2, { count: 30, color: '#E2543C', speed: 2.0, life: 1.3, size: 2.6 });
  announce(`Night ${i + 1} complete in ${formatTime(state.time)}, ${state.steps} steps, ${lamps} lamps.`);
}

// One fixed simulation step. advanceTime() drives this directly for tests;
// the animation loop feeds it real frame time in small slices.
function step(dt) {
  clock += dt;
  state.crystalliseCooldown = Math.max(0, state.crystalliseCooldown - dt);
  if (state.hitStop > 0) {
    state.hitStop -= dt;
    particles.update(dt * 0.25);
    return;
  }
  // Beam inertia: the lens is heavy, so the angle springs toward its target
  // with a little overshoot rather than snapping.
  const delta = angleDelta(state.beamAngle, state.beamTarget);
  const stiffness = 26;
  const damping = 7.5;
  state.beamVel += (delta * stiffness - state.beamVel * damping) * dt;
  state.beamAngle += state.beamVel * dt;
  if (state.keys.has('q')) state.beamTarget -= 1.55 * dt;
  if (state.keys.has('e')) state.beamTarget += 1.55 * dt;
  updateBeam();

  // Residual afterglow decay.
  for (const [key, left] of state.residual) {
    const next = left - dt;
    if (next <= 0) state.residual.delete(key);
    else state.residual.set(key, next);
  }

  if (state.mode === 'playing') {
    state.time += dt;
    state.teachFade = Math.max(0, state.teachFade - dt * 0.14);
    // Last 10% before par: pulse, vignette, heartbeat tension layer.
    // Over par the urgency stops and a single low toll marks the crossing.
    const wasUrgent = state.urgent;
    state.urgent = state.time >= state.level.par * 0.9 && state.time < state.level.par;
    if (state.urgent !== wasUrgent) audio.setTension(state.urgent);
    if (state.urgent && !state.photo) {
      const sec = Math.floor(state.time);
      if (sec !== state.lastTickSecond) {
        state.lastTickSecond = sec;
        audio.heartbeat();
      }
    }
    if (!state.overParAnnounced && state.time >= state.level.par) {
      state.overParAnnounced = true;
      if (!state.photo) audio.overPar();
      announce('Over par. The lamp for time is gone; finish for the other two.');
    }
    // Afterglow dying under the keeper reuses the urgency tick.
    state.meltWarnCooldown = Math.max(0, state.meltWarnCooldown - dt);
    const keeperKey = state.keeper.y * state.level.w + state.keeper.x;
    const keeperResidual = state.residual.get(keeperKey) || 0;
    if (!state.photo && state.keeperOnBridge && keeperResidual > 0 && keeperResidual < 1.2 &&
        (state.lit.get(keeperKey) || 0) <= 0.03 && state.meltWarnCooldown <= 0) {
      audio.meltWarning();
      state.meltWarnCooldown = 0.55;
    }
    // The road melting under the keeper.
    const ch = cellAt(state.level, state.keeper.x, state.keeper.y);
    state.keeperOnBridge = BRIDGE.has(ch);
    if (state.keeperOnBridge && state.moveAnim <= 0 && !cellWalkable(state.keeper.x, state.keeper.y)) {
      fallInHarbour();
    }
    // The warden's beat: caught on his cell, marched back to the lamp.
    state.catchGrace = Math.max(0, state.catchGrace - dt);
    if (state.mode === 'playing' && state.catchGrace <= 0 && state.guardians.length
        && state.guardians.some((patrol) => guardianCatches(patrol, state.time, state.keeper))) {
      caughtByGuardian();
    }
    updateLampPreview();
  }
  if (state.mode === 'complete') state.completeAge += dt;
  if (state.mode === 'title') {
    // The title screen lives over a slow lighthouse sweep of night one.
    state.beamTarget = 0.55 + Math.sin(clock * 0.16) * 0.75;
  }

  // Keeper gait, squash spring, facing blend and lantern pendulum —
  // all dt-driven, sub-stepped so big frame slices stay stable.
  if (state.bufferedMove) {
    state.bufferedMove.age += dt;
    if (state.bufferedMove.age > BUFFER_WINDOW) state.bufferedMove = null;
  }
  if (state.bumpAnim) {
    state.bumpAnim.age += dt;
    if (state.bumpAnim.age > 0.2) state.bumpAnim = null;
  }
  if (state.landPulse) {
    state.landPulse.age += dt;
    if (state.landPulse.age > 0.5) state.landPulse = null;
  }
  // Holding a direction into an unlit bridge retries as the beam
  // arrives, so the keeper steps the moment the road crystallises.
  state.heldRetry = Math.max(0, state.heldRetry - dt);
  if (state.mode === 'playing' && state.moveAnim <= 0 && state.heldRetry <= 0
      && state.heldMoves.length > 0 && !state.bufferedMove) {
    const held = state.heldMoves[state.heldMoves.length - 1];
    const tx = state.keeper.x + held.dx;
    const ty = state.keeper.y + held.dy;
    if (BRIDGE.has(cellAt(state.level, tx, ty)) && cellWalkable(tx, ty)) {
      tryMove(held.dx, held.dy, true);
    }
  }
  const prevRx = state.keeper.rx;
  const prevRy = state.keeper.ry;
  updateKeeperMove(dt);
  if (dt > 0) {
    state.keeperAnim.speed = Math.hypot(
      state.keeper.rx - prevRx, state.keeper.ry - prevRy) / dt;
  }
  // Stride envelope: steps grow to full length as he gets going and
  // shorten again as he stops, so start and stop read as walking,
  // not as a switch flipping the legs on and off.
  const anim = state.keeperAnim;
  const strideTarget = anim.moving ? clamp(anim.speed / 3, 0.25, 1) : 0;
  const strideRate = strideTarget > anim.stride ? 9 : 7;
  anim.stride += (strideTarget - anim.stride) * (1 - Math.exp(-strideRate * dt));
  if (!anim.moving && anim.stride < 0.01) anim.stride = 0;
  const subSteps = Math.max(1, Math.ceil(dt / (1 / 240)));
  const h = dt / subSteps;
  for (let i = 0; i < subSteps; i++) {
    // Squash spring, kept subtle: a nudge on bumps and oil, no bounce.
    state.keeperSquashVel += (-190 * state.keeperSquash - 14 * state.keeperSquashVel) * h;
    state.keeperSquash = clamp(state.keeperSquash + state.keeperSquashVel * h, -0.08, 0.08);
    // Lantern pendulum: swings gently against the gait, lags a beat
    // behind turns and stops, and sways faintly at idle.
    const lanternTarget = -anim.lean * 1.2
      - clamp(anim.speed, 0, 6) * 0.02 * state.keeper.faceBlend
      + (anim.moving ? Math.sin(anim.gait) * 0.07 * anim.stride : 0)
      + Math.sin(clock * 1.8) * 0.04;
    state.lanternVel += (70 * (lanternTarget - state.lanternAngle) - 7 * state.lanternVel) * h;
    state.lanternAngle = clamp(state.lanternAngle + state.lanternVel * h, -0.5, 0.5);
  }
  // Facing turns through the front instead of mirror-flipping.
  const faceK = 1 - Math.pow(0.000001, dt);
  state.keeper.faceBlend += (state.keeper.face - state.keeper.faceBlend) * faceK;
  if (Math.abs(state.keeper.face - state.keeper.faceBlend) < 0.01) {
    state.keeper.faceBlend = state.keeper.face;
  }
  state.trauma = Math.max(0, state.trauma - dt * 1.7);
  state.flash = Math.max(0, state.flash - dt * 1.8);
  particles.update(dt);
  popups.update(dt);
  audio.update(dt);
}

function draw() {
  const dpr = view.dpr || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  // Trauma-squared camera shake: moves the camera, never the simulation.
  const shakeAmp = state.settings.reduceShake ? 0.25 : 1;
  const shake = state.trauma * state.trauma * 13 * shakeAmp;
  const shX = shake ? (Math.sin(clock * 91.7) + Math.sin(clock * 47.3)) * 0.5 * shake : 0;
  const shY = shake ? (Math.cos(clock * 83.1) + Math.sin(clock * 59.9)) * 0.5 * shake : 0;
  ctx.save();
  ctx.translate(shX, shY);
  drawWorld(ctx, state, view, clock);
  drawRain(ctx, state, view, clock);
  particles.draw(ctx, view);
  popups.draw(ctx, view);
  ctx.restore();
  if (state.flash > 0) {
    ctx.fillStyle = `rgba(246,231,168,${state.flash * 0.35})`;
    ctx.fillRect(0, 0, view.w, view.h);
  }
  drawHud(ctx, state, view, clock);
  drawFinish(ctx, view, state.settings.reduceFlash);
}

let lastFrame = performance.now();
function frame(now) {
  const dt = clamp((now - lastFrame) / 1000, 0, 0.05);
  lastFrame = now;
  if (!state.photoFrozen) step(dt);
  else clock += dt * 0.0; // photo mode: the world holds its breath
  draw();
  requestAnimationFrame(frame);
}

// ---- Input ---------------------------------------------------------------

function aimBeamAtScreen(sx, sy) {
  const lh = state.level.lighthouse;
  const g = unproject(view, sx, sy);
  state.beamTarget = Math.atan2(g.y - (lh.y + 0.5), g.x - (lh.x + 0.5));
}

function handleAction(id) {
  audio.unlock();
  audio.uiClick();
  if (id === 'play') startLevel(Math.min(state.progress.unlocked, LEVELS.length - 1));
  else if (id.startsWith('level-')) startLevel(Number(id.slice(6)));
  else if (id === 'resume') state.mode = 'playing';
  else if (id === 'restart' || id === 'replay') startLevel(state.level.index);
  else if (id === 'levels') { startLevel(state.level.index, 'title'); }
  else if (id === 'next') startLevel(Math.min(state.level.index + 1, LEVELS.length - 1));
  else if (id === 'toggle-shake') state.settings.reduceShake = !state.settings.reduceShake;
  else if (id === 'toggle-flash') state.settings.reduceFlash = !state.settings.reduceFlash;
  else if (id === 'toggle-mute') {
    state.settings.muted = !state.settings.muted;
    audio.setMuted(state.settings.muted);
  }
}

canvas.addEventListener('pointermove', (event) => {
  state.mouse.x = event.clientX;
  state.mouse.y = event.clientY;
  state.hoverId = null;
  for (const zone of state.hitZones) {
    if (event.clientX >= zone.x && event.clientX <= zone.x + zone.w &&
        event.clientY >= zone.y && event.clientY <= zone.y + zone.h) {
      state.hoverId = zone.id;
    }
  }
  canvas.style.cursor = state.hoverId ? 'pointer' : 'crosshair';
  if (state.mode === 'playing' && event.pointerType === 'mouse') {
    aimBeamAtScreen(event.clientX, event.clientY);
  }
  if (state.mode === 'playing' && state.mouse.down && event.pointerType !== 'mouse') {
    aimBeamAtScreen(event.clientX, event.clientY);
  }
});

canvas.addEventListener('pointerdown', (event) => {
  audio.unlock();
  state.mouse.down = true;
  for (const zone of state.hitZones) {
    if (event.clientX >= zone.x && event.clientX <= zone.x + zone.w &&
        event.clientY >= zone.y && event.clientY <= zone.y + zone.h) {
      handleAction(zone.id);
      return;
    }
  }
  if (state.mode !== 'playing') return;
  // Click a neighbouring cell to walk; click elsewhere to aim the beam.
  const g = unproject(view, event.clientX, event.clientY);
  const cx = Math.floor(g.x);
  const cy = Math.floor(g.y);
  const dx = cx - state.keeper.x;
  const dy = cy - state.keeper.y;
  if (Math.abs(dx) + Math.abs(dy) === 1) tryMove(dx, dy);
  else aimBeamAtScreen(event.clientX, event.clientY);
});
addEventListener('pointerup', () => { state.mouse.down = false; });

const MOVE_KEYS = {
  w: [0, -1], arrowup: [0, -1],
  s: [0, 1], arrowdown: [0, 1],
  a: [-1, 0], arrowleft: [-1, 0],
  d: [1, 0], arrowright: [1, 0],
};
addEventListener('keydown', (event) => {
  const key = event.key.toLowerCase();
  audio.unlock();
  if (key === 'q' || key === 'e') state.keys.add(key);
  if (MOVE_KEYS[key] && state.mode === 'playing') {
    event.preventDefault();
    // Holding a direction chains strides cell to cell; a tap mid-stride is
    // buffered by tryMove. OS key-repeat is ignored — the held set
    // drives continuity, so rhythm does not depend on repeat rate.
    if (!event.repeat) {
      state.heldMoves = state.heldMoves.filter((m) => m.key !== key);
      state.heldMoves.push({ key, dx: MOVE_KEYS[key][0], dy: MOVE_KEYS[key][1] });
      tryMove(...MOVE_KEYS[key]);
    }
  } else if (key === 'u') undo();
  else if (key === 'r' && state.mode !== 'title') startLevel(state.level.index);
  else if (key === 'm') handleAction('toggle-mute');
  else if (key === 'escape') {
    if (state.mode === 'playing') state.mode = 'paused';
    else if (state.mode === 'paused') state.mode = 'playing';
    else if (state.mode === 'complete') { startLevel(state.level.index, 'title'); }
  } else if ((key === 'enter' || key === ' ') && state.mode === 'title') {
    handleAction('play');
  } else if (key === 'enter' && state.mode === 'complete') {
    handleAction(state.level.index >= LEVELS.length - 1 ? 'levels' : 'next');
  }
});
addEventListener('keyup', (event) => {
  const key = event.key.toLowerCase();
  state.keys.delete(key);
  state.heldMoves = state.heldMoves.filter((m) => m.key !== key);
});
addEventListener('blur', () => {
  state.keys.clear();
  state.heldMoves = [];
});

// ---- Photo mode and test hooks ------------------------------------------
// ?shot=1&level=N&beam=deg&px=&py=&steps=&time=&oil=&chart=&complete=1
// Places the keeper mid-run in a real, reachable state (the chart fills by
// exploring around the keeper and the start, oil is taken from real flask
// cells) so screenshots are honest renders of the game itself.
function applyPhotoMode() {
  if (!state.photo) return;
  const levelIndex = clamp(Number(params.get('level') || 0), 0, LEVELS.length - 1);
  startLevel(levelIndex, 'playing');
  const px = params.has('px') ? Number(params.get('px')) : state.keeper.x;
  const py = params.has('py') ? Number(params.get('py')) : state.keeper.y;
  state.keeper.x = state.keeper.rx = px;
  state.keeper.y = state.keeper.ry = py;
  state.keeper.face = 1;
  state.keeper.faceBlend = 1;
  state.checkpoint = { x: px, y: py };
  if (params.has('beam')) {
    state.beamAngle = state.beamTarget = Number(params.get('beam')) * Math.PI / 180;
  }
  state.steps = Number(params.get('steps') || 0);
  state.time = Number(params.get('time') || 0);
  const oilWanted = clamp(Number(params.get('oil') || 0), 0, state.level.oils.length);
  state.level.oils.slice(0, oilWanted).forEach((flask) => {
    state.oilsTaken.add(flask.y * state.level.w + flask.x);
  });
  state.oil = oilWanted;
  state.residualMax = state.level.residual + oilWanted * 1.4;
  // Chart what a keeper who walked here would have seen: around the start,
  // along the spine toward the keeper, and around the keeper now.
  const chartRadius = Number(params.get('chart') || 2.6);
  exploreAround(state.level.start.x, state.level.start.y, chartRadius);
  const stepsAlong = Math.max(state.steps, 6);
  for (let i = 0; i <= stepsAlong; i++) {
    const f = i / stepsAlong;
    exploreAround(
      lerp(state.level.start.x, px, f),
      lerp(state.level.start.y, py, f),
      chartRadius * 0.82);
  }
  exploreAround(px, py, chartRadius);
  state.teachFade = params.has('teach') ? 1 : 0;
  // Honest route trail: the spine a keeper walked to get here, so the
  // gold charted line in screenshots is a road actually travelled.
  state.route = [];
  {
    // Breadth-first over cells that can hold weight (stone, or bridge
    // while lit): the shortest honest road from start to keeper.
    const W = state.level.w;
    const prev = new Map([[state.level.start.y * W + state.level.start.x, null]]);
    const queue = [{ ...state.level.start }];
    while (queue.length) {
      const cur = queue.shift();
      if (cur.x === px && cur.y === py) break;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const nx = cur.x + dx;
        const ny = cur.y + dy;
        const key = ny * W + nx;
        if (prev.has(key)) continue;
        const ch = cellAt(state.level, nx, ny);
        if (!SOLID.has(ch) && !BRIDGE.has(ch)) continue;
        prev.set(key, cur);
        queue.push({ x: nx, y: ny });
      }
    }
    let node = { x: px, y: py };
    const path = [];
    while (node) {
      path.push(node);
      node = prev.get(node.y * W + node.x);
    }
    state.route = path.reverse();
  }
  if (params.has('title')) {
    state.mode = 'title';
    state.progress.unlocked = LEVELS.length - 1;
    state.progress.lamps = LEVELS.map((_, i) => (i % 3) + 1);
  }
  if (params.has('urgent')) state.urgent = true;
  clock = Number(params.get('t') || 7.3);
  updateBeam();
  // Residual trails behind the beam, as if it just swept here.
  const sweep = Number(params.get('sweep') || 0) * Math.PI / 180;
  if (sweep !== 0) {
    const saved = state.beamAngle;
    state.beamAngle = saved - sweep;
    updateBeam();
    state.beamAngle = saved;
    updateBeam();
  }
  updateLampPreview();
  if (params.has('complete')) {
    state.mode = 'complete';
    state.completeAge = 2.2;
    let lamps = 1;
    if (state.oil >= state.level.oils.length) lamps++;
    if (state.time <= state.level.par) lamps++;
    state.earnedLamps = lamps;
  }
  state.photoFrozen = true;
}

window.render_game_to_text = () => JSON.stringify({
  title: 'Lanternfall Harbor',
  mode: state.mode,
  level: state.level.index + 1,
  levelName: state.level.name,
  keeper: { x: state.keeper.x, y: state.keeper.y },
  exit: state.level.exit,
  beamDegrees: Math.round(state.beamAngle * 180 / Math.PI),
  litCells: state.lit.size,
  time: Math.round(state.time * 10) / 10,
  steps: state.steps,
  oil: `${state.oil}/${state.level.oils.length}`,
  chartedPercent: Math.round((state.explored.size / (state.level.w * state.level.h)) * 100),
  lamps: state.mode === 'complete' ? state.earnedLamps : state.lampPreview,
  guardians: state.guardians.map((patrol) => {
    const g = guardianAt(patrol, state.time);
    return { x: Math.round(g.x * 10) / 10, y: Math.round(g.y * 10) / 10 };
  }),
  caught: state.caught,
});

window.advanceTime = (ms) => {
  const slices = Math.max(1, Math.round(ms / 16.7));
  for (let i = 0; i < slices; i++) step(ms / 1000 / slices);
  draw();
  return window.render_game_to_text();
};

// Exposed for headless logic tests (not used by the game itself).
window.__lanternfall = { state, startLevel, tryMove, undo, cellWalkable, step, guardianAt, project: (x, y, z) => project(view, x, y, z) };

startLevel(0, 'title');
applyPhotoMode();
requestAnimationFrame(frame);
