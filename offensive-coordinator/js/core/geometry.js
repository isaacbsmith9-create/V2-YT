// Court geometry in feet. Half-court model: baseline at y=0, hoop at y=5.25,
// half-court line at y=47, x runs sideline to sideline (-25..25).
export const COURT = {
  halfWidth: 25,
  halfLength: 47,
  hoop: [0, 5.25],
  hoopHeight: 10,
  ftLine: 19,
  paintHalfWidth: 8,
  threeRadius: 23.75,
  cornerX: 22,
  cornerY: 14,
  restrictedRadius: 4,
};

// Canonical floor spots used by templates and reactions.
export const SPOTS = {
  top: [0, 27],
  wingL: [-19, 19],
  wingR: [19, 19],
  cornerL: [-22, 6],
  cornerR: [22, 6],
  elbowL: [-6, 19],
  elbowR: [6, 19],
  blockL: [-8, 6],
  blockR: [8, 6],
  rim: [0, 5.25],
};

export const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp2 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t)];
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const clampCourt = (p) => [clamp(p[0], -COURT.halfWidth, COURT.halfWidth), clamp(p[1], 0, COURT.halfLength)];

// Point `feet` away from p, moving toward the basket.
export function towardHoop(p, feet) {
  const h = COURT.hoop;
  const d = dist(p, h) || 1;
  return [p[0] + ((h[0] - p[0]) / d) * feet, p[1] + ((h[1] - p[1]) / d) * feet];
}

// Point `feet` away from p, moving away from the basket.
export function awayFromHoop(p, feet) {
  const h = COURT.hoop;
  const d = dist(p, h) || 1;
  return [p[0] - ((h[0] - p[0]) / d) * feet, p[1] - ((h[1] - p[1]) / d) * feet];
}

// Shot-type zone for a floor position.
export function shotZone(p) {
  const [x, y] = p;
  const d = dist(p, COURT.hoop);
  if (d <= 4) return 'rim';
  if (Math.abs(x) <= COURT.paintHalfWidth && y <= COURT.ftLine) return 'paint';
  if (Math.abs(x) >= COURT.cornerX - 0.5 && y <= COURT.cornerY) return 'corner-three';
  if (d >= COURT.threeRadius) return 'three';
  return 'mid-range';
}

export const isThree = (p) => shotZone(p) === 'three' || shotZone(p) === 'corner-three';
