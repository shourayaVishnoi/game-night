// Neon Turf: territory capture.
// Leave your zone to lay a light trail, return home to claim the loop.
// Anyone who crosses your trail cuts you out. Biggest territory at the buzzer wins.
// The host simulates a grid; clients get a snapshot, then per-tick diffs.

const SIZES = { S: [70, 46], M: [100, 64], L: [140, 90] };
const TICK = 100;            // ms per step (10 cells per second)
const CELL = 22;             // px per cell on screen
const VW = 960, VH = 600;    // canvas size
const RESPAWN_MS = 2500;
const DIRS = [[0, -1], [1, 0], [0, 1], [-1, 0]]; // up right down left
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export default {
  id: 'turf',
  name: 'Neon Turf',
  ready: true,
  minPlayers: 1,
  start({ room, root, settings }) {
    const cleanups = [];
    cleanups.push(runClient(room, root)); // client first so it hears the host's first snapshot
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const [W, H] = SIZES[settings?.map] || SIZES.M;
  const duration = Math.max(60, (settings?.time || 90) * 2) * 1000; // turf rounds run a little longer
  const grid = new Uint8Array(W * H);  // 0 = empty, else slot+1
  const slots = [];                     // slot -> player id
  const P = {};                         // id -> { x, y, d, nd, alive, trail:[], trailSet:Set, respawnAt, kills }
  let endsAt = 0, phase = 'countdown', startAt = Date.now() + 3000;
  let changes = [], cleared = [], events = [];

  const slotOf = (id) => slots.indexOf(id);
  const setCell = (i, v) => { if (grid[i] !== v) { grid[i] = v; changes.push(i, v); } };

  function spawn(id) {
    let x, y, tries = 0;
    do {
      x = 4 + Math.floor(Math.random() * (W - 8)); y = 4 + Math.floor(Math.random() * (H - 8)); tries++;
      let free = true;
      for (let dy = -3; dy <= 3 && free; dy++) for (let dx = -3; dx <= 3; dx++) if (grid[(y + dy) * W + x + dx]) { free = false; break; }
      if (free || tries > 200) break;
    } while (true);
    const v = slotOf(id) + 1;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) setCell((y + dy) * W + x + dx, v);
    const d = Math.floor(Math.random() * 4);
    P[id] = { ...(P[id] || { kills: 0, best: 0 }), x, y, d, nd: d, alive: true, trail: [], trailSet: new Set(), respawnAt: 0 };
  }

  function addPlayer(id) {
    if (slotOf(id) === -1) {
      const free = slots.indexOf(null);
      if (free >= 0) slots[free] = id; else slots.push(id);
    }
    spawn(id);
  }

  function kill(id, by) {
    const p = P[id]; if (!p || !p.alive) return;
    p.alive = false; p.respawnAt = Date.now() + RESPAWN_MS;
    const v = slotOf(id) + 1;
    for (let i = 0; i < grid.length; i++) if (grid[i] === v) setCell(i, 0);
    p.trail = []; p.trailSet.clear(); cleared.push(id);
    if (by && by !== id && P[by]) P[by].kills++;
    events.push(by && by !== id ? [by, id] : [null, id]);
  }

  function claim(id) {
    const p = P[id], v = slotOf(id) + 1;
    for (const i of p.trail) setCell(i, v);
    p.trail = []; p.trailSet.clear(); cleared.push(id);
    // flood from the border through cells that are not ours; anything unreached is enclosed
    const seen = new Uint8Array(W * H);
    const stack = [];
    for (let x = 0; x < W; x++) { stack.push(x, (H - 1) * W + x); }
    for (let y = 0; y < H; y++) { stack.push(y * W, y * W + W - 1); }
    while (stack.length) {
      const i = stack.pop();
      if (seen[i] || grid[i] === v) continue;
      seen[i] = 1;
      const x = i % W, y = (i - x) / W;
      if (x > 0) stack.push(i - 1); if (x < W - 1) stack.push(i + 1);
      if (y > 0) stack.push(i - W); if (y < H - 1) stack.push(i + W);
    }
    for (let i = 0; i < grid.length; i++) {
      if (!seen[i] && grid[i] !== v) {
        // an enclosed rival head loses its own trail if we swallow it? keep simple: just take the land
        setCell(i, v);
      }
    }
  }

  function step() {
    const now = Date.now();
    if (phase === 'countdown') { if (now >= startAt) { phase = 'play'; endsAt = now + duration; } else return broadcastTick(); }
    if (phase !== 'play') return;
    if (now >= endsAt) return finish();

    for (const id of Object.keys(room.players)) if (!P[id]) addPlayer(id);
    const ids = Object.keys(P);
    // respawns
    for (const id of ids) { const p = P[id]; if (!p.alive && p.respawnAt && now >= p.respawnAt && room.players[id]) spawn(id); }
    // move
    const heads = {};
    for (const id of ids) {
      const p = P[id]; if (!p.alive) continue;
      if ((p.nd + 2) % 4 !== p.d) p.d = p.nd;
      const nx = p.x + DIRS[p.d][0], ny = p.y + DIRS[p.d][1];
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue; // the edge is a safe wall: wait there until the player turns
      p.x = nx; p.y = ny;
      heads[id] = p.y * W + p.x;
    }
    // trail hits
    for (const id of Object.keys(heads)) {
      const i = heads[id];
      for (const other of ids) {
        const o = P[other];
        if (o.alive && o.trailSet.has(i)) kill(other, id); // crossing a trail (yours too) cuts it
      }
    }
    // head-on collisions outside home: both out
    const byCell = {};
    for (const id of Object.keys(heads)) if (P[id].alive) (byCell[heads[id]] ||= []).push(id);
    for (const list of Object.values(byCell)) if (list.length > 1) list.forEach((id) => { if (grid[heads[id]] !== slotOf(id) + 1) kill(id, null); });
    // trail / claim
    for (const id of Object.keys(heads)) {
      const p = P[id]; if (!p.alive) continue;
      const i = heads[id], v = slotOf(id) + 1;
      if (grid[i] === v) { if (p.trail.length) claim(id); }
      else { p.trail.push(i); p.trailSet.add(i); p.addTrail = true; }
    }
    broadcastTick();
  }

  function scores() {
    const counts = new Array(slots.length + 1).fill(0);
    for (let i = 0; i < grid.length; i++) counts[grid[i]]++;
    const out = {};
    slots.forEach((id, s) => { if (id && P[id]) { out[id] = counts[s + 1]; P[id].best = Math.max(P[id].best, counts[s + 1]); } });
    return out;
  }

  function broadcastTick() {
    const ps = {};
    for (const [id, p] of Object.entries(P)) { ps[id] = [p.x, p.y, p.d, p.alive ? 1 : 0, p.addTrail ? 1 : 0]; p.addTrail = false; }
    room.broadcast({ t: 'nt-tick', sl: slots, ps, ch: changes, clr: cleared, ev: events, sc: scores(), phase,
      left: phase === 'play' ? endsAt - Date.now() : startAt - Date.now() });
    changes = []; cleared = []; events = [];
  }

  function snapshot(to) {
    const msg = { t: 'nt-snap', W, H, grid: Array.from(grid), slots,
      trails: Object.fromEntries(Object.entries(P).map(([id, p]) => [id, p.trail])) };
    to ? room.sendTo(to, msg) : room.broadcast(msg);
  }

  function finish() {
    phase = 'over';
    const sc = scores();
    const total = W * H;
    const rows = Object.keys(P).filter((id) => room.players[id]).map((id) => ({ id, pct: (100 * (sc[id] || 0)) / total, best: (100 * P[id].best) / total, kills: P[id].kills }))
      .sort((a, b) => b.pct - a.pct || b.best - a.best);
    room.result?.(rows.slice(0, 1).map((r) => r.id));
    room.broadcast({ t: 'nt-over', rows });
  }

  for (const id of Object.keys(room.players)) addPlayer(id);
  snapshot();
  changes = [];
  const known = new Set(Object.keys(room.players));
  const timer = setInterval(() => {
    for (const id of Object.keys(room.players)) if (!known.has(id)) { known.add(id); addPlayer(id); snapshot(id); }
    step();
  }, TICK);

  const off = room.onHost((msg, from) => {
    if (msg.t === 'rejoin') { snapshot(from); return; } // a player came back after a refresh: resend the state
    if (msg.t === 'nt-in' && P[from] && msg.d >= 0 && msg.d < 4) P[from].nd = msg.d;
    if (msg.t === 'left' && P[from]) {
      kill(from, null);
      const s = slotOf(from); if (s >= 0) slots[s] = null;
      delete P[from]; known.delete(from);
    }
    if (msg.t === 'nt-again' && from === room.myId && phase === 'over') {
      grid.fill(0);
      for (const id of Object.keys(P)) delete P[id];
      slots.length = 0;
      for (const id of Object.keys(room.players)) addPlayer(id);
      phase = 'countdown'; startAt = Date.now() + 3000; changes = [];
      snapshot();
    }
  });
  return () => { clearInterval(timer); off(); };
}

