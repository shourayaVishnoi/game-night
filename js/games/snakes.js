// Snakes & Ladders: 2 to 6 players race from 1 to 100. Ladders lift you up,
// snakes slide you down, and you need the exact roll to land on 100 (overshoot bounces back).
// The host rolls the dice.

import { makeBots, isBot, botCount } from './bots.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const BOARDS = {
  classic: { name: 'Classic', ladders: [[2, 38], [7, 14], [8, 31], [15, 26], [21, 42], [28, 84], [36, 44], [51, 67], [71, 91], [78, 98], [87, 94]], snakes: [[16, 6], [46, 25], [49, 11], [62, 19], [64, 60], [74, 53], [89, 68], [92, 88], [95, 75], [99, 80]] },
  wild: { name: 'Wild', ladders: [[3, 22], [5, 8], [11, 26], [20, 29], [27, 56], [40, 59], [54, 72], [63, 81], [69, 93]], snakes: [[17, 4], [19, 7], [33, 13], [43, 18], [52, 31], [57, 38], [66, 45], [76, 58], [86, 50], [91, 70], [97, 61], [98, 79]] },
  ladders: { name: 'Ladder Party', ladders: [[4, 25], [9, 31], [13, 46], [21, 39], [28, 50], [33, 49], [42, 63], [51, 72], [57, 76], [62, 81], [71, 92], [80, 99]], snakes: [[37, 3], [48, 26], [59, 40], [74, 55], [88, 66], [96, 77]] },
};
export const BOARD_IDS = Object.keys(BOARDS);
export const boardById = (id) => BOARDS[id] || BOARDS.classic;
const TURN_MS = 15000;

// square n (1..100) -> [col, row] with row 0 at the top, boustrophedon
export function sqXY(n) {
  const i = n - 1, r = Math.floor(i / 10), c = r % 2 ? 9 - (i % 10) : i % 10;
  return [c, 9 - r];
}

