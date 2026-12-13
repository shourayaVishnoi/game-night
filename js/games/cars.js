// Car designs for Turbo Rush. Each draws a car pointing right (+x), centred on 0,0,
// about 48x26 px, in the player's colour.
export const CAR_STYLES = [
  { id: 'sport', name: 'Sport' },
  { id: 'f1', name: 'Formula' },
  { id: 'muscle', name: 'Muscle' },
  { id: 'buggy', name: 'Buggy' },
  { id: 'truck', name: 'Monster' },
  { id: 'kart', name: 'Kart' },
];

const rr = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
const tyre = (c, x, y, w = 11, h = 6) => { c.fillStyle = '#0a0918'; rr(c, x - w / 2, y - h / 2, w, h, 2); c.fill(); };

export function drawCar(c, style, color, glow = true) {
  c.save();
  if (glow) { c.shadowColor = color; c.shadowBlur = 16; }
  const body = () => { c.fillStyle = color; c.fill(); };
  const glass = 'rgba(7,6,26,.78)';
  switch (style) {
    case 'f1': {
      tyre(c, -14, -11, 12, 7); tyre(c, -14, 11, 12, 7); tyre(c, 14, -10, 10, 6); tyre(c, 14, 10, 10, 6);
      c.shadowBlur = glow ? 16 : 0;
      c.beginPath(); c.moveTo(26, 0); c.lineTo(10, -5); c.lineTo(-18, -6); c.lineTo(-18, 6); c.lineTo(10, 5); c.closePath(); body();
      c.shadowBlur = 0;
      c.fillStyle = color; c.fillRect(20, -11, 5, 22);           // front wing
      c.fillRect(-24, -10, 5, 20);                               // rear wing
      c.fillStyle = glass; c.beginPath(); c.ellipse(-2, 0, 6, 3.5, 0, 0, 7); c.fill();
      break;
    }
    case 'muscle': {
      rr(c, -25, -13, 50, 26, 5); body(); c.shadowBlur = 0;
      c.fillStyle = 'rgba(255,255,255,.85)'; c.fillRect(-25, -3, 50, 2.5); c.fillRect(-25, 0.5, 50, 2.5); // racing stripes
      c.fillStyle = glass; rr(c, -8, -10, 14, 20, 3); c.fill();
      c.fillStyle = '#1c1842'; c.fillRect(4, -5, 8, 10);         // hood scoop
      c.fillStyle = '#fff'; c.fillRect(22, -11, 3, 5); c.fillRect(22, 6, 3, 5);
      break;
    }
    case 'buggy': {
      tyre(c, -14, -13, 13, 8); tyre(c, -14, 13, 13, 8); tyre(c, 15, -12, 12, 7); tyre(c, 15, 12, 12, 7);
      c.shadowBlur = glow ? 16 : 0;
      rr(c, -16, -9, 34, 18, 5); body(); c.shadowBlur = 0;
      c.strokeStyle = '#f4f2ff'; c.lineWidth = 2; rr(c, -10, -8, 16, 16, 3); c.stroke(); // roll cage
      c.beginPath(); c.moveTo(-10, 0); c.lineTo(6, 0); c.stroke();
      break;
    }
    case 'truck': {
      tyre(c, -15, -15, 16, 9); tyre(c, -15, 15, 16, 9); tyre(c, 15, -15, 16, 9); tyre(c, 15, 15, 16, 9);
      c.shadowBlur = glow ? 16 : 0;
      rr(c, -22, -12, 44, 24, 4); body(); c.shadowBlur = 0;
      c.fillStyle = glass; rr(c, 0, -9, 12, 18, 2); c.fill();
      c.fillStyle = 'rgba(0,0,0,.25)'; c.fillRect(-20, -10, 16, 20);  // truck bed
      c.fillStyle = '#ffb020'; c.fillRect(-2, -12, 3, 3); c.fillRect(-2, 9, 3, 3);
      break;
    }
    case 'kart': {
      tyre(c, -10, -11, 10, 6); tyre(c, -10, 11, 10, 6); tyre(c, 11, -10, 9, 6); tyre(c, 11, 10, 9, 6);
      c.shadowBlur = glow ? 16 : 0;
      rr(c, -15, -7, 32, 14, 6); body(); c.shadowBlur = 0;
      c.fillStyle = '#f4f2ff'; c.beginPath(); c.arc(-3, 0, 5.5, 0, 7); c.fill();   // driver helmet
      c.fillStyle = color; c.fillRect(-4, -1.5, 6, 3);
      break;
    }
    default: { // sport
      rr(c, -24, -12, 48, 24, 9); body(); c.shadowBlur = 0;
      c.fillStyle = glass; rr(c, -6, -9, 16, 18, 4); c.fill();
      c.fillStyle = 'rgba(255,255,255,.25)'; c.fillRect(-20, -12, 10, 24);
      c.fillStyle = '#fff'; c.fillRect(20, -10, 4, 5); c.fillRect(20, 5, 4, 5);
      c.fillStyle = '#ff2bd6'; c.fillRect(-24, -10, 2, 5); c.fillRect(-24, 5, 2, 5);
    }
  }
  c.restore();
}
