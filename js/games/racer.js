// Turbo Rush: top-down arcade racing.
// Each player drives their own car locally (instant controls) and streams its
// position; the host runs the countdown, finish order and results.

const VW = 960, VH = 600;
const ROAD = 150;                // road width in px
const SEND_MS = 50;
// Track centrelines in 0..1 space (closed loops). Map size picks the track.
const TRACKS = {
  S: { name: 'Neon Oval', size: [2200, 1400], pts: [[.15, .5], [.2, .2], [.5, .12], [.8, .2], [.86, .5], [.8, .8], [.5, .88], [.2, .8]] },
  M: { name: 'Pixel Pass', size: [3000, 2000], pts: [[.12, .55], [.12, .2], [.35, .12], [.5, .3], [.65, .12], [.88, .2], [.88, .55], [.7, .62], [.85, .85], [.5, .9], [.3, .75], [.15, .85]] },
  L: { name: 'Hyper Loop', size: [3800, 2500], pts: [[.08, .5], [.1, .15], [.3, .1], [.38, .35], [.5, .15], [.7, .08], [.92, .18], [.85, .45], [.65, .45], [.6, .62], [.9, .7], [.88, .9], [.55, .92], [.4, .72], [.25, .9], [.08, .82]] },
};
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
const fmtT = (ms) => { const s = ms / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`; };

function buildTrack(key) {
  const t = TRACKS[key] || TRACKS.M;
  const [TW, TH] = t.size;
  const P = t.pts.map(([x, y]) => [x * TW, y * TH]);
  const out = [];
  const n = P.length, STEPS = 24;
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let s = 0; s < STEPS; s++) {
      const u = s / STEPS, u2 = u * u, u3 = u2 * u;
      out.push([0, 1].map((k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3)));
    }
  }
  // boost pads every ~1/5 of the lap, on straight-ish parts
  const pads = [];
  for (let k = 1; k <= 4; k++) pads.push(Math.floor((out.length * k) / 5) + 6);
  return { ...t, W: TW, H: TH, line: out, N: out.length, pads };
}

export default {
  id: 'racer',
  name: 'Turbo Rush',
  ready: true,
  minPlayers: 1,
  start({ room, root, settings }) {
    const cleanups = [];
    cleanups.push(runClient(room, root, settings));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const laps = settings?.rounds || 3;
  const map = settings?.map || 'M';
  const grid = Object.keys(room.players);              // starting order
  let phase = 'countdown', startAt = Date.now() + 4000, firstFinish = 0;
  const cars = {};                                      // id -> latest state array
  const finished = [];                                  // [{id, time}]

  const begin = () => room.broadcast({ t: 'tr-setup', map, laps, grid, startAt: 4000 });
  begin();

  const relay = setInterval(() => {
    if (phase === 'race' && (finished.length && (Date.now() - firstFinish > 30000 || Object.keys(room.players).every((id) => finished.some((f) => f.id === id))))) end();
    room.broadcast({ t: 'tr-cars', cars, phase, finished });
  }, SEND_MS);
  const go = setTimeout(() => { phase = 'race'; }, 4000);

  function end() {
    if (phase === 'over') return;
    phase = 'over';
    const rest = Object.keys(room.players).filter((id) => !finished.some((f) => f.id === id))
      .sort((a, b) => ((cars[b] && cars[b][5]) || 0) - ((cars[a] && cars[a][5]) || 0));
    room.broadcast({ t: 'tr-over', finished, dnf: rest });
  }

  const off = room.onHost((msg, from) => {
    if (msg.t === 'tr-pos') cars[from] = msg.s;
    if (msg.t === 'tr-finish' && phase === 'race' && !finished.some((f) => f.id === from)) {
      finished.push({ id: from, time: +msg.time || 0 });
      if (finished.length === 1) firstFinish = Date.now();
    }
    if (msg.t === 'left') delete cars[from];
    if (msg.t === 'tr-again' && from === room.myId && phase === 'over') {
      for (const k of Object.keys(cars)) delete cars[k];
      finished.length = 0; phase = 'countdown';
      grid.length = 0; grid.push(...Object.keys(room.players));
      startAt = Date.now() + 4000;
      begin();
      setTimeout(() => { phase = 'race'; }, 4000);
    }
  });
  return () => { clearInterval(relay); clearTimeout(go); off(); };
}

/* ============================ CLIENT ============================ */
function runClient(room, root, settings) {
  root.innerHTML = `
  <div class="tr">
    <div class="arena-wrap">
      <canvas width="${VW}" height="${VH}"></canvas>
      <div class="hud-tl"><div class="hud-pill tr-lap">LAP 1/3</div><ol class="hud-board"></ol></div>
      <div class="hud-center tr-pos"></div>
      <div class="hud-feed"></div>
      <div class="tr-speed"><b>0</b><span>KM/H</span></div>
      <div class="hud-overlay hidden"></div>
    </div>
    <p class="muted hud-help">W / ↑ accelerate · S / ↓ brake &amp; reverse · A D / ← → steer · Space to drift. Hit the amber pads for a boost. Touch: hold the left or right side of the screen to steer.</p>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const canvas = $('canvas'), ctx = canvas.getContext('2d');
  const overlay = $('.hud-overlay');
  const cleanups = [];

  let T = buildTrack(settings?.map || 'M');
  let laps = settings?.rounds || 3;
  let phase = 'countdown', goAt = performance.now() + 4000, raceStart = 0;
  let others = {}, prevOthers = {}, othersAt = performance.now(), finished = [];
  const me = { x: 0, y: 0, a: 0, v: 0, prog: 0, idx: 0, boost: 0, done: false, finishMs: 0 };
  let trackLayer = null;

  const color = (id) => (room.players[id] ? room.players[id].color : '#888');
  const name = (id) => (room.players[id] ? room.players[id].name : '?');

  function placeOnGrid(gridOrder) {
    const slot = Math.max(0, gridOrder.indexOf(room.myId));
    const back = 3 + Math.floor(slot / 2) * 3;           // rows behind the line
    const i = (T.N - back) % T.N;
    const [x0, y0] = T.line[i], [x1, y1] = T.line[(i + 1) % T.N];
    const a = Math.atan2(y1 - y0, x1 - x0);
    const side = (slot % 2 ? 1 : -1) * ROAD * 0.22;
    me.x = x0 - Math.sin(a) * side; me.y = y0 + Math.cos(a) * side; me.a = a; me.v = 0;
    me.idx = i; me.prog = -back; me.boost = 0; me.done = false; me.finishMs = 0;
  }

  function renderTrackLayer() {
    trackLayer = document.createElement('canvas');
    trackLayer.width = T.W; trackLayer.height = T.H;
    const c = trackLayer.getContext('2d');
    // ground
    c.fillStyle = '#0b0a22'; c.fillRect(0, 0, T.W, T.H);
    c.strokeStyle = 'rgba(123,44,255,.10)'; c.lineWidth = 1;
    for (let x = 0; x < T.W; x += 80) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, T.H); c.stroke(); }
    for (let y = 0; y < T.H; y += 80) { c.beginPath(); c.moveTo(0, y); c.lineTo(T.W, y); c.stroke(); }
    const path = () => { c.beginPath(); T.line.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
    c.lineJoin = 'round'; c.lineCap = 'round';
    // glowing curbs
    path(); c.strokeStyle = '#ff2bd6'; c.lineWidth = ROAD + 14; c.shadowColor = '#ff2bd6'; c.shadowBlur = 24; c.stroke(); c.shadowBlur = 0;
    path(); c.strokeStyle = '#00f0ff'; c.lineWidth = ROAD + 6; c.stroke();
    path(); c.strokeStyle = '#1a1740'; c.lineWidth = ROAD; c.stroke();
    // centre dashes
    path(); c.setLineDash([28, 34]); c.strokeStyle = 'rgba(244,242,255,.25)'; c.lineWidth = 4; c.stroke(); c.setLineDash([]);
    // boost pads
    for (const pi of T.pads) {
      const [x0, y0] = T.line[pi], [x1, y1] = T.line[(pi + 1) % T.N];
      const a = Math.atan2(y1 - y0, x1 - x0);
      c.save(); c.translate(x0, y0); c.rotate(a);
      c.fillStyle = 'rgba(255,176,32,.25)'; c.fillRect(-40, -ROAD / 2 + 14, 80, ROAD - 28);
      c.strokeStyle = '#ffb020'; c.lineWidth = 6; c.shadowColor = '#ffb020'; c.shadowBlur = 12;
      for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(k * 22 - 8, -24); c.lineTo(k * 22 + 8, 0); c.lineTo(k * 22 - 8, 24); c.stroke(); }
      c.restore();
    }
    // start / finish line (checkered)
    const [sx, sy] = T.line[0], [nx, ny] = T.line[1];
    const sa = Math.atan2(ny - sy, nx - sx);
    c.save(); c.translate(sx, sy); c.rotate(sa);
    const sq = 12;
    for (let r = 0; r < 2; r++) for (let k = -ROAD / 2; k < ROAD / 2; k += sq) {
      c.fillStyle = ((k / sq + r) | 0) % 2 ? '#fff' : '#111'; c.fillRect(r * sq - sq, k, sq, sq);
    }
    c.restore();
  }

  function nearest(x, y) {
    let best = me.idx, bd = Infinity;
    for (let k = -25; k <= 25; k++) {
      const i = (me.idx + k + T.N) % T.N; const [px, py] = T.line[i];
      const d = (px - x) ** 2 + (py - y) ** 2; if (d < bd) { bd = d; best = i; }
    }
    return [best, Math.sqrt(bd)];
  }

  /* ---------- input ---------- */
  const keys = new Set();
  const onKey = (e) => {
    if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
    const k = e.key.toLowerCase();
    if (['w', 'a', 's', 'd', ' ', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) { e.preventDefault(); e.type === 'keydown' ? keys.add(k) : keys.delete(k); }
  };
  window.addEventListener('keydown', onKey); window.addEventListener('keyup', onKey);
  cleanups.push(() => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); });
  const touches = new Map();
  const tp = (e) => { const r = canvas.getBoundingClientRect(); touches.set(e.pointerId, (e.clientX - r.left) / r.width); };
  canvas.addEventListener('pointerdown', (e) => { canvas.setPointerCapture(e.pointerId); tp(e); });
  canvas.addEventListener('pointermove', (e) => { if (touches.has(e.pointerId)) tp(e); });
  const tu = (e) => touches.delete(e.pointerId);
  canvas.addEventListener('pointerup', tu); canvas.addEventListener('pointercancel', tu);

  /* ---------- network ---------- */
  cleanups.push(room.on((msg) => {
    if (msg.t === 'tr-setup') {
      T = buildTrack(msg.map); laps = msg.laps; renderTrackLayer(); placeOnGrid(msg.grid);
      phase = 'countdown'; goAt = performance.now() + msg.startAt; finished = [];
      overlay.classList.add('hidden');
    }
    if (msg.t === 'tr-cars') {
      prevOthers = others; others = msg.cars; othersAt = performance.now(); finished = msg.finished;
      if (msg.phase === 'over') phase = 'over';
    }
    if (msg.t === 'tr-over') showOver(msg.finished, msg.dnf);
  }));

  function showOver(fin, dnf) {
    phase = 'over';
    overlay.classList.remove('hidden');
    const medals = ['🥇', '🥈', '🥉'];
    overlay.innerHTML = `<div class="hud-card"><h2>Race over</h2><ul>
      ${fin.map((f, i) => `<li><span>${medals[i] || ord(i + 1)}</span><b style="color:${color(f.id)}">${esc(name(f.id))}</b><em>${fmtT(f.time)}</em></li>`).join('')}
      ${dnf.map((id) => `<li><span>—</span><b style="color:${color(id)}">${esc(name(id))}</b><em class="muted">DNF</em></li>`).join('')}
    </ul>${room.isHost ? '<button class="btn primary tr-again">RACE AGAIN</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
    const b = overlay.querySelector('.tr-again'); if (b) b.addEventListener('click', () => room.send({ t: 'tr-again' }));
  }

  /* ---------- physics ---------- */
  let last = performance.now(), sendAcc = 0, raf;
  function physics(dt) {
    const up = keys.has('w') || keys.has('arrowup');
    const down = keys.has('s') || keys.has('arrowdown');
    let steer = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    const drift = keys.has(' ');
    let touchGas = false;
    for (const fx of touches.values()) { touchGas = true; steer += fx < 0.4 ? -1 : fx > 0.6 ? 1 : 0; }
    steer = Math.max(-1, Math.min(1, steer));

    const [idx, dist] = nearest(me.x, me.y);
    const onRoad = dist < ROAD / 2;
    const max = (onRoad ? 620 : 260) * (me.boost > 0 ? 1.45 : 1);
    const accel = 520;
    if ((up || touchGas) && !me.done) me.v += accel * dt;
    else if (down && !me.done) me.v -= (me.v > 0 ? 900 : 300) * dt;
    else me.v -= Math.sign(me.v) * Math.min(Math.abs(me.v), 220 * dt);
    if (me.done) me.v *= 0.97;
    me.v = Math.max(-180, Math.min(max, me.v > max ? me.v - 900 * dt : me.v));
    const turn = (drift ? 3.4 : 2.6) * Math.min(1, Math.abs(me.v) / 220);
    me.a += steer * turn * dt * Math.sign(me.v || 1);
    // simple drift: velocity direction lags heading
    me.vx = me.vx ?? 0; me.vy = me.vy ?? 0;
    const tx = Math.cos(me.a) * me.v, ty = Math.sin(me.a) * me.v;
    const grip = drift ? 2.2 : 9;
    me.vx += (tx - me.vx) * Math.min(1, grip * dt); me.vy += (ty - me.vy) * Math.min(1, grip * dt);
    me.x += me.vx * dt; me.y += me.vy * dt;
    me.x = Math.max(20, Math.min(T.W - 20, me.x)); me.y = Math.max(20, Math.min(T.H - 20, me.y));

    // bump other cars
    for (const [id, s] of Object.entries(others)) {
      if (id === room.myId || !s) continue;
      const dx = me.x - s[0], dy = me.y - s[1], d = Math.hypot(dx, dy);
      if (d < 34 && d > 0) { me.x += (dx / d) * (34 - d); me.y += (dy / d) * (34 - d); me.v *= 0.92; }
    }
    // boost pads
    for (const pi of T.pads) if (Math.abs(idx - pi) <= 2 && onRoad) me.boost = 1.2;
    me.boost = Math.max(0, me.boost - dt);

    // progress / laps
    let delta = idx - me.idx;
    if (delta > T.N / 2) delta -= T.N; if (delta < -T.N / 2) delta += T.N;
    me.prog += delta; me.idx = idx;
    if (!me.done && me.prog >= laps * T.N) {
      me.done = true; me.finishMs = performance.now() - raceStart;
      room.send({ t: 'tr-finish', time: Math.round(me.finishMs) });
    }
  }

  function lapNow() { return Math.max(1, Math.min(laps, Math.floor(me.prog / T.N) + 1)); }

  function draw(now) {
    raf = requestAnimationFrame(draw);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!trackLayer) { renderTrackLayer(); placeOnGrid(Object.keys(room.players)); }
    if (phase === 'countdown' && now >= goAt) { phase = 'race'; raceStart = now; }
    if (phase === 'race' || (phase === 'over' && me.done)) physics(dt);

    sendAcc += dt * 1000;
    if (sendAcc >= SEND_MS) {
      sendAcc = 0;
      room.send({ t: 'tr-pos', s: [Math.round(me.x), Math.round(me.y), +me.a.toFixed(2), Math.round(me.v), me.boost > 0 ? 1 : 0, Math.round(me.prog)] });
    }

    const camX = me.x - VW / 2, camY = me.y - VH / 2;
    ctx.fillStyle = '#07061a'; ctx.fillRect(0, 0, VW, VH);
    ctx.save(); ctx.translate(-Math.round(camX), -Math.round(camY));
    ctx.drawImage(trackLayer, 0, 0);

    const a = Math.min(1, (now - othersAt) / SEND_MS);
    const drawCar = (x, y, ang, c, label, boosting) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      if (boosting) { ctx.fillStyle = 'rgba(255,176,32,.7)'; ctx.beginPath(); ctx.moveTo(-22, -7); ctx.lineTo(-44 - Math.random() * 12, 0); ctx.lineTo(-22, 7); ctx.fill(); }
      ctx.shadowColor = c; ctx.shadowBlur = 18; ctx.fillStyle = c;
      ctx.beginPath(); ctx.roundRect(-22, -12, 44, 24, 7); ctx.fill(); ctx.shadowBlur = 0;
      ctx.fillStyle = 'rgba(7,6,26,.75)'; ctx.beginPath(); ctx.roundRect(-2, -9, 14, 18, 4); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.fillRect(18, -10, 4, 5); ctx.fillRect(18, 5, 4, 5);
      ctx.restore();
      ctx.fillStyle = '#fff'; ctx.font = '700 13px "Chakra Petch", sans-serif'; ctx.textAlign = 'center'; ctx.fillText(label, x, y - 26);
    };
    for (const [id, s] of Object.entries(others)) {
      if (id === room.myId || !s || !room.players[id]) continue;
      const p = prevOthers[id] || s;
      drawCar(p[0] + (s[0] - p[0]) * a, p[1] + (s[1] - p[1]) * a, s[2], color(id), name(id), s[4]);
    }
    drawCar(me.x, me.y, me.a, color(room.myId), name(room.myId), me.boost > 0);
    ctx.restore();

    // minimap
    const mw = 170, mh = mw * T.H / T.W, mx = VW - mw - 14, my = VH - mh - 14;
    ctx.fillStyle = 'rgba(7,6,26,.8)'; ctx.fillRect(mx - 4, my - 4, mw + 8, mh + 8);
    ctx.strokeStyle = '#00f0ff88'; ctx.lineWidth = 3; ctx.beginPath();
    T.line.forEach(([x, y], i) => (i ? ctx.lineTo(mx + x * mw / T.W, my + y * mh / T.H) : ctx.moveTo(mx + x * mw / T.W, my + y * mh / T.H)));
    ctx.closePath(); ctx.stroke();
    for (const [id, s] of Object.entries(others)) if (s && id !== room.myId) { ctx.fillStyle = color(id); ctx.fillRect(mx + s[0] * mw / T.W - 3, my + s[1] * mh / T.H - 3, 6, 6); }
    ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(mx + me.x * mw / T.W, my + me.y * mh / T.H, 4, 0, 7); ctx.fill();

    // countdown
    if (phase === 'countdown') {
      const n = Math.ceil((goAt - now) / 1000);
      ctx.fillStyle = 'rgba(7,6,26,.35)'; ctx.fillRect(0, 0, VW, VH);
      ctx.fillStyle = n <= 1 ? '#b6ff3b' : '#ffb020'; ctx.font = '900 110px Orbitron, sans-serif'; ctx.textAlign = 'center';
      ctx.shadowColor = ctx.fillStyle; ctx.shadowBlur = 30; ctx.fillText(n > 3 ? 'READY' : String(Math.max(1, n)), VW / 2, VH / 2 + 36); ctx.shadowBlur = 0;
    } else if (phase === 'race' && now - raceStart < 800) {
      ctx.fillStyle = '#b6ff3b'; ctx.font = '900 110px Orbitron, sans-serif'; ctx.textAlign = 'center'; ctx.shadowColor = '#b6ff3b'; ctx.shadowBlur = 30;
      ctx.fillText('GO!', VW / 2, VH / 2 + 36); ctx.shadowBlur = 0;
    }

    // HUD
    const all = { ...others, [room.myId]: [me.x, me.y, me.a, me.v, 0, me.prog] };
    const order = Object.keys(all).filter((id) => room.players[id]).sort((p, q) => {
      const fp = finished.findIndex((f) => f.id === p), fq = finished.findIndex((f) => f.id === q);
      if (fp >= 0 || fq >= 0) return (fp < 0 ? 99 : fp) - (fq < 0 ? 99 : fq);
      return (all[q][5] || 0) - (all[p][5] || 0);
    });
    $('.tr-lap').textContent = me.done ? 'FINISHED' : `LAP ${lapNow()}/${laps}`;
    $('.tr-pos').innerHTML = `<b>${ord(order.indexOf(room.myId) + 1)}</b> / ${order.length}${phase === 'race' && !me.done ? ` · ${fmtT(now - raceStart)}` : me.done ? ` · ${fmtT(me.finishMs)}` : ''}`;
    $('.hud-board').innerHTML = order.slice(0, 8).map((id, i) => `<li class="${id === room.myId ? 'me' : ''}"><span>${i + 1}</span><b style="color:${color(id)}">${esc(name(id))}</b><em>${finished.some((f) => f.id === id) ? '🏁' : ''}</em></li>`).join('');
    $('.tr-speed b').textContent = Math.round(Math.abs(me.v) * 0.36);
  }
  raf = requestAnimationFrame(draw);
  cleanups.push(() => cancelAnimationFrame(raf));
  return () => cleanups.forEach((f) => f());
}
