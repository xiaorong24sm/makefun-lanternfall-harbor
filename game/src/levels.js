// The one hundred and twenty-four nights of Lanternfall Harbor:
// eighteen hand-built harbours below, then one hundred and six seeded
// harbours from generator.js (nights 19-124 in twelve floors, mechanics
// stacking as the watch deepens).
//
// Legend (one character per harbour cell):
//   L lighthouse (beam origin, blocked)    K keeper start (solid quay)
//   X vermilion exit gate (solid)          C checkpoint lamp (solid)
//   # stone quay / rooftop (solid)         . fog-water: a light-bridge cell
//   F fog bank: bridge cell that drinks the beam and shortens its reach
//   G tide gate: walkable only while the beam holds it open
//   o oil flask on a bridge cell           * oil flask on solid stone
//   H fisher house (blocked, cuts the beam)  S tall sail (blocked, cuts the beam)
//   R reef rock (blocked, beam passes over)  ~ deep channel (never walkable)
//   M mirror '/'   N mirror '\'   P prism (splits the beam in two)
//   T/U twin portal rings (solid pads, step on one to arrive at the other)
//   I ice slick: a bridge cell that slides you straight until stone
//
// Maps are 20x13 harbours. Every map is checked by the level validator: flood-fill from the keeper
// to the exit treating bridge cells as walkable-when-lit, plus a 720-angle
// beam sweep proving every reachable bridge cell can actually be lit.

import { generatedNights, floorForNight } from './generator.js';

