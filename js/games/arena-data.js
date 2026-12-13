// Blast Arena data and shared physics: maps, weapons, movement, grenades and hit tests.
// Pure functions with no DOM or three.js, so the host, every client and unit tests share them.
// World units are metres: x and z are the floor plane, y is up.

export const PHYS = { R: 0.35, H: 1.75, HC: 1.2, EYE: 1.6, EYEC: 1.08, SPEED: 7.2, CROUCH: 3.4, JUMP: 8.2, G: 22, STEP: 0.55, AIR: 0.35 };
export const HP = 100;
export const RESPAWN_MS = 3000;

/* ------------------------------ weapons ------------------------------ */
// Gun shapes are lists of boxes [x, y, length, height, depth, part] in centimetres,
// x pointing forward from the grip. They draw both the lobby icons and the 3D models.
// Parts: b = body, d = dark, a = accent glow.
export const WEAPONS = {
  ar: { name: 'Pulse Rifle', kind: 'Assault rifle', slot: 1, dmg: 24, head: 1.6, rate: 0.1, auto: true, mag: 30, reload: 1.9, spread: 0.012, move: 0.03, range: 60, falloff: 0.6, kick: 0.012, zoom: 1.45, color: '#00f0ff',
    shape: [[0, 1, 40, 9, 5, 'b'], [40, 5, 22, 3, 2, 'd'], [26, 2, 18, 6, 5.4, 'd'], [14, -16, 6, 17, 3, 'd'], [2, -11, 6, 12, 3.5, 'd'], [-22, 0, 22, 8, 4, 'd'], [10, 10, 14, 3, 2, 'd'], [0, 6, 40, 1.2, 5.4, 'a']] },
  smg: { name: 'Viper', kind: 'SMG', slot: 1, dmg: 17, head: 1.5, rate: 0.065, auto: true, mag: 36, reload: 1.6, spread: 0.028, move: 0.015, range: 24, falloff: 0.55, kick: 0.008, zoom: 1.25, speed: 1.08, color: '#b6ff3b',
    shape: [[0, 2, 32, 8, 4, 'b'], [32, 5, 10, 3, 2, 'd'], [12, -14, 5, 16, 3, 'd'], [2, -10, 6, 12, 3.5, 'd'], [-12, 3, 12, 4, 2, 'd'], [4, 7, 24, 1.2, 4.4, 'a']] },
  shotgun: { name: 'Scatter', kind: 'Shotgun', slot: 1, dmg: 11, pellets: 10, head: 1.3, rate: 0.85, auto: false, mag: 6, reload: 2.3, spread: 0.075, move: 0.02, range: 12, falloff: 0.35, kick: 0.055, zoom: 1.15, color: '#ffb020',
    shape: [[10, 6, 50, 5, 4, 'b'], [24, 0, 20, 6, 5, 'd'], [0, 2, 18, 10, 5, 'b'], [-4, -8, 7, 12, 4, 'd'], [-26, -2, 24, 9, 4.5, 'd'], [12, 10, 44, 1.2, 4.4, 'a']] },
  sniper: { name: 'Longshot', kind: 'Sniper', slot: 1, dmg: 90, head: 2, rate: 1.25, auto: false, mag: 5, reload: 2.6, spread: 0.09, ads: 0.0004, move: 0.06, range: 300, falloff: 1, kick: 0.08, zoom: 4, scope: true, speed: 0.92, color: '#ff2bd6',
    shape: [[0, 1, 40, 8, 4.5, 'b'], [40, 4, 40, 3, 2, 'd'], [8, 12, 26, 5, 5, 'd'], [32, 12, 2, 5, 5.4, 'a'], [12, -10, 6, 11, 3, 'd'], [2, -10, 6, 12, 3.5, 'd'], [-26, -2, 26, 10, 4, 'd'], [0, 6, 40, 1.2, 5, 'a']] },
  lmg: { name: 'Hailstorm', kind: 'Machine gun', slot: 1, dmg: 20, head: 1.5, rate: 0.085, auto: true, mag: 80, reload: 3.4, spread: 0.03, move: 0.05, range: 50, falloff: 0.6, kick: 0.01, zoom: 1.3, speed: 0.85, color: '#7b2cff',
    shape: [[0, 0, 44, 12, 6, 'b'], [44, 5, 28, 4, 3, 'd'], [10, -14, 14, 14, 8, 'd'], [2, -11, 6, 12, 4, 'd'], [-20, -1, 20, 10, 5, 'd'], [16, 12, 12, 3, 2, 'd'], [0, 8, 44, 1.4, 6.4, 'a']] },
  pistol: { name: 'Spark', kind: 'Pistol', slot: 2, dmg: 28, head: 1.8, rate: 0.17, auto: false, mag: 12, reload: 1.3, spread: 0.012, move: 0.01, range: 40, falloff: 0.6, kick: 0.02, zoom: 1.2, speed: 1.1, color: '#00f0ff',
    shape: [[0, 6, 22, 5, 3, 'b'], [2, 2, 18, 4, 3, 'd'], [2, -9, 6, 12, 3, 'd'], [4, 9, 14, 1, 3.4, 'a']] },
  revolver: { name: 'Hand Cannon', kind: 'Revolver', slot: 2, dmg: 55, head: 1.8, rate: 0.55, auto: false, mag: 6, reload: 2.2, spread: 0.008, move: 0.02, range: 60, falloff: 0.7, kick: 0.06, zoom: 1.25, speed: 1.05, color: '#ffb020',
    shape: [[8, 6, 22, 4, 3, 'b'], [1, 2, 9, 8, 5, 'd'], [-2, -9, 7, 12, 3, 'd'], [10, 9, 18, 1, 3.4, 'a']] },
  mpistol: { name: 'Buzz', kind: 'Machine pistol', slot: 2, dmg: 14, head: 1.5, rate: 0.06, auto: true, mag: 20, reload: 1.3, spread: 0.035, move: 0.01, range: 20, falloff: 0.5, kick: 0.007, zoom: 1.15, speed: 1.1, color: '#b6ff3b',
    shape: [[0, 6, 18, 5, 3, 'b'], [0, 1, 16, 5, 3, 'd'], [4, -9, 6, 12, 3, 'd'], [4.5, -19, 5, 10, 2.5, 'd'], [2, 9, 14, 1, 3.4, 'a']] },
};
export const PRIMARIES = ['ar', 'smg', 'shotgun', 'sniper', 'lmg'];
export const SECONDARIES = ['pistol', 'revolver', 'mpistol'];

