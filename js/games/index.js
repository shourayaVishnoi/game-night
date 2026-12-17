// Game registry. Each playable game module exports:
//   { id, name, ready: true, start(ctx) }
// Game modules are loaded on demand: each card has load() which imports its module.
// start(ctx) receives { room, root, players, settings } and returns { stop() }.
// Inside start, the host runs the game logic (room.onHost / room.broadcast)
// and every player renders from broadcast messages (room.on).
//
// The four arcade games carry the card data from the Figma design
// (category label, accent colour, art gradient, icon, player counts, how to play).
import warmup from './warmup.js';
import { MODES as DART_MODES } from './darts-data.js';
import { BRAWLERS, BRAWLER_IDS, drawBrawlerIcon } from './brawlball-data.js';
import { STYLES as RR_STYLES, STYLE_IDS as RR_IDS } from './wrestling-data.js';
import { WEAPONS as MELEE, WEAPON_IDS as MELEE_IDS, STAGES as SB_STAGES, drawWeaponIcon as drawMelee } from './stickman-data.js';
import { TRACKS, buildTrack, ROAD } from './tracks.js';
import { CAR_STYLES, drawCar } from './cars.js';
import { MAPS, WEAPONS, PRIMARIES, SECONDARIES, THROWABLES, THROW_IDS, drawWeaponIcon, drawMapPreview } from './arena-data.js';
// The wrestler drawing lives in the game module, so load it only when the lobby shows it.
const drawStyleIcon = (cv, id, col) => import('./wrestling.js').then((m) => m.drawStyleIcon(cv, id, col));
const gunChoices = (ids) => ids.map((id) => ({ id, name: WEAPONS[id].name, sub: WEAPONS[id].kind }));
const drawGun = (cv, id) => drawWeaponIcon(cv, WEAPONS[id].shape, WEAPONS[id].color);
const drawThrow = (cv, id) => drawWeaponIcon(cv, THROWABLES[id].shape, THROWABLES[id].color);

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

// Extra health a player can give themselves, so a newcomer can hold their own against a pro.
const HANDICAP = { key: 'hcap', label: 'HANDICAP (EXTRA HEALTH)', def: '0', choices: [['0', 'None'], ['25', '+25% health'], ['50', '+50% health']].map(([id, name]) => ({ id, name })) };
const card = (o) => ({ ready: true, minPlayers: 2, ...o });
// Lobby choices for computer players (the board games can be played alone against them).
const botLevel = (label, levels) => ({ key: 'bot', label, def: 'off', choices: [{ id: 'off', name: 'Only if I\'m alone', sub: 'A medium bot fills in when you have no opponent' }, ...levels.map(([id, name]) => ({ id, name }))] });
const botCount = (max) => ({ key: 'bots', label: 'COMPUTER PLAYERS', def: '0', choices: Array.from({ length: max + 1 }, (_, n) => ({ id: String(n), name: n ? `${n} bot${n > 1 ? 's' : ''}` : 'None', sub: n ? '' : 'A bot still joins if you are alone' })) });

