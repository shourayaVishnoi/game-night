// Peer-to-peer room networking.
// The player who hosts a room runs the game: every other player connects to the
// host, and the host is the single source of truth (star topology).
// All messages are plain JSON objects with a `t` (type) field.
//
// Reliability:
// - Each browser tab has a stable player id (kept in sessionStorage), so a player who
//   refreshes or drops for a moment comes back into the same seat with the same score.
// - When the host disappears, the remaining players agree on a new host (the longest
//   present player goes first) who takes over the room code, and everyone reconnects.
// - A TURN relay (from /api/turn, when it is set up) lets players behind strict
//   networks (mobile data, school or office wifi) connect.

const PREFIX = 'gamenight-v1-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Each player gets a colour and a gradient partner for their avatar (from the Figma player chips).
export const COLORS = ['#00f0ff', '#ff2bd6', '#b6ff3b', '#ffb020', '#7b2cff', '#ff5c5c', '#3dffb5', '#fff35c', '#5c8bff', '#ff8a1f'];
export const AVATAR_END = ['#7b2cff', '#ffb020', '#00f0ff', '#ff2bd6', '#ff2bd6', '#ffb020', '#00f0ff', '#ff2bd6', '#00f0ff', '#7b2cff'];

const AWAY_GRACE_MS = 25000;   // how long a dropped player keeps their seat
const RECOVER_MS = 60000;      // how long players try to find or become the new host
const STEP_MS = 5000;          // wait per place in line before trying to take over as host

export function makeCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

// A stable id for this browser tab. sessionStorage survives a refresh but not a new tab.
export function myPid() {
  let id = null;
  try { id = sessionStorage.getItem('gn-pid'); } catch {}
  if (!id) {
    id = 'p' + Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
    try { sessionStorage.setItem('gn-pid', id); } catch {}
  }
  return id;
}