/* ============================ CLIENT ============================ */
function runClient(room, root) {
  root.innerHTML = `
  <div class="nt">
    <div class="nt-wrap">
      <canvas width="${VW}" height="${VH}"></canvas>
      <div class="nt-hud">
        <div class="nt-timer">--:--</div>
        <ol class="nt-board"></ol>
      </div>
      <div class="nt-me"></div>
      <div class="nt-feed"></div>
      <div class="nt-overlay hidden"></div>
    </div>
    <p class="muted nt-help">Steer with WASD / arrow keys, or swipe on touch screens. Leave your zone, loop back home to claim land. Don't let anyone cross your trail!</p>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const canvas = $('canvas'), ctx = canvas.getContext('2d');
  const overlay = $('.nt-overlay');
  const cleanups = [];

  let W = 0, H = 0, grid = null, slots = [];
  const trails = {};          // id -> array of cell indexes
  let ps = {}, prev = {}, tickAt = performance.now();
  let deadline = 0, phase = 'countdown', scores = {};
  let terrCanvas = null, terrCtx = null; // offscreen territory layer, 1px per cell

  const color = (id) => (room.players[id] ? room.players[id].color : '#888');
  const name = (id) => (room.players[id] ? room.players[id].name : '?');

  function paintCell(i) {
    const v = grid[i];
    const x = i % W, y = (i - x) / W;
    if (!v) { terrCtx.clearRect(x, y, 1, 1); return; }
    terrCtx.fillStyle = color(slots[v - 1]);
    terrCtx.fillRect(x, y, 1, 1);
  }
  function repaintAll() {
    terrCanvas = document.createElement('canvas'); terrCanvas.width = W; terrCanvas.height = H;
    terrCtx = terrCanvas.getContext('2d');
    for (let i = 0; i < grid.length; i++) if (grid[i]) paintCell(i);
  }

  cleanups.push(room.on((msg) => {
    if (msg.t === 'nt-snap') {
      W = msg.W; H = msg.H; grid = Uint8Array.from(msg.grid); slots = msg.slots;
      for (const k of Object.keys(trails)) delete trails[k];
      Object.assign(trails, msg.trails);
      repaintAll();
      overlay.classList.add('hidden');
    }
    if (msg.t === 'nt-tick' && grid) {
      if (JSON.stringify(msg.sl) !== JSON.stringify(slots)) { slots = msg.sl; repaintAll(); }
      prev = ps; ps = msg.ps; tickAt = performance.now();
      phase = msg.phase; deadline = performance.now() + msg.left; scores = msg.sc || {};
      for (let k = 0; k < msg.ch.length; k += 2) { grid[msg.ch[k]] = msg.ch[k + 1]; paintCell(msg.ch[k]); }
      for (const id of msg.clr) trails[id] = [];
      for (const [id, p] of Object.entries(ps)) if (p[4]) (trails[id] ||= []).push(p[1] * W + p[0]);
      for (const ev of msg.ev) feed(ev);
      renderBoard();
    }
    if (msg.t === 'nt-over') showOver(msg.rows);
  }));

  function feed([by, victim]) {
    const el = document.createElement('div');
    el.innerHTML = by
      ? `<b style="color:${color(by)}">${esc(name(by))}</b> cut <b style="color:${color(victim)}">${esc(name(victim))}</b>`
      : `<b style="color:${color(victim)}">${esc(name(victim))}</b> was knocked out`;
    $('.nt-feed').prepend(el);
    setTimeout(() => el.remove(), 4000);
  }

  function pct(id) { return W ? (100 * (scores[id] || 0)) / (W * H) : 0; }
  function renderBoard() {
    const list = Object.keys(ps).filter((id) => room.players[id]).sort((a, b) => (scores[b] || 0) - (scores[a] || 0)).slice(0, 6);
    $('.nt-board').innerHTML = list.map((id, i) =>
      `<li class="${id === room.myId ? 'me' : ''}"><span>${i + 1}</span><b style="color:${color(id)}">${esc(name(id))}</b><em>${pct(id).toFixed(1)}%</em></li>`).join('');
    const me = ps[room.myId];
    $('.nt-me').innerHTML = me ? `<b>${pct(room.myId).toFixed(1)}%</b> ${me[3] ? '' : '<span>Respawning…</span>'}` : '';
  }

  function showOver(rows) {
    overlay.classList.remove('hidden');
    const medals = ['🥇', '🥈', '🥉'];
    overlay.innerHTML = `<div class="nt-card"><h2>Time!</h2>
      <ul>${rows.map((r, i) => `<li><span>${medals[i] || '#' + (i + 1)}</span><b style="color:${color(r.id)}">${esc(name(r.id))}</b>
        <em>${r.pct.toFixed(1)}%</em><small>best ${r.best.toFixed(1)}% · ${r.kills} cuts</small></li>`).join('')}</ul>
      ${room.isHost ? '<button class="btn primary nt-again">PLAY AGAIN</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
    const b = overlay.querySelector('.nt-again'); if (b) b.addEventListener('click', () => room.send({ t: 'nt-again' }));
  }

  /* ---------- input ---------- */
  let lastD = -1;
  const sendDir = (d) => { if (d !== lastD) { lastD = d; room.send({ t: 'nt-in', d }); } setTimeout(() => { lastD = -1; }, 150); };
  const keyMap = { arrowup: 0, w: 0, arrowright: 1, d: 1, arrowdown: 2, s: 2, arrowleft: 3, a: 3 };
  const onKey = (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const d = keyMap[e.key.toLowerCase()];
    if (d !== undefined) { e.preventDefault(); sendDir(d); }
  };
  window.addEventListener('keydown', onKey);
  cleanups.push(() => window.removeEventListener('keydown', onKey));
  let touch = null;
  canvas.addEventListener('pointerdown', (e) => { touch = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointermove', (e) => {
    if (!touch) return;
    const dx = e.clientX - touch[0], dy = e.clientY - touch[1];
    if (Math.hypot(dx, dy) > 24) { sendDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 1 : 3) : (dy > 0 ? 2 : 0)); touch = [e.clientX, e.clientY]; }
  });
  canvas.addEventListener('pointerup', () => { touch = null; });

  /* ---------- render ---------- */
  let cam = null, raf;
  function draw() {
    raf = requestAnimationFrame(draw);
    ctx.fillStyle = '#07061a'; ctx.fillRect(0, 0, VW, VH);
    if (!grid) return;
    const a = Math.min(1, (performance.now() - tickAt) / TICK);
    const pos = (id) => {
      const p = ps[id], q = prev[id];
      if (!p) return null;
      if (!q || !p[3] || Math.abs(q[0] - p[0]) + Math.abs(q[1] - p[1]) > 1) return [p[0], p[1]];
      return [q[0] + (p[0] - q[0]) * a, q[1] + (p[1] - q[1]) * a];
    };
    const me = pos(room.myId) || [W / 2, H / 2];
    const target = [me[0] * CELL + CELL / 2 - VW / 2, me[1] * CELL + CELL / 2 - VH / 2];
    cam = cam ? [cam[0] + (target[0] - cam[0]) * 0.25, cam[1] + (target[1] - cam[1]) * 0.25] : target;
    ctx.save();
    ctx.translate(-Math.round(cam[0]), -Math.round(cam[1]));

    // board background and grid
    ctx.fillStyle = '#0d0b26'; ctx.fillRect(0, 0, W * CELL, H * CELL);
    ctx.strokeStyle = 'rgba(0,240,255,.06)'; ctx.lineWidth = 1;
    const x0 = Math.max(0, Math.floor(cam[0] / CELL)), x1 = Math.min(W, Math.ceil((cam[0] + VW) / CELL));
    const y0 = Math.max(0, Math.floor(cam[1] / CELL)), y1 = Math.min(H, Math.ceil((cam[1] + VH) / CELL));
    ctx.beginPath();
    for (let x = x0; x <= x1; x++) { ctx.moveTo(x * CELL, y0 * CELL); ctx.lineTo(x * CELL, y1 * CELL); }
    for (let y = y0; y <= y1; y++) { ctx.moveTo(x0 * CELL, y * CELL); ctx.lineTo(x1 * CELL, y * CELL); }
    ctx.stroke();
    ctx.strokeStyle = '#ff2bd6'; ctx.lineWidth = 4; ctx.shadowColor = '#ff2bd6'; ctx.shadowBlur = 14;
    ctx.strokeRect(-2, -2, W * CELL + 4, H * CELL + 4); ctx.shadowBlur = 0;

    // territory (scaled 1px-per-cell layer)
    ctx.imageSmoothingEnabled = false;
    ctx.globalAlpha = 0.55;
    ctx.drawImage(terrCanvas, 0, 0, W * CELL, H * CELL);
    ctx.globalAlpha = 1;

    // trails
    for (const [id, tr] of Object.entries(trails)) {
      if (!tr || !tr.length) continue;
      ctx.fillStyle = color(id); ctx.globalAlpha = 0.45;
      for (const i of tr) { const x = i % W, y = (i - x) / W; ctx.fillRect(x * CELL + 4, y * CELL + 4, CELL - 8, CELL - 8); }
      ctx.globalAlpha = 1;
    }
    // heads
    for (const id of Object.keys(ps)) {
      const p = ps[id]; if (!p[3]) continue;
      const [x, y] = pos(id);
      const c = color(id);
      ctx.shadowColor = c; ctx.shadowBlur = 18; ctx.fillStyle = c;
      ctx.fillRect(x * CELL + 1, y * CELL + 1, CELL - 2, CELL - 2);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.strokeRect(x * CELL + 2, y * CELL + 2, CELL - 4, CELL - 4);
      ctx.fillStyle = '#fff'; ctx.font = '700 13px "Chakra Petch", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(name(id), x * CELL + CELL / 2, y * CELL - 8);
    }
    ctx.restore();

    // minimap
    const mw = 150, mh = mw * H / W, mx = VW - mw - 14, my = VH - mh - 14;
    ctx.fillStyle = 'rgba(7,6,26,.8)'; ctx.fillRect(mx - 3, my - 3, mw + 6, mh + 6);
    ctx.globalAlpha = 0.9; ctx.drawImage(terrCanvas, mx, my, mw, mh); ctx.globalAlpha = 1;
    ctx.strokeStyle = '#2e2865'; ctx.strokeRect(mx - 3, my - 3, mw + 6, mh + 6);
    for (const id of Object.keys(ps)) { const p = ps[id]; if (!p[3]) continue; ctx.fillStyle = id === room.myId ? '#fff' : color(id); ctx.fillRect(mx + p[0] * mw / W - 2, my + p[1] * mh / H - 2, 4, 4); }

    // timer / countdown
    const left = Math.max(0, deadline - performance.now());
    if (phase === 'countdown') {
      ctx.fillStyle = 'rgba(7,6,26,.5)'; ctx.fillRect(0, 0, VW, VH);
      ctx.fillStyle = '#b6ff3b'; ctx.font = '900 96px Orbitron, sans-serif'; ctx.textAlign = 'center'; ctx.shadowColor = '#b6ff3b'; ctx.shadowBlur = 30;
      ctx.fillText(String(Math.max(1, Math.ceil(left / 1000))), VW / 2, VH / 2 + 30); ctx.shadowBlur = 0;
      $('.nt-timer').textContent = 'GET READY';
    } else if (phase === 'play') {
      const s = Math.ceil(left / 1000);
      $('.nt-timer').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
      $('.nt-timer').classList.toggle('low', s <= 10);
    }
  }
  draw();
  cleanups.push(() => cancelAnimationFrame(raf));
  return () => cleanups.forEach((f) => f());
}
