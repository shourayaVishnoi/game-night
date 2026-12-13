import { Room, COLORS, AVATAR_END } from './net.js';
import { GAMES, WARMUP, gameById } from './games/index.js';
import { parseCustom } from './games/words.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const initials = (name) => {
  const parts = String(name).replace(/[^\p{L}\p{N} _-]/gu, '').split(/[\s_-]+/).filter(Boolean);
  if (parts.length > 1) return (parts[0][0] + parts[1][0]).toUpperCase();
  const w = parts[0] || String(name);
  const cap = [...w.slice(1)].find((c) => c !== c.toLowerCase());
  const s = w[0] + (cap || w[1] || '');
  return s.toUpperCase();
};
const avatarBg = (color) => {
  const i = Math.max(0, COLORS.indexOf(color));
  return `linear-gradient(90deg, ${color}, ${AVATAR_END[i]})`;
};

const SETTINGS = {
  rounds: [3, 5, 7],
  time: [60, 90, 120],
  map: ['S', 'M', 'L'],
};
const fmt = { rounds: (v) => v, time: (v) => v + 's', map: (v) => v };

let room = null;
let activeGame = null;      // { id, instance }
let pendingPick = null;     // game picked from the home page before the room exists
let lobby = { selected: 'sketch', settings: { rounds: 5, time: 90, map: 'M' }, ready: {}, custom: [], customOnly: false, opts: {}, picks: {} };

/* =================== HOME =================== */
const nameInput = $('name-input');
nameInput.value = localStorage.getItem('gn-name') || '';
const params = new URLSearchParams(location.search);
if (params.get('room')) $('code-input').value = params.get('room').toUpperCase().slice(0, 5);

function renderHomeCards() {
  $('home-games').innerHTML = GAMES.map((g) => `
    <article class="game-card accent-${g.accent}">
      <div class="art" style="background:${g.art}"><img src="${g.icon}" alt="" width="96" height="96"></div>
      <div class="card-body">
        <span class="category">${esc(g.category)}</span>
        <h3>${esc(g.name)}</h3>
        <p>${esc(g.blurb)}</p>
        <div class="card-foot"><span>👥 ${esc(g.players)}</span>
          <button class="btn primary pill" data-play="${g.id}">PLAY</button></div>
      </div>
    </article>`).join('');
  $('home-games').querySelectorAll('[data-play]').forEach((b) =>
    b.addEventListener('click', () => { pendingPick = b.dataset.play; createRoom(); }));
}
renderHomeCards();

function getName() {
  const n = nameInput.value.trim();
  if (!n) {
    $('home-error').textContent = 'Pick a nickname first.';
    nameInput.scrollIntoView({ behavior: 'smooth', block: 'center' });
    nameInput.focus();
    return null;
  }
  localStorage.setItem('gn-name', n);
  $('home-error').textContent = '';
  return n;
}
const setBusy = (b) => { $('create-btn').disabled = b; $('join-btn').disabled = b; };

async function createRoom() {
  const name = getName(); if (!name) return;
  setBusy(true); $('home-error').textContent = 'Creating room…';
  room = new Room(); wireRoom();
  try {
    await room.host(name);
    if (pendingPick) lobby.selected = pendingPick;
    const saved = localStorage.getItem('gn-custom') || '';
    lobby.custom = parseCustom(saved); lobby.customOnly = !!localStorage.getItem('gn-custom-only');
    $('cw-input').value = saved;
    enterRoom();
  } catch (e) { $('home-error').textContent = 'Could not create a room: ' + (e.type || e.message); room = null; }
  setBusy(false);
}
$('create-btn').addEventListener('click', () => { pendingPick = null; createRoom(); });

