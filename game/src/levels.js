// The twelve hand-built nights of Lanternfall Harbor.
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
//
// Every map is checked by the level validator: flood-fill from the keeper
// to the exit treating bridge cells as walkable-when-lit, plus a 720-angle
// beam sweep proving every reachable bridge cell can actually be lit.

export const LEVELS = [
  {
    name: 'First Light', sub: '初灯', par: 45, residual: 9,
    teach: 'Aim the lighthouse beam with the mouse (or Q / E). Fog-water only holds your weight while the light is on it — light the way, then walk. WASD / arrows / click to move.',
    map: [
      'L~~..~~~R..~~~',
      '~~#.~~.#~.o.~~',
      'K#...#.~.#..R~',
      '~.~~~..~.~~.~~',
      '~.#~~..C.....X',
      '~.~~o.~~.#~~~~',
      '~.#~~.~#...#R~',
      '~.~~~.~..~.H~~',
      '~#..~#~..~#~~~',
    ],
  },
  {
    name: 'Residual Glow', sub: '残光', par: 55, residual: 4.5,
    teach: 'A bridge keeps a fading afterglow for a few seconds after the beam leaves. Cross on the residual — or swing the beam back before it dies. Oil flasks lengthen the glow.',
    map: [
      'L~~..~~~R..~~~',
      '~~#.~~.H~.o.~~',
      'K#...#.~.*..R~',
      '~.~~~..~.~~.~~',
      '~.#~~..C.....X',
      '~.~~o.~~.#~~~~',
      '~.#~~.~#...#R~',
      '~.~~~.~..~.H~~',
      '~#..~#~..~#~~~',
    ],
  },
  {
    name: 'The Mirror Quay', sub: '镜港', par: 70, residual: 5,
    teach: 'A harbour mirror folds the beam around corners. Thread the light through the gap in the houses, strike the silvered plate, and the road turns north with it.',
    map: [
      '#~~..~~~R..~~~',
      '~~#.~~.#H~.#X~',
      'K#...#.~H~.~~~',
      '~.~~~..~H#.~~~',
      'L.#~~..C..M~~~',
      '~.~~o.~~H~~~~~',
      '~.#~~.~~H~~~~~',
      '~.~~~.~~H~~~~~',
      '~#..~#~~H~~~~~',
    ],
  },
  {
    name: 'Sail Shadow', sub: '帆影', par: 75, residual: 5,
    teach: 'Tall sails and rooftops cut the beam: the bridge dies inside their shadow. Change your angle until the shadow falls somewhere harmless.',
    map: [
      'L~~..~~~R..~~~',
      '~~#.~~.S~.o.~~',
      'K#...#.~.#..H~',
      '~.~~~..~.~~.~~',
      '~.#~~..C.....X',
      '~.~~o.~~.S~~~~',
      '~.S~~.~#...#R~',
      '~.~~~.~..~.H~~',
      '~#..~#~..~#~~~',
    ],
  },
  {
    name: 'Fog Bank', sub: '雾团', par: 80, residual: 5,
    teach: 'Fog banks drink the beam and shorten its reach. Push close, light a short road, and leapfrog through the murk.',
    map: [
      'L~~..~~~R..~~~',
      '~~#.~~F#~.o.~~',
      'K#...#F~.#.F~~',
      '~.~~~..~.~~.~~',
      '~.#~~..CFF...X',
      '~.~~o.~~.#~~~~',
      '~.#~~.~#...#R~',
      '~.~~~.~..~.H~~',
      '~#..~#~..~#~~~',
    ],
  },
  {
    name: 'Double Reflection', sub: '双镜', par: 95, residual: 5.5,
    teach: 'Two mirrors, one road. Chain the reflections — east through the gap, north up the lane, east again to the dawn gate — and hold the whole crooked bridge lit.',
    map: [
      '#~~..~~~H~M..X',
      '~~#.~~.#H~.#~~',
      'K#...#.~H~.~~~',
      '~.~~~..~H#.~~~',
      'L.#~~..C..M~~~',
      '~.~~o.~~H~~~~~',
      '~.#~~.~~H~~~~~',
      '~.~~~.~~H~~~~~',
      '~#..~#~~H~~~~~',
    ],
  },
  {
    name: 'Prism Split', sub: '棱光', par: 100, residual: 5.5,
    teach: 'The prism forks one beam into two. Two bridges burn at once — the oil loft to the north, the exit to the south. Choose, and mind the road you leave fading.',
    map: [
      '#~~..~~~H~~~~~',
      '~~#.~~.#H~~*~~',
      'K#...#.~H~~#~~',
      '~.~~~..~H##.~~',
      'L.#~~..C..P..~',
      '~.~~o.~~H##.~~',
      '~.#~~.~~H~~.X~',
      '~.~~~.~~H~~~~~',
      '~#..~#~~H~~~~~',
    ],
  },
  {
    name: 'Tidegate Toll', sub: '潮门', par: 110, residual: 5,
    teach: 'A tide gate only stands open while light holds it — no afterglow. Park the beam on the gate, then hurry through. Oil is worth the detour.',
    map: [
      'L~~..~~~R..~~~',
      '~~#.~~.S~.o.~~',
      'K#...#.~.#..H~',
      '~.~~~..~.~~.~~',
      '~.#~~..CG....X',
      '~.~~o.~~.S~~~~',
      '~.S~~.~#...#R~',
      '~.~~~.~..~.H~~',
      '~#..~#~..~#~~~',
    ],
  },
  {
    name: 'Drifting Fog', sub: '流雾', par: 115, residual: 5, drift: true,
    teach: 'Tonight the fog itself is moving. Watch the banks drift across your road and time the beam between them.',
    map: [
      'L~~..~~~R..~~~',
      '~~#.~~F#~.o.~~',
      'K#...#F~.#.F~~',
      '~.~~~..~.~~.~~',
      '~.#~~..CFF...X',
      '~.~~o.~~.#~~~~',
      '~.#~~.~#...#R~',
      '~.~~~.~..~.H~~',
      '~#..~#~..~#~~~',
    ],
  },
  {
    name: 'Rooftop Crossing', sub: '屋脊', par: 120, residual: 5, rooftops: true,
    teach: 'The tide is over the quay: tonight the road runs roof to roof, and the light-bridges span the alleys between.',
    map: [
      'L~~..~~~R..~~~',
      '~~#.~~.H~.o.~~',
      'K#...#.~.#..#~',
      '~.~~~..~.~~.~~',
      '~.#~~..C.....X',
      '~.~~o.~~.#~~~~',
      'R#.#~~.~#...##',
      '~.~~~.~..~.H~~',
      '~#..~#~..~#~~~',
    ],
  },
  {
    name: 'Storm Night', sub: '风暴夜', par: 130, residual: 3.6, storm: true,
    teach: 'Rain in the beam, wind in the lens, and the afterglow dies fast. Short roads, quick feet, no dawdling mid-span.',
    map: [
      'L~~..~~~R..~~~',
      '~~#.~~.S~.o.~~',
      'K#...#.~.#..H~',
      '~.~~~..~.~~.~~',
      '~.#~~..CG....X',
      '~.~~o.~~.S~~~~',
      '~.S~~.~#...#R~',
      '~.~~~.~..~.H~~',
      '~#..~#~..~#~~~',
    ],
  },
  {
    name: 'Dawn Watch', sub: '黎明守望', par: 160, residual: 5, dawn: true, drift: true,
    teach: 'Everything the harbour taught you, one last time — gate, mirror, fog and sail — and dawn coming up behind the exit.',
    map: [
      '#~~..~~~R..~~~',
      '~~#.~~.SH~.#X~',
      'K#...#.~H~.~~~',
      '~.~~~..~H#.~~~',
      'L.#~~F.CG.M~~~',
      '~.~~o.~~H~~~~~',
      '~.#~~.~~H~~~~~',
      '~.~~~.~~H~~~~~',
      '~#..~#~~H~~~~~',
    ],
  },
];

