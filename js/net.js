// Peer-to-peer room networking.
// The player who creates a room is the host: every other player connects to the
// host, and the host is the single source of truth (star topology).
// All messages are plain JSON objects with a `t` (type) field.

const PREFIX = 'gamenight-v1-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
// Each player gets a colour and a gradient partner for their avatar (from the Figma player chips).
export const COLORS = ['#00f0ff', '#ff2bd6', '#b6ff3b', '#ffb020', '#7b2cff', '#ff5c5c', '#3dffb5', '#fff35c', '#5c8bff', '#ff8a1f'];
export const AVATAR_END = ['#7b2cff', '#ffb020', '#00f0ff', '#ff2bd6', '#ff2bd6', '#ffb020', '#00f0ff', '#ff2bd6', '#00f0ff', '#7b2cff'];

export function makeCode() {
  let s = '';
  for (let i = 0; i < 5; i++) s += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  return s;
}

export class Room {
  constructor() {
    this.isHost = false;
    this.code = null;
    this.myId = null;
    this.players = {};        // id -> { id, name, color, isHost }
    this.handlers = new Set(); // (msg, fromId) => void, called on every player for broadcast messages
    this.hostHandlers = new Set(); // (msg, fromId) => void, host only, for player->host messages
    this.onPlayers = () => {};
    this.onClose = () => {};
    this.conns = new Map();   // host: peerId -> DataConnection
    this.hostConn = null;     // client: connection to host
  }

  // ---------- setup ----------
  host(name) {
    return new Promise((resolve, reject) => {
      const code = makeCode();
      const peer = new Peer(PREFIX + code, { debug: 0 });
      this.peer = peer;
      peer.on('open', () => {
        this.isHost = true;
        this.code = code;
        this.myId = peer.id;
        this._addPlayer(peer.id, name, true);
        resolve(code);
      });
      peer.on('error', (err) => {
        if (err.type === 'unavailable-id') { peer.destroy(); this.host(name).then(resolve, reject); }
        else if (!this.code) reject(err);
        else console.warn('peer error', err);
      });
      peer.on('connection', (conn) => this._acceptConn(conn));
      peer.on('disconnected', () => peer.reconnect());
    });
  }

  join(code, name) {
    return new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      this.peer = peer;
      let settled = false;
      const fail = (msg) => { if (!settled) { settled = true; peer.destroy(); reject(new Error(msg)); } };
      const timer = setTimeout(() => fail('Could not reach that room. Check the code and try again.'), 12000);
      peer.on('error', (err) => {
        if (err.type === 'peer-unavailable') fail('No room with that code is open right now.');
        else fail('Connection problem: ' + err.type);
      });
      peer.on('open', () => {
        const conn = peer.connect(PREFIX + code, { reliable: true, serialization: 'json' });
        this.hostConn = conn;
        conn.on('open', () => conn.send({ t: 'hello', name }));
        conn.on('data', (msg) => {
          if (msg.t === 'full') { clearTimeout(timer); fail('That room is full.'); return; }
          if (msg.t === 'welcome') {
            clearTimeout(timer);
            settled = true;
            this.code = code;
            this.myId = peer.id;
            this.players = msg.players;
            this.onPlayers(this.players);
            resolve(msg);
            return;
          }
          this._dispatch(msg, msg._from);
        });
        conn.on('close', () => { if (settled) this.onClose('The host left, so the room has closed.'); });
      });
    });
  }

  // ---------- host internals ----------
  _acceptConn(conn) {
    conn.on('data', (msg) => {
      if (msg.t === 'hello') {
        if (Object.keys(this.players).length >= COLORS.length) { conn.send({ t: 'full' }); return; }
        this.conns.set(conn.peer, conn);
        this._addPlayer(conn.peer, msg.name, false);
        conn.send({ t: 'welcome', players: this.players, game: this.currentGame || null });
        this.broadcast({ t: 'players', players: this.players });
        this.broadcast({ t: 'sys', text: `${this.players[conn.peer].name} joined` });
        return;
      }
      if (!this.players[conn.peer]) return;
      this._toHost(msg, conn.peer);
    });
    conn.on('close', () => this._removePlayer(conn.peer));
    conn.on('error', () => this._removePlayer(conn.peer));
  }

  _addPlayer(id, name, isHost) {
    const used = new Set(Object.values(this.players).map((p) => p.color));
    const color = COLORS.find((c) => !used.has(c)) || COLORS[0];
    const clean = String(name || 'Player').trim().slice(0, 16) || 'Player';
    this.players[id] = { id, name: clean, color, isHost };
    this.onPlayers(this.players);
  }

  _removePlayer(id) {
    if (!this.players[id]) return;
    const name = this.players[id].name;
    delete this.players[id];
    this.conns.delete(id);
    this.broadcast({ t: 'players', players: this.players });
    this.broadcast({ t: 'sys', text: `${name} left` });
    this._toHost({ t: 'left', id }, id);
  }

  _toHost(msg, fromId) {
    // Chat is relayed by the host directly; everything else goes to host handlers.
    if (msg.t === 'chat') {
      this.broadcast({ t: 'chat', from: fromId, text: String(msg.text).slice(0, 120) });
      return;
    }
    for (const h of this.hostHandlers) h(msg, fromId);
  }

  _dispatch(msg, fromId) {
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

  on(fn) { this.handlers.add(fn); return () => this.handlers.delete(fn); }
  onHost(fn) { this.hostHandlers.add(fn); return () => this.hostHandlers.delete(fn); }

  leave() { try { this.peer && this.peer.destroy(); } catch (e) { /* ignore */ } }
}