async function join() {
  const name = getName(); if (!name) return;
  const code = $('code-input').value.trim().toUpperCase();
  if (code.length !== 5) { $('home-error').textContent = 'Room codes are 5 characters.'; $('code-input').focus(); return; }
  setBusy(true); $('home-error').textContent = 'Joining…';
  room = new Room(); wireRoom();
  try { const w = await room.join(code, name); enterRoom(); if (w.game) startGame(w.game); }
  catch (e) { $('home-error').textContent = e.message; room = null; }
  setBusy(false);
}
$('join-btn').addEventListener('click', join);
$('code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });
nameInput.addEventListener('keydown', (e) => { if (e.key === 'Enter') createRoom(); });
$('nav-join').addEventListener('click', () => {
  const panel = document.querySelector('.join-panel');
  panel.scrollIntoView({ behavior: 'smooth', block: 'center' });
  panel.classList.remove('flash'); void panel.offsetWidth; panel.classList.add('flash');
  (nameInput.value.trim() ? $('code-input') : nameInput).focus({ preventScroll: true });
});

/* =================== ROOM =================== */
function wireRoom() {
  room.onPlayers = () => {
    if (room.isHost) {
      for (const id of Object.keys(lobby.ready)) if (!room.players[id]) delete lobby.ready[id];
      setTimeout(pushLobby, 0);
    }
    renderPlayers(); renderStatus();
  };
  room.onClose = (why) => { toast(why); setTimeout(() => (location.href = '/'), 1800); };
  room.on((msg) => {
    if (msg.t === 'chat') addChat(room.players[msg.from], msg.text);
    if (msg.t === 'sys') addSys(msg.text);
    if (msg.t === 'lobby') { lobby = msg.lobby; renderLobby(); }
    if (msg.t === 'game') { if (room.isHost) room.currentGame = msg.id; msg.id ? startGame(msg.id) : stopGame(); }
  });
  // Host-side lobby logic: players can ready up; only the host can pick games and settings.
  room.onHost((msg, from) => {
    const fromHost = from === room.myId;
    if (msg.t === 'ready') { lobby.ready[from] = !!msg.v; pushLobby(); }
    if (msg.t === 'pick' && fromHost && gameById(msg.id)) { lobby.selected = msg.id; pushLobby(); }
    if (msg.t === 'custom' && fromHost) {
      lobby.custom = parseCustom(msg.text); lobby.customOnly = !!msg.only;
      try { localStorage.setItem('gn-custom', msg.text); localStorage.setItem('gn-custom-only', msg.only ? '1' : ''); } catch {}
      pushLobby();
    }
    if (msg.t === 'opt' && fromHost && typeof msg.key === 'string' && typeof msg.val === 'string') { lobby.opts = { ...lobby.opts, [msg.key.slice(0, 20)]: msg.val.slice(0, 20) }; pushLobby(); }
    if (msg.t === 'mine' && typeof msg.key === 'string' && typeof msg.val === 'string' && room.players[from]) {
      lobby.picks = lobby.picks || {};
      lobby.picks[from] = { ...(lobby.picks[from] || {}), [msg.key.slice(0, 20)]: msg.val.slice(0, 20) }; pushLobby();
    }
    if (msg.t === 'set' && fromHost && SETTINGS[msg.key] && SETTINGS[msg.key].includes(msg.val)) { lobby.settings[msg.key] = msg.val; pushLobby(); }
  });
}
function pushLobby() { if (room && room.isHost) room.broadcast({ t: 'lobby', lobby }); }

function enterRoom() {
  document.body.classList.replace('on-home', 'on-room');
  $('screen-home').classList.add('hidden');
  $('screen-room').classList.remove('hidden');
  $('room-code').textContent = room.code;
  $('leave-game').classList.toggle('hidden', !room.isHost);
  history.replaceState(null, '', '/?room=' + room.code);
  window.scrollTo(0, 0);
  addSys(room.isHost ? 'Room created. Share the code or invite link with friends.' : 'You joined the room.');
  window.addEventListener('beforeunload', () => room && room.leave());
  renderPlayers(); renderLobby();
  if (room.isHost) pushLobby();
  setTimeout(sendSavedPicks, room.isHost ? 0 : 600);
}

function renderPlayers() {
  const list = Object.values(room.players);
  $('player-count').textContent = `${list.length} / ${COLORS.length}`;
  $('player-list').innerHTML = list.map((p) => {
    const ready = p.isHost || lobby.ready[p.id];
    return `<li class="chip${p.id === room.myId ? ' me' : ''}">
      <span class="avatar" style="background:${avatarBg(p.color)}">${esc(initials(p.name))}</span>
      <span class="chip-name"><b>${esc(p.name)}${p.id === room.myId ? ' (you)' : ''}</b>
        <span class="${ready ? 'ready' : ''}">${p.isHost ? 'Host' : ready ? 'Ready' : 'Not ready'}</span></span>
      ${p.isHost ? '<span class="badge">HOST</span>' : ''}
    </li>`;
  }).join('');
  $('invite-slot').classList.toggle('hidden', list.length >= COLORS.length);
}

function renderLobby() {
  if (!room) return;
  const isHost = room.isHost;
  const sel = gameById(lobby.selected) || GAMES[0];

  $('tiles').innerHTML = GAMES.map((g) => {
    const on = g.id === sel.id;
    return `<button class="tile accent-${g.accent}${on ? ' selected' : ''}" data-pick="${g.id}" ${isHost ? '' : 'disabled'}>
      <span class="tile-art" style="background:${g.art}"><img src="${g.icon}" alt="" width="58" height="58"></span>
      <span class="tile-text">
        <span class="category">${esc(g.category)}</span>
        <h4>${esc(g.name)}</h4>
        <span>${esc(g.players)} · ${esc(g.mins)}</span>
        ${on ? '<span class="sel-pill">SELECTED</span>' : g.ready ? '' : '<span class="soon-pill">COMING SOON</span>'}
      </span>
    </button>`;
  }).join('');
  $('tiles').querySelectorAll('[data-pick]').forEach((b) =>
    b.addEventListener('click', () => room.send({ t: 'pick', id: b.dataset.pick })));

  document.querySelectorAll('.segment').forEach((seg) => {
    const key = seg.dataset.key;
    const f = (sel.lobbyOpts && sel.lobbyOpts.fmt && sel.lobbyOpts.fmt[key]) || fmt[key];
    seg.innerHTML = SETTINGS[key].map((v) =>
      `<button data-val="${v}" class="${lobby.settings[key] === v ? 'on' : ''}" ${isHost ? '' : 'disabled'}>${f(v)}</button>`).join('');
    seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const raw = b.dataset.val; room.send({ t: 'set', key, val: isNaN(+raw) ? raw : +raw });
    }));
  });

  $('howto').className = `howto accent-${sel.accent}`;
  $('howto').querySelector('.howto-title').textContent = `HOW TO PLAY · ${sel.name.toUpperCase()}`;
  $('howto').querySelector('p').textContent = sel.howto;
  renderCustomWords(sel);
  renderGameOpts(sel);
  $('warmup-btn').disabled = !isHost;
  $('warmup-btn').textContent = isHost ? 'PLAY WARM-UP' : 'HOST STARTS WARM-UP';
  renderPlayers();
  renderStatus();
}

