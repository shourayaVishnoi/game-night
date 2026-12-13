// Brawl Ball: two teams, one ball. Grab the ball by running into it, click to kick,
// and score in the other team's goal. Without the ball, click to attack and knock rivals out.
// Each player picks a brawler. The host simulates everything; players send their inputs.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const FW = 1500, FH = 900, GOAL = 260;
const PR = 28, BR = 18, TICK = 33, SEND = 50;
const TEAM = [{ name: 'Cyan', col: '#00f0ff' }, { name: 'Magenta', col: '#ff2bd6' }];
export const BRAWLERS = {
  blitz: { name: 'Blitz', role: 'Speedy blaster', hp: 3200, speed: 330, ammo: 3, reload: 1.1, col: '#b6ff3b',
    attack: { kind: 'burst', n: 3, gap: 0.07, dmg: 420, speed: 1500, range: 560, r: 8 },
    super: { kind: 'burst', n: 10, gap: 0.04, dmg: 380, speed: 1600, range: 620, r: 9, spread: 0.12 } },
  brick: { name: 'Brick', role: 'Tough brawler', hp: 5200, speed: 280, ammo: 3, reload: 1.5, col: '#ffb020',
    attack: { kind: 'spread', n: 5, arc: 0.55, dmg: 330, speed: 1300, range: 330, r: 9 },
    super: { kind: 'dash', dist: 360, dmg: 1200, knock: 420 } },
  scope: { name: 'Scope', role: 'Sharpshooter', hp: 2700, speed: 300, ammo: 3, reload: 1.6, col: '#00f0ff',
    attack: { kind: 'shot', dmg: 1250, speed: 2100, range: 1000, r: 9 },
    super: { kind: 'shot', dmg: 2400, speed: 2400, range: 1300, r: 16, pierce: true } },
  nova: { name: 'Nova', role: 'Bomb thrower', hp: 3000, speed: 300, ammo: 3, reload: 1.4, col: '#ff2bd6',
    attack: { kind: 'lob', dmg: 1100, radius: 110, range: 620, time: 0.6 },
    super: { kind: 'lob', dmg: 2200, radius: 190, range: 720, time: 0.8, knock: 380 } },
};
export const BRAWLER_IDS = Object.keys(BRAWLERS);
const SUPER_CHARGE = 4000;   // damage dealt to fill the super

// Walls (x, y, w, h) — symmetric, with gaps in front of the goals.
export const WALLS = (() => {
  const w = [], add = (x, y, ww, hh) => { w.push([x, y, ww, hh], [FW - x - ww, y, ww, hh]); };
  add(250, 140, 40, 150); add(250, FH - 290, 40, 150);
  add(470, 395, 60, 110);
  add(620, 120, 120, 40); add(620, FH - 160, 120, 40);
  w.push([FW / 2 - 20, 0, 40, 110], [FW / 2 - 20, FH - 110, 40, 110]);
  return w;
})();
const BUSHES = [[380, 600, 140, 120], [FW - 520, 600, 140, 120], [380, 180, 140, 120], [FW - 520, 180, 140, 120], [FW / 2 - 90, FH / 2 - 60, 180, 120]];

function circleRect(p, r, [x, y, w, h]) {
  const cx = Math.max(x, Math.min(p.x, x + w)), cy = Math.max(y, Math.min(p.y, y + h));
  const dx = p.x - cx, dy = p.y - cy, d = Math.hypot(dx, dy);
  if (d >= r) return null;
  if (d === 0) { // centre inside: push out on the nearest side
    const opts = [[p.x - x, -1, 0], [x + w - p.x, 1, 0], [p.y - y, 0, -1], [y + h - p.y, 0, 1]].sort((a, b) => a[0] - b[0])[0];
    return [opts[1] * (opts[0] + r), opts[2] * (opts[0] + r)];
  }
  return [(dx / d) * (r - d), (dy / d) * (r - d)];
}
const inGoalMouth = (y) => y > FH / 2 - GOAL / 2 && y < FH / 2 + GOAL / 2;