// Throwables. Frag bounces and goes off after its fuse, sticky sticks to the first
// thing it touches, impact explodes on contact.
export const THROWABLES = {
  frag: { name: 'Frag Grenade', count: 2, fuse: 2.2, radius: 5, dmg: 115, speed: 17, color: '#b6ff3b', shape: [[-4, -4, 8, 8, 8, 'b'], [-1.5, 4, 3, 3, 3, 'd'], [2, 3, 4, 1, 1, 'a'], [-4.2, -1, 8.4, 1.5, 8.4, 'a']] },
  sticky: { name: 'Sticky Bomb', count: 1, fuse: 1.1, maxFuse: 4, radius: 6.5, dmg: 160, speed: 14, stick: true, color: '#ff2bd6', shape: [[-6, -3, 12, 6, 8, 'b'], [-6.2, -1, 12.4, 1.5, 8.4, 'a'], [-1, 3, 2, 1.5, 2, 'a']] },
  impact: { name: 'Impact Grenade', count: 2, fuse: 0, maxFuse: 4, radius: 4, dmg: 95, speed: 19, impact: true, color: '#ffb020', shape: [[-3, -5, 6, 10, 6, 'b'], [-3.2, -1, 6.4, 2, 6.4, 'a'], [-1, 5, 2, 2, 2, 'd']] },
};
export const THROW_IDS = Object.keys(THROWABLES);