export const SOLID = new Set(['#', 'K', 'X', 'C', '*']);
export const BRIDGE = new Set(['.', 'F', 'G', 'o']);
export const BLOCKERS = new Set(['H', 'S', 'L']); // tall: cut the beam
export const IMPASSABLE = new Set(['H', 'S', 'R', 'L', 'M', 'N', 'P', '~']);

export function parseLevel(index) {
  const def = LEVELS[index];
  const rows = def.map;
  const h = rows.length;
  const w = rows[0].length;
  const cells = [];
  let start = null;
  let exit = null;
  let lighthouse = null;
  const oils = [];
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const ch = rows[y][x];
      cells.push(ch);
      if (ch === 'K') start = { x, y };
      if (ch === 'X') exit = { x, y };
      if (ch === 'L') lighthouse = { x, y };
      if (ch === 'o' || ch === '*') oils.push({ x, y });
    }
  }
  return { ...def, index, w, h, cells, start, exit, lighthouse, oils };
}

export const cellAt = (level, x, y) =>
  x < 0 || y < 0 || x >= level.w || y >= level.h ? '~' : level.cells[y * level.w + x];

// Static reachability: bridge cells count as walkable (they are, while lit).
export function floodReachable(level) {
  const seen = new Set();
  const queue = [level.start];
  seen.add(level.start.y * level.w + level.start.x);
  while (queue.length) {
    const { x, y } = queue.pop();
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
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
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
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
