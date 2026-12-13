import { Room } from './net.js';
import { GAMES, gameById } from './games/index.js';

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

let room = null;
let activeGame = null; // { id, instance }

// ---------- home ----------
const nameInput = $('name-input');
nameInput.value = localStorage.getItem('gn-name') || '';
const params = new URLSearchParams(location.search);
if (params.get('room')) $('code-input').value = params.get('room').toUpperCase();

function renderGameCards(container, clickable) {
  container.innerHTML = '';
  for (const g of GAMES) {
    const el = document.createElement(clickable ? 'button' : 'div');
    el.className = 'game-card' + (g.ready ? ' ready' : '');
    el.innerHTML = `<div class="cover" style="background:${g.art}">${g.cover ? `<img src="${g.cover}" alt="" loading="lazy">` : `<span class="emoji">${g.emoji}</span>`}
        <span class="tag">${g.ready ? '● PLAYABLE' : 'COMING SOON'}</span></div>
      <div class="info"><h4>${esc(g.name)}</h4><p>${esc(g.blurb)}</p></div>`;
    if (clickable) {
      el.disabled = !g.ready || !room.isHost;
      el.addEventListener('click', () => room.broadcast({ t: 'game', id: g.id }));
    }
    container.appendChild(el);
  }
}
renderGameCards($('home-games'), false);

function getName() {
  const n = nameInput.value.trim();
  if (!n) { $('home-error').textContent = 'Pick a nickname first.'; nameInput.focus(); return null; }
  localStorage.setItem('gn-name', n);
  return n;
}

function setBusy(b) { $('create-btn').disabled = b; $('join-btn').disabled = b; }

$('create-btn').addEventListener('click', async () => {
  const name = getName(); if (!name) return;
  setBusy(true); $('home-error').textContent = 'Creating room…';
  room = new Room();
  wireRoom();
  try { await room.host(name); enterRoom(); }
  catch (e) { $('home-error').textContent = 'Could not create a room: ' + (e.type || e.message); room = null; }
  setBusy(false);
});

async function join() {
  const name = getName(); if (!name) return;
  const code = $('code-input').value.trim().toUpperCase();
  if (code.length !== 5) { $('home-error').textContent = 'Room codes are 5 characters.'; return; }
  setBusy(true); $('home-error').textContent = 'Joining…';
  room = new Room();
  wireRoom();
  try { const w = await room.join(code, name); enterRoom(); if (w.game) startGame(w.game); }
  catch (e) { $('home-error').textContent = e.message; room = null; }
  setBusy(false);
}
$('join-btn').addEventListener('click', join);
$('code-input').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(); });

// ---------- room ----------
function wireRoom() {
  room.onPlayers = renderPlayers;
  room.onClose = (why) => { toast(why); setTimeout(() => (location.href = '/'), 1800); };
  room.on((msg, from) => {
    if (msg.t === 'chat') addChat(room.players[msg.from], msg.text);
    if (msg.t === 'sys') addSys(msg.text);
    if (msg.t === 'game') { if (room.isHost) room.currentGame = msg.id; msg.id ? startGame(msg.id) : stopGame(); }
  });
}

function enterRoom() {
  $('screen-home').classList.add('hidden');
  $('screen-room').classList.remove('hidden');
  $('room-code').textContent = room.code;
  $('room-badge').textContent = room.code;
  $('room-badge').classList.remove('hidden');
  $('picker-hint').textContent = room.isHost
    ? 'You are the host. Pick a game and everyone in the room will jump in.'
    : 'Waiting for the host to pick a game.';
  $('leave-game').classList.toggle('hidden', !room.isHost);
  history.replaceState(null, '', '/?room=' + room.code);
  renderGameCards($('picker-grid'), true);
  addSys(room.isHost ? 'Room created. Share the code or invite link with friends.' : 'You joined the room.');
  window.addEventListener('beforeunload', () => room && room.leave());
}

function renderPlayers(players) {
  const ul = $('player-list');
  ul.innerHTML = '';
  for (const p of Object.values(players)) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="dot" style="background:${p.color}"></span>${esc(p.name)}${room && p.id === room.myId ? ' (you)' : ''}
      ${p.isHost ? '<span class="host-tag">host</span>' : ''}`;
    ul.appendChild(li);
  }
}

function startGame(id) {
  const g = gameById(id);
  if (!g || !g.ready) return;
  stopGame();
  $('picker').classList.add('hidden');
  $('game-area').classList.remove('hidden');
  $('game-title').textContent = `${g.emoji} ${g.name}`;
  activeGame = { id, instance: g.start({ room, root: $('game-root'), players: room.players }) };
}

function stopGame() {
  if (activeGame) { activeGame.instance.stop(); activeGame = null; }
  $('game-area').classList.add('hidden');
  $('picker').classList.remove('hidden');
}

$('leave-game').addEventListener('click', () => room.isHost && room.broadcast({ t: 'game', id: null }));

$('copy-link').addEventListener('click', async () => {
  const link = `${location.origin}/?room=${room.code}`;
  try { await navigator.clipboard.writeText(link); toast('Invite link copied'); }
  catch { prompt('Copy this link:', link); }
});

// ---------- chat ----------
function addChat(player, text) {
  const log = $('chat-log');
  const div = document.createElement('div');
  div.innerHTML = `<b style="color:${player ? player.color : '#fff'}">${esc(player ? player.name : '?')}:</b>${esc(text)}`;
  log.appendChild(div); log.scrollTop = log.scrollHeight;
}
function addSys(text) {
  const log = $('chat-log');
  const div = document.createElement('div');
  div.className = 'sys'; div.textContent = text;
  log.appendChild(div); log.scrollTop = log.scrollHeight;
}
$('chat-form').addEventListener('submit', (e) => {
  e.preventDefault();
  const t = $('chat-input').value.trim();
  if (!t) return;
  room.send({ t: 'chat', text: t });
  $('chat-input').value = '';
});

// ---------- toast ----------
let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2500);
}
