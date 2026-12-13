// Game registry. Each playable game module exports:
//   { id, name, ready: true, start(ctx) }
// start(ctx) receives { room, root, players, settings } and returns { stop() }.
// Inside start, the host runs the game logic (room.onHost / room.broadcast)
// and every player renders from broadcast messages (room.on).
//
// The four arcade games carry the card data from the Figma design
// (category label, accent colour, art gradient, icon, player counts, how to play).
import warmup from './warmup.js';
import sketch from './sketch.js';
import turf from './turf.js';
import racer from './racer.js';
import blaster from './blaster.js';

const card = (o) => ({ ready: false, minPlayers: 2, ...o });

export const GAMES = [
  card({
    ...sketch,
    id: 'sketch', name: 'Sketch Showdown', category: 'DRAW & GUESS', accent: 'magenta',
    art: 'linear-gradient(135deg, #ff2bd6 0%, #3a0f6b 71.4%)', icon: '/img/icons/sketch.svg',
    blurb: 'One player draws a secret word while everyone races to guess it in chat.',
    players: '2–10 players', mins: '8 min',
    howto: 'Each round one player gets a secret word and draws it. Everyone else types guesses in chat. Faster correct guesses score more, and the artist scores when people get it.',
  }),
  card({
    ...turf,
    id: 'turf', name: 'Neon Turf', category: 'TERRITORY CAPTURE', accent: 'lime',
    art: 'linear-gradient(135deg, #b6ff3b 0%, #0e4a3a 71.4%)', icon: '/img/icons/turf.svg',
    blurb: 'Trail light across the grid, loop back home and claim the biggest turf.',
    players: '2–8 players', mins: '5 min',
    howto: 'Leave your zone to draw a light trail, then loop back to claim everything inside. If someone crosses your trail before you get home, you are out. The edge of the map is safe, it just stops you until you turn. Biggest territory when the timer ends wins. Map size changes the arena.',
  }),
  card({
    ...racer,
    id: 'racer', name: 'Turbo Rush', category: 'CAR RACING', accent: 'amber',
    art: 'linear-gradient(135deg, #ffb020 0%, #5a1a3a 71.4%)', icon: '/img/icons/turbo.svg',
    blurb: 'Drift through neon tracks, grab boosts and cross the line first.',
    players: '2–6 players', mins: '4 min',
    howto: 'W / up to accelerate, S / down to brake, A D / left right to steer, Space to drift. Amber pads give a boost and the grass slows you down. Rounds sets the number of laps and map size picks the track.',
  }),
  card({
    ...blaster,
    id: 'blaster', name: 'Blast Arena', category: 'ARENA SHOOTER', accent: 'cyan',
    art: 'linear-gradient(135deg, #00f0ff 0%, #1b1d6b 71.4%)', icon: '/img/icons/blast.svg',
    blurb: 'Top-down blaster battles. Dodge, aim and be the last one glowing.',
    players: '2–8 players', mins: '6 min',
    howto: 'Move with WASD, aim with the mouse and click or hold to fire. Grab health and rapid-fire pickups, use the walls for cover, and be the last one standing to win the round. Most round wins takes the match.',
  }),
];

export const WARMUP = warmup;
export const ALL_GAMES = [...GAMES, warmup];
export const gameById = (id) => ALL_GAMES.find((g) => g.id === id);