export const HAND_LEVELS = [
  {
    name: 'First Light', sub: 'light the way', par: 70, residual: 9,
    teach: 'Aim the lighthouse beam with the mouse (or Q / E). Fog-water only holds your weight while the light is on it — light the way, then walk. WASD / arrows / click to move.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~..#~..oo..~~',
      'K#.....#..~.#....#R~',
      '##.....#.o~.#.....R~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...C.......#X',
      '~.~~o.o.~~~.#.~~~~~~',
      '~.~~....~~~.##~~~~~~',
      '~.#~~~~.~.#...#.#.R~',
      '~.#~~~~.~##.....##R~',
      '~.#~~~~.~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#..~R~#~...~R##~H~~',
    ],
  },
  {
    name: 'Residual Glow', sub: 'cross on the afterglow', par: 85, residual: 4.5,
    teach: 'A bridge keeps a fading afterglow for a few seconds after the beam leaves. Cross on the residual — or swing the beam back before it dies. Oil flasks lengthen the glow.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~..H~..oo..~~',
      'K#.....#..~.*...~~R~',
      '##.....#.o~.#...~~R~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...C.......#X',
      '~.~~o.o.~~~.#.~~~~~~',
      '~.~~....~~~.##~~~~~~',
      '~.#~~~~.~.#...#.#.R~',
      '~.#~~~~.~##.....##R~',
      '~.#~~~~.~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#..~R~#~...~R##~~~H',
    ],
  },
  {
    name: 'The Mirror Quay', sub: 'fold the beam', par: 110, residual: 5,
    teach: 'A harbour mirror folds the beam around corners. Thread the light through the gap in the houses, strike the silvered plate, and the road turns north with it.',
    map: [
      '#~~....~~~~R.~..~~~~',
      '~~#.~~~~..#H~~..##X~',
      'K#.....#..~H~~..~~~~',
      '##.....#.o~H~~..~~~~',
      '~.~~~~~...~H#~..~~~~',
      'L.#~~~~...C....M~~~~',
      '~.~~o.o.~~~H~~~~~~~~',
      '~.~~....~~~H~~~~~~~~',
      '~.#~~~~.~~~H~~~~~~~~',
      '~.#~~~~.~~~H~#~~~~~~',
      '~.#~~~~.~~~H~~~~~~~~',
      '~.~~~~~.~~~H~~~~~~~~',
      '~#..~R~#~H~H~R~~~~~~',
    ],
  },
  {
    name: 'Sail Shadow', sub: 'mind the shadow', par: 115, residual: 5,
    teach: 'Tall sails and rooftops cut the beam: the bridge dies inside their shadow. Change your angle until the shadow falls somewhere harmless.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~..S~..oo..~~',
      'K#.....#..~.#...~~H~',
      '##.....#.o~.#...~~H~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...C.......#X',
      '~.~~o.o.~~~.S~~~~~~~',
      '~.~~....~~~.S~~~~~~~',
      '~.S~~~~.~.#...###.R~',
      '~.S~~~~.~##.....##R~',
      '~.S~~~~.~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#.~~R~#~...~R##~H~~',
    ],
  },
  {
    name: 'Fog Bank', sub: 'leapfrog the murk', par: 125, residual: 5,
    teach: 'Fog banks drink the beam and shorten its reach. Push close, light a short road, and leapfrog through the murk.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~FF#~..oo..~~',
      'K#.....#FF~.#...FF~~',
      '##.....#FF~.#...FF~~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...CFF.....#X',
      '~.~~o.o.~~~.#.~~~~~~',
      '~.~~....~~~.##~~~~~~',
      '~.#~~~~.~.#...#.#.R~',
      '~.#~~~~.~##.....##R~',
      '~.#~~~~.~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#..~R~#~...~R##~~~H',
    ],
  },
  {
    name: 'Double Reflection', sub: 'two mirrors, one road', par: 145, residual: 5.5,
    teach: 'Two mirrors, one road. Chain the reflections — east through the gap, north up the lane, east again to the dawn gate — and hold the whole crooked bridge lit.',
    map: [
      '#~~....~~~~H~~.M...X',
      '~~#.~~~~..#H~~..##~~',
      'K#.....#..~H~~..~~~~',
      '##.....#.o~H~~..~~~~',
      '~.~~~~~...~H#~..~~~~',
      'L.#~~~~...C....M~~~~',
      '~.~~o.o.~~~H~~~~~~~~',
      '~.~~....~~~H~~~~~~~~',
      '~.#~~~~.~~~H~~~~~~~~',
      '~.#~~~~.~~~H~#~~~~~~',
      '~.#~~~~.~~~H~~~~~~~~',
      '~.~~~~~.~~~H~~~~~~~~',
      '~#..~R~#~H~H~R~~~~~~',
    ],
  },
  {
    name: 'Prism Mirror', sub: 'catch the fork', par: 150, residual: 5.5,
    teach: 'The prism forks the beam and a harbour mirror catches one fork, folding it north. Light the oil loft with the reflection, then take the southern road to the gate.',
    map: [
      '#~~....~~~~H~~~~~R~~',
      '~~#.~~~~..#H~~~~*~~~',
      'K#.....#..~H~~~~##o~',
      '##.....#.o~H~~~~#..~',
      '~.~~~~~...~H#.##..M~',
      'L.#~~~~...C....P..#~',
      '~.~~o.o.~~~H#.##..~~',
      '~.~~....~~~H####..~~',
      '~.#~~~~.~~~H~~~~..#~',
      '~.#~~~~.~~~H~#~~..X~',
      '~.#~~~~.~~~H~~~~.##~',
      '~.~~~~~.~~~H~~~~~~~~',
      '~#..~R~#~~~H~R~~~H~~',
    ],
  },
  {
    name: 'Prism Split', sub: 'two bridges at once', par: 155, residual: 5.5,
    teach: 'The prism forks one beam into two. Two bridges burn at once — the oil loft to the north, the exit to the south. Choose, and mind the road you leave fading.',
    map: [
      '#~~....~~~~H~~~~~R~~',
      '~~#.~~~~..#H~~~~*~~~',
      'K#.....#..~H~~~~##~~',
      '##.....#.o~H~~~~##~~',
      '~.~~~~~...~H#.##..~~',
      'L.#~~~~...C....P..#~',
      '~.~~o.o.~~~H#.##..~~',
      '~.~~....~~~H####..~~',
      '~.#~~~~.~~~H~~~~..#~',
      '~.#~~~~.~~~H~#~~..X~',
      '~.#~~~~.~~~H~~~~.##~',
      '~.~~~~~.~~~H~~~~~~~~',
      '~#..~R~#~~~H~R~~~~~H',
    ],
  },
  {
    name: 'Tidegate Toll', sub: 'held open by light', par: 170, residual: 5,
    teach: 'A tide gate only stands open while light holds it — no afterglow. Park the beam on the gate, then hurry through. Oil is worth the detour.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~..S~..oo..~~',
      'K#.....#..~.#...~~H~',
      '##.....#.o~.#...~~H~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...CG......#X',
      '~.~~o.o.~~~.S~~~~~~~',
      '~.~~....~~~.S~~~~~~~',
      '~.S~~~~.~.#...###.R~',
      '~.S~~~~.~##.....##R~',
      '~.S~~~~.~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#.~~R~#~H..~R##~~~~',
    ],
  },
  {
    name: 'Gate in the Fog', sub: 'fog on the gate', par: 175, residual: 5,
    teach: 'Fog banks crowd the tide gate and drink the beam before it arrives. Stand close, hold the gate open with what light is left, and slip through before the murk closes.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~FF#~..oo..~~',
      'K#.....#FF~.#...FF~~',
      '##.....#FF~.#...FF~~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...CGF.....#X',
      '~.~~o.o.~~~.#.~~~~~~',
      '~.~~....~~~.##~~~~~~',
      '~.#~~~~.~.#...#.#.R~',
      '~.#~~~~.~##.....##R~',
      '~.#~~~~.~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#..~R~#~...~R##~H~~',
    ],
  },
  {
    name: 'Drifting Fog', sub: 'time the drift', par: 180, residual: 5, drift: true,
    teach: 'Tonight the fog itself is moving. Watch the banks drift across your road and time the beam between them.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~FF#~..oo..~~',
      'K#.....#FF~.#...FF~~',
      '##.....#FF~.#...FF~~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...CFF.....#X',
      '~.~~o.o.~~~.#.~~~~~~',
      '~.~~....~~~.##~~~~~~',
      '~.#~~~~.~.#...#.#.R~',
      '~.#~~~~.~##.....##R~',
      '~.#~~~~.~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#..~R~#~...~R##~~~H',
    ],
  },
  {
    name: 'Sails over Rooftops', sub: 'shadow over the roofs', par: 190, residual: 5, rooftops: true,
    teach: 'The road runs roof to roof tonight, and tall sails throw their shadows across the alleys. Angle the beam so the shadow falls on water, not on your bridge.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~..S~..oo..~~',
      'K#.....#..~.#...~##~',
      '##.....#.o~.#...~##~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...C.......#X',
      '~.~~o.o.~~~.S~~~~~~~',
      '~.~~....~~~.S~~~~~~~',
      'R#.#~~~~..~#..###.##',
      'R#.#~~~~..~#....####',
      'R#.#~~~~..~#....####',
      '~.~~~~~.~...~...H~~~',
      '~#..~R~#~H..~R##~~~~',
    ],
  },
  {
    name: 'Rooftop Crossing', sub: 'roof to roof', par: 195, residual: 5, rooftops: true,
    teach: 'The tide is over the quay: tonight the road runs roof to roof, and the light-bridges span the alleys between.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~..H~..oo..~~',
      'K#.....#..~.#...~##~',
      '##.....#.o~.#...~##~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...C.......#X',
      '~.~~o.o.~~~.#.~~~~~~',
      '~.~~....~~~.##~~~~~~',
      'R#.#~~~~..~#..#...##',
      'R#.#~~~~..~#......##',
      'R#.#~~~~..~#.....###',
      '~.~~~~~.~...~...H~~~',
      '~#..~R~#~...~R##~H~~',
    ],
  },
  {
    name: 'Storm Mirrors', sub: 'reflections in the rain', par: 215, residual: 4, storm: true,
    teach: 'Rain in the beam and wind in the lens, and the only road east is a double reflection. Chain both mirrors, then move fast — storm afterglow dies young.',
    map: [
      '#~~....~~~~H~~.M...X',
      '~~#.~~~~S##H~~..##~~',
      'K#.....#..~H~~..~~~~',
      '##.....#.o~H~~..~~~~',
      '~.~~~~~...~H#~..~~~~',
      'L.#~~~~...C....M~~~~',
      '~.~~o.o.~~~H~~~~~~~~',
      '~.~~....~~~H~~~~~~~~',
      '~.#~~~~.~~~H~~~~~~~~',
      '~.#~~~~.~~~H~#~~~~~~',
      '~.#~~~~.~~~H~~~~~~~~',
      '~.~~~~~.~~~H~~~~~~~~',
      '~#..~R~#~~~H~R~~~~~H',
    ],
  },
  {
    name: 'Storm Night', sub: 'short roads, quick feet', par: 220, residual: 3.6, storm: true,
    teach: 'Rain in the beam, wind in the lens, and the afterglow dies fast. Short roads, quick feet, no dawdling mid-span.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~..S~..oo..~~',
      'K#.....#..~.#...~~H~',
      '##.....#.o~.#...~~H~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...CG......#X',
      '~.~~o.o.~~~.S~~~~~~~',
      '~.~~....~~~.S~~~~~~~',
      '~.S~~~~.~.#...###.R~',
      '~.S~~~~.~##.....##R~',
      '~.S~~~~.~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#.~~R~#~H..~R##~~~~',
    ],
  },
  {
    name: "The Oilkeeper's Round", sub: 'every flask counts', par: 235, residual: 3.8,
    teach: 'Tonight the afterglow is short and the flasks are scattered to every corner of the harbour. Make the round, gather oil, and buy yourself a longer road home.',
    map: [
      'L~~.o.o~~~~R....oR~~',
      '~~#.~~~~..S~..oo..~~',
      'K#.....#..~.#...~~H~',
      '##.....#.o~.#...~~H~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...CG......#X',
      '~.~~o.o.~~~.S~~~~~~~',
      '~.~~....~~~.S~~~~~~~',
      '~.S~~~~.~.#...*##.R~',
      '~.S~~~~.~##...oo##R~',
      '~.S~~~~.~.#.....##R~',
      '~.~~~~~o~...~...H~~~',
      '~#.~~R~#~...~R##~H~~',
    ],
  },
  {
    name: 'Harbor of Teeth', sub: 'sail, fog and gate', par: 245, residual: 4.2,
    teach: 'Sails cut the beam, fog drinks what is left, and the tide gate only stands while light holds it. Everything the harbour has teeth for, on one road.',
    map: [
      'L~~....~~~~R....~R~~',
      '~~#.~~~~FFS~..oo..~~',
      'K#.....#FF~.#...H~~~',
      '##.....#FF~.#...H~~~',
      '~.~~~~~...~.~~~~..~~',
      '~.#~~~~...CGF.....#X',
      '~.~~o.o.~~~.S~~~~~~~',
      '~.~~....~~~.S~~~~~~~',
      '~.S~~~~F~.#...###.R~',
      '~.S~~~~F~##.....##R~',
      '~.S~~~~F~.#.....##R~',
      '~.~~~~~.~...~...H~~~',
      '~#.~~R~#~...~R##~~~H',
    ],
  },
  {
    name: 'Dawn Watch', sub: 'the last watch', par: 265, residual: 5, dawn: true, drift: true,
    teach: 'Everything the harbour taught you, one last time — gate, mirror, fog and sail — and dawn coming up behind the exit.',
    map: [
      '#~~....~~~~R.~~.~~~~',
      '~~#.~~~~..SH~~..##X~',
      'K#.....#..~H~~..~~~~',
      '##.....#.o~H~~..~~~~',
      '~.~~~~~...~H#~..~~~~',
      'L.#~~~~F..CG...M~~~~',
      '~.~~o.o.~~~H~~~~~~~~',
      '~.~~....~~~H~~~~~~~~',
      '~.#~~~~.~~~H~~~~~~~~',
      '~.#~~~~.~~~H~#~~~~~~',
      '~.#~~~~.~~~H~~~~~~~~',
      '~.~~~~~.~~~H~~~~~~~~',
      '~#..~R~#~H~H~R~~~~~~',
    ],
  },
];

