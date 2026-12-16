// Sketch Showdown: one player draws, everyone else guesses.
// Host runs the turn loop (word choice, timer, hints, scoring); the drawer streams
// strokes through the host; everyone renders the same list of drawing ops.
import { pickWords } from './words.js';

const CW = 800, CH = 600;
const CHOOSE_MS = 15000, REVEAL_MS = 6000;
const PALETTE = ['#ffffff', '#c1c1c1', '#7a7a7a', '#000000', '#ef130b', '#ff7100', '#ffe400', '#00cc00', '#00b2ff', '#231fd3',
  '#a300ba', '#d37caa', '#a0522d', '#ff2bd6', '#00f0ff', '#b6ff3b', '#ffb020', '#7b2cff', '#0b6623', '#5a3a1a'];
const SIZES = [4, 10, 20, 36];
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = (s) => String(s).toLowerCase().replace(/[^a-z0-9]/g, '');

function lev(a, b) {
  if (Math.abs(a.length - b.length) > 1) return 9;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++)
    d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}

export default {
  id: 'sketch',
  name: 'Sketch Showdown',
  ready: true,
  minPlayers: 2,
  start({ room, root, settings }) {
    const cleanups = [];
    cleanups.push(runClient(room, root)); // client first so it hears the host's first snapshot
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const rounds = settings?.rounds || 3;
  const drawMs = (settings?.time || 90) * 1000;
  const custom = settings?.custom || [], customOnly = !!settings?.customOnly;
  const s = {
    phase: 'starting', round: 1, rounds, drawer: null, word: '', choices: [], revealed: new Set(),
    scores: {}, turnPts: {}, guessed: [], order: [], turnIdx: -1, used: new Set(), ops: [], deadline: 0, total: 0,
  };
  const timers = [];
  const later = (ms, fn) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
  const clearTimers = () => { while (timers.length) clearTimeout(timers.pop()); };

  const ids = () => Object.keys(room.players);
  for (const id of ids()) s.scores[id] = 0;

  const hint = () => [...s.word].map((ch, i) => (!/[a-z0-9]/i.test(ch) || s.revealed.has(i) ? ch : '_')).join('');
  const publicState = () => ({
    t: 'sk-state', phase: s.phase, round: s.round, rounds: s.rounds, drawer: s.drawer,
    hint: s.phase === 'drawing' ? hint() : '', left: Math.max(0, s.deadline - Date.now()), total: s.total,
    scores: s.scores, turnPts: s.turnPts, guessed: s.guessed,
    word: s.phase === 'reveal' || s.phase === 'over' ? s.word : '',
  });
  const push = () => room.broadcast(publicState());
  const tellWord = (id) => room.sendTo(id, { t: 'sk-yourword', word: s.word });

  function nextTurn() {
    clearTimers();
    s.turnIdx++;
    if (s.turnIdx === 0 || s.turnIdx >= s.order.length) {
      if (s.turnIdx >= s.order.length && s.order.length) s.round++;
      if (s.round > s.rounds) return gameOver();
      s.order = ids();
      s.turnIdx = 0;
    }
    s.drawer = s.order[s.turnIdx];
    if (!room.players[s.drawer]) return nextTurn();
    s.word = ''; s.revealed = new Set(); s.guessed = []; s.turnPts = {}; s.ops = [];
    room.broadcast({ t: 'sk-ops', ops: [] });
    s.choices = pickWords(3, s.used, custom, customOnly);
    s.phase = 'choosing'; s.total = CHOOSE_MS; s.deadline = Date.now() + CHOOSE_MS;
    push();
    room.sendTo(s.drawer, { t: 'sk-choices', words: s.choices });
    later(CHOOSE_MS, () => choose(Math.floor(Math.random() * 3)));
  }

  function choose(i) {
    if (s.phase !== 'choosing') return;
    clearTimers();
    s.word = s.choices[i] || s.choices[0];
    s.used.add(s.word);
    s.phase = 'drawing'; s.total = drawMs; s.deadline = Date.now() + drawMs;
    tellWord(s.drawer);
    push();
    // Reveal letters as hints at 50% and 75% of the time.
    const letters = [...s.word].map((c, k) => (/[a-z0-9]/i.test(c) ? k : -1)).filter((k) => k >= 0);
    const hints = s.word.length > 3 ? (s.word.length > 6 ? 2 : 1) : 0;
    [0.5, 0.75].slice(0, hints).forEach((f) => later(drawMs * f, () => {
      const hidden = letters.filter((k) => !s.revealed.has(k));
      if (hidden.length > 1) { s.revealed.add(hidden[Math.floor(Math.random() * hidden.length)]); push(); }
    }));
    later(drawMs, endTurn);
  }

  function endTurn() {
    if (s.phase !== 'drawing') return;
    clearTimers();
    s.phase = 'reveal'; s.total = REVEAL_MS; s.deadline = Date.now() + REVEAL_MS;
    push();
    later(REVEAL_MS, nextTurn);
  }

  function gameOver() {
    clearTimers();
    s.phase = 'over'; s.deadline = 0; s.drawer = null;
    const top = Math.max(0, ...Object.values(s.scores));
    room.result?.(top > 0 ? Object.keys(s.scores).filter((id) => s.scores[id] === top) : []);
    push();
  }

  // keep everyone's clock in sync and pick up newcomers
  const tick = setInterval(() => {
    for (const id of ids()) if (!(id in s.scores)) {
      s.scores[id] = 0;
      room.sendTo(id, { t: 'sk-ops', ops: s.ops });
    }
    if (s.phase === 'choosing' || s.phase === 'drawing' || s.phase === 'reveal') push();
  }, 1000);

  const off = room.onHost((msg, from) => {
    if (msg.t === 'rejoin') { push(); return; } // a player came back after a refresh: resend the state
    if (msg.t === 'sk-pick' && from === s.drawer) choose(msg.i | 0);

    if (msg.t === 'sk-draw' && from === s.drawer && s.phase === 'drawing') {
      const op = msg.op;
      if (op.k === 'undo') {
        const last = s.ops.map((o) => o.id).filter(Boolean).pop();
        s.ops = s.ops.filter((o) => o.id !== last);
      } else if (op.k === 'clear') s.ops.push({ k: 'clear', id: op.id });
      else {
        const prev = op.k === 'line' && s.ops.find((o) => o.id === op.id);
        if (prev) prev.pts.push(...op.pts); else s.ops.push(op);
      }
      room.broadcast({ t: 'sk-draw', op, by: from });
    }

    if (msg.t === 'sk-guess') {
      const text = String(msg.text || '').slice(0, 80).trim();
      if (!text) return;
      const isDrawer = from === s.drawer;
      const hasGuessed = s.guessed.includes(from);
      if (s.phase === 'drawing' && !isDrawer && !hasGuessed) {
        const g = norm(text), w = norm(s.word);
        if (g === w) {
          const left = Math.max(0, s.deadline - Date.now());
          const pts = Math.max(50, Math.round(100 + 400 * (left / s.total)) - s.guessed.length * 20);
          s.scores[from] = (s.scores[from] || 0) + pts;
          s.turnPts[from] = pts;
          const dp = Math.round(pts / 3);
          s.scores[s.drawer] = (s.scores[s.drawer] || 0) + dp;
          s.turnPts[s.drawer] = (s.turnPts[s.drawer] || 0) + dp;
          s.guessed.push(from);
          tellWord(from);
          room.broadcast({ t: 'sk-msg', kind: 'correct', from });
          push();
          const guessers = ids().filter((id) => id !== s.drawer);
          if (guessers.every((id) => s.guessed.includes(id))) later(600, endTurn);
          return;
        }
        if (w.length > 3 && lev(g, w) === 1) room.sendTo(from, { t: 'sk-msg', kind: 'close', text });
        room.broadcast({ t: 'sk-msg', kind: 'chat', from, text });
        return;
      }
      if (s.phase === 'drawing' && (isDrawer || hasGuessed)) {
        // People who know the word can only talk to each other.
        for (const id of [s.drawer, ...s.guessed]) room.sendTo(id, { t: 'sk-msg', kind: 'secret', from, text });
        return;
      }
      room.broadcast({ t: 'sk-msg', kind: 'chat', from, text });
    }

    if (msg.t === 'sk-again' && from === room.myId && s.phase === 'over') {
      for (const id of ids()) s.scores[id] = 0;
      s.round = 1; s.turnIdx = -1; s.order = []; s.used = new Set();
      nextTurn();
    }

    if (msg.t === 'left') {
      delete s.scores[from];
      if (from === s.drawer && s.phase === 'choosing') {
        room.broadcast({ t: 'sk-msg', kind: 'sys', text: 'The artist left, skipping their turn.' });
        nextTurn();
      } else if (from === s.drawer && s.phase === 'drawing') {
        room.broadcast({ t: 'sk-msg', kind: 'sys', text: 'The artist left, skipping their turn.' });
        endTurn();
      } else if (s.phase === 'drawing') {
        const guessers = ids().filter((id) => id !== s.drawer);
        if (guessers.length && guessers.every((id) => s.guessed.includes(id))) endTurn();
      }
    }
  });

  later(1200, nextTurn);
  push();
  return () => { off(); clearTimers(); clearInterval(tick); };
}

/* ============================ CLIENT ============================ */
function runClient(room, root) {
  root.innerHTML = `
  <div class="sk">
    <div class="sk-top">
      <div class="sk-timer"><svg viewBox="0 0 44 44"><circle cx="22" cy="22" r="19" class="track"/><circle cx="22" cy="22" r="19" class="bar"/></svg><b>--</b></div>
      <div class="sk-round">ROUND <b>1</b> / <span>3</span></div>
      <div class="sk-word"><span class="sk-word-label">GUESS THIS</span><div class="sk-hint"></div></div>
      <div class="sk-len"></div>
    </div>
    <div class="sk-main">
      <ol class="sk-scores"></ol>
      <div class="sk-board">
        <div class="sk-canvas-wrap">
          <canvas width="${CW}" height="${CH}"></canvas>
          <div class="sk-overlay hidden"></div>
        </div>
        <div class="sk-tools hidden">
          <div class="sk-palette">${PALETTE.map((c, i) => `<button data-c="${c}" style="background:${c}" class="${i === 3 ? 'on' : ''}" aria-label="colour ${c}"></button>`).join('')}</div>
          <div class="sk-sizes">${SIZES.map((z, i) => `<button data-s="${z}" class="${i === 1 ? 'on' : ''}" aria-label="size ${z}"><i style="width:${Math.max(4, z / 1.6)}px;height:${Math.max(4, z / 1.6)}px"></i></button>`).join('')}</div>
          <div class="sk-actions">
            <button data-tool="brush" class="on" title="Brush (B)">✏️</button>
            <button data-tool="eraser" title="Eraser (E)">🧽</button>
            <button data-tool="fill" title="Fill (F)">🪣</button>
            <button data-act="undo" title="Undo (Ctrl+Z)">↶</button>
            <button data-act="clear" title="Clear">🗑️</button>
          </div>
        </div>
      </div>
      <div class="sk-chat">
        <div class="sk-log"></div>
        <form class="sk-form"><input maxlength="80" placeholder="Type your guess here…" autocomplete="off"></form>
      </div>
    </div>
  </div>`;

  const $ = (sel) => root.querySelector(sel);
  const canvas = $('canvas');
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const overlay = $('.sk-overlay');
  const log = $('.sk-log');
  const input = $('.sk-form input');
  const cleanups = [];

  let st = { phase: 'starting', scores: {}, guessed: [], turnPts: {} };
  let myWord = '';
  let deadline = 0, total = 1;
  let ops = [];
  let lastPhaseKey = '';

  const name = (id) => (room.players[id] ? room.players[id].name : 'Someone');
  const color = (id) => (room.players[id] ? room.players[id].color : '#fff');
  const amDrawer = () => st.drawer === room.myId && st.phase === 'drawing';

  /* ---------- drawing ops ---------- */
  function clearCanvas() { ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, CW, CH); }
  function drawLine(o, from = 0) {
    ctx.strokeStyle = o.c; ctx.fillStyle = o.c; ctx.lineWidth = o.s; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    const p = o.pts;
    if (from === 0) { ctx.beginPath(); ctx.arc(p[0], p[1], o.s / 2, 0, Math.PI * 2); ctx.fill(); }
    if (p.length < 4) return;
    const start = Math.max(0, from - 2);
    ctx.beginPath();
    ctx.moveTo(p[start], p[start + 1]);
    for (let i = start + 2; i < p.length; i += 2) ctx.lineTo(p[i], p[i + 1]);
    ctx.stroke();
  }
  function hexToRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; }
  function floodFill(x, y, hex) {
    x = Math.floor(x); y = Math.floor(y);
    if (x < 0 || y < 0 || x >= CW || y >= CH) return;
    const img = ctx.getImageData(0, 0, CW, CH), d = img.data;
    const [r, g, b] = hexToRgb(hex);
    const i0 = (y * CW + x) * 4, tr = d[i0], tg = d[i0 + 1], tb = d[i0 + 2];
    if (Math.abs(tr - r) + Math.abs(tg - g) + Math.abs(tb - b) < 10) return;
    const match = (i) => Math.abs(d[i] - tr) + Math.abs(d[i + 1] - tg) + Math.abs(d[i + 2] - tb) < 60;
    const stack = [[x, y]];
    while (stack.length) {
      let [cx, cy] = stack.pop();
      let i = (cy * CW + cx) * 4;
      while (cx >= 0 && match(i)) { cx--; i -= 4; }
      cx++; i += 4;
      let up = false, down = false;
      while (cx < CW && match(i)) {
        d[i] = r; d[i + 1] = g; d[i + 2] = b; d[i + 3] = 255;
        if (cy > 0) { const u = i - CW * 4; if (match(u)) { if (!up) { stack.push([cx, cy - 1]); up = true; } } else up = false; }
        if (cy < CH - 1) { const v = i + CW * 4; if (match(v)) { if (!down) { stack.push([cx, cy + 1]); down = true; } } else down = false; }
        cx++; i += 4;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  function applyOp(o) {
    if (o.k === 'line') drawLine(o);
    else if (o.k === 'fill') floodFill(o.x, o.y, o.c);
    else if (o.k === 'clear') clearCanvas();
  }
  function redraw() { clearCanvas(); ops.forEach(applyOp); }
  function handleOp(op) {
    if (op.k === 'undo') {
      const last = ops.map((o) => o.id).filter(Boolean).pop();
      ops = ops.filter((o) => o.id !== last); redraw(); return;
    }
    if (op.k === 'line') {
      const prev = ops.find((o) => o.id === op.id);
      if (prev) { const from = prev.pts.length; prev.pts.push(...op.pts); drawLine(prev, from); return; }
      const o = { ...op, pts: [...op.pts] }; ops.push(o); drawLine(o); return;
    }
    ops.push(op); applyOp(op);
  }
  clearCanvas();

  /* ---------- drawer input ---------- */
  let tool = 'brush', col = '#000000', size = 10, stroke = null, pending = [], sid = 0;
  const uid = () => room.myId.slice(-4) + '-' + (++sid);
  const send = (op) => room.send({ t: 'sk-draw', op });
  const pos = (e) => { const r = canvas.getBoundingClientRect(); return [Math.round((e.clientX - r.left) * CW / r.width), Math.round((e.clientY - r.top) * CH / r.height)]; };
  canvas.addEventListener('pointerdown', (e) => {
    if (!amDrawer()) return;
    e.preventDefault();
    const [x, y] = pos(e);
    if (tool === 'fill') { const op = { k: 'fill', id: uid(), x, y, c: col }; handleOp(op); send(op); return; }
    canvas.setPointerCapture(e.pointerId);
    stroke = { k: 'line', id: uid(), c: tool === 'eraser' ? '#ffffff' : col, s: size, pts: [x, y] };
    handleOp({ ...stroke, pts: [x, y] });
    pending = [x, y];
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!stroke) return;
    const evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [e];
    const add = [];
    for (const ev of evs) add.push(...pos(ev));
    handleOp({ ...stroke, pts: add });
    pending.push(...add);
  });
  const endStroke = () => { if (stroke) { flush(); stroke = null; } };
  canvas.addEventListener('pointerup', endStroke);
  canvas.addEventListener('pointercancel', endStroke);
  function flush() { if (stroke && pending.length) { send({ ...stroke, pts: pending }); pending = []; } }
  const flushTimer = setInterval(flush, 50);
  cleanups.push(() => clearInterval(flushTimer));

  $('.sk-palette').addEventListener('click', (e) => {
    const b = e.target.closest('[data-c]'); if (!b) return;
    col = b.dataset.c; if (tool === 'eraser') setTool('brush');
    root.querySelectorAll('.sk-palette button').forEach((x) => x.classList.toggle('on', x === b));
  });
  $('.sk-sizes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-s]'); if (!b) return;
    size = +b.dataset.s; root.querySelectorAll('.sk-sizes button').forEach((x) => x.classList.toggle('on', x === b));
  });
  function setTool(t) { tool = t; root.querySelectorAll('[data-tool]').forEach((x) => x.classList.toggle('on', x.dataset.tool === t)); canvas.dataset.tool = t; }
  $('.sk-actions').addEventListener('click', (e) => {
    const b = e.target.closest('button'); if (!b || !amDrawer()) return;
    if (b.dataset.tool) setTool(b.dataset.tool);
    if (b.dataset.act === 'undo') { const op = { k: 'undo' }; handleOp(op); send(op); }
    if (b.dataset.act === 'clear') { const op = { k: 'clear', id: uid() }; handleOp(op); send(op); }
  });
  const onKey = (e) => {
    if (!amDrawer() || document.activeElement === input) return;
    if ((e.ctrlKey || e.metaKey) && e.key === 'z') { e.preventDefault(); const op = { k: 'undo' }; handleOp(op); send(op); }
    else if (e.key === 'b') setTool('brush'); else if (e.key === 'e') setTool('eraser'); else if (e.key === 'f') setTool('fill');
  };
  window.addEventListener('keydown', onKey);
  cleanups.push(() => window.removeEventListener('keydown', onKey));
  setTool('brush');

  /* ---------- chat / guesses ---------- */
  function line(html, cls) {
    const div = document.createElement('div');
    div.className = 'sk-line ' + (cls || '');
    div.innerHTML = html;
    log.appendChild(div);
    while (log.children.length > 120) log.firstChild.remove();
    log.scrollTop = log.scrollHeight;
  }
  $('.sk-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const t = input.value.trim(); if (!t) return;
    room.send({ t: 'sk-guess', text: t });
    input.value = '';
  });

  /* ---------- rendering ---------- */
  function renderScores() {
    const list = Object.keys(room.players).map((id) => ({ id, pts: st.scores[id] || 0 })).sort((a, b) => b.pts - a.pts);
    $('.sk-scores').innerHTML = list.map((p, i) => {
      const guessed = st.guessed.includes(p.id), drawing = p.id === st.drawer && st.phase !== 'over';
      return `<li class="${guessed ? 'guessed' : ''} ${drawing ? 'drawing' : ''} ${p.id === room.myId ? 'me' : ''}">
        <span class="rank">#${i + 1}</span>
        <span class="who"><b style="color:${color(p.id)}">${esc(name(p.id))}${p.id === room.myId ? ' (you)' : ''}</b><span>${p.pts} pts</span></span>
        <span class="tag">${drawing ? '✏️' : guessed ? '✓' : ''}</span>
      </li>`;
    }).join('');
  }

  function renderWord() {
    const known = myWord && (st.drawer === room.myId || st.guessed.includes(room.myId));
    const hintEl = $('.sk-hint'), label = $('.sk-word-label'), len = $('.sk-len');
    if (st.phase === 'drawing') {
      if (known) { label.textContent = st.drawer === room.myId ? 'DRAW THIS' : 'YOU GOT IT'; hintEl.textContent = myWord.toUpperCase(); hintEl.classList.add('known'); }
      else { label.textContent = 'GUESS THIS'; hintEl.textContent = st.hint.split('').join(' ').toUpperCase(); hintEl.classList.remove('known'); }
      len.textContent = (st.hint.match(/[a-z0-9_]/gi) || []).length + ' letters';
    } else if (st.phase === 'choosing') {
      label.textContent = 'WAITING'; hintEl.textContent = '…'; hintEl.classList.remove('known'); len.textContent = '';
    } else { label.textContent = st.phase === 'over' ? 'GAME OVER' : 'THE WORD WAS'; hintEl.textContent = (st.word || '').toUpperCase(); hintEl.classList.add('known'); len.textContent = ''; }
  }

  function renderOverlay() {
    overlay.classList.remove('hidden');
    if (st.phase === 'starting') overlay.innerHTML = `<div class="sk-card"><h3>Get ready!</h3><p>First artist coming up…</p></div>`;
    else if (st.phase === 'choosing') {
      if (st.drawer === room.myId && choices.length) {
        overlay.innerHTML = `<div class="sk-card"><h3>Choose a word to draw</h3><div class="sk-choices">${choices.map((w, i) => `<button class="btn primary" data-i="${i}">${esc(w.toUpperCase())}</button>`).join('')}</div></div>`;
        overlay.querySelectorAll('[data-i]').forEach((b) => b.addEventListener('click', () => { room.send({ t: 'sk-pick', i: +b.dataset.i }); choices = []; renderOverlay(); }));
      } else overlay.innerHTML = `<div class="sk-card"><h3><span style="color:${color(st.drawer)}">${esc(name(st.drawer))}</span> is choosing a word…</h3></div>`;
    } else if (st.phase === 'reveal') {
      const rows = Object.keys(room.players).sort((a, b) => (st.turnPts[b] || 0) - (st.turnPts[a] || 0))
        .map((id) => `<li><b style="color:${color(id)}">${esc(name(id))}</b><span class="${st.turnPts[id] ? 'plus' : ''}">+${st.turnPts[id] || 0}</span></li>`).join('');
      overlay.innerHTML = `<div class="sk-card"><p class="muted">The word was</p><h2>${esc((st.word || '').toUpperCase())}</h2><ul class="sk-turn">${rows}</ul></div>`;
    } else if (st.phase === 'over') {
      const list = Object.keys(room.players).sort((a, b) => (st.scores[b] || 0) - (st.scores[a] || 0));
      const medals = ['🥇', '🥈', '🥉'];
      overlay.innerHTML = `<div class="sk-card"><h2>Final scores</h2><ul class="sk-turn podium">${list.map((id, i) =>
        `<li><span>${medals[i] || '#' + (i + 1)}</span><b style="color:${color(id)}">${esc(name(id))}</b><span>${st.scores[id] || 0}</span></li>`).join('')}</ul>
        ${room.isHost ? '<button class="btn primary sk-again">PLAY AGAIN</button>' : '<p class="muted">Waiting for the host…</p>'}</div>`;
      const again = overlay.querySelector('.sk-again');
      if (again) again.addEventListener('click', () => room.send({ t: 'sk-again' }));
    } else overlay.classList.add('hidden');
  }

  function render() {
    $('.sk-round b').textContent = Math.min(st.round || 1, st.rounds || 1);
    $('.sk-round span').textContent = st.rounds || '';
    $('.sk-tools').classList.toggle('hidden', !amDrawer());
    canvas.classList.toggle('can-draw', amDrawer());
    input.placeholder = amDrawer() ? 'You are drawing! Chat here…' : st.guessed.includes(room.myId) ? 'You got it! Chat with other solvers…' : 'Type your guess here…';
    renderScores(); renderWord();
    const key = st.phase + ':' + st.drawer + ':' + (st.phase === 'choosing' ? choices.length : '') + ':' + (st.phase === 'reveal' || st.phase === 'over' ? JSON.stringify(st.scores) : '');
    if (key !== lastPhaseKey) { lastPhaseKey = key; renderOverlay(); }
  }

  let choices = [];
  cleanups.push(room.on((msg) => {
    if (msg.t === 'sk-state') {
      const prevPhase = st.phase, prevDrawer = st.drawer;
      st = msg;
      deadline = performance.now() + msg.left; total = msg.total || 1;
      if (msg.phase === 'choosing' && (prevPhase !== 'choosing' || prevDrawer !== msg.drawer)) {
        myWord = ''; if (msg.drawer !== room.myId) choices = [];
        line(`<b style="color:${color(msg.drawer)}">${esc(name(msg.drawer))}</b> is drawing now!`, 'sys');
      }
      if (msg.phase === 'reveal' && prevPhase !== 'reveal') line(`The word was <b>${esc(msg.word)}</b>`, 'sys');
      if (msg.phase === 'over' && prevPhase !== 'over') line('Game over!', 'sys');
      render();
    }
    if (msg.t === 'sk-choices') { choices = msg.words; lastPhaseKey = ''; render(); }
    if (msg.t === 'sk-yourword') { myWord = msg.word; render(); }
    if (msg.t === 'sk-ops') { ops = msg.ops.map((o) => ({ ...o, pts: o.pts ? [...o.pts] : o.pts })); redraw(); }
    if (msg.t === 'sk-draw' && msg.by !== room.myId) handleOp(msg.op);
    if (msg.t === 'sk-msg') {
      if (msg.kind === 'correct') line(`<b>${esc(name(msg.from))}</b> guessed the word!`, 'good');
      else if (msg.kind === 'close') line(`'${esc(msg.text)}' is close!`, 'close');
      else if (msg.kind === 'secret') line(`<b style="color:${color(msg.from)}">${esc(name(msg.from))}</b> ${esc(msg.text)}`, 'secret');
      else if (msg.kind === 'sys') line(esc(msg.text), 'sys');
      else line(`<b style="color:${color(msg.from)}">${esc(name(msg.from))}</b> ${esc(msg.text)}`);
    }
  }));

  /* ---------- timer ---------- */
  const bar = $('.sk-timer .bar'), num = $('.sk-timer b');
  const C = 2 * Math.PI * 19;
  bar.style.strokeDasharray = C;
  let raf;
  const tick = () => {
    const left = Math.max(0, deadline - performance.now());
    const show = st.phase === 'drawing' || st.phase === 'choosing';
    num.textContent = show ? Math.ceil(left / 1000) : '--';
    bar.style.strokeDashoffset = show ? C * (1 - left / total) : C;
    $('.sk-timer').classList.toggle('low', show && st.phase === 'drawing' && left < 10000);
    raf = requestAnimationFrame(tick);
  };
  tick();
  cleanups.push(() => cancelAnimationFrame(raf));

  render();
  return () => cleanups.forEach((f) => f());
}