export default {
  id: 'brawlball',
  name: 'Brawl Ball',
  ready: true,
  minPlayers: 2,
  start({ room, root, settings }) {
    const cleanups = [];
    cleanups.push(runClient(room, root));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

// Lobby preview of a brawler.
export function drawBrawlerIcon(cv, id) {
  const c = cv.getContext('2d'), B = BRAWLERS[id], r = Math.min(cv.width, cv.height) * 0.3;
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate(cv.width / 2, cv.height / 2);
  c.shadowColor = B.col; c.shadowBlur = 16; c.fillStyle = B.col; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); c.shadowBlur = 0;
  c.scale(r / 28, r / 28); c.fillStyle = '#07061a';
  if (id === 'brick') { c.fillRect(2, -10, 12, 6); c.fillRect(2, 4, 12, 6); c.fillStyle = '#3a3478'; c.fillRect(14, -7, 14, 14); }
  else if (id === 'scope') { c.beginPath(); c.arc(8, 0, 6, 0, 7); c.fill(); c.fillStyle = '#3a3478'; c.fillRect(12, -3, 26, 6); }
  else if (id === 'nova') { c.beginPath(); c.arc(8, -6, 4, 0, 7); c.arc(8, 6, 4, 0, 7); c.fill(); c.fillStyle = '#ffb020'; c.beginPath(); c.arc(24, 0, 7, 0, 7); c.fill(); }
  else { c.fillRect(6, -8, 8, 5); c.fillRect(6, 3, 8, 5); c.fillStyle = '#3a3478'; c.fillRect(14, -4, 18, 8); }
  c.restore();
}

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const goalsToWin = +settings?.goals || 2;
  const matchMs = ({ 60: 120, 90: 180, 120: 240 }[settings?.time] || 180) * 1000;
  const picks = settings?.picks || {};
  const P = {};
  let ball, shots = [], lobs = [], fx = [], score = [0, 0], phase = 'kickoff', phaseEnd = 0, endsAt = 0, overtime = false, winner = null, game = 0, lastScorer = null;

  const spawnPos = (team, i, n) => ({ x: team === 0 ? 140 : FW - 140, y: FH / 2 + (i - (n - 1) / 2) * 120 });
  function setup() {
    const ids = Object.keys(room.players);
    ids.forEach((id, i) => {
      const team = i % 2;
      const b = BRAWLER_IDS.includes(picks[id]?.brawler) ? picks[id].brawler : BRAWLER_IDS[i % BRAWLER_IDS.length];
      P[id] = { id, team, b, hp: BRAWLERS[b].hp, alive: true, x: 0, y: 0, in: { mx: 0, my: 0, a: 0 }, ammo: BRAWLERS[b].ammo, reloadT: 0, sup: 0, lastHurt: 0, lastAct: 0, respawnAt: 0, kickCd: 0, queue: [], dash: null, goals: 0, kos: 0 };
    });
    game++;
  }
  function placeAll() {
    for (const t of [0, 1]) {
      const team = Object.values(P).filter((p) => p.team === t);
      team.forEach((p, i) => { Object.assign(p, spawnPos(t, i, team.length), { alive: true, hp: BRAWLERS[p.b].hp, dash: null, queue: [] }); });
    }
    ball = { x: FW / 2, y: FH / 2, vx: 0, vy: 0, carrier: null, z: 0 };
    shots = []; lobs = [];
  }
  function begin() {
    for (const k of Object.keys(P)) delete P[k];
    setup(); score = [0, 0]; overtime = false; winner = null;
    placeAll(); phase = 'kickoff'; phaseEnd = Date.now() + 3000; endsAt = phaseEnd + matchMs;
  }

  const off = room.onHost((msg, from) => {
    if (msg.t === 'bb-again' && from === room.myId && phase === 'over') return begin();
    if (msg.t === 'left') { if (P[from] && ball.carrier === from) ball.carrier = null; delete P[from]; return; }
    const p = P[from];
    if (!p) {
      if (room.players[from] && msg.t === 'bb-in') {
        const n = Object.values(P), team = n.filter((q) => q.team === 0).length <= n.filter((q) => q.team === 1).length ? 0 : 1;
        const b = BRAWLER_IDS.includes(picks[from]?.brawler) ? picks[from].brawler : 'blitz';
        P[from] = { id: from, team, b, hp: BRAWLERS[b].hp, alive: true, ...spawnPos(team, 0, 1), in: { mx: 0, my: 0, a: 0 }, ammo: 3, reloadT: 0, sup: 0, lastHurt: 0, lastAct: 0, respawnAt: 0, kickCd: 0, queue: [], dash: null, goals: 0, kos: 0 };
      }
      return;
    }
    if (msg.t === 'bb-in') { const mx = +msg.mx || 0, my = +msg.my || 0, l = Math.hypot(mx, my) || 1; p.in = { mx: l > 1 ? mx / l : mx, my: l > 1 ? my / l : my, a: +msg.a || 0 }; }
    if (msg.t === 'bb-fire' && p.alive && phase === 'play') fire(p, +msg.a || 0, !!msg.sup, Math.min(1, Math.max(0, +msg.d || 1)));
  });

  function fire(p, a, sup, distFrac) {
    const B = BRAWLERS[p.b];
    if (ball.carrier === p.id && !sup) {   // kick
      ball.carrier = null; ball.x = p.x + Math.cos(a) * (PR + BR + 2); ball.y = p.y + Math.sin(a) * (PR + BR + 2);
      ball.vx = Math.cos(a) * 1050; ball.vy = Math.sin(a) * 1050; p.kickCd = Date.now() + 350; ball.lastKick = p.id;
      fx.push({ k: 'kick', x: ball.x, y: ball.y }); return;
    }
    if (sup) { if (p.sup < SUPER_CHARGE) return; p.sup = 0; }
    else { if (p.ammo < 1) return; p.ammo -= 1; }
    p.lastAct = Date.now();
    if (ball.carrier === p.id) { ball.carrier = null; ball.vx = 0; ball.vy = 0; }
    const A = sup ? B.super : B.attack;
    if (A.kind === 'shot') shots.push({ o: p.id, team: p.team, x: p.x, y: p.y, vx: Math.cos(a) * A.speed, vy: Math.sin(a) * A.speed, left: A.range, dmg: A.dmg, r: A.r, pierce: !!A.pierce, hit: new Set(), sup });
    if (A.kind === 'spread') for (let i = 0; i < A.n; i++) { const aa = a + (i / (A.n - 1) - 0.5) * A.arc; shots.push({ o: p.id, team: p.team, x: p.x, y: p.y, vx: Math.cos(aa) * A.speed, vy: Math.sin(aa) * A.speed, left: A.range, dmg: A.dmg, r: A.r, hit: new Set(), sup }); }
    if (A.kind === 'burst') for (let i = 0; i < A.n; i++) p.queue.push({ at: Date.now() + i * A.gap * 1000, a, A, sup });
    if (A.kind === 'lob') { const d = A.range * distFrac; lobs.push({ o: p.id, team: p.team, x0: p.x, y0: p.y, x1: p.x + Math.cos(a) * d, y1: p.y + Math.sin(a) * d, t0: Date.now(), dur: A.time * 1000, A }); }
    if (A.kind === 'dash') p.dash = { vx: Math.cos(a) * 1400, vy: Math.sin(a) * 1400, left: A.dist, A, hit: new Set() };
  }
  function hurt(v, o, dmg, kx = 0, ky = 0) {
    if (!v.alive || dmg <= 0) return;
    v.hp -= dmg; v.lastHurt = Date.now();
    if (kx || ky) { v.x += kx; v.y += ky; collidePlayer(v); }
    const src = P[o]; if (src) src.sup = Math.min(SUPER_CHARGE, src.sup + dmg);
    fx.push({ k: 'dmg', x: v.x, y: v.y - 40, v: Math.round(dmg) });
    if (v.hp <= 0) {
      v.alive = false; v.hp = 0; v.respawnAt = Date.now() + 3500;
      if (src) src.kos++;
      if (ball.carrier === v.id) { ball.carrier = null; ball.vx = ball.vy = 0; }
      fx.push({ k: 'ko', v: v.id, o, x: v.x, y: v.y });
    }
  }
  function collidePlayer(p) {
    p.x = Math.max(PR, Math.min(FW - PR, p.x)); p.y = Math.max(PR, Math.min(FH - PR, p.y));
    for (const w of WALLS) { const push = circleRect(p, PR, w); if (push) { p.x += push[0]; p.y += push[1]; } }
  }

  let last = Date.now();
  const sim = setInterval(() => {
    const now = Date.now(), dt = Math.min(0.06, (now - last) / 1000); last = now;
    if (phase === 'kickoff' && now >= phaseEnd) phase = 'play';
    if (phase === 'goal' && now >= phaseEnd) {
      if (winner) { phase = 'over'; } else { placeAll(); phase = 'kickoff'; phaseEnd = now + 2500; }
    }
    if (phase === 'play' && !overtime && now >= endsAt) {
      if (score[0] !== score[1]) { winner = score[0] > score[1] ? 1 : 2; phase = 'over'; }
      else overtime = true;
    }
    const moving = phase === 'play';
    for (const p of Object.values(P)) {
      const B = BRAWLERS[p.b];
      if (!room.players[p.id]) { delete P[p.id]; continue; }
      if (!p.alive) {
        if (now >= p.respawnAt && phase === 'play') { const sp = spawnPos(p.team, 0, 1); Object.assign(p, sp, { alive: true, hp: B.hp, ammo: B.ammo }); }
        continue;
      }
      // reload & regen
      if (p.ammo < B.ammo) { p.reloadT += dt; if (p.reloadT >= B.reload) { p.reloadT = 0; p.ammo++; } } else p.reloadT = 0;
      if (now - p.lastHurt > 3000 && now - p.lastAct > 3000 && p.hp < B.hp) p.hp = Math.min(B.hp, p.hp + B.hp * 0.13 * dt);
      // queued burst shots
      while (p.queue.length && p.queue[0].at <= now) {
        const q = p.queue.shift(), sp = q.A.spread || 0.03, aa = q.a + (Math.random() - 0.5) * sp * 2;
        shots.push({ o: p.id, team: p.team, x: p.x, y: p.y, vx: Math.cos(aa) * q.A.speed, vy: Math.sin(aa) * q.A.speed, left: q.A.range, dmg: q.A.dmg, r: q.A.r, hit: new Set(), sup: q.sup });
      }
      if (!moving) continue;
      if (p.dash) {
        const step = Math.min(p.dash.left, Math.hypot(p.dash.vx, p.dash.vy) * dt);
        const l = Math.hypot(p.dash.vx, p.dash.vy);
        p.x += (p.dash.vx / l) * step; p.y += (p.dash.vy / l) * step; p.dash.left -= step;
        for (const v of Object.values(P)) if (v.team !== p.team && v.alive && !p.dash.hit.has(v.id) && Math.hypot(v.x - p.x, v.y - p.y) < PR * 2.2) {
          p.dash.hit.add(v.id); hurt(v, p.id, p.dash.A.dmg, (p.dash.vx / l) * p.dash.A.knock * 0.3, (p.dash.vy / l) * p.dash.A.knock * 0.3);
        }
        const bx = p.x, by = p.y; collidePlayer(p);
        if (p.dash.left <= 0 || bx !== p.x || by !== p.y) p.dash = null;
      } else {
        const sp = B.speed * (ball.carrier === p.id ? 0.92 : 1);
        p.x += p.in.mx * sp * dt; p.y += p.in.my * sp * dt; collidePlayer(p);
      }
    }
    // player vs player separation
    const list = Object.values(P).filter((p) => p.alive);
    for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
      const a = list[i], b = list[j], dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy);
      if (d > 0 && d < PR * 2) { const o = (PR * 2 - d) / 2; a.x -= (dx / d) * o; a.y -= (dy / d) * o; b.x += (dx / d) * o; b.y += (dy / d) * o; collidePlayer(a); collidePlayer(b); }
    }
    if (moving) {
      // shots
      for (const s of shots) {
        const step = Math.hypot(s.vx, s.vy) * dt;
        s.x += s.vx * dt; s.y += s.vy * dt; s.left -= step;
        if (s.x < 0 || s.y < 0 || s.x > FW || s.y > FH || WALLS.some((w) => circleRect(s, s.r, w))) s.left = 0;
        for (const v of Object.values(P)) {
          if (s.left <= 0 || v.team === s.team || !v.alive || s.hit.has(v.id)) continue;
          if (Math.hypot(v.x - s.x, v.y - s.y) < PR + s.r) { s.hit.add(v.id); hurt(v, s.o, s.dmg); if (!s.pierce) s.left = 0; }
        }
        // shots nudge the free ball
        if (!ball.carrier && s.left > 0 && Math.hypot(ball.x - s.x, ball.y - s.y) < BR + s.r) { ball.vx += s.vx * 0.25; ball.vy += s.vy * 0.25; s.left = 0; }
      }
      shots = shots.filter((s) => s.left > 0);
      // lobs
      for (const l of lobs) if (now - l.t0 >= l.dur) {
        l.done = true;
        fx.push({ k: 'boom', x: l.x1, y: l.y1, r: l.A.radius });
        for (const v of Object.values(P)) {
          if (v.team === l.team || !v.alive) continue;
          const d = Math.hypot(v.x - l.x1, v.y - l.y1);
          if (d < l.A.radius + PR) { const k = l.A.knock || 0; hurt(v, l.o, l.A.dmg, ((v.x - l.x1) / (d || 1)) * k * 0.3, ((v.y - l.y1) / (d || 1)) * k * 0.3); }
        }
      }
      lobs = lobs.filter((l) => !l.done);
      // ball
      if (ball.carrier) {
        const c = P[ball.carrier];
        if (!c || !c.alive) ball.carrier = null;
        else {
          const a = c.in.a; ball.x = c.x + Math.cos(a) * (PR + 6); ball.y = c.y + Math.sin(a) * (PR + 6); ball.lastKick = c.id;
          if (inGoalMouth(c.y) && (ball.x < 0 || c.x <= PR + 1)) goal(1); else if (inGoalMouth(c.y) && (ball.x > FW || c.x >= FW - PR - 1)) goal(0);
        }
      } else {
        ball.x += ball.vx * dt; ball.y += ball.vy * dt;
        const f = Math.pow(0.35, dt); ball.vx *= f; ball.vy *= f;
        if (Math.hypot(ball.vx, ball.vy) < 8) { ball.vx = 0; ball.vy = 0; }
        if (ball.y < BR) { ball.y = BR; ball.vy = Math.abs(ball.vy) * 0.7; }
        if (ball.y > FH - BR) { ball.y = FH - BR; ball.vy = -Math.abs(ball.vy) * 0.7; }
        if (!inGoalMouth(ball.y)) {
          if (ball.x < BR) { ball.x = BR; ball.vx = Math.abs(ball.vx) * 0.7; }
          if (ball.x > FW - BR) { ball.x = FW - BR; ball.vx = -Math.abs(ball.vx) * 0.7; }
        }
        for (const w of WALLS) {
          const push = circleRect(ball, BR, w);
          if (push) { ball.x += push[0]; ball.y += push[1]; if (Math.abs(push[0]) > Math.abs(push[1])) ball.vx *= -0.7; else ball.vy *= -0.7; }
        }
        for (const p of Object.values(P)) if (p.alive && now > p.kickCd && Math.hypot(p.x - ball.x, p.y - ball.y) < PR + BR) { ball.carrier = p.id; ball.vx = ball.vy = 0; break; }
        // goal?
        if (ball.x < -BR && inGoalMouth(ball.y)) goal(1);
        else if (ball.x > FW + BR && inGoalMouth(ball.y)) goal(0);
      }
    }
  }, TICK);

  function goal(team) {
    if (phase !== 'play') return;
    score[team]++;
    lastScorer = ball.lastKick;
    const sc = P[lastScorer]; if (sc && sc.team === team) sc.goals++;
    fx.push({ k: 'goal', team, by: lastScorer });
    if (score[team] >= goalsToWin || overtime) winner = team + 1;
    phase = 'goal'; phaseEnd = Date.now() + 3000;
    ball.vx = ball.vy = 0;
  }

  const relay = setInterval(() => {
    const now = Date.now();
    room.broadcast({
      t: 'bb-state', game, phase, score, overtime, winner, goalsToWin,
      left: phase === 'kickoff' ? Math.max(0, phaseEnd - now) : Math.max(0, endsAt - now),
      kick: phase === 'kickoff' ? Math.max(0, phaseEnd - now) : 0,
      pl: Object.values(P).map((p) => [p.id, p.team, p.b, Math.round(p.x), Math.round(p.y), Math.round(p.hp), p.alive ? 1 : 0, p.ammo + Math.min(0.99, p.reloadT / BRAWLERS[p.b].reload), Math.round((p.sup / SUPER_CHARGE) * 100), +p.in.a.toFixed(2), p.goals, p.kos, p.alive ? 0 : Math.max(0, p.respawnAt - now)]),
      ball: [Math.round(ball.x), Math.round(ball.y), ball.carrier],
      shots: shots.map((s) => [Math.round(s.x), Math.round(s.y), s.team, s.r, s.sup ? 1 : 0]),
      lobs: lobs.map((l) => [l.x0, l.y0, l.x1, l.y1, Math.min(1, (now - l.t0) / l.dur), l.A.radius, l.team]),
      fx: fx.splice(0),
    });
  }, SEND);
  begin();
  return () => { clearInterval(sim); clearInterval(relay); off(); };
}

