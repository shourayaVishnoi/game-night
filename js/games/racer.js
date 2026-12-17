// Turbo Rush: top-down arcade racing.
// Each player drives their own car locally (instant controls) and streams its
// position; the host runs the countdown, finish order and results.
// The road has solid walls: cars slide along them instead of leaving the track.
import { ROAD, buildTrack } from './tracks.js';
import { drawCar } from './cars.js';

const VW = 960, VH = 600;
const SEND_MS = 50;
const ZOOM = 0.85;
const CAR_R = 15;                 // collision radius against walls and cars
const WALL = ROAD / 2 - CAR_R;    // furthest a car centre may be from the centreline
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ord = (n) => n + (['th', 'st', 'nd', 'rd'][(n % 100 > 10 && n % 100 < 14) ? 0 : n % 10] || 'th');
const fmtT = (ms) => { const s = Math.max(0, ms) / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`; };

export default {
  id: 'racer',
  name: 'Turbo Rush',
  ready: true,
  minPlayers: 1,
  start({ room, root, settings, watching }) {
    const cleanups = [];
    cleanups.push(runClient(room, root, settings, watching));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

const carsFrom = (s) => s?.cars || Object.fromEntries(Object.entries(s?.picks || {}).map(([id, p]) => [id, p && p.car]).filter((e) => e[1]));

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const laps = settings?.rounds || 3;
  const track = settings?.track || 'oval';
  const cars = carsFrom(settings);
  const grid = Object.keys(room.players);
  let phase = 'countdown', firstFinish = 0, goAt = 0, raceAt = 0;
  const pos = {};
  const finished = [];
  let goTimer;

  const begin = () => {
    room.broadcast({ t: 'tr-setup', track, laps, grid, cars, countdown: 4000 });
    goAt = Date.now() + 4000;
    clearTimeout(goTimer); goTimer = setTimeout(() => { phase = 'race'; raceAt = Date.now(); }, 4000);
  };

  const relay = setInterval(() => {
    if (phase === 'race' && finished.length) {
      // Only racers still in the room count; people watching never finish.
      const everyone = grid.filter((id) => room.players[id] && !room.players[id].away).every((id) => finished.some((f) => f.id === id));
      if (everyone || Date.now() - firstFinish > 30000) end();
    }
    room.broadcast({ t: 'tr-cars', cars: pos, phase, finished });
  }, SEND_MS);

  function end() {
    if (phase === 'over') return;
    phase = 'over';
    room.result?.(finished.slice(0, 1).map((f) => f.id));
    const rest = grid.filter((id) => room.players[id] && !finished.some((f) => f.id === id))
      .sort((a, b) => ((pos[b] && pos[b][5]) || 0) - ((pos[a] && pos[a][5]) || 0));
    room.broadcast({ t: 'tr-over', finished, dnf: rest });
  }

  const off = room.onHost((msg, from) => {
    if (msg.t === 'rejoin') {
      // Someone refreshed or arrived mid-race: send them the race as it stands.
      // A racer comes back where they were; anyone new watches until the next race.
      const now = Date.now();
      room.sendTo(from, { t: 'tr-setup', track, laps, grid, cars, countdown: phase === 'countdown' ? Math.max(0, goAt - now) : 0,
        resume: phase === 'countdown' ? null : { elapsed: now - raceAt, s: pos[from] || null, done: finished.find((f) => f.id === from) || null } });
      if (phase === 'over') room.sendTo(from, { t: 'tr-over', finished, dnf: grid.filter((id) => room.players[id] && !finished.some((f) => f.id === id)) });
      return;
    }
    if (msg.t === 'tr-pos' && Array.isArray(msg.s) && grid.includes(from)) pos[from] = msg.s;
    if (msg.t === 'tr-finish' && phase === 'race' && !finished.some((f) => f.id === from)) {
      finished.push({ id: from, time: +msg.time || 0, best: +msg.best || 0 });
      if (finished.length === 1) firstFinish = Date.now();
    }
    if (msg.t === 'left') delete pos[from];
    if (msg.t === 'tr-again' && from === room.myId && phase === 'over') {
      for (const k of Object.keys(pos)) delete pos[k];
      finished.length = 0; phase = 'countdown';
      grid.length = 0; grid.push(...Object.keys(room.players));
      begin();
    }
  });
  begin();
  return () => { clearInterval(relay); clearTimeout(goTimer); off(); };
}

/* ============================ CLIENT ============================ */
function runClient(room, root, settings, watching = () => {}) {
  root.innerHTML = `
  <div class="tr">
    <div class="arena-wrap">
      <canvas width="${VW}" height="${VH}"></canvas>
      <div class="hud-tl"><div class="hud-pill tr-lap">LAP 1/3</div><ol class="hud-board"></ol></div>
      <div class="hud-center tr-pos"></div>
      <div class="hud-feed tr-times"></div>
      <div class="tr-speed"><b>0</b><span>KM/H</span></div>
      <div class="tr-wrong hidden">WRONG WAY</div>
      <div class="hud-overlay hidden"></div>
    </div>
    <p class="muted hud-help">W / ↑ accelerate · S / ↓ brake &amp; reverse · A D / ← → steer · Space to drift. Amber pads boost you. Touch: hold left or right side to steer (gas is automatic).</p>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const canvas = $('canvas'), ctx = canvas.getContext('2d');
  const overlay = $('.hud-overlay');
  const cleanups = [];

  let T = buildTrack(settings?.track || 'oval');
  let laps = settings?.rounds || 3;
  let carStyles = carsFrom(settings);
  let phase = 'countdown', goAt = performance.now() + 4000, raceStart = 0;
  let others = {}, prevOthers = {}, othersAt = performance.now(), finished = [];
  const me = { x: 0, y: 0, a: 0, vx: 0, vy: 0, prog: 0, idx: 0, boost: 0, done: false, finishMs: 0, lapStart: 0, best: 0, last: 0, lap: 0, wrong: 0 };
  let trackLayer = null, skidLayer = null, skidCtx = null;
  let shake = 0;
  let spectator = false;     // arrived mid-race: follow the leader instead of driving

  const color = (id) => (room.players[id] ? room.players[id].color : '#888');
  const name = (id) => (room.players[id] ? room.players[id].name : '?');
  const styleOf = (id) => carStyles[id] || 'sport';

  function placeOnGrid(order) {
    const slot = Math.max(0, order.indexOf(room.myId));
    const back = 4 + Math.floor(slot / 2) * 4;          // samples behind the start line (14px each)
    const i = (T.N - back) % T.N;
    const [x0, y0] = T.line[i], [x1, y1] = T.line[(i + 1) % T.N];
    const a = Math.atan2(y1 - y0, x1 - x0);
    const side = (slot % 2 ? 1 : -1) * ROAD * 0.22;
    Object.assign(me, { x: x0 - Math.sin(a) * side, y: y0 + Math.cos(a) * side, a, vx: 0, vy: 0, idx: i, prog: -back, boost: 0,
      done: false, finishMs: 0, lapStart: 0, best: 0, last: 0, lap: 0, wrong: 0 });
  }

  function renderTrackLayer() {
    trackLayer = document.createElement('canvas');
    trackLayer.width = T.W; trackLayer.height = T.H;
    skidLayer = document.createElement('canvas');
    skidLayer.width = T.W; skidLayer.height = T.H;
    skidCtx = skidLayer.getContext('2d');
    const c = trackLayer.getContext('2d');
    c.fillStyle = '#0a0920'; c.fillRect(0, 0, T.W, T.H);
    c.strokeStyle = 'rgba(123,44,255,.12)'; c.lineWidth = 2;
    for (let x = 0; x < T.W; x += 100) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, T.H); c.stroke(); }
    for (let y = 0; y < T.H; y += 100) { c.beginPath(); c.moveTo(0, y); c.lineTo(T.W, y); c.stroke(); }
    const path = () => { c.beginPath(); T.line.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath(); };
    c.lineJoin = 'round'; c.lineCap = 'round';
    // walls: glowing barrier outside the road
    path(); c.strokeStyle = '#ff2bd6'; c.lineWidth = ROAD + 22; c.shadowColor = '#ff2bd6'; c.shadowBlur = 26; c.stroke(); c.shadowBlur = 0;
    // red/white rumble strips
    path(); c.strokeStyle = '#f4f2ff'; c.lineWidth = ROAD + 10; c.stroke();
    path(); c.setLineDash([26, 26]); c.strokeStyle = '#ff2bd6'; c.lineWidth = ROAD + 10; c.stroke(); c.setLineDash([]);
    // asphalt
    path(); c.strokeStyle = '#1b1842'; c.lineWidth = ROAD; c.stroke();
    path(); c.strokeStyle = 'rgba(0,240,255,.35)'; c.lineWidth = ROAD - 14; c.stroke();
    path(); c.strokeStyle = '#1b1842'; c.lineWidth = ROAD - 18; c.stroke();
    // centre dashes
    path(); c.setLineDash([34, 40]); c.strokeStyle = 'rgba(244,242,255,.22)'; c.lineWidth = 4; c.stroke(); c.setLineDash([]);
    // direction arrows every so often
    for (let i = 20; i < T.N; i += 60) {
      const [x0, y0] = T.line[i], [x1, y1] = T.line[(i + 1) % T.N];
      c.save(); c.translate(x0, y0); c.rotate(Math.atan2(y1 - y0, x1 - x0));
      c.strokeStyle = 'rgba(0,240,255,.25)'; c.lineWidth = 6; c.beginPath(); c.moveTo(-12, -22); c.lineTo(10, 0); c.lineTo(-12, 22); c.stroke();
      c.restore();
    }
    // boost pads
    for (const pi of T.pads) {
      const [x0, y0] = T.line[pi], [x1, y1] = T.line[(pi + 1) % T.N];
      c.save(); c.translate(x0, y0); c.rotate(Math.atan2(y1 - y0, x1 - x0));
      c.fillStyle = 'rgba(255,176,32,.22)'; c.fillRect(-50, -ROAD / 2 + 24, 100, ROAD - 48);
      c.strokeStyle = '#ffb020'; c.lineWidth = 7; c.shadowColor = '#ffb020'; c.shadowBlur = 14;
      for (let k = -1; k <= 1; k++) { c.beginPath(); c.moveTo(k * 26 - 9, -28); c.lineTo(k * 26 + 9, 0); c.lineTo(k * 26 - 9, 28); c.stroke(); }
      c.restore();
    }
    // start / finish
    const [sx, sy] = T.line[0], [nx, ny] = T.line[1];
    c.save(); c.translate(sx, sy); c.rotate(Math.atan2(ny - sy, nx - sx));
    const sq = 12.5;
    for (let r = 0; r < 3; r++) for (let k = 0; k < ROAD / sq; k++) {
      c.fillStyle = (k + r) % 2 ? '#f4f2ff' : '#07061a'; c.fillRect(-r * sq, -ROAD / 2 + k * sq, sq, sq);
    }
    // grid boxes
    c.strokeStyle = 'rgba(244,242,255,.35)'; c.lineWidth = 3;
    for (let r = 0; r < 4; r++) for (const sd of [-1, 1]) c.strokeRect(-(4 + r * 4) * 14 - 22, sd * ROAD * 0.22 - 16, 44, 32);
    c.restore();
  }

  // nearest point on the centreline near the car's last known index
  function project(x, y) {
    let best = null;
    for (let k = -14; k <= 14; k++) {
      const i = (me.idx + k + T.N) % T.N, j = (i + 1) % T.N;
      const [ax, ay] = T.line[i], [bx, by] = T.line[j];
      const dx = bx - ax, dy = by - ay, L2 = dx * dx + dy * dy;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / L2));
      const px = ax + dx * t, py = ay + dy * t, d2 = (x - px) ** 2 + (y - py) ** 2;
      if (!best || d2 < best.d2) best = { i, t, px, py, d2, tx: dx / Math.sqrt(L2), ty: dy / Math.sqrt(L2) };
    }
    best.d = Math.sqrt(best.d2);
    return best;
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
      T = buildTrack(msg.track); laps = msg.laps; carStyles = msg.cars || {};
      renderTrackLayer(); placeOnGrid(msg.grid);
      spectator = !msg.grid.includes(room.myId); watching(spectator);
      phase = 'countdown'; goAt = performance.now() + msg.countdown; finished = [];
      overlay.classList.add('hidden');
      const r = msg.resume;
      if (r) {
        const now = performance.now();
        phase = 'race'; raceStart = now - r.elapsed; goAt = raceStart;
        if (r.s && !spectator) {
          const [x, y, a, , , prog] = r.s;
          Object.assign(me, { x, y, a, vx: 0, vy: 0, prog, idx: ((Math.round(prog) % T.N) + T.N) % T.N, lap: Math.max(0, Math.floor(prog / T.N)), lapStart: now });
        }
        if (r.done) Object.assign(me, { done: true, finishMs: r.done.time, best: r.done.best });
      }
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
      ${fin.map((f, i) => `<li><span>${medals[i] || ord(i + 1)}</span><b style="color:${color(f.id)}">${esc(name(f.id))}</b><em>${fmtT(f.time)}</em><small>best lap ${f.best ? fmtT(f.best) : '—'}</small></li>`).join('')}
      ${dnf.map((id) => `<li><span>—</span><b style="color:${color(id)}">${esc(name(id))}</b><em class="muted">DNF</em></li>`).join('')}
    </ul>${room.isHost ? '<button class="btn primary tr-again">RACE AGAIN</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
    const b = overlay.querySelector('.tr-again'); if (b) b.addEventListener('click', () => room.send({ t: 'tr-again' }));
  }

  /* ---------- physics ---------- */
  let last = performance.now(), sendAcc = 0, raf;
  function physics(dt, now) {
    const up = keys.has('w') || keys.has('arrowup');
    const down = keys.has('s') || keys.has('arrowdown');
    let steer = (keys.has('d') || keys.has('arrowright') ? 1 : 0) - (keys.has('a') || keys.has('arrowleft') ? 1 : 0);
    const drift = keys.has(' ');
    let touchGas = false;
    for (const fx of touches.values()) { touchGas = true; steer += fx < 0.42 ? -1 : fx > 0.58 ? 1 : 0; }
    steer = Math.max(-1, Math.min(1, steer));
    const gas = (up || touchGas) && !me.done;

    const fx = Math.cos(me.a), fy = Math.sin(me.a);
    let fwd = me.vx * fx + me.vy * fy;          // speed along heading
    let side = -me.vx * fy + me.vy * fx;        // sideways slip
    const max = me.boost > 0 ? 760 : 560;
    if (gas) fwd += (fwd < max ? 520 : -300) * dt;
    else if (down && !me.done) fwd -= (fwd > 0 ? 950 : 320) * dt;
    else fwd -= Math.sign(fwd) * Math.min(Math.abs(fwd), 260 * dt);
    if (me.done) fwd *= 0.97;
    fwd = Math.max(-200, Math.min(max + 40, fwd));
    // steering: sharper at low speed, smoother at top speed
    const sp = Math.abs(fwd);
    const turn = (drift ? 3.6 : 2.9) * Math.min(1, sp / 160) * (1 - Math.min(0.35, sp / 2400));
    me.a += steer * turn * dt * Math.sign(fwd || 1);
    // grip kills sideways slip (less when drifting)
    side *= Math.max(0, 1 - (drift ? 2.2 : 11) * dt);
    if (drift && Math.abs(steer) > 0) side += steer * sp * 0.9 * dt;
    const nfx = Math.cos(me.a), nfy = Math.sin(me.a);
    me.vx = nfx * fwd - nfy * side; me.vy = nfy * fwd + nfx * side;
    me.x += me.vx * dt; me.y += me.vy * dt;

    // walls
    const pr = project(me.x, me.y);
    if (pr.d > WALL) {
      const nx = (me.x - pr.px) / pr.d, ny = (me.y - pr.py) / pr.d;   // outward normal
      me.x = pr.px + nx * WALL; me.y = pr.py + ny * WALL;
      const vn = me.vx * nx + me.vy * ny;
      if (vn > 0) {
        me.vx -= vn * nx * 1.35; me.vy -= vn * ny * 1.35;            // small bounce
        const scrub = Math.min(0.5, vn / 900);
        me.vx *= 1 - scrub; me.vy *= 1 - scrub;
        if (vn > 160) shake = Math.min(10, vn / 60);
      }
    }
    // other cars
    for (const [id, s] of Object.entries(others)) {
      if (id === room.myId || !s) continue;
      const dx = me.x - s[0], dy = me.y - s[1], d = Math.hypot(dx, dy);
      if (d < CAR_R * 2.2 && d > 0) {
        const push = CAR_R * 2.2 - d;
        me.x += (dx / d) * push; me.y += (dy / d) * push;
        me.vx += (dx / d) * 60; me.vy += (dy / d) * 60;
      }
    }
    // boost pads
    const idx = project(me.x, me.y).i;
    for (const pi of T.pads) if (Math.min(Math.abs(idx - pi), T.N - Math.abs(idx - pi)) <= 4) me.boost = 1.1;
    me.boost = Math.max(0, me.boost - dt);

    // skid marks
    if (skidCtx && (Math.abs(side) > 120 || (down && sp > 250))) {
      skidCtx.fillStyle = 'rgba(0,0,0,.35)';
      for (const s of [-9, 9]) skidCtx.fillRect(me.x - Math.cos(me.a) * 16 - Math.sin(me.a) * s - 2, me.y - Math.sin(me.a) * 16 + Math.cos(me.a) * s - 2, 4, 4);
    }

    // progress, laps, wrong way
    let delta = idx - me.idx;
    if (delta > T.N / 2) delta -= T.N; if (delta < -T.N / 2) delta += T.N;
    me.prog += delta; me.idx = idx;
    const along = me.vx * pr.tx + me.vy * pr.ty;
    me.wrong = along < -80 ? me.wrong + dt : 0;
    const lapNow = Math.floor(me.prog / T.N);
    if (lapNow > me.lap && me.prog > 0) {
      const lt = now - me.lapStart;
      if (me.lap >= 0 && me.lapStart) { me.last = lt; me.best = me.best ? Math.min(me.best, lt) : lt; }
      me.lap = lapNow; me.lapStart = now;
    }
    if (!me.done && me.prog >= laps * T.N) {
      me.done = true; me.finishMs = now - raceStart;
      room.send({ t: 'tr-finish', time: Math.round(me.finishMs), best: Math.round(me.best) });
    }
  }

  function draw(now) {
    raf = requestAnimationFrame(draw);
    const dt = Math.min(0.033, (now - last) / 1000); last = now;
    if (!trackLayer) { renderTrackLayer(); placeOnGrid(Object.keys(room.players)); }
    if (phase === 'countdown' && now >= goAt) { phase = 'race'; raceStart = now; me.lapStart = now; }
    if (!spectator && (phase === 'race' || (phase === 'over' && me.done))) physics(dt, now);
    if (spectator) {
      // Watching: the camera follows whoever is in front.
      const lead = Object.entries(others).filter(([id, s]) => s && room.players[id]).sort((p, q) => (q[1][5] || 0) - (p[1][5] || 0))[0];
      if (lead) { me.x = lead[1][0]; me.y = lead[1][1]; me.a = lead[1][2]; me.vx = me.vy = 0; }
    }

    sendAcc += dt * 1000;
    if (sendAcc >= SEND_MS && !spectator) {
      sendAcc = 0;
      room.send({ t: 'tr-pos', s: [Math.round(me.x), Math.round(me.y), +me.a.toFixed(2), Math.round(Math.hypot(me.vx, me.vy)), me.boost > 0 ? 1 : 0, Math.round(me.prog)] });
    }

    // camera: look ahead in the direction of travel
    const look = 0.35;
    const cx = me.x + me.vx * look, cy = me.y + me.vy * look;
    const sx = shake ? (Math.random() - 0.5) * shake : 0, sy = shake ? (Math.random() - 0.5) * shake : 0;
    shake = Math.max(0, shake - dt * 30);
    ctx.fillStyle = '#07061a'; ctx.fillRect(0, 0, VW, VH);
    ctx.save();
    ctx.translate(VW / 2 + sx, VH / 2 + sy); ctx.scale(ZOOM, ZOOM); ctx.translate(-cx, -cy);
    ctx.drawImage(trackLayer, 0, 0);
    ctx.drawImage(skidLayer, 0, 0);

    const a = Math.min(1, (now - othersAt) / SEND_MS);
    const car = (x, y, ang, id, boosting) => {
      ctx.save(); ctx.translate(x, y); ctx.rotate(ang);
      if (boosting) { ctx.fillStyle = 'rgba(255,176,32,.8)'; ctx.beginPath(); ctx.moveTo(-22, -6); ctx.lineTo(-46 - Math.random() * 16, 0); ctx.lineTo(-22, 6); ctx.fill(); }
      drawCar(ctx, styleOf(id), color(id));
      ctx.restore();
      ctx.fillStyle = '#fff'; ctx.font = '700 14px "Chakra Petch", sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(name(id), x, y - 30);
    };
    for (const [id, s] of Object.entries(others)) {
      if (id === room.myId || !s || !room.players[id]) continue;
      const p = prevOthers[id] || s;
      let da = s[2] - p[2]; da = Math.atan2(Math.sin(da), Math.cos(da));
      car(p[0] + (s[0] - p[0]) * a, p[1] + (s[1] - p[1]) * a, p[2] + da * a, id, s[4]);
    }
    if (!spectator) car(me.x, me.y, me.a, room.myId, me.boost > 0);
    ctx.restore();

    // minimap
    const mw = 180, mh = mw * T.H / T.W, mx = VW - mw - 14, my = VH - mh - 14;
    ctx.fillStyle = 'rgba(7,6,26,.85)'; ctx.fillRect(mx - 6, my - 6, mw + 12, mh + 12);
    ctx.strokeStyle = '#ff2bd6aa'; ctx.lineWidth = 4; ctx.lineJoin = 'round'; ctx.beginPath();
    T.line.forEach(([x, y], i) => (i ? ctx.lineTo(mx + x * mw / T.W, my + y * mh / T.H) : ctx.moveTo(mx + x * mw / T.W, my + y * mh / T.H)));
    ctx.closePath(); ctx.stroke();
    for (const [id, s] of Object.entries(others)) if (s && id !== room.myId) { ctx.fillStyle = color(id); ctx.beginPath(); ctx.arc(mx + s[0] * mw / T.W, my + s[1] * mh / T.H, 3.5, 0, 7); ctx.fill(); }
    if (!spectator) { ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(mx + me.x * mw / T.W, my + me.y * mh / T.H, 5, 0, 7); ctx.fill(); }

    // countdown lights
    if (phase === 'countdown') {
      const n = Math.ceil((goAt - now) / 1000);
      const lit = Math.max(0, 4 - n);
      ctx.fillStyle = 'rgba(7,6,26,.85)'; ctx.beginPath(); ctx.roundRect(VW / 2 - 130, 70, 260, 76, 16); ctx.fill();
      for (let k = 0; k < 3; k++) {
        ctx.fillStyle = k < lit ? '#ff2b4a' : '#2e2865'; if (k < lit) { ctx.shadowColor = '#ff2b4a'; ctx.shadowBlur = 20; }
        ctx.beginPath(); ctx.arc(VW / 2 - 70 + k * 70, 108, 24, 0, 7); ctx.fill(); ctx.shadowBlur = 0;
      }
      ctx.fillStyle = '#f4f2ff'; ctx.font = '900 22px Orbitron, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText(T.name.toUpperCase(), VW / 2, 190);
    } else if (phase === 'race' && now - raceStart < 900) {
      ctx.fillStyle = '#b6ff3b'; ctx.font = '900 110px Orbitron, sans-serif'; ctx.textAlign = 'center'; ctx.shadowColor = '#b6ff3b'; ctx.shadowBlur = 30;
      ctx.fillText('GO!', VW / 2, VH / 2 - 60); ctx.shadowBlur = 0;
    }

    // HUD
    const all = spectator ? { ...others } : { ...others, [room.myId]: [me.x, me.y, me.a, 0, 0, me.prog] };
    const order = Object.keys(all).filter((id) => room.players[id]).sort((p, q) => {
      const fp = finished.findIndex((f) => f.id === p), fq = finished.findIndex((f) => f.id === q);
      if (fp >= 0 || fq >= 0) return (fp < 0 ? 99 : fp) - (fq < 0 ? 99 : fq);
      return (all[q][5] || 0) - (all[p][5] || 0);
    });
    const lapShown = Math.max(1, Math.min(laps, Math.floor(me.prog / T.N) + 1));
    $('.tr-lap').textContent = spectator ? 'WATCHING' : me.done ? 'FINISHED' : `LAP ${lapShown}/${laps}`;
    if (spectator) $('.tr-pos').innerHTML = phase === 'race' ? `<b>${fmtT(now - raceStart)}</b>` : '';
    else $('.tr-pos').innerHTML = `<b>${ord(order.indexOf(room.myId) + 1)}</b> / ${order.length}${phase === 'race' && !me.done ? ` · ${fmtT(now - raceStart)}` : me.done ? ` · ${fmtT(me.finishMs)}` : ''}`;
    $('.hud-board').innerHTML = order.slice(0, 8).map((id, i) => `<li class="${id === room.myId ? 'me' : ''}"><span>${i + 1}</span><b style="color:${color(id)}">${esc(name(id))}</b><em>${finished.some((f) => f.id === id) ? '🏁' : ''}</em></li>`).join('');
    $('.tr-times').innerHTML = phase === 'race' && !me.done && !spectator ? `<div>LAP ${fmtT(now - me.lapStart)}</div>${me.last ? `<div>LAST ${fmtT(me.last)}</div>` : ''}${me.best ? `<div>BEST ${fmtT(me.best)}</div>` : ''}` : '';
    $('.tr-speed b').textContent = Math.round(Math.hypot(me.vx, me.vy) * 0.36);
    $('.tr-wrong').classList.toggle('hidden', !(me.wrong > 0.6 && phase === 'race'));
  }
  raf = requestAnimationFrame(draw);
  cleanups.push(() => cancelAnimationFrame(raf));
  return () => cleanups.forEach((f) => f());
}
