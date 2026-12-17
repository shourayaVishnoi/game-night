// Neon Darts: two players take turns throwing three darts. Aim with the mouse (your hand
// sways, and the longer you wait the steadier it gets), click to throw.
// The host adds a little scatter to each throw and keeps the score.
import { MODES } from './darts-data.js';
import { makeBots, isBot, dartsAim, dartsWobble } from './bots.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
// radii as a fraction of the double ring's outer edge
const R = { bull: 0.037, outer: 0.094, tIn: 0.582, tOut: 0.629, dIn: 0.953, dOut: 1 };

// x, y relative to board centre, in units of the double ring radius.
export function scoreAt(x, y) {
  const r = Math.hypot(x, y);
  if (r <= R.bull) return { v: 50, mult: 2, label: 'BULL' };
  if (r <= R.outer) return { v: 25, mult: 1, label: '25' };
  if (r > R.dOut) return { v: 0, mult: 0, label: 'MISS' };
  const ang = (Math.atan2(x, -y) * 180) / Math.PI;        // 0 at top, clockwise
  const seg = ORDER[Math.floor(((ang + 360 + 9) % 360) / 18)];
  if (r >= R.dIn) return { v: seg * 2, mult: 2, label: 'D' + seg };
  if (r >= R.tIn && r <= R.tOut) return { v: seg * 3, mult: 3, label: 'T' + seg };
  return { v: seg, mult: 1, label: String(seg) };
}

export default {
  id: 'darts',
  name: 'Neon Darts',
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
  const modeId = MODES[settings?.dmode] ? settings.dmode : '501';
  const M = MODES[modeId];
  let st, botTimer, paused = false;   // paused: a bust is on show before the turn passes
  // A computer opponent plays when the host picked a level, or when only one person is here.
  const level = ['easy', 'medium', 'pro'].includes(settings?.bot) ? settings.bot : null;
  const bot = makeBots(1)[0];
  const bots = { [bot.id]: { name: `${bot.name.replace(' 🤖', '')} (${({ easy: 'easy', medium: 'club', pro: 'pro' })[level || 'medium']}) 🤖`, color: bot.color } };
  function begin(swap) {
    paused = false;
    let ids = Object.keys(room.players).slice(0, 2);
    if (level || ids.length < 2) ids = [ids[0], bot.id];
    if (st && swap && st.players.every((p) => room.players[p.id] || isBot(p.id))) ids = st.players.map((p) => p.id).reverse();
    st = { bots, mode: modeId, players: ids.map((id) => ({ id, score: M.start, darts: 0, hist: [] })), turn: 0, round: 1, visit: [], visitStart: M.start, darts: [], winner: null, game: (st?.game || 0) + 1, msg: '' };
    push();
  }
  let reported = null;
  const push = () => {
    if (st.winner && reported !== st) { reported = st; room.result?.(st.winner === 'draw' ? [] : [st.winner]); }
    room.broadcast({ t: 'dt-state', st });
    clearTimeout(botTimer);
    const p = st.players[st.turn];
    if (!st.winner && !paused && p && isBot(p.id) && st.visit.length < 3) botTimer = setTimeout(botThrow, st.visit.length ? 1300 : 1700);
  };
  function botThrow() {
    const p = st.players[st.turn];
    if (st.winner || !p || !isBot(p.id) || st.visit.length >= 3) return;
    const [ax, ay] = dartsAim(p.score, M), w = dartsWobble(level || 'medium');
    const g = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    const x = ax + g() * w, y = ay + g() * w;
    room.broadcast({ t: 'dt-aim', id: p.id, x, y });
    setTimeout(() => throwDart(p.id, x, y, 1), 450);
  }
  function endVisit() {
    paused = false;
    const p = st.players[st.turn];
    p.hist.push(st.visit.reduce((a, d) => a + (d.bust ? 0 : d.v), 0));
    st.visit = [];
    if (M.rounds && st.turn === st.players.length - 1 && st.round >= M.rounds) {
      const best = [...st.players].sort((a, b) => b.score - a.score);
      st.winner = best[0].score === best[1]?.score ? 'draw' : best[0].id;
      return push();
    }
    st.turn = (st.turn + 1) % st.players.length;
    if (st.turn === 0) st.round++;
    st.darts = [];
    st.visitStart = st.players[st.turn].score;
    push();
  }
  const off = room.onHost((msg, from) => {
    if (msg.t === 'rejoin') { push(); return; } // a player came back after a refresh: resend the state
    if (msg.t === 'dt-again' && from === room.myId && st.winner) return begin(true);
    if (msg.t === 'left' && !st.winner && st.players.some((p) => p.id === from)) { st.winner = st.players.find((p) => p.id !== from)?.id || 'draw'; st.msg = 'Opponent left.'; return push(); }
    if (msg.t === 'dt-aim' && st.players[st.turn]?.id === from) room.broadcast({ t: 'dt-aim', id: from, x: +msg.x || 0, y: +msg.y || 0 });
    if (msg.t === 'dt-throw') throwDart(from, msg.x, msg.y, msg.steady);
  });
  function throwDart(from, mx, my, ms) {
    if (st.winner || paused || st.players[st.turn].id !== from || st.visit.length >= 3) return;
    const p = st.players[st.turn];
    const steady = Math.max(0, Math.min(1, +ms || 0));
    const spread = 0.05 + 0.05 * (1 - steady);
    const g = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
    const x = Math.max(-1.3, Math.min(1.3, +mx || 0)) + g() * spread, y = Math.max(-1.3, Math.min(1.3, +my || 0)) + g() * spread;
    const s = scoreAt(x, y);
    const d = { x, y, v: s.v, label: s.label, id: from, n: Date.now() };
    p.darts++;
    if (M.rounds) { p.score += s.v; st.visit.push(d); }
    else {
      const left = p.score - s.v;
      const bust = left < 0 || (M.doubleOut && (left === 1 || (left === 0 && s.mult !== 2)));
      if (bust) { paused = true; d.bust = true; p.score = st.visitStart; st.visit.push(d); st.darts.push(d); st.msg = 'BUST!'; push(); st.msg = ''; setTimeout(endVisit, 1600); return; }
      p.score = left; st.visit.push(d);
      if (left === 0) { st.darts.push(d); st.winner = from; st.msg = `Checkout on ${s.label}!`; return push(); }
    }
    st.darts.push(d);
    st.msg = '';
    push();
    if (st.visit.length >= 3) setTimeout(endVisit, 1500);
  }
  begin(false);
  return () => { clearTimeout(botTimer); off(); };
}