export const DEFAULT_LOADOUT = { primary: 'ar', secondary: 'pistol', throwable: 'frag' };
export function loadoutOf(pick) {
  const p = pick || {};
  return {
    primary: PRIMARIES.includes(p.primary) ? p.primary : DEFAULT_LOADOUT.primary,
    secondary: SECONDARIES.includes(p.secondary) ? p.secondary : DEFAULT_LOADOUT.secondary,
    throwable: THROW_IDS.includes(p.throwable) ? p.throwable : DEFAULT_LOADOUT.throwable,
  };
}
export const dmgAt = (w, dist) => (dist <= w.range ? w.dmg : w.dmg * w.falloff);
// The most damage one shot may report against one target (host-side sanity check).
export const maxShotDmg = (w) => w.dmg * (w.pellets || 1) * w.head + 0.5;

/* ------------------------------- maps -------------------------------- */
const box = (cx, cz, w, d, h, y = 0, c = 'violet') => ({ x0: cx - w / 2, x1: cx + w / 2, y0: y, y1: y + h, z0: cz - d / 2, z1: cz + d / 2, c });
// Steps climbing towards a platform edge. axis 'x' or 'z', edge = platform edge coordinate,
// sign = which way the steps run away from the platform, at = centre on the other axis.
function stairs(axis, edge, sign, at, width, height, c, stepH = 0.5, stepD = 0.75) {
  const n = Math.ceil(height / stepH), out = [];
  for (let i = 0; i < n; i++) {
    const h = height - i * stepH; if (h <= 0) break;
    const mid = edge + sign * (i + 0.5) * stepD;
    out.push(axis === 'x' ? box(mid, at, stepD, width, h, 0, c) : box(at, mid, width, stepD, h, 0, c));
  }
  return out;
}
function perimeter(W, D, H = 7, c = 'cyan') {
  const t = 2;
  return [box(0, -D / 2 - t / 2, W + 2 * t, t, H, 0, c), box(0, D / 2 + t / 2, W + 2 * t, t, H, 0, c),
    box(-W / 2 - t / 2, 0, t, D, H, 0, c), box(W / 2 + t / 2, 0, t, D, H, 0, c)];
}
// Mirror a list of boxes into all four quadrants.
const quad = (f) => [1, -1].flatMap((sx) => [1, -1].flatMap((sz) => f(sx, sz)));

function neonYard() {
  const W = 60, D = 60, b = [...perimeter(W, D, 7, 'cyan')];
  b.push(box(0, 0, 10, 10, 3, 0, 'violet'));
  b.push(...stairs('x', 5, 1, 0, 3, 3, 'violet'), ...stairs('x', -5, -1, 0, 3, 3, 'violet'));
  b.push(box(0, 0, 2, 2, 1.1, 3, 'magenta'));
  b.push(...quad((sx, sz) => [
    box(16 * sx, 10 * sz, 1, 8, 3, 0, 'cyan'), box(10 * sx, 16 * sz, 8, 1, 3, 0, 'cyan'),
    box(22 * sx, 22 * sz, 3, 3, 2.5, 0, 'amber'), box(21.6 * sx, 22.4 * sz, 1.6, 1.6, 1.4, 2.5, 'amber'),
    box(8 * sx, 20 * sz, 2, 2, 1.2, 0, 'lime'),
  ]));
  b.push(box(25, 0, 2, 6, 2, 0, 'magenta'), box(-25, 0, 2, 6, 2, 0, 'magenta'), box(0, 25, 6, 2, 2, 0, 'magenta'), box(0, -25, 6, 2, 2, 0, 'magenta'));
  b.push(box(18, -2, 1.4, 1.4, 1.2, 0, 'lime'), box(-18, 2, 1.4, 1.4, 1.2, 0, 'lime'));
  return { W, D, boxes: b };
}

