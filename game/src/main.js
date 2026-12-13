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

import { LEVELS, parseLevel, parseLevelDef, cellAt, SOLID, BRIDGE } from './levels.js';
import { dailyDef, endlessDef, trialDef, floorForNight } from './generator.js';
import { TOOLS, freshToolBelt, toolByKey, toolById } from './tools.js';
import { decisionPreview } from './decision.js';
import { traceBeam } from './beam.js';
import { makeView, drawWorld, makeDecor, unproject, project } from './render-world.js';
import { drawHud, formatTime } from './hud.js';
import { Particles, Popups, drawRain, drawFinish, drawVignette, JUICE, comfortScale } from './render-fx.js';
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
  // Sanitise every field: a hand-edited or half-written save must never
  // lock the title screen or crash completion. Bad values fall back to
  // fresh-progress defaults, good values survive untouched.
  const num = (v, lo, hi) =>
    (Number.isFinite(v) ? clamp(v, lo, hi) : lo);
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (raw) {
      const data = JSON.parse(raw);
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        const lamps = Array.isArray(data.lamps)
          ? data.lamps.slice(0, LEVELS.length)
              .map((v) => Math.round(num(v, 0, 3)))
          : [];
        const best = {};
        if (data.best && typeof data.best === 'object' && !Array.isArray(data.best)) {
          for (const [k, v] of Object.entries(data.best)) {
            if (Number.isFinite(v) && v >= 0) best[k] = v;
          }
        }
        const daily = {};
        if (data.daily && typeof data.daily === 'object' && !Array.isArray(data.daily)) {
          // Keep the newest ~2 months of daily records; a save that
          // grows forever eventually fails to write at all.
          const entries = Object.entries(data.daily)
            .filter(([k]) => /^\d{4}-\d{2}-\d{2}$/.test(k))
            .sort(([a], [b]) => (a < b ? -1 : 1))
            .slice(-62);
          for (const [k, v] of entries) {
            if (v && typeof v === 'object') {
              daily[k] = { lamps: Math.round(num(v.lamps, 0, 3)),
                time: num(v.time, 0, 86400) };
            }
          }
        }
        const saved = (data.settings && typeof data.settings === 'object' &&
          !Array.isArray(data.settings)) ? data.settings : {};
        return {
          unlocked: Math.round(num(data.unlocked, 0, LEVELS.length - 1)),
          lamps, best, daily,
          endlessBest: Math.round(num(data.endlessBest, 0, 1e9)),
          trialBest: num(data.trialBest, 0, 86400),
          // Comfort choices persist with progress; null means the
          // player never chose, so prefers-reduced-motion decides.
          settings: {
            reduceShake: typeof saved.reduceShake === 'boolean' ? saved.reduceShake : null,
            reduceFlash: typeof saved.reduceFlash === 'boolean' ? saved.reduceFlash : null,
            muted: saved.muted === true,
            volume: Number.isFinite(saved.volume) ? clamp(saved.volume, 0, 1) : 0.8,
          },
        };
      }
    }
  } catch { /* private mode: play without saving */ }
  return { unlocked: 0, lamps: [], best: {}, daily: {}, endlessBest: 0, trialBest: 0,
    settings: { reduceShake: null, reduceFlash: null, muted: false, volume: 0.8 } };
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
  wardenTime: 0,        // patrol clock; the Gull Decoy freezes it
  caught: 0,            // times marched back by a warden
  falls: 0,             // times the road melted under the keeper
  // Run modes: 'nights' (the 36), 'daily', 'endless', 'trial'.
  runMode: 'nights',
  dailyDate: '',
  endlessDepth: 1,
  endlessScore: 0,
  endlessSeed: '',
  trialStage: 1,
  trialTotal: 0,
  trialSeed: '',
  // Tool belt (tools.js): counts plus seconds left on timed effects.
  tools: freshToolBelt(),
  toolFx: { prism: 0, bell: 0, wedge: 0, decoy: 0, boots: 0 },
  anchor: null,         // dropped anchor checkpoint {x, y}
  toolFlash: null,      // {id, age} HUD feedback when a tool fires
  transitionAge: 9,     // seconds since this harbour faded in
  portalCooldown: 0,    // seconds before a portal ring can fire again
  titlePage: 0,         // floor page on the title screen (0-11)
  decision: null,       // shortest-road preview from the keeper's cell
  decisionCell: '',
  catchGrace: 0,        // seconds of grace after a catch / splash
  pauseAge: 0,          // seconds the pause panel has been up (enter ease)
  undoStack: [],
  fogBlobs: [],
  teachFade: 0,
  completeAge: 0,
  earnedLamps: 0,
  lampPreview: 1,
  trauma: 0,
  hitStop: 0,
  flash: 0,
  hurtFlash: 0,         // edge vignette after a catch / splash (decays, never strobes)
  hoverId: null,
  focusId: null,        // keyboard-focused HUD zone (Tab cycles hitZones)
  hitZones: [],
  progress: loadProgress(),
  settings: { reduceShake: false, reduceFlash: false, muted: false, volume: 0.8 },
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
state.titlePage = floorForNight(state.progress.unlocked + 1).index;

// Comfort settings: a saved choice wins; otherwise the operating
// system's prefers-reduced-motion sets shake/flash reduction, and a
// later OS change is followed until the player chooses by hand.
const reducedMotionQuery = typeof matchMedia === 'function'
  ? matchMedia('(prefers-reduced-motion: reduce)') : null;