// Per-game lobby options: the host picks things like the track or map,
// and every player picks their own things like a car or a loadout.
function renderGameOpts(sel) {
  const o = sel.lobbyOpts || {};
  document.querySelectorAll('.setting[data-set]').forEach((el) => {
    const key = el.dataset.set;
    el.classList.toggle('hidden', (o.hide || []).includes(key));
    el.querySelector('.field-label').textContent = (o.labels && o.labels[key]) || { rounds: 'ROUNDS', time: 'ROUND TIME', map: 'MAP SIZE' }[key];
  });
  const box = $('game-opts');
  box.className = `game-opts accent-${sel.accent}`;
  const groups = [...(o.host || []).map((g) => ({ ...g, who: 'host' })), ...(o.player || []).map((g) => ({ ...g, who: 'player' }))];
  box.classList.toggle('hidden', !groups.length);
  if (!groups.length) { box.innerHTML = ''; return; }
  const me = room.players[room.myId] || {};
  const mine = (lobby.picks && lobby.picks[room.myId]) || {};
  box.innerHTML = groups.map((g, gi) => {
    const cur = g.who === 'host' ? (lobby.opts && lobby.opts[g.key]) || g.def : mine[g.key] || g.def;
    const can = g.who === 'player' || room.isHost;
    const curName = (g.choices.find((c) => c.id === cur) || g.choices[0]).name;
    return `<div class="opt-group">
      <div class="cw-head"><span class="field-label">${esc(g.label)}</span><span class="muted">${g.who === 'host' ? (room.isHost ? 'You pick' : 'Host picks') : 'Everyone picks their own'} · <b class="opt-cur">${esc(curName)}</b></span></div>
      <div class="opt-row">${g.choices.map((c) => `
        <button class="opt${c.id === cur ? ' on' : ''}" data-g="${gi}" data-id="${esc(c.id)}" ${can ? '' : 'disabled'} title="${esc(c.sub || c.name)}">
          ${g.draw ? `<canvas width="${g.w * 2}" height="${g.h * 2}" style="width:${g.w}px;height:${g.h}px"></canvas>` : ''}
          <span>${esc(c.name)}</span>
        </button>`).join('')}</div>
    </div>`;
  }).join('');
  box.querySelectorAll('.opt').forEach((b) => {
    const g = groups[+b.dataset.g];
    const cv = b.querySelector('canvas');
    if (cv && g.draw) g.draw(cv, b.dataset.id, me.color || '#00f0ff');
    b.addEventListener('click', () => {
      if (g.who === 'host') room.send({ t: 'opt', key: g.key, val: b.dataset.id });
      else { room.send({ t: 'mine', key: g.key, val: b.dataset.id }); try { localStorage.setItem('gn-pick-' + g.key, b.dataset.id); } catch {} }
    });
  });
}
// Re-send my saved personal picks (car, loadout…) when I enter a room.
function sendSavedPicks() {
  for (const g of GAMES) for (const p of (g.lobbyOpts && g.lobbyOpts.player) || []) {
    let v = null; try { v = localStorage.getItem('gn-pick-' + p.key); } catch {}
    const already = lobby.picks && lobby.picks[room.myId] && lobby.picks[room.myId][p.key];
    if (v && !already && p.choices.some((c) => c.id === v)) room.send({ t: 'mine', key: p.key, val: v });
  }
}

