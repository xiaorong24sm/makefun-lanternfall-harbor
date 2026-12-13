# Lanternfall Harbor — turn the lighthouse beam to lay the road, walk it before the light dies

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/xiaorong24sm/makefun-lanternfall-harbor/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/xiaorong24sm/makefun-lanternfall-harbor/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

**Turn the lighthouse beam to lay the road, then walk it before the light
dies.** You are the night keeper of a fog-bound harbour: fog-water only
holds your weight while the beam is on it, so you crystallise bridges out
of light, cross on their fading afterglow, dodge the red warden patrolling
the road, and reach the vermilion EXIT gate.

**124 nights in 4 acts · 20x13 mazes · 66 warden patrols · mirrors,
prisms, sail-shadow, fog banks, tide gates, storm, twin portal rings
and ice slicks · 8 keeper tools · 372 lamps to earn** (finish, gather
every oil flask, beat par), plus a **Daily Harbor**, scored **Endless
Fog** and a three-leg **Time Trial**. Every run is timed, step-counted
and charted on a harbour map that fills as you walk, with your gold
route drawn across it. Six night palettes cycle across the watch, so
no two neighbouring nights share a sky.

Entered in the make.fun bounty
[Make the best maze game](https://make.fun/bounty/best-maze-game-20261212-1200).

## How to play

- **Aim the beam** — mouse, or `Q` / `E`. The lens is heavy: it swings with
  inertia, so lead your turns.
- **Walk** — `WASD`, arrow keys, or click a neighbouring cell. Hold a
  direction to keep walking cell to cell; a tap mid-stride is buffered
  and runs at the next cell.
- **Undo** `U` · **Restart** `R` · **Pause** `Esc` / `P` (or the
  console's pause chip) · **Mute** `M` ·
  **Volume** `+`/`-` · **Tab** cycles every button and tool slot,
  **Enter** activates the focused one (double focus ring).
- **Tools `1`–`8`** (or click the slot): Anchor checkpoint, Prism Shard
  beam fork, Oil Draught, Fog Bell, Tide Wedge, Gull Decoy, Chart
  Flare, Swift Boots. Every console chip carries its drawn icon and
  name; hover, keyboard focus or pause shows what it does. Limited
  charges, refilled every night; no night needs them, every night
  rewards them.
- Bridges keep a fading **afterglow** for a few seconds after the beam
  leaves. If the road melts under you, you splash back to the last lamp
  with a +5s penalty.
- On fifty-four nights **red wardens patrol** the road (66 patrols,
  dashed red beats, WARDEN tags, and a dotted NEXT preview of where
  each will stand). They never leave their beats and never block them
  for good — time the gap, or be marched back to the last lamp with
  the same +5s penalty.
- **Oil flasks** lengthen the afterglow. **Mirrors** fold the beam around
  corners, a **prism** forks it in two, **sails and rooftops** cut it with
  shadow, **fog banks** drink it and shorten its reach, and **tide gates**
  only stand open while light itself holds them.
- From floor 4, **twin violet portal rings** (47 nights) jump you across
  the harbour — a shortcut, never a requirement — and **ice slicks**
  (37 nights) slide you in a straight line until stone stops you.
- In the **last 10% before par** the timer pulses, the harbour edges
  darken and a heartbeat joins the score; over par, one low toll and calm.
- **Comfort**: shake, flash and sound-volume toggles on the title and
  pause screens, saved with your progress. Reduced shake/flash also
  follows your system's `prefers-reduced-motion` until you choose by
  hand; it removes shake, hit-stop and the full-screen flash and
  thins particles and popup motion, while the words, rings and
  sounds that carry the information stay. Feedback is tiered
  (tiny footfall · small oil/tool · big portal/catch · huge gate),
  the HUD never shakes, and no signal is colour alone — wardens are
  triangles on the chart, oil is a diamond, ice is hatched, spent
  tools say so, and locked floors are hatched and labelled.
- Every run is **timed and counted** (time, steps, oil), charted on a
  **harbour map that fills as you explore**, and rated 1–3 lamps:
  finish, gather every flask, beat par.

## The one hundred and twenty-four nights

124 harbours of 20×13, organised as **twelve floors** — a tower of
harbours, each floor themed with its own palette, mechanic focus and
lamp tally on the title screen (Floor x/12, Night y/124). Clearing a
floor's last night settles the floor and opens the next; difficulty
rises floor by floor (mechanic tier, warden density, afterglow):

- **Floor 1 · First Light (1-11)** — the beam, afterglow, first warden.
- **Floor 2 · Mirror Coast (12-22)** — mirrors, prisms, tide gates.
- **Floor 3 · Prism Deepening (23-33)** — storm, drift, two wardens.
- **Floor 4 · Violet Rings (34-44)** — portal rings arrive (night 37).
- **Floor 5 · Icebound Quays (45-54)** — ice slicks (night 38), fog.
- **Floor 6 · Warden's Stairs (55-64)** — warden beats thicken.
- **Floor 7 · Storm Ledger (65-74)** — storm light, short afterglow.
- **Floor 8 · Fog Customs (75-84)** — drifting fog and tide gates.
- **Floor 9 · Teeth of the Tide (85-94)** — sail, fog, gate, warden.
- **Floor 10 · Ember Watch (95-104)** — oil rounds and rooftops.
- **Floor 11 · Violet Squall (105-114)** — portals and ice in storm.
- **Floor 12 · The Last Dawn (115-124)** — everything at once, ending
  at The Last Dawn: fog, gate, sail, portal, ice and two wardens.

## Modes

- **Daily Harbor** — one seeded harbour per calendar date, the same for
  every keeper, with your best lamps and time kept.
- **Endless Fog** — harbour after harbour, each deeper: oil, chart and
  speed build the score, falls and wardens tax it, best score kept.
- **Time Trial** — three seeded harbours back to back on one clock,
  the same course all week, best total kept.

## Running it

The game is a static site with no build step and no network requests:
serve `game/` with any static file server and open `index.html` in a
desktop browser, or just open the file. Everything — isometric harbour,
lighthouse, boats, beam, rain, harbour audio — is procedural Canvas 2D and
WebAudio in `game/src/`, split by job (guardian, chart and tools included):

| File | Job |
| --- | --- |
| `game/src/main.js` | state, input, beam inertia, residual, scoring |
| `game/src/levels.js` | the eighteen hand-built nights, cell legend, reachability |
| `game/src/generator.js` | seeded generation: nights 19-124, 12 floors, Daily/Endless/Trial, solvability gate |
| `game/src/decision.js` | shortest-road decision preview: exit steps, junction options, portal savings |
| `game/src/tools.js` | the eight keeper tools: keys, counts, durations |
| `game/src/beam.js` | cone ray-marching: mirrors, prism, shadow, fog |
| `game/src/render-world.js` | isometric diorama: lighthouse, houses, boats, single-source cast shadows, three-layer atmospheric depth, multiply lighting map (additive glow reserved for lens, keeper lantern and exit) |
| `game/src/guardian.js` | warden patrols: beats, timing, catch rule |
| `game/src/hud.js` | objective banner, one-band keeper's console (big numbers, decision line, icon + effect tool chips), harbour chart, lighthouse-and-keeper title hero over the floor tower, pause tool glossary, dawn rating, safe-area layout, focus ring, contrast-checked labels |
| `game/src/render-fx.js` | tiered juice table + comfort scaling, particles/rings, beam-lit rain, grain and vignette |
| `game/src/audio.js` | synthesised score (pad, bass, melody; calm/storm/dawn moods), surf, foghorn, chimes, victory bells |
| `game/src/prng.js` | seeded randomness and easing |

Tests: `node tests/validate.mjs` (191 harbours: all 124 nights plus
Daily/Endless/Trial samples), `node tests/logic.mjs`,
`node tests/browser.mjs` (headless Chrome: walking, all eight tools,
portal teleport, ice slide, floor paging, mode transitions),
`node tests/solve.mjs` (autoplayer walks all 124 nights: every flask,
no falls, no catches) and
`node tests/shots.mjs` (retakes the four 1280×720 screenshots).

`node main.ts` (Node ≥ 22.18) hands the entry in: it copies `game/` and
`screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes
`dossier.json` via `vendor/makefun-game.ts`.

## Usage

Play it in a desktop browser — no install, no build step, no network:

```sh
# from the repository root, either serve the game folder...
python3 -m http.server 8000 --directory game
# ...then open http://localhost:8000/  (or simply open game/index.html)
```

Controls: mouse or `Q`/`E` aims the lighthouse beam, `WASD` / arrow
keys (or clicking a neighbouring cell) walks, `1`–`8` fires a keeper
tool, `U` undoes, `R` restarts the night, `Esc`/`P` pauses, `M` mutes,
`+`/`-` sets volume, and `Tab` + `Enter` drives every button and tool
slot from the keyboard. The gold verdict pill in the console always
prices the junction for you — for example `EAST → EXIT 6 · WEST 8 (+2)`
means east reaches the gate in 6 steps while west takes 8.

Verify a checkout before trusting it:

```sh
node tests/validate.mjs   # 191 harbours: connectivity, oil, lightability
node tests/logic.mjs      # generator, tools, warden preview
node tests/solve.mjs      # autoplayer walks all 124 nights clean
node tests/shots.mjs      # retakes the four 1280x720 screenshots
```

Package the make.fun entry bundle (copies `game/` and `screenshots/`
to `/output`, or `$MAKEFUN_OUTPUT_DIR`, and writes `dossier.json`):

```sh
node main.ts              # Node >= 22.18
```

## Licence

MIT — see [LICENSE](LICENSE).