function containerDocks() {
  const W = 84, D = 44, b = [...perimeter(W, D, 8, 'amber')];
  const cont = (x, z, rot, y = 0, c = 'amber') => box(x, z, rot ? 2.6 : 12, rot ? 12 : 2.6, 2.8, y, c);
  b.push(cont(-30, -9, 0), cont(-14, -9, 0, 0, 'magenta'), cont(2, -9, 0), cont(18, -9, 0, 0, 'cyan'));
  b.push(cont(-22, 9, 0, 0, 'cyan'), cont(-6, 9, 0), cont(10, 9, 0, 0, 'magenta'), cont(26, 9, 0));
  b.push(cont(-30, -9, 0, 2.8, 'magenta'), cont(26, 9, 0, 2.8, 'cyan'));
  b.push(...stairs('z', -7.7, 1, -14, 3, 2.8, 'violet'), ...stairs('z', 7.7, -1, -6, 3, 2.8, 'violet'));
  b.push(cont(-38, 0, 1, 0, 'violet'), cont(38, 0, 1, 0, 'violet'));
  b.push(box(-30, 0, 2, 2, 1.2, 0, 'lime'), box(30, 0, 2, 2, 1.2, 0, 'lime'), box(-6, 0, 1.5, 1.5, 1.2, 0, 'lime'), box(6, 0, 1.5, 1.5, 1.2, 0, 'lime'), box(0, 0, 3, 1, 1.4, 0, 'cyan'));
  b.push(box(-30, 18, 6, 3, 2.2, 0, 'magenta'), box(30, -18, 6, 3, 2.2, 0, 'magenta'), box(0, 18.5, 4, 2, 1.2, 0, 'lime'), box(0, -18.5, 4, 2, 1.2, 0, 'lime'));
  return { W, D, boxes: b };
}

function skyTemple() {
  const W = 56, D = 56, b = [...perimeter(W, D, 9, 'magenta')];
  b.push(box(0, 0, 14, 14, 0.5, 0, 'violet'), box(0, 0, 10, 10, 0.5, 0.5, 'violet'));
  b.push(...quad((sx, sz) => [box(3.5 * sx, 3.5 * sz, 1.5, 1.5, 5, 1, 'magenta')]));
  b.push(...quad((sx, sz) => [
    box(20 * sx, 20 * sz, 8, 8, 4, 0, 'cyan'),
    ...stairs('x', 20 * sx - 4 * sx, -sx, 20 * sz, 3, 4, 'cyan'),
    box(20 * sx - 3 * sx, 20 * sz - 3.5 * sz, 2, 1, 1.2, 4, 'cyan'),
  ]));
  b.push(box(10, 0, 2, 2, 6, 0, 'amber'), box(-10, 0, 2, 2, 6, 0, 'amber'), box(0, 10, 2, 2, 6, 0, 'amber'), box(0, -10, 2, 2, 6, 0, 'amber'));
  b.push(box(22, 0, 1, 10, 1.4, 0, 'lime'), box(-22, 0, 1, 10, 1.4, 0, 'lime'), box(0, 22, 10, 1, 1.4, 0, 'lime'), box(0, -22, 10, 1, 1.4, 0, 'lime'));
  return { W, D, boxes: b };
}

function boxFight() {
  const W = 36, D = 36, b = [...perimeter(W, D, 6, 'lime')];
  const cols = ['cyan', 'magenta', 'amber', 'violet'];
  [-12, -6, 0, 6, 12].forEach((x, i) => [-12, -6, 0, 6, 12].forEach((z, j) => {
    if (!x && (!z || z === 6)) return;
    if ((i + j) % 2) b.push(box(x, z, 2, 2, 1.2, 0, cols[(i + j) % 4]));
    else b.push(box(x, z, i % 2 ? 1 : 3, i % 2 ? 3 : 1, 2.4, 0, cols[(i * 3 + j) % 4]));
  }));
  b.push(box(0, 0, 3, 3, 3, 0, 'lime'), ...stairs('z', 1.5, 1, 0, 2, 3, 'lime'));
  return { W, D, boxes: b };
}

