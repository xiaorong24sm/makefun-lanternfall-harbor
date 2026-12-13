// The keeper's tool belt: eight real, limited tools on keys 1-8.
//
// Every tool does something the simulation actually honours (main.js
// implements the effects; this file is the shared definition so the HUD,
// the input handler and the tests all read the same belt):
//
//   1 Anchor        drop a checkpoint anchor on solid stone under you
//   2 Prism Shard   fork the beam: a second cone at +32 degrees, 8s
//   3 Oil Draught   afterglow +2.5s at once
//   4 Fog Bell      fog stops drinking the beam and drift clears, 10s
//   5 Tide Wedge    tide gates stand open without light, 10s
//   6 Gull Decoy    wardens stop and stare at the gull, 6s
//   7 Chart Flare   chart a wide circle of harbour around you
//   8 Swift Boots   walk a cell in two-thirds the time, 8s
//
// Counts refill every night. Tools never gate progress — every harbour
// is beatable bare-handed — they buy margin, speed and score.

export const TOOLS = [
  { id: 'anchor', name: 'ANCHOR', key: '1', count: 2, seconds: 0,
    blurb: 'checkpoint' },
  { id: 'prism', name: 'PRISM SHARD', key: '2', count: 2, seconds: 8,
    blurb: 'fork beam' },
  { id: 'oil', name: 'OIL DRAUGHT', key: '3', count: 2, seconds: 0,
    blurb: '+2.5s glow' },
  { id: 'bell', name: 'FOG BELL', key: '4', count: 2, seconds: 10,
    blurb: 'fog lets go' },
  { id: 'wedge', name: 'TIDE WEDGE', key: '5', count: 2, seconds: 10,
    blurb: 'gates open' },
  { id: 'decoy', name: 'GULL DECOY', key: '6', count: 2, seconds: 6,
    blurb: 'wardens stare' },
  { id: 'flare', name: 'CHART FLARE', key: '7', count: 1, seconds: 0,
    blurb: 'chart area' },
  { id: 'boots', name: 'SWIFT BOOTS', key: '8', count: 2, seconds: 8,
    blurb: 'walk faster' },
];

export function freshToolBelt() {
  const belt = {};
  for (const tool of TOOLS) belt[tool.id] = tool.count;
  return belt;
}

export const toolByKey = (key) => TOOLS.find((tool) => tool.key === key) || null;
export const toolById = (id) => TOOLS.find((tool) => tool.id === id) || null;
