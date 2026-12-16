// Tiny synth sound effects and a lobby music loop, made with the Web Audio API (no audio files).
// Sound effects are on by default and music is off; both choices are saved in localStorage.

let ctx = null, master = null, musicGain = null, musicTimer = null;
const store = (k, v) => { try { v === undefined ? null : localStorage.setItem(k, v); return localStorage.getItem(k); } catch { return null; } };
export const prefs = {
  sfx: store('gn-sfx') !== '0',
  music: store('gn-music') === '1',
};

function audio() {
  if (!ctx) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.5; master.connect(ctx.destination);
  }
  if (ctx.state === 'suspended') ctx.resume();
  return ctx;
}

function tone(freq, { at = 0, dur = 0.12, type = 'square', vol = 0.12, slide = 0, dest = null } = {}) {
  const c = audio(); if (!c) return;
  const t = c.currentTime + at;
  const o = c.createOscillator(), g = c.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g); g.connect(dest || master);
  o.start(t); o.stop(t + dur + 0.02);
}

const SOUNDS = {
  click: () => tone(660, { dur: 0.05, vol: 0.06 }),
  join: () => { tone(523, { dur: 0.1 }); tone(784, { at: 0.08, dur: 0.14 }); },
  leave: () => { tone(523, { dur: 0.1 }); tone(330, { at: 0.08, dur: 0.16 }); },
  chat: () => tone(880, { dur: 0.06, type: 'triangle', vol: 0.1 }),
  react: () => tone(1046, { dur: 0.08, type: 'triangle', vol: 0.1, slide: 1.5 }),
  start: () => [392, 523, 659, 784].forEach((f, i) => tone(f, { at: i * 0.07, dur: 0.12 })),
  win: () => [523, 659, 784, 1046, 784, 1046].forEach((f, i) => tone(f, { at: i * 0.09, dur: 0.16, type: 'triangle', vol: 0.14 })),
  error: () => tone(180, { dur: 0.2, type: 'sawtooth', vol: 0.08, slide: 0.7 }),
};

export function play(name) {
  if (!prefs.sfx || !SOUNDS[name]) return;
  try { SOUNDS[name](); } catch {}
}

export function setSfx(on) { prefs.sfx = !!on; store('gn-sfx', on ? '1' : '0'); if (on) play('click'); }

// A calm synthwave arpeggio that loops while music is on.
const PROG = [[220, 261.6, 329.6], [174.6, 220, 261.6], [196, 246.9, 293.7], [164.8, 207.7, 246.9]];
function musicLoop() {
  const c = audio(); if (!c) return;
  if (!musicGain) { musicGain = c.createGain(); musicGain.gain.value = 0.35; musicGain.connect(master); }
  let bar = 0;
  const step = () => {
    const chord = PROG[bar % PROG.length];
    tone(chord[0] / 2, { dur: 1.9, type: 'sine', vol: 0.12, dest: musicGain });
    for (let i = 0; i < 8; i++) tone(chord[i % 3] * (i >= 4 ? 2 : 1), { at: i * 0.25, dur: 0.22, type: 'triangle', vol: 0.05, dest: musicGain });
    bar++;
  };
  step();
  musicTimer = setInterval(step, 2000);
}
export function setMusic(on) {
  prefs.music = !!on; store('gn-music', on ? '1' : '0');
  clearInterval(musicTimer); musicTimer = null;
  if (on) musicLoop();
}
/** Music only plays in the lobby, so games keep their own focus. */
export function musicActive(active) {
  if (!prefs.music) return;
  if (active && !musicTimer) musicLoop();
  if (!active) { clearInterval(musicTimer); musicTimer = null; }
}
