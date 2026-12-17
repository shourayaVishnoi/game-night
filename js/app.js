import { Room, COLORS, AVATAR_END } from './net.js';
import { GAMES, WARMUP, GROUPS, gameById } from './games/index.js';
import { parseCustom } from './games/words.js';
import { play, prefs, setSfx, setMusic, musicActive } from './sfx.js';
import { computeAwards, drawAwards } from './awards.js';
import { LocalRoom, LOCAL_GAMES, MAX_LOCAL } from './local.js';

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
const ss = {
  get: (k) => { try { return JSON.parse(sessionStorage.getItem(k)); } catch { return null; } },
  set: (k, v) => { try { v == null ? sessionStorage.removeItem(k) : sessionStorage.setItem(k, JSON.stringify(v)); } catch {} },
};

const SETTINGS = {
  rounds: [3, 5, 7],
  time: [60, 90, 120],
  map: ['S', 'M', 'L'],
};
const fmt = { rounds: (v) => v, time: (v) => v + 's', map: (v) => v };
const REACTIONS = ['😂', '🔥', '👏', '😮', '😭', 'GG'];

let room = null;
let entered = false;
let activeGame = null;      // { id, instance }
let startToken = 0;
let pendingPick = null;     // game picked from the home page before the room exists
let lobby = { selected: 'sketch', settings: { rounds: 5, time: 90, map: 'M' }, ready: {}, custom: [], customOnly: false, opts: {}, picks: {}, night: { wins: {}, names: {}, log: [] } };
let seenResults = -1;
// Small read-only status object the automated tests look at.
const gn = (window.__gn = { game: null, gameMsgs: 0 });
const ROOM_MSGS = new Set(['players', 'game', 'lobby', 'chat', 'sys', 'react', 'handover', 'vote']);   // -1 until the first lobby update, so joiners don't get old win toasts

/* =================== SOUND TOGGLES =================== */
function renderSound() {
  $('sfx-btn').setAttribute('aria-pressed', prefs.sfx);
  $('sfx-btn').title = prefs.sfx ? 'Sound effects on' : 'Sound effects off';
  $('sfx-btn').querySelector('span').textContent = prefs.sfx ? '🔊' : '🔈';
  $('music-btn').setAttribute('aria-pressed', prefs.music);
  $('music-btn').title = prefs.music ? 'Lobby music on' : 'Lobby music off';
}
$('sfx-btn').addEventListener('click', () => { setSfx(!prefs.sfx); renderSound(); });
$('music-btn').addEventListener('click', () => { setMusic(!prefs.music); if (prefs.music) musicActive(entered && !activeGame); renderSound(); });
renderSound();

/* =================== HOME =================== */
const nameInput = $('name-input');
nameInput.value = localStorage.getItem('gn-name') || '';
const params = new URLSearchParams(location.search);
if (params.get('room')) $('code-input').value = params.get('room').toUpperCase().slice(0, 5);
$('stat-games').textContent = GAMES.length;

const playCounts = (() => { try { return JSON.parse(localStorage.getItem('gn-plays')) || {}; } catch { return {}; } })();
let homeFilter = 'all';
function renderHomeCards() {
  $('game-filters').innerHTML = GROUPS.map(([id, label]) => {
    const n = id === 'all' ? GAMES.length : GAMES.filter((g) => g.group === id).length;
    return `<button class="chip-filter${id === homeFilter ? ' on' : ''}" data-filter="${id}" aria-pressed="${id === homeFilter}">${label} <span>${n}</span></button>`;
  }).join('');
  $('game-filters').querySelectorAll('[data-filter]').forEach((b) =>
    b.addEventListener('click', () => { homeFilter = b.dataset.filter; play('click'); renderHomeCards(); }));

  const list = GAMES.filter((g) => homeFilter === 'all' || g.group === homeFilter);
  $('home-games').innerHTML = list.map((g) => {
    const plays = playCounts[g.id] || 0;
    const badge = g.isNew ? '<span class="card-badge new">NEW</span>' : plays >= 2 ? `<span class="card-badge">PLAYED ${plays}×</span>` : '';
    return `
    <article class="game-card accent-${g.accent}">
      <div class="art" style="background:${g.art}">
        <img class="shot" src="/img/previews/${g.id}.webp" alt="" loading="lazy" width="480" height="270" onerror="this.remove()">
        <img class="icon" src="${g.icon}" alt="" width="96" height="96">
        ${badge}
      </div>
      <div class="card-body">
        <span class="category">${esc(g.category)}</span>
        <h3>${esc(g.name)}</h3>
        <p>${esc(g.blurb)}</p>
        <div class="card-foot"><span>👥 ${esc(g.players)}</span>
          ${LOCAL_GAMES.includes(g.id) ? `<button class="btn ghost pill sm" data-local="${g.id}" title="Pass-and-play: take turns on this device" aria-label="Play ${esc(g.name)} on one device">ONE DEVICE</button>` : ''}
          <button class="btn primary pill" data-play="${g.id}" aria-label="Play ${esc(g.name)}">PLAY</button></div>
      </div>
    </article>`;
  }).join('');
  $('home-games').querySelectorAll('[data-play]').forEach((b) =>
    b.addEventListener('click', () => { pendingPick = b.dataset.play; createRoom(); }));
  $('home-games').querySelectorAll('[data-local]').forEach((b) =>
    b.addEventListener('click', () => startLocal(b.dataset.local)));
}
renderHomeCards();