const comfortChosen = { shake: false, flash: false };
{
  const saved = state.progress.settings || {};
  comfortChosen.shake = saved.reduceShake != null;
  comfortChosen.flash = saved.reduceFlash != null;
  const osReduced = !!(reducedMotionQuery && reducedMotionQuery.matches);
  state.settings = {
    reduceShake: saved.reduceShake != null ? saved.reduceShake : osReduced,
    reduceFlash: saved.reduceFlash != null ? saved.reduceFlash : osReduced,
    muted: !!saved.muted,
    volume: Number.isFinite(saved.volume) ? saved.volume : 0.8,
  };
}
function syncComfort() {
  const c = comfortScale(state.settings);
  particles.countScale = c.particles;
  popups.motionScale = c.popupMotion;
  audio.setMuted(state.settings.muted);
  audio.setVolume(state.settings.volume);
  // Until the player chooses by hand, shake/flash stay null in the
  // save so prefers-reduced-motion keeps deciding on each load —
  // otherwise the first completion would freeze the OS-derived
  // values in as if they were a deliberate choice.
  state.progress.settings = {
    ...state.settings,
    reduceShake: comfortChosen.shake ? state.settings.reduceShake : null,
    reduceFlash: comfortChosen.flash ? state.settings.reduceFlash : null,
  };
}
syncComfort();
if (reducedMotionQuery && reducedMotionQuery.addEventListener) {
  reducedMotionQuery.addEventListener('change', (event) => {
    // Each comfort field follows the OS until chosen by hand,
    // independently: picking shake must not freeze flash.
    if (!comfortChosen.shake) state.settings.reduceShake = event.matches;
    if (!comfortChosen.flash) state.settings.reduceFlash = event.matches;
    syncComfort();
  });
}

// Layered feedback by tier (see the verbs table in render-fx.js):
// every call fires its layers on the same frame the event happens.
function juiceBurst(x, y, z, tier, opts = {}) {
  particles.spawn(x, y, z, { count: JUICE[tier].particles, ...opts });
}
function juiceImpact(tier) {
  const c = comfortScale(state.settings);
  state.trauma = Math.min(1, state.trauma + JUICE[tier].trauma * c.shake);
  state.hitStop = JUICE[tier].hitStop * c.hitStop;
  if (JUICE[tier].flash) state.flash = JUICE[tier].flash * c.flash;
}

let view = makeView(1280, 720, state.level);
let clock = 0;

function resize() {
  const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
  canvas.style.width = `${innerWidth}px`;
  canvas.style.height = `${innerHeight}px`;
  // Safe-area insets from CSS env() (notch / home bar); zero on
  // ordinary desktop windows, so the layout there is unchanged.
  let safe = null;
  try {
    const style = getComputedStyle(document.documentElement);
    const px = (name) => parseFloat(style.getPropertyValue(name)) || 0;
    safe = { l: px('--safe-l'), r: px('--safe-r'), t: px('--safe-t'), b: px('--safe-b') };
  } catch { safe = null; }
  view = makeView(innerWidth, innerHeight, state.level, safe);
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
  state.fogBlobs = state.toolFx.bell > 0 ? [] : fogBlobsAt(clock);
  const jitter = state.level.storm && !state.photo
    ? Math.sin(clock * 7.3) * 0.006 + Math.sin(clock * 13.1) * 0.004
    : 0;
  const beamOpts = { fogImmune: state.toolFx.bell > 0 };
  const { lit, segments } = traceBeam(state.level, state.beamAngle + jitter, state.fogBlobs, beamOpts);
  if (state.toolFx.prism > 0) {
    // Prism Shard: a second cone forked +32 degrees off the main beam.
    const fork = traceBeam(state.level, state.beamAngle + jitter + 0.56, state.fogBlobs, beamOpts);
    for (const [key, energy] of fork.lit) {
      if (energy > (lit.get(key) || 0)) lit.set(key, energy);
    }
    segments.push(...fork.segments);
  }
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
  if (ch === 'G') return state.toolFx.wedge > 0; // Tide Wedge holds it
  return (state.residual.get(key) || 0) > 0;
}

function todayStr() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function weekSeed() {
  const d = new Date();
  const jan1 = new Date(d.getFullYear(), 0, 1);
  const week = Math.ceil(((d - jan1) / 86400000 + jan1.getDay() + 1) / 7);
  return `${d.getFullYear()}-W${week}`;
}

function startLevel(index, mode = 'playing') {
  state.runMode = 'nights';
  beginLevel(parseLevel(clamp(index, 0, LEVELS.length - 1)), mode);
}

function startDaily(dateStr = todayStr()) {
  state.runMode = 'daily';
  state.dailyDate = dateStr;
  beginLevel(parseLevelDef(dailyDef(dateStr), 0), 'playing');
}

function startEndless(depth = 1, score = 0, seed = null) {
  state.runMode = 'endless';
  state.endlessDepth = Math.max(1, Math.floor(Number.isFinite(depth) ? depth : 1));
  state.endlessScore = Math.max(0, Math.floor(Number.isFinite(score) ? score : 0));
  depth = state.endlessDepth;
  state.endlessSeed = seed || `run-${Date.now().toString(36)}`;
  beginLevel(parseLevelDef(endlessDef(state.endlessSeed, depth), depth - 1), 'playing');
}

function startTrial(stage = 1, total = 0, seed = null) {
  state.runMode = 'trial';
  state.trialStage = clamp(Math.floor(Number.isFinite(stage) ? stage : 1), 1, 3);
  state.trialTotal = Math.max(0, Number.isFinite(total) ? total : 0);
  stage = state.trialStage;
  state.trialSeed = seed || weekSeed();
  beginLevel(parseLevelDef(trialDef(state.trialSeed, stage), stage - 1), 'playing');
}

// Restart / replay whatever harbour is on screen, in its own mode.
function restartCurrent() {
  if (state.runMode === 'daily') startDaily(state.dailyDate);
  else if (state.runMode === 'endless') {
    startEndless(state.endlessDepth, state.endlessScore - state.lastEndlessGain, state.endlessSeed);
  } else if (state.runMode === 'trial') {
    startTrial(state.trialStage,
      state.trialTotal - (state.trialCounted ? state.time : 0), state.trialSeed);
  } else startLevel(state.level.index);
}

function updateDecision() {
  state.decision = decisionPreview(
    state.level, state.keeper, Math.max(0, state.level.oils.length - state.oil));
  state.decisionCell = `${state.keeper.x},${state.keeper.y},${state.oil}`;
}