function renderCustomWords(sel) {
  const box = $('custom-words');
  box.classList.toggle('hidden', sel.id !== 'sketch');
  const n = (lobby.custom || []).length;
  $('cw-count').textContent = n ? `${n} word${n === 1 ? '' : 's'}` : '';
  $('cw-input').classList.toggle('hidden', !room.isHost);
  $('cw-readonly').classList.toggle('hidden', room.isHost);
  $('cw-readonly').textContent = n ? `The host added: ${lobby.custom.slice(0, 40).join(', ')}${n > 40 ? '…' : ''}` : 'The host can add custom words here.';
  $('cw-only').disabled = !room.isHost || n < 3;
  $('cw-only').checked = !!lobby.customOnly && n >= 3;
}
let cwTimer;
const sendCustom = () => room && room.isHost && room.send({ t: 'custom', text: $('cw-input').value, only: $('cw-only').checked });
$('cw-input').addEventListener('input', () => { clearTimeout(cwTimer); cwTimer = setTimeout(sendCustom, 400); });
$('cw-only').addEventListener('change', sendCustom);

function renderStatus() {
  if (!room) return;
  const sel = gameById(lobby.selected) || GAMES[0];
  const others = Object.values(room.players).filter((p) => !p.isHost);
  const readyCount = others.filter((p) => lobby.ready[p.id]).length + 1;
  const total = others.length + 1;
  const waiting = others.filter((p) => !lobby.ready[p.id]).map((p) => p.name);
  const allReady = waiting.length === 0;

  let text = `${readyCount} of ${total} ready`;
  if (total === 1) text = 'Just you so far · invite some friends';
  else if (!allReady) text += ` · waiting on ${waiting.slice(0, 2).join(', ')}${waiting.length > 2 ? ` +${waiting.length - 2}` : ''}`;
  const needMore = sel.ready && total < (sel.minPlayers || 1);
  if (!sel.ready) text += ` · ${sel.name} is coming soon`;
  else if (needMore) text = `${sel.name} needs at least ${sel.minPlayers} players · invite a friend`;
  $('status-text').textContent = text;
  $('status-dot').classList.toggle('go', allReady && total > 1);

  const btn = $('start-btn');
  if (room.isHost) {
    btn.textContent = !sel.ready ? 'COMING SOON' : needMore ? `NEED ${sel.minPlayers} PLAYERS` : 'START GAME';
    btn.disabled = !sel.ready || needMore;
  } else {
    const me = !!lobby.ready[room.myId];
    btn.textContent = me ? 'READY ✓' : 'READY UP';
    btn.disabled = false;
  }
}

