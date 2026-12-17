// Neon Archery: everyone shoots at the same time. Each round ("end") is 3 arrows at a new
// distance with new wind. Hold the mouse to draw the bow, release to loose. Arrows drop with
// distance and drift with the wind, so aim high and into the wind. Highest total wins.
// The host sets the wind and distance and adds up the scores.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ARROWS = 3, END_MS = 30000;
const DISTS = [20, 30, 40, 50, 60, 70, 80];
export const ringScore = (x, y) => { const r = Math.hypot(x, y); return r > 1 ? 0 : Math.min(10, 10 - Math.floor(r / 0.1)); };
const isX = (x, y) => Math.hypot(x, y) < 0.05;

export default {
  id: 'archery',
  name: 'Neon Archery',
  ready: true,
  minPlayers: 1,
  start({ room, root, settings }) {
    const cleanups = [];
    cleanups.push(runClient(room, root));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const ends = settings?.rounds || 5;
  let st, timer;
  function begin() {
    st = { end: 0, ends, wind: 0, dist: 20, deadline: 0, scores: {}, shots: {}, phase: 'end', game: (st?.game || 0) + 1 };
    for (const id of Object.keys(room.players)) st.scores[id] = { total: 0, x: 0, ends: [] };
    nextEnd();
  }
  function nextEnd() {
    st.end++;
    if (st.end > ends) { st.phase = 'over'; clearTimeout(timer); room.result?.(Object.entries(st.scores).sort((a, b) => b[1].total - a[1].total || b[1].x - a[1].x).slice(0, 1).map((e) => e[0])); return push(); }
    const k = Math.round(((st.end - 1) / Math.max(1, ends - 1)) * (DISTS.length - 2)) + (ends === 1 ? 2 : 0);
    st.dist = DISTS[Math.min(DISTS.length - 1, k)];
    st.wind = Math.round((Math.random() * 2 - 1) * (1 + st.end * 1.1) * 10) / 10;
    st.shots = {};
    st.phase = 'end';
    // On one device people shoot one after another, so the end lasts longer.
    const ms = room.local ? END_MS * Object.keys(room.players).length : END_MS;
    st.deadline = Date.now() + ms;
    clearTimeout(timer); timer = setTimeout(closeEnd, ms);
    push();
  }
  function closeEnd() {
    if (st.phase !== 'end') return;
    st.phase = 'review';
    for (const id of Object.keys(st.scores)) { const s = (st.shots[id] || []).reduce((a, h) => a + h.s, 0); st.scores[id].ends.push(s); }
    push();
    timer = setTimeout(nextEnd, 3500);
  }
  const push = () => room.broadcast({ t: 'ar-state', st: { ...st, left: st.deadline - Date.now() } });
  const off = room.onHost((msg, from) => {
    if (msg.t === 'rejoin') { push(); return; } // a player came back after a refresh: resend the state
    if (msg.t === 'ar-again' && from === room.myId && st.phase === 'over') return begin();
    if (msg.t === 'left') { if (st.phase === 'end' && everyoneDone()) closeEnd(); return; }
    if (msg.t !== 'ar-shot' || st.phase !== 'end') return;
    if (!st.scores[from]) st.scores[from] = { total: 0, x: 0, ends: Array(st.end - 1).fill(0) };
    const list = st.shots[from] || (st.shots[from] = []);
    if (list.length >= ARROWS) return;
    const x = Math.max(-3, Math.min(3, +msg.x || 0)), y = Math.max(-3, Math.min(3, +msg.y || 0));
    const s = ringScore(x, y);
    list.push({ x, y, s, X: isX(x, y) });
    st.scores[from].total += s; if (isX(x, y)) st.scores[from].x++;
    push();
    if (everyoneDone()) { clearTimeout(timer); timer = setTimeout(closeEnd, 900); }
  });
  const everyoneDone = () => Object.keys(room.players).every((id) => (st.shots[id] || []).length >= ARROWS);
  begin();
  return () => { clearTimeout(timer); off(); };
}

/* ============================ CLIENT ============================ */
const VW = 960, VH = 600, TX = VW / 2, TY = 250;
const RING_COLS = ['#f4f2ff', '#f4f2ff', '#2b2b4a', '#2b2b4a', '#00c8ff', '#00c8ff', '#ff2bd6', '#ff2bd6', '#ffd020', '#ffd020'];

function runClient(room, root) {
  root.innerHTML = `
  <div class="ar">
    <div class="arena-wrap ar-wrap">
      <canvas width="${VW}" height="${VH}"></canvas>
      <div class="hud-tl"><div class="hud-pill ar-end">END 1</div><ol class="hud-board"></ol></div>
      <div class="hud-center ar-info"></div>
      <div class="ar-wind"><span>WIND</span><b></b><i></i></div>
      <div class="ar-quiver"></div>
      <div class="ar-pop"></div>
      <div class="hud-overlay hidden"></div>
    </div>
    <p class="muted hud-help">Hold the mouse button to draw the bow and release to shoot. A full draw flies flattest, but hold it too long and your arms start to shake. Arrows drop over distance and drift with the wind, so aim a little high and into the wind.</p>
  </div>`;
  const $ = (q) => root.querySelector(q);
  const canvas = $('canvas'), c = canvas.getContext('2d');
  let st = null, recvAt = 0, mouse = { x: TX, y: TY }, drawStart = 0, flights = [], raf = 0, lastEnd = 0, pending = 0;
  const name = (id) => (room.players[id] ? room.players[id].name : 'Player');
  const colorOf = (id) => (room.players[id] ? room.players[id].color : '#9a94c9');
  const tScale = () => 120 * (20 / (st ? st.dist : 20)) ** 0.8;            // target radius in px
  const mine = () => (st && st.shots[room.myId]) || [];
  const canShoot = () => st && st.phase === 'end' && mine().length + pending < ARROWS;

  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * VW, y: (e.clientY - r.top) / r.height * VH }; };
  canvas.addEventListener('mousemove', (e) => { mouse = pos(e); });
  canvas.addEventListener('mousedown', (e) => { mouse = pos(e); if (canShoot()) drawStart = performance.now(); });
  const release = () => {
    if (!drawStart) return;
    const held = (performance.now() - drawStart) / 1000; drawStart = 0;
    if (!canShoot()) return;
    const power = Math.min(1, held / 1.1);
    if (power < 0.15) return;
    const a = aimPoint(performance.now(), held);
    const R = tScale(), d = st.dist;
    const drop = (0.12 + 0.55 * (1 - power) ** 2) * (d / 20) ** 1.25 * 0.55;
    const drift = st.wind * 0.018 * (d / 20);
    const tx = (a.x - TX) / R + drift, ty = (a.y - TY) / R + drop;
    pending++;
    flights.push({ from: { x: VW / 2 + 60, y: VH + 40 }, to: { x: tx, y: ty }, t0: performance.now(), dur: 380 + d * 6 });
    setTimeout(() => { room.send({ t: 'ar-shot', x: +tx.toFixed(4), y: +ty.toFixed(4) }); }, 380 + d * 6);
  };
  window.addEventListener('mouseup', release);
  canvas.addEventListener('touchstart', (e) => { e.preventDefault(); mouse = pos(e.touches[0]); if (canShoot()) drawStart = performance.now(); }, { passive: false });
  canvas.addEventListener('touchmove', (e) => { e.preventDefault(); mouse = pos(e.touches[0]); }, { passive: false });
  canvas.addEventListener('touchend', (e) => { e.preventDefault(); release(); }, { passive: false });

  function aimPoint(now, held) {
    const t = now / 1000, fatigue = Math.max(0, held - 2.2) * 0.9;
    const sway = 4 + fatigue * 14 + (held ? 0 : 3);
    return { x: mouse.x + Math.sin(t * 1.9) * sway + Math.sin(t * 4.7) * sway * 0.4, y: mouse.y + Math.cos(t * 1.4) * sway + Math.sin(t * 3.9) * sway * 0.35 };
  }

  function drawScene(now) {
    // sky
    const g = c.createLinearGradient(0, 0, 0, VH);
    g.addColorStop(0, '#0a0826'); g.addColorStop(0.55, '#2a0f4a'); g.addColorStop(0.62, '#ff2bd655'); g.addColorStop(0.63, '#120e30'); g.addColorStop(1, '#07061a');
    c.fillStyle = g; c.fillRect(0, 0, VW, VH);
    // stars
    c.fillStyle = '#ffffff55'; for (let i = 0; i < 40; i++) c.fillRect((i * 137) % VW, (i * 71) % 300, 2, 2);
    // horizon grid
    const hz = VH * 0.62;
    c.strokeStyle = '#7b2cff55'; c.lineWidth = 1;
    for (let i = -12; i <= 12; i++) { c.beginPath(); c.moveTo(TX + i * 12, hz); c.lineTo(TX + i * 140, VH); c.stroke(); }
    for (let k = 1; k < 9; k++) { const y = hz + (VH - hz) * (k / 9) ** 1.8; c.beginPath(); c.moveTo(0, y); c.lineTo(VW, y); c.stroke(); }
    // wind flags
    if (st) for (const fx of [140, VW - 140]) {
      c.strokeStyle = '#9a94c9'; c.lineWidth = 3; c.beginPath(); c.moveTo(fx, hz + 20); c.lineTo(fx, hz - 110); c.stroke();
      const w = st.wind, len = 20 + Math.abs(w) * 10, flap = Math.sin(now / 160 + fx) * (3 + Math.abs(w));
      c.fillStyle = '#ffb020'; c.beginPath(); c.moveTo(fx, hz - 110); c.lineTo(fx + Math.sign(w || 1) * len, hz - 100 + flap); c.lineTo(fx, hz - 88); c.closePath(); c.fill();
    }
    // target stand
    const R = tScale();
    c.strokeStyle = '#3a3478'; c.lineWidth = Math.max(3, R * 0.06);
    c.beginPath(); c.moveTo(TX - R * 0.6, TY + R * 0.4); c.lineTo(TX - R * 0.8, hz + 10); c.moveTo(TX + R * 0.6, TY + R * 0.4); c.lineTo(TX + R * 0.8, hz + 10); c.stroke();
    // target face
    c.save(); c.shadowColor = '#00f0ff'; c.shadowBlur = 25;
    c.fillStyle = '#0d0b24'; c.beginPath(); c.arc(TX, TY, R * 1.08, 0, 7); c.fill(); c.restore();
    for (let i = 0; i < 10; i++) {
      c.fillStyle = RING_COLS[i]; c.beginPath(); c.arc(TX, TY, R * (1 - i * 0.1), 0, 7); c.fill();
      c.strokeStyle = i < 2 ? '#2b2b4a' : '#ffffff55'; c.lineWidth = 1; c.stroke();
    }
    c.strokeStyle = '#2b2b4a'; c.beginPath(); c.arc(TX, TY, R * 0.05, 0, 7); c.stroke();
    // others' arrows (ghosts) then mine
    if (st) for (const [id, list] of Object.entries(st.shots)) for (const h of list) {
      const x = TX + h.x * R, y = TY + h.y * R, me = id === room.myId;
      if (me) continue;
      c.fillStyle = colorOf(id) + 'aa'; c.beginPath(); c.arc(x, y, 4, 0, 7); c.fill();
    }
    for (const h of mine()) drawStuck(TX + h.x * R, TY + h.y * R, colorOf(room.myId));
    // arrows in flight
    flights = flights.filter((f) => {
      const t = (now - f.t0) / f.dur;
      if (t >= 1) {
        // landed: keep showing it until the host's score for it arrives
        const confirmed = mine().some((h) => Math.abs(h.x - f.to.x) < 1e-3 && Math.abs(h.y - f.to.y) < 1e-3);
        if (confirmed || now - f.t0 > f.dur + 1500) return false;
        drawStuck(TX + f.to.x * R, TY + f.to.y * R, colorOf(room.myId));
        return true;
      }
      const ex = TX + f.to.x * R, ey = TY + f.to.y * R;
      const x = f.from.x + (ex - f.from.x) * t, y = f.from.y + (ey - f.from.y) * t - Math.sin(t * Math.PI) * 60;
      const s = 2.2 - 1.6 * t;
      c.save(); c.translate(x, y); c.scale(s, s);
      c.strokeStyle = '#f4f2ff'; c.lineWidth = 2; c.beginPath(); c.moveTo(0, 0); c.lineTo(10, 16); c.stroke();
      c.fillStyle = colorOf(room.myId); c.fillRect(8, 14, 5, 6);
      c.restore();
      return true;
    });
  }
  function drawStuck(x, y, col) {
    c.save(); c.translate(x, y);
    c.strokeStyle = '#f4f2ff'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, 0); c.lineTo(9, 13); c.stroke();
    c.fillStyle = col; c.shadowColor = col; c.shadowBlur = 8; c.beginPath(); c.moveTo(7, 10); c.lineTo(15, 12); c.lineTo(10, 19); c.closePath(); c.fill();
    c.restore();
    c.fillStyle = '#07061a'; c.beginPath(); c.arc(x, y, 2.5, 0, 7); c.fill();
  }
  function drawBow(now) {
    const held = drawStart ? (now - drawStart) / 1000 : 0;
    const power = Math.min(1, held / 1.1);
    const a = aimPoint(now, held);
    // sight
    if (canShoot()) {
      const col = power >= 1 ? '#b6ff3b' : '#f4f2ff';
      c.save(); c.strokeStyle = col; c.shadowColor = col; c.shadowBlur = 8; c.lineWidth = 2;
      c.beginPath(); c.arc(a.x, a.y, 14, 0, 7); c.stroke();
      c.beginPath(); c.moveTo(a.x, a.y - 22); c.lineTo(a.x, a.y + 22); c.moveTo(a.x - 22, a.y); c.lineTo(a.x + 22, a.y); c.stroke();
      c.fillStyle = col; c.beginPath(); c.arc(a.x, a.y, 2, 0, 7); c.fill();
      c.restore();
    }
    // bow at the bottom
    const bx = VW / 2 + 60 + (a.x - TX) * 0.08, by = VH - 40;
    c.save(); c.translate(bx, by);
    c.strokeStyle = '#ff2bd6'; c.shadowColor = '#ff2bd6'; c.shadowBlur = 14; c.lineWidth = 7;
    c.beginPath(); c.moveTo(-130, 30); c.quadraticCurveTo(0, -70 - power * 10, 130, 30); c.stroke();
    c.shadowBlur = 0; c.strokeStyle = '#f4f2ff'; c.lineWidth = 1.5;
    const pull = power * 50;
    c.beginPath(); c.moveTo(-130, 30); c.lineTo(0, 30 + pull); c.lineTo(130, 30); c.stroke();
    if (canShoot()) { c.strokeStyle = '#c9c4e8'; c.lineWidth = 3; c.beginPath(); c.moveTo(0, 30 + pull); c.lineTo(0, -70); c.stroke(); }
    c.restore();
    // power meter
    if (drawStart) {
      c.fillStyle = '#13102e'; c.fillRect(VW - 60, VH - 190, 16, 150);
      const fat = Math.max(0, held - 2.2);
      c.fillStyle = fat > 0 ? '#ff2bd6' : power >= 1 ? '#b6ff3b' : '#00f0ff';
      c.fillRect(VW - 60, VH - 40 - 150 * power, 16, 150 * power);
    }
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    drawScene(now);
    drawBow(now);
    if (st && st.phase === 'end') {
      const s = Math.max(0, Math.ceil((st.left - (Date.now() - recvAt)) / 1000));
      $('.ar-info').textContent = `${st.dist} M · ${s}s · ${ARROWS - mine().length} ARROW${ARROWS - mine().length === 1 ? '' : 'S'} LEFT`;
    }
  }
  raf = requestAnimationFrame(frame);

  let shooter = room.myId;
  function render(prev) {
    if (room.myId !== shooter) { shooter = room.myId; pending = 0; drawStart = 0; }   // the next person on this device
    $('.ar-end').textContent = st.phase === 'over' ? 'FINAL' : `END ${Math.min(st.end, st.ends)} / ${st.ends}`;
    const rows = Object.entries(st.scores).filter(([id]) => room.players[id]).sort((a, b) => b[1].total - a[1].total || b[1].x - a[1].x);
    $('.hud-board').innerHTML = rows.map(([id, s], i) => `<li class="${id === room.myId ? 'me' : ''}"><span>${i + 1}</span><b style="color:${colorOf(id)}">${esc(name(id))}</b><em>${s.total}</em></li>`).join('');
    $('.ar-wind b').textContent = `${Math.abs(st.wind).toFixed(1)} m/s`;
    $('.ar-wind i').textContent = st.wind > 0.05 ? '→' : st.wind < -0.05 ? '←' : '·';
    $('.ar-quiver').innerHTML = mine().map((h) => `<span class="${h.s >= 9 ? 'gold' : ''}">${h.X ? 'X' : h.s}</span>`).join('') + Array.from({ length: Math.max(0, ARROWS - mine().length) }, () => '<span class="empty">-</span>').join('');
    if (st.phase === 'review') $('.ar-info').textContent = `END ${st.end} DONE · NEXT: FURTHER AWAY, NEW WIND`;
    // score popup for my newest arrow
    const now = mine(), was = prev && prev.end === st.end ? (prev.shots[room.myId] || []) : [];
    if (now.length > was.length) {
      pending = Math.max(0, pending - (now.length - was.length));
      const h = now[now.length - 1], p = $('.ar-pop');
      p.textContent = h.X ? 'X · 10!' : h.s ? String(h.s) : 'MISS';
      p.className = 'ar-pop show ' + (h.s >= 9 ? 'gold' : h.s === 0 ? 'miss' : '');
      clearTimeout(p.t); p.t = setTimeout(() => { p.className = 'ar-pop'; }, 900);
    }
    if (st.phase === 'over') {
      const ov = $('.hud-overlay');
      const w = rows[0];
      ov.innerHTML = `<div class="hud-card"><h2>${w && w[0] === room.myId ? 'YOU WIN!' : w ? esc(name(w[0]).toUpperCase()) + ' WINS' : 'GAME OVER'}</h2>
        <ul>${rows.map(([id, s], i) => `<li><em>${i + 1}.</em><b style="color:${colorOf(id)}">${esc(name(id))}</b><span>${s.total} pts · ${s.x} X</span><small>${s.ends.join(' · ')}</small></li>`).join('')}</ul>
        ${room.isHost ? '<button class="btn primary ar-again">PLAY AGAIN</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
      ov.classList.remove('hidden');
      const a = ov.querySelector('.ar-again'); if (a) a.onclick = () => room.send({ t: 'ar-again' });
    } else $('.hud-overlay').classList.add('hidden');
  }
  const off = room.on((msg) => {
    if (msg.t !== 'ar-state') return;
    const prev = st && st.game === msg.st.game ? st : null;
    st = msg.st; recvAt = Date.now();
    if (st.end !== lastEnd) { lastEnd = st.end; pending = 0; flights = []; }
    render(prev);
  });
  return () => { off(); cancelAnimationFrame(raf); window.removeEventListener('mouseup', release); };
}
