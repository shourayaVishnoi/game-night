// Weapons, stages and weapon drawing, split out so the lobby can load them without the whole game.
export const WEAPONS = {
  fists: { name: 'Fists', reach: 58, light: [7, 0.07, 0.1, 0.16], heavy: [16, 0.32, 0.12, 0.25], kb: [260, 640], speed: 1.08, col: '#f4f2ff' },
  sword: { name: 'Sword', reach: 100, light: [10, 0.1, 0.1, 0.2], heavy: [22, 0.38, 0.14, 0.28], kb: [300, 760], speed: 1, col: '#00f0ff' },
  bat: { name: 'Bat', reach: 88, light: [9, 0.12, 0.1, 0.22], heavy: [24, 0.42, 0.14, 0.3], kb: [380, 980], speed: 1, col: '#ffb020' },
  spear: { name: 'Spear', reach: 140, light: [8, 0.12, 0.1, 0.24], heavy: [18, 0.4, 0.14, 0.3], kb: [280, 720], speed: 0.98, col: '#b6ff3b' },
  hammer: { name: 'Hammer', reach: 92, light: [13, 0.2, 0.12, 0.32], heavy: [32, 0.6, 0.16, 0.4], kb: [430, 1150], speed: 0.86, col: '#ff2bd6' },
  nunchucks: { name: 'Nunchucks', reach: 74, light: [6, 0.05, 0.08, 0.1], heavy: [15, 0.28, 0.12, 0.22], kb: [210, 620], speed: 1.12, col: '#7b2cff' },
};
export const WEAPON_IDS = Object.keys(WEAPONS);
export const STAGES = {
  rooftop: { name: 'Neon Rooftop', plats: [[300, 650, 1000, 40], [450, 480, 220, 16], [930, 480, 220, 16], [690, 320, 220, 16]] },
  bridge: { name: 'Broken Bridge', plats: [[150, 620, 520, 40], [930, 620, 520, 40], [700, 500, 200, 16], [290, 420, 180, 16], [1130, 420, 180, 16]] },
  tower: { name: 'Sky Tower', plats: [[420, 700, 760, 40], [200, 520, 260, 16], [1140, 520, 260, 16], [650, 450, 300, 16], [710, 250, 180, 16]] },
};
export const STAGE_IDS = Object.keys(STAGES);

// Lobby icon of a weapon.
export function drawWeaponIcon(cv, id) {
  const c = cv.getContext('2d'), W = WEAPONS[id];
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate(cv.width * 0.2, cv.height * 0.78); c.scale(cv.width / 120, cv.width / 120); c.rotate(-0.6);
  drawWeapon(c, id, W.col, 1);
  c.restore();
}
export function drawWeapon(c, id, col, s = 1) {
  c.save(); c.scale(s, s); c.lineCap = 'round'; c.shadowColor = col; c.shadowBlur = 10;
  if (id === 'fists') { c.fillStyle = col; c.beginPath(); c.arc(6, 0, 9, 0, 7); c.fill(); }
  if (id === 'sword') { c.strokeStyle = '#3a3478'; c.lineWidth = 7; c.beginPath(); c.moveTo(-6, 0); c.lineTo(8, 0); c.stroke(); c.strokeStyle = col; c.lineWidth = 3; c.beginPath(); c.moveTo(8, -9); c.lineTo(8, 9); c.stroke(); c.lineWidth = 6; c.beginPath(); c.moveTo(10, 0); c.lineTo(88, 0); c.stroke(); }
  if (id === 'bat') { c.strokeStyle = col; c.lineCap = 'round'; c.lineWidth = 6; c.beginPath(); c.moveTo(-6, 0); c.lineTo(30, 0); c.stroke(); c.lineWidth = 13; c.beginPath(); c.moveTo(34, 0); c.lineTo(78, 0); c.stroke(); }
  if (id === 'spear') { c.strokeStyle = '#9a94c9'; c.lineWidth = 4; c.beginPath(); c.moveTo(-30, 0); c.lineTo(110, 0); c.stroke(); c.fillStyle = col; c.beginPath(); c.moveTo(108, -8); c.lineTo(134, 0); c.lineTo(108, 8); c.closePath(); c.fill(); }
  if (id === 'hammer') { c.strokeStyle = '#9a94c9'; c.lineWidth = 5; c.beginPath(); c.moveTo(-6, 0); c.lineTo(70, 0); c.stroke(); c.fillStyle = col; c.fillRect(62, -18, 26, 36); }
  if (id === 'nunchucks') { c.strokeStyle = col; c.lineWidth = 6; c.beginPath(); c.moveTo(-4, 0); c.lineTo(28, 0); c.stroke(); c.strokeStyle = '#9a94c9'; c.lineWidth = 1.5; c.beginPath(); c.moveTo(28, 0); c.quadraticCurveTo(38, 10, 46, 4); c.stroke(); c.strokeStyle = col; c.lineWidth = 6; c.beginPath(); c.moveTo(46, 4); c.lineTo(76, 10); c.stroke(); }
  c.restore();
}
