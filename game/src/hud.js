// HUD and overlays for Lanternfall Harbor: the keeper's log (timer, steps,
// oil), the harbour chart that fills in as you explore, level plates, and
// the title / pause / dawn-rating screens. Drawn on the same canvas as the
// world so screenshots show the real interface, and every clickable region
// is registered in state.hitZones for the input handler.

import { PAL, mix } from './render-world.js';
import { cellAt, LEVELS } from './levels.js';
import { clamp } from './prng.js';

export function formatTime(seconds) {
  const m = Math.floor(seconds / 60);
  const sec = seconds - m * 60;
  return `${m}:${sec.toFixed(1).padStart(4, '0')}`;
}

function panel(ctx, x, y, w, h, s) {
  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = 14 * s;
  ctx.shadowOffsetY = 4 * s;
  ctx.fillStyle = 'rgba(10,26,40,0.86)';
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
  const h = 80 * s;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = PAL.fog;
  ctx.font = `600 ${11.5 * s}px Georgia, serif`;
  ctx.fillText(`LANTERNFALL HARBOR · NIGHT ${state.level.index + 1} OF ${LEVELS.length}`, x + 16 * s, y + 24 * s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${(state.level.name.length > 18 ? 23 : 27) * s}px Georgia, serif`;
  ctx.fillText(state.level.name, x + 16 * s, y + 50 * s);
  ctx.fillStyle = 'rgba(214,226,224,0.9)';
  ctx.font = `italic ${13.5 * s}px Georgia, serif`;
  ctx.fillText(`${state.level.sub} · par ${formatTime(state.level.par)}`, x + 16 * s, y + 70 * s);
}

// Objective banner, top centre: the whole game in one readable line —
// light the road, reach the gate — with the run's progress under it.
function drawObjective(ctx, state, view, t = 0) {
  const s = view.scale;
  const w = 520 * s;
  const h = 66 * s;
  const x = view.w / 2 - w / 2;
  const y = 14 * s;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${21 * s}px Georgia, serif`;
  const warden = (state.guardians || []).length > 0;
  ctx.fillText(warden ? 'Light the road \u2192 dodge the WARDEN \u2192 reach EXIT'
    : 'Light the road \u2192 reach the EXIT gate', view.w / 2, y + 29 * s);
  // Progress: charted share of the harbour, as a gold bar with %.
  const pct = Math.round((state.explored.size / (state.level.w * state.level.h)) * 100);
  const barW = w - 64 * s;
  const barX = view.w / 2 - barW / 2;
  ctx.fillStyle = 'rgba(127,167,166,0.28)';
  ctx.beginPath();
  ctx.roundRect(barX, y + 42 * s, barW, 9 * s, 4.5 * s);
  ctx.fill();
  ctx.fillStyle = PAL.lampDeep;
  ctx.beginPath();
  ctx.roundRect(barX, y + 42 * s, barW * Math.max(pct, 2) / 100, 9 * s, 4.5 * s);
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
  const bricks = [
    ['TIME', formatTime(state.time),
      urgent ? (pulse > 0.5 ? '#FF9A6B' : '#E2543C')
        : state.time > state.level.par ? '#E8A37C' : PAL.paper,
      urgent ? 'last light!' : state.time <= state.level.par ? 'under par' : 'over par'],
    ['PAR', formatTime(state.level.par), PAL.paper, 'beat it: +1 lamp'],
    ['STEPS', `${state.steps}`, PAL.paper, 'counted'],
    ['OIL', `${state.oil} / ${state.level.oils.length}`, PAL.lamp,
      state.oil >= state.level.oils.length ? 'all flasks: +1 lamp' : 'flasks lengthen glow'],
    ['CHARTED', `${pct}%`, PAL.lamp, 'map fills as you walk'],
  ];
  const bw = 152 * s;
  const gap = 8 * s;
  const h = 70 * s;
  let x = 16 * s;
  const y = view.h - h - 14 * s;
  for (const [label, value, colour, sub] of bricks) {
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
    ctx.fillText(label === 'TIME' && urgent ? 'TIME \u00b7 LAST LIGHT!' : label, x + 14 * s, y + 23 * s);
    ctx.fillStyle = colour;
    ctx.font = `700 ${34 * s}px Georgia, serif`;
    ctx.fillText(value, x + 14 * s, y + 57 * s);
    void sub;
    x += bw + gap;
  }
}

// Tools row above the bricks: every system the game has, laid out
// with its key and count, so depth is visible before it is played.
function drawToolsRow(ctx, state, view) {
  const s = view.scale;
  const warden = (state.guardians || []).length > 0;
  const tools = [
    ['BEAM', 'mouse / Q E'],
    ['WALK', 'WASD / click'],
    ['UNDO', `U \u00b7 ${state.undoStack.length}`],
    ['AFTERGLOW', `${state.residualMax.toFixed(1)}s`],
    warden ? ['WARDEN', state.caught ? `caught x${state.caught}` : 'on patrol!'] : ['RESTART', 'R'],
  ];
  const bw = 152 * s;
  const gap = 8 * s;
  const h = 46 * s;
  let x = 16 * s;
  const y = view.h - 70 * s - 14 * s - h - 8 * s;
  for (const [label, value] of tools) {
    const danger = label === 'WARDEN';
    panel(ctx, x, y, bw, h, s);
    if (danger) {
      ctx.fillStyle = 'rgba(168,58,40,0.35)';
      ctx.beginPath();
      ctx.roundRect(x + 2 * s, y + 2 * s, bw - 4 * s, h - 4 * s, 8 * s);
      ctx.fill();
    }
    ctx.textAlign = 'left';
    ctx.fillStyle = danger ? '#FFB59A' : PAL.fog;
    ctx.font = `700 ${11 * s}px Georgia, serif`;
    ctx.fillText(label, x + 11 * s, y + 18 * s);
    ctx.fillStyle = danger ? '#FFE8DC' : PAL.paper;
    ctx.font = `700 ${14.5 * s}px Georgia, serif`;
    ctx.fillText(value, x + 11 * s, y + 37 * s);
    x += bw + gap;
  }
}

function drawChart(ctx, state, view, t) {
  const s = view.scale;
  const level = state.level;
  const cell = Math.min(12, 196 / level.w) * s;
  const w = level.w * cell + 28 * s;
  const h = level.h * cell + 76 * s;
  const x = view.w - w - 18 * s;
  const y = view.h - h - 18 * s;
  panel(ctx, x, y, w, h, s);
  const exploredCount = state.explored.size;
  const total = level.w * level.h;
  const pct = Math.round((exploredCount / total) * 100);
  ctx.textAlign = 'left';
  ctx.fillStyle = PAL.fog;
  ctx.font = `700 ${11.5 * s}px Georgia, serif`;
  ctx.fillText('HARBOUR CHART', x + 14 * s, y + 20 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${25 * s}px Georgia, serif`;
  ctx.fillText(`${pct}%`, x + 14 * s, y + 47 * s);
  const pctW = ctx.measureText(`${pct}%`).width;
  ctx.fillStyle = 'rgba(214,226,224,0.9)';
  ctx.font = `italic ${12 * s}px Georgia, serif`;
  ctx.fillText('charted', x + 14 * s + pctW + 8 * s, y + 47 * s);
  const ox = x + 14 * s;
  const oy = y + 56 * s;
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
      if (i === 0) ctx.moveTo(px, py); else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }
  // Warden marker on the chart.
  for (const patrol of state.guardians || []) {
    const span = Math.hypot(patrol.to[0] - patrol.from[0], patrol.to[1] - patrol.from[1]) || 1;
    const leg = span / 0.72;
    const cyc = ((state.time / leg + (patrol.phase || 0)) % 2 + 2) % 2;
    const f = cyc < 1 ? cyc : 2 - cyc;
    const gx = ox + (patrol.from[0] + (patrol.to[0] - patrol.from[0]) * f + 0.5) * cell;
    const gy2 = oy + (patrol.from[1] + (patrol.to[1] - patrol.from[1]) * f + 0.5) * cell;
    ctx.fillStyle = PAL.vermilion;
    ctx.beginPath(); ctx.arc(gx, gy2, 4.4 * s, 0, 6.283); ctx.fill();
    ctx.strokeStyle = '#FFE8DC';
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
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
  const y = view.h - 232 * s;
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
    ['toggle-shake', `Shake ${state.settings.reduceShake ? 'reduced' : 'full'}`],
    ['toggle-flash', `Flash ${state.settings.reduceFlash ? 'reduced' : 'full'}`],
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

function drawTitle(ctx, state, view, t) {
  const s = view.scale;
  ctx.fillStyle = 'rgba(6,18,30,0.55)';
  ctx.fillRect(0, 0, view.w, view.h);
  const cx = view.w / 2;
  ctx.fillStyle = 'rgba(8,22,36,0.78)';
  ctx.beginPath(); ctx.roundRect(cx - 440 * s, 52 * s, 880 * s, 252 * s, 14 * s); ctx.fill();
  ctx.strokeStyle = 'rgba(232,185,92,0.45)'; ctx.lineWidth = 1.4 * s; ctx.stroke();
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.fog;
  ctx.font = `600 ${14 * s}px Georgia, serif`;
  ctx.fillText('A  M A Z E  W H E R E  T H E  R O A D  I S  L I G H T', cx, 86 * s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${64 * s}px Georgia, serif`;
  ctx.fillText('Lanternfall Harbor', cx, 150 * s);
  ctx.fillStyle = PAL.lamp;
  ctx.font = `italic 700 ${27 * s}px Georgia, serif`;
  ctx.fillText('The Night Keeper of the Fog Harbor', cx, 194 * s);
  ctx.fillStyle = 'rgba(226,236,234,0.94)';
  ctx.font = `italic ${17.5 * s}px Georgia, serif`;
  wrapText(ctx,
    'The fog-water only holds your weight while the lighthouse beam is on it. Turn the light, ' +
    'lay the road, walk it before the afterglow dies — through mirrors, sail-shadow, fog and storm, ' +
    'to the vermilion gate.',
    cx, 232 * s, 780 * s, 25 * s, 3);
  // Volume strip: the size of the game, in numbers, before you start.
  ctx.fillStyle = PAL.lamp;
  ctx.font = `700 ${17 * s}px Georgia, serif`;
  ctx.fillText('18 NIGHTS  \u00b7  20\u00d713 MAZES  \u00b7  8 WARDEN PATROLS  \u00b7  54 LAMPS TO EARN', cx, 288 * s);
  button(ctx, state, 'play', cx - 130 * s, 308 * s, 260 * s, 50 * s, 'Begin the watch', s, true);
  // Level grid: eighteen nights, lamps earned, locked nights fogged.
  const cols = 6;
  const bw = 118 * s;
  const bh = 50 * s;
  const gap = 8 * s;
  const rows = Math.ceil(LEVELS.length / cols);
  const gridW = cols * bw + (cols - 1) * gap;
  const gx = cx - gridW / 2;
  const gy = 386 * s;
  ctx.fillStyle = PAL.fog;
  ctx.font = `600 ${12 * s}px Georgia, serif`;
  ctx.fillText('E I G H T E E N   N I G H T S', cx, gy - 12 * s);
  LEVELS.forEach((level, i) => {
    const bx = gx + (i % cols) * (bw + gap);
    const by = gy + Math.floor(i / cols) * (bh + gap);
    const unlocked = i <= state.progress.unlocked;
    const hover = state.hoverId === `level-${i}`;
    ctx.fillStyle = unlocked
      ? (hover ? 'rgba(58,92,104,0.95)' : 'rgba(18,42,60,0.92)')
      : 'rgba(24,40,52,0.72)';
    ctx.beginPath();
    ctx.roundRect(bx, by, bw, bh, 9 * s);
    ctx.fill();
    ctx.strokeStyle = unlocked ? 'rgba(232,185,92,0.65)' : 'rgba(127,167,166,0.3)';
    ctx.lineWidth = 1.3 * s;
    ctx.stroke();
    ctx.textAlign = 'left';
    ctx.fillStyle = unlocked ? PAL.paper : 'rgba(160,182,182,0.6)';
    const label = `${i + 1}. ${level.name.replace(/^The /, '')}`;
    ctx.font = `700 ${13.5 * s}px Georgia, serif`;
    if (ctx.measureText(label).width > bw - 16 * s) {
      const cut = label.lastIndexOf(' ', Math.ceil(label.length / 2) + 4);
      ctx.fillText(label.slice(0, cut), bx + 10 * s, by + 17 * s);
      ctx.fillText(label.slice(cut + 1), bx + 10 * s, by + 31 * s);
    } else {
      ctx.fillText(label, bx + 10 * s, by + 21 * s);
    }
    const lamps = state.progress.lamps[i] || 0;
    const wrapped = ctx.measureText(label).width > bw - 16 * s;
    for (let j = 0; j < 3; j++) {
      lampIcon(ctx, bx + (wrapped ? 74 : 20) * s + j * (wrapped ? 17 : 26) * s,
        by + (wrapped ? 40 : 37) * s, (wrapped ? 5 : 6.5) * s, unlocked && j < lamps, s);
    }
    if (!unlocked) {
      ctx.fillStyle = 'rgba(186,208,206,0.75)';
      ctx.font = `italic ${12 * s}px Georgia, serif`;
      ctx.fillText('fogged', bx + 66 * s, by + 41 * s);
    }
    if (unlocked) state.hitZones.push({ id: `level-${i}`, x: bx, y: by, w: bw, h: bh });
  });
  toggleRow(ctx, state, view, cx, gy + rows * (bh + gap) + 8 * s);
  ctx.textAlign = 'center';
  ctx.fillStyle = 'rgba(214,226,224,0.85)';
  ctx.font = `${14 * s}px Georgia, serif`;
  ctx.fillText('Mouse or Q/E turns the beam · WASD / arrows / click walks · U undo · R restart', cx, view.h - 26 * s);
  void t;
}

function drawPause(ctx, state, view) {
  const s = view.scale;
  ctx.fillStyle = 'rgba(6,18,30,0.62)';
  ctx.fillRect(0, 0, view.w, view.h);
  const cx = view.w / 2;
  const w = 520 * s;
  const h = 424 * s;
  const x = cx - w / 2;
  const y = view.h / 2 - h / 2;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${36 * s}px Georgia, serif`;
  ctx.fillText('The watch pauses', cx, y + 62 * s);
  ctx.fillStyle = 'rgba(226,236,234,0.92)';
  ctx.font = `italic ${16 * s}px Georgia, serif`;
  wrapText(ctx, state.level.teach, cx, y + 98 * s, w - 70 * s, 23 * s, 3);
  button(ctx, state, 'resume', cx - 150 * s, y + 176 * s, 300 * s, 50 * s, 'Resume', s, true);
  button(ctx, state, 'restart', cx - 150 * s, y + 238 * s, 144 * s, 46 * s, 'Restart', s);
  button(ctx, state, 'levels', cx + 6 * s, y + 238 * s, 144 * s, 46 * s, 'All nights', s);
  toggleRow(ctx, state, view, cx, y + 302 * s);
}

function drawComplete(ctx, state, view, t) {
  const s = view.scale;
  ctx.fillStyle = 'rgba(6,18,30,0.58)';
  ctx.fillRect(0, 0, view.w, view.h);
  const cx = view.w / 2;
  const w = 560 * s;
  const h = 424 * s;
  const x = cx - w / 2;
  const y = view.h / 2 - h / 2;
  panel(ctx, x, y, w, h, s);
  ctx.textAlign = 'center';
  ctx.fillStyle = PAL.fog;
  ctx.font = `600 ${13 * s}px Georgia, serif`;
  ctx.fillText(`NIGHT ${state.level.index + 1} · ${state.level.name.toUpperCase()}`, cx, y + 44 * s);
  ctx.fillStyle = PAL.paper;
  ctx.font = `700 ${40 * s}px Georgia, serif`;
  ctx.fillText(state.level.dawn ? 'Dawn, keeper.' : 'The gate is reached', cx, y + 90 * s);
  // The score, priced: your time against par, big enough to read.
  ctx.fillStyle = state.time <= state.level.par ? '#9FD8B4' : '#E8A37C';
  ctx.font = `700 ${26 * s}px Georgia, serif`;
  ctx.fillText(`${formatTime(state.time)}  vs  PAR ${formatTime(state.level.par)}` +
    (state.time <= state.level.par ? '  \u2014  beaten' : '  \u2014  missed'), cx, y + 122 * s);
  // Lamps light one by one with an overshoot pop.
  for (let i = 0; i < 3; i++) {
    const lit = i < state.earnedLamps;
    const popT = clamp((state.completeAge - 0.35 - i * 0.32) / 0.3, 0, 1);
    const r = 25 * s * (lit ? 0.4 + 0.6 * popT + Math.sin(popT * Math.PI) * 0.18 : 1);
    lampIcon(ctx, cx - 86 * s + i * 86 * s, y + 176 * s, r, lit && popT > 0, s);
  }
  ctx.font = `${17 * s}px Georgia, serif`;
  const rows = [
    ['Time', `${formatTime(state.time)}  (par ${formatTime(state.level.par)})`, state.time <= state.level.par],
    ['Steps', `${state.steps}`, true],
    ['Oil flasks', `${state.oil} / ${state.level.oils.length}`, state.oil >= state.level.oils.length],
    ['Charted', `${Math.round((state.explored.size / (state.level.w * state.level.h)) * 100)}%`, true],
  ];
  rows.forEach(([label, value, good], i) => {
    const ry = y + 222 * s + i * 31 * s;
    ctx.textAlign = 'left';
    ctx.fillStyle = PAL.fog;
    ctx.font = `600 ${15 * s}px Georgia, serif`;
    ctx.fillText(label.toUpperCase(), x + 84 * s, ry);
    ctx.textAlign = 'right';
    ctx.fillStyle = good ? '#9FD8B4' : PAL.paper;
    ctx.font = `700 ${19 * s}px Georgia, serif`;
    ctx.fillText(value, x + w - 84 * s, ry);
  });
  const last = state.level.index >= LEVELS.length - 1;
  button(ctx, state, last ? 'levels' : 'next', cx - 160 * s, y + h - 72 * s, 200 * s, 50 * s,
    last ? 'All nights' : 'Next night', s, true);
  button(ctx, state, 'replay', cx + 56 * s, y + h - 72 * s, 104 * s, 50 * s, 'Replay', s);
  void t;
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
    return;
  }
  drawLevelPlate(ctx, state, view);
  drawObjective(ctx, state, view, t);
  drawStatBricks(ctx, state, view, t);
  drawToolsRow(ctx, state, view);
  drawChart(ctx, state, view, t);
  drawControlsHint(ctx, state, view);
  drawTeachBanner(ctx, state, view);
  if (state.mode === 'paused') drawPause(ctx, state, view);
  if (state.mode === 'complete') drawComplete(ctx, state, view, t);
}

export { mix };
