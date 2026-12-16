// Wrestler styles, split out so the lobby can list them without loading the whole game.
export const STYLES = {
  titan: { name: 'Titan', role: 'Powerhouse', col: '#ffb020', hp: 125, speed: 0.88, power: 1.2, sig: 'spinebuster', fin: 'powerbomb', sub: 1 },
  viper: { name: 'Viper', role: 'Technician', col: '#b6ff3b', hp: 105, speed: 1, power: 1, sig: 'ddt', fin: 'venomlock', sub: 1.5 },
  comet: { name: 'Comet', role: 'High-flyer', col: '#00f0ff', hp: 95, speed: 1.15, power: 0.95, sig: 'moonslam', fin: 'cutter', sub: 0.9, dive: 1.4 },
  brawler: { name: 'Rumble', role: 'Striker', col: '#ff2bd6', hp: 110, speed: 1, power: 1.05, sig: 'haymaker', fin: 'kokick', sub: 1, strike: 1.4 },
};
export const STYLE_IDS = Object.keys(STYLES);
