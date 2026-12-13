// HUD and overlays for Lanternfall Harbor: the keeper's log (timer, steps,
// oil), the harbour chart that fills in as you explore, level plates, and
// the title / pause / dawn-rating screens. Drawn on the same canvas as the
// world so screenshots show the real interface, and every clickable region
// is registered in state.hitZones for the input handler.

import { PAL, mix } from './render-world.js';
import { cellAt, LEVELS } from './levels.js';
import { TOOLS } from './tools.js';
import { PALETTE_NAMES, FLOORS, floorForNight } from './generator.js';
import { clamp } from './prng.js';
import { guardianAt } from './guardian.js';

// HUD label colour: brighter than the world's fog tint so small labels
// keep >=4.5:1 contrast on the panel even over the brightest beam
// (panel is 92% opaque; measured worst case ~7:1 for this colour).
export const HUD_LABEL = '#9DBDB9';
export const HUD_DIM = '#8FB3B0'; // spent/locked text: dimmer, still >=4.5:1

// Shrink-to-fit: set the font, then step it down until the text fits
// its box instead of spilling over the panel edge.
function fitFont(ctx, text, maxWidth, size, weight = '700', style = '') {
  let px = size;
  ctx.font = `${style}${weight} ${px}px Georgia, serif`;
  // Floor scales with the requested size: a fixed 9px floor made
  // portrait/small windows overflow their panels instead of fitting.
  while (px > size * 0.5 && ctx.measureText(text).width > maxWidth) {
    px -= 0.5;
    ctx.font = `${style}${weight} ${px}px Georgia, serif`;
  }
  return px;
}

export function formatTime(seconds) {
  // Round to tenths first so 59.96 reads 1:00.0, never 0:60.0.
  const total = Math.max(0, Math.round((Number.isFinite(seconds) ? seconds : 0) * 10) / 10);
  const m = Math.floor(total / 60);
  const sec = total - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}

// Eased display numbers: stat-brick values glide to their true value
// (ease-out, ~0.5s) with a small scale pop on change, instead of
// snapping. Photo mode and first sight snap, so screenshots and the
// opening frame always show the real numbers.
const easedNumbers = new Map();
export function easedNumber(key, target, t, snap = false) {
  const prev = easedNumbers.get(key);
  // A level change resets steps/chart/exit: snap those instead of
  // gliding down from the previous harbour's numbers. Score gains are
  // the one large jump that should count up.
  const snapJump = key === 'brick-SCORE' ? 4000 : 30;
  if (!prev || snap || t < prev.t || Math.abs(target - prev.value) > snapJump) {
    easedNumbers.set(key, { value: target, target, t, pop: 0 });
    return { value: target, pop: 0 };
  }
  const dt = Math.min(Math.max(t - prev.t, 0), 0.1);
  const changed = target !== prev.target;
  const k = 1 - Math.exp(-7 * dt);
  let value = prev.value + (target - prev.value) * k;
  if (Math.abs(target - value) < 0.02) value = target;
  const pop = changed ? 1 : Math.max(0, prev.pop - dt * 3.2);
  easedNumbers.set(key, { value, target, t, pop });
  return { value, pop };
}

function panel(ctx, x, y, w, h, s) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 14 * s;
  ctx.shadowOffsetY = 4 * s;
  ctx.fillStyle = 'rgba(10,26,40,0.92)';
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10 * s);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = 'rgba(232,185,92,0.55)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10 * s);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(239,230,207,0.16)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.roundRect(x + 4 * s, y + 4 * s, w - 8 * s, h - 8 * s, 7 * s);
  ctx.stroke();
}

function lampIcon(ctx, x, y, r, lit, s) {
  if (lit) {
    const g = ctx.createRadialGradient(x, y, 1, x, y, r * 2.6);
    g.addColorStop(0, 'rgba(246,231,168,0.55)');
    g.addColorStop(1, 'rgba(246,231,168,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r * 2.6, y - r * 2.6, r * 5.2, r * 5.2);
  }
  ctx.fillStyle = lit ? PAL.lamp : 'rgba(127,167,166,0.35)';
  ctx.beginPath();
  ctx.ellipse(x, y, r * 0.72, r, 0, 0, 6.283);
  ctx.fill();
  ctx.strokeStyle = lit ? PAL.lampDeep : 'rgba(127,167,166,0.6)';
  ctx.lineWidth = 1.4 * s;
  ctx.stroke();
  if (lit) { // flame teardrop inside the glass
    ctx.fillStyle = '#FFF3C4';
    ctx.beginPath();
    ctx.moveTo(x, y - r * 0.62);
    ctx.quadraticCurveTo(x + r * 0.34, y - r * 0.05, x + r * 0.2, y + r * 0.34);
    ctx.quadraticCurveTo(x, y + r * 0.52, x - r * 0.2, y + r * 0.34);
    ctx.quadraticCurveTo(x - r * 0.34, y - r * 0.05, x, y - r * 0.62);
    ctx.fill();
  }
  ctx.strokeStyle = '#22364A';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath(); ctx.arc(x, y - r * 1.32, r * 0.42, Math.PI, 0); ctx.stroke();
  ctx.fillStyle = '#22364A';
  ctx.fillRect(x - r * 0.8, y - r * 1.35, r * 1.6, r * 0.4);
  ctx.fillRect(x - r * 0.8, y + r * 0.95, r * 1.6, r * 0.35);
}

function wrapText(ctx, text, x, y, maxWidth, lineHeight, maxLines = 3) {
  const words = text.split(' ');
  let line = '';
  let lines = 0;
  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      if (lines === maxLines - 1) {
        // Last allowed line and words remain: say so with an ellipsis
        // instead of silently swallowing the rest of the sentence.
        let last = line;
        while (last.length > 4 &&
            ctx.measureText(`${last}…`).width > maxWidth) last = last.slice(0, -1);
        ctx.fillText(`${last}…`, x, y + lines * lineHeight);
        return maxLines;
      }
      ctx.fillText(line, x, y + lines * lineHeight);
      lines++;
      line = word;
    } else {
      line = trial;
    }
  }
  if (line && lines < maxLines) {
    ctx.fillText(line, x, y + lines * lineHeight);
    lines++;
  }
  return lines;
}

// How many wrapped lines a text needs at the current font (for panels
// that size themselves to their teach text instead of truncating it).
function wrapLineCount(ctx, text, maxWidth) {
  let lines = 1;
  let line = '';
  for (const word of text.split(' ')) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) { lines++; line = word; }
    else line = trial;
  }
  return lines;
}

// Level plate: name and its one-line character only. Floor/night
// live in the console's big numbers, par under TIME, and the mode
// (daily date / depth / leg) is already the generated sub-line —
// repeating any of them here was pure label weight.
function drawLevelPlate(ctx, state, view) {
  const s = view.scale;
  const x = 18 * s;
  const y = 16 * s;
  const w = 262 * s;
  const h = 36 * s;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = PAL.paper;
  // No subtitle line: at thumbnail size it was unreadable noise under
  // the one word that matters, the night's name.
  fitFont(ctx, state.level.name, w - 28 * s,
    (state.level.name.length > 18 ? 22 : 25) * s);
  ctx.fillText(state.level.name, x + 16 * s, y + 25 * s);
}

// Objective banner, top centre: the whole game in one readable line.
// No progress bar and no mode numbers under it — charted % lives on
// the harbour chart, score/depth/total in the console big numbers.
function drawObjective(ctx, state, view, t = 0) {
  const s = view.scale;
  const w = 432 * s;
  const h = 33 * s;
  const x = view.w / 2 - w / 2;
  const y = 14 * s;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.paper;
  const warden = (state.guardians || []).length > 0;
  const objective = warden
    ? 'Light the road \u2192 dodge WARDEN \u2192 EXIT'
    : 'Light the road \u2192 reach EXIT';
  fitFont(ctx, objective, w - 36 * s, 19 * s);
  ctx.fillText(objective, view.w / 2, y + 22 * s);
  void t;
}

// The keeper's console: ONE slim band along the bottom instead of
// three stacked rows (decision bar + tool belt + stat bricks used to
// claim a quarter of the frame). Left: the big numbers a thumbnail
// reads — TIME, EXIT (hero), OIL, FLOOR/NIGHT — as columns in a
// single panel, no per-stat boxes. Right: the decision line on top,
// the eight tools as two rows of compact chips below; a tool's full
// name and blurb appear in a tooltip on hover / keyboard focus, so
// secondary text costs no permanent pixels. Urgency pulses the TIME
// column (label gains LAST LIGHT, border thickens — never colour
// alone). A pause chip sits at the decision line's right end so
// touch players can pause without a keyboard.
const TOOL_SHORT = {
  anchor: 'ANCHOR', prism: 'PRISM', oil: 'OIL', bell: 'BELL',
  wedge: 'WEDGE', decoy: 'DECOY', flare: 'FLARE', boots: 'BOOTS',
};
export const CONSOLE_H = 56; // design units, above the scale strip