/* ============================ CLIENT ============================ */
const SIZE = 640, CX = 320, CY = 320, RAD = 250;
function drawBoard(c) {
  c.clearRect(0, 0, SIZE, SIZE);
  c.save(); c.translate(CX, CY);
  // backboard
  c.fillStyle = '#0d0b24'; c.beginPath(); c.arc(0, 0, RAD * 1.22, 0, 7); c.fill();
  c.strokeStyle = '#7b2cff'; c.lineWidth = 4; c.shadowColor = '#7b2cff'; c.shadowBlur = 20; c.stroke(); c.shadowBlur = 0;
  const ring = (r0, r1, cols) => {
    for (let i = 0; i < 20; i++) {
      const a0 = ((i * 18 - 9 - 90) * Math.PI) / 180, a1 = a0 + (18 * Math.PI) / 180;
      c.beginPath(); c.arc(0, 0, r1 * RAD, a0, a1); c.arc(0, 0, r0 * RAD, a1, a0, true); c.closePath();
      c.fillStyle = cols[i % 2]; c.fill();
    }
  };
  ring(R.outer, R.tIn, ['#1b1745', '#2d2870']);
  ring(R.tIn, R.tOut, ['#ff2bd6', '#00f0ff']);
  ring(R.tOut, R.dIn, ['#1b1745', '#2d2870']);
  ring(R.dIn, R.dOut, ['#ff2bd6', '#00f0ff']);
  c.fillStyle = '#b6ff3b'; c.beginPath(); c.arc(0, 0, R.outer * RAD, 0, 7); c.fill();
  c.fillStyle = '#ff2bd6'; c.shadowColor = '#ff2bd6'; c.shadowBlur = 14; c.beginPath(); c.arc(0, 0, R.bull * RAD, 0, 7); c.fill(); c.shadowBlur = 0;
  c.strokeStyle = '#07061a'; c.lineWidth = 1.5;
  for (let i = 0; i < 20; i++) { const a = ((i * 18 - 9 - 90) * Math.PI) / 180; c.beginPath(); c.moveTo(Math.cos(a) * R.outer * RAD, Math.sin(a) * R.outer * RAD); c.lineTo(Math.cos(a) * RAD, Math.sin(a) * RAD); c.stroke(); }
  c.font = '700 22px Orbitron, sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#f4f2ff';
  ORDER.forEach((n, i) => { const a = ((i * 18 - 90) * Math.PI) / 180; c.fillText(n, Math.cos(a) * RAD * 1.11, Math.sin(a) * RAD * 1.11); });
  c.restore();
}
function drawDart(c, x, y, color, t = 1) {
  // t: 0 = just thrown (big, in flight), 1 = stuck in the board
  const px = CX + x * RAD, py = CY + y * RAD, s = 1 + (1 - t) * 2.5;
  c.save(); c.translate(px, py); c.scale(s, s); c.rotate(-0.6);
  c.strokeStyle = '#c9c4e8'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, 22); c.stroke();
  c.fillStyle = '#3a3478'; c.fillRect(-2.5, 20, 5, 14);
  c.fillStyle = color; c.shadowColor = color; c.shadowBlur = 8;
  c.beginPath(); c.moveTo(0, 32); c.lineTo(-8, 46); c.lineTo(0, 42); c.lineTo(8, 46); c.closePath(); c.fill();
  c.restore();
  c.fillStyle = '#ffffff'; c.beginPath(); c.arc(px, py, 2.2, 0, 7); c.fill();
}

