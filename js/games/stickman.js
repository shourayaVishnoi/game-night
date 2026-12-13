// Stick Brawl: 2 to 4 stickmen with melee weapons on floating platforms. Hit rivals to lower
// their health. The lower it gets, the further they fly. Knock everyone off the stage, or out,
// and be the last one standing to win the round. The host simulates; players send inputs.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const WW = 1600, WH = 900;
const G = 2300, SPEED = 400, JUMP = 920, JUMP2 = 820, TICK = 33, SEND = 50, BODY_H = 110, BODY_W = 34;
export const WEAPONS = {
  fists: { name: 'Fists', reach: 58, light: [7, 0.07, 0.1, 0.16], heavy: [16, 0.32, 0.12, 0.25], kb: [260, 640], speed: 1.08, col: '#f4f2ff' },
  sword: { name: 'Sword', reach: 100, light: [10, 0.1, 0.1, 0.2], heavy: [22, 0.38, 0.14, 0.28], kb: [300, 760], speed: 1, col: '#00f0ff' },
  bat: { name: 'Bat', reach: 88, light: [9, 0.12, 0.1, 0.22], heavy: [24, 0.42, 0.14, 0.3], kb: [380, 980], speed: 1, col: '#ffb020' },
  spear: { name: 'Spear', reach: 140, light: [8, 0.12, 0.1, 0.24], heavy: [18, 0.4, 0.14, 0.3], kb: [280, 720], speed: 0.98, col: '#b6ff3b' },
  hammer: { name: 'Hammer', reach: 92, light: [13, 0.2, 0.12, 0.32], heavy: [32, 0.6, 0.16, 0.4], kb: [430, 1150], speed: 0.86, col: '#ff2bd6' },
  nunchucks: { name: 'Nunchucks', reach: 74, light: [6, 0.05, 0.08, 0.1], heavy: [15, 0.28, 0.12, 0.22], kb: [210, 620], speed: 1.12, col: '#7b2cff' },
};
export const WEAPON_IDS = Object.keys(WEAPONS);
export const STAGES = {
  rooftop: { name: 'Neon Rooftop', plats: [[300, 650, 1000, 40], [450, 480, 220, 16], [930, 480, 220, 16], [690, 320, 220, 16]] },
  bridge: { name: 'Broken Bridge', plats: [[150, 620, 520, 40], [930, 620, 520, 40], [700, 500, 200, 16], [290, 420, 180, 16], [1130, 420, 180, 16]] },
  tower: { name: 'Sky Tower', plats: [[420, 700, 760, 40], [200, 520, 260, 16], [1140, 520, 260, 16], [650, 450, 300, 16], [710, 250, 180, 16]] },
};
export const STAGE_IDS = Object.keys(STAGES);

