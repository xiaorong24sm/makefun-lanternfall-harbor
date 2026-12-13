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
  ctx.fillStyle = 'rgba(10,26,40,0.78)';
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
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      ctx.fillText(line, x, y + lines * lineHeight);
      lines++;
      if (lines >= maxLines) return lines;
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

function drawLevelPlate(ctx, state, view) {
  const s = view.scale;
  const x = 18 * s;
  const y = 16 * s;
  const w = 304 * s;
  const h = 68 * s;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = PAL.fog;
  ctx.font = `600 ${11.5 * s}px Georgia, serif`;
  const modeLabel = state.runMode === 'daily' ? `LANTERNFALL HARBOR · DAILY · ${state.dailyDate}`
    : state.runMode === 'endless' ? `ENDLESS FOG · DEPTH ${state.endlessDepth}`
    : state.runMode === 'trial' ? `TIME TRIAL · LEG ${state.trialStage} OF 3`
    : `LANTERNFALL · FLOOR ${floorForNight(state.level.index + 1).index + 1}/12 · NIGHT ${state.level.index + 1}/124`;
  ctx.fillText(modeLabel, x + 16 * s, y + 24 * s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${(state.level.name.length > 18 ? 23 : 27) * s}px Georgia, serif`;
  ctx.fillText(state.level.name, x + 16 * s, y + 45 * s);
  ctx.fillStyle = 'rgba(214,226,224,0.9)';
  ctx.font = `italic ${13.5 * s}px Georgia, serif`;
  ctx.fillText(`${state.level.sub} · par ${formatTime(state.level.par)} · ${PALETTE_NAMES[state.level.palette % 6]}`, x + 16 * s, y + 61 * s);
}

// Objective banner, top centre: the whole game in one readable line —
// light the road, reach the gate — with the run's progress under it.
function drawObjective(ctx, state, view, t = 0) {
  const s = view.scale;
  const w = 520 * s;
  const h = 54 * s;
  const x = view.w / 2 - w / 2;
  const y = 14 * s;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${21 * s}px Georgia, serif`;
  const warden = (state.guardians || []).length > 0;
  const objective = state.runMode === 'endless'
    ? `Depth ${state.endlessDepth} · SCORE ${state.endlessScore} \u2192 reach EXIT`
    : state.runMode === 'trial'
      ? `Leg ${state.trialStage}/3 · TOTAL ${formatTime(state.trialTotal + (state.trialCounted ? 0 : state.time))} \u2192 EXIT`
      : warden ? 'Light the road \u2192 dodge the WARDEN \u2192 reach EXIT'
      : 'Light the road \u2192 reach the EXIT gate';
  ctx.fillText(objective, view.w / 2, y + 25 * s);
  // Progress: charted share of the harbour, as a gold bar with %.
  const pctRaw = (state.explored.size / (state.level.w * state.level.h)) * 100;
  const pct = easedNumber('chartPct', pctRaw, t, state.photo).value;
  const barW = w - 64 * s;
  const barX = view.w / 2 - barW / 2;
  ctx.fillStyle = 'rgba(127,167,166,0.28)';
  ctx.beginPath();
  ctx.roundRect(barX, y + 35 * s, barW, 8 * s, 4.5 * s);
  ctx.fill();
  ctx.fillStyle = PAL.lampDeep;
  ctx.beginPath();
  ctx.roundRect(barX, y + 35 * s, barW * clamp(Math.max(pct, 2), 0, 100) / 100, 8 * s, 4.5 * s);
  ctx.fill();
  void t;
}

// Stat bricks along the bottom: TIME / PAR / STEPS / OIL / CHARTED as
// big numbers a thumbnail can read. Urgency pulses the TIME brick.
function drawStatBricks(ctx, state, view, t = 0) {
  const s = view.scale;
  const pct = Math.round((state.explored.size / (state.level.w * state.level.h)) * 100);
  const urgent = state.urgent && state.mode === 'playing';
  const pulse = urgent ? 0.5 + 0.5 * Math.sin(t * 9) : 0;
  const timeBrick = ['TIME', formatTime(state.time),
    urgent ? (pulse > 0.5 ? '#FF9A6B' : '#E2543C')
      : state.time > state.level.par ? '#E8A37C' : PAL.paper, ''];
  const oilBrick = ['OIL', `${state.oil} / ${state.level.oils.length}`, PAL.lamp, '', state.oil,
    (v) => `${Math.round(v)} / ${state.level.oils.length}`];
  const chartBrick = ['FLOOR', `${floorForNight(state.level.index + 1).index + 1} / 12`, PAL.lamp, '']; void pct;
  const exitSteps = state.decision && state.decision.steps >= 0
    ? `${state.decision.steps}` : '—';
  const exitBrick = ['EXIT', exitSteps, '#9ADCF2', '',
    state.decision && state.decision.steps >= 0 ? state.decision.steps : null];
  const bricks = state.runMode === 'endless'
    ? [timeBrick,
       ['SCORE', `${state.endlessScore}`, PAL.lamp, '', state.endlessScore],
       ['DEPTH', `${state.endlessDepth}`, PAL.paper, '', state.endlessDepth],
       exitBrick, oilBrick, chartBrick]
    : state.runMode === 'trial'
      ? [timeBrick,
         ['TOTAL', formatTime(state.trialTotal + (state.trialCounted ? 0 : state.time)), PAL.lamp, ''],
         ['LEG', `${state.trialStage} / 3`, PAL.paper, ''],
         exitBrick, oilBrick, chartBrick]
      : [timeBrick,
         ['STEPS', `${state.steps}`, PAL.paper, '', state.steps],
         exitBrick, oilBrick, chartBrick];
  const bw = bricks.length <= 5 ? 150 * s : 124 * s;
  const gap = 9.6 * s;
  const h = 56 * s;
  let x = 16 * s;
  const y = view.h - h - 30 * s;
  for (const [label, value, colour, sub, numeric, format] of bricks) {
    panel(ctx, x, y, bw, h, s);
    if (label === 'TIME' && urgent) {
      ctx.strokeStyle = `rgba(226,84,60,${0.4 + pulse * 0.55})`;
      ctx.lineWidth = 2.6 * s;
      ctx.beginPath();
      ctx.roundRect(x + 2 * s, y + 2 * s, bw - 4 * s, h - 4 * s, 9 * s);
      ctx.stroke();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.fog;
    ctx.font = `700 ${12 * s}px Georgia, serif`;
    ctx.fillText(label === 'TIME' && urgent ? 'TIME \u00b7 LAST LIGHT!' : label, x + 14 * s, y + 19 * s);
    ctx.fillStyle = colour;
    let shown = value;
    let pop = 0;
    if (numeric != null) {
      const eased = easedNumber(`brick-${label}`, numeric, t, state.photo);
      pop = eased.pop;
      shown = format ? format(eased.value) : `${Math.round(eased.value)}`;
    }
    ctx.font = `700 ${28 * s * (1 + pop * 0.16)}px Georgia, serif`;
    ctx.fillText(shown, x + 12 * s, y + 47 * s);
    void sub;
    x += bw + gap;
  }
}

// Tool belt above the bricks: eight real tools, key + count + what it
// does, clickable. Timed effects count down in the slot; a fired tool
// flashes gold; a spent tool dims. Depth you can read before you play.
function drawToolsRow(ctx, state, view) {
  const s = view.scale;
  const bw = 93 * s;
  const gap = 6.86 * s;
  const h = 42 * s;
  let x = 16 * s;
  const y = view.h - 56 * s - 30 * s - h - 8 * s;
  for (const tool of TOOLS) {
    const count = state.tools ? (state.tools[tool.id] || 0) : 0;
    const active = state.toolFx ? (state.toolFx[tool.id] || 0) : 0;
    const flash = state.toolFlash && state.toolFlash.id === tool.id
      ? Math.max(0, 1 - state.toolFlash.age / 0.9) : 0;
    const hover = state.hoverId === `tool-${tool.id}`;
    panel(ctx, x, y, bw, h, s);
    if (active > 0 || flash > 0 || hover) {
      ctx.fillStyle = `rgba(232,185,92,${0.16 + flash * 0.4 + (hover ? 0.1 : 0)})`;
      ctx.beginPath();
      ctx.roundRect(x + 2 * s, y + 2 * s, bw - 4 * s, h - 4 * s, 8 * s);
      ctx.fill();
    }
    if (active > 0) {
      // Remaining-time bar along the slot floor.
      ctx.fillStyle = PAL.lampDeep;
      ctx.beginPath();
      ctx.roundRect(x + 4 * s, y + h - 7 * s,
        (bw - 8 * s) * Math.min(1, active / tool.seconds), 3.4 * s, 1.7 * s);
      ctx.fill();
    }
    const dim = count <= 0 && active <= 0;
    ctx.textAlign = 'left';
    ctx.fillStyle = dim ? 'rgba(127,167,166,0.45)' : PAL.fog;
    ctx.font = `700 ${10 * s}px Georgia, serif`;
    ctx.fillText(`${tool.key} ${tool.name}`, x + 8 * s, y + 15 * s);
    ctx.fillStyle = dim ? 'rgba(214,226,224,0.4)' : active > 0 ? PAL.lamp : PAL.paper;
    ctx.font = `700 ${14 * s}px Georgia, serif`;
    ctx.fillText(active > 0 ? `${active.toFixed(1)}s` : `x${count}`, x + 8 * s, y + 33 * s);
    ctx.fillStyle = dim ? 'rgba(186,208,206,0.35)' : 'rgba(232,240,238,0.95)';
    ctx.font = `italic 600 ${10.5 * s}px Georgia, serif`;
    const blurbW = ctx.measureText(tool.blurb).width;
    if ((hover || active > 0) && blurbW < bw - 36 * s) ctx.fillText(tool.blurb, x + bw - 8 * s - blurbW, y + 33 * s);
    if (state.mode === 'playing') {
      state.hitZones.push({ id: `tool-${tool.id}`, x, y, w: bw, h });
    }
    x += bw + gap;
  }
}

// Decision preview bar: shortest road priced live — exit steps, the
// two best directions at this junction, portal savings, oil remaining.
function drawDecisionBar(ctx, state, view) {
  const s = view.scale;
  const d = state.decision;
  if (!d) return;
  const w = 660 * s;
  const h = 28 * s;
  const x = 16 * s;
  const y = view.h - 56 * s - 30 * s - 42 * s - 8 * s - h - 6 * s;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#9ADCF2';
  ctx.font = `700 ${13 * s}px Georgia, serif`;
  const opts = d.options.map((o) =>
    `${o.label} ${o.steps}${o.viaPortal ? ' via PORTAL' : o.viaIce ? ' via ICE' : ''}`).join('  ·  ');
  const parts = [`EXIT ${d.steps >= 0 ? d.steps : '—'} STEPS`];
  if (opts) parts.push(opts);
  if (d.portalSaves > 0) parts.push(`PORTAL SAVES ${d.portalSaves} STEPS`);
  ctx.fillText(parts.join('   ·   '), x + 14 * s, y + 19 * s);
}

// Scale strip along the very bottom of every screen: the size of the
// game in true numbers, always on screen.
function drawScaleStrip(ctx, state, view) {
  const s = view.scale;
  const h = 20 * s;
  ctx.fillStyle = 'rgba(6,16,28,0.92)';
  ctx.fillRect(0, view.h - h, view.w, h);
  ctx.strokeStyle = 'rgba(232,185,92,0.5)';
  ctx.lineWidth = 1.2 * s;
  ctx.beginPath(); ctx.moveTo(0, view.h - h); ctx.lineTo(view.w, view.h - h); ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${12 * s}px Georgia, serif`;
  ctx.fillText('124 NIGHTS  ·  12 FLOORS  ·  8 TOOLS  ·  DAILY HARBOR  ·  ENDLESS FOG  ·  TIME TRIAL  ·  372 LAMPS',
    view.w / 2, view.h - 6 * s);
  void state;
}

function drawChart(ctx, state, view, t) {
  const s = view.scale;
  const level = state.level;
  const cell = Math.min(10.5, 176 / level.w) * s;
  const w = level.w * cell + 28 * s;
  const h = level.h * cell + 62 * s;
  const x = view.w - w - 18 * s;
  const y = view.h - h - 32 * s;
  panel(ctx, x, y, w, h, s);
  const exploredCount = state.explored.size;
  const total = level.w * level.h;
  const pct = Math.round(easedNumber('chartPct', (exploredCount / total) * 100, t, state.photo).value);
  ctx.textAlign = 'left';
  ctx.fillStyle = PAL.fog;
  ctx.font = `700 ${11.5 * s}px Georgia, serif`;
  ctx.fillText('HARBOUR CHART', x + 14 * s, y + 20 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${25 * s}px Georgia, serif`;
  ctx.fillText(`${pct}%`, x + 14 * s, y + 42 * s);
  const pctW = ctx.measureText(`${pct}%`).width;
  ctx.fillStyle = 'rgba(214,226,224,0.9)';
  ctx.font = `italic ${12 * s}px Georgia, serif`;
  ctx.fillText('charted', x + 14 * s + pctW + 8 * s, y + 42 * s);
  const ox = x + 14 * s;
  const oy = y + 50 * s;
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
      ctx.fillRect(px + 0.7, py + 0.7, cell - 1.4, cell - 1.4);
      if (!seen) {
        // Fog stipple on uncharted water.
        ctx.fillStyle = 'rgba(186,208,206,0.35)';
        const d = ((cx * 7 + cy * 13) % 5) / 5;
        ctx.beginPath();
        ctx.arc(px + cell * (0.25 + d * 0.5), py + cell * 0.5, 1.5 * s, 0, 6.283);
        ctx.fill();
      }
      if (seen && (ch === 'o' || ch === '*') && !state.oilsTaken.has(key)) {
        ctx.fillStyle = '#E8B95C';
        ctx.beginPath();
        ctx.arc(px + cell / 2, py + cell / 2, 3 * s, 0, 6.283);
        ctx.fill();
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
    ctx.fillStyle = PAL.vermilion;
    ctx.beginPath(); ctx.arc(gx, gy2, 4.4 * s, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#FFE8DC';
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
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
  // Compass rose in the chart corner.
  const roseX = x + w - 26 * s;
  const roseY = y + h - 24 * s;
  ctx.strokeStyle = 'rgba(232,185,92,0.7)';
  ctx.lineWidth = 1.2 * s;
  ctx.beginPath();
  ctx.moveTo(roseX, roseY - 10 * s); ctx.lineTo(roseX + 3 * s, roseY);
  ctx.lineTo(roseX, roseY + 10 * s); ctx.lineTo(roseX - 3 * s, roseY);
  ctx.closePath(); ctx.stroke();
  ctx.fillStyle = PAL.lampDeep;
  ctx.font = `700 ${10 * s}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.fillText('N', roseX, roseY - 13 * s);
  ctx.textAlign = 'left';
  ctx.fillStyle = 'rgba(214,226,224,0.75)';
  ctx.font = `italic ${11.5 * s}px Georgia, serif`;
}

function drawControlsHint(ctx, state, view) {
  const s = view.scale;
  const w = 196 * s;
  const h = 80 * s;
  const x = view.w - w - 18 * s;
  const y = 16 * s;
  panel(ctx, x, y, w, h, s);
  // Lamp rating preview: finish, all oil, under par.
  const lamps = state.lampPreview;
  for (let i = 0; i < 3; i++) {
    lampIcon(ctx, x + 30 * s + i * 34 * s, y + 30 * s, 10 * s, i < lamps, s);
  }
  ctx.textAlign = 'left';
  ctx.fillStyle = PAL.fog;
  ctx.font = `600 ${10.5 * s}px Georgia, serif`;
  ctx.fillText('FINISH · OIL · PAR', x + 16 * s, y + 62 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${15 * s}px Georgia, serif`;
  ctx.fillText(`${lamps} / 3`, x + 128 * s, y + 36 * s);
}

function drawTeachBanner(ctx, state, view) {
  if (state.teachFade <= 0) return;
  const s = view.scale;
  const w = Math.min(620 * s, view.w - 560 * s);
  if (w < 300 * s) return;
  const x = (view.w - w) / 2;
  const y = view.h - 272 * s;
  ctx.save();
  ctx.globalAlpha = clamp(state.teachFade, 0, 1);
  panel(ctx, x, y, w, 72 * s, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.paper;
  ctx.font = `italic ${15.5 * s}px Georgia, serif`;
  wrapText(ctx, state.level.teach, view.w / 2, y + 30 * s, w - 44 * s, 21 * s, 2);
  ctx.restore();
}

function button(ctx, state, id, x, y, w, h, label, s, primary = false) {
  const hover = state.hoverId === id;
  ctx.fillStyle = primary
    ? (hover ? '#F06A50' : PAL.vermilion)
    : (hover ? 'rgba(78,110,114,0.75)' : 'rgba(28,52,70,0.9)');
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 9 * s);
  ctx.fill();
  ctx.strokeStyle = primary ? PAL.lamp : 'rgba(232,185,92,0.6)';
  ctx.lineWidth = 1.5 * s;
  ctx.stroke();
  ctx.fillStyle = primary ? '#FFF6E0' : PAL.paper;
  ctx.font = `700 ${16.5 * s}px Georgia, serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(label, x + w / 2, y + h / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  state.hitZones.push({ id, x, y, w, h });
}

function toggleRow(ctx, state, view, cx, y) {
  const s = view.scale;
  const items = [
    ['toggle-shake', `Screen shake: ${state.settings.reduceShake ? 'reduced' : 'on'}`],
    ['toggle-flash', `Flash effects: ${state.settings.reduceFlash ? 'reduced' : 'on'}`],
    ['toggle-mute', state.settings.muted ? 'Sound off' : 'Sound on'],
  ];
  const bw = 168 * s;
  const gap = 14 * s;
  let x = cx - (bw * 3 + gap * 2) / 2;
  for (const [id, label] of items) {
    button(ctx, state, id, x, y, bw, 40 * s, label, s);
    x += bw + gap;
  }
}

function modeButton(ctx, state, id, x, y, w, h, label, sub, s, primary = false) {
  const hover = state.hoverId === id;
  ctx.fillStyle = primary
    ? (hover ? '#F06A50' : PAL.vermilion)
    : (hover ? 'rgba(58,92,104,0.95)' : 'rgba(18,42,60,0.94)');
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 10 * s);
  ctx.fill();
  ctx.strokeStyle = primary ? PAL.lamp : 'rgba(232,185,92,0.65)';
  ctx.lineWidth = 1.5 * s;
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = primary ? '#FFF6E0' : PAL.paper;
  ctx.font = `700 ${19 * s}px Georgia, serif`;
  ctx.fillText(label, x + w / 2, y + 24 * s);
  ctx.fillStyle = primary ? 'rgba(255,240,214,0.9)' : 'rgba(214,226,224,0.85)';
  ctx.font = `italic ${12.5 * s}px Georgia, serif`;
  ctx.fillText(sub, x + w / 2, y + 43 * s);
  state.hitZones.push({ id, x, y, w, h });
}

function drawTitle(ctx, state, view, t) {
  const s = view.scale;
  ctx.fillStyle = 'rgba(6,18,30,0.55)';
  ctx.fillRect(0, 0, view.w, view.h);
  const cx = view.w / 2;
  ctx.fillStyle = 'rgba(8,22,36,0.80)';
  ctx.beginPath(); ctx.roundRect(cx - 470 * s, 24 * s, 940 * s, 214 * s, 14 * s); ctx.fill();
  ctx.strokeStyle = 'rgba(232,185,92,0.45)'; ctx.lineWidth = 1.4 * s; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.fog;
  ctx.font = `600 ${13.5 * s}px Georgia, serif`;
  ctx.fillText('A  M A Z E  W H E R E  T H E  R O A D  I S  L I G H T', cx, 54 * s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${58 * s}px Georgia, serif`;
  ctx.fillText('Lanternfall Harbor', cx, 110 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.font = `italic 700 ${24 * s}px Georgia, serif`;
  ctx.fillText('The Night Keeper of the Fog Harbor', cx, 146 * s);
  ctx.fillStyle = 'rgba(226,236,234,0.94)';
  ctx.font = `italic ${16 * s}px Georgia, serif`;
  wrapText(ctx,
    'The fog-water only holds your weight while the lighthouse beam is on it. Turn the light, ' +
    'lay the road, walk it before the afterglow dies — to the vermilion gate.',
    cx, 176 * s, 820 * s, 23 * s, 2);
  // Volume strip: the size of the game, in true numbers, before you start.
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${17 * s}px Georgia, serif`;
  ctx.fillText('124 NIGHTS  ·  12 FLOORS  ·  66 WARDEN PATROLS  ·  8 TOOLS  ·  372 LAMPS', cx, 222 * s);
  // Four ways in: the watch, and the three modes.
  const bw = 222 * s;
  const gap = 12 * s;
  const bx = cx - (bw * 4 + gap * 3) / 2;
  const by = 250 * s;
  const today = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  const dateStr = `${today.getFullYear()}-${pad(today.getMonth() + 1)}-${pad(today.getDate())}`;
  const dailyBest = state.progress.daily && state.progress.daily[dateStr];
  modeButton(ctx, state, 'play', bx, by, bw, 54 * s, 'Begin the watch',
    `night ${Math.min(state.progress.unlocked, LEVELS.length - 1) + 1} of 124`, s, true);
  modeButton(ctx, state, 'daily', bx + (bw + gap), by, bw, 54 * s, 'Daily Harbor',
    dailyBest ? `today: ${dailyBest.lamps} lamps · ${formatTime(dailyBest.time)}` : `${dateStr} · one harbour`, s);
  modeButton(ctx, state, 'endless', bx + (bw + gap) * 2, by, bw, 54 * s, 'Endless Fog',
    state.progress.endlessBest ? `best score ${state.progress.endlessBest}` : 'depth after depth, scored', s);
  modeButton(ctx, state, 'trial', bx + (bw + gap) * 3, by, bw, 54 * s, 'Time Trial',
    state.progress.trialBest ? `best ${formatTime(state.progress.trialBest)} · 3 legs` : '3 harbours, one clock', s);
  // Floor tabs: twelve floors, each a themed climb of ~10 nights.
  const page = Math.min(11, Math.max(0, state.titlePage || 0));
  const floor = FLOORS[page];
  const tabW = 86 * s;
  const tabGap = 6 * s;
  const tabX = cx - (tabW * 12 + tabGap * 11) / 2;
  const tabY = 312 * s;
  FLOORS.forEach((f, fi) => {
    const x = tabX + fi * (tabW + tabGap);
    const active = fi === page;
    const hover = state.hoverId === `page-${fi}`;
    const floorUnlocked = f.from <= state.progress.unlocked;
    ctx.fillStyle = active ? 'rgba(168,58,40,0.92)'
      : hover ? 'rgba(58,92,104,0.95)'
      : floorUnlocked ? 'rgba(18,42,60,0.92)' : 'rgba(24,40,52,0.72)';
    ctx.beginPath(); ctx.roundRect(x, tabY, tabW, 34 * s, 8 * s); ctx.fill();
    ctx.strokeStyle = active ? PAL.lamp : 'rgba(232,185,92,0.55)';
    ctx.lineWidth = 1.4 * s; ctx.stroke();
    ctx.textAlign = 'center';
    ctx.fillStyle = active ? '#FFF6E0' : floorUnlocked ? PAL.paper : 'rgba(160,182,182,0.65)';
    ctx.font = `700 ${13 * s}px Georgia, serif`;
    ctx.fillText(`FLOOR ${fi + 1}`, x + tabW / 2, tabY + 15 * s);
    ctx.font = `600 ${10.5 * s}px Georgia, serif`;
    ctx.fillText(`${f.from + 1}-${f.to + 1}`, x + tabW / 2, tabY + 28 * s);
    state.hitZones.push({ id: `page-${fi}`, x, y: tabY, w: tabW, h: 34 * s });
  });
  // Floor header: theme, focus, palette and lamps earned on this floor.
  const floorLamps = LEVELS.slice(floor.from, floor.to + 1)
    .reduce((n, _l, local) => n + (state.progress.lamps[floor.from + local] || 0), 0);
  const floorTotal = (floor.to - floor.from + 1) * 3;
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${19 * s}px Georgia, serif`;
  ctx.fillText(`FLOOR ${page + 1}/12 · ${floor.name} · NIGHTS ${floor.from + 1}-${floor.to + 1}`,
    cx, 372 * s);
  ctx.fillStyle = 'rgba(226,236,234,0.92)';
  ctx.font = `italic ${13.5 * s}px Georgia, serif`;
  ctx.fillText(`${floor.focus} · ${PALETTE_NAMES[page % 6]} · ${floorLamps}/${floorTotal} lamps`,
    cx, 392 * s);
  // Level grid for this floor.
  const cols = 6;
  const gw = 178 * s;
  const gh = 54 * s;
  const ggap = 8 * s;
  const rows = 2;
  const gridW = cols * gw + (cols - 1) * ggap;
  const gx = cx - gridW / 2;
  const gy = 404 * s;
  LEVELS.slice(floor.from, floor.to + 1).forEach((level, local) => {
    const i = floor.from + local;
    const cellX = gx + (local % cols) * (gw + ggap);
    const cellY = gy + Math.floor(local / cols) * (gh + ggap);
    const unlocked = i <= state.progress.unlocked;
    const hover = state.hoverId === `level-${i}`;
    ctx.fillStyle = unlocked
      ? (hover ? 'rgba(58,92,104,0.95)' : 'rgba(18,42,60,0.92)')
      : 'rgba(24,40,52,0.72)';
    ctx.beginPath();
    ctx.roundRect(cellX, cellY, gw, gh, 9 * s);
    ctx.fill();
    ctx.strokeStyle = unlocked ? 'rgba(232,185,92,0.65)' : 'rgba(127,167,166,0.3)';
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = unlocked ? PAL.paper : 'rgba(160,182,182,0.6)';
    ctx.font = `700 ${14 * s}px Georgia, serif`;
    let label = `${i + 1}. ${level.name.replace(/^The /, '')}`;
    while (ctx.measureText(label).width > gw - 16 * s && label.length > 4) {
      label = label.slice(0, -2);
    }
    if (label.length < `${i + 1}. ${level.name.replace(/^The /, '')}`.length) label += '…';
    ctx.fillText(label, cellX + 10 * s, cellY + 21 * s);
    const lamps = state.progress.lamps[i] || 0;
    for (let j = 0; j < 3; j++) {
      lampIcon(ctx, cellX + (18 + j * 22) * s, cellY + 42 * s, 5.6 * s,
        unlocked && j < lamps, s);
    }
    if (!unlocked) {
      ctx.fillStyle = 'rgba(186,208,206,0.75)';
      ctx.font = `italic ${12 * s}px Georgia, serif`;
      ctx.fillText('fogged', cellX + 92 * s, cellY + 46 * s);
    } else {
      const tag = ((level.wardens && level.wardens.length) ||
        [3, 6, 7, 9, 12, 14, 15, 17].includes(i)) ? ['WARDEN', '#FF9A6B']
        : level.portal ? ['PORTAL', '#C9A8FF']
        : level.ice ? ['ICE', '#9ADCF2'] : null;
      if (tag) {
        ctx.fillStyle = tag[1];
        ctx.font = `700 ${11 * s}px Georgia, serif`;
        ctx.fillText(tag[0], cellX + 92 * s, cellY + 46 * s);
      }
    }
    if (unlocked) state.hitZones.push({ id: `level-${i}`, x: cellX, y: cellY, w: gw, h: gh });
  });
  // Floor progress bar + blurb.
  const barW = 560 * s;
  const barX = cx - barW / 2;
  const barY = gy + rows * (gh + ggap) + 8 * s;
  ctx.fillStyle = 'rgba(127,167,166,0.28)';
  ctx.beginPath(); ctx.roundRect(barX, barY, barW, 9 * s, 4.5 * s); ctx.fill();
  ctx.fillStyle = PAL.lampDeep;
  ctx.beginPath();
  ctx.roundRect(barX, barY, barW * Math.max(floorLamps / floorTotal, 0.02), 9 * s, 4.5 * s);
  ctx.fill();
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(226,236,234,0.92)';
  ctx.font = `italic ${14 * s}px Georgia, serif`;
  ctx.fillText(floor.blurb, cx, barY + 28 * s);
  toggleRow(ctx, state, view, cx, barY + 40 * s);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(214,226,224,0.9)';
  ctx.font = `${13.5 * s}px Georgia, serif`;
  ctx.fillText('Mouse or Q/E turns the beam · WASD / click walks · keys 1-8 tools · ←/→ floors · U undo · R restart',
    cx, view.h - 36 * s);
  void t;
}

function drawPause(ctx, state, view) {
  const s = view.scale;
  const enter = clamp((state.pauseAge || 0) / 0.35, 0, 1);
  const enterEase = 1 - Math.pow(1 - enter, 3);
  ctx.fillStyle = 'rgba(6,18,30,0.62)';
  ctx.fillRect(0, 0, view.w, view.h);
  const cx = view.w / 2;
  const w = 520 * s;
  const h = 424 * s;
  const x = cx - w / 2;
  const y = view.h / 2 - h / 2 + (1 - enterEase) * 26 * s;
  ctx.save(); ctx.globalAlpha = 0.25 + 0.75 * enterEase;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${36 * s}px Georgia, serif`;
  ctx.fillText('The watch pauses', cx, y + 62 * s);
  ctx.fillStyle = 'rgba(226,236,234,0.92)';
  ctx.font = `italic ${16 * s}px Georgia, serif`;
  wrapText(ctx, state.level.teach, cx, y + 98 * s, w - 70 * s, 23 * s, 3);
  ctx.fillStyle = 'rgba(214,226,224,0.88)';
  ctx.font = `${13.5 * s}px Georgia, serif`;
  ctx.fillText('Tools 1-8: Anchor · Prism Shard · Oil · Fog Bell · Wedge · Decoy · Flare · Boots', cx, y + 160 * s);
  button(ctx, state, 'resume', cx - 150 * s, y + 176 * s, 300 * s, 50 * s, 'Resume', s, true);
  button(ctx, state, 'restart', cx - 150 * s, y + 238 * s, 144 * s, 46 * s, 'Restart', s);
  button(ctx, state, 'levels', cx + 6 * s, y + 238 * s, 144 * s, 46 * s, 'All nights', s);
  toggleRow(ctx, state, view, cx, y + 302 * s);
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
  const h = 452 * s;
  const x = cx - w / 2;
  const y = view.h / 2 - h / 2 + (1 - enterEase) * 26 * s;
  ctx.save(); ctx.globalAlpha = 0.25 + 0.75 * enterEase;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.fog;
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
    const r = 24 * s * (lit ? 0.4 + 0.6 * popT + Math.sin(popT * Math.PI) * 0.18 : 1);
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
  const rows = [
    ['Time', `${formatTime(state.time)}  (par ${formatTime(state.level.par)})`, state.time <= state.level.par],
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
    ctx.fillStyle = PAL.fog;
    ctx.font = `600 ${15 * s}px Georgia, serif`;
    ctx.fillText(label.toUpperCase(), x + 84 * s, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = good ? '#9FD8B4' : PAL.paper;
    ctx.font = `700 ${19 * s}px Georgia, serif`;
    ctx.fillText(value, x + w - 84 * s, ry);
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
  const rise = age < 0.45 ? 1 - Math.pow(1 - age / 0.45, 3) : 1;
  const cx = view.w / 2;
  const cy = view.h * 0.40 + (1 - rise) * 22 * s;
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.translate(cx, cy); ctx.scale(0.97 + rise * 0.03, 0.97 + rise * 0.03); ctx.translate(-cx, -cy);
  ctx.fillStyle = 'rgba(8,22,36,0.72)';
  ctx.beginPath(); ctx.roundRect(cx - 300 * s, cy - 58 * s, 600 * s, 116 * s, 14 * s); ctx.fill();
  ctx.strokeStyle = 'rgba(232,185,92,0.55)'; ctx.lineWidth = 1.4 * s; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.fog;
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
  if (state.mode === 'title') {
    drawTitle(ctx, state, view, t);
    drawScaleStrip(ctx, state, view);
    return;
  }
  drawLevelPlate(ctx, state, view);
  drawObjective(ctx, state, view, t);
  drawStatBricks(ctx, state, view, t);
  drawToolsRow(ctx, state, view);
  drawDecisionBar(ctx, state, view);
  drawChart(ctx, state, view, t);
  drawControlsHint(ctx, state, view);
  drawTeachBanner(ctx, state, view);
  drawIntroCard(ctx, state, view);
  if (state.mode === 'paused') drawPause(ctx, state, view);
  if (state.mode === 'complete') drawComplete(ctx, state, view, t);
  drawScaleStrip(ctx, state, view);
}

export { mix };
