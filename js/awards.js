// End-of-night awards: built from the room's night log (who won which game), shown in a card
// and drawn as a shareable image in the Neon Arcade style.
import { gameById, GAMES } from './games/index.js';

const NEON = ['#00f0ff', '#ff2bd6', '#b6ff3b', '#ffb020', '#7b2cff'];
const GROUP_AWARD = {
  board: ['🎲', 'Board Boss', 'most wins at board games'],
  action: ['💥', 'Action Hero', 'most wins in action games'],
  sports: ['🏅', 'Sports Star', 'most wins in sports games'],
  party: ['🎨', 'Party Animal', 'most wins in party games'],
};

/** Awards for the night: [{ icon, title, who, why }]. */
export function computeAwards(night) {
  const log = (night && night.log) || [];
  const names = (night && night.names) || {};
  const nameOf = (id) => names[id] || 'Someone';
  const award = [];
  const top = (counts) => {
    const rows = Object.entries(counts).sort((a, b) => b[1] - a[1]);
    if (!rows.length || rows[0][1] < 1) return null;
    const best = rows.filter((r) => r[1] === rows[0][1]).map((r) => r[0]);
    return { ids: best, n: rows[0][1] };
  };
  const ids = (e) => e.ids || [];
  const gameOf = (e) => gameById(e.id) || GAMES.find((g) => g.name === e.game);

  const wins = {};
  for (const e of log) for (const id of ids(e)) wins[id] = (wins[id] || 0) + 1;
  const mvp = top(wins);
  if (mvp) award.push({ icon: '🏆', title: 'Night MVP', who: mvp.ids.map(nameOf), why: `${mvp.n} win${mvp.n > 1 ? 's' : ''} tonight` });

  const kinds = {};
  for (const e of log) for (const id of ids(e)) (kinds[id] ||= new Set()).add(e.game);
  const allround = top(Object.fromEntries(Object.entries(kinds).map(([id, s]) => [id, s.size])));
  if (allround && allround.n >= 2) award.push({ icon: '🎯', title: 'All-Rounder', who: allround.ids.map(nameOf), why: `won ${allround.n} different games` });

  let streak = {}, best = {}, prev = new Set();
  for (const e of log) {
    const now = new Set(ids(e));
    for (const id of now) { streak[id] = prev.has(id) ? streak[id] + 1 : 1; best[id] = Math.max(best[id] || 0, streak[id]); }
    prev = now;
  }
  const hot = top(best);
  if (hot && hot.n >= 2) award.push({ icon: '🔥', title: 'Hot Streak', who: hot.ids.map(nameOf), why: `${hot.n} wins in a row` });

  for (const [group, [icon, title, why]] of Object.entries(GROUP_AWARD)) {
    const c = {};
    for (const e of log) if (gameOf(e)?.group === group) for (const id of ids(e)) c[id] = (c[id] || 0) + 1;
    const t = top(c);
    if (t) award.push({ icon, title, who: t.ids.map(nameOf), why });
  }
  return award;
}

/** Draw the awards as a 1080 x 1350 image (portrait, good for stories and chats). */
export async function drawAwards(canvas, night, roomCode) {
  const W = 1080, H = 1350, c = canvas.getContext('2d');
  canvas.width = W; canvas.height = H;
  await document.fonts.ready.catch(() => {});
  const g = c.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#120c3a'); g.addColorStop(0.55, '#07061a'); g.addColorStop(1, '#2a0b3d');
  c.fillStyle = g; c.fillRect(0, 0, W, H);
  // neon grid floor
  c.strokeStyle = 'rgba(123,44,255,.22)'; c.lineWidth = 2;
  for (let x = -W; x < W * 2; x += 90) { c.beginPath(); c.moveTo(W / 2, 980); c.lineTo(x, H); c.stroke(); }
  for (let y = 1000, k = 0; y < H; y += 20 + k * 12, k++) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
  c.strokeStyle = '#ff2bd6'; c.lineWidth = 6; c.shadowColor = '#ff2bd6'; c.shadowBlur = 30;
  c.strokeRect(28, 28, W - 56, H - 56); c.shadowBlur = 0;

  const logo = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.onerror = () => res(null); i.src = '/img/wordmark.webp'; });
  if (logo) { const w = 560, h = (logo.height / logo.width) * w; c.drawImage(logo, (W - w) / 2, 70, w, h); }
  else { c.fillStyle = '#f4f2ff'; c.font = '900 72px Orbitron, sans-serif'; c.textAlign = 'center'; c.fillText('GAME NIGHT', W / 2, 150); }
  c.textAlign = 'center';
  c.fillStyle = '#b6ff3b'; c.font = '900 54px Orbitron, sans-serif'; c.shadowColor = '#b6ff3b'; c.shadowBlur = 24;
  c.fillText('END OF NIGHT AWARDS', W / 2, 300); c.shadowBlur = 0;
  const games = (night.log || []).length;
  c.fillStyle = '#9a94c9'; c.font = '600 30px "Chakra Petch", sans-serif';
  c.fillText(`${games} game${games === 1 ? '' : 's'} played · ${new Date().toLocaleDateString(undefined, { day: 'numeric', month: 'long', year: 'numeric' })}`, W / 2, 350);

  const list = computeAwards(night).slice(0, 6);
  if (!list.length) { c.fillStyle = '#f4f2ff'; c.font = '600 40px "Chakra Petch", sans-serif'; c.fillText('Play a game to earn awards!', W / 2, 640); }
  const rowH = 128, y0 = 410 + Math.max(0, (6 - list.length) * (rowH + 14)) / 2;   // centre a short list
  list.forEach((a, i) => {
    const y = y0 + i * (rowH + 14), col = NEON[i % NEON.length];
    c.fillStyle = 'rgba(19,16,46,.92)'; c.beginPath(); c.roundRect(90, y, W - 180, rowH, 22); c.fill();
    c.strokeStyle = col; c.lineWidth = 3; c.shadowColor = col; c.shadowBlur = 16; c.stroke(); c.shadowBlur = 0;
    c.font = '64px system-ui, "Apple Color Emoji", "Segoe UI Emoji", sans-serif'; c.textAlign = 'center'; c.fillText(a.icon, 170, y + 86);
    c.textAlign = 'left';
    c.fillStyle = col; c.font = '900 30px Orbitron, sans-serif'; c.fillText(a.title.toUpperCase(), 240, y + 50);
    c.fillStyle = '#f4f2ff'; c.font = '700 38px "Chakra Petch", sans-serif';
    const who = a.who.join(' & ');
    c.fillText(who.length > 26 ? who.slice(0, 25) + '…' : who, 240, y + 98);
    c.fillStyle = '#9a94c9'; c.font = '600 26px "Chakra Petch", sans-serif'; c.textAlign = 'right'; c.fillText(a.why, W - 120, y + 98);
  });
  c.textAlign = 'center'; c.fillStyle = '#9a94c9'; c.font = '600 28px "Chakra Petch", sans-serif';
  c.fillText(`Room ${roomCode || ''} · game-night-xi.vercel.app`, W / 2, H - 70);
  return canvas;
}