export default {
  id: 'stickman',
  name: 'Stick Brawl',
  ready: true,
  minPlayers: 2,
  start({ room, root, settings }) {
    const cleanups = [];
    cleanups.push(runClient(room, root));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

// Lobby icon of a weapon.
export function drawWeaponIcon(cv, id) {
  const c = cv.getContext('2d'), W = WEAPONS[id];
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate(cv.width * 0.2, cv.height * 0.78); c.scale(cv.width / 120, cv.width / 120); c.rotate(-0.6);
  drawWeapon(c, id, W.col, 1);
  c.restore();
}
function drawWeapon(c, id, col, s = 1) {
  c.save(); c.scale(s, s); c.lineCap = 'round'; c.shadowColor = col; c.shadowBlur = 10;
  if (id === 'fists') { c.fillStyle = col; c.beginPath(); c.arc(6, 0, 9, 0, 7); c.fill(); }
  if (id === 'sword') { c.strokeStyle = '#3a3478'; c.lineWidth = 7; c.beginPath(); c.moveTo(-6, 0); c.lineTo(8, 0); c.stroke(); c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(8, -9); c.lineTo(8, 9); c.stroke(); c.lineWidth = 6; c.beginPath(); c.moveTo(10, 0); c.lineTo(88, 0); c.stroke(); }
  if (id === 'bat') { c.strokeStyle = col; c.lineCap = 'round'; c.lineWidth = 6; c.beginPath(); c.moveTo(-6, 0); c.lineTo(30, 0); c.stroke(); c.lineWidth = 13; c.beginPath(); c.moveTo(34, 0); c.lineTo(78, 0); c.stroke(); }
  if (id === 'spear') { c.strokeStyle = '#9a94c9'; c.lineWidth = 4; c.beginPath(); c.moveTo(-30, 0); c.lineTo(110, 0); c.stroke(); c.fillStyle = col; c.beginPath(); c.moveTo(108, -8); c.lineTo(134, 0); c.lineTo(108, 8); c.closePath(); c.fill(); }
  if (id === 'hammer') { c.strokeStyle = '#9a94c9'; c.lineWidth = 5; c.beginPath(); c.moveTo(-6, 0); c.lineTo(70, 0); c.stroke(); c.fillStyle = col; c.fillRect(62, -18, 26, 36); }
  if (id === 'nunchucks') { c.strokeStyle = col; c.lineWidth = 6; c.beginPath(); c.moveTo(-4, 0); c.lineTo(28, 0); c.stroke(); c.strokeStyle = '#9a94c9'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(28, 0); c.quadraticCurveTo(38, 10, 46, 4); c.stroke(); c.strokeStyle = col; c.lineWidth = 6; c.beginPath(); c.moveTo(46, 4); c.lineTo(76, 10); c.stroke(); }
  c.restore();
}

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const stageId = STAGES[settings?.stage] ? settings.stage : 'rooftop';
  const plats = STAGES[stageId].plats;
  const bestOf = settings?.rounds || 3, need = Math.ceil(bestOf / 2);
  const picks = settings?.picks || {};
  const P = {};
  let phase = 'ready', phaseEnd = 0, round = 0, game = 0, fx = [], champion = null, roundWinner = null;

  function spawnAll() {
    const ids = Object.keys(room.players).slice(0, 4);
    const main = plats[0], n = ids.length;
    ids.forEach((id, i) => {
      const w = WEAPON_IDS.includes(picks[id]?.weapon) ? picks[id].weapon : 'sword';
      const x = n === 1 ? main[0] + main[2] / 2 : main[0] + 80 + (i / (n - 1)) * (main[2] - 160);
      P[id] = { id, w, wins: P[id]?.wins || 0, kos: P[id]?.kos || 0, x, y: main[1], vx: 0, vy: 0, face: x < WW / 2 ? 1 : -1, hp: 100, alive: true, ground: true, jumps: 1, st: 'idle', stT: 0, atk: null, hitBy: null, stun: 0, inp: { mx: 0, jump: false, down: false, block: false }, prevJump: false, lastHitBy: null };
    });
  }
  function begin() { for (const k of Object.keys(P)) delete P[k]; round = 0; champion = null; game++; nextRound(); }
  function nextRound() { round++; spawnAll(); phase = 'ready'; phaseEnd = Date.now() + 2200; roundWinner = null; }

  const off = room.onHost((msg, from) => {
    if (msg.t === 'sb-again' && from === room.myId && phase === 'over') return begin();
    if (msg.t === 'left') { if (P[from]) { P[from].alive = false; } return; }
    const p = P[from]; if (!p) return;
    if (msg.t === 'sb-in') p.inp = { mx: Math.max(-1, Math.min(1, +msg.mx || 0)), jump: !!msg.j, down: !!msg.d, block: !!msg.b };
    if (msg.t === 'sb-atk' && phase === 'fight' && p.alive && !p.atk && p.stun <= 0 && p.st !== 'block') {
      const heavy = !!msg.h, W = WEAPONS[p.w], a = heavy ? W.heavy : W.light;
      p.atk = { heavy, t: 0, wind: a[1], act: a[2], rec: a[3], dmg: a[0], kb: W.kb[heavy ? 1 : 0], hit: new Set() };
      setState(p, heavy ? 'heavy' : 'light');
    }
  });
  function setState(p, s) { if (p.st !== s) { p.st = s; p.stT = 0; } }
  const onPlat = (p) => plats.find(([x, y, w]) => p.x > x - 6 && p.x < x + w + 6 && Math.abs(p.y - y) < 2);

  let last = Date.now();
  const sim = setInterval(() => {
    const now = Date.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (phase === 'ready' && now >= phaseEnd) phase = 'fight';
    if (phase === 'roundover' && now >= phaseEnd) { if (champion) phase = 'over'; else nextRound(); }
    for (const p of Object.values(P)) {
      if (!room.players[p.id]) { p.alive = false; continue; }
      p.stT += dt;
      if (!p.alive) continue;
      const W = WEAPONS[p.w], inp = phase === 'fight' ? p.inp : { mx: 0 };
      p.stun = Math.max(0, p.stun - dt);
      const busy = p.stun > 0;
      // horizontal
      const blocking = phase === 'fight' && inp.block && !p.atk && !busy && p.ground;
      const target = busy ? p.vx : (blocking ? 0 : inp.mx * SPEED * W.speed * (p.atk ? 0.35 : 1));
      const accel = p.ground ? 14 : 6;
      p.vx += (target - p.vx) * Math.min(1, accel * dt);
      if (!busy && inp.mx && !p.atk) p.face = inp.mx > 0 ? 1 : -1;
      // jump
      if (phase === 'fight' && inp.jump && !p.prevJump && !busy) {
        if (p.ground) { p.vy = -JUMP; p.ground = false; p.jumps = 1; fx.push({ k: 'dust', x: p.x, y: p.y }); }
        else if (p.jumps > 0) { p.vy = -JUMP2; p.jumps--; fx.push({ k: 'dust', x: p.x, y: p.y + 10 }); }
      }
      p.prevJump = !!inp.jump;
      // drop through thin platforms
      const standing = p.ground && onPlat(p);
      if (phase === 'fight' && inp.down && standing && standing[3] < 30 && !busy) { p.y += 4; p.ground = false; }
      // gravity and landing (platforms are solid from above only)
      const oldY = p.y;
      p.vy = Math.min(1600, p.vy + G * dt);
      p.x += p.vx * dt; p.y += p.vy * dt;
      p.ground = false;
      if (p.vy >= 0) for (const [x, y, w] of plats) {
        if (p.x > x - 6 && p.x < x + w + 6 && oldY <= y + 1 && p.y >= y) { p.y = y; p.vy = 0; p.ground = true; p.jumps = 1; break; }
      }
      // attacks
      if (p.atk) {
        const a = p.atk; a.t += dt;
        if (a.t >= a.wind && a.t < a.wind + a.act) {
          for (const v of Object.values(P)) {
            if (v === p || !v.alive || a.hit.has(v.id)) continue;
            const dx = (v.x - p.x) * p.face, dy = (v.y - BODY_H / 2) - (p.y - BODY_H / 2);
            if (dx > -10 && dx < W.reach + BODY_W && Math.abs(dy) < BODY_H * 0.75) {
              a.hit.add(v.id);
              hit(v, p, a);
            }
          }
        }
        if (a.t >= a.wind + a.act + a.rec) { p.atk = null; }
      }
      // state for animation
      if (!p.atk) {
        if (busy) setState(p, 'hurt');
        else if (blocking) setState(p, 'block');
        else if (!p.ground) setState(p, 'air');
        else if (Math.abs(p.vx) > 40) setState(p, 'run');
        else setState(p, 'idle');
      }
      // ring out
      if (p.y > WH + 250 || p.x < -350 || p.x > WW + 350 || p.y < -700) ko(p, 'ring');
    }
    if (phase === 'fight') {
      const alive = Object.values(P).filter((p) => p.alive);
      if (alive.length <= 1) {
        roundWinner = alive[0] ? alive[0].id : null;
        if (alive[0]) { alive[0].wins++; if (alive[0].wins >= need) champion = alive[0].id; }
        if (!champion && round >= bestOf) { const best = Object.values(P).sort((a, b) => b.wins - a.wins)[0]; champion = best ? best.id : null; }
        phase = 'roundover'; phaseEnd = now + 3000;
      }
    }
  }, TICK);

  function hit(v, p, a) {
    const facingAttacker = (p.x - v.x) * v.face > 0;
    const blocked = v.st === 'block' && facingAttacker;
    let dmg = a.dmg, kb = a.kb * (0.55 + (100 - v.hp) / 80);
    if (blocked) { if (a.heavy) { dmg *= 0.5; kb *= 0.5; } else { dmg *= 0.15; kb *= 0.25; } }
    v.hp = Math.max(0, v.hp - dmg);
    v.vx = p.face * kb; v.vy = -kb * (a.heavy ? 0.65 : 0.45) - 120; v.ground = false;
    v.stun = blocked && !a.heavy ? 0.08 : 0.18 + kb / 3000;
    v.lastHitBy = p.id; v.lastHitAt = Date.now();
    if (!blocked || a.heavy) v.atk = null;
    fx.push({ k: blocked ? 'block' : a.heavy ? 'heavy' : 'hit', x: v.x - p.face * 10, y: v.y - BODY_H * 0.6, v: Math.round(dmg) });
    if (v.hp <= 0) ko(v, 'hp');
  }
  function ko(v, how) {
    if (!v.alive) return;
    v.alive = false; v.st = 'dead'; v.stT = 0;
    const by = v.lastHitBy && Date.now() - (v.lastHitAt || 0) < 6000 ? v.lastHitBy : null;
    if (by && P[by]) P[by].kos++;
    fx.push({ k: 'ko', v: v.id, by, how, x: Math.max(30, Math.min(WW - 30, v.x)), y: Math.max(30, Math.min(WH - 30, v.y)) });
  }

  const relay = setInterval(() => {
    room.broadcast({
      t: 'sb-state', game, phase, round, bestOf, stage: stageId, champion, roundWinner, left: Math.max(0, phaseEnd - Date.now()),
      pl: Object.values(P).map((p) => [p.id, Math.round(p.x), Math.round(p.y), p.face, Math.round(p.hp), p.alive ? 1 : 0, p.st, Math.round(p.stT * 1000), p.w, p.wins, p.kos, p.atk ? +(p.atk.t / (p.atk.wind + p.atk.act + p.atk.rec)).toFixed(2) : 0, p.atk ? +(p.atk.wind / (p.atk.wind + p.atk.act + p.atk.rec)).toFixed(2) : 0, Math.round(p.vx), Math.round(p.vy)]),
      fx: fx.splice(0),
    });
  }, SEND);
  begin();
  return () => { clearInterval(sim); clearInterval(relay); off(); };
}

/* ============================ CLIENT ============================ */
const VW = 1200, VH = 675, SC = VW / WW;
function runClient(room, root) {
  root.innerHTML = `
  <div class="sb">
    <div class="arena-wrap sb-wrap">
      <canvas width="${VW}" height="${VH}"></canvas>
      <div class="sb-bars"></div>
      <div class="hud-center sb-banner"></div>
      <div class="hud-feed sb-feed"></div>
      <div class="hud-overlay hidden"></div>
    </div>
    <p class="muted hud-help">A / D or ← → move · W, ↑ or Space jump (press again in the air to double jump) · S or ↓ drops through thin platforms · J or left click light attack · K or right click heavy attack (breaks blocks) · L or Shift block. The lower your health, the further hits send you flying.</p>
  </div>`;
  const $ = (q) => root.querySelector(q);
  const canvas = $('canvas'), c = canvas.getContext('2d');
  let st = null, prev = null, recvAt = 0, keys = {}, raf = 0, lastSend = 0, shake = 0;
  const sparks = [], floaters = [];
  const name = (id) => (room.players[id] ? room.players[id].name : 'Player');
  const colorOf = (id) => (room.players[id] ? room.players[id].color : '#9a94c9');
  const typing = (e) => /INPUT|TEXTAREA/.test(e.target.tagName);
  const kd = (e) => {
    if (typing(e)) return;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!keys[e.code]) {
      if (e.code === 'KeyJ') room.send({ t: 'sb-atk', h: false });
      if (e.code === 'KeyK') room.send({ t: 'sb-atk', h: true });
    }
    keys[e.code] = true; sendIn();
  };
  const ku = (e) => { keys[e.code] = false; sendIn(); };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());
  canvas.addEventListener('mousedown', (e) => room.send({ t: 'sb-atk', h: e.button === 2 }));
  function sendIn() {
    lastSend = performance.now();
    room.send({ t: 'sb-in', mx: (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), j: !!(keys.KeyW || keys.ArrowUp || keys.Space), d: !!(keys.KeyS || keys.ArrowDown), b: !!(keys.KeyL || keys.ShiftLeft || keys.ShiftRight) });
  }

  function pose(st0, t, prog, wind, vx, vy) {
    // returns joint angles (radians, 0 = straight down) for: upper arm/forearm front & back, thigh/shin front & back, torso lean
    const P = { lean: 0, af: [0.3, 0.6], ab: [-0.3, 0.5], lf: [0.1, 0], lb: [-0.1, 0], wpn: 0.6 };
    const s = t / 1000;
    if (st0 === 'idle') { const b = Math.sin(s * 3) * 0.05; P.af = [0.35 + b, 1.2]; P.ab = [-0.2 - b, 1.0]; P.wpn = 1.1; }
    if (st0 === 'run') { const r = Math.sin(s * 14); P.lean = 0.18; P.lf = [r * 0.8, 0.2 + Math.max(0, -r) * 1.2]; P.lb = [-r * 0.8, 0.2 + Math.max(0, r) * 1.2]; P.af = [0.6 - r * 0.6, 1.3]; P.ab = [-0.4 + r * 0.6, 1.1]; P.wpn = 1.2; }
    if (st0 === 'air') { P.lf = [0.7, 1.2]; P.lb = [-0.2, 0.9]; P.af = [vy < 0 ? 2.2 : 1.2, 0.4]; P.ab = [vy < 0 ? -1.8 : -1.0, 0.4]; P.wpn = 0.9; }
    if (st0 === 'block') { P.lean = -0.1; P.lf = [0.35, 0.3]; P.lb = [-0.35, 0.3]; P.af = [1.6, 1.9]; P.ab = [1.3, 2.0]; P.wpn = -0.2; }
    if (st0 === 'hurt') { P.lean = -0.35; P.af = [-0.6, 0.3]; P.ab = [-1.2, 0.4]; P.lf = [0.5, 0.5]; P.lb = [-0.1, 0.6]; P.wpn = 0.2; }
    if (st0 === 'light' || st0 === 'heavy') {
      const heavy = st0 === 'heavy';
      const wu = prog < wind ? prog / wind : 1, sw = prog < wind ? 0 : Math.min(1, (prog - wind) / Math.max(0.05, 1 - wind) * 2.2);
      P.lean = (heavy ? -0.25 : -0.1) * wu * (1 - sw) + 0.25 * sw;
      const back = heavy ? 3.4 : 2.4, front = heavy ? 0.9 : 1.6;
      const ang = back * wu * (1 - sw) + (sw ? back - (back - front) * sw : 0);
      P.af = [ang, 0.2]; P.ab = [-0.5, 0.8]; P.lf = [0.55, 0.15]; P.lb = [-0.5, 0.2]; P.wpn = 0.6;
    }
    return P;
  }
  function drawStick(p, x, y, now) {
    const [id, , , face, hp, alive, st0, stT, w, , , prog, wind, vx, vy] = p;
    const col = colorOf(id), t = stT + (Date.now() - recvAt);
    c.save(); c.translate(x * SC, y * SC); c.scale(face * SC, SC);
    if (!alive) { c.globalAlpha = Math.max(0, 1 - t / 600); c.rotate(-1.2 * Math.min(1, t / 300)); }
    const P = pose(st0, t, prog, wind, vx, vy);
    c.strokeStyle = col; c.fillStyle = col; c.lineCap = 'round'; c.lineJoin = 'round'; c.lineWidth = 7; c.shadowColor = col; c.shadowBlur = 12;
    const hip = [0, -52], torsoL = 42;
    const neck = [hip[0] + Math.sin(P.lean) * torsoL, hip[1] - Math.cos(P.lean) * torsoL];
    const leg = (o, [a1, a2]) => { const k = [o[0] + Math.sin(a1) * 27, o[1] + Math.cos(a1) * 27]; const e = [k[0] + Math.sin(a1 - a2) * 27, k[1] + Math.cos(a1 - a2) * 27]; return [k, e]; };
    const arm = (o, [a1, a2]) => { const k = [o[0] + Math.sin(a1) * 22, o[1] + Math.cos(a1) * 22]; const e = [k[0] + Math.sin(a1 + a2) * 20, k[1] + Math.cos(a1 + a2) * 20]; return [k, e]; };
    const seg = (pts) => { c.beginPath(); c.moveTo(...pts[0]); for (const q of pts.slice(1)) c.lineTo(...q); c.stroke(); };
    // back limbs (darker)
    c.globalAlpha *= 0.75;
    const lb = leg(hip, P.lb); seg([hip, ...lb]);
    const shoulder = [neck[0] - Math.sin(P.lean) * 4, neck[1] + 6];
    const ab = arm(shoulder, P.ab); seg([shoulder, ...ab]);
    c.globalAlpha /= 0.75;
    seg([hip, neck]);
    const lf = leg(hip, P.lf); seg([hip, ...lf]);
    c.beginPath(); c.arc(neck[0] + Math.sin(P.lean) * 14, neck[1] - 14, 13, 0, 7); c.stroke();
    const af = arm(shoulder, P.af); seg([shoulder, ...af]);
    // weapon in front hand, pointing along the forearm
    const [k, h] = af, ang = Math.atan2(h[1] - k[1], h[0] - k[0]) + P.wpn - 0.6;
    c.save(); c.translate(...h); c.rotate(ang);
    drawWeapon(c, w, WEAPONS[w].col, 0.9);
    c.restore();
    c.restore();
    if (alive) {
      c.font = '700 13px "Chakra Petch", sans-serif'; c.textAlign = 'center'; c.fillStyle = col;
      c.fillText(name(id), x * SC, (y - 150) * SC);
    }
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (performance.now() - lastSend > 120) sendIn();
    c.save();
    if (shake > 0) { c.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.85; if (shake < 0.5) shake = 0; }
    const g = c.createLinearGradient(0, 0, 0, VH);
    g.addColorStop(0, '#0a0826'); g.addColorStop(1, '#250c3f'); c.fillStyle = g; c.fillRect(-20, -20, VW + 40, VH + 40);
    // skyline
    c.fillStyle = '#140f35';
    for (let i = 0; i < 24; i++) { const w = 40 + ((i * 37) % 50), h = 120 + ((i * 89) % 240); c.fillRect(i * 52 - 10, VH - h, w, h); }
    c.fillStyle = '#ff2bd622'; for (let i = 0; i < 24; i++) { const h = 120 + ((i * 89) % 240); for (let k = 0; k < 6; k++) if ((i + k) % 3 === 0) c.fillRect(i * 52 + 4, VH - h + 14 + k * 26, 6, 8); }
    if (st) {
      for (const [x, y, w, h] of STAGES[st.stage].plats) {
        c.fillStyle = h > 30 ? '#2a2560' : '#1f1a4c'; c.fillRect(x * SC, y * SC, w * SC, h * SC);
        c.strokeStyle = '#00f0ff'; c.lineWidth = 3; c.shadowColor = '#00f0ff'; c.shadowBlur = 12;
        c.beginPath(); c.moveTo(x * SC, y * SC); c.lineTo((x + w) * SC, y * SC); c.stroke(); c.shadowBlur = 0;
      }
      const t = Math.min(1, (Date.now() - recvAt) / SEND);
      for (const p of st.pl) {
        const o = prev && prev.pl.find((q) => q[0] === p[0]);
        const x = o ? o[1] + (p[1] - o[1]) * t : p[1], y = o ? o[2] + (p[2] - o[2]) * t : p[2];
        if (p[5] || p[7] < 700) drawStick(p, x, y, now);
      }
    }
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.life -= 1 / 60; if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.x += s.vx / 60; s.y += s.vy / 60; s.vy += 900 / 60;
      c.fillStyle = s.col; c.globalAlpha = s.life * 2; c.fillRect(s.x * SC, s.y * SC, 4, 4); c.globalAlpha = 1;
    }
    c.font = '900 18px Orbitron, sans-serif'; c.textAlign = 'center';
    for (let i = floaters.length - 1; i >= 0; i--) {
      const f = floaters[i], tt = (performance.now() - f.t) / 700; if (tt > 1) { floaters.splice(i, 1); continue; }
      c.fillStyle = f.col; c.globalAlpha = 1 - tt; c.fillText(f.v, f.x * SC, (f.y - tt * 40) * SC); c.globalAlpha = 1;
    }
    c.restore();
  }
  raf = requestAnimationFrame(frame);

  function hud() {
    $('.sb-bars').innerHTML = st.pl.map((p) => {
      const [id, , , , hp, alive, , , w, wins] = p;
      return `<div class="sb-bar ${alive ? '' : 'out'}" style="--c:${colorOf(id)}"><b>${esc(name(id))}</b><span>${WEAPONS[w].name} · ${'★'.repeat(wins)}${'☆'.repeat(Math.max(0, Math.ceil(st.bestOf / 2) - wins))}</span><div><i style="width:${hp}%"></i></div><em>${alive ? Math.round(hp) : 'OUT'}</em></div>`;
    }).join('');
    const ban = $('.sb-banner');
    if (st.phase === 'ready') ban.textContent = st.left > 900 ? `ROUND ${st.round}` : 'FIGHT!';
    else if (st.phase === 'roundover') ban.textContent = st.roundWinner ? `${name(st.roundWinner).toUpperCase()} WINS ROUND ${st.round}` : 'DOUBLE KO!';
    else ban.textContent = '';
  }
  function feed(html) { const el = document.createElement('div'); el.innerHTML = html; $('.sb-feed').prepend(el); while ($('.sb-feed').children.length > 4) $('.sb-feed').lastChild.remove(); setTimeout(() => el.remove(), 5000); }
  const off = room.on((msg) => {
    if (msg.t !== 'sb-state') return;
    if (st && st.game !== msg.game) $('.hud-overlay').classList.add('hidden');
    prev = st && st.game === msg.game ? st : null; st = msg; recvAt = Date.now();
    for (const f of msg.fx) {
      const col = f.k === 'block' ? '#00f0ff' : f.k === 'heavy' ? '#ffb020' : '#ff2bd6';
      if (f.k === 'hit' || f.k === 'heavy' || f.k === 'block') {
        for (let i = 0; i < (f.k === 'heavy' ? 16 : 8); i++) sparks.push({ x: f.x, y: f.y, vx: (Math.random() - 0.5) * 700, vy: -Math.random() * 500, life: 0.4, col });
        floaters.push({ x: f.x, y: f.y - 20, v: f.k === 'block' ? 'BLOCK' : f.v, col: f.k === 'block' ? '#00f0ff' : '#fff', t: performance.now() });
        shake = Math.max(shake, f.k === 'heavy' ? 12 : 5);
      }
      if (f.k === 'ko') {
        shake = 16;
        for (let i = 0; i < 26; i++) sparks.push({ x: f.x, y: f.y, vx: (Math.random() - 0.5) * 1200, vy: (Math.random() - 0.8) * 900, life: 0.6, col: colorOf(f.v) });
        feed(f.by ? `<b style="color:${colorOf(f.by)}">${esc(name(f.by))}</b> <span class="muted">${f.how === 'ring' ? 'knocked out of the ring' : 'KO'}</span> <b style="color:${colorOf(f.v)}">${esc(name(f.v))}</b>` : `<b style="color:${colorOf(f.v)}">${esc(name(f.v))}</b> <span class="muted">fell off</span>`);
      }
      if (f.k === 'dust') for (let i = 0; i < 5; i++) sparks.push({ x: f.x, y: f.y, vx: (Math.random() - 0.5) * 300, vy: -Math.random() * 100, life: 0.25, col: '#9a94c9' });
    }
    hud();
    if (msg.phase === 'over') {
      const ov = $('.hud-overlay'); if (!ov.classList.contains('hidden')) return;
      const rows = [...msg.pl].sort((a, b) => b[9] - a[9] || b[10] - a[10]);
      ov.innerHTML = `<div class="hud-card"><h2>${msg.champion === room.myId ? 'YOU WIN!' : msg.champion ? esc(name(msg.champion).toUpperCase()) + ' WINS' : 'DRAW'}</h2><p class="muted">Last one standing, best of ${msg.bestOf}</p>
        <ul>${rows.map((p, i) => `<li><em>${i + 1}.</em><b style="color:${colorOf(p[0])}">${esc(name(p[0]))}</b><span>${p[9]} rounds · ${p[10]} KOs</span><small>${WEAPONS[p[8]].name}</small></li>`).join('')}</ul>
        ${room.isHost ? '<button class="btn primary sb-again">REMATCH</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
      ov.classList.remove('hidden');
      const a = ov.querySelector('.sb-again'); if (a) a.onclick = () => room.send({ t: 'sb-again' });
    }
  });
  return () => { off(); cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
}
