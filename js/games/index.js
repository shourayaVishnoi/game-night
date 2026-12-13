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
import { TRACKS, buildTrack, ROAD } from './tracks.js';
import { CAR_STYLES, drawCar } from './cars.js';

// Mini preview of a track's road, drawn into a small canvas.
function drawTrackPreview(cv, id) {
  const c = cv.getContext('2d'), T = buildTrack(id);
  const sc = Math.min(cv.width / T.W, cv.height / T.H);
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate((cv.width - T.W * sc) / 2, (cv.height - T.H * sc) / 2); c.scale(sc, sc);
  c.beginPath(); T.line.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.closePath();
  c.lineJoin = 'round'; c.strokeStyle = '#2e2865'; c.lineWidth = ROAD * 1.15; c.stroke();
  c.strokeStyle = '#ffb020'; c.lineWidth = ROAD * 0.35; c.shadowColor = '#ffb020'; c.shadowBlur = 20; c.stroke();
  c.shadowBlur = 0; c.fillStyle = '#f4f2ff'; const [sx, sy] = T.line[0]; c.fillRect(sx - ROAD * 0.6, sy - 22, ROAD * 1.2, 44);
  c.restore();
}
function drawCarPreview(cv, id, color) {
  const c = cv.getContext('2d');
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate(cv.width / 2, cv.height / 2); c.scale(cv.width / 70, cv.width / 70); drawCar(c, id, color, true); c.restore();
}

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
    howto: 'W / up to accelerate, S / down to brake, A D / left right to steer, Space to drift. The track has walls, so you bounce off instead of leaving the road. Amber pads give a boost. The host picks the track and laps, and everyone picks their own car.',
    lobbyOpts: {
      hide: ['time', 'map'], labels: { rounds: 'LAPS' },
      host: [{ key: 'track', label: 'TRACK', def: 'oval', choices: TRACKS.map((t) => ({ id: t.id, name: t.name, sub: t.blurb })), draw: drawTrackPreview, w: 120, h: 72 }],
      player: [{ key: 'car', label: 'YOUR CAR', def: 'sport', choices: CAR_STYLES, draw: drawCarPreview, w: 84, h: 48 }],
    },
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
