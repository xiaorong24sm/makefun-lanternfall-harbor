// Build the single-file play version: game/index.html shell with every
// module concatenated in dependency order, imports/exports stripped.
// Usage: node tests/make-play.mjs [output.html]
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ORDER = ['prng.js', 'generator.js', 'levels.js', 'guardian.js',
  'beam.js', 'tools.js', 'decision.js', 'audio.js', 'render-world.js',
  'render-fx.js', 'hud.js', 'main.js'];

const parts = ORDER.map((name) => {
  const src = readFileSync(join(root, 'game/src', name), 'utf8')
    .replace(/^import .*;$/gm, '')
    .replace(/^export \{[^}]*\};?$/gm, '')
    .replace(/^export (?=(const|let|function|class) )/gm, '');
  return `// ---- ${name} ----\n${src}`;
});
const script = `"use strict";\n${parts.join('\n')}`;
new vm.Script(script); // syntax check before writing anything

const shell = readFileSync(join(root, 'game/index.html'), 'utf8');
const html = shell.replace(
  '<script type="module" src="./src/main.js"></script>',
  `<script>\n${script}\n</script>`);
if (html === shell) throw new Error('index.html script tag not found');

const out = process.argv[2] ||
  join(root, '..', 'makefun-lanternfall-harbor-meta', 'Lanternfall-Harbor-play.html');
writeFileSync(out, html);
console.log(`play bundle: ${out} (${Math.round(html.length / 1024)} KiB, ${ORDER.length} modules)`);
