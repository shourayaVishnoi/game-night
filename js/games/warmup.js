// Bumper Warm-up: everyone drives a ball around and bumps into each other.
// Small on purpose. It proves the room's real-time sync works end to end.

const W = 960, H = 540, R = 18, TICK_MS = 33;

export default {
  id: 'warmup',
  name: 'Bumper Warm-up',
  emoji: '🫧',
  blurb: 'Bounce around and bump your friends while you wait for everyone.',
  ready: true,
  howto: 'Bump into your friends while everyone gets ready. Nothing to win, just warm up.',
  controls: [['WASD / arrows', 'Move'], ['Drag', 'Move on a touch screen']],
  start({ room, root }) {
    root.innerHTML = `<p class="muted">Move with WASD / arrow keys, or drag on touch screens.</p>
      <canvas width="${W}" height="${H}"></canvas>`;
    const canvas = root.querySelector('canvas');
    const ctx = canvas.getContext('2d');
    const cleanups = [];
    let state = {}, prev = {}, stamp = performance.now();

    // ---------- host simulation ----------
    if (room.isHost) {
      const bodies = {}; // id -> {x,y,vx,vy}
      const inputs = {}; // id -> {dx,dy}
      const spawn = () => ({ x: R + Math.random() * (W - 2 * R), y: R + Math.random() * (H - 2 * R), vx: 0, vy: 0 });
      cleanups.push(room.onHost((msg, from) => {
        if (msg.t === 'wu-in') inputs[from] = { dx: clamp(+msg.dx || 0, -1, 1), dy: clamp(+msg.dy || 0, -1, 1) };
        if (msg.t === 'left') { delete bodies[from]; delete inputs[from]; }
        if (msg.t === 'away') delete inputs[from];
      }));
      const timer = setInterval(() => {
        for (const id of Object.keys(room.players)) if (!bodies[id]) bodies[id] = spawn();
        const ids = Object.keys(bodies);
        for (const id of ids) {
          if (!room.players[id]) { delete bodies[id]; continue; }
          const b = bodies[id], i = inputs[id] || { dx: 0, dy: 0 };
          b.vx = (b.vx + i.dx * 0.9) * 0.92;
          b.vy = (b.vy + i.dy * 0.9) * 0.92;
          b.x += b.vx; b.y += b.vy;
          if (b.x < R) { b.x = R; b.vx = Math.abs(b.vx); }
          if (b.x > W - R) { b.x = W - R; b.vx = -Math.abs(b.vx); }
          if (b.y < R) { b.y = R; b.vy = Math.abs(b.vy); }
          if (b.y > H - R) { b.y = H - R; b.vy = -Math.abs(b.vy); }
        }
        // simple elastic bumps
        const live = Object.keys(bodies);
        for (let a = 0; a < live.length; a++) for (let c = a + 1; c < live.length; c++) {
          const p = bodies[live[a]], q = bodies[live[c]];
          const dx = q.x - p.x, dy = q.y - p.y, d = Math.hypot(dx, dy) || 1;
          if (d < 2 * R) {
            const nx = dx / d, ny = dy / d, push = (2 * R - d) / 2;
            p.x -= nx * push; p.y -= ny * push; q.x += nx * push; q.y += ny * push;
            const rel = (q.vx - p.vx) * nx + (q.vy - p.vy) * ny;
            if (rel < 0) { p.vx += rel * nx * 1.4; p.vy += rel * ny * 1.4; q.vx -= rel * nx * 1.4; q.vy -= rel * ny * 1.4; }
          }
        }
        const snap = {};
        for (const id of live) snap[id] = [Math.round(bodies[id].x), Math.round(bodies[id].y)];
        room.broadcast({ t: 'wu-state', s: snap });
      }, TICK_MS);
      cleanups.push(() => clearInterval(timer));
    }

    // ---------- every player: input ----------
    const keys = new Set();
    const onKey = (e) => {
      const k = e.key.toLowerCase();
      if (['w', 'a', 's', 'd', 'arrowup', 'arrowdown', 'arrowleft', 'arrowright'].includes(k)) {
        if (document.activeElement && document.activeElement.tagName === 'INPUT') return;
        e.preventDefault();
        e.type === 'keydown' ? keys.add(k) : keys.delete(k);
      }
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKey);
    cleanups.push(() => { window.removeEventListener('keydown', onKey); window.removeEventListener('keyup', onKey); });

    let touch = null; // target point in canvas coords
    const toCanvas = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) * W / r.width, y: (e.clientY - r.top) * H / r.height }; };
    const down = (e) => { touch = toCanvas(e); canvas.setPointerCapture(e.pointerId); };
    const move = (e) => { if (touch) touch = toCanvas(e); };
    const up = () => { touch = null; };
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', up);

    let last = '';
    const inputTimer = setInterval(() => {
      let dx = 0, dy = 0;
      if (keys.has('a') || keys.has('arrowleft')) dx -= 1;
      if (keys.has('d') || keys.has('arrowright')) dx += 1;
      if (keys.has('w') || keys.has('arrowup')) dy -= 1;
      if (keys.has('s') || keys.has('arrowdown')) dy += 1;
      if (touch && state[room.myId]) {
        const [x, y] = state[room.myId];
        const vx = touch.x - x, vy = touch.y - y, d = Math.hypot(vx, vy);
        if (d > 8) { dx = vx / d; dy = vy / d; }
      }
      const key = dx.toFixed(2) + ',' + dy.toFixed(2);
      if (key !== last) { last = key; room.send({ t: 'wu-in', dx, dy }); }
    }, 50);
    cleanups.push(() => clearInterval(inputTimer));

    // ---------- every player: render ----------
    cleanups.push(room.on((msg) => {
      if (msg.t === 'wu-state') { prev = state; state = msg.s; stamp = performance.now(); }
    }));
    let raf;
    const draw = () => {
      const a = Math.min(1, (performance.now() - stamp) / TICK_MS);
      ctx.clearRect(0, 0, W, H);
      ctx.strokeStyle = '#ffffff10';
      for (let x = 0; x < W; x += 40) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, H); ctx.stroke(); }
      for (let y = 0; y < H; y += 40) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
      for (const [id, [x, y]] of Object.entries(state)) {
        const p = room.players[id]; if (!p) continue;
        const [px, py] = prev[id] || [x, y];
        const ix = px + (x - px) * a, iy = py + (y - py) * a;
        ctx.fillStyle = p.color;
        ctx.beginPath(); ctx.arc(ix, iy, R, 0, Math.PI * 2); ctx.fill();
        if (id === room.myId) { ctx.strokeStyle = '#fff'; ctx.lineWidth = 3; ctx.stroke(); ctx.lineWidth = 1; }
        ctx.fillStyle = '#fff'; ctx.font = 'bold 14px system-ui'; ctx.textAlign = 'center';
        ctx.fillText(p.name, ix, iy - R - 8);
      }
      raf = requestAnimationFrame(draw);
    };
    draw();
    cleanups.push(() => cancelAnimationFrame(raf));

    return { stop() { cleanups.forEach((f) => f()); root.innerHTML = ''; } };
  },
};

function clamp(v, lo, hi) { return Math.max(lo, Math.min(hi, v)); }
