// Game registry. Each game module exports:
//   { id, name, emoji, blurb, ready, start(ctx) }
// start(ctx) receives { room, root, players } and returns { stop() }.
// Inside start, the host runs the game logic (room.onHost / room.broadcast)
// and every player renders from broadcast messages (room.on).
import warmup from './warmup.js';

const comingSoon = (id, cover, name, emoji, blurb, art) => ({ id, cover, name, emoji, blurb, art, ready: false });

export const GAMES = [
  warmup,
  comingSoon('sketch', '/img/sketch-showdown.webp', 'Sketch Showdown', '🎨', 'One player draws a secret word, everyone else races to guess it.', 'linear-gradient(135deg,#ff4ecd,#7b2ff7)'),
  comingSoon('turf', '/img/neon-turf.webp', 'Neon Turf', '🟧', 'Leave a trail, loop back home and claim land. Don\'t get your trail cut!', 'linear-gradient(135deg,#ff9a3c,#ff3c6f)'),
  comingSoon('racer', '/img/turbo-rush.webp', 'Turbo Rush', '🏎️', 'Top-down laps against your friends. First across the line wins.', 'linear-gradient(135deg,#00e0ff,#0051ff)'),
  comingSoon('blaster', '/img/blast-arena.webp', 'Blast Arena', '💥', 'Top-down arena shootout. Last one standing takes the round.', 'linear-gradient(135deg,#ff3b3b,#5a0bff)'),
];

export const gameById = (id) => GAMES.find((g) => g.id === id);
