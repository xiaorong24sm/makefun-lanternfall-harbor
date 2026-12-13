// Retake the four entry screenshots: honest renders of the real game in
// photo mode (keeper placed on real road cells, real chart, real HUD).
// 1280x720 JPEG, each at most 256 KiB. Run: node tests/shots.mjs
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { launch } from './cdp.mjs';

const OUT = join(dirname(fileURLToPath(import.meta.url)), '..', 'screenshots');
const SHOTS = [
  // Climax: night 124, The Last Dawn — portal ring, warden, EXIT ahead.
  ['01-cover.jpg', '?shot=1&level=123&px=13&py=6&beam=18&steps=38&time=171&oil=3&chart=4&prism=6.4&sweep=14'],
  // Harbour chart + portal rings + anchor + gold route, night 37.
  ['02-chart.jpg', '?shot=1&level=36&px=10&py=7&beam=20&steps=34&time=168&oil=3&chart=4.4&anchor=1&anchorx=4&anchory=4&sweep=10'],
  // Title: Floor 12 page (nights 114-124), four modes, true volume numbers.
  ['03-nights.jpg', '?shot=1&title=1&level=0&page=11'],
  // Dawn rating: night 124 complete, three lamps.
  ['04-dawn.jpg', '?shot=1&level=123&px=18&py=6&beam=18&steps=44&time=196&oil=4&chart=4.2&complete=1'],
];
const page = await launch();
try {
  for (const [name, query] of SHOTS) {
    await page.goto(query);
    const bytes = await page.shot(join(OUT, name), 84);
    // A near-empty JPEG means the shutter fired before first paint;
    // fail loudly instead of shipping a blank entry screenshot.
    const blank = bytes < 20480;
    console.log(name, `${Math.round(bytes / 1024)} KiB`,
      blank ? 'BLANK?' : bytes <= 262144 ? 'OK' : 'OVER 256 KiB');
    if (bytes > 262144 || blank) process.exitCode = 1;
  }
  if (page.errors().length) {
    console.log('page errors:', page.errors());
    process.exitCode = 1;
  }
} finally {
  await page.close();
}
