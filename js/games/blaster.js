// Blast Arena: top-down arena shooter, last one standing wins the round.
// Each player moves their own ship locally; the host owns bullets, damage,
// pickups and the round flow.

const VW = 960, VH = 600;
const SIZES = { S: [1400, 900], M: [1800, 1150], L: [2300, 1500] };
const R = 18, SPEED = 270, BULLET_V = 950, DMG = 20, FIRE_MS = 260, RAPID_MS = 100;
const SEND_MS = 50, SIM_MS = 33;
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function makeWalls(W, H) {
  // symmetric neon cover blocks
  const w = [];
  const add = (x, y, ww, hh) => { w.push([x, y, ww, hh]); w.push([W - x - ww, y, ww, hh]); w.push([x, H - y - hh, ww, hh]); w.push([W - x - ww, H - y - hh, ww, hh]); };
  add(W * 0.18, H * 0.2, 160, 34);
  add(W * 0.18, H * 0.2, 34, 140);
  add(W * 0.38, H * 0.12, 34, 120);
  add(W * 0.3, H * 0.4, 120, 34);
  w.push([W / 2 - 90, H / 2 - 17, 180, 34], [W / 2 - 17, H / 2 - 90, 34, 180]);
  return w;
}
const hitWall = (walls, x, y, r) => walls.some(([wx, wy, ww, wh]) => x + r > wx && x - r < wx + ww && y + r > wy && y - r < wy + wh);

