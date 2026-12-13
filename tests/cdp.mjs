// Minimal CDP driver for headless-Chrome tests and screenshots.
// Serves game/ locally, launches Chrome (CHROME_BIN, Playwright cache,
// or the system Chromium), and exposes goto / evaluate / screenshot.
import { createServer } from 'node:http';
import { readFile, writeFile, readdir } from 'node:fs/promises';
import { spawn } from 'node:child_process';
import { extname, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homedir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', 'game');

async function findChrome() {
  if (process.env.CHROME_BIN) return process.env.CHROME_BIN;
  const cache = join(homedir(), '.cache', 'ms-playwright');
  try {
    for (const entry of await readdir(cache)) {
      if (entry.startsWith('chromium-')) {
        return join(cache, entry, 'chrome-linux64', 'chrome');
      }
    }
  } catch { /* fall through */ }
  return '/opt/meta-chromium/chrome';
}

export async function launch() {
  const mime = { '.html': 'text/html', '.js': 'text/javascript' };
  const server = createServer(async (req, res) => {
    const path = req.url.split('?')[0] === '/' ? '/index.html' : req.url.split('?')[0];
    try {
      const data = await readFile(join(ROOT, path));
      res.writeHead(200, { 'content-type': mime[extname(path)] || 'text/plain' });
      res.end(data);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const chrome = spawn(await findChrome(), [
    '--headless=new', '--disable-gpu', '--no-sandbox',
    '--remote-debugging-port=0', '--window-size=1280,720', 'about:blank',
  ], { stdio: ['ignore', 'pipe', 'pipe'] });
  const wsUrl = await new Promise((resolve, reject) => {
    let buf = '';
    chrome.stderr.on('data', (d) => {
      buf += d;
      const m = buf.match(/DevTools listening on (ws:\/\/\S+)/);
      if (m) resolve(m[1]);
    });
    setTimeout(() => reject(new Error(`chrome timeout: ${buf.slice(0, 300)}`)), 20000);
  });
  const ws = new WebSocket(wsUrl);
  await new Promise((r) => ws.addEventListener('open', r, { once: true }));
  let id = 0;
  const pending = new Map();
  const events = [];
  ws.addEventListener('message', (e) => {
    const msg = JSON.parse(e.data);
    if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
    else events.push(msg);
  });
  const send = (method, params = {}, sessionId) => new Promise((resolve) => {
    const mid = ++id;
    pending.set(mid, resolve);
    ws.send(JSON.stringify({ id: mid, method, params, ...(sessionId ? { sessionId } : {}) }));
  });
  const { result: { targetId } } = await send('Target.createTarget', { url: 'about:blank' });
  const { result: { sessionId } } = await send('Target.attachToTarget', { targetId, flatten: true });
  const S = (m, p) => send(m, p, sessionId);
  await S('Page.enable');
  await S('Runtime.enable');
  await S('Emulation.setDeviceMetricsOverride',
    { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
  return {
    async goto(query) {
      events.length = 0;
      await S('Page.navigate', { url: `http://127.0.0.1:${port}/index.html${query}` });
      await new Promise((r) => setTimeout(r, 900));
    },
    async resize(width, height, deviceScaleFactor = 1) {
      await S('Emulation.setDeviceMetricsOverride',
        { width, height, deviceScaleFactor, mobile: width < height });
      await new Promise((r) => setTimeout(r, 350));
    },
    async ev(expr) {
      const r = await S('Runtime.evaluate',
        { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.result?.exceptionDetails) {
        throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 700));
      }
      return r.result?.result?.value;
    },
    async shot(path, quality = 84) {
      const r = await S('Page.captureScreenshot',
        { format: 'jpeg', quality, captureBeyondViewport: false });
      const buf = Buffer.from(r.result.data, 'base64');
      await writeFile(path, buf);
      return buf.length;
    },
    errors() {
      return events
        .filter((e) => e.method === 'Runtime.exceptionThrown')
        .map((e) => JSON.stringify(e).slice(0, 300));
    },
    async close() { ws.close(); chrome.kill(); server.close(); },
  };
}