export const LEVELS = [...HAND_LEVELS, ...generatedNights()];

export const SOLID = new Set(['#', 'K', 'X', 'C', '*', 'T', 'U']);
export const BRIDGE = new Set(['.', 'F', 'G', 'o', 'I']);
export const BLOCKERS = new Set(['H', 'S', 'L']); // tall: cut the beam
export const IMPASSABLE = new Set(['H', 'S', 'R', 'L', 'M', 'N', 'P', '~']);

export function parseLevel(index) {
  return parseLevelDef(LEVELS[index], index);
}

// Parse any level definition — a campaign night, or a Daily / Endless /
// Time Trial harbour from generator.js — into the runtime level shape.
export function parseLevelDef(def, index = 0) {
  const rows = def.map;
  const h = rows.length;
  const w = rows[0].length;
  const cells = [];
  let start = null;
  let exit = null;
  let lighthouse = null;
  const oils = [];
  const portals = {};
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      cells.push(ch);
      if (ch === 'K') start = { x, y };
      if (ch === 'X') exit = { x, y };
      if (ch === 'L') lighthouse = { x, y };
      if (ch === 'o' || ch === '*') oils.push({ x, y });
      if (ch === 'T' || ch === 'U') portals[ch] = { x, y };
    }
  }
  return { ...def, index, w, h, cells, start, exit, lighthouse, oils, portals,
    palette: def.palette != null ? def.palette : floorForNight(index + 1).palette };
}

