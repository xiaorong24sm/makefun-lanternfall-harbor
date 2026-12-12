// Lanternfall Harbor — make.fun hand-in program (Node 22, standard library
// only). The game itself is the static site under game/ (Canvas 2D, ES
// modules, no library, no network request, plays offline in desktop
// Chrome). This program copies game/ and screenshots/ beside this file to
// /output — MAKEFUN_OUTPUT_DIR stands in for /output outside the grader —
// and writes /output/dossier.json with the vendored make.fun library,
// byte-for-byte deterministic across runs.
//
// Local check:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: dossier text 160 KiB, at most 4 screenshots of at
// most 256 KiB, game/ at most 993 entries and 48 MiB, paths at most 1000
// UTF-8 bytes.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('Lanternfall Harbor: game/, screenshots/ and dossier.json written to', out);
} catch (err) {
  if (err instanceof DossierError) {
    console.error('Lanternfall Harbor: no dossier.json written:', err.message);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
