// Automated multiplayer tests: opens real browser tabs that play together in one room.
// PeerJS is swapped for tests/mock-peer.js, so no network is needed.
//   node tests/run.mjs            run everything
//   node tests/run.mjs chess ludo only those games (plus the room tests)
// Set SHOTS=dir to save screenshots of each game.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { chromium } = require('playwright');
const ROOT = fileURLToPath(new URL('..', import.meta.url));
const MOCK = await readFile(join(ROOT, 'tests/mock-peer.js'));
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json' };

const server = http.createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  if (path === '/vendor/peerjs.min.js') { res.writeHead(200, { 'content-type': 'text/javascript' }); return res.end(MOCK); }
  const file = normalize(join(ROOT, path === '/' ? 'index.html' : path));
  if (!file.startsWith(ROOT)) { res.writeHead(403); return res.end(); }
  try { const body = await readFile(file); res.writeHead(200, { 'content-type': TYPES[extname(file)] || 'application/octet-stream' }); res.end(body); }
  catch { res.writeHead(404); res.end(); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const BASE = `http://127.0.0.1:${server.address().port}`;
const BASE_FILE = new URL('..', import.meta.url).href;

const browser = await chromium.launch({ args: ['--use-gl=swiftshader', '--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required'] });
const only = process.argv.slice(2);
const results = [];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function tab(ctx, name) {
  const page = await ctx.newPage();
  page.errors = [];
  page.on('pageerror', (e) => page.errors.push(String(e.stack || e)));
  page.on('console', (m) => { if (m.type() === 'error' && !/favicon|404|Failed to load resource/.test(m.text())) page.errors.push(m.text()); });
  await page.addInitScript((n) => { try { localStorage.setItem('gn-name', n); localStorage.setItem('gn-howto-seen', '{"all":1}'); } catch {} }, name);
  await page.setViewportSize({ width: 1280, height: 800 });
  return page;
}
async function createRoom(page) {
  await page.goto(BASE + '/');
  await page.click('#create-btn');
  await page.waitForSelector('#screen-room:not(.hidden)', { timeout: 8000 });
  return (await page.textContent('#room-code')).trim();
}
async function joinRoom(page, code) {
  await page.goto(`${BASE}/?room=${code}`);
  await page.click('#join-btn');
  await page.waitForSelector('#screen-room:not(.hidden)', { timeout: 10000 });
}
const inGame = (page, ms = 10000) => page.waitForSelector('#game-area:not(.hidden) #game-root > *:not(.loading)', { timeout: ms });

async function startGame(host, id, opts = {}) {
  await host.click(`[data-pick="${id}"]`);
  await sleep(300);
  for (const [k, v] of Object.entries(opts)) await host.click(`.opt[data-key="${k}"][data-id="${v}"]`);
  await host.click('#start-btn');
}

// Per game: a check that the game is really running on a page (state arrived and drawn).
const CHECK = {
  sketch: '.sk-word, .sk-canvas, canvas',
  turf: 'canvas',
  racer: '.tr canvas',
  blaster: '.ba3-view canvas',
  chess: '.chs-board .chs-pc',
  ludo: '.lu-tokens .lu-tok',
  snakes: '.lu-tokens .sl-tok',
  darts: 'canvas',
  archery: 'canvas',
  brawlball: 'canvas',
  stickman: 'canvas',
  wrestling: 'canvas',
};
const GAMES = Object.keys(CHECK);
const visible = (page, sel) => page.waitForSelector(sel, { state: 'visible', timeout: 6000 });
// Extra checks after the refresh and the watcher: the guest is playing again, the watcher is watching.
const EXTRA = {
  racer: async (a, b, c) => {
    await step('refreshed racer is racing', b.waitForFunction(() => /^LAP|FINISHED/.test(document.querySelector('.tr-lap').textContent), null, { timeout: 6000 }));
    await step('late arrival watches the race', c.waitForFunction(() => document.querySelector('.tr-lap').textContent === 'WATCHING', null, { timeout: 6000 }));
    await step('watching badge', visible(c, '#watch-pill'));
  },
  blaster: async (a, b) => {
    await step('refreshed player is alive', b.waitForFunction(() => document.querySelector('.ba3-dead').classList.contains('hidden') && +document.querySelector('.ba-hp b').textContent > 0, null, { timeout: 6000 }));
  },
  chess: async (a, b, c) => { await step('watching badge', visible(c, '#watch-pill')); await step('players have no badge', a.waitForSelector('#watch-pill.hidden', { state: 'attached' })); },
  ludo: async (a, b, c) => step('watching badge', visible(c, '#watch-pill')),
  snakes: async (a, b, c) => step('watching badge', visible(c, '#watch-pill')),
  darts: async (a, b, c) => step('watching badge', visible(c, '#watch-pill')),
  stickman: async (a, b, c) => step('watching badge', visible(c, '#watch-pill')),
  wrestling: async (a, b, c) => step('watching badge', visible(c, '#watch-pill')),
};

// Run one step and say which step failed.
const step = async (label, p) => { try { return await p; } catch (e) { throw new Error(`${label}: ${e.message.split('\n')[0]}`); } };

async function test(name, fn) {
  if (only.length && !only.some((o) => name.includes(o))) return;
  const ctx = await browser.newContext();
  const pages = [];
  const t0 = Date.now();
  try {
    await fn(ctx, async (n) => { const p = await tab(ctx, n); pages.push(p); return p; });
    const errs = pages.flatMap((p) => p.errors);
    if (errs.length) throw new Error('Page errors:\n  ' + errs.slice(0, 5).join('\n  '));
    results.push([name, true]);
    console.log(`✓ ${name} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (e) {
    results.push([name, false, e.message]);
    console.log(`✗ ${name}\n    ${e.message.split('\n').join('\n    ')}`);
    if (process.env.SHOTS) for (const [i, p] of pages.entries()) await p.screenshot({ path: `${process.env.SHOTS}/fail-${name.replace(/\W+/g, '-')}-${i}.png` }).catch(() => {});
  } finally { await ctx.close(); }
}

/* ---------------- room tests ---------------- */
await test('room: create, join, chat', async (ctx, open) => {
  const a = await open('Ana'), b = await open('Ben');
  const code = await createRoom(a);
  await joinRoom(b, code);
  await a.waitForFunction(() => document.querySelectorAll('#player-list .chip').length === 2);
  await b.fill('#chat-input', 'hello there'); await b.press('#chat-input', 'Enter');
  await a.waitForFunction(() => document.querySelector('#chat-log').textContent.includes('hello there'));
});

await test('room: refresh keeps your seat', async (ctx, open) => {
  const a = await open('Ana'), b = await open('Ben');
  const code = await createRoom(a);
  await joinRoom(b, code);
  await b.reload();
  await b.waitForSelector('#screen-room:not(.hidden)', { timeout: 10000 });
  await a.waitForFunction(() => document.querySelectorAll('#player-list .chip:not(.away)').length === 2, null, { timeout: 10000 });
});

/* ---------------- every game: 2 players, rejoin, late watcher ---------------- */
for (const id of GAMES) {
  await test(`${id}: 2 players start, refresh, watcher joins`, async (ctx, open) => {
    const a = await open('Ana'), b = await open('Ben');
    const code = await createRoom(a);
    await joinRoom(b, code);
    await a.waitForFunction(() => document.querySelectorAll('#player-list .chip').length === 2);
    await startGame(a, id);
    await step('host in game', inGame(a)); await step('guest in game', inGame(b));
    await step('host sees game', a.waitForSelector('#game-root ' + CHECK[id], { timeout: 8000 }));
    await step('guest sees game', b.waitForSelector('#game-root ' + CHECK[id], { timeout: 8000 }));
    await sleep(1500);
    if (process.env.SHOTS) await b.screenshot({ path: `${process.env.SHOTS}/${id}.png` });
    // The guest refreshes mid-game and should land back in the same game.
    await b.reload();
    await step('guest back in game', inGame(b, 15000));
    await step('guest sees game again', b.waitForSelector('#game-root ' + CHECK[id], { timeout: 8000 }));
    await step('guest gets game state again', b.waitForFunction((g) => window.__gn && window.__gn.game === g && window.__gn.gameMsgs > 0, id, { timeout: 8000 }));
    // A third player arrives mid-game and can watch (or join in, for drop-in games).
    const c = await open('Cleo');
    await joinRoom(c, code);
    await step('watcher in game', inGame(c, 15000));
    await step('watcher sees game', c.waitForSelector('#game-root ' + CHECK[id], { timeout: 8000 }));
    await step('watcher gets game state', c.waitForFunction((g) => window.__gn && window.__gn.game === g && window.__gn.gameMsgs > 0, id, { timeout: 8000 }));
    if (EXTRA[id]) await EXTRA[id](a, b, c);
    await sleep(800);
  });
}

/* ---------------- after a game: vote on what's next ---------------- */
await test('vote: rematch after a game ends', async (ctx, open) => {
  const a = await open('Ana'), b = await open('Ben');
  const code = await createRoom(a);
  await joinRoom(b, code);
  await a.waitForFunction(() => document.querySelectorAll('#player-list .chip').length === 2);
  await startGame(a, 'chess');
  await inGame(a); await inGame(b);
  await b.waitForSelector('#game-root .chs-pc');
  await b.click('.chs-resign'); await sleep(200); await b.click('.chs-resign');
  await step('vote bar shows', visible(a, '#next-bar'));
  if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/vote.png` });
  await visible(b, '#next-bar');
  const before = await a.evaluate(() => window.__gn.gameMsgs);
  await b.click('[data-vote="again"]'); await a.click('[data-vote="again"]');
  await step('rematch starts', a.waitForFunction(() => document.querySelector('#next-bar').classList.contains('hidden') && window.__gn.game === 'chess', null, { timeout: 6000 }));
  await step('new game, no result card', a.waitForFunction(() => document.querySelector('.chs-over').classList.contains('hidden'), null, { timeout: 6000 }));
});
await test('vote: host sends everyone to another game', async (ctx, open) => {
  const a = await open('Ana'), b = await open('Ben');
  const code = await createRoom(a);
  await joinRoom(b, code);
  await a.waitForFunction(() => document.querySelectorAll('#player-list .chip').length === 2);
  await startGame(a, 'chess');
  await inGame(a); await b.waitForSelector('#game-root .chs-pc');
  await a.click('.chs-resign'); await sleep(200); await a.click('.chs-resign');
  await visible(b, '#next-bar');
  const pick = await b.getAttribute('.next-opt:nth-child(2)', 'data-vote');
  await b.click(`[data-vote="${pick}"]`);
  await a.waitForFunction((p) => document.querySelector('#vote-go').textContent.length > 8 && document.querySelector('[data-vote="' + p + '"] b').textContent === '1', pick);
  await a.click('#vote-go');
  await step('both move to the voted game', Promise.all([a, b].map((p) => p.waitForFunction((g) => window.__gn.game === g, pick, { timeout: 8000 }))));
});