/* ============================ CLIENT ============================ */
const VW = 1200, VH = 720, S = VW / FW;
function runClient(room, root) {
  root.innerHTML = `
  <div class="bb">
    <div class="arena-wrap bb-wrap">
      <canvas width="${VW}" height="${VH}"></canvas>
      <div class="bb-score"><span class="t0">0</span><em>3:00</em><span class="t1">0</span></div>
      <div class="hud-center bb-banner"></div>
      <div class="hud-feed bb-feed"></div>
      <div class="bb-me"><div class="bb-ammo"></div><div class="bb-super"><i></i><span>SUPER · E</span></div></div>
      <div class="hud-overlay hidden"></div>
    </div>
    <p class="muted hud-help">WASD or arrows to move · aim with the mouse · click to attack, or to kick when you have the ball · E or right click for your Super once it's charged · run into the ball to grab it and score in the other team's goal.</p>
  </div>`;
  const $ = (q) => root.querySelector(q);
  const canvas = $('canvas'), c = canvas.getContext('2d');
  let st = null, prevSt = null, recvAt = 0, mouse = { x: VW / 2, y: VH / 2 }, keys = {}, raf = 0, lastSend = 0;
  const floaters = [], booms = [];
  const name = (id) => (room.players[id] ? room.players[id].name : 'Player');
  const me = () => st && st.pl.find((p) => p[0] === room.myId);
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width * VW, y: (e.clientY - r.top) / r.height * VH }; };
  const aimAngle = () => { const m = me(); return m ? Math.atan2(mouse.y / S - m[4], mouse.x / S - m[3]) : 0; };
  const aimDist = () => { const m = me(); return m ? Math.hypot(mouse.y / S - m[4], mouse.x / S - m[3]) : 0; };
  canvas.addEventListener('mousemove', (e) => { mouse = pos(e); });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => {
    mouse = pos(e);
    const m = me(); if (!m) return;
    const B = BRAWLERS[m[2]], A = e.button === 2 ? B.super : B.attack;
    room.send({ t: 'bb-fire', a: +aimAngle().toFixed(3), sup: e.button === 2, d: A.range ? Math.min(1, aimDist() / A.range) : 1 });
  });
  const kd = (e) => {
    if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
    keys[e.code] = true;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (e.code === 'KeyE' || e.code === 'Space') { const m = me(); if (m) room.send({ t: 'bb-fire', a: +aimAngle().toFixed(3), sup: e.code === 'KeyE', d: Math.min(1, aimDist() / (BRAWLERS[m[2]].super.range || 600)) }); }
  };
  const ku = (e) => { keys[e.code] = false; };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);

  const lerpPl = (id) => {
    const cur = st.pl.find((p) => p[0] === id), old = prevSt && prevSt.pl.find((p) => p[0] === id);
    if (!old) return [cur[3], cur[4]];
    const t = Math.min(1, (Date.now() - recvAt) / SEND);
    return [old[3] + (cur[3] - old[3]) * t, old[4] + (cur[4] - old[4]) * t];
  };

  function drawField() {
    c.fillStyle = '#0b0920'; c.fillRect(0, 0, VW, VH);
    c.save(); c.scale(S, S);
    // stripes
    for (let i = 0; i < 10; i++) { c.fillStyle = i % 2 ? '#100d2a' : '#0d0b24'; c.fillRect(i * FW / 10, 0, FW / 10, FH); }
    c.strokeStyle = '#ffffff22'; c.lineWidth = 4;
    c.strokeRect(2, 2, FW - 4, FH - 4);
    c.beginPath(); c.moveTo(FW / 2, 0); c.lineTo(FW / 2, FH); c.stroke();
    c.beginPath(); c.arc(FW / 2, FH / 2, 110, 0, 7); c.stroke();
    // goals
    for (const t of [0, 1]) {
      const x = t === 0 ? 0 : FW, col = TEAM[t].col;
      c.fillStyle = col + '33'; c.fillRect(t === 0 ? 0 : FW - 120, FH / 2 - GOAL / 2 - 40, 120, GOAL + 80);
      c.strokeStyle = col; c.lineWidth = 8; c.shadowColor = col; c.shadowBlur = 18;
      c.beginPath(); c.moveTo(x, FH / 2 - GOAL / 2); c.lineTo(x, FH / 2 + GOAL / 2); c.stroke(); c.shadowBlur = 0;
    }
    // bushes
    for (const [x, y, w, h] of BUSHES) { c.fillStyle = '#1d4a2a88'; c.beginPath(); c.roundRect(x, y, w, h, 30); c.fill(); }
    // walls
    for (const [x, y, w, h] of WALLS) {
      c.fillStyle = '#2a2560'; c.fillRect(x, y, w, h);
      c.fillStyle = '#3b3488'; c.fillRect(x, y, w, Math.min(14, h));
      c.strokeStyle = '#7b2cff'; c.lineWidth = 2; c.strokeRect(x, y, w, h);
    }
    c.restore();
  }
  function drawPlayer(p, x, y) {
    const [id, team, b, , , hp, alive, ammo, sup, a] = p;
    if (!alive) return;
    const B = BRAWLERS[b], col = TEAM[team].col, mine = id === room.myId;
    c.save(); c.translate(x * S, y * S);
    // team ring
    c.strokeStyle = col; c.lineWidth = 4; c.shadowColor = col; c.shadowBlur = mine ? 18 : 10;
    c.beginPath(); c.arc(0, 0, PR * S + 4, 0, 7); c.stroke(); c.shadowBlur = 0;
    // body
    c.fillStyle = B.col; c.beginPath(); c.arc(0, 0, PR * S, 0, 7); c.fill();
    // face toward aim
    c.rotate(a);
    c.fillStyle = '#07061a';
    if (b === 'brick') { c.fillRect(2, -10, 12, 6); c.fillRect(2, 4, 12, 6); c.fillStyle = '#3a3478'; c.fillRect(14, -7, 10, 14); }
    else if (b === 'scope') { c.beginPath(); c.arc(8, 0, 6, 0, 7); c.fill(); c.fillStyle = '#3a3478'; c.fillRect(12, -3, 22, 6); }
    else if (b === 'nova') { c.beginPath(); c.arc(8, -6, 4, 0, 7); c.arc(8, 6, 4, 0, 7); c.fill(); c.fillStyle = '#ffb020'; c.beginPath(); c.arc(22, 0, 6, 0, 7); c.fill(); }
    else { c.fillRect(6, -8, 8, 5); c.fillRect(6, 3, 8, 5); c.fillStyle = '#3a3478'; c.fillRect(14, -4, 14, 8); }
    c.restore();
    // hp bar + name
    const w = 56, frac = hp / B.hp;
    c.fillStyle = '#07061acc'; c.fillRect(x * S - w / 2, y * S - PR * S - 20, w, 7);
    c.fillStyle = mine ? '#b6ff3b' : team === myTeam() ? '#00f0ff' : '#ff2bd6'; c.fillRect(x * S - w / 2, y * S - PR * S - 20, w * frac, 7);
    c.fillStyle = '#f4f2ff'; c.font = '700 12px "Chakra Petch", sans-serif'; c.textAlign = 'center';
    c.fillText(name(id), x * S, y * S - PR * S - 26);
    if (sup >= 100) { c.strokeStyle = '#ffb020'; c.lineWidth = 2; c.setLineDash([4, 4]); c.beginPath(); c.arc(x * S, y * S, PR * S + 9, 0, 7); c.stroke(); c.setLineDash([]); }
  }
  const myTeam = () => { const m = me(); return m ? m[1] : 0; };

  function frame() {
    raf = requestAnimationFrame(frame);
    drawField();
    if (!st) return;
    const now = performance.now();
    // aim guide
    const m = me();
    if (m && m[6] && st.phase === 'play') {
      const [mx, my] = lerpPl(room.myId), B = BRAWLERS[m[2]], a = aimAngle();
      const hasBall = st.ball[2] === room.myId;
      const range = hasBall ? 600 : B.attack.kind === 'lob' ? Math.min(B.attack.range, aimDist()) : B.attack.range;
      c.save(); c.translate(mx * S, my * S); c.rotate(a);
      c.fillStyle = hasBall ? '#f4f2ff22' : '#00f0ff1c';
      if (B.attack.kind === 'spread' && !hasBall) { c.beginPath(); c.moveTo(0, 0); c.arc(0, 0, range * S, -B.attack.arc / 2, B.attack.arc / 2); c.closePath(); c.fill(); }
      else { c.fillRect(PR * S, -6, (range - PR) * S, 12); }
      if (B.attack.kind === 'lob' && !hasBall) { c.strokeStyle = '#ff2bd688'; c.lineWidth = 2; c.beginPath(); c.arc(range * S, 0, B.attack.radius * S, 0, 7); c.stroke(); }
      c.restore();
    }
    // lobs in flight
    for (const [x0, y0, x1, y1, t, r] of st.lobs) {
      const tt = Math.min(1, t + (Date.now() - recvAt) / 700);
      const x = x0 + (x1 - x0) * tt, y = y0 + (y1 - y0) * tt - Math.sin(tt * Math.PI) * 90;
      c.strokeStyle = '#ff2bd655'; c.lineWidth = 2; c.beginPath(); c.arc(x1 * S, y1 * S, r * S, 0, 7); c.stroke();
      c.fillStyle = '#ffb020'; c.shadowColor = '#ffb020'; c.shadowBlur = 12; c.beginPath(); c.arc(x * S, y * S, 8, 0, 7); c.fill(); c.shadowBlur = 0;
    }
    // players
    for (const p of st.pl) { const [x, y] = lerpPl(p[0]); drawPlayer(p, x, y); }
    // ball
    const [bx, by, carrier] = st.ball;
    let ballX = bx, ballY = by;
    if (prevSt && !carrier) { const t = Math.min(1, (Date.now() - recvAt) / SEND); ballX = prevSt.ball[0] + (bx - prevSt.ball[0]) * t; ballY = prevSt.ball[1] + (by - prevSt.ball[1]) * t; }
    else if (carrier) { const cp = st.pl.find((p) => p[0] === carrier); if (cp) { const [x, y] = lerpPl(carrier); ballX = x + Math.cos(cp[9]) * (PR + 6); ballY = y + Math.sin(cp[9]) * (PR + 6); } }
    c.save(); c.translate(ballX * S, ballY * S); c.shadowColor = '#fff'; c.shadowBlur = 18;
    c.fillStyle = '#f4f2ff'; c.beginPath(); c.arc(0, 0, BR * S, 0, 7); c.fill(); c.shadowBlur = 0;
    c.fillStyle = '#13102e'; c.beginPath(); c.arc(0, 0, BR * S * 0.4, 0, 7); c.fill();
    c.restore();
    // shots
    for (const [x, y, team, r, sup] of st.shots) {
      const col = TEAM[team].col;
      c.fillStyle = sup ? '#ffb020' : col; c.shadowColor = c.fillStyle; c.shadowBlur = 12;
      c.beginPath(); c.arc(x * S, y * S, Math.max(4, r * S), 0, 7); c.fill(); c.shadowBlur = 0;
    }
    // explosions and damage numbers
    for (let i = booms.length - 1; i >= 0; i--) {
      const b = booms[i], t = (now - b.t) / 450; if (t > 1) { booms.splice(i, 1); continue; }
      c.fillStyle = `rgba(255,176,32,${0.5 * (1 - t)})`; c.beginPath(); c.arc(b.x * S, b.y * S, b.r * S * (0.4 + 0.6 * t), 0, 7); c.fill();
    }
    c.font = '900 16px Orbitron, sans-serif'; c.textAlign = 'center';
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i], t = (now - f.t) / 800; if (t > 1) { floaters.splice(i, 1); continue; }
      c.fillStyle = `rgba(255,255,255,${1 - t})`; c.fillText(f.v, f.x * S, f.y * S - t * 30);
    }
    // send input
    if (now - lastSend > SEND) {
      lastSend = now;
      const mx = (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), my = (keys.KeyS || keys.ArrowDown ? 1 : 0) - (keys.KeyW || keys.ArrowUp ? 1 : 0);
      room.send({ t: 'bb-in', mx, my, a: +aimAngle().toFixed(3) });
    }
  }
  raf = requestAnimationFrame(frame);

  function feed(html) {
    const el = document.createElement('div'); el.innerHTML = html; $('.bb-feed').prepend(el);
    while ($('.bb-feed').children.length > 4) $('.bb-feed').lastChild.remove();
    setTimeout(() => el.remove(), 5000);
  }
  function hud() {
    $('.bb-score .t0').textContent = st.score[0]; $('.bb-score .t1').textContent = st.score[1];
    const s = Math.ceil(st.left / 1000);
    $('.bb-score em').textContent = st.overtime ? 'OVERTIME' : st.phase === 'kickoff' ? `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    const m = me();
    const ban = $('.bb-banner');
    if (st.phase === 'kickoff') ban.textContent = `KICK OFF IN ${Math.ceil(st.kick / 1000)}`;
    else if (m && !m[6]) ban.textContent = `KNOCKED OUT · BACK IN ${Math.ceil(m[12] / 1000)}`;
    else if (st.phase === 'goal') ban.textContent = ban.textContent || 'GOAL!';
    else ban.textContent = '';
    if (m) {
      const B = BRAWLERS[m[2]];
      $('.bb-ammo').innerHTML = Array.from({ length: B.ammo }, (_, i) => `<i style="--f:${Math.max(0, Math.min(1, m[7] - i))}"></i>`).join('');
      $('.bb-super i').style.width = `${m[8]}%`;
      $('.bb-super').classList.toggle('full', m[8] >= 100);
    }
  }
  const off = room.on((msg) => {
    if (msg.t !== 'bb-state') return;
    if (st && msg.game !== st.game) $('.hud-overlay').classList.add('hidden');
    prevSt = st && st.game === msg.game ? st : null; st = msg; recvAt = Date.now();
    for (const f of msg.fx) {
      if (f.k === 'dmg') floaters.push({ x: f.x, y: f.y, v: f.v, t: performance.now() });
      if (f.k === 'boom') booms.push({ x: f.x, y: f.y, r: f.r, t: performance.now() });
      if (f.k === 'ko') feed(`<b>${esc(name(f.o))}</b> <span class="muted">knocked out</span> <b>${esc(name(f.v))}</b>`);
      if (f.k === 'goal') { $('.bb-banner').innerHTML = `<span style="color:${TEAM[f.team].col}">GOAL! ${esc(name(f.by).toUpperCase())}</span>`; feed(`⚽ <b style="color:${TEAM[f.team].col}">${esc(name(f.by))}</b> scored`); }
    }
    hud();
    if (msg.phase === 'over' && msg.winner) {
      const ov = $('.hud-overlay');
      if (!ov.classList.contains('hidden')) return;
      const w = msg.winner - 1, mt = myTeam();
      const rows = [...msg.pl].sort((a, b) => b[10] - a[10] || b[11] - a[11]);
      ov.innerHTML = `<div class="hud-card"><h2 style="color:${TEAM[w].col}">${w === mt ? 'VICTORY!' : 'DEFEAT'}</h2><p class="muted">${TEAM[w].name} team wins ${msg.score[w]} – ${msg.score[1 - w]}</p>
        <ul>${rows.map((p) => `<li><em style="color:${TEAM[p[1]].col}">●</em><b>${esc(name(p[0]))}</b><span>${p[10]} goals · ${p[11]} KOs</span><small>${BRAWLERS[p[2]].name}</small></li>`).join('')}</ul>
        ${room.isHost ? '<button class="btn primary bb-again">PLAY AGAIN</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
      ov.classList.remove('hidden');
      const a = ov.querySelector('.bb-again'); if (a) a.onclick = () => room.send({ t: 'bb-again' });
    }
  });
  return () => { off(); cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
}
