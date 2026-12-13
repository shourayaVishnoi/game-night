// Chess rules: legal moves (with check, castling, en passant, promotion) and game end.
// Board: 64 squares, index = rank * 8 + file, rank 0 = white's back rank.
// Piece: 'wK', 'bP', … or null.

export function initial() {
  const b = Array(64).fill(null), back = ['R', 'N', 'B', 'Q', 'K', 'B', 'N', 'R'];
  for (let f = 0; f < 8; f++) { b[f] = 'w' + back[f]; b[8 + f] = 'wP'; b[48 + f] = 'bP'; b[56 + f] = 'b' + back[f]; }
  return { b, turn: 'w', castle: { wK: true, wQ: true, bK: true, bQ: true }, ep: -1, half: 0, history: [] };
}
const F = (i) => i % 8, R = (i) => (i / 8) | 0;
const on = (f, r) => f >= 0 && f < 8 && r >= 0 && r < 8;
const other = (c) => (c === 'w' ? 'b' : 'w');
const DIRS = { N: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]], B: [[1, 1], [1, -1], [-1, 1], [-1, -1]], R: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
DIRS.Q = [...DIRS.B, ...DIRS.R]; DIRS.K = DIRS.Q;

export function attacked(b, sq, by) {
  const f = F(sq), r = R(sq);
  const pr = by === 'w' ? r - 1 : r + 1;
  for (const df of [-1, 1]) if (on(f + df, pr) && b[pr * 8 + f + df] === by + 'P') return true;
  for (const [df, dr] of DIRS.N) if (on(f + df, r + dr) && b[(r + dr) * 8 + f + df] === by + 'N') return true;
  for (const [df, dr] of DIRS.K) if (on(f + df, r + dr) && b[(r + dr) * 8 + f + df] === by + 'K') return true;
  for (const [t, dirs] of [['B', DIRS.B], ['R', DIRS.R]]) for (const [df, dr] of dirs) {
    let x = f + df, y = r + dr;
    while (on(x, y)) {
      const p = b[y * 8 + x];
      if (p) { if (p[0] === by && (p[1] === t || p[1] === 'Q')) return true; break; }
      x += df; y += dr;
    }
  }
  return false;
}
export const inCheck = (s, c = s.turn) => attacked(s.b, s.b.indexOf(c + 'K'), other(c));

function pseudo(s, from) {
  const b = s.b, p = b[from]; if (!p) return [];
  const c = p[0], t = p[1], f = F(from), r = R(from), out = [];
  const add = (to, extra = {}) => out.push({ from, to, ...extra });
  if (t === 'P') {
    const dir = c === 'w' ? 1 : -1, start = c === 'w' ? 1 : 6, last = c === 'w' ? 7 : 0;
    const one = (r + dir) * 8 + f;
    const push = (to, extra) => (R(to) === last ? ['Q', 'R', 'B', 'N'].forEach((pr) => add(to, { ...extra, promo: pr })) : add(to, extra));
    if (on(f, r + dir) && !b[one]) {
      push(one);
      const two = (r + 2 * dir) * 8 + f;
      if (r === start && !b[two]) add(two, { double: true });
    }
    for (const df of [-1, 1]) {
      if (!on(f + df, r + dir)) continue;
      const to = (r + dir) * 8 + f + df;
      if (b[to] && b[to][0] !== c) push(to);
      else if (to === s.ep) add(to, { enpassant: true });
    }
    return out;
  }
  const slide = t === 'B' || t === 'R' || t === 'Q';
  for (const [df, dr] of DIRS[t]) {
    let x = f + df, y = r + dr;
    while (on(x, y)) {
      const p2 = b[y * 8 + x];
      if (!p2) add(y * 8 + x); else { if (p2[0] !== c) add(y * 8 + x); break; }
      if (!slide) break;
      x += df; y += dr;
    }
  }
  if (t === 'K') {
    const home = c === 'w' ? 0 : 56;
    if (from === home + 4 && !attacked(b, from, other(c))) {
      if (s.castle[c + 'K'] && !b[home + 5] && !b[home + 6] && b[home + 7] === c + 'R' && !attacked(b, home + 5, other(c)) && !attacked(b, home + 6, other(c))) add(home + 6, { castle: 'K' });
      if (s.castle[c + 'Q'] && !b[home + 3] && !b[home + 2] && !b[home + 1] && b[home] === c + 'R' && !attacked(b, home + 3, other(c)) && !attacked(b, home + 2, other(c))) add(home + 2, { castle: 'Q' });
    }
  }
  return out;
}