/* ---------------- end-of-night awards ---------------- */
await test('awards: image and list after two games', async (ctx, open) => {
  const a = await open('Ana'), b = await open('Ben');
  const code = await createRoom(a);
  await joinRoom(b, code);
  await a.waitForFunction(() => document.querySelectorAll('#player-list .chip').length === 2);
  await startGame(a, 'chess');
  for (let round = 0; round < 2; round++) {
    await b.waitForFunction(() => document.querySelector('.chs-over') && document.querySelector('.chs-over').classList.contains('hidden') && document.querySelector('#next-bar').classList.contains('hidden'));
    await sleep(300);
    for (let k = 0; k < 4 && !(await a.isVisible('#next-bar')); k++) { await b.click('.chs-resign'); await sleep(400); }
    await step(`vote bar after game ${round + 1}`, visible(a, '#next-bar'));
    await a.click(`[data-vote="${round ? 'lobby' : 'again'}"]`); await b.click(`[data-vote="${round ? 'lobby' : 'again'}"]`);
    await a.waitForFunction(() => document.querySelector('#next-bar').classList.contains('hidden'), null, { timeout: 6000 });
  }
  await step('back in lobby', visible(b, '#picker'));
  await step('awards button', visible(b, '#awards-btn'));
  await b.click('#awards-btn');
  await step('awards list', b.waitForFunction(() => /NIGHT MVP/.test(document.querySelector('#awards-list').textContent) && /Ana/.test(document.querySelector('#awards-list').textContent)));
  await sleep(800);
  const lit = await b.evaluate(() => { const c = document.getElementById('awards-canvas'); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4000) if (d[i] + d[i + 1] + d[i + 2] > 300) n++; return n; });
  if (lit < 20) throw new Error('awards image looks blank');
  if (process.env.SHOTS) await b.screenshot({ path: `${process.env.SHOTS}/awards.png` });
});