$('start-btn').addEventListener('click', () => {
  if (room.isHost) {
    const sel = gameById(lobby.selected);
    if (sel && sel.ready && Object.keys(room.players).length >= (sel.minPlayers || 1)) room.broadcast({ t: 'game', id: sel.id });
  } else {
    room.send({ t: 'ready', v: !lobby.ready[room.myId] });
  }
});
$('warmup-btn').addEventListener('click', () => room.isHost && room.broadcast({ t: 'game', id: WARMUP.id }));
$('leave-game').addEventListener('click', () => room.isHost && room.broadcast({ t: 'game', id: null }));
$('leave-room').addEventListener('click', () => { if (room) room.leave(); location.href = '/'; });

function startGame(id) {
  const g = gameById(id);
  if (!g || !g.ready) return;
  stopGame();
  $('picker').classList.add('hidden');
  $('game-area').classList.remove('hidden');
  $('game-title').textContent = g.name;
  document.body.classList.add('in-game');
  activeGame = { id, instance: g.start({ room, root: $('game-root'), players: room.players, settings: { ...lobby.settings, ...(lobby.opts || {}), picks: lobby.picks || {}, custom: lobby.custom || [], customOnly: !!lobby.customOnly } }) };
}
function stopGame() {
  if (activeGame) { activeGame.instance.stop(); activeGame = null; }
  $('game-area').classList.add('hidden');
  $('picker').classList.remove('hidden');
  document.body.classList.remove('in-game');
}

async function copyInvite() {
  const link = `${location.origin}/?room=${room.code}`;
  try { await navigator.clipboard.writeText(link); toast('Invite link copied'); }
  catch { prompt('Copy this link:', link); }
}
$('copy-link').addEventListener('click', copyInvite);
$('invite-slot').addEventListener('click', copyInvite);

/* =================== CHAT =================== */
function addLine(html, cls) {
  const log = $('chat-log');
  const div = document.createElement('div');
  if (cls) div.className = cls;
  div.innerHTML = html;
  log.appendChild(div); log.scrollTop = log.scrollHeight;
}
const addChat = (p, text) => addLine(`<b style="color:${p ? p.color : '#fff'}">${esc(p ? p.name : '?')}</b>${esc(text)}`);
const addSys = (text) => addLine(esc(text), 'sys');
$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('chat-input').value.trim();
  if (!t) return;
  room.send({ t: 'chat', text: t });
  $('chat-input').value = '';
});

/* =================== TOAST =================== */
let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2500);
}
