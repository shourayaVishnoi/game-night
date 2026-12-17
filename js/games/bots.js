// Computer players for the board and darts games. They live only on the host:
// the host adds them to the game state like any other player and makes their moves.
import { legalMoves, apply, inCheck } from './chess-rules.js';

const NAMES = ['Byte', 'Pixel', 'Glitch', 'Turbo'];
const COLS = ['#9a94c9', '#3dffb5', '#fff35c', '#5c8bff'];
export const isBot = (id) => typeof id === 'string' && id.startsWith('bot-');
/** n computer players: { id, name, color, bot: true }. */
export const makeBots = (n) => Array.from({ length: Math.max(0, Math.min(4, n | 0)) }, (_, i) => ({ id: `bot-${i + 1}`, name: `${NAMES[i]} 🤖`, color: COLS[i], bot: true }));
/** Name/colour lookup that knows about bots in a game's state (st.bots). */
export const who = (room, bots, id) => room.players[id] || (bots && bots[id]) || { name: 'Someone', color: '#9a94c9' };
/** Number of bots picked in the lobby for a game ('0'...'3'), capped so the table isn't over-full. */
export const botCount = (settings, humans, max) => Math.max(0, Math.min(+settings?.bots || 0, max - humans));

/* ---------------- chess ---------------- */
const VAL = { P: 100, N: 320, B: 330, R: 500, Q: 900, K: 0 };
// Small positional bonuses (from white's side; mirrored for black): centre control and development.
const CENTER = Array.from({ length: 64 }, (_, i) => { const f = i % 8, r = (i / 8) | 0; return 14 - (Math.abs(3.5 - f) + Math.abs(3.5 - r)) * 4; });
function evaluate(s) {
  let v = 0;
  for (let i = 0; i < 64; i++) {
    const p = s.b[i]; if (!p) continue;
    const sgn = p[0] === 'w' ? 1 : -1, t = p[1], r = (i / 8) | 0;
    let x = VAL[t];
    if (t === 'N' || t === 'B') x += CENTER[i];
    if (t === 'P') x += (p[0] === 'w' ? r - 1 : 6 - r) * 8 + CENTER[i] / 3;
    if (t === 'Q') x += CENTER[i] / 4;
    if (t === 'K') x += (p[0] === 'w' ? (r === 0 ? 10 : -10 * r) : (r === 7 ? 10 : -10 * (7 - r)));
    v += sgn * x;
  }
  return v;
}
const order = (s, ms) => ms.map((m) => [m, (s.b[m.to] ? VAL[s.b[m.to][1]] * 10 - VAL[s.b[m.from][1]] : 0) + (m.promo ? 800 : 0)]).sort((a, b) => b[1] - a[1]).map((x) => x[0]);
let stopAt = Infinity;
const TIMEOUT = {};
function search(s, depth, alpha, beta, color) {
  if (Date.now() > stopAt) throw TIMEOUT;
  const ms = legalMoves(s);
  if (!ms.length) return inCheck(s) ? -100000 - depth : 0;
  if (depth === 0) return color * evaluate(s);
  let best = -Infinity;
  for (const m of order(s, ms)) {
    const v = -search(apply(s, m), depth - 1, -beta, -alpha, -color);
    if (v > best) best = v;
    if (v > alpha) alpha = v;
    if (alpha >= beta) break;
  }
  return best;
}
/**
 * Pick a move for the side to move. level: 'easy' | 'medium' | 'hard'.
 * Searches deeper and deeper until its time is up (the host's page must stay responsive),
 * then plays the best move from the deepest search that finished.
 */
export function chessMove(s, level = 'medium') {
  const ms = legalMoves(s);
  if (!ms.length) return null;
  const maxDepth = level === 'hard' ? 5 : level === 'medium' ? 3 : 1;
  const color = s.turn === 'w' ? 1 : -1;
  const noise = level === 'easy' ? 160 : level === 'medium' ? 25 : 4;
  const jitter = new Map(ms.map((m) => [m, Math.random() * noise]));
  let best = order(s, ms)[0], list = order(s, ms);
  stopAt = Date.now() + (level === 'hard' ? 1200 : 600);
  for (let depth = 1; depth <= maxDepth; depth++) {
    try {
      const scored = [];
      for (const m of list) scored.push([m, -search(apply(s, m), depth - 1, -Infinity, Infinity, -color) + jitter.get(m)]);
      scored.sort((a, b) => b[1] - a[1]);
      best = scored[0][0]; list = scored.map((x) => x[0]);   // search the best moves first next time
      if (scored[0][1] > 90000) break;                       // found a mate
    } catch (e) { if (e !== TIMEOUT) throw e; break; }
  }
  stopAt = Infinity;
  return best;
}

/* ---------------- ludo ---------------- */
/**
 * Choose which token to move. info(k) describes the move of token k:
 * { from, to, captures, safe, home, threatened } and the bot prefers captures,
 * getting home, leaving base and moving threatened tokens to safety.
 */
export function ludoPick(moves, info) {
  let best = moves[0], bestV = -Infinity;
  for (const k of moves) {
    const m = info(k);
    let v = m.to / 10;
    if (m.captures) v += 60;
    if (m.home) v += 45;
    if (m.from < 0) v += 35;
    if (m.to > 50 && m.from <= 50) v += 25;
    if (m.safe) v += 12;
    if (m.threatened) v += 18;
    if (m.danger) v -= 22;
    v += Math.random() * 4;
    if (v > bestV) { bestV = v; best = k; }
  }
  return best;
}

/* ---------------- darts ---------------- */
const ORDER = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const spot = (n, r) => { const a = (ORDER.indexOf(n) * 18 * Math.PI) / 180; return [Math.sin(a) * r, -Math.cos(a) * r]; };
const TREBLE = 0.605, DOUBLE = 0.976, SINGLE = 0.8;
/** Where a darts bot aims, given its score and the mode. */
export function dartsAim(score, mode) {
  if (mode.rounds) return spot(20, TREBLE);
  if (score === 50) return [0, 0];
  if (mode.doubleOut) {
    if (score <= 40 && score % 2 === 0) return spot(score / 2, DOUBLE);
    if (score <= 40) return spot(1, SINGLE);                // odd: leave an even number
    if (score <= 60) return spot(score - 40, SINGLE);        // leave 40 for double 20
    return spot(score > 100 ? 20 : 19, TREBLE);
  }
  if (score <= 20) return spot(score, SINGLE);
  if (score <= 40 && score % 2 === 0) return spot(score / 2, DOUBLE);
  if (score <= 60 && score % 3 === 0) return spot(score / 3, TREBLE);
  if (score <= 60) return spot(20, SINGLE);
  return spot(20, TREBLE);
}
/** Scatter for a darts bot's throw: easy bots miss more. */
export const dartsWobble = (level) => (level === 'pro' ? 0.045 : level === 'easy' ? 0.16 : 0.09);