export const cellAt = (level, x, y) =>
  x < 0 || y < 0 || x >= level.w || y >= level.h ? '~' : level.cells[y * level.w + x];

// Neighbours of a cell, including the portal jump between twin rings.
export function neighbours(level, x, y) {
  const out = [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];
  const { T, U } = level.portals || {};
  if (T && U) {
    if (x === T.x && y === T.y) out.push([U.x, U.y]);
    if (x === U.x && y === U.y) out.push([T.x, T.y]);
  }
  return out;
}

// Static reachability: bridge cells count as walkable (they are, while lit).
export function floodReachable(level) {
  const seen = new Set();
  const queue = [level.start];
  seen.add(level.start.y * level.w + level.start.x);
  while (queue.length) {
    const { x, y } = queue.pop();
    for (const [nx, ny] of neighbours(level, x, y)) {
      const key = ny * level.w + nx;
      if (seen.has(key)) continue;
      const ch = cellAt(level, nx, ny);
      if (SOLID.has(ch) || BRIDGE.has(ch)) {
        seen.add(key);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return seen;
}

// Shortest static path length (steps) from start to exit, or -1.
export function shortestPath(level) {
  const dist = new Map([[level.start.y * level.w + level.start.x, 0]]);
  const queue = [level.start];
  while (queue.length) {
    const { x, y } = queue.shift();
    const d = dist.get(y * level.w + x);
    if (x === level.exit.x && y === level.exit.y) return d;
    for (const [nx, ny] of neighbours(level, x, y)) {
      const key = ny * level.w + nx;
      if (dist.has(key)) continue;
      const ch = cellAt(level, nx, ny);
      if (SOLID.has(ch) || BRIDGE.has(ch)) {
        dist.set(key, d + 1);
        queue.push({ x: nx, y: ny });
      }
    }
  }
  return -1;
}
