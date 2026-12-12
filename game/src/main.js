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
import { clamp, lerp, angleDelta, easeOutCubic } from './prng.js';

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
  keeper: { x: 0, y: 0, rx: 0, ry: 0, face: 1 },
  keeperOnBridge: false,
  keeperSquash: 0,
  moveAnim: 0,
  moveFrom: null,
  moveTo: null,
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
    rx: state.level.start.x, ry: state.level.start.y, face: 1,
  };
  state.checkpoint = { ...state.level.start };
  state.residualMax = state.level.residual;
  state.residual = new Map();
  state.explored = new Set();
  state.oilsTaken = new Set();
  state.oil = 0;
  state.steps = 0;
  state.time = 0;
  state.undoStack = [];
  state.moveAnim = 0;
  state.teachFade = 9;
  state.completeAge = 0;
  state.trauma = 0;
  state.hitStop = 0;
  // Aim the beam at the first bridge east of the keeper.
  const lh = state.level.lighthouse;
  state.beamAngle = state.beamTarget = Math.atan2(
    state.level.start.y - lh.y + 0.6, state.level.start.x - lh.x + 3.2);
  state.beamVel = 0;
  exploreAround(state.keeper.x, state.keeper.y, 3);
  exploreAround(state.level.exit.x, state.level.exit.y, 1.2); // the gate glows: charted from afar
  updateBeam();
  updateLampPreview();
  announce(`${state.level.name}. ${state.level.teach}`);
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
  };
}

function tryMove(dx, dy) {
  if (state.mode !== 'playing' || state.moveAnim > 0) return false;
  const nx = state.keeper.x + dx;
  const ny = state.keeper.y + dy;
  if (dx !== 0) state.keeper.face = dx;
  if (!cellWalkable(nx, ny)) {
    audio.bump();
    state.keeperSquash = -0.08;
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
  state.moveAnim = 1;
  state.keeper.x = nx;
  state.keeper.y = ny;
  state.steps++;
  const ch = cellAt(state.level, nx, ny);
  state.keeperOnBridge = BRIDGE.has(ch);
  audio.step(state.keeperOnBridge);
  if (state.keeperOnBridge) particles.ripple(nx + 0.5, ny + 0.5);
  exploreAround(nx, ny);
  if (ch === 'C' || ch === 'K') state.checkpoint = { x: nx, y: ny };
  const key = ny * state.level.w + nx;
  if ((ch === 'o' || ch === '*') && !state.oilsTaken.has(key)) {
    state.oilsTaken.add(key);
    state.oil++;
    state.residualMax = Math.min(state.residualMax + 1.4, 12);
    audio.oilPickup();
    particles.spawn(nx + 0.5, ny + 0.5, 0.7, { count: 16, color: '#E8B95C', speed: 1.5, life: 0.8, size: 2.6 });
    popups.add(nx + 0.5, ny + 0.5, '+ oil · afterglow grows');
    state.keeperSquash = 0.14;
  }
  updateLampPreview();
  if (ch === 'X') completeLevel();
  return true;
}

function undo() {
  if (state.mode !== 'playing' || state.moveAnim > 0) return;
  const snap = state.undoStack.pop();
  if (!snap) return;
  state.keeper.x = snap.x;
  state.keeper.y = snap.y;
  state.keeper.rx = snap.x;
  state.keeper.ry = snap.y;
  state.steps = snap.steps;
  state.oil = snap.oil;
  state.oilsTaken = new Set(snap.oilsTaken);
  state.residualMax = snap.residualMax;
  state.checkpoint = snap.checkpoint;
  audio.uiClick();
  updateLampPreview();
}

function fallInHarbour() {
  const { x, y } = state.keeper;
  audio.splash();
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
  state.moveAnim = 0;
  state.keeperOnBridge = false;
  exploreAround(state.keeper.x, state.keeper.y);
  updateLampPreview();
  announce('The bridge melted under you. Back to the last lamp, plus five seconds.');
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
  audio.bell();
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
    // The road melting under the keeper.
    const ch = cellAt(state.level, state.keeper.x, state.keeper.y);
    state.keeperOnBridge = BRIDGE.has(ch);
    if (state.keeperOnBridge && state.moveAnim <= 0 && !cellWalkable(state.keeper.x, state.keeper.y)) {
      fallInHarbour();
    }
    updateLampPreview();
  }
  if (state.mode === 'complete') state.completeAge += dt;
  if (state.mode === 'title') {
    // The title screen lives over a slow lighthouse sweep of night one.
    state.beamTarget = 0.55 + Math.sin(clock * 0.16) * 0.75;
  }

  // Keeper movement tween with a soft landing squash.
  if (state.moveAnim > 0) {
    state.moveAnim = Math.max(0, state.moveAnim - dt / 0.15);
    const f = easeOutCubic(1 - state.moveAnim);
    state.keeper.rx = lerp(state.moveFrom.x, state.moveTo.x, f);
    state.keeper.ry = lerp(state.moveFrom.y, state.moveTo.y, f);
    if (state.moveAnim === 0) {
      state.keeper.rx = state.keeper.x;
      state.keeper.ry = state.keeper.y;
      state.keeperSquash = 0.1;
    }
  }
  state.keeperSquash *= Math.pow(0.0018, dt);
  if (Math.abs(state.keeperSquash) < 0.002) state.keeperSquash = 0;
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
    tryMove(...MOVE_KEYS[key]);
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
  state.keys.delete(event.key.toLowerCase());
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
});

window.advanceTime = (ms) => {
  const slices = Math.max(1, Math.round(ms / 16.7));
  for (let i = 0; i < slices; i++) step(ms / 1000 / slices);
  draw();
  return window.render_game_to_text();
};

// Exposed for headless logic tests (not used by the game itself).
window.__lanternfall = { state, startLevel, tryMove, undo, cellWalkable, step, project: (x, y, z) => project(view, x, y, z) };

startLevel(0, 'title');
applyPhotoMode();
requestAnimationFrame(frame);