export const MAPS = [
  { id: 'yard', name: 'Neon Yard', blurb: 'Open yard with a central tower. All-rounder.', accent: '#00f0ff', sky: '#0d0a2e', build: neonYard },
  { id: 'docks', name: 'Container Docks', blurb: 'Long lanes between stacked containers. Snipers welcome.', accent: '#ffb020', sky: '#1a0d26', build: containerDocks },
  { id: 'temple', name: 'Sky Temple', blurb: 'Four towers and a raised altar. Fight for height.', accent: '#ff2bd6', sky: '#170a2a', build: skyTemple },
  { id: 'boxfight', name: 'Box Fight', blurb: 'Small and packed with cover. Fast, close fights.', accent: '#b6ff3b', sky: '#081a1a', build: boxFight },
];
const cache = {};
export function mapById(id) {
  const m = MAPS.find((x) => x.id === id) || MAPS[0];
  if (!cache[m.id]) { const built = m.build(); cache[m.id] = { ...m, ...built, spawns: spawnPoints(built) }; }
  return cache[m.id];
}

/* ------------------------------ physics ------------------------------ */
const overlap = (b, x, y, z, r, h) => x + r > b.x0 && x - r < b.x1 && z + r > b.z0 && z - r < b.z1 && y + h > b.y0 && y < b.y1;
export const freeAt = (boxes, x, y, z, r, h) => !boxes.some((b) => overlap(b, x, y, z, r, h));

function spawnPoints({ W, D, boxes }) {
  const pts = [];
  for (let x = -W / 2 + 3; x <= W / 2 - 3; x += 3) for (let z = -D / 2 + 3; z <= D / 2 - 3; z += 3)
    if (freeAt(boxes, x, 0, z, 1.2, 2)) pts.push([x, 0, z]);
  return pts;
}
// Spawn far from everyone else (pos: list of [x, y, z]).
export function pickSpawn(map, others) {
  let best = map.spawns[0], bestD = -1;
  for (let k = 0; k < 24; k++) {
    const p = map.spawns[(Math.random() * map.spawns.length) | 0];
    const d = others.length ? Math.min(...others.map((o) => Math.hypot(o[0] - p[0], o[2] - p[2]))) : Math.random();
    if (d > bestD) { bestD = d; best = p; }
  }
  return [best[0], best[1], best[2], Math.atan2(-best[0], -best[2])];
}

// Move a player body s = { x, y, z, vx, vy, vz, ground, h } through the map.
export function moveBody(s, dt, boxes) {
  const { R, STEP, G } = PHYS;
  for (const k of ['x', 'z']) {
    const v = k === 'x' ? s.vx : s.vz;
    if (!v) continue;
    s[k] += v * dt;
    for (const b of boxes) {
      if (!overlap(b, s.x, s.y, s.z, R, s.h)) continue;
      if (s.ground && b.y1 - s.y <= STEP && freeAt(boxes, s.x, b.y1 + 0.001, s.z, R, s.h)) { s.y = b.y1 + 0.001; continue; }
      if (v > 0) s[k] = (k === 'x' ? b.x0 : b.z0) - R - 1e-4; else s[k] = (k === 'x' ? b.x1 : b.z1) + R + 1e-4;
      if (k === 'x') s.vx = 0; else s.vz = 0;
    }
  }
  s.vy -= G * dt;
  s.y += s.vy * dt;
  s.ground = false;
  for (const b of boxes) {
    if (!overlap(b, s.x, s.y, s.z, R, s.h)) continue;
    if (s.vy <= 0) { s.y = b.y1; s.ground = true; } else s.y = b.y0 - s.h;
    s.vy = 0;
  }
  if (s.y <= 0) { s.y = 0; s.vy = 0; s.ground = true; }
}

// Grenade physics. Returns true if it touched something this step.
const PR = 0.14;
export function stepProj(p, dt, boxes) {
  if (p.stuck) return false;
  let touched = false;
  const n = Math.max(1, Math.ceil(dt / (1 / 120))), h = dt / n;
  for (let i = 0; i < n; i++) {
    p.vy -= PHYS.G * h;
    for (const k of ['x', 'y', 'z']) {
      const vk = 'v' + k, prev = p[k];
      p[k] += p[vk] * h;
      const hit = (k === 'y' && p.y < PR) || boxes.some((b) => p.x + PR > b.x0 && p.x - PR < b.x1 && p.y + PR > b.y0 && p.y - PR < b.y1 && p.z + PR > b.z0 && p.z - PR < b.z1);
      if (hit) {
        touched = true; p[k] = prev;
        if (p.stick) { p.vx = p.vy = p.vz = 0; p.stuck = true; return true; }
        p[vk] *= -0.38;
        for (const o of ['vx', 'vy', 'vz']) if (o !== vk) p[o] *= 0.82;
      }
    }
  }
  return touched;
}