export const GAMES = [
  card({
    load: () => import('./sketch.js'), minPlayers: 2,
    id: 'sketch', controls: [['Mouse / finger', 'Draw when it is your turn'], ['Tools', 'Colour, brush size, eraser, undo'], ['Chat box', 'Type your guesses']], group: 'party', name: 'Sketch Showdown', category: 'DRAW & GUESS', accent: 'magenta',
    art: 'linear-gradient(135deg, #ff2bd6 0%, #3a0f6b 71.4%)', icon: '/img/icons/sketch.svg',
    blurb: 'One player draws a secret word while everyone races to guess it in chat.',
    players: '2–10 players', mins: '8 min',
    howto: 'Each round one player gets a secret word and draws it. Everyone else types guesses in chat. Faster correct guesses score more, and the artist scores when people get it.',
  }),
  card({
    load: () => import('./turf.js'), minPlayers: 1,
    id: 'turf', controls: [['WASD / arrows', 'Steer'], ['Swipe', 'Steer on a touch screen']], group: 'action', name: 'Neon Turf', category: 'TERRITORY CAPTURE', accent: 'lime',
    art: 'linear-gradient(135deg, #b6ff3b 0%, #0e4a3a 71.4%)', icon: '/img/icons/turf.svg',
    blurb: 'Trail light across the grid, loop back home and claim the biggest turf.',
    players: '2–8 players', mins: '5 min',
    howto: 'Leave your zone to draw a light trail, then loop back to claim everything inside. If someone crosses your trail before you get home, you are out. The edge of the map is safe, it just stops you until you turn. Biggest territory when the timer ends wins. Map size changes the arena.',
  }),
  card({
    load: () => import('./racer.js'), minPlayers: 1,
    id: 'racer', controls: [['W / ↑', 'Accelerate'], ['S / ↓', 'Brake and reverse'], ['A D / ← →', 'Steer'], ['Space', 'Drift'], ['Touch', 'Hold the left or right side to steer']], group: 'action', name: 'Turbo Rush', category: 'CAR RACING', accent: 'amber',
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
    load: () => import('./blaster.js'), minPlayers: 2,
    id: 'blaster', controls: [['Click', 'Lock the mouse, then shoot'], ['WASD', 'Move'], ['Space', 'Jump'], ['Shift / C', 'Crouch'], ['Right click', 'Aim or scope'], ['R', 'Reload'], ['1 / 2', 'Swap gun'], ['G / Q', 'Throw'], ['Tab', 'Scores']], group: 'action', name: 'Blast Arena', category: 'FPS SHOOTER', accent: 'cyan',
    art: 'linear-gradient(135deg, #00f0ff 0%, #1b1d6b 71.4%)', icon: '/img/icons/blast.svg',
    blurb: 'First-person neon shootouts. Pick your guns and grenades, first to the kill limit wins.',
    players: '2–10 players', mins: '5 min',
    howto: 'First-person free-for-all. Click to lock the mouse, WASD to move, Space to jump, Shift to crouch. Click to shoot, right click to aim or scope, R to reload, 1 and 2 to swap guns, G to throw. Headshots hit harder and health regenerates if you stay out of fire. First to the kill limit, or most kills when time runs out, wins.',
    lobbyOpts: {
      hide: ['rounds', 'map'], labels: { time: 'MATCH TIME' }, fmt: { time: (v) => ({ 60: '3 min', 90: '5 min', 120: '8 min' })[v] || v },
      host: [
        { key: 'arena', label: 'MAP', def: 'yard', choices: MAPS.map((m) => ({ id: m.id, name: m.name, sub: m.blurb })), draw: drawMapPreview, w: 96, h: 72 },
        { key: 'kills', label: 'KILLS TO WIN', def: '20', choices: ['10', '20', '30'].map((v) => ({ id: v, name: v + ' kills' })) },
      ],
      player: [
        { key: 'primary', label: 'PRIMARY GUN', def: 'ar', choices: gunChoices(PRIMARIES), draw: drawGun, w: 96, h: 44 },
        { key: 'secondary', label: 'SIDEARM', def: 'pistol', choices: gunChoices(SECONDARIES), draw: drawGun, w: 72, h: 44 },
        { key: 'throwable', label: 'GRENADE / BOMB', def: 'frag', choices: THROW_IDS.map((id) => ({ id, name: THROWABLES[id].name })), draw: drawThrow, w: 56, h: 44 },
      ],
    },
  }),
  card({
    load: () => import('./chess.js'), minPlayers: 1,
    id: 'chess', controls: [['Click a piece', 'See its moves'], ['Click a square', 'Move there'], ['Buttons', 'Offer a draw or resign']], group: 'board', name: 'Neon Chess', category: 'BOARD · 1–2 PLAYERS', accent: 'violet',
    art: 'linear-gradient(135deg, #7b2cff 0%, #1b0f4a 71.4%)', icon: '/img/icons/chess.svg',
    blurb: 'Classic chess on a glowing board. Full rules, clocks, and everyone else can watch.',
    players: '1–2 players + spectators', mins: '10 min',
    howto: 'The first two players in the room play, with colours picked at random, and everyone else watches. Playing alone, or with a computer level picked, you play the computer. Click a piece to see its moves and click a square to move. All the rules apply: castling, en passant, promotion, check and checkmate. The host picks the clock. A rematch swaps colours.',
    lobbyOpts: {
      hide: ['rounds', 'time', 'map'],
      host: [botLevel('COMPUTER OPPONENT', [['easy', 'Easy'], ['medium', 'Medium'], ['hard', 'Hard']]),{ key: 'clock', label: 'CLOCK', def: '5', choices: [['3', '3 min + 2s'], ['5', '5 min + 3s'], ['10', '10 min + 5s'], ['0', 'No clock']].map(([id, name]) => ({ id, name })) }],
    },
  }),
  card({
    load: () => import('./ludo.js'), minPlayers: 1,
    id: 'ludo', controls: [['ROLL / Space', 'Roll the die'], ['Click a token', 'Move it']], group: 'board', name: 'Neon Ludo', category: 'BOARD · 1–4 PLAYERS', accent: 'lime',
    art: 'linear-gradient(135deg, #b6ff3b 0%, #3a0f6b 71.4%)', icon: '/img/icons/ludo.svg',
    blurb: 'Roll, race your four tokens home and knock rivals back to base.',
    players: '1–4 players + bots', mins: '15 min',
    howto: 'Take turns rolling the die. You need a 6 to bring a token out. Move a token the number you rolled, and land on a rival to send them back to base (star squares are safe). A 6, a knock-out or getting a token home gives you another roll, but three 6s in a row loses your turn. Get all four tokens into the centre to win.',
    lobbyOpts: { hide: ['rounds', 'time', 'map'], host: [botCount(3)] },
  }),
  card({
    load: () => import('./snakes.js'), minPlayers: 1,
    id: 'snakes', controls: [['ROLL / Space', 'Roll the die']], group: 'board', name: 'Snakes & Ladders', category: 'BOARD · 1–6 PLAYERS', accent: 'amber',
    art: 'linear-gradient(135deg, #ffb020 0%, #0e4a3a 71.4%)', icon: '/img/icons/snakes.svg',
    blurb: 'Roll the dice, climb the ladders, dodge the snakes. First to 100 wins.',
    players: '1–6 players + bots', mins: '10 min',
    howto: 'Take turns rolling the die and moving your token. Land at the bottom of a ladder to climb it, or on a snake head to slide down. You need the exact number to finish on 100, and an overshoot bounces you back. A 6 gives you another roll. The host picks the board.',
    lobbyOpts: {
      hide: ['rounds', 'time', 'map'],
      host: [botCount(3), { key: 'board', label: 'BOARD', def: 'classic', choices: [['classic', 'Classic', 'Balanced snakes and ladders'], ['wild', 'Wild', 'More snakes, bigger drops'], ['ladders', 'Ladder Party', 'Lots of ladders, fast games']].map(([id, name, sub]) => ({ id, name, sub })) }],
    },
  }),
  card({
    load: () => import('./darts.js'), minPlayers: 1,
    id: 'darts', controls: [['Mouse', 'Aim (hold still to steady)'], ['Click', 'Throw']], group: 'sports', name: 'Neon Darts', category: 'DARTS · 1–2 PLAYERS', accent: 'magenta',
    art: 'linear-gradient(135deg, #ff2bd6 0%, #0b3a5a 71.4%)', icon: '/img/icons/darts.svg',
    blurb: 'Steady your hand and hit the treble twenty. Classic 501 for two.',
    players: '1–2 players + spectators', mins: '8 min',
    howto: 'Move the mouse to aim and click to throw. Your hand sways, so hold still for a moment to steady it. In 501 or 301 you count down to exactly zero (a bust resets your turn). In double out you must finish on a double. In High score, the most points after 8 rounds wins.',
    lobbyOpts: {
      hide: ['rounds', 'time', 'map'],
      host: [botLevel('COMPUTER OPPONENT', [['easy', 'Easy'], ['medium', 'Club'], ['pro', 'Pro']]), { key: 'dmode', label: 'GAME', def: '501', choices: Object.entries(DART_MODES).map(([id, m]) => ({ id, name: m.name })) }],
    },
  }),
  card({
    load: () => import('./archery.js'), minPlayers: 1,
    id: 'archery', controls: [['Hold the mouse', 'Draw the bow'], ['Release', 'Shoot']], group: 'sports', isNew: true, name: 'Neon Archery', category: 'ARCHERY · 1–10 PLAYERS', accent: 'amber',
    art: 'linear-gradient(135deg, #ffb020 0%, #3a0f6b 71.4%)', icon: '/img/icons/archery.svg',
    blurb: 'Draw, hold your breath, loose. Beat the wind for the gold.',
    players: '1–10 players', mins: '5 min',
    howto: 'Everyone shoots at the same time. Each end is 3 arrows, and every end moves the target further back with new wind. Hold the mouse to draw the bow and release to shoot. A full draw flies flattest, but hold too long and you start to shake. Aim high for distance and into the wind. Highest total wins, with X (inner 10) as the tiebreak.',
    lobbyOpts: { hide: ['time', 'map'], labels: { rounds: 'ENDS' } },
  }),
  card({
    load: () => import('./brawlball.js'), minPlayers: 2,
    id: 'brawlball', controls: [['WASD / arrows', 'Move'], ['Mouse', 'Aim'], ['Click', 'Attack, or kick the ball'], ['E / right click', 'Super'], ['Touch', 'Joystick and buttons']], group: 'sports', isNew: true, name: 'Brawl Ball', category: 'TEAM SPORT · 2–10 PLAYERS', accent: 'cyan',
    art: 'linear-gradient(135deg, #00f0ff 0%, #5a1a3a 71.4%)', icon: '/img/icons/brawlball.svg',
    blurb: 'Two teams, one ball. Blast your way through and score in the enemy goal.',
    players: '2–10 players', mins: '4 min',
    howto: 'Players split into two teams. Run into the ball to grab it, then click to kick it, or carry it into the other goal. Without the ball, click to attack and knock rivals out (they come back after a few seconds). Hit enemies to charge your Super, then press E or right click. First team to the goal target wins. A draw when time runs out goes to sudden-death overtime.',
    lobbyOpts: {
      hide: ['rounds', 'map'], labels: { time: 'MATCH TIME' }, fmt: { time: (v) => ({ 60: '2 min', 90: '3 min', 120: '4 min' })[v] || v },
      host: [{ key: 'goals', label: 'GOALS TO WIN', def: '2', choices: ['1', '2', '3', '5'].map((v) => ({ id: v, name: v + (v === '1' ? ' goal' : ' goals') })) }],
      player: [
        { key: 'brawler', label: 'YOUR BRAWLER', def: 'blitz', choices: BRAWLER_IDS.map((id) => ({ id, name: BRAWLERS[id].name, sub: BRAWLERS[id].role })), draw: drawBrawlerIcon, w: 64, h: 56 },
        { key: 'team', label: 'YOUR TEAM', def: 'auto', choices: [['auto', 'Any team', 'Fill whichever team is smaller'], ['cyan', 'Cyan', 'Left goal'], ['magenta', 'Magenta', 'Right goal']].map(([id, name, sub]) => ({ id, name, sub })) },
        HANDICAP,
      ],
    },
  }),
  card({
    load: () => import('./stickman.js'), minPlayers: 2,
    id: 'stickman', controls: [['A D / ← →', 'Move'], ['W / Space', 'Jump (again in the air)'], ['J / click', 'Light attack'], ['K / right click', 'Heavy attack'], ['L / Shift', 'Block'], ['Touch', 'Joystick and buttons']], group: 'action', isNew: true, name: 'Stick Brawl', category: 'FIGHTING · 2–4 PLAYERS', accent: 'magenta',
    art: 'linear-gradient(135deg, #ff2bd6 0%, #1b1d6b 71.4%)', icon: '/img/icons/stickman.svg',
    blurb: 'Stickmen, melee weapons, floating rooftops. Last one standing wins.',
    players: '2–4 players', mins: '5 min',
    howto: 'Pick a weapon and fight on floating platforms. J or click for a light attack, K or right click for a heavy attack that breaks blocks, L or Shift to block. Jump twice to recover. Every hit lowers your health, and lower health means you fly further, so finish rivals off or knock them off the stage. Last one standing wins the round.',
    lobbyOpts: {
      hide: ['time', 'map'], labels: { rounds: 'BEST OF' },
      host: [{ key: 'stage', label: 'STAGE', def: 'rooftop', choices: Object.entries(SB_STAGES).map(([id, s]) => ({ id, name: s.name })) }],
      player: [{ key: 'weapon', label: 'YOUR WEAPON', def: 'sword', choices: MELEE_IDS.map((id) => ({ id, name: MELEE[id].name })), draw: drawMelee, w: 84, h: 48 }],
    },
  }),
  card({
    load: () => import('./wrestling.js'), minPlayers: 2,
    id: 'wrestling', controls: [['A D', 'Move'], ['J / K', 'Punch / kick'], ['L', 'Lock up, or submission on a downed rival'], ['E', 'Signature or finisher'], ['W', 'Climb a corner'], ['P', 'Pin'], ['Mash J', 'Kick out or escape'], ['Touch', 'Joystick and buttons']], group: 'action', isNew: true, name: 'Ring Rumble', category: 'WRESTLING · 2–4 PLAYERS', accent: 'violet',
    art: 'linear-gradient(135deg, #7b2cff 0%, #ff2bd6 55%, #1b1d6b 100%)', icon: '/img/icons/wrestling.svg',
    blurb: 'Strikes, grapples, high-flyers and finishers. Pin or make them tap.',
    players: '2–4 players', mins: '5 min',
    howto: 'Pick a wrestler style. J punches, K kicks, L locks up. In a grapple: J suplex, K slam, L Irish whip, E signature (half momentum) or finisher (full). Climb a corner with W and dive with J. Pin a downed rival with P for a three count, or press L on them for a submission. Mash J to kick out or escape. Last one standing, by pin or tap-out, wins.',
    lobbyOpts: {
      hide: ['rounds', 'time', 'map'],
      host: [{ key: 'rrmode', label: 'MATCH TYPE', def: 'ffa', choices: [['ffa', 'Every wrestler for themselves'], ['teams', 'Tag teams (2 vs 2)', 'Teammates can\'t hurt each other; one fall wins it for the team']].map(([id, name, sub]) => ({ id, name, sub })) }],
      player: [
        { key: 'wrestler', label: 'YOUR WRESTLER', def: 'titan', choices: RR_IDS.map((id) => ({ id, name: RR_STYLES[id].name, sub: RR_STYLES[id].role })), draw: drawStyleIcon, w: 64, h: 72 },
        { key: 'team', label: 'YOUR TEAM (TAG TEAMS)', def: 'auto', choices: [['auto', 'Any team'], ['cyan', 'Cyan'], ['magenta', 'Magenta']].map(([id, name]) => ({ id, name })) },
        HANDICAP,
      ],
    },
  }),
];

// Filter chips on the home page.
export const GROUPS = [['all', 'All'], ['party', 'Party'], ['board', 'Board'], ['action', 'Action'], ['sports', 'Sports']];

export const WARMUP = warmup;
export const ALL_GAMES = [...GAMES, warmup];
export const gameById = (id) => ALL_GAMES.find((g) => g.id === id);
