// Ring Rumble: a neon wrestling match for 2 to 4 players. Strike, grapple into suplexes and
// slams, climb the turnbuckle for high-flying dives, build momentum for your signature and
// finisher, then win by pinfall (3 count) or submission. Wrestlers and move names are original.
// The host runs the match; players send their inputs.
import { STYLES, STYLE_IDS } from './wrestling-data.js';
import { mountTouch } from './touch.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const RW = 1400, RH = 760;
const MAT = 560, ROPE_L = 230, ROPE_R = 1170, POST_L = 200, POST_R = 1200, TICK = 33, SEND = 50;
const WALK = 230, RUN = 520;
const PI = Math.PI;
export const RR_TEAMS = [{ name: 'Cyan', col: '#00f0ff' }, { name: 'Magenta', col: '#ff2bd6' }];


// Scripted moves. key: [t, dx, dy, rot] for the defender relative to the attacker
// (dx along the attacker's facing, dy up is negative, rot 0 = upright, ±π/2 = lying).
export const MOVES = {
  suplex: { name: 'Vertical Suplex', dur: 1.15, at: 0.82, dmg: 12, mom: 14, down: 2, self: 0.3, pose: 'lift', key: [[0, 34, 0, 0], [0.3, 12, -70, -0.6], [0.55, -18, -150, -PI], [0.82, -78, -8, -PI * 1.45], [1, -82, 0, -PI * 1.5]] },
  slam: { name: 'Body Slam', dur: 0.95, at: 0.8, dmg: 10, mom: 12, down: 1.4, pose: 'lift', key: [[0, 34, 0, 0], [0.35, 22, -95, -PI / 2], [0.6, 40, -115, -PI / 2], [0.8, 62, -6, -PI / 2], [1, 64, 0, -PI / 2]] },
  catchslam: { name: 'Sidewalk Slam', dur: 0.8, at: 0.75, dmg: 14, mom: 15, down: 1.6, pose: 'lift', key: [[0, 34, 0, 0], [0.3, 20, -60, -0.8], [0.75, 50, -5, -PI / 2], [1, 52, 0, -PI / 2]] },
  ddt: { name: 'Fang Driver', dur: 0.85, at: 0.78, dmg: 17, mom: 0, down: 2, pose: 'fall', key: [[0, 34, 0, 0], [0.3, 28, -12, 0.35], [0.6, 22, -60, PI * 0.9], [0.78, 26, -20, PI], [1, 34, 0, PI / 2]] },
  spinebuster: { name: 'Mountain Buster', dur: 0.95, at: 0.8, dmg: 18, mom: 0, down: 2, pose: 'lift', key: [[0, 34, 0, 0], [0.3, 10, -64, -0.4], [0.5, -10, -94, -PI / 2], [0.8, 52, -8, -PI / 2], [1, 56, 0, -PI / 2]] },
  moonslam: { name: 'Moonlight Slam', dur: 1, at: 0.82, dmg: 17, mom: 0, down: 2, pose: 'flip', key: [[0, 34, 0, 0], [0.4, 20, -100, -PI / 2], [0.82, 58, -6, -PI / 2], [1, 60, 0, -PI / 2]] },
  haymaker: { name: 'Haymaker Combo', dur: 1, at: 0.72, dmg: 18, mom: 0, down: 1.8, pose: 'punch', key: [[0, 50, 0, 0], [0.5, 52, 0, -0.15], [0.72, 64, -10, -0.5], [1, 110, 0, -PI / 2]] },
  powerbomb: { name: 'TITAN BOMB', dur: 1.5, at: 0.86, dmg: 32, mom: 0, down: 3.2, pose: 'lift', fin: true, key: [[0, 34, 0, 0], [0.25, 22, -40, PI], [0.5, 10, -175, PI * 1.08], [0.7, 14, -195, PI * 1.1], [0.86, 52, -10, PI * 1.42], [1, 56, 0, PI * 1.5]] },
  cutter: { name: 'COMET CUTTER', dur: 0.8, at: 0.78, dmg: 30, mom: 0, down: 3, pose: 'fall', fin: true, key: [[0, 40, 0, 0], [0.3, 30, -36, 0], [0.62, 42, -20, 0.6], [0.78, 50, -4, PI / 2], [1, 54, 0, PI / 2]] },
  kokick: { name: 'KNOCKOUT KICK', dur: 0.9, at: 0.6, dmg: 32, mom: 0, down: 3, pose: 'kick', fin: true, key: [[0, 60, 0, 0], [0.55, 62, 0, 0], [0.7, 96, -46, -0.6], [1, 140, 0, -PI / 2]] },
  venomlock: { name: 'VENOM LOCK', dur: 0.7, at: 0.6, dmg: 10, mom: 0, down: 0, pose: 'lift', fin: true, sub: 70, key: [[0, 34, 0, 0], [0.6, 40, -4, -PI / 2], [1, 44, 0, -PI / 2]] },
};
const kf = (key, t) => {
  for (let i = 1; i < key.length; i++) if (t <= key[i][0]) { const a = key[i - 1], b = key[i], u = (t - a[0]) / (b[0] - a[0] || 1); return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u]; }
  const l = key[key.length - 1]; return [l[1], l[2], l[3]];
};

