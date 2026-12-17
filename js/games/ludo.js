// Neon Ludo: 2 to 4 players. Roll a 6 to leave base, race round the board and into your
// home column. Landing on a rival knocks them back to base, except on safe star squares.
// The host rolls the dice and checks every move.

import { makeBots, isBot, botCount, ludoPick } from './bots.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const SEATS = [
  { name: 'Magenta', col: '#ff2bd6', start: 0 },
  { name: 'Lime', col: '#b6ff3b', start: 13 },
  { name: 'Amber', col: '#ffb020', start: 26 },
  { name: 'Cyan', col: '#00f0ff', start: 39 },
];
// Main track, 52 cells clockwise, as [col, row] on a 15x15 grid.
const TRACK = [];
const run = (pts) => pts.forEach((p) => TRACK.push(p));
for (let c = 1; c <= 5; c++) TRACK.push([c, 6]);
for (let r = 5; r >= 0; r--) TRACK.push([6, r]);
TRACK.push([7, 0]);
for (let r = 0; r <= 5; r++) TRACK.push([8, r]);
for (let c = 9; c <= 14; c++) TRACK.push([c, 6]);
TRACK.push([14, 7]);
for (let c = 14; c >= 9; c--) TRACK.push([c, 8]);
for (let r = 9; r <= 14; r++) TRACK.push([8, r]);
TRACK.push([7, 14]);
for (let r = 14; r >= 9; r--) TRACK.push([6, r]);
for (let c = 5; c >= 0; c--) TRACK.push([c, 8]);
run([[0, 7], [0, 6]]);
const HOMECOL = [
  [[1, 7], [2, 7], [3, 7], [4, 7], [5, 7]],
  [[7, 1], [7, 2], [7, 3], [7, 4], [7, 5]],
  [[13, 7], [12, 7], [11, 7], [10, 7], [9, 7]],
  [[7, 13], [7, 12], [7, 11], [7, 10], [7, 9]],
];
const BASE = [[[1.5, 1.5], [3.5, 1.5], [1.5, 3.5], [3.5, 3.5]], [[10.5, 1.5], [12.5, 1.5], [10.5, 3.5], [12.5, 3.5]],
  [[10.5, 10.5], [12.5, 10.5], [10.5, 12.5], [12.5, 12.5]], [[1.5, 10.5], [3.5, 10.5], [1.5, 12.5], [3.5, 12.5]]];
const FINISH = [[6.35, 7], [7, 6.35], [7.65, 7], [7, 7.65]];
const SAFE = new Set([0, 8, 13, 21, 26, 34, 39, 47]);
const HOME = 56;      // progress: -1 base, 0..50 main track, 51..55 home column, 56 finished
const TURN_MS = 20000;

const trackIdx = (seat, p) => (SEATS[seat].start + p) % 52;
export function cellOf(seat, p, k) {
  if (p < 0) return BASE[seat][k];
  if (p <= 50) return TRACK[trackIdx(seat, p)];
  if (p < HOME) return HOMECOL[seat][p - 51];
  return FINISH[seat];
}
// Legal token indexes for a roll.
export function movable(tokens, roll) {
  return tokens.map((p, k) => (p < 0 ? (roll === 6 ? k : -1) : p + roll <= HOME && p < HOME ? k : -1)).filter((k) => k >= 0);
}

