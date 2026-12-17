// Blast Arena: first-person arena shooter (free-for-all).
// Each player moves and aims on their own machine and reports hits; the host owns
// health, kills, respawns, grenades and the match clock. Rendering uses three.js,
// loaded only when the game starts.
import {
  PHYS, HP, RESPAWN_MS, WEAPONS, THROWABLES, loadoutOf, dmgAt, maxShotDmg, mapById, pickSpawn,
  moveBody, stepProj, rayMap, rayBox, playerBoxes, blastDmg, freeAt,
} from './arena-data.js';

const SEND_MS = 50;
const MATCH_SECS = { 60: 180, 90: 300, 120: 480 };
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const NEON = { cyan: '#00f0ff', magenta: '#ff2bd6', lime: '#b6ff3b', amber: '#ffb020', violet: '#7b2cff' };
const fmtClock = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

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
  const map = mapById(settings?.arena);
  const limit = +settings?.kills || 20;
  const dur = (MATCH_SECS[settings?.time] || 300) * 1000;
  const picks = settings?.picks || {};
  const P = {};               // id -> { hp, alive, k, d, s:[x,y,z,yaw,pitch,slot,crouch], lastHit, respawnAt, streak }
  let projs = [], pid = 0, endsAt = 0, over = false, lastWinner = null;
  const loadouts = () => Object.fromEntries(Object.keys(room.players).map((id) => [id, loadoutOf(picks[id])]));

  const others = (id) => Object.entries(P).filter(([k, p]) => k !== id && p.alive && p.s).map(([, p]) => p.s);
  function spawn(id) {
    const p = P[id] || (P[id] = { k: 0, d: 0 });
    const sp = pickSpawn(map, others(id));
    Object.assign(p, { hp: HP, alive: true, s: [sp[0], sp[1], sp[2], sp[3], 0, 1, 0], lastHit: 0, respawnAt: 0, streak: 0, spawnAt: Date.now() });
    room.broadcast({ t: 'ba-spawn', id, p: sp });
  }
  function begin() {
    over = false; projs = [];
    for (const id of Object.keys(P)) delete P[id];
    endsAt = Date.now() + dur;
    room.broadcast({ t: 'ba-setup', map: map.id, limit, dur, loadouts: loadouts() });
    for (const id of Object.keys(room.players)) spawn(id);
  }
  function hurt(to, from, amount, w, head) {
    const v = P[to];
    if (!v || !v.alive || over || amount <= 0) return;
    if (Date.now() - v.spawnAt < 1500) return;               // spawn protection
    v.hp = Math.max(0, v.hp - amount); v.lastHit = Date.now();
    room.broadcast({ t: 'ba-dmg', to, from, hp: Math.round(v.hp), at: P[from] && P[from].s ? P[from].s.slice(0, 3) : null });
    if (v.hp > 0) return;
    v.alive = false; v.d++; v.respawnAt = Date.now() + RESPAWN_MS; v.streak = 0;
    const k = P[from];
    if (k && from !== to) { k.k++; k.streak = (k.streak || 0) + 1; }
    room.broadcast({ t: 'ba-kill', k: from, v: to, w, head: !!head, streak: k && from !== to ? k.streak : 0 });
    if (k && from !== to && k.k >= limit) end(from);
  }
  function end(winner) {
    if (over) return;
    over = true; lastWinner = winner;
    room.result?.(winner ? [winner] : []);
    room.broadcast({ t: 'ba-over', winner, sc: scores() });
  }
  const scores = () => Object.fromEntries(Object.entries(P).map(([id, p]) => [id, [p.k, p.d]]));

  // A player's game says hello when it has loaded: on a first join, after a refresh, or
  // when arriving mid-match. New players spawn in; returning players get their body back.
  function hello(from) {
    if (!room.players[from]) return;
    room.sendTo(from, { t: 'ba-setup', map: map.id, limit, dur, loadouts: loadouts() });
    const p = P[from];
    if (over) { room.sendTo(from, { t: 'ba-over', winner: lastWinner, sc: scores() }); return; }
    if (!p) spawn(from);
    else if (p.alive && p.s) room.sendTo(from, { t: 'ba-spawn', id: from, p: [p.s[0], p.s[1], p.s[2], p.s[3]], hp: Math.round(p.hp) });
  }
  const off = room.onHost((msg, from) => {
    if (msg.t === 'ba-hi') { hello(from); return; }
    if (msg.t === 'ba-again' && from === room.myId && over) { begin(); return; }
    if (msg.t === 'left') { delete P[from]; return; }
    if (over) return;
    const me = P[from];
    if (!me) return;
    if (msg.t === 'ba-st' && Array.isArray(msg.s) && me.alive) me.s = msg.s.slice(0, 7).map((v) => +v || 0);
    if (msg.t === 'ba-hit' && me.alive && P[msg.to]) {
      const w = WEAPONS[msg.w];
      if (w) hurt(msg.to, from, Math.min(+msg.dmg || 0, maxShotDmg(w)), msg.w, msg.head);
    }
    if (msg.t === 'ba-shot' && me.alive) room.broadcast({ t: 'ba-fx', from, o: msg.o, e: msg.e, w: msg.w });
    if (msg.t === 'ba-throw' && me.alive && THROWABLES[msg.k] && Array.isArray(msg.p) && Array.isArray(msg.v)) {
      const T = THROWABLES[msg.k];
      const pr = { id: ++pid, from, k: msg.k, x: +msg.p[0], y: +msg.p[1], z: +msg.p[2], vx: +msg.v[0], vy: +msg.v[1], vz: +msg.v[2], born: Date.now(), stick: !!T.stick, stuck: false, armedAt: 0 };
      projs.push(pr);
      room.broadcast({ t: 'ba-throw', id: pr.id, from, k: msg.k, p: [pr.x, pr.y, pr.z], v: [pr.vx, pr.vy, pr.vz] });
    }
  });

  let last = Date.now();
  const tick = setInterval(() => {
    const now = Date.now(), dt = Math.min(0.1, (now - last) / 1000); last = now;
    if (!over && now >= endsAt) {
      const best = Object.entries(P).sort((a, b) => b[1].k - a[1].k || a[1].d - b[1].d)[0];
      end(best ? best[0] : null);
    }
    if (!over) {
      for (const [id, p] of Object.entries(P)) {
        if (!room.players[id]) { delete P[id]; continue; }
        if (!p.alive && now >= p.respawnAt) spawn(id);
        if (p.alive && p.hp < HP && now - p.lastHit > 5000) p.hp = Math.min(HP, p.hp + 25 * dt);
      }
      for (const pr of projs) {
        const T = THROWABLES[pr.k];
        const touched = stepProj(pr, dt, map.boxes);
        if (touched && pr.stick && !pr.armedAt) pr.armedAt = now;
        const age = (now - pr.born) / 1000;
        const boom = (T.impact && touched) || (T.stick ? (pr.armedAt && now - pr.armedAt >= T.fuse * 1000) || age > T.maxFuse : age >= T.fuse) || age > (T.maxFuse || 6);
        if (boom) explode(pr);
      }
      projs = projs.filter((p) => !p.done);
    }
    const pl = {};
    for (const [id, p] of Object.entries(P)) if (p.s) pl[id] = [...p.s.map((v) => Math.round(v * 100) / 100), Math.round(p.hp), p.alive ? 1 : 0];
    room.broadcast({ t: 'ba-state', pl, sc: scores(), left: Math.max(0, endsAt - now), lim: limit });
  }, SEND_MS);

  function explode(pr) {
    pr.done = true;
    const T = THROWABLES[pr.k];
    room.broadcast({ t: 'ba-boom', id: pr.id, k: pr.k, p: [pr.x, pr.y, pr.z] });
    for (const [id, p] of Object.entries(P)) {
      if (!p.alive || !p.s) continue;
      const c = [p.s[0], p.s[1] + 0.9, p.s[2]];
      const d = Math.hypot(c[0] - pr.x, c[1] - pr.y, c[2] - pr.z);
      let dmg = blastDmg(T, d);
      if (dmg <= 0) continue;
      const dir = [(c[0] - pr.x) / (d || 1), (c[1] - pr.y) / (d || 1), (c[2] - pr.z) / (d || 1)];
      if (rayMap([pr.x, pr.y + 0.2, pr.z], dir, map.boxes, d) < d - 0.3) dmg *= 0.35;   // cover softens blasts
      if (id === pr.from) dmg *= 0.5;
      hurt(id, pr.from, Math.round(dmg), pr.k, false);
    }
  }

  begin();
  return () => { clearInterval(tick); off(); };
}