// One drawn glyph per tool, so the belt reads by shape before text:
// anchor, prism, oil flask, bell, wedge, gull, flare, boot. Strokes
// only, sized to sit in the chip's left column at any scale.
function drawToolIcon(ctx, id, x, y, s, colour) {
  ctx.save();
  ctx.strokeStyle = colour;
  ctx.fillStyle = colour;
  ctx.lineWidth = 1.6 * s;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  const u = s; // design unit
  if (id === 'anchor') {
    ctx.beginPath(); ctx.arc(x, y - 6 * u, 2.6 * u, 0, 6.283); ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x, y - 3.4 * u); ctx.lineTo(x, y + 7 * u);
    ctx.moveTo(x - 4.5 * u, y - 0.5 * u); ctx.lineTo(x + 4.5 * u, y - 0.5 * u);
    ctx.moveTo(x - 6.5 * u, y + 2.5 * u);
    ctx.quadraticCurveTo(x - 6 * u, y + 7.5 * u, x, y + 7.5 * u);
    ctx.quadraticCurveTo(x + 6 * u, y + 7.5 * u, x + 6.5 * u, y + 2.5 * u);
    ctx.stroke();
    for (const f of [-1, 1]) { // fluke arrowheads
      ctx.beginPath();
      ctx.moveTo(x + f * 6.5 * u, y + 0.8 * u);
      ctx.lineTo(x + f * 6.5 * u, y + 4.2 * u);
      ctx.lineTo(x + f * 3.8 * u, y + 3.2 * u);
      ctx.closePath(); ctx.fill();
    }
  } else if (id === 'prism') {
    ctx.beginPath();
    ctx.moveTo(x - 1 * u, y - 7 * u);
    ctx.lineTo(x + 5.5 * u, y + 5.5 * u);
    ctx.lineTo(x - 7.5 * u, y + 5.5 * u);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath(); // beam in, forked beam out
    ctx.moveTo(x - 9 * u, y - 3 * u); ctx.lineTo(x - 3.6 * u, y - 1 * u);
    ctx.moveTo(x + 2.4 * u, y - 1.6 * u); ctx.lineTo(x + 9 * u, y - 5.5 * u);
    ctx.moveTo(x + 3.4 * u, y + 1.4 * u); ctx.lineTo(x + 9.5 * u, y + 2.5 * u);
    ctx.stroke();
  } else if (id === 'oil') {
    ctx.beginPath(); // flask: neck, shoulders, round belly
    ctx.moveTo(x - 2.2 * u, y - 8 * u); ctx.lineTo(x + 2.2 * u, y - 8 * u);
    ctx.moveTo(x - 2.2 * u, y - 8 * u); ctx.lineTo(x - 2.2 * u, y - 4 * u);
    ctx.quadraticCurveTo(x - 6.5 * u, y - 1 * u, x - 6.5 * u, y + 2.5 * u);
    ctx.quadraticCurveTo(x - 6.5 * u, y + 8 * u, x, y + 8 * u);
    ctx.quadraticCurveTo(x + 6.5 * u, y + 8 * u, x + 6.5 * u, y + 2.5 * u);
    ctx.quadraticCurveTo(x + 6.5 * u, y - 1 * u, x + 2.2 * u, y - 4 * u);
    ctx.lineTo(x + 2.2 * u, y - 8 * u);
    ctx.stroke();
    ctx.beginPath(); // droplet of oil inside
    ctx.moveTo(x, y - 0.5 * u);
    ctx.quadraticCurveTo(x + 2.8 * u, y + 2.6 * u, x + 2.4 * u, y + 4.6 * u);
    ctx.quadraticCurveTo(x, y + 6.4 * u, x - 2.4 * u, y + 4.6 * u);
    ctx.quadraticCurveTo(x - 2.8 * u, y + 2.6 * u, x, y - 0.5 * u);
    ctx.fill();
  } else if (id === 'bell') {
    ctx.beginPath();
    ctx.arc(x, y - 6.8 * u, 1.8 * u, 0, 6.283); ctx.stroke();
    ctx.beginPath(); // dome and flared skirt
    ctx.moveTo(x - 5.5 * u, y + 4.5 * u);
    ctx.quadraticCurveTo(x - 5.5 * u, y - 4.5 * u, x, y - 5 * u);
    ctx.quadraticCurveTo(x + 5.5 * u, y - 4.5 * u, x + 5.5 * u, y + 4.5 * u);
    ctx.lineTo(x + 7 * u, y + 6.5 * u); ctx.lineTo(x - 7 * u, y + 6.5 * u);
    ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.arc(x, y + 8.6 * u, 1.7 * u, 0, 6.283); ctx.fill();
    for (const f of [-1, 1]) { // sound arcs
      ctx.beginPath();
      ctx.arc(x + f * 6.5 * u, y - 1 * u, 3.4 * u,
        f < 0 ? 2.2 : -0.9, f < 0 ? 4.1 : 0.9);
      ctx.stroke();
    }
  } else if (id === 'wedge') {
    ctx.beginPath(); // gate posts held apart
    ctx.moveTo(x - 7.5 * u, y - 8 * u); ctx.lineTo(x - 7.5 * u, y + 8 * u);
    ctx.moveTo(x + 7.5 * u, y - 8 * u); ctx.lineTo(x + 7.5 * u, y + 8 * u);
    ctx.stroke();
    ctx.beginPath(); // the wedge itself, point first
    ctx.moveTo(x - 5 * u, y - 4.5 * u);
    ctx.lineTo(x + 5.5 * u, y);
    ctx.lineTo(x - 5 * u, y + 4.5 * u);
    ctx.closePath(); ctx.fill();
  } else if (id === 'decoy') {
    ctx.beginPath(); // gull body
    ctx.ellipse(x - 1 * u, y + 2.5 * u, 6.5 * u, 3.6 * u, -0.25, 0, 6.283);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 5.5 * u, y - 2 * u, 2.7 * u, 0, 6.283); ctx.stroke();
    ctx.beginPath(); // beak
    ctx.moveTo(x + 8 * u, y - 2.4 * u); ctx.lineTo(x + 11 * u, y - 1.2 * u);
    ctx.lineTo(x + 8 * u, y - 0.6 * u); ctx.closePath(); ctx.fill();
    ctx.beginPath(); // raised wing
    ctx.moveTo(x - 4 * u, y + 1 * u);
    ctx.quadraticCurveTo(x - 6 * u, y - 6.5 * u, x - 10.5 * u, y - 8 * u);
    ctx.quadraticCurveTo(x - 4.5 * u, y - 4 * u, x + 1 * u, y - 0.5 * u);
    ctx.stroke();
    ctx.beginPath(); ctx.arc(x + 6 * u, y - 2.6 * u, 0.9 * u, 0, 6.283); ctx.fill();
  } else if (id === 'flare') {
    ctx.beginPath(); ctx.arc(x, y, 3 * u, 0, 6.283); ctx.fill();
    ctx.beginPath();
    for (let i = 0; i < 8; i++) {
      const a = i / 8 * 6.283;
      const r0 = 4.6 * u;
      const r1 = (i % 2 ? 7 : 9) * u;
      ctx.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
      ctx.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
    }
    ctx.stroke();
  } else if (id === 'boots') {
    ctx.beginPath(); // boot: shin, foot, toe
    ctx.moveTo(x - 2 * u, y - 8 * u);
    ctx.lineTo(x + 3 * u, y - 8 * u);
    ctx.lineTo(x + 3 * u, y + 1.5 * u);
    ctx.quadraticCurveTo(x + 8.5 * u, y + 3 * u, x + 8.5 * u, y + 6 * u);
    ctx.lineTo(x - 2 * u, y + 6 * u);
    ctx.closePath(); ctx.fill();
    ctx.beginPath(); // sole and speed lines
    ctx.moveTo(x - 3 * u, y + 8.2 * u); ctx.lineTo(x + 9 * u, y + 8.2 * u);
    ctx.moveTo(x - 9.5 * u, y - 3 * u); ctx.lineTo(x - 5 * u, y - 3 * u);
    ctx.moveTo(x - 10.5 * u, y + 1 * u); ctx.lineTo(x - 5 * u, y + 1 * u);
    ctx.stroke();
  }
  ctx.restore();
}

function chartGeometry(view) {
  const s = view.scale;
  const cell = Math.min(6.4, 128 / 20) * s;
  const w = 20 * cell + 24 * s;
  const h = 13 * cell + 34 * s;
  return { cell, w, h, x: view.w - w - 14 * s, y: view.h - h - 20 * s };
}