/* ---------------- teams and handicaps ---------------- */
await test('teams: Ring Rumble tag teams with a handicap', async (ctx, open) => {
  const a = await open('Ana'), b = await open('Ben');
  const code = await createRoom(a);
  await joinRoom(b, code);
  await a.waitForFunction(() => document.querySelectorAll('#player-list .chip').length === 2);
  await a.click('[data-pick="wrestling"]'); await sleep(300);
  await a.click('.opt[data-key="rrmode"][data-id="teams"]');
  await b.click('.opt[data-key="team"][data-id="magenta"]');
  await b.click('.opt[data-key="hcap"][data-id="50"]');
  await sleep(400);
  await a.click('#start-btn');
  await inGame(a); await inGame(b);
  await step('team labels show', a.waitForFunction(() => document.querySelectorAll('.rr-team').length === 2, null, { timeout: 8000 }));
  const t = await a.textContent('#game-root');
  if (!/Cyan/.test(t) || !/Magenta/.test(t)) throw new Error('expected one Cyan and one Magenta wrestler');
});
await test('teams: Brawl Ball keeps both sides filled', async (ctx, open) => {
  const a = await open('Ana'), b = await open('Ben');
  const code = await createRoom(a);
  await joinRoom(b, code);
  await a.waitForFunction(() => document.querySelectorAll('#player-list .chip').length === 2);
  await a.click('[data-pick="brawlball"]'); await sleep(300);
  await a.click('.opt[data-key="team"][data-id="cyan"]');
  await b.click('.opt[data-key="team"][data-id="cyan"]');
  await b.click('.opt[data-key="hcap"][data-id="25"]');
  await sleep(400);
  await a.click('#start-btn');
  await inGame(a); await inGame(b);
  await sleep(1500);
});

