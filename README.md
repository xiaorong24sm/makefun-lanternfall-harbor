# Lanternfall Harbor — turn the lighthouse beam to lay the road, walk it before the light dies

[![make.fun bounty](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/xiaorong24sm/makefun-lanternfall-harbor/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/xiaorong24sm/makefun-lanternfall-harbor/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200)

**Turn the lighthouse beam to lay the road, then walk it before the light
dies.** You are the night keeper of a fog-bound harbour: fog-water only
holds your weight while the beam is on it, so you crystallise bridges out
of light, cross on their fading afterglow, dodge the red warden patrolling
the road, and reach the vermilion EXIT gate.

**18 nights · 20x13 mazes · 8 warden patrols · mirrors, prisms,
sail-shadow, fog banks, tide gates and storm · 54 lamps to earn**
(finish, gather every oil flask, beat par). Every run is timed,
step-counted and charted on a harbour map that fills as you walk, with
your gold route drawn across it.

Entered in the make.fun bounty
[Make the best maze game](https://make.fun/bounty/best-maze-game-20261212-1200).

## How to play

- **Aim the beam** — mouse, or `Q` / `E`. The lens is heavy: it swings with
  inertia, so lead your turns.
- **Walk** — `WASD`, arrow keys, or click a neighbouring cell. Hold a
  direction to keep walking cell to cell; a tap mid-stride is buffered
  and runs at the next cell.
- **Undo** `U` · **Restart** `R` · **Pause** `Esc` · **Mute** `M`.
- Bridges keep a fading **afterglow** for a few seconds after the beam
  leaves. If the road melts under you, you splash back to the last lamp
  with a +5s penalty.
- On eight nights a **red warden patrols** a stretch of the main road
  (dashed red beat, WARDEN tag). He never leaves his beat and never
  blocks it for good — time the gap, or be marched back to the last
  lamp with the same +5s penalty.
- **Oil flasks** lengthen the afterglow. **Mirrors** fold the beam around
  corners, a **prism** forks it in two, **sails and rooftops** cut it with
  shadow, **fog banks** drink it and shorten its reach, and **tide gates**
  only stand open while light itself holds them.
- In the **last 10% before par** the timer pulses, the harbour edges
  darken and a heartbeat joins the score; over par, one low toll and calm.
- Every run is **timed and counted** (time, steps, oil), charted on a
  **harbour map that fills as you explore**, and rated 1–3 lamps:
  finish, gather every flask, beat par.

## The eighteen nights

Eighteen 20×13 harbours, each a full maze of quays, roofs and fog-water.

First Light → Residual Glow → The Mirror Quay → Sail Shadow → Fog Bank →
Double Reflection → Prism Mirror → Prism Split → Tidegate Toll →
Gate in the Fog → Drifting Fog → Sails over Rooftops → Rooftop Crossing →
Storm Mirrors → Storm Night → The Oilkeeper's Round → Harbor of Teeth →
Dawn Watch. Each night teaches one new way the light can betray or save
you — mirrors, prisms, sail-shadow, fog, tide gates, storm — then the
combination nights stack them, and the last combines them all at dawn.

## Running it

The game is a static site with no build step and no network requests:
serve `game/` with any static file server and open `index.html` in a
desktop browser, or just open the file. Everything — isometric harbour,
lighthouse, boats, beam, rain, harbour audio — is procedural Canvas 2D and
WebAudio in `game/src/`, split by job (guardian, chart and tools included):

| File | Job |
| --- | --- |
| `game/src/main.js` | state, input, beam inertia, residual, scoring |
| `game/src/levels.js` | the eighteen hand-built nights and their validation |
| `game/src/beam.js` | cone ray-marching: mirrors, prism, shadow, fog |
| `game/src/render-world.js` | isometric diorama: lighthouse, houses, boats |
| `game/src/guardian.js` | warden patrols: beats, timing, catch rule |
| `game/src/hud.js` | objective banner, stat bricks, tools row, harbour chart, title/pause/rating |
| `game/src/render-fx.js` | particles, beam-lit rain, grain and vignette |
| `game/src/audio.js` | synthesised score (pad, bass, melody; calm/storm/dawn moods), surf, foghorn, chimes, victory bells |
| `game/src/prng.js` | seeded randomness and easing |

`node main.ts` (Node ≥ 22.18) hands the entry in: it copies `game/` and
`screenshots/` to `/output` (or `$MAKEFUN_OUTPUT_DIR`) and writes
`dossier.json` via `vendor/makefun-game.ts`.

## Licence

MIT — see [LICENSE](LICENSE).