export function apply(s, m) {
  const b = s.b.slice(), p = b[m.from], c = p[0];
  const captured = m.enpassant ? b[m.to + (c === 'w' ? -8 : 8)] : b[m.to];
  b[m.to] = m.promo ? c + m.promo : p; b[m.from] = null;
  if (m.enpassant) b[m.to + (c === 'w' ? -8 : 8)] = null;
  if (m.castle) { const home = c === 'w' ? 0 : 56; if (m.castle === 'K') { b[home + 5] = b[home + 7]; b[home + 7] = null; } else { b[home + 3] = b[home]; b[home] = null; } }
  const castle = { ...s.castle };
  if (p[1] === 'K') { castle[c + 'K'] = false; castle[c + 'Q'] = false; }
  for (const [sq, k] of [[0, 'wQ'], [7, 'wK'], [56, 'bQ'], [63, 'bK']]) if (m.from === sq || m.to === sq) castle[k] = false;
  return { b, turn: other(c), castle, ep: m.double ? (m.from + m.to) / 2 : -1, half: p[1] === 'P' || captured ? 0 : s.half + 1, history: s.history, captured };
}

export function legalMoves(s, from = null) {
  const out = [];
  for (let i = 0; i < 64; i++) {
    if (from !== null && i !== from) continue;
    if (!s.b[i] || s.b[i][0] !== s.turn) continue;
    for (const m of pseudo(s, i)) { const n = apply(s, m); if (!attacked(n.b, n.b.indexOf(s.turn + 'K'), n.turn)) out.push(m); }
  }
  return out;
}

const FILES = 'abcdefgh';
export const sqName = (i) => FILES[F(i)] + (R(i) + 1);
// Standard algebraic notation for a legal move in state s.
export function san(s, m) {
  const p = s.b[m.from], t = p[1];
  if (m.castle) return m.castle === 'K' ? 'O-O' : 'O-O-O';
  const cap = !!s.b[m.to] || m.enpassant;
  let out = '';
  if (t === 'P') out = (cap ? FILES[F(m.from)] + 'x' : '') + sqName(m.to) + (m.promo ? '=' + m.promo : '');
  else {
    const rivals = legalMoves(s).filter((o) => o.to === m.to && o.from !== m.from && s.b[o.from] === p);
    let dis = '';
    if (rivals.length) dis = rivals.some((o) => F(o.from) === F(m.from)) ? (rivals.some((o) => R(o.from) === R(m.from)) ? sqName(m.from) : String(R(m.from) + 1)) : FILES[F(m.from)];
    out = t + dis + (cap ? 'x' : '') + sqName(m.to);
  }
  const n = apply(s, m);
  if (inCheck(n)) out += legalMoves(n).length ? '+' : '#';
  return out;
}

function insufficient(b) {
  const rest = b.filter((p) => p && p[1] !== 'K');
  if (!rest.length) return true;
  return rest.length === 1 && (rest[0][1] === 'B' || rest[0][1] === 'N');
}
// null while the game goes on, else { result: 'w' | 'b' | 'draw', reason }.
export function outcome(s) {
  if (!legalMoves(s).length) return inCheck(s) ? { result: other(s.turn), reason: 'checkmate' } : { result: 'draw', reason: 'stalemate' };
  if (insufficient(s.b)) return { result: 'draw', reason: 'insufficient material' };
  if (s.half >= 100) return { result: 'draw', reason: '50-move rule' };
  return null;
}
