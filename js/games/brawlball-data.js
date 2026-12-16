// Brawler stats and the lobby icon, split out so the lobby can load them without the whole game.
export const BRAWLERS = {
  blitz: { name: 'Blitz', role: 'Speedy blaster', hp: 3200, speed: 330, ammo: 3, reload: 1.1, col: '#b6ff3b',
    attack: { kind: 'burst', n: 3, gap: 0.07, dmg: 420, speed: 1500, range: 560, r: 8 },
    super: { kind: 'burst', n: 10, gap: 0.04, dmg: 380, speed: 1600, range: 620, r: 9, spread: 0.12 } },
  brick: { name: 'Brick', role: 'Tough brawler', hp: 5200, speed: 280, ammo: 3, reload: 1.5, col: '#ffb020',
    attack: { kind: 'spread', n: 5, arc: 0.55, dmg: 330, speed: 1300, range: 330, r: 9 },
    super: { kind: 'dash', dist: 360, dmg: 1200, knock: 420 } },
  scope: { name: 'Scope', role: 'Sharpshooter', hp: 2700, speed: 300, ammo: 3, reload: 1.6, col: '#00f0ff',
    attack: { kind: 'shot', dmg: 1250, speed: 2100, range: 1000, r: 9 },
    super: { kind: 'shot', dmg: 2400, speed: 2400, range: 1300, r: 16, pierce: true } },
  nova: { name: 'Nova', role: 'Bomb thrower', hp: 3000, speed: 300, ammo: 3, reload: 1.4, col: '#ff2bd6',
    attack: { kind: 'lob', dmg: 1100, radius: 110, range: 620, time: 0.6 },
    super: { kind: 'lob', dmg: 2200, radius: 190, range: 720, time: 0.8, knock: 380 } },
};
export const BRAWLER_IDS = Object.keys(BRAWLERS);

// Lobby preview of a brawler.
export function drawBrawlerIcon(cv, id) {
  const c = cv.getContext('2d'), B = BRAWLERS[id], r = Math.min(cv.width, cv.height) * 0.3;
  c.clearRect(0, 0, cv.width, cv.height);
  c.save(); c.translate(cv.width / 2, cv.height / 2);
  c.shadowColor = B.col; c.shadowBlur = 16; c.fillStyle = B.col; c.beginPath(); c.arc(0, 0, r, 0, 7); c.fill(); c.shadowBlur = 0;
  c.scale(r / 28, r / 28); c.fillStyle = '#07061a';
  if (id === 'brick') { c.fillRect(2, -10, 12, 6); c.fillRect(2, 4, 12, 6); c.fillStyle = '#3a3478'; c.fillRect(14, -7, 14, 14); }
  else if (id === 'scope') { c.beginPath(); c.arc(8, 0, 6, 0, 7); c.fill(); c.fillStyle = '#3a3478'; c.fillRect(12, -3, 26, 6); }
  else if (id === 'nova') { c.beginPath(); c.arc(8, -6, 4, 0, 7); c.arc(8, 6, 4, 0, 7); c.fill(); c.fillStyle = '#ffb020'; c.beginPath(); c.arc(24, 0, 7, 0, 7); c.fill(); }
  else { c.fillRect(6, -8, 8, 5); c.fillRect(6, 3, 8, 5); c.fillStyle = '#3a3478'; c.fillRect(14, -4, 18, 8); }
  c.restore();
}