export default {
  id: 'snakes',
  name: 'Snakes & Ladders',
  ready: true,
  minPlayers: 2,
  start({ room, root, settings, watching }) {
    const cleanups = [];
    cleanups.push(runClient(room, root, settings, watching));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const boardId = BOARDS[settings?.board] ? settings.board : 'classic';
  const B = boardById(boardId);
  const jump = new Map([...B.ladders, ...B.snakes]);
  let st, timer, busy = false;
  const name = (id) => (room.players[id] ? room.players[id].name : st?.bots?.[id]?.name || 'Someone');
  function begin() {
    const ids = Object.keys(room.players).slice(0, 6);
    let bots = makeBots(botCount(settings, ids.length, 6));
    if (ids.length + bots.length < 2) bots = makeBots(1);
    ids.push(...bots.map((b) => b.id));
    st = { bots: Object.fromEntries(bots.map((b) => [b.id, { name: b.name, color: b.color }])), board: boardId, players: ids.map((id) => ({ id, pos: 0, gone: false })), turn: 0, roll: 0, last: null, winner: null, game: (st?.game || 0) + 1, log: 'First to square 100 wins. Exact roll needed!', deadline: Date.now() + TURN_MS };
    push();
  }
  let reported = null;
  function push() {
    if (st.winner && reported !== st) { reported = st; room.result?.([st.winner]); }
    clearTimeout(timer);
    if (!st.winner) timer = setTimeout(roll, isBot(st.players[st.turn].id) ? 1000 : Math.max(0, st.deadline - Date.now()));
    room.broadcast({ t: 'sl-state', st: { ...st, left: st.deadline - Date.now() } });
  }
  function roll() {
    if (st.winner || busy) return;
    const p = st.players[st.turn];
    const r = 1 + Math.floor(Math.random() * 6);
    const from = p.pos;
    let walk = from + r, bounced = false;
    if (walk > 100) { walk = 200 - walk; bounced = true; }
    let end = walk;
    const via = jump.get(walk);
    if (via) end = via;
    p.pos = end;
    st.roll = r;
    st.last = { id: p.id, from, walk, end, bounced, kind: via ? (via > walk ? 'ladder' : 'snake') : null, n: Date.now() };
    st.log = via ? (via > walk ? `${name(p.id)} rolled ${r} and climbed a ladder to ${end}!` : `${name(p.id)} rolled ${r} and got bitten, down to ${end}.`)
      : bounced ? `${name(p.id)} rolled ${r} and bounced back to ${end}.` : `${name(p.id)} rolled ${r}.`;
    if (end === 100) { st.winner = p.id; st.log = `${name(p.id)} reached 100!`; }
    busy = true;
    const animMs = 500 + Math.abs(walk - from) * 170 + (via ? 900 : 0);
    push();
    if (st.winner) { busy = false; return; }
    setTimeout(() => {
      busy = false;
      if (r !== 6) { let n = st.turn; do { n = (n + 1) % st.players.length; } while (st.players[n].gone && n !== st.turn); st.turn = n; }
      else st.log += ' Rolled a 6, so they roll again.';
      st.deadline = Date.now() + TURN_MS;
      push();
    }, animMs);
  }
  const off = room.onHost((msg, from) => {
    if (msg.t === 'rejoin') { push(); return; } // a player came back after a refresh: resend the state
    if (msg.t === 'sl-again' && from === room.myId && st.winner) return begin();
    if (msg.t === 'left') {
      const p = st.players.find((x) => x.id === from);
      if (p) { p.gone = true; const live = st.players.filter((x) => !x.gone); if (live.length === 1 && !st.winner) { st.winner = live[0].id; st.log = 'Everyone else left.'; } else if (st.players[st.turn] === p) { st.deadline = Date.now(); } push(); }
      return;
    }
    if (msg.t === 'sl-roll' && st.players[st.turn].id === from && !busy) roll();
  });
  begin();
  return () => { clearTimeout(timer); off(); };
}

/* ============================ CLIENT ============================ */
function boardSVG(B) {
  const cols = ['#1a1642', '#14113a'];
  const accents = ['#ff2bd6', '#00f0ff', '#b6ff3b', '#ffb020', '#7b2cff'];
  let s = '<svg viewBox="0 0 10 10" class="sl-svg"><defs><filter id="slglow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="0.06" result="b"/><feMerge><feMergeNode in="b"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>';
  for (let n = 1; n <= 100; n++) {
    const [x, y] = sqXY(n);
    s += `<rect x="${x}" y="${y}" width="1" height="1" fill="${cols[(x + y) % 2]}" stroke="#2e2865" stroke-width="0.02"/>`;
    s += `<text x="${x + 0.08}" y="${y + 0.24}" font-size="0.2" fill="#9a94c9" font-family="Chakra Petch, sans-serif" font-weight="700">${n}</text>`;
  }
  const [hx, hy] = sqXY(100);
  s += `<rect x="${hx + 0.05}" y="${hy + 0.05}" width="0.9" height="0.9" rx="0.12" fill="none" stroke="#b6ff3b" stroke-width="0.05" filter="url(#slglow)"/><text x="${hx + 0.5}" y="${hy + 0.68}" font-size="0.42" text-anchor="middle">🏁</text>`;
  const c = (n) => { const [x, y] = sqXY(n); return [x + 0.5, y + 0.5]; };
  B.ladders.forEach(([a, b], i) => {
    const [x1, y1] = c(a), [x2, y2] = c(b);
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), nx = -dy / L * 0.17, ny = dx / L * 0.17;
    const col = ['#b6ff3b', '#00f0ff', '#ffb020'][i % 3];
    s += `<g filter="url(#slglow)" stroke="${col}" stroke-linecap="round"><line x1="${x1 + nx}" y1="${y1 + ny}" x2="${x2 + nx}" y2="${y2 + ny}" stroke-width="0.07"/><line x1="${x1 - nx}" y1="${y1 - ny}" x2="${x2 - nx}" y2="${y2 - ny}" stroke-width="0.07"/>`;
    const rungs = Math.max(2, Math.floor(L / 0.38));
    for (let k = 1; k < rungs; k++) { const t = k / rungs, x = x1 + dx * t, y = y1 + dy * t; s += `<line x1="${x + nx}" y1="${y + ny}" x2="${x - nx}" y2="${y - ny}" stroke-width="0.05"/>`; }
    s += '</g>';
  });
  B.snakes.forEach(([a, b], i) => {
    const [x1, y1] = c(a), [x2, y2] = c(b);
    const dx = x2 - x1, dy = y2 - y1, L = Math.hypot(dx, dy), nx = -dy / L, ny = dx / L;
    const w = Math.min(0.9, L * 0.25);
    let d = `M${x1} ${y1}`;
    const seg = Math.max(2, Math.round(L / 1.2));
    for (let k = 1; k <= seg; k++) {
      const t0 = (k - 0.5) / seg, t1 = k / seg, sgn = k % 2 ? 1 : -1;
      d += ` Q${x1 + dx * t0 + nx * w * sgn} ${y1 + dy * t0 + ny * w * sgn} ${x1 + dx * t1} ${y1 + dy * t1}`;
    }
    const col = accents[(i * 2) % accents.length];
    s += `<g filter="url(#slglow)"><path d="${d}" fill="none" stroke="${col}" stroke-width="0.22" stroke-linecap="round" opacity=".9"/><path d="${d}" fill="none" stroke="#07061a" stroke-width="0.06" stroke-dasharray="0.08 0.14" opacity=".6"/>`;
    s += `<ellipse cx="${x1}" cy="${y1}" rx="0.2" ry="0.16" fill="${col}"/><circle cx="${x1 - 0.07}" cy="${y1 - 0.04}" r="0.04" fill="#07061a"/><circle cx="${x1 + 0.07}" cy="${y1 - 0.04}" r="0.04" fill="#07061a"/>`;
    s += `<path d="M${x1} ${y1 + 0.14} l0 0.12 l-0.05 0.05 M${x1} ${y1 + 0.26} l0.05 0.05" stroke="#ff3b5c" stroke-width="0.025" fill="none"/></g>`;
  });
  return s + '</svg>';
}
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const dieHTML = (n) => `<div class="lu-die-face">${Array.from({ length: 9 }, (_, i) => `<i class="${(PIPS[n] || []).includes(i) ? 'on' : ''}"></i>`).join('')}</div>`;