export default {
  id: 'ludo',
  name: 'Neon Ludo',
  ready: true,
  minPlayers: 2,
  start({ room, root, settings, watching }) {
    const cleanups = [];
    cleanups.push(runClient(room, root, watching));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

/* ============================ HOST ============================ */
function runHost(room, settings) {
  let st, timer, game = 0;
  function begin() {
    const ids = Object.keys(room.players).slice(0, 4);
    // Computer players fill seats the host asked for, and one always joins a player who is alone.
    let bots = makeBots(botCount(settings, ids.length, 4));
    if (ids.length + bots.length < 2) bots = makeBots(1);
    ids.push(...bots.map((b) => b.id));
    const order = ids.length === 2 ? [0, 2] : [0, 1, 2, 3].slice(0, ids.length);
    const seats = ids.map((id, i) => ({ id, seat: order[i], tokens: [-1, -1, -1, -1], done: false }));
    game++;
    st = { seats, turn: 0, phase: 'roll', roll: 0, sixes: 0, moves: [], last: null, ranks: [], game, deadline: Date.now() + TURN_MS, log: 'Roll a 6 to bring a token out.',
      bots: Object.fromEntries(bots.map((b) => [b.id, { name: b.name, color: b.color }])) };
    push();
  }
  const cur = () => st.seats[st.turn];
  let reported = null;
  function push() {
    if (st.phase === 'over' && reported !== st) { reported = st; room.result?.(st.ranks.slice(0, 1)); }
    clearTimeout(timer);
    // Computer players take their turn after a short pause.
    if (st.phase !== 'over') timer = setTimeout(auto, isBot(cur().id) && (st.phase === 'roll' || st.phase === 'move') ? 900 : Math.max(0, st.deadline - Date.now()));
    room.broadcast({ t: 'lu-state', st: { ...st, left: st.deadline - Date.now() } });
  }
  function nextTurn(again) {
    st.last = st.last && { ...st.last };
    if (!again || cur().done) {
      st.sixes = 0;
      let n = st.turn;
      do { n = (n + 1) % st.seats.length; } while (st.seats[n].done && n !== st.turn);
      st.turn = n;
    }
    st.phase = 'roll'; st.roll = 0; st.moves = [];
    st.deadline = Date.now() + TURN_MS;
    push();
  }
  function roll() {
    const r = 1 + Math.floor(Math.random() * 6);
    st.roll = r; st.last = null;
    const p = cur();
    if (r === 6) st.sixes++; else st.sixes = 0;
    if (st.sixes === 3) { st.log = `${name(p.id)} rolled three 6s in a row and loses the turn.`; st.phase = 'show'; st.moves = []; push(); setTimeout(() => nextTurn(false), 1300); return; }
    st.moves = movable(p.tokens, r);
    if (!st.moves.length) { st.log = `${name(p.id)} rolled a ${r} but can't move.`; st.phase = 'show'; push(); setTimeout(() => nextTurn(r === 6), 1300); return; }
    st.phase = 'move'; st.log = `${name(p.id)} rolled a ${r}.`;
    st.deadline = Date.now() + TURN_MS;
    if (st.moves.length === 1 || new Set(st.moves.map((k) => p.tokens[k])).size === 1) { push(); setTimeout(() => move(st.moves[0]), 600); return; }
    push();
  }
  function move(k) {
    const p = cur(), from = p.tokens[k];
    if (st.phase !== 'move' || !st.moves.includes(k)) return;
    const to = from < 0 ? 0 : from + st.roll;
    p.tokens[k] = to;
    let extra = st.roll === 6, captured = null;
    if (to <= 50) {
      const idx = trackIdx(p.seat, to);
      if (!SAFE.has(idx)) for (const o of st.seats) {
        if (o === p) continue;
        o.tokens.forEach((q, j) => { if (q >= 0 && q <= 50 && trackIdx(o.seat, q) === idx) { o.tokens[j] = -1; captured = { seat: o.seat, k: j, id: o.id }; } });
      }
    }
    if (captured) extra = true;
    if (to === HOME) extra = true;
    st.last = { seat: p.seat, k, from, to, captured, game: st.game, n: Date.now() };
    st.log = captured ? `${name(p.id)} knocked ${name(captured.id)} back to base!` : to === HOME ? `${name(p.id)} got a token home!` : st.log;
    if (p.tokens.every((q) => q === HOME)) {
      p.done = true; st.ranks.push(p.id);
      const left = st.seats.filter((s) => !s.done);
      if (left.length <= 1) { if (left[0]) st.ranks.push(left[0].id); st.phase = 'over'; push(); return; }
    }
    st.phase = 'anim'; push();
    setTimeout(() => nextTurn(extra), 260 + (from < 0 ? 1 : st.roll) * 160);
  }
  function auto() {
    if (st.phase === 'roll') roll();
    else if (st.phase === 'move') move(isBot(cur().id) ? ludoPick(st.moves, botInfo) : st.moves.slice().sort((a, b) => cur().tokens[b] - cur().tokens[a])[0]);
  }
  // What a move of token k would do, for the computer players.
  const rivalsAt = (p) => st.seats.filter((o) => o !== p).flatMap((o) => o.tokens.filter((q) => q >= 0 && q <= 50).map((q) => trackIdx(o.seat, q)));
  const threatAt = (p, idx) => !SAFE.has(idx) && st.seats.some((o) => o !== p && o.tokens.some((q) => q >= 0 && q <= 50 && ((idx - trackIdx(o.seat, q) + 52) % 52) >= 1 && ((idx - trackIdx(o.seat, q) + 52) % 52) <= 6));
  function botInfo(k) {
    const p = cur(), from = p.tokens[k], to = from < 0 ? 0 : from + st.roll;
    const idx = to <= 50 ? trackIdx(p.seat, to) : -1;
    return { from, to, home: to === HOME, safe: to > 50 || SAFE.has(idx), captures: idx >= 0 && !SAFE.has(idx) && rivalsAt(p).includes(idx),
      threatened: from >= 0 && from <= 50 && threatAt(p, trackIdx(p.seat, from)), danger: idx >= 0 && threatAt(p, idx) };
  }
  const name = (id) => (room.players[id] ? room.players[id].name : st?.bots?.[id]?.name || 'Someone');
  const off = room.onHost((msg, from) => {
    if (msg.t === 'rejoin') { push(); return; } // a player came back after a refresh: resend the state
    if (msg.t === 'lu-again' && from === room.myId && st.phase === 'over') return begin();
    if (msg.t === 'left') {
      const s = st.seats.find((x) => x.id === from);
      if (s && !s.done && st.phase !== 'over') {
        s.done = true; s.gone = true;
        const left = st.seats.filter((x) => !x.done);
        if (left.length <= 1) { if (left[0]) st.ranks.push(left[0].id); st.phase = 'over'; push(); }
        else if (cur() === s) nextTurn(false); else push();
      }
      return;
    }
    if (!st || cur().id !== from) return;
    if (msg.t === 'lu-roll' && st.phase === 'roll') roll();
    if (msg.t === 'lu-move') move(+msg.k);
  });
  begin();
  return () => { clearTimeout(timer); off(); };
}

/* ============================ CLIENT ============================ */
function boardSVG() {
  const c = (x, y, fill, extra = '') => `<rect x="${x}" y="${y}" width="1" height="1" fill="${fill}" stroke="#2e2865" stroke-width="0.04" ${extra}/>`;
  let s = '<svg viewBox="0 0 15 15" class="lu-svg">';
  s += '<rect width="15" height="15" fill="#0b0920"/>';
  for (const [x, y] of TRACK) s += c(x, y, '#16123a');
  SEATS.forEach((seat, i) => {
    const [x, y] = TRACK[seat.start]; s += c(x, y, seat.col + '55');
    for (const [hx, hy] of HOMECOL[i]) s += c(hx, hy, seat.col + '40');
    const [bx, by] = [[0, 0], [9, 0], [9, 9], [0, 9]][i];
    s += `<rect x="${bx + 0.15}" y="${by + 0.15}" width="5.7" height="5.7" rx="0.6" fill="${seat.col}22" stroke="${seat.col}" stroke-width="0.1"/>`;
    s += `<rect x="${bx + 0.9}" y="${by + 0.9}" width="4.2" height="4.2" rx="0.5" fill="#0b0920" stroke="${seat.col}66" stroke-width="0.06"/>`;
    for (const [px, py] of BASE[i]) s += `<circle cx="${px}" cy="${py}" r="0.55" fill="none" stroke="${seat.col}88" stroke-width="0.06"/>`;
  });
  for (const idx of SAFE) {
    const [x, y] = TRACK[idx];
    if (SEATS.some((q) => q.start === idx)) continue;
    s += `<text x="${x + 0.5}" y="${y + 0.72}" font-size="0.62" text-anchor="middle" fill="#9a94c9">★</text>`;
  }
  // arrows into each start
  SEATS.forEach((seat) => { const [x, y] = TRACK[seat.start]; s += `<text x="${x + 0.5}" y="${y + 0.72}" font-size="0.62" text-anchor="middle" fill="${seat.col}">★</text>`; });
  // centre triangles
  s += '<polygon points="6,6 9,6 7.5,7.5" fill="#b6ff3b55"/><polygon points="9,6 9,9 7.5,7.5" fill="#ffb02055"/><polygon points="9,9 6,9 7.5,7.5" fill="#00f0ff55"/><polygon points="6,9 6,6 7.5,7.5" fill="#ff2bd655"/>';
  s += '<rect x="6" y="6" width="3" height="3" fill="none" stroke="#2e2865" stroke-width="0.06"/></svg>';
  return s;
}
const PIPS = { 1: [4], 2: [0, 8], 3: [0, 4, 8], 4: [0, 2, 6, 8], 5: [0, 2, 4, 6, 8], 6: [0, 2, 3, 5, 6, 8] };
const dieHTML = (n) => `<div class="lu-die-face">${Array.from({ length: 9 }, (_, i) => `<i class="${(PIPS[n] || []).includes(i) ? 'on' : ''}"></i>`).join('')}</div>`;

function runClient(room, root, watching = () => {}) {
  root.innerHTML = `
  <div class="lu">
    <div class="lu-boardwrap"><div class="lu-board">${boardSVG()}<div class="lu-tokens"></div></div></div>
    <aside class="lu-side">
      <div class="lu-turn"></div>
      <div class="lu-diebox"><div class="lu-die">${dieHTML(6)}</div><button class="btn primary lu-roll">ROLL</button></div>
      <div class="lu-log muted"></div>
      <ul class="lu-players"></ul>
      <p class="muted lu-help">Roll a 6 to bring a token out. A 6, a knock-out or getting a token home gives you another roll. Stars are safe. Press Space to roll.</p>
    </aside>
    <div class="hud-overlay lu-over hidden"></div>
  </div>`;
  const $ = (q) => root.querySelector(q);
  let st = null, shown = {}, animKey = '', recvAt = 0, rolledAt = 0;
  const name = (id) => (room.players[id] ? room.players[id].name : st?.bots?.[id]?.name || 'Someone');

  function tokenPositions() {
    const pos = [];
    for (const s of st.seats) s.tokens.forEach((p, k) => {
      const key = s.seat + ':' + k;
      const shownP = shown[key] ?? p;
      pos.push({ key, seat: s.seat, k, p: shownP, cell: cellOf(s.seat, shownP, k), id: s.id });
    });
    // spread tokens sharing a cell
    const groups = {};
    for (const t of pos) { if (t.p < 0) continue; const g = t.cell.join(','); (groups[g] ||= []).push(t); }
    for (const g of Object.values(groups)) if (g.length > 1) g.forEach((t, i) => { const a = (i / g.length) * Math.PI * 2; t.off = [Math.cos(a) * 0.22, Math.sin(a) * 0.22]; t.small = true; });
    return pos;
  }
  function renderTokens() {
    const me = st.seats[st.turn] && st.seats[st.turn].id === room.myId;
    const pos = tokenPositions();
    const box = $('.lu-tokens');
    for (const t of pos) {
      let el = box.querySelector(`[data-key="${t.key}"]`);
      if (!el) { el = document.createElement('button'); el.className = 'lu-tok'; el.dataset.key = t.key; el.style.setProperty('--c', SEATS[t.seat].col); box.appendChild(el); el.addEventListener('click', () => room.send({ t: 'lu-move', k: +el.dataset.k })); }
      el.dataset.k = t.k;
      const [x, y] = t.cell, o = t.off || [0, 0];
      const isCell = t.p >= 0 && t.p < 56;
      el.style.left = `${((x + (isCell ? 0.5 : 0) + o[0]) / 15) * 100}%`;
      el.style.top = `${((y + (isCell ? 0.5 : 0) + o[1]) / 15) * 100}%`;
      el.classList.toggle('small', !!t.small || t.p === 56);
      const can = me && st.phase === 'move' && st.seats[st.turn].seat === t.seat && st.moves.includes(t.k);
      el.classList.toggle('can', can);
      el.disabled = !can;
    }
  }
  function animate() {
    const L = st.last;
    if (!L || L.game !== st.game) { shown = {}; renderTokens(); return; }
    const key = `${L.n}`;
    if (key === animKey) { renderTokens(); return; }
    animKey = key;
    const tk = L.seat + ':' + L.k;
    const steps = L.from < 0 ? [0] : Array.from({ length: L.to - L.from }, (_, i) => L.from + i + 1);
    if (L.captured) shown[L.captured.seat + ':' + L.captured.k] = cellBeforeCapture(L);
    shown[tk] = L.from;
    renderTokens();
    steps.forEach((p, i) => setTimeout(() => {
      shown[tk] = p; renderTokens();
      if (i === steps.length - 1) { setTimeout(() => { if (L.captured) delete shown[L.captured.seat + ':' + L.captured.k]; delete shown[tk]; renderTokens(); }, 160); }
    }, 160 * (i + 1)));
  }
  function cellBeforeCapture(L) {
    // the knocked-out token stays on the cell until the mover arrives
    const victim = st.seats.find((s) => s.seat === L.captured.seat);
    for (let q = 0; q <= 50; q++) if ((SEATS[victim.seat].start + q) % 52 === (SEATS[L.seat].start + L.to) % 52) return q;
    return -1;
  }
  function render() {
    const cur = st.seats[st.turn];
    const mine = cur && cur.id === room.myId && st.phase !== 'over';
    const col = SEATS[cur.seat].col;
    $('.lu-turn').innerHTML = st.phase === 'over' ? '' : `<span class="lu-dot" style="background:${col}"></span>${mine && !room.local ? '<b>Your turn</b>' : `<b style="color:${col}">${esc(name(cur.id))}</b>'s turn`}<em class="lu-timer"></em>`;
    const btn = $('.lu-roll');
    btn.disabled = !(mine && st.phase === 'roll');
    btn.textContent = mine ? (st.phase === 'roll' ? 'ROLL' : st.phase === 'move' ? 'PICK A TOKEN' : '…') : 'WAITING';
    $('.lu-die').style.setProperty('--c', col);
    if (st.roll && Date.now() - rolledAt > 50) { $('.lu-die').innerHTML = dieHTML(st.roll); }
    $('.lu-log').textContent = st.log || '';
    $('.lu-players').innerHTML = st.seats.map((s) => {
      const home = s.tokens.filter((p) => p === 56).length;
      const rank = st.ranks.indexOf(s.id);
      return `<li class="${s === cur ? 'on' : ''}"><span class="lu-dot" style="background:${SEATS[s.seat].col}"></span><b>${esc(name(s.id))}${s.id === room.myId && !room.local ? ' (you)' : ''}</b><em>${rank >= 0 ? ['🥇 1st', '🥈 2nd', '🥉 3rd', '4th'][rank] : s.gone ? 'left' : `${home}/4 home`}</em></li>`;
    }).join('');
    animate();
  }
  $('.lu-roll').addEventListener('click', () => room.send({ t: 'lu-roll' }));
  const onKey = (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA/.test(e.target.tagName) && st && st.seats[st.turn].id === room.myId && st.phase === 'roll') { e.preventDefault(); room.send({ t: 'lu-roll' }); } };
  window.addEventListener('keydown', onKey);

  let prevRollKey = '';
  const off = room.on((msg) => {
    if (msg.t !== 'lu-state') return;
    const prev = st;
    st = msg.st; recvAt = Date.now();
    watching(!st.seats.some((s) => s.id === room.myId));
    if (!prev || prev.game !== st.game) { shown = {}; animKey = ''; $('.lu-tokens').innerHTML = ''; $('.lu-over').classList.add('hidden'); }
    const rk = `${st.turn}:${st.roll}:${st.phase}`;
    if (st.roll && (st.phase === 'move' || st.phase === 'show') && rk !== prevRollKey) {
      rolledAt = Date.now();
      const die = $('.lu-die'); die.classList.remove('rolling'); void die.offsetWidth; die.classList.add('rolling');
      let n = 0; const spin = setInterval(() => { die.innerHTML = dieHTML(1 + Math.floor(Math.random() * 6)); if (++n > 6) { clearInterval(spin); die.innerHTML = dieHTML(st.roll); } }, 60);
    }
    prevRollKey = rk;
    render();
    if (st.phase === 'over') {
      const ov = $('.lu-over');
      ov.innerHTML = `<div class="hud-card"><h2>${st.ranks[0] === room.myId ? 'YOU WIN!' : esc(name(st.ranks[0]).toUpperCase()) + ' WINS'}</h2>
        <ul>${st.ranks.map((id, i) => `<li><em>${i + 1}.</em><b>${esc(name(id))}</b><span></span></li>`).join('')}</ul>
        ${room.isHost ? '<button class="btn primary lu-again">PLAY AGAIN</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
      setTimeout(() => ov.classList.remove('hidden'), 1200);
      const a = ov.querySelector('.lu-again'); if (a) a.onclick = () => room.send({ t: 'lu-again' });
    }
  });
  const tick = setInterval(() => {
    const t = root.querySelector('.lu-timer');
    if (t && st && st.phase !== 'over') { const s = Math.max(0, Math.ceil((st.left - (Date.now() - recvAt)) / 1000)); t.textContent = s <= 10 ? `${s}s` : ''; }
  }, 250);
  return () => { off(); clearInterval(tick); window.removeEventListener('keydown', onKey); };
}
