// Saves fresh screenshots of the home page and a busy lobby (for the README or the project files).
//   node tests/screens.mjs <output-folder>
import http from 'node:http';
import { readFile, mkdir } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const { chromium } = createRequire(import.meta.url)('playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const OUT = process.argv[2] || 'screens';
await mkdir(OUT, { recursive: true });
const MOCK = await readFile(join(ROOT, 'tests/mock-peer.js'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.woff2': 'font/woff2' };
const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/vendor/peerjs.min.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(MOCK); }
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(body); } catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 2 });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const tab = async (name) => { const p = await ctx.newPage(); await p.addInitScript((n) => { localStorage.setItem('gn-name', n); localStorage.setItem('gn-howto-seen', '{"all":1}'); }, name); return p; };

const home = await tab('Shouraya');
await home.goto(BASE + '/'); await sleep(1200);
await home.screenshot({ path: `${OUT}/home.png` });
await home.screenshot({ path: `${OUT}/home-full.png`, fullPage: true });

// A lobby with four friends, a couple of games already won, and Ring Rumble picked.
await home.click('#create-btn'); await home.waitForSelector('#screen-room:not(.hidden)');
const code = (await home.textContent('#room-code')).trim();
const guests = [];
for (const n of ['Maya', 'Arjun', 'Zoe']) { const g = await tab(n); await g.goto(`${BASE}/?room=${code}`); await g.click('#join-btn'); await g.waitForSelector('#screen-room:not(.hidden)'); guests.push(g); }
for (let round = 0; round < 2; round++) {
  await home.click('[data-pick="chess"]'); await sleep(200); await home.click('#start-btn');
  await guests[0].waitForSelector('#game-root .chs-pc'); await sleep(400);
  const loser = (await home.$eval('.chs-bottom', (e) => e.textContent.includes('(you)'))) ? guests[0] : home;
  for (let k = 0; k < 4 && !(await home.isVisible('#next-bar')); k++) { await loser.click('.chs-resign'); await sleep(400); }
  await home.click('[data-vote="lobby"]'); for (const g of guests) await g.click('[data-vote="lobby"]').catch(() => {});
  await home.waitForSelector('#picker:not(.hidden)'); await sleep(300);
}
await home.click('[data-pick="wrestling"]'); await sleep(300);
await guests[0].click('#start-btn'); await guests[1].click('#start-btn');
await guests[0].fill('#chat-input', 'rematch after this?'); await guests[0].press('#chat-input', 'Enter');
await sleep(1200);
await home.evaluate(() => window.scrollTo(0, 0));
await home.screenshot({ path: `${OUT}/lobby.png` });
await home.screenshot({ path: `${OUT}/lobby-full.png`, fullPage: true });
await browser.close(); server.close();
console.log('saved to', OUT);
