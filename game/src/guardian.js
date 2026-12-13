// The harbour wardens: visible pressure you can plan around.
//
// On seven of the eighteen nights a red-coated warden patrols a short,
// fixed stretch of the main road, back and forth at a steady walking
// pace. He never leaves his beat, never speeds up and never blocks a
// cell for good — the road is always passable if you time the gap —
// but if he catches you on his cell you are marched back to the last
// checkpoint lamp with a +5s penalty, exactly like falling in.
//
// Patrols are pure functions of run time, so the picture, the rules
// and the tests all agree: same second, same warden, every run.

export const GUARDIAN_SPEED = 0.72; // cells per second, a slow patrol

// Beat endpoints are inclusive cell coordinates on the main road,
// clear of the keeper start, checkpoints and the exit gate.
export const GUARDIAN_PATROLS = {
  3: [{ from: [13, 5], to: [16, 5], phase: 0.0 }],   // Sail Shadow
  6: [{ from: [11, 5], to: [14, 5], phase: 0.35 }],  // Prism Mirror
  7: [{ from: [11, 5], to: [14, 5], phase: 0.6 }],   // Prism Split
  9: [{ from: [13, 5], to: [16, 5], phase: 0.2 }],   // Gate in the Fog
  12: [{ from: [13, 5], to: [16, 5], phase: 0.5 }],  // Rooftop Crossing
  14: [{ from: [13, 5], to: [16, 5], phase: 0.15 }], // Storm Night
  15: [{ from: [13, 5], to: [16, 5], phase: 0.45 }], // The Oilkeeper's Round
  17: [{ from: [11, 5], to: [13, 5], phase: 0.3 }],  // Dawn Watch
};

export const GUARDIAN_NIGHTS = Object.keys(GUARDIAN_PATROLS).length;

export function guardiansForLevel(index) {
  return GUARDIAN_PATROLS[index] || [];
}

// Where a warden stands at run time t: {x, y} in cell coordinates
// (fractional while walking), plus facing for the renderer.
export function guardianAt(patrol, t) {
  const [x1, y1] = patrol.from;
  const [x2, y2] = patrol.to;
  const span = Math.hypot(x2 - x1, y2 - y1);
  if (span === 0) return { x: x1, y: y1, face: 1, moving: false };
  const leg = span / GUARDIAN_SPEED; // seconds one way
  const cycle = ((t / leg + (patrol.phase || 0)) % 2 + 2) % 2;
  const f = cycle < 1 ? cycle : 2 - cycle;
  // Ease the turn at each end of the beat: he pauses a breath, turns,
  // and sets off again, so the catch window is readable.
  const eased = f * f * (3 - 2 * f);
  return {
    x: x1 + (x2 - x1) * eased,
    y: y1 + (y2 - y1) * eased,
    face: (cycle < 1 ? Math.sign(x2 - x1) : Math.sign(x1 - x2)) || 1,
    moving: true,
  };
}

// Caught when the warden's body is on the keeper's cell. The radius
// is under half a cell, so brushing past on a neighbouring cell —
// or slipping behind him — is always safe.
export function guardianCatches(patrol, t, keeper) {
  const g = guardianAt(patrol, t);
  return Math.hypot(g.x - keeper.x, g.y - keeper.y) < 0.42;
}