export default {
  id: 'blaster',
  name: 'Blast Arena',
  ready: true,
  minPlayers: 2,
  start({ room, root, settings }) {
    const cleanups = [];
    cleanups.push(runClient(room, root, settings));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const [W, H] = SIZES[settings?.map] || SIZES.M;
  const walls = makeWalls(W, H);
  const rounds = settings?.rounds || 3;
  let round = 0, phase = 'countdown', phaseEnd = 0, roundWinner = null;
  const P = {};               // id -> { x, y, a, hp, alive, rapidUntil, wins, kills, lastShot }
  let bullets = [], pickups = [], feed = [], nextPickup = 0, bid = 0;

  const spawnPoints = () => [[120, 120], [W - 120, H - 120], [W - 120, 120], [120, H - 120], [W / 2, 90], [W / 2, H - 90], [90, H / 2], [W - 90, H / 2], [W * .3, H * .5], [W * .7, H * .5]];

  function startRound() {
    round++;
    bullets = []; pickups = []; nextPickup = Date.now() + 6000;
    const ids = Object.keys(room.players);
    const pts = spawnPoints().sort(() => Math.random() - 0.5);
    const spawns = {};
    ids.forEach((id, i) => {
      const [x, y] = pts[i % pts.length];
      P[id] = { wins: 0, kills: 0, ...(P[id] || {}), x, y, a: 0, hp: 100, alive: true, rapidUntil: 0, lastShot: 0 };
      spawns[id] = [x, y];
    });
    phase = 'countdown'; phaseEnd = Date.now() + 3000; roundWinner = null;
    room.broadcast({ t: 'ba-round', W, H, walls, round, rounds, spawns, countdown: 3000 });
  }

  function freeSpot() {
    for (let k = 0; k < 50; k++) {
      const x = 60 + Math.random() * (W - 120), y = 60 + Math.random() * (H - 120);
      if (!hitWall(walls, x, y, 30)) return [x, y];
    }
    return [W / 2, H / 3];
  }

  function sim() {
    const now = Date.now();
    if (phase === 'countdown' && now >= phaseEnd) phase = 'fight';
    if (phase === 'roundover' && now >= phaseEnd) {
      if (round >= rounds) return finish();
      startRound();
    }
    if (phase === 'fight') {
      // bullets
      const dt = SIM_MS / 1000;
      bullets = bullets.filter((b) => {
        for (let s = 0; s < 3; s++) {
          b.x += b.vx * dt / 3; b.y += b.vy * dt / 3;
          if (b.x < 0 || b.y < 0 || b.x > W || b.y > H || hitWall(walls, b.x, b.y, 3)) return false;
          for (const [id, p] of Object.entries(P)) {
            if (id === b.by || !p.alive || !room.players[id]) continue;
            if ((p.x - b.x) ** 2 + (p.y - b.y) ** 2 < (R + 4) ** 2) {
              p.hp -= DMG;
              if (p.hp <= 0) {
                p.hp = 0; p.alive = false;
                if (P[b.by]) P[b.by].kills++;
                feed.push([b.by, id]);
              }
              return false;
            }
          }
        }
        return now - b.t < 1500;
      });
      // pickups
      if (now >= nextPickup && pickups.length < 3) {
        const [x, y] = freeSpot();
        pickups.push({ id: ++bid, x, y, k: Math.random() < 0.55 ? 'hp' : 'rapid' });
        nextPickup = now + 7000;
      }
      pickups = pickups.filter((pk) => {
        for (const p of Object.values(P)) {
          if (!p.alive || (p.x - pk.x) ** 2 + (p.y - pk.y) ** 2 > 34 ** 2) continue;
          if (pk.k === 'hp') p.hp = Math.min(100, p.hp + 40); else p.rapidUntil = now + 6000;
          return false;
        }
        return true;
      });
      // round end
      const alive = Object.keys(P).filter((id) => P[id].alive && room.players[id]);
      if (Object.keys(room.players).length > 1 && alive.length <= 1) {
        roundWinner = alive[0] || null;
        if (roundWinner) P[roundWinner].wins++;
        phase = 'roundover'; phaseEnd = now + 3500;
      }
    }
    room.broadcast({
      t: 'ba-state', phase, round, rounds, winner: roundWinner,
      left: Math.max(0, phaseEnd - now),
      ps: Object.fromEntries(Object.entries(P).filter(([id]) => room.players[id]).map(([id, p]) => [id, [Math.round(p.x), Math.round(p.y), +p.a.toFixed(2), p.hp, p.alive ? 1 : 0, p.rapidUntil > now ? 1 : 0, p.wins, p.kills]])),
      bs: bullets.map((b) => [Math.round(b.x), Math.round(b.y)]),
      pk: pickups.map((k) => [k.x | 0, k.y | 0, k.k]),
      fd: feed,
    });
    feed = [];
  }

  function finish() {
    phase = 'over';
    const rows = Object.keys(P).filter((id) => room.players[id]).map((id) => ({ id, wins: P[id].wins, kills: P[id].kills }))
      .sort((a, b) => b.wins - a.wins || b.kills - a.kills);
    room.broadcast({ t: 'ba-over', rows });
  }

  const timer = setInterval(() => { if (phase !== 'over') sim(); }, SIM_MS);
  const off = room.onHost((msg, from) => {
    const p = P[from];
    if (msg.t === 'ba-pos' && p && p.alive) { p.x = +msg.s[0]; p.y = +msg.s[1]; p.a = +msg.s[2]; }
    if (msg.t === 'ba-fire' && p && p.alive && phase === 'fight') {
      const now = Date.now();
      const gap = p.rapidUntil > now ? RAPID_MS : FIRE_MS;
      if (now - p.lastShot < gap - 30) return;
      p.lastShot = now;
      const a = +msg.a;
      bullets.push({ x: p.x + Math.cos(a) * (R + 6), y: p.y + Math.sin(a) * (R + 6), vx: Math.cos(a) * BULLET_V, vy: Math.sin(a) * BULLET_V, by: from, t: now });
    }
    if (msg.t === 'left' && P[from]) { P[from].alive = false; delete P[from]; }
    if (msg.t === 'ba-again' && from === room.myId && phase === 'over') {
      for (const k of Object.keys(P)) delete P[k];
      round = 0; startRound();
    }
  });
  startRound();
  return () => { clearInterval(timer); off(); };
}

/* ============================ CLIENT ============================ */
function runClient(room, root, settings) {
  root.innerHTML = `
  <div class="ba">
    <div class="arena-wrap">
      <canvas width="${VW}" height="${VH}"></canvas>
      <div class="hud-tl"><div class="hud-pill ba-round">ROUND 1/3</div><ol class="hud-board"></ol></div>
      <div class="hud-center ba-alive"></div>
      <div class="hud-feed"></div>
      <div class="ba-hp"><span>HP</span><div><i></i></div><b>100</b></div>
      <div class="hud-overlay hidden"></div>
    </div>
    <p class="muted hud-help">WASD / arrows to move · aim with the mouse · click or hold to fire. Grab ✚ for health and ⚡ for rapid fire. Touch: drag on the left half to move, hold on the right half to aim and fire.</p>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const canvas = $('canvas'), ctx = canvas.getContext('2d');
  const overlay = $('.hud-overlay');
  const cleanups = [];

  let [W, H] = SIZES[settings?.map] || SIZES.M;
  let walls = makeWalls(W, H);
  let st = { phase: 'countdown', ps: {}, bs: [], pk: [], round: 1, rounds: settings?.rounds || 3 };
  let prevPs = {}, stAt = performance.now(), deadline = 0;
  const me = { x: W / 2, y: H / 2, a: 0 };
  let floor = null;

  const color = (id) => (room.players[id] ? room.players[id].color : '#888');
  const name = (id) => (room.players[id] ? room.players[id].name : '?');
  const myState = () => st.ps[room.myId];
  const alive = () => { const s = myState(); return s ? s[4] === 1 : false; };

  function buildFloor() {
    floor = document.createElement('canvas'); floor.width = W; floor.height = H;
    const c = floor.getContext('2d');
    c.fillStyle = '#0c0a24'; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(0,240,255,.07)'; c.lineWidth = 1;
    for (let x = 0; x <= W; x += 50) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    for (let y = 0; y <= H; y += 50) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    c.strokeStyle = '#00f0ff'; c.lineWidth = 6; c.shadowColor = '#00f0ff'; c.shadowBlur = 20; c.strokeRect(3, 3, W - 6, H - 6);
    for (const [x, y, w, h] of walls) {
      c.shadowColor = '#7b2cff'; c.shadowBlur = 18; c.fillStyle = '#1c1842'; c.fillRect(x, y, w, h);
      c.shadowBlur = 0; c.strokeStyle = '#7b2cff'; c.lineWidth = 3; c.strokeRect(x + 1.5, y + 1.5, w - 3, h - 3);
    }
  }
  buildFloor();

  /* ---------- input ---------- */
  const keys = new Set();
  let mouse = null, firing = false, moveTouch = null, aimTouch = null;
  const onKey = (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { e.preventDefault(); e.type === 'keydown' ? keys.add(k) : keys.delete(k); }
  };
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey);
  cleanups.push(() => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); });
  const local = (e) => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) * VW / r.width, (e.clientY - r.top) * VH / r.height]; };
  canvas.addEventListener('pointermove', (e) => {
    const p = local(e);
    if (e.pointerType === 'mouse') mouse = p;
    if (moveTouch && moveTouch.id === e.pointerId) moveTouch.cur = p;
    if (aimTouch && aimTouch.id === e.pointerId) aimTouch.cur = p;
  });
  canvas.addEventListener('pointerdown', (e) => {
    canvas.setPointerCapture(e.pointerId);
    const p = local(e);
    if (e.pointerType === 'mouse') { mouse = p; firing = true; return; }
    if (p[0] < VW / 2) moveTouch = { id: e.pointerId, start: p, cur: p };
    else aimTouch = { id: e.pointerId, cur: p };
  });
  const up = (e) => {
    if (e.pointerType === 'mouse') firing = false;
    if (moveTouch && moveTouch.id === e.pointerId) moveTouch = null;
    if (aimTouch && aimTouch.id === e.pointerId) aimTouch = null;
  };
  canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  /* ---------- network ---------- */
  cleanups.push(room.on((msg) => {
    if (msg.t === 'ba-round') {
      W = msg.W; H = msg.H; walls = msg.walls; buildFloor();
      const s = msg.spawns[room.myId]; if (s) { me.x = s[0]; me.y = s[1]; }
      overlay.classList.add('hidden');
    }
    if (msg.t === 'ba-state') {
      prevPs = st.ps; st = msg; stAt = performance.now(); deadline = performance.now() + msg.left;
      for (const [by, v] of msg.fd) feedLine(by, v);
    }
    if (msg.t === 'ba-over') showOver(msg.rows);
  }));

  function feedLine(by, v) {
    const el = document.createElement('div');
    el.innerHTML = `<b style="color:${color(by)}">${esc(name(by))}</b> 💥 <b style="color:${color(v)}">${esc(name(v))}</b>`;
    $('.hud-feed').prepend(el); setTimeout(() => el.remove(), 4000);
  }
  function showOver(rows) {
    overlay.classList.remove('hidden');
    const medals = ['🥇', '🥈', '🥉'];
    overlay.innerHTML = `<div class="hud-card"><h2>Match over</h2><ul>
      ${rows.map((r, i) => `<li><span>${medals[i] || '#' + (i + 1)}</span><b style="color:${color(r.id)}">${esc(name(r.id))}</b><em>${r.wins} 🏆</em><small>${r.kills} blasts</small></li>`).join('')}
      </ul>${room.isHost ? '<button class="btn primary ba-again">REMATCH</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
    const b = overlay.querySelector('.ba-again'); if (b) b.addEventListener('click', () => room.send({ t: 'ba-again' }));
  }

  /* ---------- loop ---------- */
  let last = performance.now(), sendAcc = 0, lastFire = 0, raf;
  function frame(now) {
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    const camX = Math.max(-40, Math.min(W - VW + 40, me.x - VW / 2)), camY = Math.max(-40, Math.min(H - VH + 40, me.y - VH / 2));

    if (alive() && st.phase === 'fight') {
      let dx = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
      let dy = (keys.has('s') || keys.has('arrowdown') ? 1 : 0) - (keys.has('w') || keys.has('arrowup') ? 1 : 0);
      if (moveTouch) { const ox = moveTouch.cur[0] - moveTouch.start[0], oy = moveTouch.cur[1] - moveTouch.start[1], d = Math.hypot(ox, oy); if (d > 10) { dx = ox / Math.max(d, 50); dy = oy / Math.max(d, 50); } }
      const len = Math.hypot(dx, dy); if (len > 1) { dx /= len; dy /= len; }
      const nx = me.x + dx * SPEED * dt, ny = me.y + dy * SPEED * dt;
      if (nx > R && nx < W - R && !hitWall(walls, nx, me.y, R)) me.x = nx;
      if (ny > R && ny < H - R && !hitWall(walls, me.x, ny, R)) me.y = ny;
      const aimAt = aimTouch ? aimTouch.cur : mouse;
      if (aimAt) me.a = Math.atan2(aimAt[1] + camY - me.y, aimAt[0] + camX - me.x);
      const s = myState();
      if ((firing || aimTouch) && now - lastFire > (s && s[5] ? RAPID_MS : FIRE_MS)) { lastFire = now; room.send({ t: 'ba-fire', a: +me.a.toFixed(3) }); }
    }
    sendAcc += dt * 1000;
    if (sendAcc >= SEND_MS) { sendAcc = 0; room.send({ t: 'ba-pos', s: [Math.round(me.x), Math.round(me.y), +me.a.toFixed(2)] }); }

    // draw
    ctx.fillStyle = '#07061a'; ctx.fillRect(0, 0, VW, VH);
    ctx.save(); ctx.translate(-Math.round(camX), -Math.round(camY));
    ctx.drawImage(floor, 0, 0);
    // pickups
    for (const [x, y, k] of st.pk || []) {
      const pulse = 1 + Math.sin(now / 200) * 0.1;
      ctx.save(); ctx.translate(x, y); ctx.scale(pulse, pulse);
      const c = k === 'hp' ? '#b6ff3b' : '#ffb020';
      ctx.shadowColor = c; ctx.shadowBlur = 18; ctx.strokeStyle = c; ctx.lineWidth = 3;
      ctx.beginPath(); ctx.arc(0, 0, 16, 0, 7); ctx.stroke(); ctx.shadowBlur = 0;
      ctx.fillStyle = c; ctx.font = '900 18px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(k === 'hp' ? '✚' : '⚡', 0, 1); ctx.restore();
    }
    // bullets
    ctx.fillStyle = '#fff';
    for (const [x, y] of st.bs || []) { ctx.shadowColor = '#00f0ff'; ctx.shadowBlur = 12; ctx.beginPath(); ctx.arc(x, y, 4, 0, 7); ctx.fill(); }
    ctx.shadowBlur = 0;
    // players
    const a = Math.min(1, (now - stAt) / SIM_MS);
    for (const [id, s] of Object.entries(st.ps || {})) {
      if (!room.players[id]) continue;
      let [x, y, ang, hp, al, rapid] = s;
      if (id === room.myId) { x = me.x; y = me.y; ang = me.a; }
      else { const p = prevPs[id]; if (p) { x = p[0] + (x - p[0]) * a; y = p[1] + (y - p[1]) * a; } }
      const c = color(id);
      if (!al) { ctx.globalAlpha = 0.35; ctx.strokeStyle = c; ctx.lineWidth = 3; ctx.beginPath(); ctx.moveTo(x - 10, y - 10); ctx.lineTo(x + 10, y + 10); ctx.moveTo(x + 10, y - 10); ctx.lineTo(x - 10, y + 10); ctx.stroke(); ctx.globalAlpha = 1; continue; }
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      ctx.fillStyle = '#f4f2ff'; ctx.fillRect(R - 6, -4, 18, 8);
      ctx.shadowColor = rapid ? '#ffb020' : c; ctx.shadowBlur = 20; ctx.fillStyle = c;
      ctx.beginPath(); ctx.arc(0, 0, R, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(7,6,26,.6)'; ctx.beginPath(); ctx.arc(4, 0, 7, 0, 7); ctx.fill();
      ctx.restore();
      if (id === room.myId) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(x, y, R + 4, 0, 7); ctx.stroke(); }
      ctx.fillStyle = '#2e2865'; ctx.fillRect(x - 22, y - R - 14, 44, 5);
      ctx.fillStyle = hp > 50 ? '#b6ff3b' : hp > 25 ? '#ffb020' : '#ff5c7a'; ctx.fillRect(x - 22, y - R - 14, 44 * hp / 100, 5);
      ctx.fillStyle = '#fff'; ctx.font = '700 12px "Chakra Petch", sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
      ctx.fillText(name(id), x, y - R - 20);
    }
    ctx.restore();

    // crosshair
    if (mouse && alive()) { ctx.strokeStyle = '#00f0ff'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mouse[0], mouse[1], 10, 0, 7); ctx.moveTo(mouse[0] - 16, mouse[1]); ctx.lineTo(mouse[0] - 6, mouse[1]); ctx.moveTo(mouse[0] + 6, mouse[1]); ctx.lineTo(mouse[0] + 16, mouse[1]); ctx.moveTo(mouse[0], mouse[1] - 16); ctx.lineTo(mouse[0], mouse[1] - 6); ctx.moveTo(mouse[0], mouse[1] + 6); ctx.lineTo(mouse[0], mouse[1] + 16); ctx.stroke(); }
    if (moveTouch) { ctx.strokeStyle = 'rgba(255,255,255,.4)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(moveTouch.start[0], moveTouch.start[1], 50, 0, 7); ctx.stroke(); ctx.fillStyle = 'rgba(255,255,255,.4)'; ctx.beginPath(); ctx.arc(moveTouch.cur[0], moveTouch.cur[1], 20, 0, 7); ctx.fill(); }

    // banners
    const big = (text, c) => { ctx.fillStyle = 'rgba(7,6,26,.4)'; ctx.fillRect(0, 0, VW, VH); ctx.fillStyle = c; ctx.font = '900 64px Orbitron, sans-serif'; ctx.textAlign = 'center'; ctx.shadowColor = c; ctx.shadowBlur = 30; ctx.fillText(text, VW / 2, VH / 2 + 20); ctx.shadowBlur = 0; };
    const left = Math.max(0, deadline - now);
    if (st.phase === 'countdown') big(String(Math.max(1, Math.ceil(left / 1000))), '#00f0ff');
    else if (st.phase === 'roundover') big(st.winner ? `${name(st.winner).toUpperCase()} WINS` : 'DRAW', st.winner ? color(st.winner) : '#9a94c9');
    else if (st.phase === 'fight' && !alive()) { ctx.fillStyle = '#ff5c7a'; ctx.font = '900 28px Orbitron, sans-serif'; ctx.textAlign = 'center'; ctx.fillText('YOU WERE BLASTED · SPECTATING', VW / 2, VH - 30); }

    // HUD
    const ps = st.ps || {};
    const ids = Object.keys(ps).filter((id) => room.players[id]);
    $('.ba-round').textContent = `ROUND ${st.round || 1}/${st.rounds || 1}`;
    $('.ba-alive').textContent = `${ids.filter((id) => ps[id][4]).length} ALIVE`;
    $('.hud-board').innerHTML = ids.sort((p, q) => ps[q][6] - ps[p][6] || ps[q][7] - ps[p][7]).map((id, i) =>
      `<li class="${id === room.myId ? 'me' : ''}"><span>${i + 1}</span><b style="color:${color(id)};${ps[id][4] ? '' : 'opacity:.45'}">${esc(name(id))}</b><em>${ps[id][6]} 🏆</em></li>`).join('');
    const hp = myState() ? myState()[3] : 100;
    $('.ba-hp i').style.width = hp + '%';
    $('.ba-hp i').style.background = hp > 50 ? 'var(--lime)' : hp > 25 ? 'var(--amber)' : 'var(--danger)';
    $('.ba-hp b').textContent = hp;
  }
  raf = requestAnimationFrame(frame);
  cleanups.push(() => cancelAnimationFrame(raf));
  return () => cleanups.forEach((f) => f());
}