function runClient(room, root, settings, watching = () => {}) {
  root.innerHTML = `
  <div class="lu sl">
    <div class="lu-boardwrap"><div class="lu-board sl-board"><div class="sl-art"></div><div class="lu-tokens"></div></div></div>
    <aside class="lu-side">
      <div class="lu-turn"></div>
      <div class="lu-diebox"><div class="lu-die">${dieHTML(1)}</div><button class="btn primary lu-roll">ROLL</button></div>
      <div class="lu-log muted"></div>
      <ul class="lu-players"></ul>
      <p class="muted lu-help">Roll and move. Ladders take you up, snakes bring you down. Land exactly on 100 to win: if you overshoot, you bounce back. A 6 gives you another roll. Press Space to roll.</p>
    </aside>
    <div class="hud-overlay lu-over hidden"></div>
  </div>`;
  const $ = (q) => root.querySelector(q);
  let st = null, boardId = null, shown = {}, animKey = '', recvAt = 0;
  const name = (id) => (room.players[id] ? room.players[id].name : st?.bots?.[id]?.name || 'Someone');
  const colorOf = (id) => (room.players[id] ? room.players[id].color : st?.bots?.[id]?.color || '#9a94c9');

  function place() {
    const groups = {};
    for (const p of st.players) {
      if (p.gone) continue;
      const pos = shown[p.id] ?? p.pos;
      (groups[pos] ||= []).push(p.id);
    }
    const box = $('.lu-tokens');
    for (const p of st.players) {
      let el = box.querySelector(`[data-id="${p.id}"]`);
      if (p.gone) { el && el.remove(); continue; }
      if (!el) { el = document.createElement('div'); el.className = 'lu-tok sl-tok'; el.dataset.id = p.id; el.style.setProperty('--c', colorOf(p.id)); box.appendChild(el); }
      const pos = shown[p.id] ?? p.pos;
      const g = groups[pos], i = g.indexOf(p.id);
      let x, y;
      if (pos === 0) { x = 0.9 + i * 0.5; y = 10.45; }
      else { [x, y] = sqXY(pos); x += 0.5; y += 0.55; if (g.length > 1) { const a = (i / g.length) * Math.PI * 2; x += Math.cos(a) * 0.22; y += Math.sin(a) * 0.22; } }
      el.style.left = `${(x / 10) * 100}%`; el.style.top = `${(y / 10.9) * 100}%`;
      el.classList.toggle('small', g.length > 1 || pos === 0);
      el.classList.toggle('turn', st.players[st.turn].id === p.id && !st.winner);
    }
  }
  function animate() {
    const L = st.last;
    if (!L || `${L.n}` === animKey) { place(); return; }
    animKey = `${L.n}`;
    const steps = [];
    if (L.bounced) { for (let q = L.from + 1; q <= 100; q++) steps.push(q); for (let q = 99; q >= L.walk; q--) steps.push(q); }
    else for (let q = L.from + 1; q <= L.walk; q++) steps.push(q);
    shown[L.id] = L.from; place();
    const tok = () => $(`.lu-tokens [data-id="${L.id}"]`);
    steps.forEach((q, i) => setTimeout(() => { shown[L.id] = q; place(); }, 400 + i * 170));
    const t = 400 + steps.length * 170;
    if (L.kind) setTimeout(() => { const el = tok(); el && el.classList.add(L.kind === 'ladder' ? 'climb' : 'slide'); shown[L.id] = L.end; place(); }, t + 150);
    setTimeout(() => { delete shown[L.id]; const el = tok(); el && el.classList.remove('climb', 'slide'); place(); }, t + (L.kind ? 1000 : 50));
  }
  function render() {
    if (st.board !== boardId) { boardId = st.board; $('.sl-art').innerHTML = boardSVG(boardById(boardId)); }
    const cur = st.players[st.turn], mine = cur.id === room.myId && !st.winner;
    $('.lu-turn').innerHTML = st.winner ? '' : `<span class="lu-dot" style="background:${colorOf(cur.id)}"></span>${mine && !room.local ? '<b>Your turn</b>' : `<b style="color:${colorOf(cur.id)}">${esc(name(cur.id))}</b>'s turn`}<em class="lu-timer"></em>`;
    const btn = $('.lu-roll'); btn.disabled = !mine; btn.textContent = mine ? 'ROLL' : 'WAITING';
    $('.lu-die').style.setProperty('--c', colorOf(cur.id));
    $('.lu-log').textContent = st.log;
    const order = [...st.players].sort((a, b) => b.pos - a.pos);
    $('.lu-players').innerHTML = order.map((p) => `<li class="${p === cur ? 'on' : ''}"><span class="lu-dot" style="background:${colorOf(p.id)}"></span><b>${esc(name(p.id))}${p.id === room.myId && !room.local ? ' (you)' : ''}</b><em>${p.gone ? 'left' : p.pos ? 'square ' + p.pos : 'start'}</em></li>`).join('');
    animate();
  }
  $('.lu-roll').addEventListener('click', () => room.send({ t: 'sl-roll' }));
  const onKey = (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA/.test(e.target.tagName) && st && !st.winner && st.players[st.turn].id === room.myId) { e.preventDefault(); room.send({ t: 'sl-roll' }); } };
  window.addEventListener('keydown', onKey);
  let lastGame = 0;
  const off = room.on((msg) => {
    if (msg.t !== 'sl-state') return;
    const prevLast = st && st.last && st.last.n;
    st = msg.st; recvAt = Date.now();
    watching(!st.players.some((p) => p.id === room.myId));
    if (st.game !== lastGame) { lastGame = st.game; shown = {}; animKey = st.last ? `${st.last.n}` : ''; $('.lu-over').classList.add('hidden'); }
    if (st.last && st.last.n !== prevLast) {
      const die = $('.lu-die'); die.classList.remove('rolling'); void die.offsetWidth; die.classList.add('rolling');
      let n = 0; const spin = setInterval(() => { die.innerHTML = dieHTML(1 + Math.floor(Math.random() * 6)); if (++n > 5) { clearInterval(spin); die.innerHTML = dieHTML(st.roll); } }, 60);
    }
    render();
    if (st.winner) {
      const ov = $('.lu-over');
      const L = st.last, delay = L ? 600 + Math.abs(L.walk - L.from) * 170 + 800 : 0;
      ov.innerHTML = `<div class="hud-card"><h2>${st.winner === room.myId ? 'YOU WIN!' : esc(name(st.winner).toUpperCase()) + ' WINS'}</h2><p class="muted">First to reach square 100.</p>
        ${room.isHost ? '<button class="btn primary lu-again">PLAY AGAIN</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
      setTimeout(() => ov.classList.remove('hidden'), delay);
      const a = ov.querySelector('.lu-again'); if (a) a.onclick = () => room.send({ t: 'sl-again' });
    }
  });
  const tick = setInterval(() => {
    const t = root.querySelector('.lu-timer');
    if (t && st && !st.winner) { const s = Math.max(0, Math.ceil((st.left - (Date.now() - recvAt)) / 1000)); t.textContent = s <= 8 ? `${s}s` : ''; }
  }, 250);
  return () => { off(); clearInterval(tick); window.removeEventListener('keydown', onKey); };
}