/* ----------------------------- hit tests ----------------------------- */
// Ray against an axis-aligned box: distance along d, or Infinity.
export function rayBox(o, d, b) {
  let tmin = 0, tmax = Infinity;
  for (const [k, lo, hi] of [[0, b.x0, b.x1], [1, b.y0, b.y1], [2, b.z0, b.z1]]) {
    if (Math.abs(d[k]) < 1e-9) { if (o[k] < lo || o[k] > hi) return Infinity; continue; }
    let t1 = (lo - o[k]) / d[k], t2 = (hi - o[k]) / d[k];
    if (t1 > t2) [t1, t2] = [t2, t1];
    tmin = Math.max(tmin, t1); tmax = Math.min(tmax, t2);
    if (tmin > tmax) return Infinity;
  }
  return tmin;
}
export function rayMap(o, d, boxes, max = 400) {
  let t = max;
  if (d[1] < 0) t = Math.min(t, -o[1] / d[1]);
  for (const b of boxes) { const k = rayBox(o, d, b); if (k < t) t = k; }
  return t;
}
// Hit boxes of a player standing at x, y, z (feet), crouched or not.
export function playerBoxes(x, y, z, crouch) {
  const h = crouch ? PHYS.HC : PHYS.H;
  return {
    head: { x0: x - 0.24, x1: x + 0.24, y0: y + h - 0.46, y1: y + h + 0.02, z0: z - 0.24, z1: z + 0.24 },
    body: { x0: x - 0.38, x1: x + 0.38, y0: y, y1: y + h - 0.46, z0: z - 0.38, z1: z + 0.38 },
  };
}
// Explosion damage at distance dist (walls between soften it, see caller).
export const blastDmg = (t, dist) => (dist >= t.radius ? 0 : t.dmg * (1 - (dist / t.radius) ** 1.5));

/* ------------------------------- icons ------------------------------- */
// Draw a weapon or throwable silhouette into a 2D canvas, fitted and centred.
export function drawWeaponIcon(cv, shape, accent) {
  const c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const [x, y, l, h] of shape) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + l); y0 = Math.min(y0, y); y1 = Math.max(y1, y + h); }
  const s = Math.min((cv.width * 0.86) / (x1 - x0), (cv.height * 0.8) / (y1 - y0));
  c.save();
  c.translate(cv.width / 2 - ((x0 + x1) / 2) * s, cv.height / 2 + ((y0 + y1) / 2) * s);
  c.scale(s, -s);
  const fill = { b: '#3a3478', d: '#221d4d', a: accent };
  for (const part of ['d', 'b', 'a']) for (const [x, y, l, h, , p] of shape) {
    if (p !== part) continue;
    c.fillStyle = fill[p];
    if (p === 'a') { c.shadowColor = accent; c.shadowBlur = 10; } else c.shadowBlur = 0;
    c.fillRect(x, y, l, h);
  }
  c.restore();
}
// Top-down plan of a map for the lobby picker.
export function drawMapPreview(cv, id) {
  const m = mapById(id), c = cv.getContext('2d');
  const s = Math.min(cv.width / (m.W + 4), cv.height / (m.D + 4));
  const col = { cyan: '#00f0ff', magenta: '#ff2bd6', lime: '#b6ff3b', amber: '#ffb020', violet: '#7b2cff' };
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate(cv.width / 2, cv.height / 2); c.scale(s, s);
  c.fillStyle = '#0d0b24'; c.fillRect(-m.W / 2, -m.D / 2, m.W, m.D);
  const sorted = [...m.boxes].sort((a, b) => a.y1 - b.y1);
  for (const b of sorted) {
    const t = Math.min(1, b.y1 / 6);
    c.globalAlpha = 0.35 + 0.65 * t;
    c.fillStyle = col[b.c] || '#7b2cff';
    c.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0);
  }
  c.restore();
}