/* ---------------- how to play card ---------------- */
await test('how-to card shows for a new game and closes', async (ctx, open) => {
  const a = await open('Ana');
  await a.addInitScript(() => localStorage.removeItem('gn-howto-seen'));
  await createRoom(a);
  await startGame(a, 'ludo');
  await step('card shows', visible(a, '#howto-card'));
  if (process.env.SHOTS) await a.screenshot({ path: `${process.env.SHOTS}/howto.png` });
  const keys = await a.locator('#howto-card-keys dt').count();
  if (keys < 1) throw new Error('no controls listed');
  await a.click('#howto-close');
  await step('card closes', a.waitForSelector('#howto-card', { state: 'hidden' }));
  await a.click('#howto-open');
  await step('card reopens', visible(a, '#howto-card'));
  await sleep(400);
  await a.keyboard.press('x');
  await a.waitForSelector('#howto-card', { state: 'hidden' });
});

/* ---------------- computer players ---------------- */
// Keep rolling (a 6 means roll again) until the computer player has had a turn.
async function botTakesTurn(p, re) {
  await p.waitForFunction(() => document.querySelector('.lu-players').textContent.includes('🤖'));
  for (let k = 0; k < 20; k++) {
    if (re.test(await p.textContent('.lu-log'))) return;
    if (await p.isEnabled('.lu-roll')) await p.click('.lu-roll');
    await sleep(800);
  }
  throw new Error('the computer never took a turn');
}
await test('bots: chess engine finds mate in one and stays fast', async () => {
  const { chessMove } = await import(BASE_FILE + 'js/games/bots.js');
  const { initial, apply, legalMoves, outcome } = await import(BASE_FILE + 'js/games/chess-rules.js');
  // Scholar's mate set-up: white to play Qxf7#.
  let s = initial();
  for (const [f, t] of [[12, 28], [52, 36], [5, 26], [57, 42], [3, 39], [62, 45]]) s = apply(s, legalMoves(s, f).find((m) => m.to === t));
  for (const level of ['easy', 'medium', 'hard']) {
    const t0 = Date.now();
    const m = chessMove(s, level);
    if (level !== 'easy' && !(outcome(apply(s, m)) || {}).reason) throw new Error(`${level} missed mate in one`);
    if (Date.now() - t0 > 8000) throw new Error(`${level} took ${Date.now() - t0}ms`);
  }
});
for (const [id, check] of [
  ['chess', (p) => p.waitForFunction(() => document.querySelector('.chs-side').textContent.includes('🤖'))],
  ['ludo', (p) => botTakesTurn(p, /🤖 (rolled|got|knocked)/)],
  ['snakes', (p) => botTakesTurn(p, /🤖 rolled/)],
  ['darts', (p) => p.waitForFunction(() => document.querySelector('#game-root').textContent.includes('🤖'))],
]) {
  await test(`bots: ${id} alone against the computer`, async (ctx, open) => {
    const a = await open('Ana');
    await createRoom(a);
    await startGame(a, id);
    await step('in game', inGame(a));
    await step('computer plays', check(a));
  });
}

console.log(`\n${results.filter((r) => r[1]).length} of ${results.length} passed`);
await browser.close(); server.close();
process.exit(results.every((r) => r[1]) ? 0 : 1);