function runClient(room, root, watching = () => {}) {
  root.innerHTML = `
  <div class="dt">
    <div class="dt-stage">
      <canvas width="${SIZE}" height="${SIZE}" class="dt-canvas"></canvas>
      <div class="dt-pop"></div>
      <div class="dt-turn hud-center"></div>
    </div>
    <aside class="dt-side">
      <div class="dt-mode muted"></div>
      <div class="dt-players"></div>
      <div class="dt-visit"></div>
      <div class="dt-steady"><span>STEADY</span><div><i></i></div></div>
      <p class="muted dt-help">Move the mouse to aim and click to throw. Your hand sways, so hold still for a moment and the sway settles (watch the steady bar). Three darts per turn.</p>
    </aside>
    <div class="hud-overlay dt-over hidden"></div>
  </div>`;
  const $ = (q) => root.querySelector(q);
  const canvas = $('canvas'), c = canvas.getContext('2d');
  const boardLayer = document.createElement('canvas'); boardLayer.width = boardLayer.height = SIZE;
  drawBoard(boardLayer.getContext('2d'));
  let st = null, aim = { x: 0, y: -0.35 }, mouse = null, steadyT = 0, lastMoveAt = performance.now(), remoteAim = null, thrownAt = {}, lastAimSend = 0, raf = 0;
  const name = (id) => (room.players[id] ? room.players[id].name : st?.bots?.[id]?.name || 'Player');
  const colorOf = (id) => (room.players[id] ? room.players[id].color : st?.bots?.[id]?.color || '#9a94c9');
  const myTurn = () => st && !st.winner && st.players[st.turn] && st.players[st.turn].id === room.myId && st.visit.length < 3;

  const toBoard = (e) => { const r = canvas.getBoundingClientRect(); return { x: ((e.clientX - r.left) / r.width * SIZE - CX) / RAD, y: ((e.clientY - r.top) / r.height * SIZE - CY) / RAD }; };
  const onMove = (e) => {
    const p = toBoard(e);
    if (mouse && Math.hypot(p.x - mouse.x, p.y - mouse.y) > 0.01) lastMoveAt = performance.now();
    mouse = p;
  };
  canvas.addEventListener('mousemove', onMove);
  canvas.addEventListener('mouseleave', () => { mouse = null; });
  canvas.addEventListener('click', () => {
    if (!myTurn()) return;
    const steady = Math.min(1, (performance.now() - lastMoveAt) / 1400);
    room.send({ t: 'dt-throw', x: +aim.x.toFixed(4), y: +aim.y.toFixed(4), steady: +steady.toFixed(2) });
  });

  function frame(now) {
    raf = requestAnimationFrame(frame);
    c.clearRect(0, 0, SIZE, SIZE);
    c.drawImage(boardLayer, 0, 0);
    if (!st) return;
    for (const d of st.darts) {
      const t = Math.min(1, (Date.now() - (thrownAt[d.n] || 0)) / 220);
      drawDart(c, d.x, d.y, colorOf(d.id), t);
    }
    const steady = Math.min(1, (now - lastMoveAt) / 1400);
    if (myTurn() && mouse) {
      const sway = 0.06 + 0.12 * (1 - steady);
      const tt = now / 1000;
      aim = { x: mouse.x + Math.sin(tt * 2.1) * sway * 0.8 + Math.sin(tt * 5.3) * sway * 0.25, y: mouse.y + Math.cos(tt * 1.7) * sway * 0.7 + Math.sin(tt * 4.1) * sway * 0.25 };
      reticle(aim, '#f4f2ff');
      if (now - lastAimSend > 100) { lastAimSend = now; room.send({ t: 'dt-aim', x: +aim.x.toFixed(3), y: +aim.y.toFixed(3) }); }
    } else if (remoteAim && st.players[st.turn] && remoteAim.id === st.players[st.turn].id && remoteAim.id !== room.myId && !st.winner) {
      remoteAim.sx += (remoteAim.x - remoteAim.sx) * 0.25; remoteAim.sy += (remoteAim.y - remoteAim.sy) * 0.25;
      reticle({ x: remoteAim.sx, y: remoteAim.sy }, colorOf(remoteAim.id));
    }
    $('.dt-steady i').style.width = `${myTurn() ? Math.round(steady * 100) : 0}%`;
  }
  function reticle(p, col) {
    const x = CX + p.x * RAD, y = CY + p.y * RAD;
    c.save(); c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 10; c.lineWidth = 2;
    c.beginPath(); c.arc(x, y, 12, 0, 7); c.stroke();
    c.beginPath(); c.moveTo(x - 20, y); c.lineTo(x - 6, y); c.moveTo(x + 6, y); c.lineTo(x + 20, y); c.moveTo(x, y - 20); c.lineTo(x, y - 6); c.moveTo(x, y + 6); c.lineTo(x, y + 20); c.stroke();
    c.restore();
  }
  raf = requestAnimationFrame(frame);

  function render(prev) {
    const M = MODES[st.mode];
    $('.dt-mode').textContent = M.rounds ? `${M.name} · round ${Math.min(st.round, M.rounds)} of ${M.rounds}` : M.name;
    $('.dt-players').innerHTML = st.players.map((p, i) => {
      const avg = p.darts ? ((M.rounds ? p.score : M.start - p.score) / p.darts * 3).toFixed(1) : '0.0';
      return `<div class="dt-p ${i === st.turn && !st.winner ? 'on' : ''}" style="--c:${colorOf(p.id)}"><b>${esc(name(p.id))}${p.id === room.myId && !room.local ? ' (you)' : ''}</b><strong>${p.score}</strong><span>avg ${avg} · last ${p.hist.length ? p.hist[p.hist.length - 1] : '-'}</span></div>`;
    }).join('');
    const cur = st.players[st.turn];
    $('.dt-visit').innerHTML = [0, 1, 2].map((k) => { const d = st.visit[k]; return `<span class="${d ? (d.bust ? 'bust' : 'hit') : ''}">${d ? esc(d.label) : '·'}</span>`; }).join('') + `<em>${st.visit.reduce((a, d) => a + (d.bust ? 0 : d.v), 0)}</em>`;
    $('.dt-turn').textContent = st.winner ? '' : myTurn() ? (room.local ? `${name(cur.id).toUpperCase()}'S THROW` : 'YOUR THROW') : cur ? `${name(cur.id).toUpperCase()} IS THROWING` : '';
    const nd = st.darts[st.darts.length - 1];
    if (nd && (!prev || !prev.darts.some((d) => d.n === nd.n))) {
      thrownAt[nd.n] = Date.now();
      const pop = $('.dt-pop');
      pop.textContent = st.msg || (nd.v ? (nd.label === 'BULL' ? 'BULLSEYE!' : nd.label.startsWith('T') ? `TRIPLE ${nd.label.slice(1)}` : nd.label.startsWith('D') ? `DOUBLE ${nd.label.slice(1)}` : nd.label) : 'MISS');
      pop.className = 'dt-pop show ' + (nd.bust ? 'bust' : nd.v >= 50 || nd.label.startsWith('T') ? 'big' : '');
      clearTimeout(pop.t); pop.t = setTimeout(() => { pop.className = 'dt-pop'; }, 900);
    }
  }
  const off = room.on((msg) => {
    if (msg.t === 'dt-aim') { if (!remoteAim || remoteAim.id !== msg.id) remoteAim = { id: msg.id, sx: msg.x, sy: msg.y }; remoteAim.x = msg.x; remoteAim.y = msg.y; return; }
    if (msg.t !== 'dt-state') return;
    const prev = st && st.game === msg.st.game ? st : null;
    if (!prev) $('.dt-over').classList.add('hidden');
    st = msg.st;
    watching(!st.players.some((p) => p.id === room.myId));
    if (!prev) for (const d of st.darts) thrownAt[d.n] = 0;
    render(prev);
    if (st.winner) {
      const ov = $('.dt-over');
      const title = st.winner === 'draw' ? 'DRAW' : st.winner === room.myId ? 'YOU WIN!' : `${esc(name(st.winner).toUpperCase())} WINS`;
      ov.innerHTML = `<div class="hud-card"><h2>${title}</h2><p class="muted">${esc(st.msg || '')}</p>
        <ul>${st.players.map((p) => `<li><em></em><b>${esc(name(p.id))}</b><span>${p.score} · ${p.darts} darts</span></li>`).join('')}</ul>
        ${room.isHost ? '<button class="btn primary dt-again">REMATCH</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
      setTimeout(() => ov.classList.remove('hidden'), 1200);
      const a = ov.querySelector('.dt-again'); if (a) a.onclick = () => room.send({ t: 'dt-again' });
    }
  });
  return () => { off(); cancelAnimationFrame(raf); };
}