export default {
  id: 'wrestling',
  name: 'Ring Rumble',
  ready: true,
  minPlayers: 2,
  start({ room, root, settings, watching }) {
    const cleanups = [];
    cleanups.push(runClient(room, root, watching));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

export function drawStyleIcon(cv, id) {
  const c = cv.getContext('2d'), S = STYLES[id];
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate(cv.width / 2, cv.height * 0.92); c.scale(cv.height / 170, cv.height / 170);
  drawWrestler(c, { col: S.col, style: id, pose: 'flex', t: 0, face: 1, rot: 0 });
  c.restore();
}

/* drawing shared by lobby and game: feet at 0,0 */
function drawWrestler(c, o) {
  const { col, style, pose, t, face, rot } = o;
  const bulk = style === 'titan' ? 1.35 : style === 'comet' ? 0.85 : 1;
  c.save(); c.scale(face, 1);
  if (rot) { c.translate(0, -55); c.rotate(rot); c.translate(0, 55); }
  c.lineCap = 'round'; c.lineJoin = 'round';
  c.shadowColor = col; c.shadowBlur = 10;
  const s = t / 1000;
  let lf = [0.15, 0], lb = [-0.15, 0], af = [0.5, 1.2], ab = [-0.3, 1.1], lean = 0;
  if (pose === 'walk' || pose === 'run') { const r = Math.sin(s * (pose === 'run' ? 16 : 9)); lean = pose === 'run' ? 0.25 : 0.05; lf = [r * 0.6, 0.3]; lb = [-r * 0.6, 0.3]; af = [0.8 - r * 0.5, 1.4]; ab = [-0.5 + r * 0.5, 1.2]; }
  if (pose === 'punch') { af = [1.6, 0.05]; ab = [0.7, 1.6]; lean = 0.15; lf = [0.4, 0.2]; lb = [-0.4, 0.1]; }
  if (pose === 'kick') { lf = [1.7, 0.1]; lb = [-0.2, 0]; lean = -0.35; af = [-0.3, 1]; ab = [0.6, 1.2]; }
  if (pose === 'lift' || pose === 'grapple') { af = [2.4, 0.6]; ab = [2.2, 0.6]; lf = [0.35, 0.3]; lb = [-0.35, 0.3]; }
  if (pose === 'flex') { af = [2.0, -1.9]; ab = [-2.0, 1.9]; lf = [0.3, 0]; lb = [-0.3, 0]; }
  if (pose === 'stun') { lean = -0.3 + Math.sin(s * 8) * 0.1; af = [-0.4, 0.5]; ab = [-1.0, 0.6]; lf = [0.3, 0.4]; lb = [-0.2, 0.5]; }
  if (pose === 'climb') { af = [2.6, 0.3]; ab = [2.4, 0.2]; lf = [0.9, 1.4]; lb = [-0.1, 0.3]; }
  if (pose === 'perch') { lean = 0.1; af = [2.3 + Math.sin(s * 3) * 0.2, -0.2]; ab = [-2.3, 0.2]; lf = [0.7, 1.2]; lb = [-0.7, 1.2]; }
  if (pose === 'dive') { lean = 1.3; af = [2.9, 0]; ab = [2.7, 0]; lf = [-0.2, 0.2]; lb = [-0.4, 0.3]; }
  if (pose === 'pin') { lean = 1.4; af = [2.0, 0.3]; ab = [1.8, 0.5]; lf = [0.6, 1.4]; lb = [-0.5, 1.6]; }
  if (pose === 'hold') { lean = 0.5; af = [1.8, 1.0]; ab = [1.4, 1.2]; lf = [0.8, 1.6]; lb = [-0.6, 1.4]; }
  if (pose === 'fall') { lean = -0.4; af = [2.4, 0.5]; ab = [2.2, 0.5]; lf = [0.9, 0.6]; lb = [0.5, 0.8]; }
  if (pose === 'flip') { lean = -0.2; af = [2.6, 0.4]; ab = [2.4, 0.4]; lf = [0.6, 1.0]; lb = [0.2, 1.0]; }
  const hip = [0, -58];
  const seg = (o2, [a1, a2], l1, l2, w) => { const k = [o2[0] + Math.sin(a1) * l1, o2[1] + Math.cos(a1) * l1]; const e = [k[0] + Math.sin(a1 + a2) * l2, k[1] + Math.cos(a1 + a2) * l2]; c.lineWidth = w; c.beginPath(); c.moveTo(...o2); c.lineTo(...k); c.lineTo(...e); c.stroke(); return e; };
  const legL = (o2, [a1, a2]) => { const k = [o2[0] + Math.sin(a1) * 29, o2[1] + Math.cos(a1) * 29]; const e = [k[0] + Math.sin(a1 - a2) * 29, k[1] + Math.cos(a1 - a2) * 29]; c.lineWidth = 10 * bulk; c.beginPath(); c.moveTo(...o2); c.lineTo(...k); c.lineTo(...e); c.stroke(); c.lineWidth = 12 * bulk; c.beginPath(); c.moveTo(e[0] - 2, e[1]); c.lineTo(e[0] + 8, e[1]); c.stroke(); };
  const neck = [hip[0] + Math.sin(lean) * 46, hip[1] - Math.cos(lean) * 46];
  const sh = [neck[0] - Math.sin(lean) * 6, neck[1] + 8];
  c.strokeStyle = col; c.globalAlpha = 0.7;
  legL(hip, lb); seg(sh, ab, 22, 21, 9 * bulk);
  c.globalAlpha = 1;
  // torso
  c.lineWidth = 20 * bulk; c.beginPath(); c.moveTo(...hip); c.lineTo(neck[0] - Math.sin(lean) * 4, neck[1] + 6); c.stroke();
  // trunks
  c.shadowBlur = 0; c.strokeStyle = '#13102e'; c.lineWidth = 22 * bulk; c.beginPath(); c.moveTo(hip[0], hip[1] + 4); c.lineTo(hip[0] + Math.sin(lean) * 12, hip[1] - Math.cos(lean) * 12); c.stroke();
  c.strokeStyle = col; c.shadowBlur = 10;
  legL(hip, lf);
  // head with mask stripe
  const hc = [neck[0] + Math.sin(lean) * 14, neck[1] - Math.cos(lean) * 14];
  c.fillStyle = col; c.beginPath(); c.arc(hc[0], hc[1], 14, 0, 7); c.fill();
  c.shadowBlur = 0; c.fillStyle = '#13102e'; c.fillRect(hc[0] + 2, hc[1] - 5, 12, 5);
  c.strokeStyle = col; c.shadowBlur = 10;
  seg(sh, af, 22, 21, 9 * bulk);
  c.restore();
}

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const picks = settings?.picks || {};
  const P = {};
  let phase = 'intro', phaseEnd = 0, winner = null, how = '', game = 0, fx = [], winTeam = null;
  // Tag-team mode: two sides; teammates can't hurt each other, and a fall by anyone wins it for the team.
  const teams = settings?.rrmode === 'teams';
  const hcap = (id) => ({ '25': 1.25, '50': 1.5 })[picks[id]?.hcap] || 1;
  const nameOf = (id) => (room.players[id] ? room.players[id].name : 'Someone');

  function begin() {
    for (const k of Object.keys(P)) delete P[k];
    let ids = Object.keys(room.players).slice(0, 4);
    const teamOf = {};
    if (teams) {
      const size = [0, 0], want = (id) => ({ cyan: 0, magenta: 1 })[picks[id]?.team];
      for (const id of ids) if (want(id) !== undefined && size[want(id)] < Math.ceil(ids.length / 2)) { teamOf[id] = want(id); size[want(id)]++; }
      for (const id of ids) if (teamOf[id] === undefined) { teamOf[id] = size[0] <= size[1] ? 0 : 1; size[teamOf[id]]++; }
      ids = [...ids.filter((id) => teamOf[id] === 0), ...ids.filter((id) => teamOf[id] === 1)];   // each team starts on its own side
    }
    ids.forEach((id, i) => {
      const style = STYLE_IDS.includes(picks[id]?.wrestler) ? picks[id].wrestler : STYLE_IDS[i % 4];
      const x = ids.length === 2 ? (i ? 860 : 540) : 380 + i * (640 / (ids.length - 1));
      const hp = Math.round(STYLES[style].hp * hcap(id));
      P[id] = { id, team: teams ? teamOf[id] : null, style, x, y: MAT, face: x < RW / 2 ? 1 : -1, hp, max: hp, mom: 0, st: 'idle', stT: 0, inp: { mx: 0, run: false }, move: null, strike: null, downT: 0, pin: null, sub: null, grap: null, rot: 0, yoff: 0, pose: 'idle', vx: 0, dive: null, corner: 0, rebound: 0 };
    });
    winner = null; winTeam = null; how = ''; phase = 'intro'; phaseEnd = Date.now() + 2500; game++;
  }
  const others = (p) => Object.values(P).filter((q) => q !== p && (q.team == null || q.team !== p.team));
  const nearest = (p, pred, maxD) => others(p).filter(pred).map((q) => [q, Math.abs(q.x - p.x)]).filter(([, d]) => d <= maxD).sort((a, b) => a[1] - b[1])[0]?.[0];
  const free = (q) => ['idle', 'walk', 'run', 'stun'].includes(q.st);
  const setSt = (p, s) => { if (p.st !== s) { p.st = s; p.stT = 0; } };
  const gainMom = (p, v) => { p.mom = Math.min(100, p.mom + v); };
  function damage(v, a, amt) {
    v.hp = Math.max(0, v.hp - amt);
    gainMom(a, amt * 0.9); gainMom(v, amt * 0.25);
    fx.push({ k: 'hit', x: v.x, y: MAT - 70, v: Math.round(amt) });
    // a hit on a pinner or submission holder breaks it
    if (v.pin) breakPin(v, true);
    if (v.sub) breakSub(v);
  }
  function knockDown(v, secs) {
    v.strike = null; v.grap = null; v.move = null; v.rot = 0; v.yoff = 0;
    v.downT = secs * (1 + (1 - v.hp / v.max) * 0.8);
    setSt(v, 'down');
  }
  function stun(v, secs) { if (v.st === 'down') return; v.strike = null; setSt(v, 'stun'); v.stunT = secs; }

  function startMove(a, d, id) {
    const M = MOVES[id];
    a.grap = null; d.grap = null; a.strike = null; d.strike = null;
    a.move = { id, role: 'A', t: 0, partner: d.id, done: false }; d.move = { id, role: 'D', t: 0, partner: a.id };
    setSt(a, 'move'); setSt(d, 'moved');
    d.face = -a.face;
    fx.push({ k: 'move', name: M.name, fin: !!M.fin, by: a.id });
  }
  function breakPin(p, silent) {
    const q = p.pin && P[p.pin.with]; if (!q) { p.pin = null; return; }
    const pinner = p.pin.role === 'A' ? p : q, pinned = p.pin.role === 'A' ? q : p;
    pinner.pin = null; pinned.pin = null;
    setSt(pinner, 'idle'); knockDown(pinned, 0.8);
    if (!silent) fx.push({ k: 'kickout', by: pinned.id });
  }
  function breakSub(p) {
    const q = p.sub && P[p.sub.with]; if (!q) { p.sub = null; return; }
    const holder = p.sub.role === 'A' ? p : q, held = p.sub.role === 'A' ? q : p;
    holder.sub = null; held.sub = null;
    setSt(holder, 'idle'); knockDown(held, 0.6);
    fx.push({ k: 'escape', by: held.id });
  }
  function win(id, method) {
    if (winner) return;
    winner = id; how = method; phase = 'over';
    winTeam = teams && P[id] ? P[id].team : null;
    room.result?.(winTeam != null ? Object.values(P).filter((p) => p.team === winTeam).map((p) => p.id) : [id]);
    fx.push({ k: 'win', by: id, how: method });
  }

  function act(p, a) {
    const S = STYLES[p.style];
    if (phase !== 'fight') return;
    if (p.pin && p.pin.role === 'D' && a === 'J') { p.pin.mash = (p.pin.mash || 0) + 1; return; }
    if (p.sub && a === 'J') { p.sub.mash = (p.sub.mash || 0) + 1; return; }
    if (p.st === 'grapple' && p.grap && p.grap.role === 'A') {
      const d = P[p.grap.with]; if (!d) return;
      if (a === 'J') startMove(p, d, 'suplex');
      if (a === 'K') startMove(p, d, 'slam');
      if (a === 'L') { // irish whip
        p.grap = null; d.grap = null; setSt(p, 'idle');
        setSt(d, 'whipped'); d.face = p.face; d.vx = p.face * RUN * 1.05; d.rebound = 0;
        fx.push({ k: 'move', name: 'Irish Whip', by: p.id });
      }
      if (a === 'E') {
        if (p.mom >= 100) { p.mom = 0; startMove(p, d, S.fin); }
        else if (p.mom >= 50) { p.mom -= 50; startMove(p, d, S.sig); }
      }
      return;
    }
    if (p.st === 'grapple' && p.grap && p.grap.role === 'D' && a === 'L' && p.grap.t < 0.35) {
      // reversal
      const at = P[p.grap.with];
      if (at && Math.random() < 0.35 + 0.4 * (p.hp / p.max) - 0.2 * (at.hp / at.max)) {
        p.grap = { role: 'A', with: at.id, t: 0 }; at.grap = { role: 'D', with: p.id, t: 1 };
        fx.push({ k: 'move', name: 'REVERSAL!', by: p.id });
      }
      return;
    }
    if (p.st === 'perch' && a === 'J') {
      // high-flying dive towards the nearest rival
      const tgt = nearest(p, () => true, 600);
      const tx = tgt ? tgt.x : p.x + p.face * 260;
      p.face = tx > p.x ? 1 : -1;
      p.dive = { x0: p.x, x1: Math.max(ROPE_L + 30, Math.min(ROPE_R - 30, tx)), t: 0, dur: 0.75, target: tgt ? tgt.id : null, splash: tgt && tgt.st === 'down' };
      setSt(p, 'dive');
      fx.push({ k: 'move', name: tgt && tgt.st === 'down' ? 'Starfall Splash' : 'Flying Crossbody', by: p.id });
      return;
    }
    if (!free(p) || p.st === 'stun' || p.strike) return;
    const running = p.st === 'run';
    if (a === 'J' || a === 'K') {
      const kick = a === 'K';
      const dm = (kick ? 6 : 4) * S.power * (S.strike || 1) * (running ? 1.8 : 1);
      p.strike = { kick, running, t: 0, wind: kick ? 0.16 : 0.09, act: 0.1, rec: kick ? 0.28 : 0.2, dmg: dm, hit: new Set(), reach: kick ? 95 : 75 };
      setSt(p, kick ? 'kick' : 'punch');
      if (running) fx.push({ k: 'move', name: kick ? 'Running Dropkick' : 'Clothesline', by: p.id });
      return;
    }
    if (a === 'L') {
      const d = nearest(p, (q) => free(q) || q.st === 'whipped', 80);
      if (d && d.st !== 'stun' && d.st !== 'whipped') { p.grap = { role: 'A', with: d.id, t: 0 }; d.grap = { role: 'D', with: p.id, t: 0 }; setSt(p, 'grapple'); setSt(d, 'grapple'); d.face = -p.face; d.x = p.x + p.face * 46; fx.push({ k: 'lock', by: p.id }); return; }
      if (d && d.st === 'whipped') { startMove(p, d, 'catchslam'); return; }
      const down = nearest(p, (q) => q.st === 'down', 110);
      if (down) { // submission
        p.sub = { role: 'A', with: down.id, meter: 30, mash: 0 }; down.sub = { role: 'D', with: p.id, mash: 0 };
        setSt(p, 'hold'); setSt(down, 'held'); p.x = down.x - p.face * 40;
        fx.push({ k: 'move', name: 'Submission Hold', by: p.id });
      }
      return;
    }
    if (a === 'P') { // pin
      const down = nearest(p, (q) => q.st === 'down', 120);
      if (down) {
        p.pin = { role: 'A', with: down.id, count: 0, t: 0 }; down.pin = { role: 'D', with: p.id, mash: 0, need: 4 + Math.round((1 - down.hp / down.max) * 10) };
        setSt(p, 'pinning'); setSt(down, 'pinned'); p.x = down.x;
        fx.push({ k: 'pin', by: p.id });
      }
      return;
    }
    if (a === 'W') { // climb a turnbuckle
      if (p.x < ROPE_L + 70) { p.corner = -1; } else if (p.x > ROPE_R - 70) { p.corner = 1; } else return;
      setSt(p, 'climb');
    }
  }

  const off = room.onHost((msg, from) => {
    if (msg.t === 'rr-again' && from === room.myId && phase === 'over') return begin();
    if (msg.t === 'left') {
      const p = P[from]; if (p) { if (p.pin) breakPin(p, true); if (p.sub) breakSub(p); delete P[from]; }
      const left = Object.values(P);
      if (phase === 'fight' && left.length && (left.length === 1 || (teams && left.every((q) => q.team === left[0].team)))) win(left[0].id, 'forfeit');
      return;
    }
    if (msg.t === 'away') { if (P[from]) P[from].inp = { mx: 0, run: false }; return; }
    const p = P[from]; if (!p) return;
    if (msg.t === 'rr-in') p.inp = { mx: Math.max(-1, Math.min(1, +msg.mx || 0)), run: !!msg.r };
    if (msg.t === 'rr-act' && ['J', 'K', 'L', 'E', 'W', 'P'].includes(msg.a)) act(p, msg.a);
  });

  let last = Date.now();
  const sim = setInterval(() => {
    const now = Date.now(), dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (phase === 'intro' && now >= phaseEnd) phase = 'fight';
    for (const p of Object.values(P)) {
      if (!room.players[p.id]) continue;
      const S = STYLES[p.style];
      p.stT += dt;
      p.pose = p.st;
      if (phase !== 'fight') { p.pose = phase === 'over' && p.id === winner ? 'flex' : 'idle'; continue; }
      switch (p.st) {
        case 'idle': case 'walk': case 'run': {
          const mx = p.inp.mx, running = p.inp.run && mx;
          if (mx) p.face = mx > 0 ? 1 : -1;
          const sp = (running ? RUN : WALK) * S.speed;
          p.vx = mx * sp;
          setSt(p, mx ? (running ? 'run' : 'walk') : 'idle');
          break;
        }
        case 'stun': p.vx = 0; p.stunT -= dt; if (p.stunT <= 0) setSt(p, 'idle'); break;
        case 'punch': case 'kick': {
          const s = p.strike; if (!s) { setSt(p, 'idle'); break; }
          s.t += dt; p.vx = s.running ? p.face * RUN * 0.7 * S.speed : 0;
          if (s.t >= s.wind && s.t < s.wind + s.act + (s.running ? 0.15 : 0)) {
            for (const v of others(p)) {
              if (s.hit.has(v.id) || !['idle', 'walk', 'run', 'stun', 'punch', 'kick', 'whipped', 'grapple'].includes(v.st)) continue;
              const dx = (v.x - p.x) * p.face;
              if (dx > 0 && dx < s.reach) { s.hit.add(v.id); if (v.grap) { const g = P[v.grap.with]; if (g) { g.grap = null; setSt(g, 'idle'); } v.grap = null; } damage(v, p, s.dmg); if (s.running || v.st === 'whipped') knockDown(v, 1.1); else { stun(v, 0.35); v.x += p.face * 14; } }
            }
          }
          if (s.t >= s.wind + s.act + s.rec) { p.strike = null; if (s.running && s.kick) { knockDown(p, 0.4); } else setSt(p, 'idle'); }
          break;
        }
        case 'grapple': {
          p.vx = 0;
          if (p.grap) { p.grap.t += dt; if (p.grap.role === 'A' && p.grap.t > 1.6) { const d = P[p.grap.with]; if (d) { d.grap = null; setSt(d, 'idle'); d.x += p.face * 20; } p.grap = null; setSt(p, 'idle'); } }
          else setSt(p, 'idle');
          break;
        }
        case 'whipped': {
          p.x += p.vx * dt;
          if ((p.vx > 0 && p.x >= ROPE_R - 10) || (p.vx < 0 && p.x <= ROPE_L + 10)) { p.vx = -p.vx; p.face = -p.face; p.rebound++; fx.push({ k: 'ropes', x: p.x }); }
          if (p.rebound >= 2 || p.stT > 3) { setSt(p, 'idle'); p.vx = 0; }
          p.pose = 'run';
          break;
        }
        case 'move': {
          const m = p.move, M = MOVES[m.id], d = P[m.partner];
          m.t += dt;
          const u = Math.min(1, m.t / M.dur);
          p.vx = 0; p.pose = M.pose;
          if (d) {
            const [dx, dy, rot] = kf(M.key, u);
            d.x = p.x + p.face * dx; d.yoff = dy; d.rot = rot * 1; d.pose = 'stun';
            if (!m.done && u >= M.at) {
              m.done = true;
              damage(d, p, M.dmg * S.power);
              fx.push({ k: 'slam', x: d.x, fin: !!M.fin });
              gainMom(p, M.mom);
            }
          }
          if (u >= 1) {
            p.move = null;
            if (d) {
              d.move = null; d.yoff = 0; d.rot = 0;
              d.x = Math.max(ROPE_L + 20, Math.min(ROPE_R - 20, d.x));
              if (M.sub) { p.sub = { role: 'A', with: d.id, meter: M.sub, mash: 0 }; d.sub = { role: 'D', with: p.id, mash: 0 }; setSt(d, 'held'); setSt(p, 'hold'); p.x = d.x - p.face * 40; break; }
              knockDown(d, M.down);
            }
            if (M.self) { knockDown(p, M.self); p.downT = M.self; p.quickUp = true; } else setSt(p, 'idle');
          }
          break;
        }
        case 'moved': p.vx = 0; if (!p.move) knockDown(p, 1); break;
        case 'down':
          p.vx = 0; p.downT -= dt; p.pose = 'down';
          if (p.downT <= 0) setSt(p, 'getup');
          break;
        case 'getup': p.vx = 0; p.pose = 'getup'; if (p.stT > (p.quickUp ? 0.25 : 0.6)) { setSt(p, 'idle'); p.quickUp = false; } break;
        case 'climb': {
          const px = p.corner < 0 ? POST_L + 10 : POST_R - 10;
          p.x += (px - p.x) * Math.min(1, dt * 8); p.face = -p.corner;
          p.yoff = -Math.min(1, p.stT / 0.7) * 120; p.pose = 'climb';
          if (p.stT > 0.7) setSt(p, 'perch');
          break;
        }
        case 'perch': p.yoff = -120; p.pose = 'perch'; if (p.stT > 4) { p.yoff = 0; p.x -= p.corner * 40; setSt(p, 'idle'); } break;
        case 'dive': {
          const dv = p.dive; dv.t += dt;
          const u = Math.min(1, dv.t / dv.dur);
          p.x = dv.x0 + (dv.x1 - dv.x0) * u; p.yoff = -120 * (1 - u) - Math.sin(u * PI) * 110; p.pose = 'dive';
          p.rot = 0;
          if (u >= 1) {
            p.yoff = 0;
            const tgt = dv.target && P[dv.target];
            if (tgt && Math.abs(tgt.x - p.x) < 80 && (dv.splash ? tgt.st === 'down' : ['idle', 'walk', 'run', 'stun', 'punch', 'kick'].includes(tgt.st))) {
              damage(tgt, p, (dv.splash ? 18 : 12) * (S.dive || 1));
              fx.push({ k: 'slam', x: tgt.x, fin: dv.splash });
              knockDown(tgt, dv.splash ? 2.2 : 1.6); knockDown(p, 0.7);
              gainMom(p, 18);
            } else { p.hp = Math.max(1, p.hp - 6); fx.push({ k: 'hit', x: p.x, y: MAT - 40, v: 6 }); knockDown(p, 1.4); fx.push({ k: 'move', name: 'CRASH AND BURN', by: p.id }); }
            p.dive = null;
          }
          break;
        }
        case 'pinning': {
          p.vx = 0; p.pose = 'pin';
          const q = p.pin && P[p.pin.with];
          if (!q || !q.pin) { p.pin = null; setSt(p, 'idle'); break; }
          p.pin.t += dt;
          const cnt = Math.floor(p.pin.t / 0.85);
          if (cnt > p.pin.count) { p.pin.count = cnt; fx.push({ k: 'count', n: cnt, x: q.x }); }
          if (q.pin.mash >= q.pin.need) { breakPin(q); break; }
          if (p.pin.count >= 3) { win(p.id, 'pinfall'); }
          break;
        }
        case 'pinned': p.vx = 0; p.pose = 'down'; if (!p.pin) knockDown(p, 0.5); break;
        case 'hold': {
          p.vx = 0; p.pose = 'hold';
          const q = p.sub && P[p.sub.with];
          if (!q || !q.sub) { p.sub = null; setSt(p, 'idle'); break; }
          const s = p.sub;
          s.meter += dt * 9 * S.sub * (1 + (1 - q.hp / q.max)) + (s.mash || 0) * 2.2 - (q.sub.mash || 0) * 4.2;
          s.mash = 0; q.sub.mash = 0;
          if (Math.random() < dt * 2) damage(q, p, 1);
          if (s.meter >= 100) win(p.id, 'submission');
          else if (s.meter <= 0) breakSub(p);
          break;
        }
        case 'held': p.vx = 0; p.pose = 'down'; if (!p.sub) knockDown(p, 0.5); break;
        default: break;
      }
      // holder mashing also uses J: route it
      if (!['moved', 'climb', 'perch', 'dive', 'whipped'].includes(p.st)) p.x += p.vx * dt;
      // ropes: running into them bounces you back
      if (p.x > ROPE_R - 14) { p.x = ROPE_R - 14; if (p.st === 'run') { p.face = -1; fx.push({ k: 'ropes', x: p.x }); } }
      if (p.x < ROPE_L + 14) { p.x = ROPE_L + 14; if (p.st === 'run') { p.face = 1; fx.push({ k: 'ropes', x: p.x }); } }
      if (!['move', 'moved', 'climb', 'perch', 'dive'].includes(p.st)) { p.yoff = 0; p.rot = 0; }
    }
    // keep standing wrestlers from overlapping
    const stand = Object.values(P).filter((p) => ['idle', 'walk', 'run', 'stun', 'punch', 'kick'].includes(p.st));
    for (let i = 0; i < stand.length; i++) for (let j = i + 1; j < stand.length; j++) {
      const a = stand[i], b = stand[j], d = b.x - a.x;
      if (Math.abs(d) < 40) { const o = (40 - Math.abs(d)) / 2 * Math.sign(d || 1); a.x -= o; b.x += o; }
    }
  }, TICK);

  // the holder's J taps make the hold tighter
  const offMash = room.onHost((msg, from) => {
    const p = P[from];
    if (msg.t === 'rr-act' && msg.a === 'J' && p && p.st === 'hold' && p.sub) p.sub.mash = (p.sub.mash || 0) + 1;
  });

  const relay = setInterval(() => {
    room.broadcast({
      t: 'rr-state', game, phase, winner, how, teams, winTeam, left: Math.max(0, phaseEnd - Date.now()),
      pl: Object.values(P).map((p) => [p.id, p.style, Math.round(p.x), Math.round(p.yoff), p.face, Math.round(p.hp), p.max, Math.round(p.mom), p.pose, Math.round(p.stT * 1000), +p.rot.toFixed(2), p.st,
        p.pin && p.pin.role === 'A' ? p.pin.count : -1, p.sub && p.sub.role === 'A' ? Math.round(p.sub.meter) : -1, p.pin && p.pin.role === 'D' ? Math.round(p.pin.mash / p.pin.need * 100) : -1, p.team]),
      fx: fx.splice(0),
    });
  }, SEND);
  begin();
  return () => { clearInterval(sim); clearInterval(relay); off(); offMash(); };
}

/* ============================ CLIENT ============================ */
const VW = 1200, VH = 652, SC = VW / RW;
function runClient(room, root, watching = () => {}) {
  root.innerHTML = `
  <div class="rr">
    <div class="arena-wrap rr-wrap">
      <canvas width="${VW}" height="${VH}"></canvas>
      <div class="rr-bars"></div>
      <div class="rr-call"></div>
      <div class="rr-count"></div>
      <div class="hud-feed rr-feed"></div>
      <div class="rr-prompt"></div>
      <div class="hud-overlay hidden"></div>
    </div>
    <div class="rr-keys">
      <span><b>A D</b> move · <b>Shift</b> run</span><span><b>J</b> punch</span><span><b>K</b> kick</span><span><b>L</b> grapple / submission on a downed rival</span>
      <span>In a grapple: <b>J</b> suplex · <b>K</b> slam · <b>L</b> whip into the ropes · <b>E</b> signature (half momentum) or finisher (full)</span>
      <span><b>P</b> pin a downed rival · <b>W</b> in a corner to climb, then <b>J</b> to dive · mash <b>J</b> to kick out or escape</span>
    </div>
  </div>`;
  const $ = (q) => root.querySelector(q);
  const canvas = $('canvas'), c = canvas.getContext('2d');
  let st = null, prev = null, recvAt = 0, keys = {}, raf = 0, lastSend = 0, flash = 0, shake = 0;
  const pops = [], sparks = [];
  const name = (id) => (room.players[id] ? room.players[id].name : 'Wrestler');
  const colorOf = (id) => (room.players[id] ? room.players[id].color : '#9a94c9');
  const kd = (e) => {
    if (/INPUT|TEXTAREA/.test(e.target.tagName)) return;
    if (['ArrowLeft', 'ArrowRight', 'Space'].includes(e.code)) e.preventDefault();
    if (!keys[e.code]) {
      const map = { KeyJ: 'J', KeyK: 'K', KeyL: 'L', KeyE: 'E', KeyW: 'W', ArrowUp: 'W', KeyP: 'P', Space: 'J' };
      if (map[e.code]) room.send({ t: 'rr-act', a: map[e.code] });
    }
    keys[e.code] = true; sendIn();
  };
  const ku = (e) => { keys[e.code] = false; sendIn(); };
  window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
  // Touch screens: stick walks (up climbs a corner), buttons for every move.
  const untouch = mountTouch(canvas.parentElement, {
    stick: { left: 'KeyA', right: 'KeyD', up: 'KeyW', down: null },
    buttons: [
      { label: 'PUNCH', code: 'KeyJ', accent: '#00f0ff' },
      { label: 'KICK', code: 'KeyK', accent: '#ff2bd6' },
      { label: 'GRAB', code: 'KeyL', accent: '#b6ff3b' },
      { label: 'SPECIAL', code: 'KeyE', accent: '#ffb020' },
      { label: 'PIN', code: 'KeyP', accent: '#a56bff' },
      { label: 'RUN', code: 'ShiftLeft', accent: '#9a94c9' },
    ],
  });
  function sendIn() { lastSend = performance.now(); room.send({ t: 'rr-in', mx: (keys.KeyD || keys.ArrowRight ? 1 : 0) - (keys.KeyA || keys.ArrowLeft ? 1 : 0), r: !!(keys.ShiftLeft || keys.ShiftRight) }); }

  // crowd
  const crowd = Array.from({ length: 90 }, (_, i) => ({ x: (i * 97) % RW, y: 150 + ((i * 53) % 170), h: 26 + (i % 5) * 4, ph: i * 0.7, col: ['#2a2560', '#3a3478', '#241f55'][i % 3] }));
  function drawArena(now) {
    const g = c.createLinearGradient(0, 0, 0, VH); g.addColorStop(0, '#07061a'); g.addColorStop(1, '#1a0d33'); c.fillStyle = g; c.fillRect(-20, -20, VW + 40, VH + 40);
    // spotlights
    for (const [x, col] of [[300, '#ff2bd6'], [700, '#00f0ff'], [1100, '#b6ff3b']]) {
      const sway = Math.sin(now / 1500 + x) * 160;
      const lg = c.createLinearGradient(x * SC, 0, (x + sway) * SC, MAT * SC); lg.addColorStop(0, col + '55'); lg.addColorStop(1, col + '00');
      c.fillStyle = lg; c.beginPath(); c.moveTo((x - 20) * SC, 0); c.lineTo((x + 20) * SC, 0); c.lineTo((x + sway + 140) * SC, MAT * SC); c.lineTo((x + sway - 140) * SC, MAT * SC); c.closePath(); c.fill();
    }
    for (const p of crowd) { const j = Math.max(0, Math.sin(now / 300 + p.ph)) * (flash ? 10 : 4); c.fillStyle = p.col; c.beginPath(); c.arc(p.x * SC, (p.y - j) * SC, 9, 0, 7); c.fill(); c.fillRect(p.x * SC - 9, (p.y - j) * SC, 18, p.h * SC); }
    if (Math.random() < 0.08 + flash * 0.4) { c.fillStyle = '#ffffff'; c.globalAlpha = 0.8; c.fillRect(Math.random() * VW, (150 + Math.random() * 170) * SC, 3, 3); c.globalAlpha = 1; }
    // ring apron
    c.fillStyle = '#13102e'; c.fillRect(POST_L * SC, MAT * SC, (POST_R - POST_L) * SC, 120 * SC);
    c.fillStyle = '#2a2560'; c.fillRect(POST_L * SC, MAT * SC, (POST_R - POST_L) * SC, 14 * SC);
    c.font = '900 34px Orbitron, sans-serif'; c.textAlign = 'center'; c.fillStyle = '#7b2cff55'; c.fillText('RING RUMBLE', RW / 2 * SC, (MAT + 80) * SC);
    // posts + turnbuckles
    for (const x of [POST_L, POST_R]) {
      c.fillStyle = '#3a3478'; c.fillRect((x - 7) * SC, (MAT - 170) * SC, 14 * SC, 170 * SC);
      for (const [k, col] of [[0, '#ff2bd6'], [1, '#00f0ff'], [2, '#b6ff3b']]) { c.fillStyle = col; c.fillRect((x - 10) * SC, (MAT - 160 + k * 42) * SC, 20 * SC, 16 * SC); }
    }
  }
  function drawRopes(front) {
    for (let k = 0; k < 3; k++) {
      const y = MAT - 152 + k * 42 + 8, col = ['#ff2bd6', '#00f0ff', '#b6ff3b'][k];
      c.strokeStyle = col + (front ? 'cc' : '55'); c.lineWidth = front ? 4 : 3; c.shadowColor = col; c.shadowBlur = front ? 10 : 0;
      c.beginPath(); c.moveTo(POST_L * SC, (y + (front ? 6 : -6)) * SC); c.lineTo(POST_R * SC, (y + (front ? 6 : -6)) * SC); c.stroke();
    }
    c.shadowBlur = 0;
  }
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (performance.now() - lastSend > 120) sendIn();
    c.save();
    if (shake > 0) { c.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake); shake *= 0.86; if (shake < 0.5) shake = 0; }
    flash = Math.max(0, flash - 0.02);
    drawArena(now);
    drawRopes(false);
    if (st) {
      const t = Math.min(1, (Date.now() - recvAt) / SEND);
      // draw lying/moved wrestlers first
      const order = [...st.pl].sort((a, b) => (['down', 'moved', 'held', 'pinned'].includes(b[11]) ? 1 : 0) - (['down', 'moved', 'held', 'pinned'].includes(a[11]) ? 1 : 0));
      for (const p of order) {
        const o = prev && prev.pl.find((q) => q[0] === p[0]);
        const x = o ? o[2] + (p[2] - o[2]) * t : p[2], yo = o ? o[3] + (p[3] - o[3]) * t : p[3], rot = o ? o[10] + (p[10] - o[10]) * t : p[10];
        const S = STYLES[p[1]];
        let pose = p[8], r = rot;
        if (pose === 'down' || pose === 'pinned' || pose === 'held') { r = -PI / 2 * p[4]; pose = 'idle'; }
        if (pose === 'getup') { r = -PI / 2 * p[4] * Math.max(0, 1 - (p[9] + Date.now() - recvAt) / 600); pose = 'idle'; }
        c.save(); c.translate(x * SC, (MAT + yo) * SC); c.scale(SC, SC);
        if (r && Math.abs(Math.abs(r) - PI / 2) < 0.01 && p[8] !== 'moved') c.translate(0, -8);
        drawWrestler(c, { col: S.col, style: p[1], pose, t: p[9] + (Date.now() - recvAt), face: p[4], rot: r });
        c.restore();
        c.font = '700 13px "Chakra Petch", sans-serif'; c.textAlign = 'center'; c.fillStyle = colorOf(p[0]);
        if (!['down', 'moved', 'held', 'pinned'].includes(p[11])) {
          c.fillText(name(p[0]), x * SC, (MAT + yo - 150) * SC);
          // team mode: a coloured marker over each wrestler's head
          if (p[15] != null) { c.fillStyle = RR_TEAMS[p[15]].col; c.beginPath(); c.moveTo(x * SC - 7, (MAT + yo - 170) * SC); c.lineTo(x * SC + 7, (MAT + yo - 170) * SC); c.lineTo(x * SC, (MAT + yo - 160) * SC); c.fill(); }
        }
      }
    }
    drawRopes(true);
    for (let i = sparks.length - 1; i >= 0; i--) {
      const s = sparks[i]; s.life -= 1 / 60; if (s.life <= 0) { sparks.splice(i, 1); continue; }
      s.x += s.vx / 60; s.y += s.vy / 60; s.vy += 700 / 60;
      c.fillStyle = s.col; c.globalAlpha = Math.min(1, s.life * 2); c.fillRect(s.x * SC, s.y * SC, 4, 4); c.globalAlpha = 1;
    }
    c.font = '900 18px Orbitron, sans-serif'; c.textAlign = 'center';
    for (let i = pops.length - 1; i >= 0; i--) { const f = pops[i], tt = (performance.now() - f.t) / 700; if (tt > 1) { pops.splice(i, 1); continue; } c.fillStyle = '#fff'; c.globalAlpha = 1 - tt; c.fillText(f.v, f.x * SC, (f.y - tt * 40) * SC); c.globalAlpha = 1; }
    c.restore();
  }
  raf = requestAnimationFrame(frame);

  function call(text, big) { const el = $('.rr-call'); el.textContent = text; el.className = 'rr-call show' + (big ? ' big' : ''); clearTimeout(el.t); el.t = setTimeout(() => { el.className = 'rr-call'; }, big ? 1800 : 1100); }
  function feed(html) { const el = document.createElement('div'); el.innerHTML = html; $('.rr-feed').prepend(el); while ($('.rr-feed').children.length > 4) $('.rr-feed').lastChild.remove(); setTimeout(() => el.remove(), 5000); }
  function hud() {
    $('.rr-bars').innerHTML = st.pl.map((p) => {
      const [id, style, , , , hp, max, mom] = p, S = STYLES[style];
      const tm = p[15] != null ? `<span class="rr-team" style="color:${RR_TEAMS[p[15]].col}">● ${RR_TEAMS[p[15]].name}</span> ` : '';
      return `<div class="rr-bar" style="--c:${colorOf(id)}"><b>${tm}${esc(name(id))}</b><span>${S.name} · ${S.role}</span><div class="hp"><i style="width:${(hp / max) * 100}%"></i></div><div class="mom ${mom >= 100 ? 'full' : mom >= 50 ? 'half' : ''}"><i style="width:${mom}%"></i></div><em>${mom >= 100 ? 'FINISHER READY' : mom >= 50 ? 'SIGNATURE READY' : 'MOMENTUM'}</em></div>`;
    }).join('');
    const me = st.pl.find((p) => p[0] === room.myId);
    let prompt = '';
    if (st.phase === 'intro') prompt = 'GET READY…';
    else if (me) {
      if (me[11] === 'pinned') prompt = `MASH J TO KICK OUT! ${Math.min(100, me[14])}%`;
      else if (me[11] === 'held') prompt = 'MASH J TO ESCAPE!';
      else if (me[11] === 'hold') prompt = 'MASH J TO TIGHTEN THE HOLD';
      else if (me[11] === 'grapple') prompt = 'J suplex · K slam · L whip' + (me[7] >= 100 ? ' · E FINISHER!' : me[7] >= 50 ? ' · E signature' : '');
      else if (me[11] === 'perch') prompt = 'J TO DIVE!';
    }
    $('.rr-prompt').textContent = prompt;
    const pinner = st.pl.find((p) => p[12] >= 0), holder = st.pl.find((p) => p[13] >= 0);
    $('.rr-count').innerHTML = pinner ? `<b>${pinner[12] || ''}</b>` : holder ? `<div class="rr-sub"><span>SUBMISSION</span><div><i style="width:${Math.max(0, Math.min(100, holder[13]))}%"></i></div></div>` : '';
  }
  const off = room.on((msg) => {
    if (msg.t !== 'rr-state') return;
    if (st && st.game !== msg.game) $('.hud-overlay').classList.add('hidden');
    prev = st && st.game === msg.game ? st : null; st = msg; recvAt = Date.now();
    watching(!msg.pl.some((p) => p[0] === room.myId));
    for (const f of msg.fx) {
      if (f.k === 'hit') { pops.push({ x: f.x, y: f.y, v: f.v, t: performance.now() }); for (let i = 0; i < 6; i++) sparks.push({ x: f.x, y: f.y, vx: (Math.random() - 0.5) * 500, vy: -Math.random() * 400, life: 0.35, col: '#fff' }); shake = Math.max(shake, 4); }
      if (f.k === 'slam') { shake = f.fin ? 22 : 12; flash = f.fin ? 1 : 0.4; for (let i = 0; i < (f.fin ? 40 : 16); i++) sparks.push({ x: f.x, y: MAT, vx: (Math.random() - 0.5) * 900, vy: -Math.random() * 600, life: 0.5, col: f.fin ? '#ffb020' : '#9a94c9' }); }
      if (f.k === 'move') { call(f.name.toUpperCase(), f.fin || f.name === 'REVERSAL!'); feed(`<b style="color:${colorOf(f.by)}">${esc(name(f.by))}</b> <span class="muted">${esc(f.name)}</span>`); }
      if (f.k === 'count') call(['', 'ONE…', 'TWO…', 'THREE!'][f.n] || '', f.n === 3);
      if (f.k === 'kickout') { call('KICK OUT!', true); feed(`<b style="color:${colorOf(f.by)}">${esc(name(f.by))}</b> <span class="muted">kicked out</span>`); }
      if (f.k === 'escape') call('ESCAPED!', true);
      if (f.k === 'pin') call('THE COVER…');
      if (f.k === 'win') call(f.how === 'submission' ? 'TAPS OUT!' : f.how === 'pinfall' ? '1… 2… 3!' : 'WINNER', true);
    }
    hud();
    if (msg.phase === 'over' && msg.winner) {
      const ov = $('.hud-overlay'); if (!ov.classList.contains('hidden')) return;
      setTimeout(() => {
        const myTeam = (msg.pl.find((p) => p[0] === room.myId) || [])[15];
        const title = msg.winTeam != null ? (myTeam === msg.winTeam ? 'YOUR TEAM WINS!' : `TEAM ${RR_TEAMS[msg.winTeam].name.toUpperCase()} WINS`)
          : msg.winner === room.myId ? 'YOU WIN!' : esc(name(msg.winner).toUpperCase()) + ' WINS';
        ov.innerHTML = `<div class="hud-card"><h2>${title}</h2><p class="muted">${msg.winTeam != null ? esc(name(msg.winner)) + ' got the fall, ' : ''}by ${esc(msg.how)}</p>
          ${room.isHost ? '<button class="btn primary rr-again">REMATCH</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
        ov.classList.remove('hidden');
        const a = ov.querySelector('.rr-again'); if (a) a.onclick = () => room.send({ t: 'rr-again' });
      }, 2200);
    }
  });
  return () => { off(); untouch(); cancelAnimationFrame(raf); window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku); };
}