function beginLevel(level, mode = 'playing') {
  // A direction held through the previous harbour must not walk the
  // keeper in this one before a fresh press.
  state.heldMoves = [];
  state.keys.clear();
  state.mouse.down = false;
  state.pauseAge = 0;
  state.level = level;
  state.decor = makeDecor(state.level);
  state.mode = mode;
  state.keeper = {
    x: state.level.start.x, y: state.level.start.y,
    rx: state.level.start.x, ry: state.level.start.y, face: 1, faceBlend: 1,
  };
  resetKeeperAnim();
  state.checkpoint = { ...state.level.start };
  state.route = [{ ...state.level.start }];
  state.guardians = guardiansForLevel(state.level.index, state.level);
  state.caught = 0;
  state.falls = 0;
  state.wardenTime = 0;
  state.tools = freshToolBelt();
  state.toolFx = { prism: 0, bell: 0, wedge: 0, decoy: 0, boots: 0 };
  state.anchor = null;
  state.toolFlash = null;
  state.lastEndlessGain = 0;
  state.trialCounted = false;
  state.transitionAge = 0;
  state.portalCooldown = 0;
  state.catchGrace = 0;
  state.hurtFlash = 0;
  state.focusId = null;
  state.hoverId = null;
  state.residualMax = state.level.residual;
  state.residual = new Map();
  state.explored = new Set();
  state.oilsTaken = new Set();
  state.oil = 0;
  state.steps = 0;
  state.time = 0;
  state.undoStack = [];
  state.teachFade = 8; // seconds the teach banner stays up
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
  updateDecision();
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
    tools: { ...state.tools },
    toolFx: { ...state.toolFx },
    explored: [...state.explored],
    residual: new Map(state.residual),
    anchor: state.anchor ? { ...state.anchor } : null,
    portalCooldown: state.portalCooldown,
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
    juiceBurst(state.keeper.x + 0.5 + dx * 0.4, state.keeper.y + 0.5 + dy * 0.4,
      0.25, 'tiny', { color: '#9FB4B2', speed: 0.6, life: 0.35, size: 1.5 });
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
  state.moveDur = (chained ? MOVE_DUR_CHAIN : MOVE_DUR_REST) *
    (state.toolFx.boots > 0 ? 0.62 : 1) *
    (cellAt(state.level, state.keeper.x, state.keeper.y) === 'I' ? 0.72 : 1);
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
  // Completion waits for arrival (arriveKeeper): the stride onto the
  // gate is part of the run, and its time counts.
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
  if (cellAt(state.level, state.keeper.x, state.keeper.y) === 'X' &&
      state.mode === 'playing') {
    completeLevel();
    return false;
  }
  // Portal rings: arriving on one twin sends you to the other, with a
  // cooldown so the far ring does not bounce you straight back.
  const here = cellAt(state.level, state.keeper.x, state.keeper.y);
  if ((here === 'T' || here === 'U') && state.portalCooldown > 0) {
    popups.add(state.keeper.x + 0.5, state.keeper.y + 0.5,
      'the ring is recharging', '#DCC8FF');
  }
  if ((here === 'T' || here === 'U') && state.portalCooldown <= 0 &&
      state.level.portals && state.level.portals.T && state.level.portals.U) {
    const dest = here === 'T' ? state.level.portals.U : state.level.portals.T;
    // Big tier, both ends: burst + twin rings at departure and
    // arrival, a stretch squash, lantern swing and a whoosh — the
    // jump reads even with shake reduced and colour ignored.
    juiceBurst(state.keeper.x + 0.5, state.keeper.y + 0.5, 0.9, 'big',
      { color: '#C9A8FF', speed: 2.0, life: 0.8, size: 2.6 });
    particles.ring(state.keeper.x + 0.5, state.keeper.y + 0.5,
      { color: '#DCC8FF', radius: 34 });
    particles.ring(state.keeper.x + 0.5, state.keeper.y + 0.5,
      { color: '#C9A8FF', radius: 46, delay: 0.09, life: 0.65 });
    state.keeper.x = dest.x;
    state.keeper.y = dest.y;
    state.keeper.rx = dest.x;
    state.keeper.ry = dest.y;
    state.route.push({ x: dest.x, y: dest.y });
    state.portalCooldown = 1.4;
    state.keeperOnBridge = false;
    // Fresh press required on the far pad: a direction held through
    // the jump (or buffered) must not walk the keeper off blind —
    // the held-retry path would otherwise do exactly that.
    state.heldMoves = [];
    state.bufferedMove = null;
    exploreAround(dest.x, dest.y);
    juiceBurst(dest.x + 0.5, dest.y + 0.5, 0.9, 'big',
      { color: '#C9A8FF', speed: 2.0, life: 0.8, size: 2.6 });
    particles.ring(dest.x + 0.5, dest.y + 0.5,
      { color: '#DCC8FF', radius: 34 });
    particles.ring(dest.x + 0.5, dest.y + 0.5,
      { color: '#C9A8FF', radius: 46, delay: 0.09, life: 0.65 });
    state.keeperSquashVel += 0.55;
    state.lanternVel += 1.4;
    state.trauma = Math.min(1, state.trauma +
      0.14 * comfortScale(state.settings).shake);
    popups.add(dest.x + 0.5, dest.y + 0.5, 'through the violet ring', '#DCC8FF');
    audio.portal();
    announce('Through the violet portal ring to its twin across the harbour.');
    return true; // teleported: caller stops the chain here
  }
  if (!fx || !fx.oil) return false;
  // Small tier per flask (burst + ring + popup + squash + chime a
  // semitone higher each time); the last flask is big: twin rings,
  // a second delayed wave, and words that say the set is complete.
  const lastFlask = state.oil >= state.level.oils.length;
  audio.oilPickup(state.oil - 1);
  juiceBurst(fx.x + 0.5, fx.y + 0.5, 0.7, lastFlask ? 'big' : 'small',
    { color: '#E8B95C', speed: 1.5, life: 0.8, size: 2.6 });
  particles.ring(fx.x + 0.5, fx.y + 0.5, { color: '#F6E7A8', radius: 30 });
  if (lastFlask) {
    particles.ring(fx.x + 0.5, fx.y + 0.5,
      { color: '#E8B95C', radius: 44, delay: 0.1, life: 0.65 });
    juiceBurst(fx.x + 0.5, fx.y + 0.5, 1.0, 'small',
      { color: '#FFF2C0', speed: 1.9, life: 0.9, size: 2.4, delay: 0.12 });
    announce('Every oil flask gathered. The lamp for oil is yours if you finish.');
  }
  popups.add(fx.x + 0.5, fx.y + 0.5,
    lastFlask ? 'all oil gathered · afterglow grows' : '+ oil · afterglow grows');
  state.keeperSquashVel += lastFlask ? 0.7 : 0.5;
  state.lanternVel += 0.5;
  return false;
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
    const teleported = arriveKeeper();
    if (state.mode !== 'playing') { state.bufferedMove = null; break; }
    if (teleported) {
      // Arriving through a ring needs a fresh press: a held or buffered
      // direction must not walk the keeper off the far pad blind.
      state.bufferedMove = null;
      break;
    }
    if (state.pendingUndo) {
      state.pendingUndo = false;
      undo();
      break;
    }
    // Ice slick: the slide outranks steering — straight on until the
    // next cell cannot hold you.
    if (cellAt(state.level, state.keeper.x, state.keeper.y) === 'I') {
      const dir = state.moveDir;
      if (cellWalkable(state.keeper.x + dir.x, state.keeper.y + dir.y)) {
        state.bufferedMove = null;
        if (!tryMove(dir.x, dir.y, true)) break;
        continue;
      }
      popups.add(state.keeper.x + 0.5, state.keeper.y + 0.5,
        'the ice lets go', '#BFE8F2');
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
  if (snap.tools) state.tools = { ...snap.tools };
  if (snap.toolFx) state.toolFx = { ...snap.toolFx };
  if (snap.explored) state.explored = new Set(snap.explored);
  if (snap.residual) state.residual = new Map(snap.residual);
  state.anchor = snap.anchor || null;
  state.portalCooldown = snap.portalCooldown || 0;
  if (snap.routeLength) state.route.length = snap.routeLength;
  audio.uiClick();
  updateLampPreview();
}

function fallInHarbour() {
  state.falls++;
  const { x, y } = state.keeper;
  audio.splash();
  audio.fail();
  particles.spawn(x + 0.5, y + 0.5, 0.3, { count: 34, color: '#BFD8D4', speed: 2.1, life: 0.9, size: 2.8 });
  particles.ripple(x + 0.5, y + 0.5);
  popups.add(x + 0.5, y + 0.5, 'the road melted · +5s', '#FFC4A3');
  particles.ring(x + 0.5, y + 0.5, { color: '#BFD8D4', radius: 40, life: 0.7 });
  state.time += 5;
  juiceImpact('big');
  state.hurtFlash = 0.85;
  state.keeper.x = state.checkpoint.x;
  state.keeper.y = state.checkpoint.y;
  state.keeper.rx = state.checkpoint.x;
  state.keeper.ry = state.checkpoint.y;
  resetKeeperAnim();
  state.catchGrace = 3;
  state.undoStack = []; // the +5s price cannot be undone away
  state.heldMoves = [];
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
  popups.add(x + 0.5, y + 0.5, 'caught by the warden · +5s', '#FFC4A3');
  particles.ring(x + 0.5, y + 0.5, { color: '#FF9A6B', radius: 40, life: 0.7 });
  state.time += 5;
  state.caught++;
  juiceImpact('big');
  state.hurtFlash = 0.85;
  state.keeper.x = state.checkpoint.x;
  state.keeper.y = state.checkpoint.y;
  state.keeper.rx = state.checkpoint.x;
  state.keeper.ry = state.checkpoint.y;
  resetKeeperAnim();
  state.catchGrace = 3;
  state.undoStack = []; // the +5s price cannot be undone away
  state.heldMoves = [];
  state.route.push({ ...state.checkpoint });
  state.keeperSquashVel -= 0.6;
  state.lanternVel += 1.2;
  state.keeperOnBridge = false;
  exploreAround(state.keeper.x, state.keeper.y);
  updateLampPreview();
  announce('Caught by the warden. Back to the last lamp, plus five seconds. Time the gap in his patrol.');
}

// Fire one tool from the belt (keys 1-8 or clicking its HUD slot).
// Returns true when the tool actually fired and a charge was spent.
function useTool(id) {
  if (state.mode !== 'playing') return false;
  const tool = toolById(id);
  if (!tool || (state.tools[id] || 0) <= 0) {
    if (tool) popups.add(state.keeper.x + 0.5, state.keeper.y + 0.5,
      `${tool.name.toLowerCase()} spent`, '#BFD8D4');
    return false;
  }
  const kx = state.keeper.x;
  const ky = state.keeper.y;
  const announceTool = (text) => {
    popups.add(kx + 0.5, ky + 0.5, text);
    announce(text);
  };
  const refuse = (text) => {
    popups.add(kx + 0.5, ky + 0.5, text, '#BFD8D4');
    return false;
  };
  // A charge is only spent when the tool can actually do its work:
  // no decoy without wardens, no wedge without gates, no re-firing a
  // timed effect that is already burning, no oil past the cap.
  if (['prism', 'bell', 'wedge', 'decoy', 'boots'].includes(id) &&
      state.toolFx[id] > 0) return refuse(`${tool.name.toLowerCase()} already burning`);
  if (id === 'decoy' && !state.guardians.length) return refuse('no wardens to fool');
  if (id === 'wedge' && !state.level.cells.includes('G')) return refuse('no tide gates here');
  if (id === 'bell' && !state.level.drift && !state.level.cells.includes('F')) {
    return refuse('no fog to ring away');
  }
  if (id === 'oil' && state.residualMax >= 12) return refuse('afterglow already full');
  if (id === 'flare' && state.explored.size >= state.level.w * state.level.h) {
    return refuse('harbour already charted');
  }
  if (id === 'anchor') {
    if (state.moveAnim > 0) return refuse('anchor when you land');
    const here = cellAt(state.level, kx, ky);
    if (here === 'T' || here === 'U') return refuse('anchor needs stone, not a ring');
    if (here === 'X') return refuse('anchor needs stone, not the gate');
    if (!SOLID.has(here)) return refuse('anchor needs stone');
    if (state.anchor && state.anchor.x === kx && state.anchor.y === ky) {
      return refuse('anchor already here');
    }
    state.anchor = { x: kx, y: ky };
    state.checkpoint = { x: kx, y: ky };
    announceTool('anchor dropped · checkpoint here');
    audio.bell();
  } else if (id === 'prism') {
    state.toolFx.prism = tool.seconds;
    announceTool('prism shard · beam forked');
    audio.prismShimmer();
  } else if (id === 'oil') {
    state.residualMax = Math.min(state.residualMax + 2.5, 12);
    announceTool('oil draught · afterglow +2.5s');
    audio.oilPickup();
  } else if (id === 'bell') {
    state.toolFx.bell = tool.seconds;
    announceTool('fog bell · the fog lets go');
    audio.bell();
    audio.foghorn();
  } else if (id === 'wedge') {
    state.toolFx.wedge = tool.seconds;
    announceTool('tide wedge · gates held open');
    audio.gateOpen();
  } else if (id === 'decoy') {
    state.toolFx.decoy = tool.seconds;
    announceTool('gull decoy · wardens stare');
    audio.alarm();
  } else if (id === 'flare') {
    exploreAround(kx, ky, 6);
    exploreAround(state.level.exit.x, state.level.exit.y, 2.4);
    announceTool('chart flare · harbour charted');
    audio.mirrorChime();
  } else if (id === 'boots') {
    state.toolFx.boots = tool.seconds;
    announceTool('swift boots · walk faster');
    audio.crystallise();
  }
  state.tools[id]--;
  state.toolFlash = { id, age: 0 };
  juiceBurst(kx + 0.5, ky + 0.5, 0.9, 'small',
    { color: '#F6E7A8', speed: 1.7, life: 0.7, size: 2.4 });
  particles.ring(kx + 0.5, ky + 0.5, { color: '#F6E7A8', radius: 28 });
  updateBeam();
  return true;
}

function completeLevel() {
  state.mode = 'complete';
  state.completeAge = 0;
  let lamps = 1;
  if (state.oil >= state.level.oils.length) lamps++;
  if (state.time <= state.level.par) lamps++;
  state.earnedLamps = lamps;
  const i = state.level.index;
  const chartedPct = Math.round((state.explored.size / (state.level.w * state.level.h)) * 100);
  if (state.runMode === 'nights') {
    state.progress.lamps[i] = Math.max(state.progress.lamps[i] || 0, lamps);
    state.progress.unlocked = Math.max(state.progress.unlocked, Math.min(i + 1, LEVELS.length - 1));
    const prevBest = state.progress.best[i];
    if (!prevBest || state.time < prevBest) state.progress.best[i] = Math.round(state.time * 10) / 10;
  } else if (state.runMode === 'daily') {
    const prev = state.progress.daily[state.dailyDate];
    if (!prev || lamps > prev.lamps || (lamps === prev.lamps && state.time < prev.time)) {
      state.progress.daily[state.dailyDate] =
        { lamps, time: Math.round(state.time * 10) / 10 };
    }
  } else if (state.runMode === 'endless') {
    // Depth, oil, chart and speed build the score; falls and wardens tax it.
    const gain = Math.max(120, 600 + state.endlessDepth * 60 + state.oil * 120 +
      chartedPct * 4 + Math.max(0, Math.round(state.level.par - state.time)) * 2 -
      state.falls * 150 - state.caught * 150);
    state.lastEndlessGain = gain;
    state.endlessScore += gain;
    state.progress.endlessBest = Math.max(state.progress.endlessBest, state.endlessScore);
  } else if (state.runMode === 'trial') {
    state.trialTotal += state.time;
    state.trialCounted = true;
    if (state.trialStage >= 3 &&
        (!state.progress.trialBest || state.trialTotal < state.progress.trialBest)) {
      state.progress.trialBest = Math.round(state.trialTotal * 10) / 10;
    }
  }
  saveProgress();
  audio.setTension(false);
  state.urgent = false;
  audio.victory(lamps, state.runMode === 'nights' && i >= LEVELS.length - 1);
  // Huge tier: capped flash, a breath of hit-stop, staggered rings
  // and a delayed second wave over the gate — layered, not louder.
  juiceImpact('huge');
  const exit = state.level.exit;
  juiceBurst(exit.x + 0.5, exit.y + 0.5, 1.6, 'huge',
    { color: '#F6E7A8', speed: 2.6, life: 1.5, size: 3 });
  juiceBurst(exit.x + 0.5, exit.y + 0.5, 1.2, 'big',
    { color: '#E2543C', speed: 2.0, life: 1.3, size: 2.6 });
  juiceBurst(exit.x + 0.5, exit.y + 0.5, 1.9, 'big',
    { color: '#FFF2C0', speed: 2.2, life: 1.4, size: 2.6, delay: 0.22 });
  for (let ringI = 0; ringI < 3; ringI++) {
    particles.ring(exit.x + 0.5, exit.y + 0.5, {
      color: ringI === 1 ? '#FF9A6B' : '#F6E7A8',
      radius: 38 + ringI * 18, delay: ringI * 0.14, life: 0.8,
    });
  }
  state.focusId = (state.runMode === 'daily' ||
    (state.runMode === 'trial' && state.trialStage >= 3) ||
    (state.runMode === 'nights' && i >= LEVELS.length - 1)) ? 'levels' : 'next';
  announce(`${state.level.name} complete in ${formatTime(state.time)}, ${state.steps} steps, ${lamps} lamps.`);
}

// One fixed simulation step. advanceTime() drives this directly for tests;
// the animation loop feeds it real frame time in small slices.
function step(dt) {
  if (state.mode === 'paused') {
    // Paused means paused: no residual decay, no beam drift, no stride
    // finishing, no warden creep. Only the panel's enter ease runs —
    // and shake/flash decay, so pausing mid-impact does not freeze
    // the world at a shaken offset behind the panel.
    state.pauseAge += dt;
    state.trauma = Math.max(0, state.trauma - dt * 2.4);
    state.flash = Math.max(0, state.flash - dt * 2.4);
    state.hurtFlash = Math.max(0, state.hurtFlash - dt * 2.4);
    state.hitStop = 0;
    return;
  }
  clock += dt;
  state.transitionAge += dt;
  if (state.toolFlash) {
    state.toolFlash.age += dt;
    if (state.toolFlash.age > 0.9) state.toolFlash = null;
  }
  if (state.hitStop > 0) {
    state.hitStop -= dt;
    particles.update(dt * 0.25);
    return;
  }
  if (state.mode === 'playing') {
    if (state.decisionCell !== `${state.keeper.x},${state.keeper.y},${state.oil}`) {
      updateDecision();
    }
    for (const id of Object.keys(state.toolFx)) {
      state.toolFx[id] = Math.max(0, state.toolFx[id] - dt);
    }
    if (state.toolFx.decoy <= 0) state.wardenTime += dt;
    state.portalCooldown = Math.max(0, state.portalCooldown - dt);
  }
  state.crystalliseCooldown = Math.max(0, state.crystalliseCooldown - dt);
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
    state.teachFade = Math.max(0, state.teachFade - dt);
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
        && state.guardians.some((patrol) => guardianCatches(patrol, state.wardenTime, state.keeper))) {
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
  state.hurtFlash = Math.max(0, state.hurtFlash - dt * 1.6);
  particles.update(dt);
  popups.update(dt);
  audio.update(dt);
}

function draw() {
  const dpr = view.dpr || 1;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.imageSmoothingEnabled = true;
  if ('imageSmoothingQuality' in ctx) ctx.imageSmoothingQuality = 'high';
  // Trauma-squared camera shake: moves the camera, never the
  // simulation, and never the HUD (drawn after the restore below).
  // Reduced shake means no shake, not a quarter of it.
  const shakeAmp = comfortScale(state.settings).shake;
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
  if (state.hurtFlash > 0) {
    // Catch/splash edge: a vermilion frame that decays once. With
    // flash reduced it becomes a steady thin border — the event is
    // still marked, without a luminance swing.
    const reduced = state.settings.reduceFlash;
    if (reduced) {
      ctx.strokeStyle = `rgba(226,84,60,${0.55 * state.hurtFlash})`;
      ctx.lineWidth = Math.max(2, 3 * (view.scale || 1));
      ctx.strokeRect(2, 2, view.w - 4, view.h - 4);
    } else {
      const g = ctx.createRadialGradient(view.w / 2, view.h / 2,
        Math.min(view.w, view.h) * 0.38, view.w / 2, view.h / 2,
        Math.max(view.w, view.h) * 0.72);
      g.addColorStop(0, 'rgba(140,30,16,0)');
      g.addColorStop(1, `rgba(140,30,16,${0.34 * state.hurtFlash})`);
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, view.w, view.h);
    }
  }
  drawVignette(ctx, view, state.settings.reduceFlash);
  drawHud(ctx, state, view, clock);
  drawFinish(ctx, view, state.settings.reduceFlash);
  // Harbour transition: fog banks sweep off the water in layers while
  // a thin gold horizon line opens — a wipe with depth, not a flat fade.
  if (state.transitionAge < 0.85 && !state.photo) {
    const age = state.transitionAge;
    const f = 1 - age / 0.85;
    const ease = 1 - Math.pow(1 - age / 0.85, 3);
    ctx.fillStyle = `rgba(6,18,30,${(f * f * 0.78).toFixed(3)})`;
    ctx.fillRect(0, 0, view.w, view.h);
    for (let i = 0; i < 7; i++) {
      const bandY = view.h * (0.08 + i * 0.14);
      const drift = (ease * (0.55 + i * 0.09) + i * 0.13) % 1.35;
      const bx = view.w * (drift - 0.18);
      const bw = view.w * (0.34 + (i % 3) * 0.10);
      const bh = view.h * (0.055 + (i % 2) * 0.025);
      const g = ctx.createRadialGradient(bx, bandY, 4, bx, bandY, bw);
      g.addColorStop(0, `rgba(196,218,216,${(0.30 * f).toFixed(3)})`);
      g.addColorStop(1, 'rgba(196,218,216,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(bx, bandY, bw, bh, 0, 0, 6.283); ctx.fill();
    }
    const lineW = view.w * 0.72 * ease;
    ctx.strokeStyle = `rgba(232,185,92,${(0.75 * f).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, 1.6 * (view.scale || 1));
    ctx.beginPath();
    ctx.moveTo(view.w / 2 - lineW / 2, view.h * 0.40);
    ctx.lineTo(view.w / 2 + lineW / 2, view.h * 0.40);
    ctx.stroke();
  }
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
  else if (id === 'daily') startDaily();
  else if (id === 'endless') startEndless(1, 0);
  else if (id === 'trial') startTrial(1, 0);
  else if (id.startsWith('page-')) {
    state.titlePage = clamp(Number(id.slice(5)) || 0, 0, 11);
  }
  else if (id.startsWith('tool-')) useTool(id.slice(5));
  else if (id.startsWith('level-')) startLevel(Number(id.slice(6)));
  else if (id === 'pause' && state.mode === 'playing') {
    state.mode = 'paused'; state.pauseAge = 0; state.focusId = 'resume';
  }
  else if (id === 'resume') { state.mode = 'playing'; state.focusId = null; }
  else if (id === 'restart' || id === 'replay') restartCurrent();
  else if (id === 'levels') {
    state.titlePage = floorForNight(state.level.index + 1).index;
    startLevel(state.level.index, 'title');
    state.focusId = 'play';
  }
  else if (id === 'next') {
    if (state.runMode === 'daily' ||
        (state.runMode === 'trial' && state.trialStage >= 3) ||
        (state.runMode === 'nights' && state.level.index >= LEVELS.length - 1)) {
      state.titlePage = floorForNight(state.level.index + 1).index;
      startLevel(state.level.index, 'title');
      state.focusId = 'play';
    } else if (state.runMode === 'endless') {
      startEndless(state.endlessDepth + 1, state.endlessScore, state.endlessSeed);
    } else if (state.runMode === 'trial' && state.trialStage < 3) {
      startTrial(state.trialStage + 1, state.trialTotal, state.trialSeed);
    } else startLevel(Math.min(state.level.index + 1, LEVELS.length - 1));
  }
  else if (id === 'toggle-shake') {
    state.settings.reduceShake = !state.settings.reduceShake;
    comfortChosen.shake = true;
    syncComfort(); saveProgress();
    announce(`Screen shake ${state.settings.reduceShake ? 'reduced' : 'on'}.`);
  } else if (id === 'toggle-flash') {
    state.settings.reduceFlash = !state.settings.reduceFlash;
    comfortChosen.flash = true;
    syncComfort(); saveProgress();
    announce(`Flash effects ${state.settings.reduceFlash ? 'reduced' : 'on'}.`);
  } else if (id === 'toggle-mute') {
    // One comfort button cycles volume, then off, then back —
    // keyboard +/- does the same in finer steps, M mutes outright.
    if (state.settings.muted) {
      state.settings.muted = false;
      state.settings.volume = 0.8;
    } else if (state.settings.volume > 0.65) state.settings.volume = 0.45;
    else if (state.settings.volume > 0.3) state.settings.volume = 0.2;
    else state.settings.muted = true;
    syncComfort(); saveProgress();
    announce(state.settings.muted ? 'Sound off.'
      : `Sound at ${Math.round(state.settings.volume * 100)} percent.`);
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
      state.focusId = zone.id;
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
  // OS key-repeat must not re-fire one-shot actions: holding M used
  // to flip mute at repeat rate, holding Enter skipped nights, a
  // held tool key re-spent its charge when the effect expired.
  // Movement, beam keys, Tab and volume keep their repeat.
  if (event.repeat && !MOVE_KEYS[key] &&
      !['q', 'e', 'tab', '+', '=', '-', '_'].includes(key)) return;
  if (key === 'q' || key === 'e') state.keys.add(key);
  if (key === 'tab') {
    // Keyboard focus cycles the same hit zones the mouse uses;
    // Enter/Space activates the focused zone (ring drawn in hud.js).
    event.preventDefault();
    const ids = [...new Set(state.hitZones.map((z) => z.id))];
    if (ids.length) {
      const at = ids.indexOf(state.focusId);
      const stepDir = event.shiftKey ? -1 : 1;
      state.focusId = ids[(at + stepDir + ids.length) % ids.length];
      audio.uiClick();
    }
    return;
  }
  if ((key === 'enter' || key === ' ') && state.focusId &&
      state.hitZones.some((z) => z.id === state.focusId) &&
      !(state.mode === 'playing' && key === ' ' && !state.focusId.startsWith('tool-'))) {
    event.preventDefault();
    handleAction(state.focusId);
    return;
  }
  if (key === '+' || key === '=' || key === '-' || key === '_') {
    const delta = (key === '+' || key === '=') ? 0.1 : -0.1;
    state.settings.volume = clamp(
      Math.round((state.settings.volume + delta) * 10) / 10, 0, 1);
    state.settings.muted = state.settings.volume <= 0;
    syncComfort(); saveProgress();
    announce(state.settings.muted ? 'Sound off.'
      : `Sound at ${Math.round(state.settings.volume * 100)} percent.`);
    return;
  }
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
  } else if (toolByKey(key) && state.mode === 'playing') useTool(toolByKey(key).id);
  else if (key === 'u') undo();
  else if (key === 'r' && state.mode !== 'title') restartCurrent();
  else if (key === 'm') {
    state.settings.muted = !state.settings.muted;
    if (!state.settings.muted && state.settings.volume <= 0) {
      state.settings.volume = 0.8; // unmuting into silence helps no one
    }
    syncComfort(); saveProgress();
    announce(state.settings.muted ? 'Sound off.' : 'Sound on.');
  }
  else if (key === 'p') {
    if (state.mode === 'playing') {
      state.mode = 'paused'; state.pauseAge = 0; state.focusId = 'resume';
    } else if (state.mode === 'paused') { state.mode = 'playing'; state.focusId = null; }
  }
  else if (key === 'escape') {
    if (state.mode === 'playing') {
      state.mode = 'paused'; state.pauseAge = 0; state.focusId = 'resume';
    } else if (state.mode === 'paused') { state.mode = 'playing'; state.focusId = null; }
    else if (state.mode === 'complete') {
      state.titlePage = floorForNight(state.level.index + 1).index;
      startLevel(state.level.index, 'title'); state.focusId = 'play';
    }
  } else if (state.mode === 'title' && (key === 'arrowleft' || key === 'arrowright')) {
    state.titlePage = clamp(state.titlePage + (key === 'arrowright' ? 1 : -1), 0, 11);
    audio.uiClick();
  } else if ((key === 'enter' || key === ' ') && state.mode === 'title') {
    handleAction('play');
  } else if (key === 'enter' && state.mode === 'complete') {
    const last = (state.runMode === 'nights' && state.level.index >= LEVELS.length - 1) ||
      (state.runMode === 'trial' && state.trialStage >= 3) || state.runMode === 'daily';
    handleAction(last ? 'levels' : 'next');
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
  state.mouse.down = false;
  state.hoverId = null;
});

// ---- Photo mode and test hooks ------------------------------------------
// ?shot=1&level=N&beam=deg&px=&py=&steps=&time=&oil=&chart=&complete=1
// Places the keeper mid-run in a real, reachable state (the chart fills by
// exploring around the keeper and the start, oil is taken from real flask
// cells) so screenshots are honest renders of the game itself.
function applyPhotoMode() {
  if (!state.photo) return;
  const levelIndex = clamp(Number(params.get('level') || 0), 0, LEVELS.length - 1);
  const photoMode = params.get('mode');
  if (photoMode === 'daily') startDaily(params.get('date') || todayStr());
  else if (photoMode === 'endless') {
    startEndless(Number(params.get('depth') || 3), Number(params.get('score') || 0), 'photo');
  } else if (photoMode === 'trial') {
    startTrial(Number(params.get('stage') || 2), Number(params.get('total') || 0), 'photo');
  } else startLevel(levelIndex, 'playing');
  state.transitionAge = 9;
  const px = params.has('px')
    ? clamp(Math.round(Number(params.get('px')) || 0), 0, state.level.w - 1)
    : state.keeper.x;
  const py = params.has('py')
    ? clamp(Math.round(Number(params.get('py')) || 0), 0, state.level.h - 1)
    : state.keeper.y;
  state.keeper.x = state.keeper.rx = px;
  state.keeper.y = state.keeper.ry = py;
  state.keeper.face = 1;
  state.keeper.faceBlend = 1;
  state.checkpoint = { x: px, y: py };
  if (params.has('beam')) {
    const beamDeg = Number(params.get('beam'));
    if (Number.isFinite(beamDeg)) state.beamAngle = state.beamTarget = beamDeg * Math.PI / 180;
  }
  const numParam = (name, fallback = 0) => {
    const v = Number(params.get(name));
    return Number.isFinite(v) ? v : fallback;
  };
  state.steps = Math.max(0, Math.floor(numParam('steps')));
  state.time = Math.max(0, numParam('time'));
  state.wardenTime = state.time;
  for (const id of Object.keys(state.toolFx)) {
    if (params.has(id)) state.toolFx[id] = Math.max(0, numParam(id));
  }
  if (params.has('anchor')) {
    const ax = params.has('anchorx') ? clamp(Math.round(numParam('anchorx', px)), 0, state.level.w - 1) : px;
    const ay = params.has('anchory') ? clamp(Math.round(numParam('anchory', py)), 0, state.level.h - 1) : py;
    state.anchor = { x: ax, y: ay };
    state.checkpoint = { x: ax, y: ay };
  }
  const oilWanted = clamp(Number(params.get('oil') || 0), 0, state.level.oils.length);
  state.level.oils.slice(0, oilWanted).forEach((flask) => {
    state.oilsTaken.add(flask.y * state.level.w + flask.x);
  });
  state.oil = oilWanted;
  state.residualMax = state.level.residual + oilWanted * 1.4;
  // Chart what a keeper who walked here would have seen: around the start,
  // along the spine toward the keeper, and around the keeper now.
  const chartRadius = clamp(numParam('chart', 2.6), 0, 12);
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
    state.titlePage = clamp(Number(params.get('page') || 0), 0, 11);
    state.progress.unlocked = LEVELS.length - 1;
    state.progress.lamps = LEVELS.map((_, i) => (i % 3) + 1);
  }
  if (params.has('urgent')) state.urgent = true;
  clock = numParam('t', 7.3);
  updateBeam();
  // Residual trails behind the beam, as if it just swept here.
  const sweep = numParam('sweep') * Math.PI / 180;
  if (sweep !== 0) {
    const saved = state.beamAngle;
    state.beamAngle = saved - sweep;
    updateBeam();
    state.beamAngle = saved;
    updateBeam();
  }
  updateLampPreview();
  updateDecision(); // price the road from where the keeper stands
  if (params.has('complete')) {
    state.mode = 'complete';
    state.completeAge = 2.2;
    let lamps = 1;
    if (state.oil >= state.level.oils.length) lamps++;
    if (state.time <= state.level.par) lamps++;
    state.earnedLamps = lamps;
  }
  state.focusId = null;
  state.photoFrozen = true;
}

window.render_game_to_text = () => JSON.stringify({
  title: 'Lanternfall Harbor',
  mode: state.mode,
  runMode: state.runMode,
  nights: LEVELS.length,
  titlePage: state.titlePage,
  portals: state.level.portals || {},
  decision: state.decision
    ? { steps: state.decision.steps, portalSaves: state.decision.portalSaves,
        options: state.decision.options } : null,
  tools: { ...state.tools },
  toolFx: { ...state.toolFx },
  endless: state.runMode === 'endless'
    ? { depth: state.endlessDepth, score: state.endlessScore } : null,
  trial: state.runMode === 'trial'
    ? { stage: state.trialStage, total: Math.round((state.trialTotal + (state.trialCounted ? 0 : state.time)) * 10) / 10 } : null,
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
    const g = guardianAt(patrol, state.wardenTime);
    return { x: Math.round(g.x * 10) / 10, y: Math.round(g.y * 10) / 10 };
  }),
  caught: state.caught,
  comfort: { ...state.settings },
});

window.advanceTime = (ms) => {
  const slices = Math.max(1, Math.round(ms / 16.7));
  for (let i = 0; i < slices; i++) step(ms / 1000 / slices);
  draw();
  return window.render_game_to_text();
};

// Exposed for headless logic tests (not used by the game itself).
window.__lanternfall = {
  state, startLevel, startDaily, startEndless, startTrial, useTool,
  tryMove, undo, cellWalkable, step, draw, guardianAt, LEVELS, TOOLS, activate: handleAction,
  comfortScale, JUICE,
  project: (x, y, z) => project(view, x, y, z),
};

startLevel(0, 'title');
state.focusId = 'play';
applyPhotoMode();
requestAnimationFrame(frame);
