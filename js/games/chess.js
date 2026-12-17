// Neon Chess: two players, full rules, optional clocks. Everyone else watches.
// The host holds the game state and checks every move; players send moves.
import { initial, legalMoves, apply, san, outcome, inCheck } from './chess-rules.js';
import { makeBots, isBot, who, chessMove } from './bots.js';

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const GLYPH = { K: '♚', Q: '♛', R: '♜', B: '♝', N: '♞', P: '♟' };
const VS = '︎';   // keep glyphs as text, not emoji
const CLOCKS = { '3': [180, 2], '5': [300, 3], '10': [600, 5], '0': null };
const fmt = (ms) => { if (ms == null) return '∞'; const s = Math.max(0, Math.ceil(ms / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
const VALUE = { P: 1, N: 3, B: 3, R: 5, Q: 9, K: 0 };

export default {
  id: 'chess',
  name: 'Neon Chess',
  ready: true,
  minPlayers: 2,
  start({ room, root, settings, watching }) {
    const cleanups = [];
    cleanups.push(runClient(room, root, watching));
    if (room.isHost) cleanups.push(runHost(room, settings));
    return { stop() { cleanups.forEach((f) => f && f()); root.innerHTML = ''; } };
  },
};

/* ============================ HOST ============================ */
function runHost(room, settings) {
  const clock = CLOCKS[settings?.clock ?? '5'] === undefined ? CLOCKS['5'] : CLOCKS[settings?.clock ?? '5'];
  let s, seats, moves, last, clocks, turnStart, over, drawOffer, game = 0, botTimer;
  // Playing the computer: the host picks its strength in the lobby. It sits in when there's
  // only one person in the room, or always if the host picked it.
  const level = ['easy', 'medium', 'hard'].includes(settings?.bot) ? settings.bot : null;
  const bot = makeBots(1)[0];
  const bots = { [bot.id]: { name: `${bot.name.replace(' 🤖', '')} (${level || 'medium'}) 🤖`, color: bot.color } };
  const present = (id) => room.players[id] || (isBot(id) && bots[id]);

  function begin(swap) {
    const ids = Object.keys(room.players);
    if (level || ids.length < 2) ids.splice(1, ids.length, bot.id);
    if (!seats || !present(seats.w) || !present(seats.b)) {
      const two = ids.slice(0, 2).sort(() => Math.random() - 0.5);
      seats = { w: two[0], b: two[1] };
    } else if (swap) seats = { w: seats.b, b: seats.w };
    s = initial(); moves = []; last = null; over = null; drawOffer = null; game++;
    clocks = clock ? { w: clock[0] * 1000, b: clock[0] * 1000 } : null;
    turnStart = Date.now();
    push();
  }
  function push() {
    room.broadcast({ t: 'ch-state', s: { b: s.b, turn: s.turn, castle: s.castle, ep: s.ep, half: s.half }, seats, moves, last, clocks, inc: clock ? clock[1] : 0, elapsed: Date.now() - turnStart, over, drawOffer, check: !over && inCheck(s), game, bots });
    // The computer's turn: think after a short pause so the move is easy to follow.
    clearTimeout(botTimer);
    if (!over && isBot(seats[s.turn])) botTimer = setTimeout(() => {
      if (over || !isBot(seats[s.turn])) return;
      const m = chessMove(s, level || 'medium');
      if (m) play(s.turn, m);
    }, 700 + Math.random() * 600);
    // A draw offer to the computer: it accepts only when it is behind.
    if (!over && drawOffer && isBot(seats[drawOffer === 'w' ? 'b' : 'w'])) setTimeout(() => { if (!over && drawOffer) { const bc = drawOffer === 'w' ? 'b' : 'w'; drawOffer = null; if (materialFor(bc) < 0) finish('draw', 'agreement'); else push(); } }, 900);
  }
  const materialFor = (c) => s.b.reduce((a, p) => (p ? a + (p[0] === c ? 1 : -1) * VALUE[p[1]] : a), 0);
  function play(color, m) {
    if (clocks) { clocks[color] -= Date.now() - turnStart; if (clocks[color] <= 0) return finish(color === 'w' ? 'b' : 'w', 'time'); clocks[color] += clock[1] * 1000; }
    moves.push(san(s, m));
    s = { ...apply(s, m) };
    last = { from: m.from, to: m.to };
    turnStart = Date.now(); drawOffer = null;
    const o = outcome(s);
    if (o) return finish(o.result, o.reason);
    push();
  }
  function finish(result, reason) { over = { result, reason }; room.result?.(seats && seats[result] ? [seats[result]] : []); push(); }

  const off = room.onHost((msg, from) => {
    if (msg.t === 'rejoin') { push(); return; } // a player came back after a refresh: resend the state
    if (msg.t === 'ch-again' && from === room.myId && over) { begin(true); return; }
    if (msg.t === 'left' && !over && seats && (from === seats.w || from === seats.b)) { finish(from === seats.w ? 'b' : 'w', 'opponent left'); return; }
    if (over || !seats) return;
    const color = from === seats.w ? 'w' : from === seats.b ? 'b' : null;
    if (!color) return;
    if (msg.t === 'ch-resign') return finish(color === 'w' ? 'b' : 'w', 'resignation');
    if (msg.t === 'ch-draw') {
      if (drawOffer && drawOffer !== color) return finish('draw', 'agreement');
      drawOffer = color; push(); return;
    }
    if (msg.t === 'ch-move' && color === s.turn) {
      const m = legalMoves(s, +msg.from).find((x) => x.to === +msg.to && (!x.promo || x.promo === (msg.promo || 'Q')));
      if (!m) return push();
      play(color, m);
    }
  });
  const flag = setInterval(() => {
    if (!over && clocks && Date.now() - turnStart >= clocks[s.turn]) { clocks[s.turn] = 0; finish(s.turn === 'w' ? 'b' : 'w', 'time'); }
  }, 250);
  begin(false);
  return () => { clearInterval(flag); clearTimeout(botTimer); off(); };
}

/* ============================ CLIENT ============================ */
function runClient(room, root, watching = () => {}) {
  root.innerHTML = `
  <div class="chs">
    <div class="chs-boardwrap">
      <div class="chs-board"></div>
      <div class="chs-promo hidden"></div>
    </div>
    <aside class="chs-side">
      <div class="chs-player chs-top"></div>
      <div class="chs-status"></div>
      <ol class="chs-moves"></ol>
      <div class="chs-actions">
        <button class="btn ghost sm chs-draw">OFFER DRAW</button>
        <button class="btn ghost sm chs-resign">RESIGN</button>
      </div>
      <div class="chs-player chs-bottom"></div>
    </aside>
    <div class="hud-overlay chs-over hidden"></div>
  </div>`;
  const $ = (q) => root.querySelector(q);
  let st = null, sel = null, recvAt = 0, flip = false, myColor = null, lastGame = 0, confirmResign = false;

  function name(id) { const p = room.players[id] || (st && st.bots && st.bots[id]); return p ? p.name : 'Player'; }
  function playerCard(color) {
    if (!st) return '';
    const id = st.seats[color], p = room.players[id] || (st.bots && st.bots[id]) || { color: '#9a94c9', name: 'Player' };
    const caps = capturedBy(color);
    const running = !st.over && st.s.turn === color;
    const t = st.clocks ? st.clocks[color] - (running ? st.elapsed + (Date.now() - recvAt) : 0) : null;
    return `<div class="chs-pname"><span class="chs-swatch ${color}"></span><b style="color:${p.color}">${esc(p.name)}${id === room.myId && !room.local ? ' (you)' : ''}</b></div>
      <div class="chs-caps">${caps.list.map((g) => `<span class="${color === 'w' ? 'b' : 'w'}">${GLYPH[g]}${VS}</span>`).join('')}${caps.adv > 0 ? `<em>+${caps.adv}</em>` : ''}</div>
      <div class="chs-clock ${running ? 'on' : ''} ${t != null && t < 20000 ? 'low' : ''}">${fmt(t)}</div>`;
  }
  function capturedBy(color) {
    const start = { P: 8, N: 2, B: 2, R: 2, Q: 1 }, foe = color === 'w' ? 'b' : 'w';
    const have = (c) => { const n = { P: 0, N: 0, B: 0, R: 0, Q: 0 }; st.s.b.forEach((p) => { if (p && p[0] === c && p[1] !== 'K') n[p[1]]++; }); return n; };
    const hf = have(foe), hm = have(color), list = [];
    for (const t of ['Q', 'R', 'B', 'N', 'P']) for (let i = 0; i < Math.max(0, start[t] - hf[t]); i++) list.push(t);
    const mat = (n) => Object.entries(n).reduce((a, [t, k]) => a + VALUE[t] * k, 0);
    return { list, adv: mat(hm) - mat(hf) };
  }

  function render() {
    if (!st) return;
    const state = { ...st.s, history: [] };
    const myTurn = !st.over && myColor === st.s.turn;
    const legal = myTurn && sel != null ? legalMoves(state, sel) : [];
    const kingSq = st.check ? st.s.b.indexOf(st.s.turn + 'K') : -1;
    let html = '';
    for (let row = 0; row < 8; row++) for (let col = 0; col < 8; col++) {
      const r = flip ? row : 7 - row, f = flip ? 7 - col : col, i = r * 8 + f;
      const p = st.s.b[i];
      const cls = ['chs-sq', (r + f) % 2 ? 'light' : 'dark'];
      if (st.last && (st.last.from === i || st.last.to === i)) cls.push('last');
      if (sel === i) cls.push('sel');
      if (i === kingSq) cls.push('check');
      const tgt = legal.find((m) => m.to === i);
      if (tgt) cls.push(p || tgt.enpassant ? 'cap' : 'dot');
      if (p && myTurn && p[0] === myColor) cls.push('mine');
      html += `<div class="${cls.join(' ')}" data-i="${i}">${p ? `<span class="chs-pc ${p[0]}">${GLYPH[p[1]]}${VS}</span>` : ''}${col === 0 ? `<i class="rk">${r + 1}</i>` : ''}${row === 7 ? `<i class="fl">${'abcdefgh'[f]}</i>` : ''}</div>`;
    }
    $('.chs-board').innerHTML = html;
    const topColor = flip ? 'w' : 'b';
    $('.chs-top').innerHTML = playerCard(topColor);
    $('.chs-bottom').innerHTML = playerCard(topColor === 'w' ? 'b' : 'w');
    const turnName = name(st.seats[st.s.turn]);
    $('.chs-status').innerHTML = st.over ? '' : myColor ? (myTurn ? `<b class="go">${room.local ? esc(turnName) + ' to move' : 'Your move'}</b>${st.check ? ' · <b class="warn">CHECK</b>' : ''}` : `${esc(turnName)} is thinking…${st.check ? ' · <b class="warn">CHECK</b>' : ''}`)
      : `You're watching · ${esc(turnName)} to move`;
    if (st.drawOffer && myColor && st.drawOffer !== myColor && !st.over) $('.chs-status').innerHTML += `<div class="chs-offer">${esc(name(st.seats[st.drawOffer]))} offers a draw <button class="btn secondary sm chs-accept">ACCEPT</button></div>`;
    const acc = $('.chs-accept'); if (acc) acc.onclick = () => room.send({ t: 'ch-draw' });
    const mv = [];
    for (let k = 0; k < st.moves.length; k += 2) mv.push(`<li><span>${k / 2 + 1}.</span><b>${esc(st.moves[k])}</b><b>${esc(st.moves[k + 1] || '')}</b></li>`);
    $('.chs-moves').innerHTML = mv.join('') || '<li class="muted">No moves yet. White starts.</li>';
    $('.chs-moves').scrollTop = 1e6;
    $('.chs-actions').classList.toggle('hidden', !myColor || !!st.over);
    $('.chs-draw').textContent = st.drawOffer === myColor ? 'DRAW OFFERED' : 'OFFER DRAW';
    $('.chs-draw').disabled = st.drawOffer === myColor;
    $('.chs-resign').textContent = confirmResign ? 'CONFIRM RESIGN?' : 'RESIGN';
  }

  $('.chs-board').addEventListener('click', (e) => {
    const sq = e.target.closest('.chs-sq'); if (!sq || !st || st.over || myColor !== st.s.turn) return;
    const i = +sq.dataset.i, p = st.s.b[i];
    if (sel != null) {
      const ms = legalMoves({ ...st.s, history: [] }, sel).filter((m) => m.to === i);
      if (ms.length) {
        if (ms[0].promo) return askPromo(sel, i);
        room.send({ t: 'ch-move', from: sel, to: i }); sel = null; render(); return;
      }
    }
    sel = p && p[0] === myColor && sel !== i ? i : null;
    render();
  });
  function askPromo(from, to) {
    const box = $('.chs-promo');
    box.innerHTML = `<span>Promote to</span>${['Q', 'R', 'B', 'N'].map((t) => `<button data-t="${t}" class="chs-pc ${myColor}">${GLYPH[t]}${VS}</button>`).join('')}`;
    box.classList.remove('hidden');
    box.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      room.send({ t: 'ch-move', from, to, promo: b.dataset.t }); box.classList.add('hidden'); sel = null; render();
    }));
  }
  $('.chs-resign').addEventListener('click', () => {
    if (!confirmResign) { confirmResign = true; render(); setTimeout(() => { confirmResign = false; if ($('.chs-board')) render(); }, 3000); return; }
    confirmResign = false; room.send({ t: 'ch-resign' });
  });
  $('.chs-draw').addEventListener('click', () => room.send({ t: 'ch-draw' }));

  const off = room.on((msg) => {
    if (msg.t !== 'ch-state') return;
    st = msg; recvAt = Date.now();
    myColor = msg.seats.w === room.myId ? 'w' : msg.seats.b === room.myId ? 'b' : null;
    watching(!myColor);
    if (msg.game !== lastGame) { lastGame = msg.game; flip = myColor === 'b'; sel = null; $('.chs-over').classList.add('hidden'); }
    render();
    if (msg.over) {
      const o = msg.over, ov = $('.chs-over');
      const title = o.result === 'draw' ? 'DRAW' : msg.seats[o.result] === room.myId ? 'YOU WIN!' : myColor ? 'YOU LOSE' : `${name(msg.seats[o.result]).toUpperCase()} WINS`;
      ov.innerHTML = `<div class="hud-card"><h2>${esc(title)}</h2><p class="muted">${o.result === 'draw' ? 'Draw' : (o.result === 'w' ? 'White' : 'Black') + ' wins'} by ${esc(o.reason)} · ${Math.ceil(msg.moves.length / 2)} moves</p>
        ${room.isHost ? '<button class="btn primary chs-again">REMATCH (SWAP COLOURS)</button>' : '<p class="muted">Waiting for the host to start a rematch…</p>'}
        <button class="btn ghost sm chs-view">VIEW BOARD</button></div>`;
      ov.classList.remove('hidden');
      const a = ov.querySelector('.chs-again'); if (a) a.onclick = () => room.send({ t: 'ch-again' });
      ov.querySelector('.chs-view').onclick = () => ov.classList.add('hidden');
    }
  });
  const tick = setInterval(() => { if (st && st.clocks && !st.over) { $('.chs-top').innerHTML = playerCard(flip ? 'w' : 'b'); $('.chs-bottom').innerHTML = playerCard(flip ? 'b' : 'w'); } }, 250);
  return () => { off(); clearInterval(tick); };
}