function drawConsole(ctx, state, view, t = 0) {
  const s = view.scale;
  const chart = chartGeometry(view);
  const x = 14 * s;
  const w = chart.x - x - 10 * s;
  const h = CONSOLE_H * s;
  const y = view.h - 14 * s - 6 * s - h;
  panel(ctx, x, y, w, h, s);
  const urgent = state.urgent && state.mode === 'playing';
  const pulse = urgent ? 0.5 + 0.5 * Math.sin(t * 9) : 0;
  void floorForNight; // floor/night live on the title + scale strip
  const exitSteps = state.decision && state.decision.steps >= 0
    ? state.decision.steps : null;
  // Captions survive only where they carry a number found nowhere
  // else: par under TIME, night under FLOOR. 'walked', 'flasks',
  // 'steps to gate' merely restated their labels, so they are gone
  // and the columns narrow — the freed width goes to tool chips.
  const timeCol = ['TIME', formatTime(state.time),
    urgent ? '#FF9A6B' : state.time > state.level.par ? '#E8A37C' : PAL.paper,
    urgent ? 'LAST LIGHT!' : `par ${formatTime(state.level.par)}`, null, 88];
  const oilCol = ['OIL', `${state.oil} / ${state.level.oils.length}`, PAL.lamp,
    '', state.oil, 58, (v) => `${Math.round(v)} / ${state.level.oils.length}`];
  const exitCol = ['EXIT', exitSteps != null ? `${exitSteps}` : '—', '#9ADCF2',
    '', exitSteps, 62];
  const cols = state.runMode === 'endless'
    ? [timeCol,
       ['SCORE', `${state.endlessScore}`, PAL.lamp, '', state.endlessScore, 100],
       ['DEPTH', `${state.endlessDepth}`, PAL.paper, '', state.endlessDepth, 64],
       exitCol, oilCol]
    : state.runMode === 'trial'
      ? [timeCol,
         ['TOTAL', formatTime(state.trialTotal + (state.trialCounted ? 0 : state.time)),
          PAL.lamp, '', null, 104],
         ['LEG', `${state.trialStage} / 3`, PAL.paper, '', null, 56],
         exitCol, oilCol]
      : [timeCol, exitCol, oilCol];
  let cx = x + 16 * s;
  cols.forEach(([label, value, colour, caption, numeric, colW, format], i) => {
    if (i > 0) {
      ctx.strokeStyle = 'rgba(232,185,92,0.22)';
      ctx.lineWidth = 1.1 * s;
      ctx.beginPath();
      ctx.moveTo(cx - 7 * s, y + 12 * s);
      ctx.lineTo(cx - 7 * s, y + h - 12 * s);
      ctx.stroke();
    }
    if (label === 'TIME' && urgent) {
      ctx.strokeStyle = `rgba(255,154,107,${0.55 + pulse * 0.45})`;
      ctx.lineWidth = (2 + pulse * 2) * s;
      ctx.beginPath();
      ctx.roundRect(cx - 6 * s, y + 6 * s, (colW - 2) * s, h - 12 * s, 8 * s);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    const hero = label === 'EXIT';
    ctx.fillStyle = hero ? '#9ADCF2' : 'rgba(190,205,200,0.62)';
    ctx.font = `700 ${(hero ? 12 : 10) * s}px Georgia, serif`;
    ctx.fillText(label, cx, y + 16 * s);
    let shown = value;
    let pop = 0;
    if (numeric != null) {
      const eased = easedNumber(`brick-${label}`, numeric, t, state.photo);
      pop = state.settings && (state.settings.reduceShake || state.settings.reduceFlash)
        ? 0 : eased.pop;
      shown = format ? format(eased.value) : `${Math.round(eased.value)}`;
    }
    ctx.fillStyle = colour;
    const numSize = hero ? 38 : 21;
    ctx.font = `700 ${numSize * s * (1 + pop * 0.14)}px Georgia, serif`;
    ctx.fillText(shown, cx, y + (hero ? 48 : 41) * s);
    if (caption) {
      ctx.fillStyle = caption === 'LAST LIGHT!' ? '#FF9A6B' : HUD_DIM;
      ctx.font = `600 ${10 * s}px Georgia, serif`;
      ctx.fillText(caption, cx, y + 53 * s);
    }
    cx += colW * s;
  });
  // Right block: decision line, then the tool chips.
  const rx = cx + 8 * s;
  const rw = x + w - rx - 14 * s;
  ctx.strokeStyle = 'rgba(232,185,92,0.22)';
  ctx.lineWidth = 1.1 * s;
  ctx.beginPath();
  ctx.moveTo(rx - 8 * s, y + 12 * s);
  ctx.lineTo(rx - 8 * s, y + h - 12 * s);
  ctx.stroke();
  const d = state.decision;
  if (d) {
    // The decision itself, nothing else: EXIT steps and OIL already
    // stand as big numbers to the left, so the line prices the
    // junction directions and the portal saving only.
    const best = d.options[0];
    const opts = d.options.map((o, i) =>
      `${o.label} ${o.steps}${i > 0 && best ? ` (+${o.steps - best.steps})` : ''}${o.viaPortal ? ' via PORTAL' : o.viaIce ? ' via ICE' : ''}`).join('  ·  ');
    const parts = [];
    if (d.steps === 0) parts.push('AT THE GATE');
    else if (opts) parts.push(`${best.label} \u2192 EXIT ${best.steps}${d.options[1] ? ` \u00b7 ${d.options[1].label} ${d.options[1].steps} (+${d.options[1].steps-best.steps})` : ''}`);
    else if (d.steps < 0) parts.push('NO ROAD — TURN THE BEAM');
    if (d.portalSaves > 0) parts.push(`PORTAL \u2212${d.portalSaves}`);
    const verdict = parts.join('   \u00b7   ');
    ctx.textAlign = 'left';
    fitFont(ctx, verdict, rw - 102 * s, 20 * s);
    const vw = Math.min(rw - 78 * s, ctx.measureText(verdict).width + 26 * s);
    const vg = ctx.createLinearGradient(rx, y + 2 * s, rx, y + 22 * s);
    vg.addColorStop(0, '#FFE3A1'); vg.addColorStop(1, '#E8B95C');
    ctx.fillStyle = vg;
    ctx.beginPath(); ctx.roundRect(rx - 4 * s, y + 3 * s, vw, 22 * s, 11 * s); ctx.fill();
    ctx.strokeStyle = 'rgba(122,90,32,0.9)'; ctx.lineWidth = 1.2 * s; ctx.stroke();
    ctx.fillStyle = '#1C2E3E';
    ctx.fillText(verdict, rx + 9 * s, y + 19 * s);
  }
  // Pause chip (touch has no Escape key).
  const pauseW = 66 * s;
  const pauseX = x + w - 14 * s - pauseW;
  const pauseHover = state.hoverId === 'pause';
  ctx.fillStyle = pauseHover ? 'rgba(58,92,104,0.95)' : 'rgba(28,52,70,0.94)';
  ctx.beginPath();
  ctx.roundRect(pauseX, y + 5 * s, pauseW, 18 * s, 6 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,185,92,0.6)';
  ctx.lineWidth = 1.3 * s;
  ctx.stroke();
  ctx.fillStyle = PAL.paper;
  ctx.fillRect(pauseX + 10 * s, y + 9 * s, 3.4 * s, 10 * s);
  ctx.fillRect(pauseX + 16.5 * s, y + 9 * s, 3.4 * s, 10 * s);
  ctx.font = `700 ${11 * s}px Georgia, serif`;
  ctx.fillText('PAUSE', pauseX + 25 * s, y + 18 * s);
  if (state.mode === 'playing') {
    state.hitZones.push({ id: 'pause', x: pauseX, y: y + 5 * s, w: pauseW, h: 18 * s });
  }
  // Tool chips: two rows of four. Each chip now teaches itself —
  // drawn icon, short name and count on the top line, what the tool
  // actually does (with its duration) on the line under — so the
  // belt needs no hover to be understood. The console keeps its
  // height: the decision line and chips simply pack tighter.
  const chipGap = 4 * s;
  const chipW = (rw - chipGap * 7) / 8;
  const chipH = 22 * s;
  const anyActive = TOOLS.some((x) => state.toolFx && (state.toolFx[x.id] || 0) > 0);
  TOOLS.forEach((tool, i) => {
    const chipX = rx + i * (chipW + chipGap);
    const chipY = y + 29 * s;
    const count = state.tools ? (state.tools[tool.id] || 0) : 0;
    const active = state.toolFx ? (state.toolFx[tool.id] || 0) : 0;
    const flash = state.toolFlash && state.toolFlash.id === tool.id
      ? Math.max(0, 1 - state.toolFlash.age / 0.9) : 0;
    const quiet = anyActive && active <= 0; // one tool burning: the rest step back
    const hover = state.hoverId === `tool-${tool.id}` ||
      state.focusId === `tool-${tool.id}`;
    // Subtraction: resting tools have no box at all — icon, name and
    // count float dim on the panel; only hover/active earns a plate.
    if (hover || active > 0) {
      ctx.fillStyle = hover ? 'rgba(58,92,104,0.95)' : 'rgba(18,42,60,0.62)';
      ctx.beginPath();
      ctx.roundRect(chipX, chipY, chipW, chipH, 6 * s);
      ctx.fill();
    }
    if (active > 0 || flash > 0) {
      ctx.fillStyle = `rgba(232,185,92,${0.18 + flash * 0.4})`;
      ctx.beginPath();
      ctx.roundRect(chipX + 1.5 * s, chipY + 1.5 * s, chipW - 3 * s, chipH - 3 * s, 5 * s);
      ctx.fill();
    }
    if (active > 0 || hover) {
      ctx.strokeStyle = active > 0 ? PAL.lamp : 'rgba(232,185,92,0.7)';
      ctx.lineWidth = 1.2 * s;
      ctx.beginPath();
      ctx.roundRect(chipX, chipY, chipW, chipH, 6 * s);
      ctx.stroke();
    }
    if (active > 0 && tool.seconds > 0) {
      // Remaining-time bar rides the chip's top edge, clear of the
      // effect line at its foot.
      ctx.fillStyle = PAL.lampDeep;
      ctx.beginPath();
      ctx.roundRect(chipX + 3 * s, chipY + 1.6 * s,
        (chipW - 6 * s) * Math.min(1, active / tool.seconds), 2.4 * s, 1.2 * s);
      ctx.fill();
    }
    const dim = count <= 0 && active <= 0;
    // Spent is a word; active is a countdown plus a burning triangle.
    const status = active > 0 ? `${active.toFixed(1)}s`
      : dim ? 'spent' : `x${count}`;
    drawToolIcon(ctx, tool.id, chipX + 17 * s, chipY + chipH / 2, s * 0.88,
      dim || quiet ? HUD_DIM : active > 0 ? PAL.lamp : PAL.lampDeep);
    ctx.textAlign = 'left';
    ctx.fillStyle = dim ? HUD_DIM : HUD_LABEL;
    ctx.font = `700 ${9 * s}px Georgia, serif`;
    ctx.fillText(tool.key, chipX + 3 * s, chipY + 14.5 * s);
    ctx.fillStyle = dim || quiet ? HUD_DIM : active > 0 || hover ? PAL.paper : 'rgba(233,228,212,0.55)';
    // Active chip shows icon + countdown only; name + timer collided.
    if (active <= 0) {
      fitFont(ctx, TOOL_SHORT[tool.id], chipW - 58 * s, 11 * s);
      ctx.fillText(TOOL_SHORT[tool.id], chipX + 28 * s, chipY + 15 * s);
    }
    ctx.textAlign = 'right';
    ctx.fillStyle = dim ? HUD_DIM : active > 0 || hover ? PAL.lamp : 'rgba(232,185,92,0.72)';
    ctx.font = `700 ${12 * s}px Georgia, serif`;
    ctx.fillText(status, chipX + chipW - (active > 0 ? 16 : 5) * s, chipY + 15 * s);
    if (active > 0) {
      ctx.fillStyle = PAL.lamp;
      ctx.beginPath();
      ctx.moveTo(chipX + chipW - 12 * s, chipY + 3.5 * s);
      ctx.lineTo(chipX + chipW - 4.5 * s, chipY + 7.5 * s);
      ctx.lineTo(chipX + chipW - 12 * s, chipY + 11.5 * s);
      ctx.closePath(); ctx.fill();
    }
    // No effect subline: at thumbnail size it was noise. The blurb
    // lives in the hover/focus tooltip and the pause glossary.
    ctx.textAlign = 'left';
    if (state.mode === 'playing') {
      state.hitZones.push({ id: `tool-${tool.id}`, x: chipX, y: chipY, w: chipW, h: chipH });
    }
    if (hover && state.mode === 'playing') {
      // Tooltip above the console: full name, what it does, charges.
      const tipW = 252 * s;
      const tipX = clamp(chipX + chipW / 2 - tipW / 2, 14 * s, view.w - tipW - 14 * s);
      const tipY = y - 46 * s;
      panel(ctx, tipX, tipY, tipW, 40 * s, s);
      ctx.fillStyle = PAL.paper;
      ctx.font = `700 ${13 * s}px Georgia, serif`;
      ctx.fillText(`${tool.key} · ${tool.name}`, tipX + 12 * s, tipY + 17 * s);
      ctx.fillStyle = 'rgba(220,232,228,0.95)';
      ctx.font = `italic ${12 * s}px Georgia, serif`;
      ctx.fillText(active > 0 ? `${tool.blurb} · ${active.toFixed(1)}s left`
        : dim ? `${tool.blurb} · spent` : `${tool.blurb} · x${count} left`,
        tipX + 12 * s, tipY + 33 * s);
    }
  });
}

// Scale strip along the very bottom of every screen: the size of the
// game in true numbers, always on screen.
function drawScaleStrip(ctx, state, view) {
  const s = view.scale;
  const h = 14 * s;
  ctx.fillStyle = 'rgba(6,16,28,0.92)';
  ctx.fillRect(0, view.h - h, view.w, h);
  ctx.strokeStyle = 'rgba(232,185,92,0.5)';
  ctx.lineWidth = 1.2 * s;
  ctx.beginPath(); ctx.moveTo(0, view.h - h); ctx.lineTo(view.w, view.h - h); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(232,185,92,0.52)';
  ctx.font = `700 ${9.5 * s}px Georgia, serif`;
  ctx.fillText('124 NIGHTS  ·  12 FLOORS  ·  8 TOOLS  ·  DAILY HARBOR  ·  ENDLESS FOG  ·  TIME TRIAL',
    view.w / 2, view.h - 4 * s);
  void state;
}

function drawChart(ctx, state, view, t) {
  const s = view.scale;
  const level = state.level;
  // One header line (title left, charted % right) and a tighter grid:
  // the chart still fills cell by cell as you explore, in ~3/4 the
  // height it used to claim.
  const { cell, w, h, x, y } = chartGeometry(view);
  panel(ctx, x, y, w, h, s);
  const exploredCount = state.explored.size;
  const total = level.w * level.h;
  const pct = Math.round(easedNumber('chartPct', (exploredCount / total) * 100, t, state.photo).value);
  ctx.textAlign = 'left';
  ctx.fillStyle = HUD_LABEL;
  ctx.font = `700 ${10.5 * s}px Georgia, serif`;
  ctx.fillText('CHART', x + 12 * s, y + 19 * s);
  ctx.textAlign = 'right';
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${18 * s}px Georgia, serif`;
  ctx.fillText(`${pct}%`, x + w - 12 * s, y + 20 * s);
  ctx.textAlign = 'left';
  const ox = x + 12 * s;
  const oy = y + 26 * s;
  for (let cy = 0; cy < level.h; cy++) {
    for (let cx = 0; cx < level.w; cx++) {
      const key = cy * level.w + cx;
      const ch = cellAt(level, cx, cy);
      const px = ox + cx * cell;
      const py = oy + cy * cell;
      const seen = state.explored.has(key);
      const litNow = (state.lit.get(key) || 0) > 0.03;
      const residual = (state.residual.get(key) || 0) > 0;
      let fill;
      if (!seen) fill = 'rgba(78,110,114,0.30)'; // fog: not yet charted
      else if (ch === 'X') fill = PAL.vermilion;
      else if (ch === 'L') fill = PAL.lamp;
      else if (ch === 'H' || ch === 'S') fill = '#7A5A44';
      else if ('#KC*'.includes(ch)) fill = '#8E9C96';
      else if (ch === 'T' || ch === 'U') fill = '#B28CFF';
      else if (ch === 'I') fill = litNow ? '#D8F2FA' : '#6FA8BC';
      else if ('.FGo'.includes(ch)) fill = litNow ? PAL.lamp : residual ? '#C8A85C' : '#3E7A84';
      else if ('MNP'.includes(ch)) fill = '#BFD8D4';
      else fill = '#16303F';
      ctx.fillStyle = fill;
      // Afterglow (residual, unlit) fills only the lower half of its
      // cell: lit vs fading is a shape difference, not just a shade.
      if (seen && residual && !litNow && '.FGo'.includes(ch)) {
        ctx.fillRect(px + 0.7, py + cell * 0.5, cell - 1.4, cell * 0.5 - 0.7);
        ctx.strokeStyle = 'rgba(200,168,92,0.8)';
        ctx.lineWidth = 1;
        ctx.strokeRect(px + 0.7, py + 0.7, cell - 1.4, cell - 1.4);
      } else {
        ctx.fillRect(px + 0.7, py + 0.7, cell - 1.4, cell - 1.4);
      }
      if (seen && ch === 'I') {
        // Ice hatch: diagonal stripes over the slick.
        ctx.strokeStyle = 'rgba(230,248,252,0.85)';
        ctx.lineWidth = 1.1 * s;
        ctx.beginPath();
        ctx.moveTo(px + 1.5, py + cell - 1.5);
        ctx.lineTo(px + cell - 1.5, py + 1.5);
        ctx.stroke();
      }
      if (seen && (ch === 'T' || ch === 'U')) {
        // Portal ring glyph inside its violet cell.
        ctx.strokeStyle = '#EFE4FF';
        ctx.lineWidth = 1.3 * s;
        ctx.beginPath();
        ctx.arc(px + cell / 2, py + cell / 2, cell * 0.30, 0, 6.283);
        ctx.stroke();
      }
      if (!seen) {
        // Fog stipple on uncharted water.
        ctx.fillStyle = 'rgba(186,208,206,0.35)';
        const d = ((cx * 7 + cy * 13) % 5) / 5;
        ctx.beginPath();
        ctx.arc(px + cell * (0.25 + d * 0.5), py + cell * 0.5, 1.5 * s, 0, 6.283);
        ctx.fill();
      }
      if (seen && (ch === 'o' || ch === '*') && !state.oilsTaken.has(key)) {
        // Oil is a diamond on the chart — distinct from round markers.
        ctx.fillStyle = '#E8B95C';
        const cxp = px + cell / 2;
        const cyp = py + cell / 2;
        const r = 3.4 * s;
        ctx.beginPath();
        ctx.moveTo(cxp, cyp - r); ctx.lineTo(cxp + r, cyp);
        ctx.lineTo(cxp, cyp + r); ctx.lineTo(cxp - r, cyp);
        ctx.closePath(); ctx.fill();
        ctx.strokeStyle = 'rgba(60,40,10,0.8)';
        ctx.lineWidth = 0.8 * s;
        ctx.stroke();
      }
    }
  }
  // Gold route on the chart, same road as the world view.
  if ((state.route || []).length > 1) {
    ctx.strokeStyle = 'rgba(255,240,190,0.95)';
    ctx.lineWidth = 2.6 * s;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    state.route.forEach((cellPos, i) => {
      const px = ox + (cellPos.x + 0.5) * cell;
      const py = oy + (cellPos.y + 0.5) * cell;
      const prev = state.route[i - 1];
      const jump = prev && Math.abs(cellPos.x - prev.x) + Math.abs(cellPos.y - prev.y) > 1;
      if (i === 0 || jump) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  // Warden marker on the chart.
  for (const patrol of state.guardians || []) {
    // Same eased patrol function as the world, so chart and harbour agree.
    const gp = guardianAt(patrol, state.wardenTime != null ? state.wardenTime : state.time);
    const gx = ox + (gp.x + 0.5) * cell;
    const gy2 = oy + (gp.y + 0.5) * cell;
    // Warden is a warning triangle on the chart, never a plain dot
    // that colour alone must tell apart from oil or the keeper.
    ctx.fillStyle = PAL.vermilion;
    ctx.beginPath();
    ctx.moveTo(gx, gy2 - 5.2 * s);
    ctx.lineTo(gx + 5 * s, gy2 + 4 * s);
    ctx.lineTo(gx - 5 * s, gy2 + 4 * s);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = '#FFE8DC';
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
    ctx.fillStyle = '#FFF6E0';
    ctx.fillRect(gx - 0.8 * s, gy2 - 2.4 * s, 1.6 * s, 3.6 * s);
    ctx.beginPath(); ctx.arc(gx, gy2 + 2.4 * s, 0.9 * s, 0, 6.283); ctx.fill();
  }
  if (state.anchor) {
    const ax = ox + (state.anchor.x + 0.5) * cell;
    const ay = oy + (state.anchor.y + 0.5) * cell;
    ctx.strokeStyle = PAL.lamp;
    ctx.lineWidth = 1.8 * s;
    ctx.beginPath(); ctx.arc(ax, ay, 5 * s, 0, 6.283); ctx.stroke();
    ctx.fillStyle = PAL.lamp;
    ctx.beginPath(); ctx.arc(ax, ay, 1.8 * s, 0, 6.283); ctx.fill();
  }
  // Keeper marker, pulsing; exit ring so the goal survives at a glance.
  const kx = ox + (state.keeper.rx + 0.5) * cell;
  const ky = oy + (state.keeper.ry + 0.5) * cell;
  ctx.strokeStyle = 'rgba(255,248,214,0.9)';
  ctx.lineWidth = 1.6 * s;
  ctx.beginPath();
  ctx.arc(kx, ky, (5 + Math.sin(t * 3.4) * 1.2) * s, 0, 6.283);
  ctx.stroke();
  ctx.fillStyle = '#FFF8D6';
  ctx.beginPath(); ctx.arc(kx, ky, 2.8 * s, 0, 6.283); ctx.fill();
  const ex = ox + (level.exit.x + 0.5) * cell;
  const ey = oy + (level.exit.y + 0.5) * cell;
  ctx.strokeStyle = PAL.vermilion;
  ctx.lineWidth = 2 * s;
  ctx.beginPath(); ctx.arc(ex, ey, 7.5 * s, 0, 6.283); ctx.stroke();
}

// Lamp rating preview, top right: finish, all oil, under par. The
// three lamps with their ticks already say the count, so no '2 / 3'
// restates it; the panel is just lamps over their one-line key.
function drawControlsHint(ctx, state, view) {
  const s = view.scale;
  const w = 132 * s;
  const h = 44 * s;
  const x = view.w - w - 14 * s;
  const y = 14 * s;
  panel(ctx, x, y, w, h, s);
  const lamps = state.lampPreview;
  for (let i = 0; i < 3; i++) {
    const lx = x + 34 * s + i * 32 * s;
    lampIcon(ctx, lx, y + 16 * s, 8 * s, i < lamps, s);
    // Earned vs not is a tick vs a cross under each lamp, so the
    // preview does not rely on lit/unlit colour alone.
    ctx.strokeStyle = i < lamps ? '#9FD8B4' : HUD_DIM;
    ctx.lineWidth = 2 * s;
    ctx.lineCap = 'round';
    ctx.beginPath();
    if (i < lamps) {
      ctx.moveTo(lx - 5 * s, y + 31 * s);
      ctx.lineTo(lx - 1.5 * s, y + 35 * s);
      ctx.lineTo(lx + 5.5 * s, y + 28 * s);
    } else {
      ctx.moveTo(lx - 4 * s, y + 29 * s); ctx.lineTo(lx + 4 * s, y + 37 * s);
      ctx.moveTo(lx + 4 * s, y + 29 * s); ctx.lineTo(lx - 4 * s, y + 37 * s);
    }
    ctx.stroke();
  }
  // No caption: ticks/crosses under the lamps carry the meaning;
  // the words were thumbnail noise (pause glossary spells it out).
}

function drawTeachBanner(ctx, state, view) {
  if (state.teachFade <= 0) return;
  const s = view.scale;
  const w = Math.min(640 * s, view.w - 560 * s);
  if (w < 300 * s) return;
  const x = (view.w - w) / 2;
  ctx.save();
  ctx.globalAlpha = clamp(state.teachFade, 0, 1);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.paper;
  ctx.font = `italic ${14.5 * s}px Georgia, serif`;
  // Size the banner to the whole teach text (the longest runs 290
  // characters): it grows upward, never truncates mid-sentence.
  const lines = Math.min(wrapLineCount(ctx, state.level.teach, w - 44 * s), 4);
  const h = (30 + lines * 20) * s;
  const y = view.h - (CONSOLE_H + 34) * s - h;
  panel(ctx, x, y, w, h, s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `italic ${14.5 * s}px Georgia, serif`;
  wrapText(ctx, state.level.teach, view.w / 2, y + 28 * s, w - 44 * s, 20 * s, 4);
  ctx.restore();
}

function button(ctx, state, id, x, y, w, h, label, s, primary = false, fontPx = 16.5) {
  const hover = state.hoverId === id;
  // Primary vermilion is the dark shade: white text measures 5.9:1
  // (hover 5.0:1) instead of 3.5:1 on the bright vermilion, whose
  // hover used to get *less* readable.
  ctx.fillStyle = primary
    ? (hover ? '#B8432E' : PAL.vermilionDark)
    : (hover ? 'rgba(58,92,104,0.95)' : 'rgba(28,52,70,0.94)');
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 9 * s);
  ctx.fill();
  ctx.strokeStyle = primary ? PAL.lamp : 'rgba(232,185,92,0.6)';
  ctx.lineWidth = 1.5 * s;
  ctx.stroke();
  ctx.fillStyle = primary ? '#FFF6E0' : PAL.paper;
  fitFont(ctx, label, w - 18 * s, fontPx * s);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  state.hitZones.push({ id, x, y, w, h });
}

function toggleRow(ctx, state, view, cx, y, btnW = 158) {
  const s = view.scale;
  const vol = Math.round((state.settings.volume == null ? 0.8 : state.settings.volume) * 100);
  const items = [
    ['toggle-shake', `Shake: ${state.settings.reduceShake ? 'reduced' : 'on'}`],
    ['toggle-flash', `Flash: ${state.settings.reduceFlash ? 'reduced' : 'on'}`],
    ['toggle-mute', state.settings.muted ? 'Sound: off' : `Sound: ${vol}%`],
  ];
  // 158-wide buttons: the row (502) fits inside the 520 pause panel
  // instead of spilling 6px past both edges as the 168 row did.
  const bw = btnW * s;
  const gap = 14 * s;
  let x = cx - (bw * 3 + gap * 2) / 2;
  for (const [id, label] of items) {
    button(ctx, state, id, x, y, bw, 40 * s, label, s, false, 15);
    x += bw + gap;
  }
}

function modeButton(ctx, state, id, x, y, w, h, label, sub, s, primary = false) {
  const hover = state.hoverId === id;
  ctx.fillStyle = primary
    ? (hover ? '#B8432E' : PAL.vermilionDark)
    : (hover ? 'rgba(58,92,104,0.95)' : 'rgba(18,42,60,0.94)');
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10 * s);
  ctx.fill();
  ctx.strokeStyle = primary ? PAL.lamp : 'rgba(232,185,92,0.65)';
  ctx.lineWidth = 1.5 * s;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = primary ? '#FFF6E0' : PAL.paper;
  ctx.font = `700 ${(primary ? 22 : 19) * s}px Georgia, serif`;
  ctx.fillText(label, x + w / 2, y + 24 * s);
  ctx.fillStyle = primary ? 'rgba(255,240,214,0.96)' : 'rgba(220,232,228,0.92)';
  ctx.font = `italic ${12.5 * s}px Georgia, serif`;
  ctx.fillText(sub, x + w / 2, y + 43 * s);
  state.hitZones.push({ id, x, y, w, h });
}

// Title hero: the menu's main visual, drawn inside the title block
// behind the words — the striped lighthouse on its rock at the left
// throwing a slow beam across the title, the keeper at the right
// holding his lantern toward it, harbour rooftops and stars behind.
// Same procedural language as the world (vermilion/cream bands, gold
// lamp, indigo cloak, vermilion scarf) at poster size, so the first
// screen shows the game's two actors instead of text on a slab.
// Comfort settings freeze the beam sweep and lantern bob.
function drawTitleHero(ctx, state, view, margin, contentW, t) {
  const s = view.scale;
  const reduced = state.settings &&
    (state.settings.reduceShake || state.settings.reduceFlash);
  const top = 16 * s;
  const bottom = top + 122 * s;
  ctx.save();
  ctx.beginPath();
  ctx.roundRect(margin, top, contentW, 122 * s, 14 * s);
  ctx.clip();
  // Night sky wash, deeper at the top.
  const sky = ctx.createLinearGradient(0, top, 0, bottom);
  sky.addColorStop(0, 'rgba(10,30,48,0.55)');
  sky.addColorStop(0.7, 'rgba(16,44,62,0.25)');
  sky.addColorStop(1, 'rgba(24,58,76,0.35)');
  ctx.fillStyle = sky;
  ctx.fillRect(margin, top, contentW, 122 * s);
  // Stars, deterministic so photo mode is stable.
  for (let i = 0; i < 90; i++) {
    const fx = ((i * 137.5) % 997) / 997;
    const fy = ((i * 89.3) % 613) / 613;
    const tw = reduced ? 0.75 : 0.55 + 0.45 * Math.sin(t * 1.7 + i * 1.3);
    ctx.fillStyle = `rgba(239,230,207,${(0.18 + fy * 0.4) * tw})`;
    ctx.beginPath();
    ctx.arc(margin + fx * contentW, top + 6 * s + fy * 62 * s,
      (i % 7 === 0 ? 1.7 : 1.05) * s, 0, 6.283);
    ctx.fill();
  }
  // Distant harbour rooftops along the foot of the block, windows
  // lit — tall only near the heroes; the centre stays a low skyline
  // so the volume line over it stays clean.
  ctx.fillStyle = 'rgba(8,22,36,0.85)';
  const roofBase = bottom;
  for (let i = 0; i < 16; i++) {
    const hx = margin + (i / 16) * contentW + ((i * 53) % 17) * s;
    const hw = (34 + ((i * 29) % 26)) * s;
    const edge = i < 3 || i > 12;
    const hh = (edge ? 12 + ((i * 41) % 15) : 5 + ((i * 41) % 5)) * s;
    ctx.fillRect(hx, roofBase - hh, hw, hh);
    ctx.beginPath(); // pitched roof
    ctx.moveTo(hx - 3 * s, roofBase - hh);
    ctx.lineTo(hx + hw / 2, roofBase - hh - (edge ? 9 : 4) * s);
    ctx.lineTo(hx + hw + 3 * s, roofBase - hh);
    ctx.closePath(); ctx.fill();
    if (edge) {
      ctx.fillStyle = 'rgba(246,231,168,0.75)';
      for (let win = 0; win < 3; win++) {
        if ((i * 7 + win * 3) % 4 === 0) continue;
        ctx.fillRect(hx + (6 + win * 11) * s, roofBase - hh + 5 * s, 3.4 * s, 4.6 * s);
      }
      ctx.fillStyle = 'rgba(8,22,36,0.85)';
    }
  }
  // Waterline glints under the rooftops, edges only.
  ctx.strokeStyle = 'rgba(159,216,220,0.35)';
  ctx.lineWidth = 1.3 * s;
  ctx.lineCap = 'round';
  for (let i = 0; i < 26; i++) {
    const fx = ((i * 173) % 1000) / 1000;
    if (fx > 0.24 && fx < 0.76) continue;
    const gx = margin + fx * contentW;
    const gy = bottom - (3 + (i % 3) * 3.4) * s;
    ctx.beginPath();
    ctx.moveTo(gx, gy); ctx.lineTo(gx + (10 + (i % 4) * 6) * s, gy);
    ctx.stroke();
  }
  // --- Lighthouse, left ---
  const lhX = margin + 76 * s;
  const lensY = top + 30 * s;
  // Beam first, behind tower and title text: a slow sweep, gold core
  // fading out, plus a faint counter-beam to the left edge.
  const sweep = reduced ? 0.02 : Math.sin(t * 0.45) * 0.055;
  const beamLen = contentW * 0.66;
  const beamGrad = ctx.createLinearGradient(lhX, lensY, lhX + beamLen, lensY);
  beamGrad.addColorStop(0, 'rgba(246,231,168,0.34)');
  beamGrad.addColorStop(0.45, 'rgba(246,215,140,0.15)');
  beamGrad.addColorStop(1, 'rgba(246,215,140,0)');
  ctx.save();
  ctx.translate(lhX, lensY);
  ctx.rotate(0.10 + sweep);
  ctx.fillStyle = beamGrad;
  ctx.beginPath();
  ctx.moveTo(0, -7 * s);
  ctx.lineTo(beamLen, -40 * s);
  ctx.lineTo(beamLen, 52 * s);
  ctx.lineTo(0, 7 * s);
  ctx.closePath(); ctx.fill();
  ctx.rotate(-0.20 - sweep * 2);
  ctx.globalAlpha = 0.45;
  ctx.beginPath();
  ctx.moveTo(0, -6 * s);
  ctx.lineTo(-120 * s, -26 * s);
  ctx.lineTo(-120 * s, 30 * s);
  ctx.lineTo(0, 6 * s);
  ctx.closePath(); ctx.fill();
  ctx.restore();
  // Rock plinth.
  ctx.fillStyle = '#2C3E4A';
  ctx.beginPath();
  ctx.moveTo(lhX - 34 * s, bottom);
  ctx.lineTo(lhX - 24 * s, bottom - 14 * s);
  ctx.lineTo(lhX - 8 * s, bottom - 19 * s);
  ctx.lineTo(lhX + 14 * s, bottom - 17 * s);
  ctx.lineTo(lhX + 30 * s, bottom - 9 * s);
  ctx.lineTo(lhX + 36 * s, bottom);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(210,228,224,0.4)';
  ctx.lineWidth = 1.4 * s;
  ctx.beginPath();
  ctx.moveTo(lhX - 38 * s, bottom - 2 * s);
  ctx.quadraticCurveTo(lhX, bottom + 3 * s, lhX + 40 * s, bottom - 2 * s);
  ctx.stroke();
  // Tapered striped tower, shaded east side.
  const towerTop = top + 44 * s;
  const towerBase = bottom - 15 * s;
  const bands = 5;
  for (let i = 0; i < bands; i++) {
    const f0 = i / bands;
    const f1 = (i + 1) / bands;
    const w0 = (19 - 7 * f0) * s;
    const w1 = (19 - 7 * f1) * s;
    const y0 = towerBase - (towerBase - towerTop) * f0;
    const y1 = towerBase - (towerBase - towerTop) * f1;
    const lit = i % 2 === 0;
    ctx.fillStyle = lit ? PAL.vermilion : '#E8E0CC';
    ctx.beginPath();
    ctx.moveTo(lhX - w0, y0); ctx.lineTo(lhX, y0);
    ctx.lineTo(lhX, y1); ctx.lineTo(lhX - w1, y1);
    ctx.closePath(); ctx.fill();
    ctx.fillStyle = lit ? PAL.vermilionDark : '#B8AE96';
    ctx.beginPath();
    ctx.moveTo(lhX, y0); ctx.lineTo(lhX + w0, y0);
    ctx.lineTo(lhX + w1, y1); ctx.lineTo(lhX, y1);
    ctx.closePath(); ctx.fill();
  }
  // Door with its own small lamp, two slit windows up the tower.
  ctx.fillStyle = '#2E2118';
  ctx.beginPath();
  ctx.roundRect(lhX - 5 * s, towerBase - 17 * s, 10 * s, 17 * s, 4 * s);
  ctx.fill();
  ctx.fillStyle = PAL.lamp;
  ctx.beginPath(); ctx.arc(lhX + 11 * s, towerBase - 13 * s, 2.6 * s, 0, 6.283); ctx.fill();
  for (const wy of [0.42, 0.72]) {
    const yy = towerBase - (towerBase - towerTop) * wy;
    ctx.fillStyle = 'rgba(246,231,168,0.92)';
    ctx.fillRect(lhX - 2.6 * s, yy - 4 * s, 5.2 * s, 8 * s);
    ctx.strokeStyle = 'rgba(60,40,20,0.8)';
    ctx.lineWidth = 1 * s;
    ctx.strokeRect(lhX - 2.6 * s, yy - 4 * s, 5.2 * s, 8 * s);
  }
  // Gallery deck and railing.
  ctx.fillStyle = '#26343F';
  ctx.beginPath();
  ctx.ellipse(lhX, towerTop, 21 * s, 6 * s, 0, 0, 6.283);
  ctx.fill();
  ctx.strokeStyle = 'rgba(220,228,226,0.8)';
  ctx.lineWidth = 1.4 * s;
  for (let i = -3; i <= 3; i++) {
    const px = lhX + i * 5.6 * s;
    ctx.beginPath();
    ctx.moveTo(px, towerTop - Math.abs(i) * 0.7 * s);
    ctx.lineTo(px, towerTop - 9 * s);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.ellipse(lhX, towerTop - 9 * s, 19 * s, 5.4 * s, 0, 0.15, Math.PI - 0.15);
  ctx.stroke();
  // Lens room: halo, glass, Fresnel bars, burning heart.
  const pulse = reduced ? 1 : 0.9 + 0.1 * Math.sin(t * 2.4);
  const halo = ctx.createRadialGradient(lhX, lensY, 2, lhX, lensY, 62 * s);
  halo.addColorStop(0, `rgba(246,231,168,${0.55 * pulse})`);
  halo.addColorStop(0.4, 'rgba(246,205,120,0.18)');
  halo.addColorStop(1, 'rgba(246,205,120,0)');
  ctx.fillStyle = halo;
  ctx.fillRect(lhX - 62 * s, lensY - 62 * s, 124 * s, 124 * s);
  ctx.fillStyle = 'rgba(246,231,168,0.95)';
  ctx.fillRect(lhX - 10 * s, lensY - 11 * s, 20 * s, 22 * s);
  ctx.strokeStyle = 'rgba(120,84,30,0.9)';
  ctx.lineWidth = 1.7 * s;
  for (const f of [-0.5, -0.17, 0.17, 0.5]) {
    ctx.beginPath();
    ctx.moveTo(lhX + f * 20 * s, lensY - 11 * s);
    ctx.lineTo(lhX + f * 20 * s, lensY + 11 * s);
    ctx.stroke();
  }
  ctx.strokeRect(lhX - 10 * s, lensY - 11 * s, 20 * s, 22 * s);
  ctx.fillStyle = '#FFF6DC';
  ctx.beginPath(); ctx.arc(lhX, lensY, 4.6 * s, 0, 6.283); ctx.fill();
  // Cap roof and finial.
  ctx.fillStyle = '#22364A';
  ctx.beginPath();
  ctx.moveTo(lhX - 15 * s, lensY - 11 * s);
  ctx.lineTo(lhX + 15 * s, lensY - 11 * s);
  ctx.lineTo(lhX, lensY - 27 * s);
  ctx.closePath(); ctx.fill();
  ctx.fillStyle = PAL.vermilion;
  ctx.beginPath(); ctx.arc(lhX, lensY - 29 * s, 3 * s, 0, 6.283); ctx.fill();
  // --- Keeper, right, lantern held toward the title ---
  const kx = margin + contentW - 82 * s;
  const feetY = bottom - 4 * s;
  const bob = reduced ? 0 : Math.sin(t * 1.6) * 1.2 * s;
  // Lantern light pool on the quay.
  const pool = ctx.createRadialGradient(kx - 18 * s, feetY, 2, kx - 18 * s, feetY, 58 * s);
  pool.addColorStop(0, 'rgba(246,215,140,0.30)');
  pool.addColorStop(1, 'rgba(246,215,140,0)');
  ctx.fillStyle = pool;
  ctx.beginPath();
  ctx.ellipse(kx - 18 * s, feetY, 58 * s, 13 * s, 0, 0, 6.283);
  ctx.fill();
  // Cloak: bell of indigo-teal with gold hem, shaded on the far side.
  const cloak = ctx.createLinearGradient(kx - 26 * s, 0, kx + 28 * s, 0);
  cloak.addColorStop(0, '#2A5468');
  cloak.addColorStop(0.55, '#1E3E52');
  cloak.addColorStop(1, '#142C3E');
  ctx.fillStyle = cloak;
  ctx.beginPath();
  ctx.moveTo(kx - 7 * s, feetY - 74 * s + bob);
  ctx.quadraticCurveTo(kx - 27 * s, feetY - 44 * s, kx - 29 * s, feetY - 3 * s);
  ctx.quadraticCurveTo(kx, feetY + 2 * s, kx + 29 * s, feetY - 3 * s);
  ctx.quadraticCurveTo(kx + 26 * s, feetY - 46 * s, kx + 8 * s, feetY - 74 * s + bob);
  ctx.quadraticCurveTo(kx, feetY - 80 * s + bob, kx - 7 * s, feetY - 74 * s + bob);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(232,185,92,0.75)';
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.moveTo(kx - 28 * s, feetY - 6 * s);
  ctx.quadraticCurveTo(kx, feetY - 1 * s, kx + 28 * s, feetY - 6 * s);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(140,175,190,0.35)';
  ctx.lineWidth = 1.6 * s;
  for (const fx of [-14, -5, 6, 15]) { // cloak folds
    ctx.beginPath();
    ctx.moveTo(kx + fx * 0.55 * s, feetY - 66 * s + bob);
    ctx.quadraticCurveTo(kx + fx * s, feetY - 34 * s, kx + fx * 1.25 * s, feetY - 8 * s);
    ctx.stroke();
  }
  // Boots under the hem.
  ctx.fillStyle = '#2E2015';
  ctx.beginPath(); ctx.roundRect(kx - 16 * s, feetY - 6 * s, 13 * s, 6 * s, 2.5 * s); ctx.fill();
  ctx.beginPath(); ctx.roundRect(kx + 4 * s, feetY - 6 * s, 13 * s, 6 * s, 2.5 * s); ctx.fill();
  // Arm reaching out with the lantern (drawn before the scarf knot).
  const handX = kx - 40 * s;
  const handY = feetY - 52 * s + bob;
  ctx.strokeStyle = '#35647C';
  ctx.lineWidth = 10 * s;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(kx - 12 * s, feetY - 64 * s + bob);
  ctx.quadraticCurveTo(kx - 30 * s, feetY - 58 * s + bob, handX, handY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(246,215,140,0.85)'; // lantern light on the sleeve
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.moveTo(kx - 14 * s, feetY - 68 * s + bob);
  ctx.quadraticCurveTo(kx - 30 * s, feetY - 62 * s + bob, handX + 2 * s, handY - 3.5 * s);
  ctx.stroke();
  ctx.fillStyle = PAL.lampDeep; // gold cuff at the wrist
  ctx.beginPath(); ctx.arc(handX + 4.5 * s, handY - 1 * s, 3.6 * s, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#D9AE82';
  ctx.beginPath(); ctx.arc(handX, handY, 4.4 * s, 0, 6.283); ctx.fill();
  // The hand lantern: handle, glass, flame, glow.
  const lampX = handX - 2 * s;
  const lampY = handY + 17 * s + (reduced ? 0 : Math.sin(t * 2.1) * 1.4 * s);
  const glow = ctx.createRadialGradient(lampX, lampY, 1, lampX, lampY, 44 * s);
  glow.addColorStop(0, `rgba(246,231,168,${0.6 * pulse})`);
  glow.addColorStop(0.45, 'rgba(246,205,120,0.20)');
  glow.addColorStop(1, 'rgba(246,205,120,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(lampX - 44 * s, lampY - 44 * s, 88 * s, 88 * s);
  ctx.strokeStyle = '#22364A';
  ctx.lineWidth = 2 * s;
  ctx.beginPath();
  ctx.arc(lampX, lampY - 12 * s, 6 * s, Math.PI, 0);
  ctx.stroke();
  ctx.fillStyle = '#22364A';
  ctx.fillRect(lampX - 8 * s, lampY - 13 * s, 16 * s, 4.5 * s);
  ctx.fillRect(lampX - 8 * s, lampY + 9 * s, 16 * s, 4 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.beginPath();
  ctx.ellipse(lampX, lampY, 7.4 * s, 10 * s, 0, 0, 6.283);
  ctx.fill();
  ctx.strokeStyle = PAL.lampDeep;
  ctx.lineWidth = 1.6 * s;
  ctx.stroke();
  ctx.fillStyle = '#FFF6DC';
  ctx.beginPath();
  ctx.moveTo(lampX, lampY - 6.4 * s);
  ctx.quadraticCurveTo(lampX + 3.4 * s, lampY - 0.5 * s, lampX + 2 * s, lampY + 3.6 * s);
  ctx.quadraticCurveTo(lampX, lampY + 5.4 * s, lampX - 2 * s, lampY + 3.6 * s);
  ctx.quadraticCurveTo(lampX - 3.4 * s, lampY - 0.5 * s, lampX, lampY - 6.4 * s);
  ctx.fill();
  // Rope belt and gold cloak clasp.
  ctx.strokeStyle = 'rgba(190,150,90,0.9)';
  ctx.lineWidth = 2.6 * s;
  ctx.beginPath();
  ctx.moveTo(kx - 19 * s, feetY - 38 * s);
  ctx.quadraticCurveTo(kx, feetY - 34 * s, kx + 19 * s, feetY - 38 * s);
  ctx.stroke();
  ctx.fillStyle = PAL.lampDeep;
  ctx.beginPath(); ctx.arc(kx - 2 * s, feetY - 63 * s + bob, 3.8 * s, 0, 6.283); ctx.fill();
  ctx.fillStyle = '#FFF6DC';
  ctx.beginPath(); ctx.arc(kx - 2 * s, feetY - 63 * s + bob, 1.6 * s, 0, 6.283); ctx.fill();
  // Staff in the far hand.
  ctx.strokeStyle = '#8A6B4A';
  ctx.lineWidth = 3.6 * s;
  ctx.beginPath();
  ctx.moveTo(kx + 27 * s, feetY - 88 * s + bob);
  ctx.lineTo(kx + 31 * s, feetY - 2 * s);
  ctx.stroke();
  ctx.fillStyle = PAL.lampDeep;
  ctx.beginPath(); ctx.arc(kx + 27 * s, feetY - 90 * s + bob, 3.4 * s, 0, 6.283); ctx.fill();
  // Vermilion scarf, knot and tail in the wind.
  ctx.fillStyle = PAL.vermilion;
  ctx.beginPath();
  ctx.ellipse(kx, feetY - 72 * s + bob, 13.5 * s, 5.6 * s, 0, 0, 6.283);
  ctx.fill();
  ctx.fillStyle = PAL.vermilionDark;
  ctx.beginPath();
  ctx.moveTo(kx + 8 * s, feetY - 70 * s + bob);
  const tailWave = reduced ? 0 : Math.sin(t * 2.6) * 2.4 * s;
  ctx.quadraticCurveTo(kx + 24 * s, feetY - 64 * s + tailWave, kx + 30 * s, feetY - 52 * s + tailWave);
  ctx.lineTo(kx + 20 * s, feetY - 50 * s);
  ctx.quadraticCurveTo(kx + 14 * s, feetY - 60 * s, kx + 6 * s, feetY - 64 * s + bob);
  ctx.closePath(); ctx.fill();
  // Hood, face, beard.
  const headY = feetY - 88 * s + bob;
  ctx.fillStyle = '#24465E';
  ctx.beginPath();
  ctx.arc(kx, headY, 17.5 * s, Math.PI * 0.95, Math.PI * 2.05);
  ctx.quadraticCurveTo(kx + 17 * s, headY + 14 * s, kx + 9 * s, headY + 17 * s);
  ctx.lineTo(kx - 9 * s, headY + 17 * s);
  ctx.quadraticCurveTo(kx - 17 * s, headY + 14 * s, kx - 17.5 * s, headY);
  ctx.closePath(); ctx.fill();
  const skin = ctx.createLinearGradient(kx - 11 * s, 0, kx + 11 * s, 0);
  skin.addColorStop(0, '#EFC9A2');
  skin.addColorStop(1, '#C99A6E');
  ctx.fillStyle = skin;
  ctx.beginPath();
  ctx.ellipse(kx - 1 * s, headY + 3.5 * s, 10.8 * s, 12.4 * s, 0, 0, 6.283);
  ctx.fill();
  ctx.fillStyle = '#7A6248'; // beard, kept below the mouth line
  ctx.beginPath();
  ctx.moveTo(kx - 10 * s, headY + 7.5 * s);
  ctx.quadraticCurveTo(kx - 9 * s, headY + 19 * s, kx - 1 * s, headY + 21 * s);
  ctx.quadraticCurveTo(kx + 7 * s, headY + 19 * s, kx + 8.5 * s, headY + 7.5 * s);
  ctx.quadraticCurveTo(kx - 1 * s, headY + 12.5 * s, kx - 10 * s, headY + 7.5 * s);
  ctx.closePath(); ctx.fill();
  ctx.strokeStyle = 'rgba(120,84,58,0.95)'; // mouth in the beard gap
  ctx.lineWidth = 1.7 * s;
  ctx.beginPath();
  ctx.moveTo(kx - 4.4 * s, headY + 9.6 * s);
  ctx.quadraticCurveTo(kx - 1 * s, headY + 11.4 * s, kx + 2.4 * s, headY + 9.6 * s);
  ctx.stroke();
  ctx.fillStyle = '#22364A'; // eyes, looking toward the beam
  const blink = !reduced && (t % 3.7) > 3.58 ? 0.18 : 1;
  for (const ex of [-6, 3]) {
    ctx.beginPath();
    ctx.ellipse(kx + ex * s, headY + 1.6 * s, 1.55 * s, 1.75 * blink * s, 0, 0, 6.283);
    ctx.fill();
  }
  ctx.fillStyle = 'rgba(255,250,235,0.95)'; // eye glints
  for (const ex of [-6.5, 2.5]) {
    ctx.beginPath(); ctx.arc(kx + ex * s, headY + 0.9 * s, 0.55 * s, 0, 6.283); ctx.fill();
  }
  ctx.strokeStyle = 'rgba(90,64,44,0.95)'; // brow and nose
  ctx.lineWidth = 1.7 * s;
  ctx.beginPath();
  ctx.moveTo(kx - 8.4 * s, headY - 2.8 * s); ctx.lineTo(kx - 3.8 * s, headY - 3.6 * s);
  ctx.moveTo(kx + 1 * s, headY - 3.6 * s); ctx.lineTo(kx + 5.6 * s, headY - 2.8 * s);
  ctx.moveTo(kx - 1.8 * s, headY + 2.8 * s);
  ctx.quadraticCurveTo(kx - 3.2 * s, headY + 6.6 * s, kx - 1.4 * s, headY + 8 * s);
  ctx.stroke();
  ctx.fillStyle = 'rgba(226,140,110,0.45)'; // lantern warmth on the cheek
  ctx.beginPath();
  ctx.ellipse(kx - 7.6 * s, headY + 7 * s, 3.4 * s, 2.2 * s, 0, 0, 6.283);
  ctx.fill();
  // Hood rim light from the lantern side.
  ctx.strokeStyle = 'rgba(246,215,140,0.8)';
  ctx.lineWidth = 2.4 * s;
  ctx.beginPath();
  ctx.arc(kx, headY, 17.5 * s, Math.PI * 0.98, Math.PI * 1.55);
  ctx.stroke();
  ctx.restore();
}

// Title / night select, laid out as a hierarchy instead of a wall of
// equal cards: a slim title block, one dominant Begin button beside
// the three modes, then the twelve floors as a tower (Floor 12 at
// the top, lamps earned per floor) beside the selected floor's
// nights as a ledger of rows — number, name, lamps, tag, best time.
// The whole climb reads at a glance; only the rows you can enter
// are lit, locked floors are hatched and labelled, never just dim.
function drawTitle(ctx, state, view, t) {
  const s = view.scale;
  ctx.fillStyle = 'rgba(6,18,30,0.55)';
  ctx.fillRect(0, 0, view.w, view.h);
  const cx = view.w / 2;
  const margin = 20 * s;
  const contentW = view.w - margin * 2;
  // Title block: hero visual behind, words over it. The tagline is
  // one breath now — the keeper and lighthouse beside it say the rest.
  ctx.fillStyle = 'rgba(8,22,36,0.92)';
  ctx.beginPath(); ctx.roundRect(margin, 16 * s, contentW, 122 * s, 14 * s); ctx.fill();
  drawTitleHero(ctx, state, view, margin, contentW, t);
  ctx.strokeStyle = 'rgba(232,185,92,0.45)'; ctx.lineWidth = 1.4 * s;
  ctx.beginPath(); ctx.roundRect(margin, 16 * s, contentW, 122 * s, 14 * s); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = HUD_LABEL;
  ctx.font = `600 ${12.5 * s}px Georgia, serif`;
  ctx.fillText('A  M A Z E  W H E R E  T H E  R O A D  I S  L I G H T', cx, 40 * s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${46 * s}px Georgia, serif`;
  ctx.fillText('Lanternfall Harbor', cx, 84 * s);
  ctx.fillStyle = PAL.lamp;
  fitFont(ctx, 'Turn the light, lay the road, walk it before the afterglow dies.',
    contentW - 380 * s, 16 * s, '700', 'italic ');
  ctx.fillText('Turn the light, lay the road, walk it before the afterglow dies.', cx, 108 * s);
  // Volume strip: the size of the game, in true numbers, before you start.
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${15.5 * s}px Georgia, serif`;
  ctx.fillText('124 NIGHTS  ·  12 FLOORS  ·  66 WARDEN PATROLS  ·  8 TOOLS  ·  372 LAMPS',
    cx, 130 * s);
  // Ways in: Begin dominates; the three modes sit beside it, smaller.
  const by = 148 * s;
  const bh = 54 * s;
  const beginW = contentW * 0.34;
  const modeW = (contentW - beginW - 36 * s) / 3;
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const dailyBest = state.progress.daily && state.progress.daily[dateStr];
  modeButton(ctx, state, 'play', margin, by, beginW, bh, 'Begin the watch',
    `night ${Math.min(state.progress.unlocked, LEVELS.length - 1) + 1} of 124`, s, true);
  modeButton(ctx, state, 'daily', margin + beginW + 12 * s, by, modeW, bh, 'Daily Harbor',
    dailyBest ? `today: ${dailyBest.lamps} lamps · ${formatTime(dailyBest.time)}` : `${dateStr} · one harbour`, s);
  modeButton(ctx, state, 'endless', margin + beginW + 24 * s + modeW, by, modeW, bh, 'Endless Fog',
    state.progress.endlessBest ? `best score ${state.progress.endlessBest}` : 'depth after depth, scored', s);
  modeButton(ctx, state, 'trial', margin + beginW + 36 * s + modeW * 2, by, modeW, bh, 'Time Trial',
    state.progress.trialBest ? `best ${formatTime(state.progress.trialBest)} · 3 legs` : '3 harbours, one clock', s);
  // Main area: floor tower (left) + selected floor's ledger (right).
  const page = Math.min(11, Math.max(0, state.titlePage || 0));
  const floor = FLOORS[page];
  const mainY = 216 * s;
  const towerW = contentW * 0.30;
  const ledgerX = margin + towerW + 18 * s;
  const ledgerW = contentW - towerW - 18 * s;
  ctx.textAlign = 'left';
  ctx.fillStyle = HUD_LABEL;
  ctx.font = `700 ${12 * s}px Georgia, serif`;
  ctx.fillText('THE TWELVE FLOORS', margin + 2 * s, mainY + 4 * s);
  ctx.textAlign = 'right';
  const totalLamps = LEVELS.reduce((n, _l, i) => n + (state.progress.lamps[i] || 0), 0);
  ctx.fillStyle = PAL.lamp;
  ctx.fillText(`${totalLamps}/372 lamps`, margin + towerW, mainY + 4 * s);
  const rowH = 26.5 * s;
  const rowGap = 2.8 * s;
  const towerY = mainY + 12 * s;
  // Floor 12 on top: the tower climbs upward, dawn at the summit.
  FLOORS.forEach((f, fi) => {
    const slot = 11 - fi;
    const y = towerY + slot * (rowH + rowGap);
    const active = fi === page;
    const hover = state.hoverId === `page-${fi}`;
    const floorUnlocked = f.from <= state.progress.unlocked;
    const lamps = LEVELS.slice(f.from, f.to + 1)
      .reduce((n, _l, local) => n + (state.progress.lamps[f.from + local] || 0), 0);
    const total = (f.to - f.from + 1) * 3;
    ctx.fillStyle = active ? 'rgba(168,58,40,0.95)'
      : hover ? 'rgba(58,92,104,0.95)'
      : floorUnlocked ? 'rgba(18,42,60,0.92)' : 'rgba(24,40,52,0.86)';
    ctx.beginPath(); ctx.roundRect(margin, y, towerW, rowH, 7 * s); ctx.fill();
    ctx.strokeStyle = active ? PAL.lamp : 'rgba(232,185,92,0.4)';
    ctx.lineWidth = 1.3 * s; ctx.stroke();
    if (!floorUnlocked && !active) {
      ctx.save();
      ctx.beginPath(); ctx.roundRect(margin, y, towerW, rowH, 7 * s); ctx.clip();
      ctx.strokeStyle = 'rgba(157,189,185,0.28)';
      ctx.lineWidth = 1.1 * s;
      for (let hx = -28; hx < towerW / s; hx += 10) {
        ctx.beginPath();
        ctx.moveTo(margin + hx * s, y + rowH);
        ctx.lineTo(margin + (hx + 28) * s, y);
        ctx.stroke();
      }
      ctx.restore();
    }
    // Lamps-earned fill along the row floor: progress you can see.
    if (lamps > 0) {
      ctx.fillStyle = active ? 'rgba(246,231,168,0.85)' : 'rgba(232,185,92,0.55)';
      ctx.beginPath();
      ctx.roundRect(margin + 3 * s, y + rowH - 4.5 * s,
        (towerW - 6 * s) * (lamps / total), 2.4 * s, 1.2 * s);
      ctx.fill();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = active ? '#FFF6E0' : floorUnlocked ? PAL.paper : HUD_DIM;
    ctx.font = `700 ${13.5 * s}px Georgia, serif`;
    ctx.fillText(`${fi + 1}`, margin + 12 * s, y + 18 * s);
    fitFont(ctx, f.name, towerW - 118 * s, 13.5 * s, '600');
    ctx.fillText(f.name, margin + 38 * s, y + 18 * s);
    ctx.textAlign = 'right';
    ctx.font = `600 ${11.5 * s}px Georgia, serif`;
    ctx.fillStyle = active ? 'rgba(255,240,214,0.96)' : HUD_DIM;
    ctx.fillText(floorUnlocked || active
      ? `${f.from + 1}-${f.to + 1} · ${lamps}/${total}` : 'fogged',
      margin + towerW - 10 * s, y + 18 * s);
    state.hitZones.push({ id: `page-${fi}`, x: margin, y, w: towerW, h: rowH });
  });
  // One calm backing panel for the ledger, so the harbour behind
  // the title never bleeds through the rows.
  ctx.fillStyle = 'rgba(8,22,36,0.78)';
  ctx.beginPath();
  ctx.roundRect(ledgerX - 12 * s, mainY - 14 * s, ledgerW + 24 * s,
    (towerY + 12 * (rowH + rowGap) - rowGap) - (mainY - 14 * s) + 10 * s, 12 * s);
  ctx.fill();
  ctx.strokeStyle = 'rgba(232,185,92,0.35)';
  ctx.lineWidth = 1.2 * s; ctx.stroke();
  // Ledger header for the selected floor.
  const floorLamps = LEVELS.slice(floor.from, floor.to + 1)
    .reduce((n, _l, local) => n + (state.progress.lamps[floor.from + local] || 0), 0);
  const floorTotal = (floor.to - floor.from + 1) * 3;
  ctx.textAlign = 'left';
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${20 * s}px Georgia, serif`;
  ctx.fillText(`FLOOR ${page + 1}/12 · ${floor.name} · NIGHTS ${floor.from + 1}-${floor.to + 1}`,
    ledgerX, mainY + 6 * s);
  ctx.fillStyle = 'rgba(232,240,238,0.96)';
  fitFont(ctx, `${floor.focus} · ${PALETTE_NAMES[page % 6]} · ${floorLamps}/${floorTotal} lamps — ${floor.blurb}`,
    ledgerW, 13 * s, '400', 'italic ');
  ctx.fillText(`${floor.focus} · ${PALETTE_NAMES[page % 6]} · ${floorLamps}/${floorTotal} lamps — ${floor.blurb}`,
    ledgerX, mainY + 26 * s);
  // Night rows in two ledger columns, divided by hairlines.
  const nights = LEVELS.slice(floor.from, floor.to + 1);
  const perCol = Math.ceil(nights.length / 2);
  const colW = (ledgerW - 16 * s) / 2;
  const nRowH = 50 * s;
  const nGap = 5 * s;
  const ledgerY = mainY + 38 * s;
  nights.forEach((level, local) => {
    const i = floor.from + local;
    const col = Math.floor(local / perCol);
    const row = local % perCol;
    const x = ledgerX + col * (colW + 16 * s);
    const y = ledgerY + row * (nRowH + nGap);
    const unlocked = i <= state.progress.unlocked;
    const hover = state.hoverId === `level-${i}`;
    const isNext = i === state.progress.unlocked &&
      state.progress.unlocked < LEVELS.length - 1;
    if (hover && unlocked) {
      ctx.fillStyle = 'rgba(58,92,104,0.9)';
      ctx.beginPath(); ctx.roundRect(x, y, colW, nRowH, 7 * s); ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(10,26,40,0.72)';
      ctx.beginPath(); ctx.roundRect(x, y, colW, nRowH, 7 * s); ctx.fill();
    }
    if (isNext) {
      // The next night to climb: a gold spine, not just a colour.
      ctx.fillStyle = PAL.lampDeep;
      ctx.fillRect(x, y + 4 * s, 3.5 * s, nRowH - 8 * s);
    }
    ctx.strokeStyle = 'rgba(232,185,92,0.28)';
    ctx.lineWidth = 1.1 * s;
    ctx.beginPath();
    ctx.moveTo(x + 8 * s, y + nRowH - 1);
    ctx.lineTo(x + colW - 8 * s, y + nRowH - 1);
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = unlocked ? PAL.lamp : HUD_DIM;
    ctx.font = `700 ${16 * s}px Georgia, serif`;
    ctx.fillText(`${i + 1}`, x + 12 * s, y + 32 * s);
    ctx.fillStyle = unlocked ? PAL.paper : HUD_DIM;
    fitFont(ctx, level.name.replace(/^The /, ''), colW - 196 * s, 16 * s);
    ctx.fillText(level.name.replace(/^The /, ''), x + 48 * s, y + 32 * s);
    const lamps = state.progress.lamps[i] || 0;
    for (let j = 0; j < 3; j++) {
      // Lamps sit left of the tag column so WARDEN / PORTAL / ICE
      // never print over the third lamp.
      lampIcon(ctx, x + colW - (124 - j * 20) * s, y + 26 * s, 5.8 * s,
        unlocked && j < lamps, s);
    }
    ctx.textAlign = 'right';
    if (!unlocked) {
      const lockX = x + colW - 58 * s;
      const lockY = y + 22 * s;
      ctx.strokeStyle = HUD_DIM;
      ctx.lineWidth = 1.6 * s;
      ctx.beginPath(); ctx.arc(lockX + 5 * s, lockY, 4 * s, Math.PI, 0); ctx.stroke();
      ctx.fillStyle = HUD_DIM;
      ctx.fillRect(lockX, lockY, 10 * s, 8 * s);
      ctx.font = `italic 600 ${12 * s}px Georgia, serif`;
      ctx.fillText('fogged', x + colW - 10 * s, y + 32 * s);
    } else {
      const tag = isNext ? ['NEXT', PAL.lamp]
        : ((level.wardens && level.wardens.length) ||
          [3, 6, 7, 9, 12, 14, 15, 17].includes(i)) ? ['WARDEN', '#FF9A6B']
        : level.portal ? ['PORTAL', '#C9A8FF']
        : level.ice ? ['ICE', '#9ADCF2'] : null;
      const best = state.progress.best && state.progress.best[i];
      if (tag) {
        ctx.fillStyle = tag[1];
        ctx.font = `700 ${11 * s}px Georgia, serif`;
        ctx.fillText(tag[0], x + colW - 10 * s, y + 22 * s);
      }
      if (best) {
        ctx.fillStyle = HUD_DIM;
        ctx.font = `600 ${11.5 * s}px Georgia, serif`;
        ctx.fillText(formatTime(best), x + colW - 10 * s, y + 40 * s);
      }
    }
    if (unlocked) state.hitZones.push({ id: `level-${i}`, x, y, w: colW, h: nRowH });
  });
  // Comfort toggles bottom-left, controls hint beside them.
  const bottomY = view.h - 62 * s;
  toggleRow(ctx, state, view, margin + 228 * s, bottomY, 148);
  ctx.textAlign = 'right';
  ctx.fillStyle = 'rgba(220,232,228,0.96)';
  fitFont(ctx, 'Mouse or Q/E turns the beam · WASD / click walks · keys 1-8 tools · ←/→ floors · U undo · R restart · Esc pause',
    contentW - 480 * s, 13 * s, '400');
  ctx.fillText('Mouse or Q/E turns the beam · WASD / click walks · keys 1-8 tools · ←/→ floors · U undo · R restart · Esc pause',
    margin + contentW, bottomY + 25 * s);
  void t;
}

function drawPause(ctx, state, view) {
  const s = view.scale;
  const enter = clamp((state.pauseAge || 0) / 0.35, 0, 1);
  const enterEase = 1 - Math.pow(1 - enter, 3);
  ctx.fillStyle = 'rgba(6,18,30,0.62)';
  ctx.fillRect(0, 0, view.w, view.h);
  const cx = view.w / 2;
  const w = 540 * s;
  // Panel height follows the teach text and the tool glossary so
  // short nights do not sit in a half-empty box and long ones are
  // never truncated. The glossary names each tool's effect, not
  // just its name — pause is where a player goes to learn the belt.
  const toolsText = TOOLS.map((tool) =>
    `${tool.key} ${TOOL_SHORT[tool.id].charAt(0)}${TOOL_SHORT[tool.id].slice(1).toLowerCase()} — ` +
    `${tool.blurb}${tool.seconds > 0 ? ` ${tool.seconds}s` : ''}`).join('  ·  ');
  ctx.font = `italic ${14.5 * s}px Georgia, serif`;
  const teachCount = Math.min(
    wrapLineCount(ctx, state.level.teach, w - 64 * s), 5);
  ctx.font = `${13 * s}px Georgia, serif`;
  const toolCount = Math.min(wrapLineCount(ctx, toolsText, w - 64 * s), 4);
  const h = (90 + teachCount * 20 + 16 + toolCount * 18 + 10 + 116 + 40 + 26) * s;
  const x = cx - w / 2;
  const y = view.h / 2 - h / 2 + (1 - enterEase) * 26 * s;
  ctx.save(); ctx.globalAlpha = 0.25 + 0.75 * enterEase;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${36 * s}px Georgia, serif`;
  ctx.fillText('The watch pauses', cx, y + 58 * s);
  ctx.fillStyle = 'rgba(232,240,238,0.96)';
  ctx.font = `italic ${14.5 * s}px Georgia, serif`;
  // The longest teach text needs five lines here; it used to be cut
  // at three with no ellipsis, and the tools line spilled past the
  // panel on both sides. Both now wrap inside the panel.
  const teachLines = wrapText(ctx, state.level.teach, cx, y + 90 * s,
    w - 64 * s, 20 * s, 5);
  const toolsY = y + (90 + teachLines * 20 + 16) * s;
  ctx.fillStyle = 'rgba(220,232,228,0.94)';
  ctx.font = `${13 * s}px Georgia, serif`;
  const toolLines = wrapText(ctx, toolsText, cx, toolsY, w - 64 * s, 18 * s, 4);
  const btnY = toolsY + toolLines * 18 * s + 10 * s;
  button(ctx, state, 'resume', cx - 150 * s, btnY, 300 * s, 48 * s, 'Resume', s, true);
  button(ctx, state, 'restart', cx - 150 * s, btnY + 58 * s, 144 * s, 44 * s, 'Restart', s);
  button(ctx, state, 'levels', cx + 6 * s, btnY + 58 * s, 144 * s, 44 * s, 'All nights', s);
  toggleRow(ctx, state, view, cx, btnY + 116 * s);
  ctx.restore();
}

function drawComplete(ctx, state, view, t) {
  const s = view.scale;
  const enter = clamp((state.completeAge || 0) / 0.45, 0, 1);
  const enterEase = 1 - Math.pow(1 - enter, 3);
  ctx.fillStyle = `rgba(6,18,30,${(0.72 * enterEase).toFixed(3)})`;
  ctx.fillRect(0, 0, view.w, view.h);
  const cx = view.w / 2;
  const w = 580 * s;
  const h = 424 * s;
  const x = cx - w / 2;
  const y = view.h / 2 - h / 2 + (1 - enterEase) * 26 * s;
  ctx.save(); ctx.globalAlpha = 0.25 + 0.75 * enterEase;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = HUD_LABEL;
  ctx.font = `600 ${13 * s}px Georgia, serif`;
  const floorInfo = floorForNight(state.level.index + 1);
  const floorCleared = state.runMode === 'nights' &&
    state.level.index === floorInfo.to;
  const kicker = state.runMode === 'daily' ? `DAILY HARBOR · ${state.dailyDate}`
    : state.runMode === 'endless' ? `ENDLESS FOG · DEPTH ${state.endlessDepth}`
    : state.runMode === 'trial' ? `TIME TRIAL · LEG ${state.trialStage} OF 3`
    : floorCleared
      ? `FLOOR ${floorInfo.index + 1}/12 CLEARED · ${floorInfo.name.toUpperCase()}`
      : `FLOOR ${floorInfo.index + 1}/12 · NIGHT ${state.level.index + 1}/124 · ${state.level.name.toUpperCase()}`;
  ctx.fillText(kicker, cx, y + 42 * s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${38 * s}px Georgia, serif`;
  const headline = state.runMode === 'trial' && state.trialStage >= 3 ? 'Trial complete'
    : state.runMode === 'endless' ? 'Deeper into the fog'
    : state.level.dawn ? 'Dawn, keeper.'
    : floorCleared ? `Floor ${floorInfo.index + 2} awaits`
    : 'The gate is reached';
  ctx.fillText(headline, cx, y + 86 * s);
  ctx.fillStyle = state.time <= state.level.par ? '#9FD8B4' : '#E8A37C';
  ctx.font = `700 ${25 * s}px Georgia, serif`;
  const countUp = 1 - Math.pow(1 - clamp((state.completeAge || 0) / 0.9, 0, 1), 3);
  const scoreLine = state.runMode === 'endless'
    ? `SCORE ${Math.round(state.endlessScore * countUp)}  (+${state.lastEndlessGain || 0})`
    : state.runMode === 'trial'
      ? `TOTAL ${formatTime(state.trialTotal)}${state.trialStage >= 3 && state.progress.trialBest ? `  ·  BEST ${formatTime(state.progress.trialBest)}` : ''}`
      : `${formatTime(state.time)}  vs  PAR ${formatTime(state.level.par)}` +
        (state.time <= state.level.par ? '  —  beaten' : '  —  missed');
  ctx.fillText(scoreLine, cx, y + 118 * s);
  // Lamps light one by one with an overshoot pop.
  for (let i = 0; i < 3; i++) {
    const lit = i < state.earnedLamps;
    const popT = clamp((state.completeAge - 0.35 - i * 0.32) / 0.3, 0, 1);
    const reduced = state.settings &&
      (state.settings.reduceShake || state.settings.reduceFlash);
    const r = 24 * s * (lit && !reduced
      ? 0.4 + 0.6 * popT + Math.sin(popT * Math.PI) * 0.18 : 1);
    const lx2 = cx - 82 * s + i * 82 * s;
    if (lit && popT > 0) {
      ctx.save(); ctx.globalAlpha *= popT * 0.5;
      ctx.strokeStyle = 'rgba(246,231,168,0.8)'; ctx.lineWidth = 1.4 * s; ctx.lineCap = 'round';
      for (let ray = 0; ray < 8; ray++) {
        const a = ray / 8 * 6.283 + t * 0.25;
        ctx.beginPath();
        ctx.moveTo(lx2 + Math.cos(a) * r * 1.25, y + 182 * s + Math.sin(a) * r * 1.25);
        ctx.lineTo(lx2 + Math.cos(a) * r * (1.55 + popT * 0.25), y + 182 * s + Math.sin(a) * r * (1.55 + popT * 0.25));
        ctx.stroke();
      }
      ctx.restore();
    }
    lampIcon(ctx, lx2, y + 182 * s, r, lit && popT > 0, s);
  }
  // No Time row: the score line above already reads time vs par.
  const rows = [
    ['Steps', `${Math.round(state.steps * countUp)}`, true],
    ['Oil flasks', `${state.oil} / ${state.level.oils.length}`, state.oil >= state.level.oils.length],
    ['Charted', `${Math.round((state.explored.size / (state.level.w * state.level.h)) * 100 * countUp)}%`, true],
    ['Falls · caught', `${state.falls || 0} · ${state.caught || 0}`, !(state.falls || state.caught)],
  ];
  rows.forEach(([label, value, good], i) => {
    const rowIn = clamp(((state.completeAge || 0) - 0.25 - i * 0.09) / 0.3, 0, 1);
    ctx.save(); ctx.globalAlpha *= rowIn;
    const ry = y + 232 * s + i * 27 * s + (1 - rowIn) * 8 * s;
    ctx.textAlign = 'left';
    ctx.fillStyle = HUD_LABEL;
    ctx.font = `600 ${15 * s}px Georgia, serif`;
    ctx.fillText(label.toUpperCase(), x + 84 * s, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = good ? '#9FD8B4' : PAL.paper;
    ctx.font = `700 ${19 * s}px Georgia, serif`;
    ctx.fillText(value, x + w - 104 * s, ry);
    ctx.strokeStyle = good ? '#9FD8B4' : HUD_DIM;
    ctx.lineWidth = 2.2 * s;
    ctx.lineCap = 'round';
    const mx = x + w - 88 * s;
    ctx.beginPath();
    if (good) {
      ctx.moveTo(mx - 6 * s, ry - 5 * s);
      ctx.lineTo(mx - 2 * s, ry - 1 * s);
      ctx.lineTo(mx + 6 * s, ry - 11 * s);
    } else {
      ctx.moveTo(mx - 5 * s, ry - 11 * s); ctx.lineTo(mx + 5 * s, ry - 1 * s);
      ctx.moveTo(mx + 5 * s, ry - 11 * s); ctx.lineTo(mx - 5 * s, ry - 1 * s);
    }
    ctx.stroke();
    ctx.restore();
  });
  const last = (state.runMode === 'nights' && state.level.index >= LEVELS.length - 1) ||
    (state.runMode === 'trial' && state.trialStage >= 3) || state.runMode === 'daily';
  const nextLabel = state.runMode === 'endless' ? `Depth ${state.endlessDepth + 1}`
    : state.runMode === 'trial' && state.trialStage < 3 ? 'Next leg'
    : last ? 'All floors'
    : floorCleared ? `Floor ${floorInfo.index + 2}` : 'Next night';
  button(ctx, state, last ? 'levels' : 'next', cx - 208 * s, y + h - 70 * s, 196 * s, 50 * s,
    nextLabel, s, true);
  button(ctx, state, 'replay', cx + 0 * s, y + h - 70 * s, 104 * s, 50 * s, 'Replay', s);
  button(ctx, state, 'levels', cx + 116 * s, y + h - 70 * s, 104 * s, 50 * s, 'Nights', s);
  ctx.restore();
  void t;
}

// Harbour intro card: the night's name arrives through the fog and
// dissolves — a transition, never a blocker (no hit zone, 1.7s).
function drawIntroCard(ctx, state, view) {
  if (state.mode !== 'playing' || state.photo) return;
  const age = state.transitionAge;
  if (age == null || age > 1.7) return;
  const s = view.scale;
  const alpha = age < 0.35 ? age / 0.35 : clamp((1.7 - age) / 0.7, 0, 1);
  const reduced = state.settings &&
    (state.settings.reduceShake || state.settings.reduceFlash);
  const rise = reduced ? 1 : age < 0.45 ? 1 - Math.pow(1 - age / 0.45, 3) : 1;
  const cx = view.w / 2;
  const cy = view.h * 0.40 + (1 - rise) * 22 * s;
  ctx.save();
  ctx.globalAlpha = alpha;
  if (!reduced) {
    ctx.translate(cx, cy); ctx.scale(0.97 + rise * 0.03, 0.97 + rise * 0.03); ctx.translate(-cx, -cy);
  }
  ctx.fillStyle = 'rgba(8,22,36,0.92)';
  ctx.beginPath(); ctx.roundRect(cx - 300 * s, cy - 58 * s, 600 * s, 116 * s, 14 * s); ctx.fill();
  ctx.strokeStyle = 'rgba(232,185,92,0.55)'; ctx.lineWidth = 1.4 * s; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = HUD_LABEL;
  ctx.font = `600 ${13 * s}px Georgia, serif`;
  const kicker = state.runMode === 'nights'
    ? `FLOOR ${floorForNight(state.level.index + 1).index + 1}/12 · NIGHT ${state.level.index + 1}/124`
    : state.level.sub.toUpperCase();
  ctx.fillText(kicker, cx, cy - 26 * s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${40 * s}px Georgia, serif`;
  ctx.fillText(state.level.name, cx, cy + 16 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.font = `italic ${16 * s}px Georgia, serif`;
  ctx.fillText(state.level.sub, cx, cy + 42 * s);
  // Expanding gold rules + corner ticks frame the arrival.
  const ruleW = 210 * s * rise;
  ctx.strokeStyle = 'rgba(232,185,92,0.75)'; ctx.lineWidth = 1.3 * s;
  for (const ry2 of [cy - 44 * s, cy + 52 * s]) {
    ctx.beginPath(); ctx.moveTo(cx - ruleW, ry2); ctx.lineTo(cx - 12 * s, ry2);
    ctx.moveTo(cx + 12 * s, ry2); ctx.lineTo(cx + ruleW, ry2); ctx.stroke();
  }
  ctx.fillStyle = PAL.lamp;
  ctx.beginPath(); ctx.arc(cx, cy - 44 * s, 2.4 * s, 0, 6.283); ctx.fill();
  ctx.beginPath(); ctx.arc(cx, cy + 52 * s, 2.4 * s, 0, 6.283); ctx.fill();
  ctx.restore();
}

function drawUrgencyVignette(ctx, state, view, t) {
  if (!state.urgent || state.mode !== 'playing' || state.settings.reduceFlash) return;
  const pulse = 0.5 + 0.5 * Math.sin(t * 9);
  const g = ctx.createRadialGradient(view.w / 2, view.h / 2, Math.min(view.w, view.h) * 0.42,
    view.w / 2, view.h / 2, Math.max(view.w, view.h) * 0.72);
  g.addColorStop(0, 'rgba(120,20,10,0)');
  g.addColorStop(1, `rgba(120,20,10,${0.10 + pulse * 0.16})`);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, view.w, view.h);
}

export function drawHud(ctx, state, view, t) {
  drawUrgencyVignette(ctx, state, view, t);
  state.hitZones = [];
  // Safe area: critical HUD lays out inside the inset box (notch /
  // home bar), translated as one; hit zones are shifted back into
  // screen coordinates afterwards. The scale strip stays full-bleed.
  // With no insets every coordinate is exactly as before.
  const safe = view.safe || { l: 0, r: 0, t: 0, b: 0 };
  const inner = {
    ...view,
    w: view.w - safe.l - safe.r,
    h: view.h - safe.t - safe.b,
  };
  ctx.save();
  ctx.translate(safe.l, safe.t);
  if (state.mode === 'title') {
    drawTitle(ctx, state, inner, t);
  } else {
    drawLevelPlate(ctx, state, inner);
    drawObjective(ctx, state, inner, t);
    if (state.mode === 'playing') {
      // Teach banner under the console, so a tool tooltip (drawn
      // with the console, above it) is never hidden behind the text.
      drawTeachBanner(ctx, state, inner);
    }
    drawConsole(ctx, state, inner, t);
    drawChart(ctx, state, inner, t);
    drawControlsHint(ctx, state, inner);
    if (state.mode === 'playing') {
      // Intro card belongs to play; under pause/complete panels its
      // edges used to peek out from behind the panel.
      drawIntroCard(ctx, state, inner);
    }
    if (state.mode === 'paused') drawPause(ctx, state, inner);
    if (state.mode === 'complete') drawComplete(ctx, state, inner, t);
  }
  if (inner.w < inner.h * 0.9) {
    // Portrait: the wide harbour letterboxes instead of clipping,
    // and says why it is small instead of leaving it a mystery.
    const s = view.scale;
    const w = Math.min(inner.w - 32 * s, 560 * s);
    const x = inner.w / 2 - w / 2;
    const y = inner.h * 0.30;
    panel(ctx, x, y, w, 54 * s, s);
    ctx.textAlign = 'center';
    ctx.fillStyle = PAL.paper;
    fitFont(ctx, 'Turn sideways — the harbour is wide', w - 28 * s, 19 * s);
    ctx.fillText('Turn sideways — the harbour is wide', inner.w / 2, y + 34 * s);
  }
  // Keyboard focus ring (Tab cycles the same zones the mouse uses):
  // a double outline, visible on any panel, never colour alone.
  if (state.focusId) {
    const zone = state.hitZones.find((z) => z.id === state.focusId);
    if (zone) {
      const s = view.scale;
      ctx.strokeStyle = '#FFF6E0';
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath();
      ctx.roundRect(zone.x - 3 * s, zone.y - 3 * s,
        zone.w + 6 * s, zone.h + 6 * s, 11 * s);
      ctx.stroke();
      ctx.strokeStyle = 'rgba(8,20,32,0.9)';
      ctx.lineWidth = 1.2 * s;
      ctx.beginPath();
      ctx.roundRect(zone.x - 5.5 * s, zone.y - 5.5 * s,
        zone.w + 11 * s, zone.h + 11 * s, 13 * s);
      ctx.stroke();
    }
  }
  ctx.restore();
  for (const zone of state.hitZones) {
    zone.x += safe.l;
    zone.y += safe.t;
  }
  drawScaleStrip(ctx, state, view);
}

export { mix };
