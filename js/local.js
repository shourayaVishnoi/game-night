// Pass-and-play: several people take turns on one device, with no network.
//
// LocalRoom has the same API as the networked Room (net.js), so the games run unchanged:
// this device is the host, broadcasts loop straight back, and every local player is a
// normal entry in room.players. The trick is room.myId: it always points at the local
// player whose turn it is, so the game's own "is it my turn?" checks let that person act,
// and messages they send arrive at the host from their id. When nobody local is up (a
// bot is moving, or the game is over) myId is the device itself, which just watches.
import { COLORS } from './net.js';

export const DEVICE_ID = 'local-device';
export const MAX_LOCAL = 6;

// Games that work as pass-and-play, and how to read whose turn it is from each game's
// state message. Return the player id that should act next, or null when nobody should.
export const LOCAL_TURNS = {
  ludo: { 'lu-state': ({ st }) => (st.phase === 'over' ? null : st.seats[st.turn]?.id) },
  snakes: { 'sl-state': ({ st }) => (st.winner ? null : st.players[st.turn]?.id) },
  chess: { 'ch-state': (m) => (m.over ? null : m.seats[m.s.turn]) },
  darts: { 'dt-state': ({ st }) => (st.winner ? null : st.players[st.turn]?.id) },
  // Archery is played at the same time online; here each player shoots their end in turn.
  archery: { 'ar-state': ({ st }, room) => (st.phase !== 'end' ? null : room.order().find((id) => (st.shots[id] || []).length < 3 && st.scores[id]) || null) },
};
export const LOCAL_GAMES = Object.keys(LOCAL_TURNS);

export class LocalRoom {
  constructor(names = []) {
    this.local = true;
    this.isHost = true;
    this.code = 'LOCAL';
    this.players = {};
    this.handlers = new Set();
    this.hostHandlers = new Set();
    this.active = null;       // local player whose turn it is
    this.game = null;         // id of the running game, for the turn readers
    this.seq = 0;
    this.n = 0;
    this.onPlayers = () => {}; this.onClose = () => {}; this.onRole = () => {}; this.onStatus = () => {};
    this.onResult = () => {}; this.onWelcome = () => {};
    this.onTurn = () => {};   // (id, prevId) when the device should go to someone else
    for (const n of names) this.addPlayer(n);
  }
  get myId() { return this.active || this.order()[0] || DEVICE_ID; }
  get myName() { return this.players[this.myId]?.name || 'Player'; }
  set myName(v) {}
  order() { return Object.values(this.players).sort((a, b) => a.seq - b.seq).map((p) => p.id); }

  // ---------- local players ----------
  addPlayer(name) {
    if (Object.keys(this.players).length >= MAX_LOCAL) return null;
    const used = new Set(Object.values(this.players).map((p) => p.color));
    const id = `local-${++this.n}`;
    const clean = String(name || '').trim().slice(0, 16) || `Player ${Object.keys(this.players).length + 1}`;
    this.players[id] = { id, name: clean, color: COLORS.find((c) => !used.has(c)) || COLORS[0], isHost: true, seq: ++this.seq, away: false };
    this.onPlayers(this.players);
    return id;
  }
  renamePlayer(id, name) {
    const p = this.players[id]; if (!p) return;
    p.name = String(name || '').trim().slice(0, 16) || p.name;
    this.onPlayers(this.players);
  }
  removePlayer(id) {
    if (!this.players[id] || Object.keys(this.players).length <= 1) return;
    delete this.players[id];
    this.onPlayers(this.players);
  }

  // ---------- Room API ----------
  setGame(id) { this.game = id; this.active = null; }
  send(msg) {
    msg = structuredClone(msg);
    if (this.held) { this.held.push(['h', msg, this.myId]); return; }
    for (const h of this.hostHandlers) h(msg, this.myId);
  }
  broadcast(msg) { this._dispatch(msg); }
  sendTo(id, msg) { if (this.players[id] || id === this.myId) this._dispatch(msg); }
  _dispatch(msg) {
    // Copy like the network would, so a game can't see later changes to the host's state through a shared object.
    msg = structuredClone(msg);
    if (this.held && !['players', 'game', 'lobby', 'sys'].includes(msg.t)) { this.held.push(['d', msg]); return; }
    // Work out whose turn it is before the game draws, so its own checks see the right player.
    const read = this.game && LOCAL_TURNS[this.game]?.[msg.t];
    if (read) {
      const prev = this.active, id = read(msg, this), solo = this.order().length === 1;
      // A local player is up: hand them the device. A bot is up: the last local player keeps
      // the view (so a chess board doesn't flip round for the bot). Game over: the device
      // just watches, unless one person is playing alone against bots.
      if (id && this.players[id]) this.active = id;
      else if (id) this.active = this.players[prev] ? prev : this.order()[0];
      else this.active = solo ? this.order()[0] : DEVICE_ID;
      if (id && this.players[id] && id !== prev && !solo) this.onTurn(id, prev);
    }
    for (const h of this.handlers) h(msg, this.myId);
  }
  hold() { if (!this.held) this.held = []; }
  release() {
    const q = this.held; this.held = null;
    if (q) for (const [kind, msg, from] of q) (kind === 'h' ? this.hostHandlers.forEach((h) => h(msg, from)) : this._dispatch(msg));
  }
  result(ids) { this.onResult((ids || []).filter((id) => this.players[id])); }
  on(fn) { this.handlers.add(fn); return () => this.handlers.delete(fn); }
  onHost(fn) { this.hostHandlers.add(fn); return () => this.hostHandlers.delete(fn); }
  kick(id) { this.removePlayer(id); }
  handOver() {}
  leave() {}
}