/* ============================ CLIENT ============================ */
function runClient(room, root, settings) {
  let dead = false;
  const cleanups = [];
  root.innerHTML = `
  <div class="ba3">
    <div class="ba3-wrap">
      <div class="ba3-view"></div>
      <div class="ba3-scope hidden"></div>
      <div class="ba3-vignette"></div>
      <div class="ba3-cross"><i></i><i></i><i></i><i></i></div>
      <div class="ba3-hitmark"></div>
      <div class="hud-tl"><div class="hud-pill ba3-clock">5:00</div><ol class="hud-board"></ol></div>
      <div class="hud-center ba3-banner"></div>
      <div class="hud-feed ba3-feed"></div>
      <div class="ba-hp"><span>HP</span><div><i></i></div><b>100</b></div>
      <div class="ba3-ammo"><div class="ba3-wname"></div><div class="ba3-mag"><b>30</b><span>/ 30</span></div><div class="ba3-slots"></div></div>
      <div class="ba3-board hidden"></div>
      <div class="ba3-dead hidden"></div>
      <div class="hud-overlay ba3-over hidden"></div>
      <div class="hud-overlay ba3-click"><div class="hud-card"><h2>BLAST ARENA</h2><p class="muted">Loading the arena…</p></div></div>
    </div>
    <p class="muted hud-help">Click to lock the mouse · WASD move · Space jump · Shift or C crouch · Click shoot · Right click aim/scope · R reload · 1 / 2 or wheel switch gun · G or Q throw · Tab scores · Esc frees the mouse</p>
  </div>`;
  const $ = (s) => root.querySelector(s);
  const view = $('.ba3-view'), wrap = $('.ba3-wrap');
  const clickCard = $('.ba3-click');

  // Buffer game messages until three.js has loaded, so the first spawn isn't missed.
  const queue = []; let handler = null;
  const offEarly = room.on((m) => (handler ? handler(m) : queue.push(m)));
  cleanups.push(offEarly);
  import('/vendor/three.module.min.js').then((THREE) => { if (!dead) cleanups.push(game(THREE)); })
    .catch((e) => { clickCard.querySelector('p').textContent = 'Could not load 3D graphics: ' + e.message; });

  function game(THREE) {
    /* ---------- state ---------- */
    let map = mapById(settings?.arena);
    let loadouts = {};
    let limit = +settings?.kills || 20;
    let timeLeft = 0, overMsg = null;
    const me = { x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, ground: true, h: PHYS.H, yaw: 0, pitch: 0, alive: false, hp: HP, crouch: false };
    const others = {};          // id -> { t:[...], x,y,z,yaw,pitch,slot,crouch,hp,alive, obj }
    let scores = {};
    let recoilP = 0, slot = 1, ammo = {}, throwsLeft = 0, reloadUntil = 0, nextShot = 0, aiming = false, firing = false, recoil = 0, kickAnim = 0, bob = 0;
    let shake = 0, hurtFlash = 0, hitFlash = 0, killedBy = null, respawnAt = 0;
    const myLoadout = () => loadouts[room.myId] || loadoutOf((settings?.picks || {})[room.myId]);
    const curW = () => { const l = myLoadout(); return slot === 1 ? l.primary : l.secondary; };

    /* ---------- renderer ---------- */
    const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    view.appendChild(renderer.domElement);
    const canvas = renderer.domElement;
    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(78, 16 / 9, 0.05, 400);
    camera.rotation.order = 'YXZ';
    scene.add(camera);
    let vmCam = null;
    const resize = () => {
      const w = wrap.clientWidth, h = Math.round(Math.min(w * 9 / 16, window.innerHeight - 190));
      renderer.setSize(w, Math.max(320, h)); camera.aspect = w / Math.max(320, h); camera.updateProjectionMatrix();
      if (vmCam) { vmCam.aspect = camera.aspect; vmCam.updateProjectionMatrix(); }
    };
    resize();
    window.addEventListener('resize', resize);

    /* ---------- world ---------- */
    let world = null;
    const texCache = {};
    // Dark sci-fi panel with a lighter seam, tiled every 2 m.
    function panelTexture(base, seam) {
      const key = base + seam;
      if (texCache[key]) return texCache[key];
      const cv = document.createElement('canvas'); cv.width = cv.height = 128;
      const c = cv.getContext('2d');
      c.fillStyle = base; c.fillRect(0, 0, 128, 128);
      c.strokeStyle = seam; c.lineWidth = 4; c.strokeRect(2, 2, 124, 124);
      c.globalAlpha = 0.5; c.lineWidth = 2; c.beginPath(); c.moveTo(64, 2); c.lineTo(64, 30); c.moveTo(64, 98); c.lineTo(64, 126); c.stroke();
      c.globalAlpha = 0.25; c.fillStyle = seam; c.fillRect(12, 12, 20, 6);
      const t = new THREE.CanvasTexture(cv);
      t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
      return (texCache[key] = t);
    }
    // Scale box UVs so the panel texture tiles at a fixed world size.
    function tileUVs(g, w, h, d) {
      const uv = g.attributes.uv, dims = [[d, h], [d, h], [w, d], [w, d], [w, h], [w, h]];
      for (let f = 0; f < 6; f++) for (let i = 0; i < 4; i++) {
        const k = f * 4 + i; uv.setXY(k, uv.getX(k) * dims[f][0] / 2, uv.getY(k) * dims[f][1] / 2);
      }
      uv.needsUpdate = true;
    }
    function buildWorld() {
      if (world) { scene.remove(world); world.traverse((o) => { o.geometry && o.geometry.dispose(); }); }
      world = new THREE.Group();
      scene.background = new THREE.Color('#07061a');
      scene.fog = new THREE.Fog(map.sky, 30, 120);
      world.add(new THREE.HemisphereLight('#a49cff', '#1a1440', 0.9));
      const sun = new THREE.DirectionalLight('#ffffff', 1.1); sun.position.set(20, 40, 12); world.add(sun);
      // floor
      const floorTex = panelTexture('#0f0c28', '#1d1850'); floorTex.repeat.set(map.W / 2, map.D / 2);
      const floor = new THREE.Mesh(new THREE.PlaneGeometry(map.W, map.D), new THREE.MeshLambertMaterial({ color: '#ffffff', map: floorTex }));
      floor.rotation.x = -Math.PI / 2; world.add(floor);
      const grid = new THREE.GridHelper(Math.max(map.W, map.D), Math.max(map.W, map.D) / 2, map.accent, '#241f55');
      grid.material.transparent = true; grid.material.opacity = 0.22; grid.position.y = 0.01; world.add(grid);
      // sky glow ring
      const sky = new THREE.Mesh(new THREE.SphereGeometry(180, 24, 12), new THREE.MeshBasicMaterial({ color: map.sky, side: THREE.BackSide, fog: false }));
      world.add(sky);
      const mats = {};
      const mat = (c, y) => {
        const key = c + (y > 5 ? 'h' : '');
        return mats[key] || (mats[key] = new THREE.MeshLambertMaterial({ map: panelTexture('#1a1740', new THREE.Color('#2a2560').lerp(new THREE.Color(NEON[c] || '#7b2cff'), 0.35).getStyle()), emissive: new THREE.Color(NEON[c] || '#7b2cff'), emissiveIntensity: 0.025 }));
      };
      const lineMats = {};
      for (const b of map.boxes) {
        const w = b.x1 - b.x0, h = b.y1 - b.y0, d = b.z1 - b.z0;
        const g = new THREE.BoxGeometry(w, h, d);
        tileUVs(g, w, h, d);
        const m = new THREE.Mesh(g, mat(b.c, h));
        m.position.set((b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2);
        world.add(m);
        const col = NEON[b.c] || '#7b2cff';
        const lm = lineMats[col] || (lineMats[col] = new THREE.LineBasicMaterial({ color: col, transparent: true, opacity: 0.85 }));
        const e = new THREE.LineSegments(new THREE.EdgesGeometry(g), lm);
        e.position.copy(m.position); world.add(e);
      }
      scene.add(world);
    }
    buildWorld();

    /* ---------- models ---------- */
    const partMat = {};
    const gunMat = (part, accent, overlay) => {
      const key = part + accent + (overlay ? 'o' : '');
      if (partMat[key]) return partMat[key];
      const m = part === 'a' ? new THREE.MeshBasicMaterial({ color: accent }) : new THREE.MeshLambertMaterial({ color: part === 'b' ? '#6a62c8' : '#3a3480', emissive: '#16123a' });
      return (partMat[key] = m);
    };
    function gunModel(shape, accent, overlay) {
      const g = new THREE.Group();
      for (const [x, y, l, h, d, p] of shape) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(l / 100, h / 100, d / 100), gunMat(p, accent, overlay));
        m.position.set((x + l / 2) / 100, (y + h / 2) / 100, 0);
        g.add(m);
      }
      return g;
    }
    // first-person viewmodel
    // The viewmodel lives in its own scene, drawn on top with a fixed FOV so it never clips walls.
    const vmScene = new THREE.Scene();
    vmCam = new THREE.PerspectiveCamera(65, camera.aspect, 0.01, 10);
    vmScene.add(new THREE.HemisphereLight('#c9c4ff', '#2a2260', 1.6));
    const vmSun = new THREE.DirectionalLight('#ffffff', 1.2); vmSun.position.set(1, 2, 1); vmScene.add(vmSun);
    const vm = new THREE.Group(); vmScene.add(vm);
    const vmLight = new THREE.PointLight('#ffffff', 0, 6); vmScene.add(vmLight); vmLight.position.set(0.3, -0.1, -0.8);
    let vmGun = null, vmKey = '';
    const flash = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), new THREE.MeshBasicMaterial({ color: '#fff6c0', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
    vm.add(flash);
    function setViewModel() {
      const id = curW(), key = id;
      if (key === vmKey) return;
      vmKey = key;
      if (vmGun) vm.remove(vmGun);
      const w = WEAPONS[id];
      vmGun = gunModel(w.shape, w.color, true);
      vmGun.rotation.y = Math.PI / 2 + 0.06;  // shapes point +x, the camera looks -z
      vmGun.scale.setScalar(0.58);
      vm.add(vmGun);
      let len = 0; for (const [x, , l] of w.shape) len = Math.max(len, x + l);
      flash.position.set(0, 0.035, -len * 0.0058 - 0.02);
      flash.userData.base = flash.position.clone();
    }

    const nameSprite = (text, color) => {
      const cv = document.createElement('canvas'); cv.width = 256; cv.height = 64;
      const c = cv.getContext('2d');
      c.font = '700 30px "Chakra Petch", sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillStyle = 'rgba(7,6,26,.65)'; const w = Math.min(250, c.measureText(text).width + 24); c.beginPath(); c.roundRect(128 - w / 2, 10, w, 44, 12); c.fill();
      c.fillStyle = color; c.fillText(text, 128, 33);
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(cv), depthTest: false, transparent: true }));
      s.scale.set(1.6, 0.4, 1); s.renderOrder = 998; return s;
    };
    function avatar(id) {
      const p = room.players[id] || { name: '?', color: '#00f0ff' };
      const g = new THREE.Group();
      const col = new THREE.Color(p.color);
      const bodyM = new THREE.MeshLambertMaterial({ color: new THREE.Color('#2a2560').lerp(col, 0.35), emissive: col, emissiveIntensity: 0.25 });
      const body = new THREE.Mesh(new THREE.BoxGeometry(0.72, 1.0, 0.44), bodyM); body.position.y = 0.95; g.add(body);
      const legs = new THREE.Mesh(new THREE.BoxGeometry(0.6, 0.5, 0.36), new THREE.MeshLambertMaterial({ color: '#1a1640' })); legs.position.y = 0.25; g.add(legs);
      const head = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.46, 0.46), bodyM); head.position.y = 1.52; g.add(head);
      const visor = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.12, 0.05), new THREE.MeshBasicMaterial({ color: p.color })); visor.position.set(0, 1.55, -0.24); g.add(visor);
      const edge = new THREE.LineSegments(new THREE.EdgesGeometry(body.geometry), new THREE.LineBasicMaterial({ color: p.color })); edge.position.copy(body.position); g.add(edge);
      const tag = nameSprite(p.name, p.color); tag.position.y = 2.15; g.add(tag);
      const gunHolder = new THREE.Group(); gunHolder.position.set(0.28, 1.15, -0.3); g.add(gunHolder);
      scene.add(g);
      return { g, body, head, visor, edge, legs, gunHolder, gunKey: '' };
    }
    function setAvatarGun(o, id, s) {
      const l = loadouts[id] || loadoutOf(null);
      const wid = s === 2 ? l.secondary : l.primary;
      if (o.obj.gunKey === wid) return;
      o.obj.gunKey = wid;
      o.obj.gunHolder.clear();
      const m = gunModel(WEAPONS[wid].shape, WEAPONS[wid].color, false);
      m.rotation.y = Math.PI / 2; m.scale.setScalar(1.1);
      o.obj.gunHolder.add(m);
    }

    /* ---------- effects ---------- */
    const fx = [];
    const tracerMat = {};
    function tracer(o, e, color) {
      const g = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...o), new THREE.Vector3(...e)]);
      const m = tracerMat[color] || (tracerMat[color] = new THREE.LineBasicMaterial({ color, transparent: true }));
      const l = new THREE.Line(g, m.clone()); scene.add(l);
      fx.push({ o: l, life: 0.09, max: 0.09, fade: true });
    }
    function spark(p, color, n = 6, speed = 4) {
      for (let i = 0; i < n; i++) {
        const m = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.06, 0.06), new THREE.MeshBasicMaterial({ color, transparent: true }));
        m.position.set(...p); scene.add(m);
        fx.push({ o: m, life: 0.35, max: 0.35, fade: true, v: [(Math.random() - 0.5) * speed, Math.random() * speed, (Math.random() - 0.5) * speed] });
      }
    }
    function explosionFx(p, k) {
      const T = THROWABLES[k];
      const ball = new THREE.Mesh(new THREE.SphereGeometry(1, 20, 14), new THREE.MeshBasicMaterial({ color: T.color, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      ball.position.set(...p); scene.add(ball);
      fx.push({ o: ball, life: 0.5, max: 0.5, grow: T.radius, fade: true });
      const core = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 10), new THREE.MeshBasicMaterial({ color: '#fff3c4', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      core.position.set(...p); scene.add(core);
      fx.push({ o: core, life: 0.25, max: 0.25, grow: T.radius * 0.5, fade: true });
      const light = new THREE.PointLight(T.color, 30, T.radius * 4); light.position.set(...p); scene.add(light);
      fx.push({ o: light, life: 0.4, max: 0.4, light: 30 });
      spark(p, T.color, 18, 12);
      const d = Math.hypot(me.x - p[0], me.y - p[1], me.z - p[2]);
      shake = Math.max(shake, Math.max(0, 1 - d / (T.radius * 3)) * 0.6);
      sfx.boom(d);
    }
    const projMeshes = {};      // id -> { p, mesh, born, k }

    /* ---------- sound ---------- */
    const sfx = (() => {
      let ac = null, noise = null;
      const ctx = () => {
        if (!ac) { try { ac = new AudioContext(); const b = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = b.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; noise = b; } catch { return null; } }
        return ac;
      };
      const burst = (freq, dur, vol, q = 1) => {
        const a = ctx(); if (!a || a.state !== 'running') { a && a.resume && a.resume(); return; }
        const s = a.createBufferSource(); s.buffer = noise;
        const f = a.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q;
        const g = a.createGain(); g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
        s.connect(f); f.connect(g); g.connect(a.destination); s.start(); s.stop(a.currentTime + dur);
      };
      const blip = (freq, dur, vol) => {
        const a = ctx(); if (!a || a.state !== 'running') return;
        const o = a.createOscillator(); o.type = 'square'; o.frequency.value = freq;
        const g = a.createGain(); g.gain.setValueAtTime(vol, a.currentTime); g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
        o.connect(g); g.connect(a.destination); o.start(); o.stop(a.currentTime + dur);
      };
      const tone = { ar: 1400, smg: 2000, shotgun: 600, sniper: 900, lmg: 1100, pistol: 1800, revolver: 800, mpistol: 2300 };
      return {
        unlock: () => { const a = ctx(); a && a.resume && a.resume(); },
        shot: (w, dist = 0) => burst(tone[w] || 1200, w === 'sniper' || w === 'shotgun' || w === 'revolver' ? 0.35 : 0.14, 0.5 / (1 + dist / 8), 0.8),
        boom: (dist) => { burst(120, 0.9, 1.2 / (1 + dist / 10), 0.5); burst(400, 0.4, 0.6 / (1 + dist / 10), 0.7); },
        hit: (head) => blip(head ? 1500 : 1000, 0.06, 0.12),
        kill: () => { blip(700, 0.08, 0.15); setTimeout(() => blip(1100, 0.12, 0.15), 70); },
        hurt: () => burst(300, 0.15, 0.4, 2),
        reload: () => blip(500, 0.05, 0.06),
      };
    })();

    /* ---------- input ---------- */
    const keys = {};
    let locked = false, noLock = false, dragging = false;
    const typing = (e) => /INPUT|TEXTAREA/.test((e.target && e.target.tagName) || '');
    const onKey = (down) => (e) => {
      if (typing(e)) return;
      const k = e.code;
      if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(k) && (locked || noLock || k === 'Tab')) e.preventDefault();
      keys[k] = down;
      if (!down) return;
      if (k === 'Digit1') switchTo(1);
      if (k === 'Digit2') switchTo(2);
      if (k === 'KeyR') startReload();
      if (k === 'KeyG' || k === 'KeyQ') throwIt();
    };
    const kd = onKey(true), ku = onKey(false);
    window.addEventListener('keydown', kd); window.addEventListener('keyup', ku);
    const look = (dx, dy) => {
      const sens = 0.0022 / (aiming ? WEAPONS[curW()].zoom : 1);
      me.yaw -= dx * sens; me.pitch = Math.max(-1.5, Math.min(1.5, me.pitch - dy * sens));
    };
    const onMove = (e) => { if (locked || (noLock && dragging)) look(e.movementX || 0, e.movementY || 0); };
    document.addEventListener('mousemove', onMove);
    const onDown = (e) => {
      sfx.unlock();
      if (!locked && !noLock) { requestLock(); return; }
      if (e.button === 0) { firing = true; dragging = true; }
      if (e.button === 2) aiming = true;
    };
    const onUp = (e) => { if (e.button === 0) { firing = false; dragging = false; } if (e.button === 2) aiming = false; };
    canvas.addEventListener('mousedown', onDown);
    window.addEventListener('mouseup', onUp);
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    const onWheel = (e) => { if (locked || noLock) { e.preventDefault(); switchTo(slot === 1 ? 2 : 1); } };
    canvas.addEventListener('wheel', onWheel, { passive: false });
    function requestLock() {
      try {
        const r = canvas.requestPointerLock && canvas.requestPointerLock();
        if (r && r.catch) r.catch(() => { noLock = true; updateClickCard(); });
        if (!canvas.requestPointerLock) { noLock = true; updateClickCard(); }
      } catch { noLock = true; updateClickCard(); }
    }
    const onLockChange = () => { locked = document.pointerLockElement === canvas; if (!locked) { firing = false; aiming = false; } updateClickCard(); };
    const onLockErr = () => { noLock = true; updateClickCard(); };
    document.addEventListener('pointerlockchange', onLockChange);
    document.addEventListener('pointerlockerror', onLockErr);
    clickCard.addEventListener('click', () => { sfx.unlock(); requestLock(); });
    function updateClickCard() {
      if (overMsg) return;
      const show = !locked && !noLock;
      clickCard.classList.toggle('hidden', !show);
      if (show) clickCard.innerHTML = `<div class="hud-card"><h2>${esc(map.name.toUpperCase())}</h2><p class="muted">First to ${limit} kills wins.</p><button class="btn primary">CLICK TO PLAY</button><p class="muted ba3-keys">WASD move · Space jump · Shift crouch · Click shoot · Right click aim · R reload · 1/2 switch · G throw · Tab scores</p></div>`;
    }
    updateClickCard();

    function switchTo(s) {
      if (s === slot || !me.alive) return;
      slot = s; reloadUntil = 0; nextShot = Math.max(nextShot, performance.now() + 250); kickAnim = 0.6;
      setViewModel(); hud();
    }
    function startReload() {
      const id = curW(), w = WEAPONS[id];
      if (!me.alive || reloadUntil || ammo[id] >= w.mag) return;
      reloadUntil = performance.now() + w.reload * 1000; sfx.reload();
    }
    function resetAmmo() {
      const l = myLoadout();
      ammo = { [l.primary]: WEAPONS[l.primary].mag, [l.secondary]: WEAPONS[l.secondary].mag };
      throwsLeft = THROWABLES[l.throwable].count; reloadUntil = 0;
    }

    /* ---------- shooting ---------- */
    const eye = () => [me.x, me.y + (me.crouch ? PHYS.EYEC : PHYS.EYE), me.z];
    const fwd = (yaw, pitch) => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
    function fire(now) {
      const id = curW(), w = WEAPONS[id];
      if (ammo[id] <= 0) { startReload(); return; }
      ammo[id]--; nextShot = now + w.rate * 1000;
      const moving = Math.hypot(me.vx, me.vz) > 1 || !me.ground;
      let spread = (aiming ? (w.ads ?? w.spread * 0.45) : w.spread) + (moving ? w.move : 0) + recoil * 0.4;
      if (me.crouch) spread *= 0.8;
      const o = eye(), base = fwd(me.yaw, me.pitch);
      const hits = {};
      let firstEnd = null;
      for (let i = 0; i < (w.pellets || 1); i++) {
        const d = [base[0] + (Math.random() - 0.5) * 2 * spread, base[1] + (Math.random() - 0.5) * 2 * spread, base[2] + (Math.random() - 0.5) * 2 * spread];
        const n = Math.hypot(...d); d[0] /= n; d[1] /= n; d[2] /= n;
        let t = rayMap(o, d, map.boxes, 300), who = null, head = false;
        for (const [pid, p] of Object.entries(others)) {
          if (!p.alive) continue;
          const hb = playerBoxes(p.x, p.y, p.z, p.crouch);
          const th = rayBox(o, d, hb.head), tb = rayBox(o, d, hb.body);
          if (th < t) { t = th; who = pid; head = true; }
          if (tb < t) { t = tb; who = pid; head = false; }
        }
        const end = [o[0] + d[0] * t, o[1] + d[1] * t, o[2] + d[2] * t];
        if (!firstEnd) firstEnd = end;
        if (who) {
          const h = hits[who] || (hits[who] = { dmg: 0, head: false });
          h.dmg += dmgAt(w, t) * (head ? w.head : 1); h.head = h.head || head;
          spark(end, '#ff3b5c', 4, 3);
        } else spark(end, w.color, 3, 2);
        if (i < 3) {
          const muzzle = new THREE.Vector3(); flash.getWorldPosition(muzzle);
          muzzle.applyQuaternion(camera.quaternion).add(camera.position);
          tracer([muzzle.x, muzzle.y, muzzle.z], end, w.color);
        }
      }
      for (const [to, h] of Object.entries(hits)) {
        room.send({ t: 'ba-hit', to, dmg: Math.round(h.dmg), head: h.head, w: id });
        hitFlash = 1; $('.ba3-hitmark').classList.toggle('head', h.head); sfx.hit(h.head);
      }
      room.send({ t: 'ba-shot', o: o.map((v) => +v.toFixed(2)), e: firstEnd.map((v) => +v.toFixed(2)), w: id });
      recoil = Math.min(0.2, recoil + w.kick); const kp = w.kick * 0.6; me.pitch = Math.min(1.5, me.pitch + kp); recoilP += kp; me.yaw += (Math.random() - 0.5) * w.kick * 0.3;
      kickAnim = 1; flash.material.opacity = 1; vmLight.intensity = 6; vmLight.color.set(w.color);
      sfx.shot(id);
      if (ammo[id] === 0) startReload();
    }
    function throwIt() {
      if (!me.alive || throwsLeft <= 0) return;
      const l = myLoadout(), T = THROWABLES[l.throwable];
      throwsLeft--;
      const f = fwd(me.yaw, me.pitch + 0.12), o = eye();
      const p = [o[0] + f[0] * 0.5, o[1] + f[1] * 0.5 - 0.1, o[2] + f[2] * 0.5];
      if (!freeAt(map.boxes, p[0], p[1] - 0.15, p[2], 0.15, 0.3)) { p[0] = o[0]; p[1] = o[1]; p[2] = o[2]; }
      room.send({ t: 'ba-throw', k: l.throwable, p: p.map((v) => +v.toFixed(3)), v: [f[0] * T.speed + me.vx * 0.5, f[1] * T.speed + 2.5, f[2] * T.speed + me.vz * 0.5].map((v) => +v.toFixed(3)) });
      kickAnim = 0.8; hud();
    }

    /* ---------- network ---------- */
    const feed = (html) => {
      const el = document.createElement('div'); el.innerHTML = html;
      $('.ba3-feed').prepend(el);
      while ($('.ba3-feed').children.length > 5) $('.ba3-feed').lastChild.remove();
      setTimeout(() => el.remove(), 6000);
    };
    const pname = (id) => { const p = room.players[id]; return p ? `<b style="color:${p.color}">${esc(p.name)}</b>` : '<b>someone</b>'; };
    const banner = (text, ms = 1800) => { const b = $('.ba3-banner'); b.textContent = text; clearTimeout(banner.t); banner.t = setTimeout(() => { b.textContent = ''; }, ms); };
    const onMsg = (msg) => {
      if (msg.t === 'ba-setup') {
        if (msg.map !== map.id) { map = mapById(msg.map); buildWorld(); }
        loadouts = msg.loadouts || {}; limit = msg.limit; overMsg = null;
        for (const pr of Object.values(projMeshes)) scene.remove(pr.mesh);
        for (const k of Object.keys(projMeshes)) delete projMeshes[k];
        $('.ba3-over').classList.add('hidden'); updateClickCard();
        setViewModel();
      }
      if (msg.t === 'ba-spawn' && msg.id === room.myId) {
        Object.assign(me, { x: msg.p[0], y: msg.p[1], z: msg.p[2], yaw: msg.p[3], pitch: 0, vx: 0, vy: 0, vz: 0, alive: true, hp: msg.hp || HP, crouch: false, h: PHYS.H });
        slot = 1; resetAmmo(); setViewModel(); killedBy = null; $('.ba3-dead').classList.add('hidden'); hud();
      }
      if (msg.t === 'ba-state') {
        timeLeft = msg.left; limit = msg.lim; scores = msg.sc || {};
        for (const [id, s] of Object.entries(msg.pl)) {
          if (id === room.myId) { me.hp = s[7]; if (!s[8] && me.alive) me.alive = false; continue; }
          const o = others[id] || (others[id] = { x: s[0], y: s[1], z: s[2], yaw: s[3], pitch: s[4], obj: avatar(id) });
          o.t = s; o.hp = s[7]; o.slot = s[5]; o.crouch = !!s[6];
          if (!o.alive && s[8]) { o.x = s[0]; o.y = s[1]; o.z = s[2]; }
          o.alive = !!s[8];
        }
        for (const id of Object.keys(others)) if (!msg.pl[id] || !room.players[id]) { scene.remove(others[id].obj.g); delete others[id]; }
      }
      if (msg.t === 'ba-fx' && msg.from !== room.myId && Array.isArray(msg.o) && Array.isArray(msg.e)) {
        const w = WEAPONS[msg.w] || WEAPONS.ar;
        const src = others[msg.from];
        const o = src ? [src.x - Math.sin(src.yaw) * 0.5, src.y + 1.25, src.z - Math.cos(src.yaw) * 0.5] : msg.o;
        tracer(o, msg.e, w.color);
        sfx.shot(msg.w, Math.hypot(me.x - msg.o[0], me.z - msg.o[2]));
      }
      if (msg.t === 'ba-throw') {
        const T = THROWABLES[msg.k];
        const mesh = gunModel(T.shape, T.color, false); mesh.scale.setScalar(1.6);
        const glow = new THREE.PointLight(T.color, 3, 4); mesh.add(glow);
        scene.add(mesh);
        projMeshes[msg.id] = { p: { x: msg.p[0], y: msg.p[1], z: msg.p[2], vx: msg.v[0], vy: msg.v[1], vz: msg.v[2], stick: !!T.stick }, mesh, k: msg.k };
      }
      if (msg.t === 'ba-boom') {
        const pr = projMeshes[msg.id];
        if (pr) { scene.remove(pr.mesh); delete projMeshes[msg.id]; }
        explosionFx(msg.p, msg.k);
      }
      if (msg.t === 'ba-dmg' && msg.to === room.myId) {
        me.hp = msg.hp; hurtFlash = 1; sfx.hurt();
        if (msg.at) {
          const a = Math.atan2(msg.at[0] - me.x, msg.at[2] - me.z) - me.yaw + Math.PI;
          const v = $('.ba3-vignette'); v.style.setProperty('--dir', `${(-a * 180 / Math.PI)}deg`);
        }
        hud();
      }
      if (msg.t === 'ba-kill') {
        const wname = WEAPONS[msg.w] ? WEAPONS[msg.w].name : THROWABLES[msg.w] ? THROWABLES[msg.w].name : '';
        feed(msg.k === msg.v ? `${pname(msg.v)} <span class="muted">blew themselves up</span>` : `${pname(msg.k)} <span class="ba3-w">${esc(wname)}${msg.head ? ' · HEADSHOT' : ''}</span> ${pname(msg.v)}`);
        if (msg.v === room.myId) {
          me.alive = false; killedBy = msg.k; respawnAt = performance.now() + RESPAWN_MS; firing = false; aiming = false;
          const d = $('.ba3-dead'); d.classList.remove('hidden');
          d.innerHTML = `<h3>${msg.k === msg.v ? 'OOPS' : 'ELIMINATED'}</h3><p>${msg.k === msg.v ? 'Your own blast got you.' : `by ${pname(msg.k)} with the ${esc(wname)}`}</p><p class="muted ba3-resp">Respawning…</p>`;
        }
        if (msg.k === room.myId && msg.v !== room.myId) {
          sfx.kill(); hitFlash = 1.4; $('.ba3-hitmark').classList.add('kill'); setTimeout(() => $('.ba3-hitmark').classList.remove('kill'), 400);
          const rp = room.players[msg.v];
          banner(msg.streak >= 3 ? `${msg.streak} KILL STREAK!` : `ELIMINATED ${rp ? rp.name.toUpperCase() : ''}${msg.head ? ' · HEADSHOT' : ''}`);
        }
      }
      if (msg.t === 'ba-over') {
        overMsg = msg; me.alive = false; firing = false;
        if (document.pointerLockElement === canvas) document.exitPointerLock();
        const rows = Object.entries(msg.sc).sort((a, b) => b[1][0] - a[1][0] || a[1][1] - b[1][1]);
        const wn = room.players[msg.winner];
        const ov = $('.ba3-over'); ov.classList.remove('hidden'); clickCard.classList.add('hidden');
        ov.innerHTML = `<div class="hud-card"><h2>${msg.winner === room.myId ? 'YOU WIN!' : wn ? esc(wn.name.toUpperCase()) + ' WINS' : 'MATCH OVER'}</h2>
          <ul>${rows.map(([id, [k, d]], i) => `<li><em>${i + 1}.</em>${pname(id)}<span>${k} kills · ${d} deaths</span></li>`).join('')}</ul>
          ${room.isHost ? '<button class="btn primary ba3-again">PLAY AGAIN</button>' : '<p class="muted">Waiting for the host to start a rematch…</p>'}</div>`;
        const again = ov.querySelector('.ba3-again');
        if (again) again.addEventListener('click', () => room.send({ t: 'ba-again' }));
        $('.ba3-dead').classList.add('hidden');
      }
    };

    /* ---------- HUD ---------- */
    function hud() {
      const id = curW(), w = WEAPONS[id], l = myLoadout();
      $('.ba-hp i').style.width = Math.max(0, me.hp) + '%';
      $('.ba-hp i').style.background = me.hp > 60 ? 'var(--lime)' : me.hp > 30 ? 'var(--amber)' : 'var(--magenta)';
      $('.ba-hp b').textContent = Math.max(0, Math.round(me.hp));
      $('.ba3-wname').textContent = w.name.toUpperCase();
      $('.ba3-wname').style.color = w.color;
      $('.ba3-mag').innerHTML = reloadUntil ? '<b class="rl">RELOADING</b>' : `<b>${ammo[id] ?? w.mag}</b><span>/ ${w.mag}</span>`;
      const T = THROWABLES[l.throwable];
      $('.ba3-slots').innerHTML = `<span class="${slot === 1 ? 'on' : ''}">1 ${esc(WEAPONS[l.primary].name)}</span><span class="${slot === 2 ? 'on' : ''}">2 ${esc(WEAPONS[l.secondary].name)}</span><span class="${throwsLeft ? '' : 'out'}">G ${esc(T.name)} ×${throwsLeft}</span>`;
    }
    let boardT = 0;
    function boards() {
      const rows = Object.entries(scores).sort((a, b) => b[1][0] - a[1][0] || a[1][1] - b[1][1]);
      $('.hud-board').innerHTML = rows.slice(0, 4).map(([id, [k]], i) => { const p = room.players[id]; return p ? `<li class="${id === room.myId ? 'me' : ''}"><span>${i + 1}</span><b style="color:${p.color}">${esc(p.name)}</b><em>${k}</em></li>` : ''; }).join('') + `<li class="ba3-lim"><span></span><b>First to ${limit}</b></li>`;
      const clock = $('.ba3-clock'); clock.textContent = fmtClock(timeLeft); clock.classList.toggle('low', timeLeft < 30000);
      const full = $('.ba3-board');
      full.classList.toggle('hidden', !keys.Tab);
      if (keys.Tab) full.innerHTML = `<h3>SCOREBOARD · ${esc(map.name.toUpperCase())}</h3><table><tr><th></th><th>PLAYER</th><th>KILLS</th><th>DEATHS</th><th>K/D</th></tr>${rows.map(([id, [k, d]], i) => { const p = room.players[id]; return p ? `<tr class="${id === room.myId ? 'me' : ''}"><td>${i + 1}</td><td style="color:${p.color}">${esc(p.name)}</td><td>${k}</td><td>${d}</td><td>${(k / Math.max(1, d)).toFixed(2)}</td></tr>` : ''; }).join('')}</table>`;
    }

    /* ---------- loop ---------- */
    let lastT = performance.now(), lastSend = 0, raf = 0;
    const tmpV = new THREE.Vector3();
    function frame(now) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
      const active = (locked || noLock) && !overMsg;
      const id = curW(), w = WEAPONS[id];

      if (me.alive) {
        // crouch
        const wantCrouch = active && (keys.ShiftLeft || keys.ShiftRight || keys.KeyC || keys.ControlLeft);
        if (wantCrouch && !me.crouch) { me.crouch = true; me.h = PHYS.HC; }
        else if (!wantCrouch && me.crouch && freeAt(map.boxes, me.x, me.y, me.z, PHYS.R, PHYS.H)) { me.crouch = false; me.h = PHYS.H; }
        // movement
        let mx = 0, mz = 0;
        if (active) {
          if (keys.KeyW || keys.ArrowUp) mz -= 1; if (keys.KeyS || keys.ArrowDown) mz += 1;
          if (keys.KeyA || keys.ArrowLeft) mx -= 1; if (keys.KeyD || keys.ArrowRight) mx += 1;
        }
        const len = Math.hypot(mx, mz) || 1; mx /= len; mz /= len;
        const sp = (me.crouch ? PHYS.CROUCH : PHYS.SPEED) * (w.speed || 1) * (aiming ? 0.7 : 1);
        const cs = Math.cos(me.yaw), sn = Math.sin(me.yaw);
        const tx = (mx * cs + mz * sn) * sp, tz = (-mx * sn + mz * cs) * sp;
        const acc = me.ground ? 14 : 14 * PHYS.AIR;
        me.vx += (tx - me.vx) * Math.min(1, acc * dt); me.vz += (tz - me.vz) * Math.min(1, acc * dt);
        if (active && keys.Space && me.ground) { me.vy = PHYS.JUMP; me.ground = false; }
        moveBody(me, dt, map.boxes);
        bob += Math.hypot(me.vx, me.vz) * dt * (me.ground ? 1.6 : 0);
        // weapon
        if (reloadUntil && now >= reloadUntil) { ammo[id] = w.mag; reloadUntil = 0; hud(); }
        if (active && firing && !reloadUntil && now >= nextShot) { fire(now); if (!w.auto) firing = false; hud(); }
      } else if (killedBy !== undefined && !overMsg) {
        const r = $('.ba3-resp'); if (r) r.textContent = `Respawning in ${Math.max(0, Math.ceil((respawnAt - now) / 1000))}…`;
      }
      recoil = Math.max(0, recoil - dt * 0.5);
      if (recoilP > 0) { const r = Math.min(recoilP, dt * (0.25 + recoilP * 6)); recoilP -= r; me.pitch -= r; }
      kickAnim = Math.max(0, kickAnim - dt * 8);
      hurtFlash = Math.max(0, hurtFlash - dt * 1.8);
      hitFlash = Math.max(0, hitFlash - dt * 5);
      shake = Math.max(0, shake - dt * 1.5);

      // camera
      const e = eye();
      const zoom = aiming && me.alive ? w.zoom : 1;
      const fov = 78 / zoom;
      if (Math.abs(camera.fov - fov) > 0.1) { camera.fov += (fov - camera.fov) * Math.min(1, dt * 18); camera.updateProjectionMatrix(); }
      camera.position.set(e[0] + (Math.random() - 0.5) * shake * 0.3, e[1] + Math.sin(bob * 2) * 0.03 + (Math.random() - 0.5) * shake * 0.3, e[2]);
      camera.rotation.set(me.pitch, me.yaw, 0);
      const scoped = w.scope && aiming && me.alive && camera.fov < 30;
      $('.ba3-scope').classList.toggle('hidden', !scoped);
      vm.visible = me.alive && !scoped;
      const adsK = aiming ? 1 : 0;
      vm.position.set(0.17 * (1 - adsK) + Math.sin(bob) * 0.008, -0.15 + 0.11 * adsK + Math.abs(Math.cos(bob)) * 0.006, -0.36 + kickAnim * 0.04 - adsK * 0.04);
      vm.rotation.set(kickAnim * 0.12, 0, 0);
      flash.material.opacity = Math.max(0, flash.material.opacity - dt * 25);
      flash.scale.setScalar(0.8 + Math.random() * 0.8);
      vmLight.intensity = Math.max(0, vmLight.intensity - dt * 60);

      // other players
      const k = 1 - Math.exp(-dt * 16);
      for (const [pid, o] of Object.entries(others)) {
        if (!o.t) continue;
        o.x += (o.t[0] - o.x) * k; o.y += (o.t[1] - o.y) * k; o.z += (o.t[2] - o.z) * k;
        let dy = o.t[3] - o.yaw; dy = Math.atan2(Math.sin(dy), Math.cos(dy)); o.yaw += dy * k; o.pitch = o.t[4];
        o.obj.g.visible = o.alive;
        o.obj.g.position.set(o.x, o.y, o.z); o.obj.g.rotation.y = o.yaw;
        const cr = o.crouch ? 0.7 : 1;
        o.obj.body.scale.y = cr; o.obj.body.position.y = 0.5 + 0.45 * cr; o.obj.edge.scale.y = cr; o.obj.edge.position.y = o.obj.body.position.y;
        o.obj.head.position.y = (o.crouch ? PHYS.HC : PHYS.H) - 0.23; o.obj.visor.position.y = o.obj.head.position.y + 0.03;
        o.obj.gunHolder.position.y = o.obj.body.position.y + 0.2; o.obj.gunHolder.rotation.x = o.pitch;
        setAvatarGun(o, pid, o.slot);
      }

      // grenades in flight (visual copy of the host's simulation)
      for (const pr of Object.values(projMeshes)) {
        stepProj(pr.p, dt, map.boxes);
        pr.mesh.position.set(pr.p.x, pr.p.y, pr.p.z);
        if (!pr.p.stuck) { pr.mesh.rotation.x += dt * 8; pr.mesh.rotation.z += dt * 5; }
      }
      // effects
      for (let i = fx.length - 1; i >= 0; i--) {
        const f = fx[i]; f.life -= dt;
        const t = Math.max(0, f.life / f.max);
        if (f.v) { f.v[1] -= 18 * dt; f.o.position.x += f.v[0] * dt; f.o.position.y += f.v[1] * dt; f.o.position.z += f.v[2] * dt; }
        if (f.grow) f.o.scale.setScalar(0.2 + f.grow * (1 - t * t));
        if (f.fade && f.o.material) f.o.material.opacity = t;
        if (f.light) f.o.intensity = f.light * t;
        if (f.life <= 0) { scene.remove(f.o); f.o.geometry && f.o.geometry.dispose(); f.o.material && f.o.material.dispose && f.o.material.dispose(); fx.splice(i, 1); }
      }

      // HUD bits
      const gap = 6 + (w.spread + (Math.hypot(me.vx, me.vz) > 1 ? w.move : 0) + recoil * 0.4) * (aiming ? 0.45 : 1) * 260;
      $('.ba3-cross').style.setProperty('--gap', `${Math.min(60, gap)}px`);
      $('.ba3-cross').classList.toggle('hidden', scoped || !me.alive);
      $('.ba3-hitmark').style.opacity = Math.min(1, hitFlash);
      $('.ba3-vignette').style.opacity = Math.max(hurtFlash * 0.9, me.alive && me.hp < 35 ? 0.35 : 0);
      if (now - boardT > 200 || keys.Tab) { boardT = now; boards(); }
      if (me.alive && now - lastSend > SEND_MS) {
        lastSend = now;
        room.send({ t: 'ba-st', s: [me.x, me.y, me.z, me.yaw, me.pitch, slot, me.crouch ? 1 : 0].map((v) => Math.round(v * 1000) / 1000) });
      }
      renderer.autoClear = true; renderer.render(scene, camera);
      if (vm.visible) { renderer.autoClear = false; renderer.clearDepth(); renderer.render(vmScene, vmCam); }
    }
    setViewModel(); resetAmmo(); hud();
    handler = onMsg;
    if (window.__BADEBUG) window.__ba = { me, others, fire: () => fire(performance.now()), map: () => map };
    for (const m of queue.splice(0)) onMsg(m);
    raf = requestAnimationFrame(frame);
    // Say hello so the host spawns this player, or gives a returning player their body back.
    room.send({ t: 'ba-hi' });

    return () => {
      cancelAnimationFrame(raf); handler = null;
      window.removeEventListener('resize', resize);
      window.removeEventListener('keydown', kd); window.removeEventListener('keyup', ku);
      window.removeEventListener('mouseup', onUp);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('pointerlockchange', onLockChange);
      document.removeEventListener('pointerlockerror', onLockErr);
      if (document.pointerLockElement === canvas) document.exitPointerLock();
      renderer.dispose();
    };
  }

  return () => { dead = true; cleanups.forEach((f) => f && f()); };
}
