// Turbo Rush tracks. Each is a closed centreline (0..1 coords scaled to `size`),
// smoothed with a Catmull-Rom spline and resampled to even spacing.
export const ROAD = 200;          // road width in px
const SPACING = 14;               // px between centreline samples

export const TRACKS = [
  { id: 'oval', name: 'Neon Oval', blurb: 'Fast and friendly. Two long straights.', size: [2600, 1500],
    pts: [[.2, .22], [.5, .17], [.8, .22], [.9, .5], [.8, .78], [.5, .83], [.2, .78], [.1, .5]] },
  { id: 'kidney', name: 'Bean Bend', blurb: 'One tight hairpin pinch in the middle.', size: [2800, 1800],
    pts: [[.12, .5], [.16, .18], [.45, .12], [.62, .3], [.82, .14], [.92, .45], [.84, .82], [.55, .88], [.45, .62], [.3, .86], [.14, .8]] },
  { id: 'snake', name: 'Pixel Snake', blurb: 'Flowing S-bends. Rhythm matters.', size: [3400, 2000],
    pts: [[.08, .82], [.08, .2], [.22, .1], [.32, .3], [.42, .55], [.52, .3], [.62, .1], [.76, .18], [.8, .45], [.92, .58], [.92, .86], [.7, .92], [.4, .9]] },
  { id: 'cyber', name: 'Cyber Circuit', blurb: 'Technical: chicane, hairpin and a fast sweeper.', size: [3600, 2400],
    pts: [[.1, .5], [.1, .14], [.32, .1], [.4, .24], [.52, .14], [.86, .12], [.92, .32], [.72, .42], [.72, .55], [.92, .66], [.88, .9], [.62, .9], [.5, .72], [.36, .9], [.12, .88]] },
  { id: 'hyper', name: 'Hyper Loop', blurb: 'Long and wide with big sweeping curves.', size: [4200, 2600],
    pts: [[.08, .5], [.12, .12], [.4, .08], [.52, .3], [.66, .1], [.92, .16], [.95, .38], [.64, .58], [.95, .78], [.84, .94], [.5, .9], [.36, .68], [.2, .9]] },
];
export const trackById = (id) => TRACKS.find((t) => t.id === id) || TRACKS[0];

export function buildTrack(id) {
  const t = trackById(id);
  const [TW, TH] = t.size;
  const PAD = ROAD * 1.3; // keep the road clear of the world edge
  const P = t.pts.map(([x, y]) => [PAD + x * (TW - 2 * PAD), PAD + y * (TH - 2 * PAD)]);
  const n = P.length, dense = [];
  for (let i = 0; i < n; i++) {
    const p0 = P[(i - 1 + n) % n], p1 = P[i], p2 = P[(i + 1) % n], p3 = P[(i + 2) % n];
    for (let s = 0; s < 60; s++) {
      const u = s / 60, u2 = u * u, u3 = u2 * u;
      dense.push([0, 1].map((k) => 0.5 * ((2 * p1[k]) + (-p0[k] + p2[k]) * u + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * u2 + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * u3)));
    }
  }
  // resample to even spacing
  const line = [dense[0]];
  let acc = 0;
  for (let i = 1; i <= dense.length; i++) {
    const a = dense[i - 1], b = dense[i % dense.length];
    let seg = Math.hypot(b[0] - a[0], b[1] - a[1]), t0 = 0;
    while (acc + seg * (1 - t0) >= SPACING) {
      const need = (SPACING - acc) / seg; t0 += need; acc = 0;
      line.push([a[0] + (b[0] - a[0]) * t0, a[1] + (b[1] - a[1]) * t0]);
    }
    acc += seg * (1 - t0);
  }
  if (Math.hypot(line[0][0] - line[line.length - 1][0], line[0][1] - line[line.length - 1][1]) < SPACING / 2) line.pop();
  const N = line.length;
  // boost pads on the straightest stretches
  const curv = line.map((_, i) => {
    const a = line[(i - 6 + N) % N], b = line[i], c = line[(i + 6) % N];
    const a1 = Math.atan2(b[1] - a[1], b[0] - a[0]), a2 = Math.atan2(c[1] - b[1], c[0] - b[0]);
    return Math.abs(Math.atan2(Math.sin(a2 - a1), Math.cos(a2 - a1)));
  });
  const pads = [];
  const order = [...curv.keys()].sort((p, q) => curv[p] - curv[q]);
  for (const i of order) { if (i > 30 && i < N - 30 && pads.every((p) => Math.min(Math.abs(p - i), N - Math.abs(p - i)) > N / 6)) pads.push(i); if (pads.length >= 3) break; }
  return { ...t, W: TW, H: TH, line, N, pads };
}