function getName() {
  const n = nameInput.value.trim();
  if (!n) {
    $('home-error').textContent = 'Pick a nickname first.';
    play('error');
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
  } catch (e) { $('home-error').textContent = 'Could not create a room: ' + (e.type || e.message); play('error'); room = null; }
  setBusy(false);
}
$('create-btn').addEventListener('click', () => { pendingPick = null; createRoom(); });

// Pass-and-play: everyone shares this device and takes turns. No room code, no network.
function startLocal(pick) {
  const me = nameInput.value.trim();
  if (me) localStorage.setItem('gn-name', me);
  room = new LocalRoom([me || 'Player 1', 'Player 2']);
  wireRoom();
  room.onTurn = (id) => showPass(room.players[id]);
  lobby.selected = LOCAL_GAMES.includes(pick) ? pick : LOCAL_GAMES[0];
  enterRoom();
}
$('local-btn').addEventListener('click', () => startLocal(null));

async function join() {
  const name = getName(); if (!name) return;
  const code = $('code-input').value.trim().toUpperCase();
  if (code.length !== 5) { $('home-error').textContent = 'Room codes are 5 characters.'; play('error'); $('code-input').focus(); return; }
  setBusy(true); $('home-error').textContent = 'Joining…';
  room = new Room(); wireRoom();
  try { await room.join(code, name); }
  catch (e) { $('home-error').textContent = e.message; play('error'); room = null; }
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

// Coming back after a refresh: rejoin the same room with the same seat.
(async function autoRejoin() {
  const saved = ss.get('gn-room');
  const code = params.get('room') && params.get('room').toUpperCase();
  if (!saved || !code || saved.code !== code) return;
  setBusy(true); $('home-error').textContent = `Rejoining room ${code}…`;
  room = new Room(); wireRoom();
  room.code = code; room.myName = saved.name;
  const ok = await room.recover(saved.host ? 0 : 1);
  if (!ok && !entered) { $('home-error').textContent = 'That room has closed. Start a new one or join another.'; room = null; ss.set('gn-room', null); }
  setBusy(false);
})();

/* =================== ROOM =================== */
function wireRoom() {
  room.onPlayers = () => {
    if (room.isHost) {
      for (const id of Object.keys(lobby.ready)) if (!room.players[id]) delete lobby.ready[id];
      setTimeout(pushLobby, 0);
    }
    if (entered) { renderPlayers(); renderStatus(); }
  };
  room.onClose = (why) => {
    ss.set('gn-room', null);
    toast(why); play('leave');
    setTimeout(() => (location.href = '/'), 1800);
  };
  room.onStatus = (text) => {
    $('net-status').textContent = text || '';
    $('net-status').classList.toggle('hidden', !text);
  };
  room.onWelcome = (msg) => {
    if (!entered) enterRoom();
    else { addSys('Reconnected.'); saveSession(); }
    if (msg.game) startGame(msg.game); else stopGame();
  };
  room.onRole = () => {
    // This player took over as host: end any game and keep the lobby going.
    if (!entered) enterRoom();
    stopGame();
    room.currentGame = null;
    room.broadcast({ t: 'game', id: null });
    saveSession();
    renderLobby();
    pushLobby();
    toast('You are now the host');
  };
  room.onResult = (ids) => {
    const g = gameById(activeGame && activeGame.id);
    if (!g || g.id === WARMUP.id) return;
    const night = lobby.night || (lobby.night = { wins: {}, names: {}, log: [] });
    for (const id of ids) {
      night.wins[id] = (night.wins[id] || 0) + 1;
      night.names[id] = room.players[id].name;
    }
    night.log = [...night.log, { game: g.name, id: g.id, who: ids.map((id) => room.players[id].name), ids }].slice(-40);
    openVote(g.id);
    pushLobby();
  };
  room.on((msg) => {
    if (activeGame && !ROOM_MSGS.has(msg.t)) gn.gameMsgs++;
    if (msg.t === 'chat') { addChat(room.players[msg.from], msg.text); if (msg.from !== room.myId) play('chat'); }
    if (msg.t === 'react') showReaction(room.players[msg.from], msg.e);
    if (msg.t === 'sys') { addSys(msg.text); if (/ joined$| is back$/.test(msg.text)) play('join'); if (/ left$/.test(msg.text)) play('leave'); }
    if (msg.t === 'lobby') { lobby = msg.lobby; renderLobby(); checkResults(); renderVote(); }
    if (msg.t === 'handover') addSys(`${room.players[msg.to]?.name || 'Someone'} is taking over as host…`);
    if (msg.t === 'game') {
      if (room.isHost) { room.currentGame = msg.id; if (lobby.vote) { lobby.vote = null; clearTimeout(voteTimer); pushLobby(); } }
      msg.id ? startGame(msg.id) : stopGame();
    }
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
    if (msg.t === 'rejoin') pushLobby();
    if (msg.t === 'vote' && room.local && lobby.vote && lobby.vote.opts.includes(msg.v)) { for (const id of Object.keys(room.players)) lobby.vote.votes[id] = msg.v; pushLobby(); checkVote(); return; }
    if (msg.t === 'vote' && lobby.vote && typeof msg.v === 'string' && lobby.vote.opts.includes(msg.v) && room.players[from]) {
      lobby.vote.votes[from] = msg.v; pushLobby(); checkVote();
    }
    if (msg.t === 'vote-go' && fromHost && lobby.vote) goVote();
  });
}
function pushLobby() { if (room && room.isHost) room.broadcast({ t: 'lobby', lobby }); }
function saveSession() { if (room && !room.local) ss.set('gn-room', { code: room.code, name: room.myName, host: room.isHost }); }

function enterRoom() {
  entered = true;
  $('home-error').textContent = '';
  document.body.classList.replace('on-home', 'on-room');
  $('screen-home').classList.add('hidden');
  $('screen-room').classList.remove('hidden');
  $('room-code').textContent = room.local ? 'THIS DEVICE' : room.code;
  document.body.classList.toggle('local-mode', !!room.local);
  if (room.local) { $('room-label').textContent = 'PLAYING ON'; $('pick-kicker').textContent = 'PASS-AND-PLAY GAMES'; }
  if (!room.local) history.replaceState(null, '', '/?room=' + room.code);
  window.scrollTo(0, 0);
  addSys(room.local ? 'Playing on one device. Add everyone who is playing, then pass the device round on each turn.' : room.isHost ? 'Room created. Share the code or invite link with friends.' : 'You joined the room.');
  // Closing or refreshing the tab drops the connection right away; the room keeps this
  // player's seat for a little while so a refresh puts them straight back in.
  window.addEventListener('pagehide', () => { try { room && room.peer && room.peer.destroy(); } catch {} });
  saveSession();
  seenResults = room.isHost ? (lobby.night && lobby.night.log.length) || 0 : -1;
  renderPlayers(); renderLobby();
  if (room.isHost) pushLobby();
  setTimeout(sendSavedPicks, room.isHost ? 0 : 600);
  musicActive(true);
}

function renderPlayers() {
  if (!room) return;
  if (room.local) return renderLocalPlayers();
  const list = Object.values(room.players).sort((a, b) => (a.seq || 0) - (b.seq || 0));
  $('player-count').textContent = `${list.length} / ${COLORS.length}`;
  $('player-list').innerHTML = list.map((p) => {
    const ready = p.isHost || lobby.ready[p.id];
    const state = p.away ? 'Reconnecting…' : p.isHost ? 'Host' : ready ? 'Ready' : 'Not ready';
    const canManage = room.isHost && p.id !== room.myId;
    return `<li class="chip${p.id === room.myId ? ' me' : ''}${p.away ? ' away' : ''}">
      <span class="avatar" style="background:${avatarBg(p.color)}" aria-hidden="true">${esc(initials(p.name))}</span>
      <span class="chip-name"><b>${esc(p.name)}${p.id === room.myId ? ' (you)' : ''}</b>
        <span class="${ready && !p.away ? 'ready' : ''}">${state}</span></span>
      ${p.isHost ? '<span class="badge">HOST</span>' : ''}
      ${canManage ? `<span class="chip-actions">
        <button class="mini" data-host="${esc(p.id)}" ${p.away ? 'disabled' : ''} title="Make ${esc(p.name)} the host" aria-label="Make ${esc(p.name)} the host">👑</button>
        <button class="mini danger" data-kick="${esc(p.id)}" title="Remove ${esc(p.name)} from the room" aria-label="Remove ${esc(p.name)} from the room">✕</button>
      </span>` : ''}
    </li>`;
  }).join('');
  $('player-list').querySelectorAll('[data-kick]').forEach((b) => b.addEventListener('click', () => {
    const p = room.players[b.dataset.kick];
    if (p && confirmInline(b, `Remove ${p.name}?`)) room.kick(p.id);
  }));
  $('player-list').querySelectorAll('[data-host]').forEach((b) => b.addEventListener('click', () => {
    const p = room.players[b.dataset.host];
    if (p && confirmInline(b, `Make ${p.name} host?`)) { room.handOver(p.id); toast(`${p.name} is taking over as host`); }
  }));
  $('invite-slot').classList.toggle('hidden', list.length >= COLORS.length);
  renderNight();
}
// Pass-and-play: everyone's seat is on this device, so names are edited right in the list.
function renderLocalPlayers() {
  const list = room.order().map((id) => room.players[id]);
  $('player-count').textContent = `${list.length} / ${MAX_LOCAL}`;
  $('player-list').innerHTML = list.map((p, i) => `<li class="chip local-chip">
      <span class="avatar" style="background:${avatarBg(p.color)}" aria-hidden="true">${esc(initials(p.name))}</span>
      <input class="field local-name" data-rename="${esc(p.id)}" value="${esc(p.name)}" maxlength="16" aria-label="Player ${i + 1} name">
      ${list.length > 1 ? `<button class="mini danger" data-remove="${esc(p.id)}" title="Remove ${esc(p.name)}" aria-label="Remove ${esc(p.name)}">✕</button>` : ''}
    </li>`).join('');
  $('player-list').querySelectorAll('[data-rename]').forEach((el) => {
    el.addEventListener('change', () => room.renamePlayer(el.dataset.rename, el.value));
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter') el.blur(); });
  });
  $('player-list').querySelectorAll('[data-remove]').forEach((b) => b.addEventListener('click', () => { play('leave'); room.removePlayer(b.dataset.remove); }));
  $('invite-slot').textContent = '+ Add a player';
  $('invite-slot').classList.toggle('hidden', list.length >= MAX_LOCAL || !!activeGame);
  renderNight();
}
// "Pass the device" banner when the turn moves to someone else on this device.
let passTimer;
function showPass(p) {
  if (!p) return;
  const el = $('pass-banner');
  el.innerHTML = `<span class="avatar" style="background:${avatarBg(p.color)}" aria-hidden="true">${esc(initials(p.name))}</span><span><em>PASS TO</em><b>${esc(p.name)}</b></span>`;
  el.classList.remove('hidden', 'show'); void el.offsetWidth; el.classList.add('show');
  play('click');
  clearTimeout(passTimer); passTimer = setTimeout(() => el.classList.add('hidden'), 1800);
}

// Two-step confirm without a browser dialog: the first click arms the button, the second acts.
function confirmInline(btn, label) {
  if (btn.dataset.armed) return true;
  btn.dataset.armed = '1'; const old = btn.textContent; btn.textContent = '✓'; btn.title = label + ' Click again to confirm.';
  btn.setAttribute('aria-label', label + ' Press again to confirm.');
  toast(label + ' Click again to confirm.');
  setTimeout(() => { if (btn.isConnected) { delete btn.dataset.armed; btn.textContent = old; } }, 3000);
  return false;
}

/* ---------- night scoreboard ---------- */
function renderNight() {
  const night = lobby.night || { wins: {}, names: {}, log: [] };
  const rows = Object.entries(night.wins).sort((a, b) => b[1] - a[1]);
  $('night-panel').classList.toggle('empty', !rows.length);
  if (!rows.length) { $('night-list').innerHTML = '<li class="muted">Win a game to get on the board.</li>'; $('night-last').textContent = ''; return; }
  const medals = ['🥇', '🥈', '🥉'];
  $('night-list').innerHTML = rows.map(([id, n], i) => {
    const p = room.players[id];
    return `<li class="${id === room.myId ? 'me' : ''}"><span>${medals[i] || i + 1}</span><b style="color:${p ? p.color : 'var(--muted)'}">${esc(p ? p.name : night.names[id] || 'Player')}</b><em>${n} win${n === 1 ? '' : 's'}</em></li>`;
  }).join('');
  $('awards-btn').classList.toggle('hidden', !night.log.length);
  const last = night.log[night.log.length - 1];
  $('night-last').textContent = last ? `Last: ${last.who.length ? last.who.join(' & ') : 'nobody'} won ${last.game} · ${night.log.length} game${night.log.length === 1 ? '' : 's'} played` : '';
}
function checkResults() {
  const log = (lobby.night && lobby.night.log) || [];
  if (seenResults >= 0 && log.length > seenResults) {
    const last = log[log.length - 1];
    if (last.who.length) { toast(`🏆 ${last.who.join(' & ')} won ${last.game}`); play('win'); }
  }
  seenResults = log.length;
}

function renderLobby() {
  if (!room || !entered) return;
  const isHost = room.isHost;
  const sel = gameById(lobby.selected) || GAMES[0];
  if (sel.load) sel.load().catch(() => {}); // warm up the selected game so it starts instantly

  $('tiles').innerHTML = GAMES.filter((g) => !room.local || LOCAL_GAMES.includes(g.id)).map((g) => {
    const on = g.id === sel.id;
    return `<button class="tile accent-${g.accent}${on ? ' selected' : ''}" data-pick="${g.id}" aria-pressed="${on}" ${isHost ? '' : 'aria-disabled="true"'}>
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
    b.addEventListener('click', () => { if (!room.isHost) { toast('Only the host picks the game'); return; } play('click'); room.send({ t: 'pick', id: b.dataset.pick }); }));

  document.querySelectorAll('.segment').forEach((seg) => {
    const key = seg.dataset.key;
    const f = (sel.lobbyOpts && sel.lobbyOpts.fmt && sel.lobbyOpts.fmt[key]) || fmt[key];
    seg.innerHTML = SETTINGS[key].map((v) =>
      `<button data-val="${v}" class="${lobby.settings[key] === v ? 'on' : ''}" aria-pressed="${lobby.settings[key] === v}" ${isHost ? '' : 'disabled'}>${f(v)}</button>`).join('');
    seg.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => {
      const raw = b.dataset.val; play('click'); room.send({ t: 'set', key, val: isNaN(+raw) ? raw : +raw });
    }));
  });

  $('howto').className = `howto accent-${sel.accent}`;
  $('howto').querySelector('.howto-title').textContent = `HOW TO PLAY · ${sel.name.toUpperCase()}`;
  $('howto').querySelector('p').textContent = sel.howto;
  renderCustomWords(sel);
  renderGameOpts(sel);
  $('warmup-btn').disabled = !isHost || !!room.local;
  $('warmup-btn').textContent = isHost ? 'PLAY WARM-UP' : 'HOST STARTS WARM-UP';
  $('leave-game').classList.toggle('hidden', !isHost);
  renderPlayers();
  renderStatus();
}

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
        <button class="opt${c.id === cur ? ' on' : ''}" data-g="${gi}" data-key="${esc(g.key)}" data-id="${esc(c.id)}" ${can ? '' : 'disabled'} title="${esc(c.sub || c.name)}">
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
  if (!room || !entered) return;
  const sel = gameById(lobby.selected) || GAMES[0];
  if (room.local) {
    const n = Object.keys(room.players).length;
    $('status-text').textContent = `${n} player${n === 1 ? '' : 's'} on this device · pass it round on each turn${n === 1 ? ' (a computer player joins you)' : ''}`;
    $('status-dot').classList.add('go');
    const btn = $('start-btn'); btn.textContent = 'START GAME'; btn.disabled = false; btn.removeAttribute('aria-pressed');
    return;
  }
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
    btn.removeAttribute('aria-pressed');
  } else {
    const me = !!lobby.ready[room.myId];
    btn.textContent = me ? 'READY ✓' : 'READY UP';
    btn.setAttribute('aria-pressed', me);
    btn.disabled = false;
  }
}

$('start-btn').addEventListener('click', () => {
  if (room.isHost) {
    const sel = gameById(lobby.selected);
    if (sel && sel.ready && Object.keys(room.players).length >= (sel.minPlayers || 1)) room.broadcast({ t: 'game', id: sel.id });
  } else {
    play('click');
    room.send({ t: 'ready', v: !lobby.ready[room.myId] });
  }
});
$('warmup-btn').addEventListener('click', () => room.isHost && room.broadcast({ t: 'game', id: WARMUP.id }));
$('leave-game').addEventListener('click', () => room.isHost && room.broadcast({ t: 'game', id: null }));
$('leave-room').addEventListener('click', () => { ss.set('gn-room', null); if (room) room.leave(); setTimeout(() => (location.href = '/'), 200); });

async function startGame(id) {
  const g = gameById(id);
  if (!g || !g.ready) return;
  stopGame();
  const token = ++startToken;
  $('picker').classList.add('hidden');
  $('game-area').classList.remove('hidden');
  $('game-title').textContent = g.name;
  document.body.classList.add('in-game');
  musicActive(false);
  play('start');
  // Hold game messages while the game's code loads, then hand them over, so nobody misses the opening state.
  room.hold();
  let mod = g;
  if (g.load) {
    $('game-root').innerHTML = '<p class="muted loading">Loading game…</p>';
    try { mod = (await g.load()).default; }
    catch { if (token === startToken) { room.release(); toast('Could not load the game. Check your connection.'); stopGame(); } return; }
  }
  if (token !== startToken) return;
  $('game-root').innerHTML = '';
  gn.game = id; gn.gameMsgs = 0;
  if (room.local) room.setGame(id);
  activeGame = { id, instance: mod.start({ room, root: $('game-root'), players: room.players, settings: { ...lobby.settings, ...(lobby.opts || {}), picks: lobby.picks || {}, custom: lobby.custom || [], customOnly: !!lobby.customOnly },
    // A game calls watching(true) when this player is only watching (arrived mid-game or the game is full).
    watching: (on) => { if (token === startToken && !room.local) $('watch-pill').classList.toggle('hidden', !on); } }) };
  room.release();
  if (id !== WARMUP.id) { playCounts[id] = (playCounts[id] || 0) + 1; try { localStorage.setItem('gn-plays', JSON.stringify(playCounts)); } catch {} }
  showHowto(g);
  renderVote();
  $('game-title').focus({ preventScroll: true });
}
function stopGame() {
  startToken++;
  if (room) room.release();
  if (activeGame) { activeGame.instance.stop(); activeGame = null; }
  if (room && room.local) { room.setGame(null); renderPlayers(); }
  gn.game = null;
  $('watch-pill').classList.add('hidden');
  $('howto-card').classList.add('hidden');
  $('next-bar').classList.add('hidden');
  $('game-area').classList.add('hidden');
  $('picker').classList.remove('hidden');
  document.body.classList.remove('in-game');
  if (entered) musicActive(true);
}

async function copyInvite() {
  const link = `${location.origin}/?room=${room.code}`;
  if (navigator.share && matchMedia('(pointer: coarse)').matches) {
    try { await navigator.share({ title: 'Game Night', text: `Join my Game Night room ${room.code}`, url: link }); return; } catch {}
  }
  try { await navigator.clipboard.writeText(link); toast('Invite link copied'); }
  catch { prompt('Copy this link:', link); }
}
$('copy-link').addEventListener('click', copyInvite);
$('invite-slot').addEventListener('click', () => {
  if (!room || !room.local) return copyInvite();
  const id = room.addPlayer(); play('join');
  const el = id && document.querySelector(`[data-rename="${id}"]`); if (el) { el.focus(); el.select(); }
});

/* =================== CHAT =================== */
function addLine(html, cls) {
  const log = $('chat-log');
  const div = document.createElement('div');
  if (cls) div.className = cls;
  div.innerHTML = html;
  log.appendChild(div); log.scrollTop = log.scrollHeight;
  while (log.children.length > 200) log.firstChild.remove();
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

/* ---------- emoji reactions ---------- */
$('reactions').innerHTML = REACTIONS.map((e) => `<button type="button" data-e="${e}" aria-label="React ${e}">${e}</button>`).join('');
let lastReact = 0;
$('reactions').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-e]'); if (!b || !room) return;
  if (Date.now() - lastReact < 600) return; // keep it fun, not spammy
  lastReact = Date.now();
  room.send({ t: 'react', e: b.dataset.e });
});
function showReaction(p, e) {
  if (!REACTIONS.includes(e)) return;
  play('react');
  addLine(`<b style="color:${p ? p.color : '#fff'}">${esc(p ? p.name : '?')}</b><span class="react-inline">${esc(e)}</span>`);
  const el = document.createElement('div');
  el.className = 'float-react';
  el.style.left = `${10 + Math.random() * 80}%`;
  el.innerHTML = `<span>${esc(e)}</span><small style="color:${p ? p.color : '#fff'}">${esc(p ? p.name : '')}</small>`;
  el.setAttribute('aria-hidden', 'true');
  $('react-layer').appendChild(el);
  setTimeout(() => el.remove(), 2600);
}


/* =================== WHAT'S NEXT VOTE =================== */
// When a game ends, everyone votes: rematch, one of three other games, or back to the lobby.
// The host can go with the leading choice at any time; once everyone has voted it starts by itself.
let voteTimer;
const humansHere = () => Object.values(room.players).filter((p) => !p.away);
function openVote(after) {
  const n = Object.keys(room.players).length;
  const others = GAMES.filter((g) => g.ready && g.id !== after && (!room.local || LOCAL_GAMES.includes(g.id)) && n >= (g.minPlayers || 1)).sort(() => Math.random() - 0.5).slice(0, 3);
  lobby.vote = { after, opts: ['again', ...others.map((g) => g.id), 'lobby'], votes: {} };
}
function tally() {
  const v = lobby.vote, count = Object.fromEntries(v.opts.map((o) => [o, 0]));
  for (const [pid, o] of Object.entries(v.votes)) if (room.players[pid] && o in count) count[o]++;
  return count;
}
function leader() {
  const count = tally();
  return lobby.vote.opts.reduce((best, o) => (count[o] > count[best] ? o : best), 'again');
}
function checkVote() {
  clearTimeout(voteTimer);
  if (!lobby.vote) return;
  if (humansHere().every((p) => lobby.vote.votes[p.id])) voteTimer = setTimeout(goVote, 1500);
}
function goVote() {
  if (!room.isHost || !lobby.vote) return;
  clearTimeout(voteTimer);
  const pick = leader(), after = lobby.vote.after;
  lobby.vote = null;
  if (pick === 'lobby') { pushLobby(); room.broadcast({ t: 'game', id: null }); return; }
  const id = pick === 'again' ? after : pick;
  lobby.selected = id; pushLobby();
  room.broadcast({ t: 'game', id });
}
function renderVote() {
  const v = lobby.vote, bar = $('next-bar');
  const show = !!(v && activeGame && activeGame.id === v.after);
  bar.classList.toggle('hidden', !show);
  if (!show) return;
  const count = tally(), mine = v.votes[room.myId];
  const label = (o) => (o === 'again' ? '🔁 Rematch' : o === 'lobby' ? '🏠 Back to lobby' : gameById(o).name);
  const dots = (o) => Object.entries(v.votes).filter(([pid, x]) => x === o && room.players[pid]).map(([pid]) => `<span style="background:${room.players[pid].color}" title="${esc(room.players[pid].name)}"></span>`).join('');
  $('next-opts').innerHTML = v.opts.map((o) => `<button class="next-opt${mine === o ? ' mine' : ''}" data-vote="${o}" aria-pressed="${mine === o}">${esc(label(o))}<i>${dots(o)}</i><b>${count[o]}</b></button>`).join('')
    + (room.isHost ? `<button class="btn primary sm next-go" id="vote-go">GO WITH ${esc(label(leader()).replace(/^\W+ /, '').toUpperCase())}</button>` : '');
  const voted = Object.keys(v.votes).filter((id) => room.players[id]).length;
  $('next-note').textContent = `${voted} of ${humansHere().length} voted${room.isHost ? ' · starts when everyone has voted' : ' · the host can start any time'}`;
  $('next-opts').querySelectorAll('[data-vote]').forEach((b) => b.addEventListener('click', () => { play('click'); room.send({ t: 'vote', v: b.dataset.vote }); }));
  const go = $('vote-go'); if (go) go.addEventListener('click', () => room.send({ t: 'vote-go' }));
}

/* =================== HOW TO PLAY CARD =================== */
// Shown when a game starts, for the first two times someone plays it. "? How to play" reopens it.
const ACCENT = { cyan: '#00f0ff', magenta: '#ff2bd6', lime: '#b6ff3b', amber: '#ffb020', violet: '#7b2cff' };
const seenHowto = () => { try { return JSON.parse(localStorage.getItem('gn-howto-seen')) || {}; } catch { return {}; } };
function showHowto(g, force) {
  const seen = seenHowto();
  if (!force && (seen.all || (seen[g.id] || 0) >= 2)) return;
  if (!force) { seen[g.id] = (seen[g.id] || 0) + 1; try { localStorage.setItem('gn-howto-seen', JSON.stringify(seen)); } catch {} }
  const card = $('howto-card');
  card.style.setProperty('--accent', ACCENT[g.accent] || ACCENT.cyan);
  $('howto-card-title').textContent = g.name;
  $('howto-card-text').textContent = g.howto || '';
  $('howto-card-keys').innerHTML = (g.controls || []).map(([k, a]) => `<dt>${esc(k)}</dt><dd>${esc(a)}</dd>`).join('');
  card.classList.remove('hidden');
  $('howto-close').focus({ preventScroll: true });
  howtoAt = Date.now();
}
let howtoAt = 0;
window.addEventListener('keydown', (e) => { if (Date.now() - howtoAt > 250) hideHowto(e); }, true);
function hideHowto(e) {
  const card = $('howto-card');
  if (card.classList.contains('hidden')) return;
  card.classList.add('hidden');
  if (e && e.type === 'keydown') { e.preventDefault(); e.stopPropagation(); }
}
$('howto-card').addEventListener('click', () => hideHowto());
$('howto-open').addEventListener('click', () => { const g = gameById(activeGame && activeGame.id); if (g) showHowto(g, true); });

/* =================== END-OF-NIGHT AWARDS =================== */
async function openAwards() {
  const night = lobby.night || { log: [], names: {} };
  // Make sure everyone on the night's log has a name, even if they already went home.
  const names = { ...(night.names || {}) };
  for (const p of Object.values(room.players)) names[p.id] = p.name;
  const n = { ...night, names };
  const list = computeAwards(n);
  $('awards-list').innerHTML = list.length ? list.map((a) => `<li><span>${a.icon}</span><b>${esc(a.title.toUpperCase())}</b><em><strong>${esc(a.who.join(' & '))}</strong> · ${esc(a.why)}</em></li>`).join('')
    : '<li><span>🎮</span><b>NO AWARDS YET</b><em>Finish a game to earn one.</em></li>';
  $('awards-modal').classList.remove('hidden');
  $('awards-close').focus();
  play('win');
  await drawAwards($('awards-canvas'), n, room.code);
}
const awardsBlob = () => new Promise((r) => $('awards-canvas').toBlob(r, 'image/png'));
$('awards-btn').addEventListener('click', openAwards);
$('awards-close').addEventListener('click', () => $('awards-modal').classList.add('hidden'));
$('awards-modal').addEventListener('click', (e) => { if (e.target.id === 'awards-modal') $('awards-modal').classList.add('hidden'); });
window.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('awards-modal').classList.add('hidden'); });
$('awards-download').addEventListener('click', async () => {
  const url = URL.createObjectURL(await awardsBlob());
  const a = document.createElement('a'); a.href = url; a.download = 'game-night-awards.png'; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
});
$('awards-share').addEventListener('click', async () => {
  const file = new File([await awardsBlob()], 'game-night-awards.png', { type: 'image/png' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file], title: 'Game Night awards' }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': file })]); toast('Awards image copied'); }
  catch { $('awards-download').click(); }
});

/* =================== TOAST =================== */
let toastTimer;
function toast(text) {
  const el = $('toast');
  el.textContent = text; el.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => el.classList.add('hidden'), 2500);
}

/* =================== INSTALLABLE APP =================== */
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  window.addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
}
let installPrompt = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installPrompt = e; $('install-btn').classList.remove('hidden'); });
$('install-btn').addEventListener('click', async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  await installPrompt.userChoice.catch(() => {});
  installPrompt = null; $('install-btn').classList.add('hidden');
});