// ICE servers: public STUN, plus TURN relay credentials from our serverless endpoint when configured.
const STUN = [{ urls: 'stun:stun.l.google.com:19302' }, { urls: 'stun:stun.cloudflare.com:3478' }];
let icePromise = null;
export function iceServers() {
  if (!icePromise) {
    icePromise = (async () => {
      try {
        const ctl = new AbortController();
        const timer = setTimeout(() => ctl.abort(), 2500);
        const r = await fetch('/api/turn', { signal: ctl.signal });
        clearTimeout(timer);
        if (r.ok) {
          const j = await r.json();
          if (Array.isArray(j.iceServers) && j.iceServers.length) return [...STUN, ...j.iceServers];
        }
      } catch {}
      return STUN;
    })();
  }
  return icePromise;
}
const newPeer = async (id) => {
  const opts = { debug: 0, config: { iceServers: await iceServers() } };
  return id ? new Peer(id, opts) : new Peer(opts);
};
// Room-level messages that are never held back while a game loads.
const PASS = new Set(['players', 'game', 'lobby', 'chat', 'sys', 'react', 'handover']);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export class Room {
  constructor() {
    this.isHost = false;
    this.code = null;
    this.myId = myPid();
    this.myName = 'Player';
    this.players = {};        // pid -> { id, name, color, isHost, seq, away }
    this.handlers = new Set(); // (msg, fromId) => void, called on every player for broadcast messages
    this.hostHandlers = new Set(); // (msg, fromId) => void, host only, for player->host messages
    this.onPlayers = () => {};
    this.onClose = () => {};
    this.onRole = () => {};    // called when this player becomes the host
    this.onStatus = () => {};  // (text|null) connection status for the UI
    this.onResult = () => {};  // host only: (winnerIds) when a game reports its winners
    this.onWelcome = () => {}; // client: (welcomeMsg) after (re)connecting to a host
    this.conns = new Map();   // host: pid -> DataConnection
    this.hostConn = null;     // client: connection to host
    this.banned = new Set();  // host: pids that were kicked
    this.awayTimers = new Map();
    this.seq = 0;
    this.leaving = false;
    this.recovering = false;
    this.successor = null;    // pid the host handed the room to
  }

  // ---------- setup ----------
  /** Create a new room, or take over `code` as the new host (claim). */
  async host(name, code = null) {
    this.myName = name;
    const claim = !!code;
    const peer = await newPeer(PREFIX + (code || makeCode()));
    return new Promise((resolve, reject) => {
      let done = false;
      peer.on('open', () => {
        done = true;
        if (this.peer && this.peer !== peer) try { this.peer.destroy(); } catch {}
        this.peer = peer;
        this.hostConn = null;
        this.isHost = true;
        this.code = peer.id.slice(PREFIX.length);
        if (!claim) { this.players = {}; this.seq = 0; }
        this.seq = Math.max(this.seq, ...Object.values(this.players).map((p) => p.seq || 0));
        for (const p of Object.values(this.players)) {
          p.isHost = false;
          if (p.id !== this.myId) { p.away = true; this._startAway(p.id); }
        }
        this._addPlayer(this.myId, name, true);
        peer.on('connection', (conn) => this._acceptConn(conn));
        peer.on('disconnected', () => { if (!this.leaving) try { peer.reconnect(); } catch {} });
        resolve(this.code);
      });
      peer.on('error', (err) => {
        if (done) { console.warn('peer error', err); return; }
        peer.destroy();
        if (err.type === 'unavailable-id' && !claim) this.host(name).then(resolve, reject);
        else reject(err);
      });
    });
  }

  /** Join the room `code`. Resolves with the welcome message. */
  async join(code, name, timeoutMs = 12000) {
    this.myName = name;
    const peer = await newPeer();
    return new Promise((resolve, reject) => {
      let settled = false;
      const fail = (msg, type) => { if (!settled) { settled = true; clearTimeout(timer); peer.destroy(); const e = new Error(msg); e.type = type; reject(e); } };
      const timer = setTimeout(() => fail('Could not reach that room. Check the code and try again.', 'timeout'), timeoutMs);
      peer.on('error', (err) => {
        if (err.type === 'peer-unavailable') fail('No room with that code is open right now.', 'missing');
        else fail('Connection problem: ' + err.type, err.type);
      });
      peer.on('open', () => {
        const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        conn.on('open', () => conn.send({ t: 'hello', name, pid: this.myId }));
        conn.on('data', (msg) => {
          if (!settled) {
            if (msg.t === 'full') { fail('That room is full.', 'full'); return; }
            if (msg.t === 'kicked') { fail('The host removed you from this room.', 'kicked'); return; }
            if (msg.t !== 'welcome') return;
            settled = true; clearTimeout(timer);
            if (this.peer && this.peer !== peer) try { this.peer.destroy(); } catch {}
            this.peer = peer; this.hostConn = conn; this.isHost = false;
            this.code = code;
            this.players = msg.players;
            this.onPlayers(this.players);
            this.onWelcome(msg);
            resolve(msg);
            return;
          }
          if (msg.t === 'kicked') { this.leaving = true; this.onClose('The host removed you from the room.'); return; }
          if (msg.t === 'handover') this.successor = msg.to;
          this._dispatch(msg, msg._from);
        });
        conn.on('close', () => { if (settled && this.hostConn === conn) this._lostHost(); });
      });
    });
  }

  /**
   * Find the room again after losing the host, or after a page refresh.
   * Players take turns (by how long they have been in the room) trying to take over the code.
   */
  async recover(rank) {
    if (this.recovering || this.leaving) return;
    this.recovering = true;
    const t0 = Date.now();
    const code = this.code;
    try {
      while (!this.leaving && Date.now() - t0 < RECOVER_MS) {
        this.onStatus('Reconnecting to the room…');
        try { await this.join(code, this.myName, 5000); this.onStatus(null); return true; }
        catch (e) { if (e.type === 'kicked' || e.type === 'full') { this.onClose(e.message); return false; } }
        if (Date.now() - t0 >= rank * STEP_MS) {
          try {
            await this.host(this.myName, code);
            this.onStatus(null);
            this.onRole();
            this.broadcast({ t: 'players', players: this.players });
            this.broadcast({ t: 'sys', text: `${this.myName} is now the host` });
            return true;
          } catch { /* someone else holds the code: try joining them */ }
        }
        await wait(1200);
      }
      this.onStatus(null);
      if (!this.leaving) this.onClose('Lost connection to the room.');
      return false;
    } finally { this.recovering = false; }
  }

  _lostHost() {
    if (this.leaving) return;
    const hostId = Object.values(this.players).find((p) => p.isHost)?.id;
    const line = Object.values(this.players)
      .filter((p) => p.id !== hostId && !p.away)
      .sort((a, b) => (a.id === this.successor ? -1 : b.id === this.successor ? 1 : (a.seq || 0) - (b.seq || 0)));
    let rank = line.findIndex((p) => p.id === this.myId);
    if (rank < 0) rank = line.length;
    if (hostId && this.players[hostId]) this.players[hostId].away = true;
    this.hostConn = null;
    this.successor = null;
    this.onPlayers(this.players);
    this.recover(rank);
  }

  // ---------- host internals ----------
  _acceptConn(conn) {
    let pid = null;
    conn.on('data', (msg) => {
      if (msg.t === 'hello') {
        pid = typeof msg.pid === 'string' && /^[\w-]{4,40}$/.test(msg.pid) ? msg.pid : conn.peer;
        if (this.banned.has(pid)) { conn.send({ t: 'kicked' }); setTimeout(() => conn.close(), 300); return; }
        const back = this.players[pid];
        const present = Object.values(this.players).filter((p) => !p.away || p.id === pid).length;
        if (!back && Object.keys(this.players).length >= COLORS.length) {
          // Make room by dropping anyone who is away, or say the room is full.
          const gone = Object.values(this.players).find((p) => p.away);
          if (gone && present < COLORS.length) this._removePlayer(gone.id);
          else { conn.send({ t: 'full' }); return; }
        }
        const old = this.conns.get(pid);
        this.conns.set(pid, conn);
        if (old && old !== conn) try { old.close(); } catch {}
        if (back) {
          back.away = false; back.name = String(msg.name || back.name).trim().slice(0, 16) || back.name;
          clearTimeout(this.awayTimers.get(pid)); this.awayTimers.delete(pid);
          this.onPlayers(this.players);
        } else this._addPlayer(pid, msg.name, false);
        conn.send({ t: 'welcome', players: this.players, game: this.currentGame || null });
        this.broadcast({ t: 'players', players: this.players });
        this.broadcast({ t: 'sys', text: `${this.players[pid].name} ${back ? 'is back' : 'joined'}` });
        // A player who came back, or a new player arriving mid-game, needs the game's current state.
        if (back || this.currentGame) for (const h of this.hostHandlers) h({ t: 'rejoin', fresh: !back }, pid);
        return;
      }
      if (!pid || !this.players[pid] || this.conns.get(pid) !== conn) return;
      if (msg.t === 'bye') { this._removePlayer(pid); return; }
      this._toHost(msg, pid);
    });
    const dropped = () => { if (pid && this.conns.get(pid) === conn) this._setAway(pid); };
    conn.on('close', dropped);
    conn.on('error', dropped);
  }

  _setAway(id) {
    const p = this.players[id];
    if (!p || p.away) return;
    p.away = true;
    this.conns.delete(id);
    this.broadcast({ t: 'players', players: this.players });
    this._startAway(id);
    // Let games forget held-down keys, so a dropped player doesn't keep running.
    for (const h of this.hostHandlers) h({ t: 'away' }, id);
  }
  _startAway(id) {
    clearTimeout(this.awayTimers.get(id));
    this.awayTimers.set(id, setTimeout(() => { if (this.players[id]?.away) this._removePlayer(id); }, AWAY_GRACE_MS));
  }

  _addPlayer(id, name, isHost) {
    const prev = this.players[id];
    const used = new Set(Object.values(this.players).filter((p) => p.id !== id).map((p) => p.color));
    const color = prev?.color || COLORS.find((c) => !used.has(c)) || COLORS[0];
    const clean = String(name || 'Player').trim().slice(0, 16) || 'Player';
    this.players[id] = { id, name: clean, color, isHost, seq: prev?.seq || ++this.seq, away: false };
    this.onPlayers(this.players);
  }

  _removePlayer(id) {
    if (!this.players[id]) return;
    const name = this.players[id].name;
    delete this.players[id];
    const c = this.conns.get(id);
    this.conns.delete(id);
    clearTimeout(this.awayTimers.get(id)); this.awayTimers.delete(id);
    if (c) setTimeout(() => { try { c.close(); } catch {} }, 300);
    this.broadcast({ t: 'players', players: this.players });
    this.broadcast({ t: 'sys', text: `${name} left` });
    for (const h of this.hostHandlers) h({ t: 'left', id }, id);
  }

  _toHost(msg, fromId) {
    // Chat and reactions are relayed by the host directly; everything else goes to host handlers.
    if (msg.t === 'chat') {
      this.broadcast({ t: 'chat', from: fromId, text: String(msg.text).slice(0, 120) });
      return;
    }
    if (msg.t === 'react' && typeof msg.e === 'string') {
      this.broadcast({ t: 'react', from: fromId, e: msg.e.slice(0, 8) });
      return;
    }
    if (this.held) { this.held.push(['h', msg, fromId]); return; }
    for (const h of this.hostHandlers) h(msg, fromId);
  }

  // While a game's code is loading, game messages wait here so the game sees them once it starts.
  hold() { if (!this.held) this.held = []; }
  release() {
    const q = this.held; this.held = null;
    if (q) for (const [kind, msg, from] of q) (kind === 'h' ? this._toHost(msg, from) : this._dispatch(msg, from));
  }

  _dispatch(msg, fromId) {
    if (this.held && !PASS.has(msg.t)) { this.held.push(['d', msg, fromId]); return; }
    if (msg.t === 'players') { this.players = msg.players; this.onPlayers(this.players); }
    for (const h of this.handlers) h(msg, fromId);
  }

  // ---------- public API ----------
  /** Send a message from this player to the host (host delivers to itself). */
  send(msg) {
    if (this.isHost) this._toHost(msg, this.myId);
    else if (this.hostConn && this.hostConn.open) this.hostConn.send(msg);
  }

  /** Host only: send to every player, including the host itself. */
  broadcast(msg) {
    if (!this.isHost) return;
    for (const c of this.conns.values()) if (c.open) c.send(msg);
    this._dispatch(msg, this.myId);
  }

  /** Host only: send to one player. */
  sendTo(id, msg) {
    if (!this.isHost) return;
    if (id === this.myId) this._dispatch(msg, this.myId);
    else { const c = this.conns.get(id); if (c && c.open) c.send(msg); }
  }

  /** Host only: a game finished. Winners go on the night scoreboard. */
  result(ids) {
    if (!this.isHost) return;
    this.onResult((ids || []).filter((id) => this.players[id]));
  }

  /** Host only: remove a player and keep them out of this room. */
  kick(id) {
    if (!this.isHost || id === this.myId || !this.players[id]) return;
    this.banned.add(id);
    const c = this.conns.get(id);
    if (c && c.open) c.send({ t: 'kicked' });
    this._removePlayer(id);
  }

  /** Host only: make someone else the host. This player rejoins as a normal player. */
  handOver(id) {
    if (!this.isHost || id === this.myId || !this.players[id] || this.players[id].away) return;
    this.broadcast({ t: 'handover', to: id });
    const me = this.myName;
    setTimeout(async () => {
      try { this.peer.destroy(); } catch {}
      for (const t of this.awayTimers.values()) clearTimeout(t);
      this.awayTimers.clear(); this.conns.clear();
      this.isHost = false;
      this.players[this.myId].isHost = false;
      this.myName = me;
      await wait(1500);
      this.recover(99);
    }, 400);
  }

  on(fn) { this.handlers.add(fn); return () => this.handlers.delete(fn); }
  onHost(fn) { this.hostHandlers.add(fn); return () => this.hostHandlers.delete(fn); }

  leave() {
    this.leaving = true;
    try { if (!this.isHost && this.hostConn && this.hostConn.open) this.hostConn.send({ t: 'bye' }); } catch {}
    setTimeout(() => { try { this.peer && this.peer.destroy(); } catch {} }, 150);
  }
}
