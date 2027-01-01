// Leaves, needles and fronds. Each kind is modelled as real geometry once, photographed into an atlas with its surface
// directions, and then reused on bent cards by every plant. One material draws all living things in the forest.
import * as THREE from 'three';
import { mulberry } from '../../game/rng';
import { attachEnv, attachWind, env, once, WIND_GLSL } from './env';
import { surfUniforms } from './surfaces';
import { frameStats } from './quality';

export const CELL = { spruce: 0, hemlock: 1, cedar: 2, pine: 3, maple: 4, alder: 5, salal: 6, fern: 7, dead: 8, grass: 9, meadow: 10, flower: 11, rosette: 12, reed: 13, huckle: 14, debris: 15 } as const;
const GRID = 4;
/** uv rectangle of a cell with a small guard band. */
export function cellUv(c: number): [number, number, number, number] { const x = c % GRID, y = Math.floor(c / GRID), g = 0.004; return [x / GRID + g, y / GRID + g, (x + 1) / GRID - g, (y + 1) / GRID - g]; }

type V3 = [number, number, number];
const norm = (v: V3): V3 => { const l = Math.hypot(...v) || 1; return [v[0] / l, v[1] / l, v[2] / l]; };
const hsl = (h: number, s: number, l: number): V3 => { const c = new THREE.Color().setHSL(((h % 1) + 1) % 1, s, l, THREE.SRGBColorSpace); return [c.r, c.g, c.b]; };

/** Draws into one atlas cell, coordinates -1..1. */
class Cell {
  p: number[]; n: number[]; c: number[]; ox: number; oy: number;
  constructor(out: { p: number[]; n: number[]; c: number[] }, i: number) { this.p = out.p; this.n = out.n; this.c = out.c; this.ox = ((i % GRID) + 0.5) / GRID * 2 - 1; this.oy = (Math.floor(i / GRID) + 0.5) / GRID * 2 - 1; }
  v(x: number, y: number, z: number, n: V3, c: V3) { const k = 0.985 / GRID, q = (t: number) => Math.max(-1, Math.min(1, t)); this.p.push(this.ox + q(x) * k, this.oy + q(y) * k, z * 0.5); this.n.push(...n); this.c.push(...c); }
  tri(a: V3, b: V3, c: V3, na: V3, nb: V3, nc: V3, ca: V3, cb: V3, cc: V3) { this.v(...a, na, ca); this.v(...b, nb, cb); this.v(...c, nc, cc); }
  /** Background of the cell's own average colour so smaller mip levels never pick up a fringe. */
  fill(c: V3) { const n: V3 = [0, 0, 1]; const e = 1.02; for (const [x, y] of [[-e, -e], [e, -e], [e, e], [-e, -e], [e, e], [-e, e]]) { const k = 1 / GRID; this.p.push(this.ox + x * k, this.oy + y * k, -0.99); this.n.push(...n); this.c.push(-c[0], -c[1], -c[2]); } }
  needle(x: number, y: number, z: number, a: number, len: number, w: number, c: V3, lift: number) {
    const dx = Math.cos(a), dy = Math.sin(a), px = -dy * w, py = dx * w, tx = x + dx * len, ty = y + dy * len, tz = z + lift * len; const sh = 0.55 + Math.max(0, z + 0.5) * 0.55, c0: V3 = [c[0] * sh * 0.7, c[1] * sh * 0.7, c[2] * sh * 0.7], c1: V3 = [c[0] * sh, c[1] * sh, c[2] * sh];
    const n = norm([-dy * 0.35 - dx * lift * 0.5, dx * 0.35 - dy * lift * 0.5, 0.8]), m = norm([dy * 0.35 - dx * lift * 0.5, -dx * 0.35 - dy * lift * 0.5, 0.8]);
    this.tri([x + px, y + py, z], [x - px, y - py, z], [tx, ty, tz], n, m, norm([(n[0] + m[0]), (n[1] + m[1]), 1]), c0, c0, c1);
    const qx = x + dx * len * 0.72, qy = y + dy * len * 0.72, qz = z + lift * len * 0.72; this.tri([x - px, y - py, z], [qx - px * 0.8, qy - py * 0.8, qz], [tx, ty, tz], m, m, m, c0, c1, c1);
  }
  stem(x0: number, y0: number, x1: number, y1: number, w0: number, w1: number, z: number, c: V3) {
    const a = Math.atan2(y1 - y0, x1 - x0), px = -Math.sin(a), py = Math.cos(a), L = norm([-px, -py, 0.5]), R = norm([px, py, 0.5]);
    const A: V3 = [x0 - px * w0, y0 - py * w0, z], B: V3 = [x0 + px * w0, y0 + py * w0, z], C: V3 = [x1 + px * w1, y1 + py * w1, z], D: V3 = [x1 - px * w1, y1 - py * w1, z];
    this.tri(A, D, C, L, L, R, c, c, c); this.tri(A, C, B, L, R, R, c, c, c);
  }
  /** A leaf from an outline of half-widths along its length, folded slightly at the midrib. */
  leaf(x: number, y: number, z: number, a: number, len: number, prof: number[], c: V3, tilt: V3, gloss = 0) {
    const dx = Math.cos(a), dy = Math.sin(a), n = prof.length - 1, f = 0.35;
    const L = norm([tilt[0] - dy * f, tilt[1] + dx * f, 1]), R = norm([tilt[0] + dy * f, tilt[1] - dx * f, 1]), M = norm([tilt[0], tilt[1], 1.2]), sh = 0.6 + Math.max(0, z + 0.5) * 0.5;
    const cl: V3 = [c[0] * sh, c[1] * sh, c[2] * sh], rib: V3 = [cl[0] * 1.35 + 0.012 + gloss, cl[1] * 1.3 + 0.014 + gloss, cl[2] * 1.2 + 0.004 + gloss];
    for (let i = 0; i < n; i++) {
      const t0 = i / n, t1 = (i + 1) / n, mid = (t: number): V3 => [x + dx * len * t, y + dy * len * t, z], side = (t: number, w: number, s: number): V3 => [x + dx * len * t - dy * w * len * s, y + dy * len * t + dx * w * len * s, z + 0.01];
      const e: V3 = [cl[0] * 0.82, cl[1] * 0.85, cl[2] * 0.8];
      for (const s of [1, -1]) { const N = s > 0 ? L : R, a0 = mid(t0), a1 = mid(t1), b0 = side(t0, prof[i], s), b1 = side(t1, prof[i + 1], s); this.tri(a0, b0, b1, M, N, N, rib, e, e); this.tri(a0, b1, a1, M, N, M, rib, e, rib); }
    }
  }
}

const OVATE = [0.02, 0.2, 0.3, 0.32, 0.27, 0.16, 0], LANCE = [0.03, 0.1, 0.13, 0.12, 0.08, 0], PINNA = [0.1, 0.13, 0.11, 0.085, 0.05, 0];
function buildAtlas() {
  const out = { p: [] as number[], n: [] as number[], c: [] as number[] }, r = mulberry(4242), R = (a: number, b: number) => a + r() * (b - a);
  const twigNeedles = (c: Cell, x0: number, y0: number, a: number, len: number, z: number, dens: number, nl: number, nw: number, spread: number, col: () => V3, curve = 0) => {
    const n = Math.ceil(len * dens); let x = x0, y = y0, b = a; const ds = len / n;
    for (let i = 0; i < n; i++) { const t = i / n, k = nl * (1 - t * 0.35); for (const s of [1, -1]) c.needle(x, y, z + R(-0.05, 0.05), b + s * (spread * R(0.55, 1.25)), k * R(0.75, 1.15), nw, col(), R(-0.3, 0.5)); if (r() < 0.55) c.needle(x, y, z + 0.06, b + R(-0.5, 0.5), k * 0.8, nw, col(), 0.6); x += Math.cos(b) * ds; y += Math.sin(b) * ds; b += curve * ds; }
    for (let k = 0; k < 5; k++) c.needle(x, y, z + 0.05, b + R(-0.6, 0.6), nl * 0.75, nw, col(), 0.2);
    c.stem(x0, y0, x, y, 0.008, 0.004, z - 0.06, [0.09, 0.06, 0.038]);
  };
  { // spruce: stiff, bristling, blue-green with paler tips
    const c = new Cell(out, CELL.spruce); c.fill([0.034, 0.046, 0.024]); const col = () => { const k = r(); return hsl(0.255 + k * 0.07, 0.17 + r() * 0.1, 0.2 + k * 0.13); };
    c.stem(-1, 0, 0.9, 0, 0.022, 0.006, -0.1, [0.1, 0.065, 0.042]); twigNeedles(c, -1, 0, 0, 1.9, 0, 75, 0.1, 0.0062, 0.8, col);
    for (let i = 0; i < 24; i++) { const t = 0.03 + (i / 24) * 0.93, s = i % 2 ? 1 : -1, a = s * R(0.72, 0.98) * (1 - t * 0.3), L = (Math.pow(1 - t, 0.75) * 0.95 + 0.07) * R(0.5, 1.08), x = -1 + t * 1.9, z = R(-0.35, 0.3); twigNeedles(c, x, 0, a, L, z, 64, 0.088, 0.0062, 0.8, col, -s * 0.35);
      const m = Math.floor(L * 7); for (let k = 1; k < m; k++) { const u = k / m, ss = k % 2 ? 1 : -1; twigNeedles(c, x + Math.cos(a) * L * u, Math.sin(a) * L * u, a + ss * 0.75, L * (1 - u) * 0.42 + 0.05, z + R(-0.15, 0.15), 60, 0.078, 0.006, 0.85, col); } }
  }
  { // hemlock and fir: flat feathery sprays, softer green
    const c = new Cell(out, CELL.hemlock); c.fill([0.036, 0.056, 0.022]); const col = () => { const k = r(); return hsl(0.225 + k * 0.055, 0.22 + r() * 0.1, 0.2 + k * 0.14); };
    c.stem(-1, 0, 0.9, 0, 0.018, 0.005, -0.1, [0.11, 0.072, 0.045]); twigNeedles(c, -1, 0, 0, 1.88, 0, 85, 0.06, 0.0085, 1.25, col);
    for (let i = 0; i < 27; i++) { const t = 0.02 + (i / 27) * 0.94, s = i % 2 ? 1 : -1, a = s * R(0.85, 1.1) * (1 - t * 0.25), L = (Math.pow(1 - t, 0.62) * 0.9 + 0.06) * R(0.45, 1.08), x = -1 + t * 1.88, z = R(-0.3, 0.3); twigNeedles(c, x, 0, a, L, z, 72, 0.056, 0.0085, 1.25, col, -s * 0.5);
      const m = Math.floor(L * 9); for (let k = 1; k < m; k++) { const u = k / m, ss = k % 2 ? 1 : -1; twigNeedles(c, x + Math.cos(a) * L * u, Math.sin(a) * L * u, a + ss * 0.8, L * (1 - u) * 0.36 + 0.04, z + R(-0.12, 0.12), 66, 0.05, 0.008, 1.2, col); } }
  }
  { // cedar: ropey fronds of overlapping scales
    const c = new Cell(out, CELL.cedar); c.fill([0.042, 0.06, 0.02]); const col = () => { const k = r(); return hsl(0.2 + k * 0.06, 0.25 + r() * 0.1, 0.19 + k * 0.15); };
    const rope = (x: number, y: number, a: number, L: number, z: number, depth: number) => { const n = Math.ceil(L / 0.028); let b = a; for (let i = 0; i < n; i++) { const t = i / n, w = 0.02 * (1 - t * 0.45); c.leaf(x, y, z + i * 0.0006, b + (i % 2 ? 0.35 : -0.35), 0.05, [0.12, 0.28, 0.2, 0], col(), [R(-0.5, 0.5), R(-0.5, 0.5), 1]); if (depth > 0 && i > 1 && i % (depth > 1 ? 3 : 2) === 0) rope(x, y, b + (i % (depth > 1 ? 6 : 4) === 0 ? 1 : -1) * R(0.6, 0.85), L * (1 - t) * R(0.3, 0.46) + 0.05, z + R(-0.14, 0.14), depth - 1); x += Math.cos(b) * 0.028; y += Math.sin(b) * 0.028; b -= 0.012 * Math.sign(a || 1) ; void w; } };
    c.stem(-1, 0, 0.7, 0, 0.018, 0.005, -0.3, [0.13, 0.075, 0.045]); rope(-1, 0, 0, 1.85, 0, 0);
    for (let i = 0; i < 20; i++) { const t = 0.02 + (i / 20) * 0.9, s = i % 2 ? 1 : -1; rope(-1 + t * 1.85, 0, s * R(0.55, 0.95), (Math.pow(1 - t, 0.6) * 0.92 + 0.08) * R(0.5, 1.02), R(-0.3, 0.3), 1); }
  }
  { // pine: open branchlets ending in brushes of long needles
    const c = new Cell(out, CELL.pine); c.fill([0.05, 0.066, 0.026]); const col = () => { const k = r(); return hsl(0.215 + k * 0.055, 0.2 + r() * 0.12, 0.22 + k * 0.15); }; const bark: V3 = [0.13, 0.085, 0.055];
    const brush = (x: number, y: number, a: number, z: number, L: number) => { for (let i = 0; i < 105; i++) { const t = r(), b = a + R(-1, 1) * (1.15 - t * 0.5), px = x + Math.cos(a) * L * 0.5 * t, py = y + Math.sin(a) * L * 0.5 * t; c.needle(px, py, z + R(-0.15, 0.15), b, L * R(0.55, 1), 0.0058, col(), R(-0.3, 0.5)); } };
    c.stem(-1, 0, 0.6, 0.02, 0.024, 0.01, -0.3, bark); brush(0.55, 0.02, 0, 0.1, 0.36);
    for (let i = 0; i < 15; i++) { const t = 0.15 + (i / 15) * 0.8, s = i % 2 ? 1 : -1, a = s * R(0.45, 0.95), L = R(0.3, 0.72) * (1.1 - t * 0.5), x = -1 + t * 1.6, z = R(-0.35, 0.35), ex = x + Math.cos(a) * L, ey = Math.sin(a) * L; c.stem(x, 0, ex, ey, 0.012, 0.007, z - 0.1, bark); brush(ex, ey, a * 0.8, z, 0.3); if (r() < 0.6) brush((x + ex) / 2, ey / 2, a + s * 0.5, z - 0.1, 0.26); }
  }
  { // maple: broad lobed leaves
    const c = new Cell(out, CELL.maple); c.fill([0.075, 0.1, 0.025]); c.stem(-1, -0.1, 0.7, 0.1, 0.02, 0.006, -0.6, [0.12, 0.09, 0.06]);
    for (let i = 0; i < 46; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.74, x = Math.cos(a) * d, y = Math.sin(a) * d, z = -0.4 + (i / 46) * 0.85, yaw = r() * 6.28, S = R(0.2, 0.3), old = r() < 0.14, h = old ? R(0.11, 0.15) : R(0.2, 0.26), cc = hsl(h, old ? 0.42 : 0.3 + r() * 0.1, old ? 0.3 : 0.2 + r() * 0.13), tl: V3 = [R(-0.5, 0.5), R(-0.5, 0.5), 1];
      for (const [b, l, w] of [[0, 1, 1], [0.85, 0.85, 0.95], [-0.85, 0.85, 0.95], [1.75, 0.55, 0.95], [-1.75, 0.55, 0.95]]) c.leaf(x, y, z + Math.abs(b) * -0.002, yaw + b, S * l, [0.16 * w, 0.24 * w, 0.27 * w, 0.17 * w, 0.2 * w, 0.07, 0], cc, tl); }
  }
  const sprig = (cell: number, n: number, size: [number, number], prof: number[], hue: [number, number], sat: number, li: [number, number], gloss: number, reach = 0.95, fill: V3 = [0.05, 0.07, 0.02]) => {
    const c = new Cell(out, cell); c.fill(fill); const B: V3 = [0.1, 0.07, 0.045];
    for (let b = 0; b < 9; b++) { const a = (b - 4) * 0.27 + R(-0.2, 0.2), L = reach * R(1.1, 1.75) * (1 - Math.abs(b - 4) * 0.07), z0 = R(-0.4, 0.3), x0 = -0.95, y0 = R(-0.1, 0.1); let x = x0, y = y0, k = a; const m = Math.ceil(n / 9);
      for (let i = 0; i < m; i++) { const nx = x + (Math.cos(k) * L) / m, ny = y + (Math.sin(k) * L) / m; if (Math.abs(ny) > 0.86 || nx > 0.86) break; c.stem(x, y, nx, ny, 0.008, 0.006, z0 - 0.1, B); x = nx; y = ny; k -= a * 0.07; for (const s of r() < 0.6 ? [1, -1] : [r() < 0.5 ? 1 : -1]) c.leaf(x, y, z0 + R(-0.15, 0.2), k + s * R(0.5, 1.15), R(...size), prof, hsl(R(...hue), sat + r() * 0.1, R(...li)), [R(-0.6, 0.6), R(-0.6, 0.6), 1], gloss); }
    }
  };
  sprig(CELL.alder, 330, [0.085, 0.14], OVATE, [0.19, 0.26], 0.27, [0.19, 0.33], 0, 0.95, [0.07, 0.095, 0.026]);
  sprig(CELL.salal, 100, [0.2, 0.3], OVATE, [0.23, 0.3], 0.27, [0.14, 0.26], 0.006, 0.95, [0.04, 0.062, 0.02]);
  sprig(CELL.huckle, 330, [0.075, 0.12], OVATE, [0.18, 0.27], 0.28, [0.19, 0.33], 0, 0.95, [0.07, 0.095, 0.026]);
  { // sword fern frond, base at the left
    const c = new Cell(out, CELL.fern); c.fill([0.04, 0.066, 0.018]); c.stem(-1, 0, 0.98, 0, 0.02, 0.006, 0.1, [0.11, 0.085, 0.035]);
    for (let i = 0; i < 50; i++) { const t = i / 50, x = -0.93 + t * 1.88, L = (0.3 + 0.7 * Math.sin(Math.min(1, t * 2.4 + 0.12) * 1.57)) * Math.pow(1 - t, 0.55) * 0.94 + 0.03; for (const s of [1, -1]) c.leaf(x, 0, R(-0.05, 0.05), s * (1.42 - t * 0.45) + R(-0.05, 0.05), L * R(0.92, 1.05), PINNA.map((w) => w * (0.34 + 0.07 / Math.max(L, 0.1)) * 0.9), hsl(R(0.22, 0.28), 0.29 + r() * 0.1, R(0.17, 0.3)), [R(-0.25, 0.25), -s * 0.3, 1]); }
  }
  { // bare dead twigs hung with lichen
    const c = new Cell(out, CELL.dead); c.fill([0.1, 0.09, 0.075]); const B = (): V3 => { const k = R(0.06, 0.15); return [k, k * 0.9, k * 0.78]; };
    const grow = (x: number, y: number, a: number, L: number, w: number, d: number, z: number) => { const n = 4; for (let i = 0; i < n; i++) { const nx = x + Math.cos(a) * L / n, ny = y + Math.sin(a) * L / n; if (Math.abs(nx) > 0.97 || Math.abs(ny) > 0.95) return; c.stem(x, y, nx, ny, w * (1 - i * 0.16), w * (1 - (i + 1) * 0.16), z, B()); x = nx; y = ny; a += R(-0.22, 0.22); if (d > 0) for (const s of [1, -1]) if (r() < 0.8) grow(x, y, a + s * R(0.45, 0.95), L * R(0.35, 0.6), w * 0.55, d - 1, z + R(-0.1, 0.1)); if (r() < 0.3) for (let k = 0; k < 5; k++) c.needle(x + R(-0.02, 0.02), y, z + 0.1, -1.57 + R(-0.6, 0.6), R(0.015, 0.06), 0.004, hsl(R(0.17, 0.24), 0.12, R(0.28, 0.4)), 0); } };
    grow(-1, 0, 0, 1.95, 0.022, 3, 0);
  }
  const tuft = (cell: number, n: number, h: [number, number], w: [number, number], lean: number, hue: [number, number], sat: [number, number], li: [number, number], heads: number, fill: V3) => {
    const c = new Cell(out, cell); c.fill(fill);
    for (let i = 0; i < n; i++) { const x0 = R(-0.55, 0.55) * (0.5 + r() * 0.5), H = R(...h), W = R(...w), ln = R(-1, 1) * lean + x0 * 0.4, z = R(-0.5, 0.5), cc = hsl(R(...hue), R(...sat), R(...li)), seg = 6; let px = x0, py = -1;
      for (let k = 0; k < seg; k++) { const t = (k + 1) / seg, nx = x0 + ln * t * t, ny = -1 + H * (t - 0.14 * Math.abs(ln) * t * t), sh = 0.35 + 0.75 * t; c.stem(px, py, nx, ny, W * (1 - (k / seg) ** 2 * 0.9), W * (1 - t * t * 0.9), z, [cc[0] * sh, cc[1] * sh, cc[2] * sh]); px = nx; py = ny; }
      if (r() < heads) for (let k = 0; k < 16; k++) { const t = k / 16; c.needle(px - ln * 0.1 * t, py - t * 0.26, z + 0.1, Math.PI / 2 + R(-0.6, 0.6), 0.07, 0.009, hsl(R(0.1, 0.13), 0.35, R(0.4, 0.56)), 0); } }
  };
  tuft(CELL.grass, 90, [0.7, 1.75], [0.012, 0.022], 0.55, [0.18, 0.25], [0.2, 0.32], [0.2, 0.34], 0, [0.06, 0.08, 0.026]);
  tuft(CELL.meadow, 110, [0.9, 1.85], [0.007, 0.014], 0.5, [0.115, 0.19], [0.2, 0.32], [0.26, 0.42], 0.5, [0.13, 0.115, 0.05]);
  tuft(CELL.reed, 40, [1.1, 1.92], [0.014, 0.026], 0.32, [0.15, 0.23], [0.18, 0.3], [0.2, 0.34], 0.1, [0.08, 0.09, 0.032]);
  { // wildflowers: yarrow, fireweed and lupine among thin stalks
    const c = new Cell(out, CELL.flower); c.fill([0.07, 0.08, 0.035]);
    for (let i = 0; i < 26; i++) { const x = R(-0.7, 0.7), H = R(0.9, 1.75), tx = x + R(-0.15, 0.15), ty = -1 + H, k = i % 3; c.stem(x * 0.6, -1, tx, ty, 0.008, 0.005, R(-0.3, 0), [0.05, 0.075, 0.025]); for (let l = 0; l < 7; l++) { const t = R(0.1, 0.7); c.leaf(x * 0.6 + (tx - x * 0.6) * t, -1 + H * t, 0, (l % 2 ? 0.5 : 2.6) + R(-0.3, 0.3), R(0.12, 0.24), LANCE, hsl(0.26, 0.35, R(0.2, 0.32)), [0, 0, 1]); }
      if (k === 0) for (let f = 0; f < 40; f++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.13; c.leaf(tx + Math.cos(a) * d, ty + Math.sin(a) * d * 0.45, 0.3, a, 0.03, [0.3, 0.5, 0.3, 0], [0.62, 0.6, 0.52], [0, 0, 1]); } else for (let f = 0; f < 44; f++) { const t = f / 44; c.leaf(tx, ty - 0.45 * t, 0.2 + R(-0.1, 0.1), (f % 2 ? 0 : Math.PI) + R(-0.6, 0.6), 0.05 + 0.05 * t, [0.2, 0.42, 0.35, 0], k === 1 ? hsl(R(0.84, 0.89), 0.24, R(0.38, 0.54)) : hsl(R(0.69, 0.74), 0.2, R(0.34, 0.5)), [0, 0.3, 1]); } }
  }
  { // low leaves of sorrel and bunchberry seen from above
    const c = new Cell(out, CELL.rosette); c.fill([0.05, 0.08, 0.025]);
    for (let i = 0; i < 44; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.8, x = Math.cos(a) * d, y = Math.sin(a) * d, yaw = r() * 6.28, S = R(0.1, 0.17), z = R(-0.3, 0.3), cc = hsl(R(0.24, 0.29), 0.4, R(0.2, 0.33)), n = i % 3 ? 3 : 5; for (let k = 0; k < n; k++) c.leaf(x, y, z, yaw + (k / n) * 6.28, S, n === 3 ? [0.05, 0.35, 0.52, 0.5, 0.25] : OVATE, cc, [R(-0.3, 0.3), R(-0.3, 0.3), 1]); }
  }
  { // what falls from the trees
    const c = new Cell(out, CELL.debris); c.fill([0.085, 0.058, 0.036]);
    for (let i = 0; i < 120; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.85; c.needle(Math.cos(a) * d, Math.sin(a) * d, R(-0.5, -0.2), r() * 6.28, R(0.06, 0.13), 0.007, hsl(R(0.05, 0.09), 0.45, R(0.2, 0.36)), 0); }
    for (let i = 0; i < 9; i++) { const a = r() * 6.28, d = r() * 0.6, b = r() * 6.28, L = R(0.2, 0.6), x = Math.cos(a) * d, y = Math.sin(a) * d, k = R(0.06, 0.13); c.stem(x, y, x + Math.cos(b) * L * 0.6, y + Math.sin(b) * L * 0.6, 0.014, 0.008, 0, [k, k * 0.82, k * 0.64]); }
    for (let i = 0; i < 7; i++) { const a = r() * 6.28, d = r() * 0.6, x = Math.cos(a) * d, y = Math.sin(a) * d, b = r() * 6.28; for (let k = 0; k < 9; k++) for (const s of [1, -1, 0]) c.leaf(x + Math.cos(b) * k * 0.014, y + Math.sin(b) * k * 0.014, 0.2 + k * 0.01, b + s * 0.9, 0.05 * Math.sin((k + 2) / 11 * 3.1), [0.4, 0.5, 0.3, 0], [0.13, 0.08, 0.045], [R(-0.4, 0.4), R(-0.4, 0.4), 1]); }
    for (let i = 0; i < 8; i++) { const a = r() * 6.28, d = Math.sqrt(r()) * 0.75; c.leaf(Math.cos(a) * d, Math.sin(a) * d, 0.1, r() * 6.28, R(0.14, 0.24), OVATE, hsl(R(0.06, 0.11), 0.45, R(0.22, 0.36)), [R(-0.5, 0.5), R(-0.5, 0.5), 1]); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(out.p, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(out.n, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(out.c, 3));
  return g;
}

export const atlasA = { value: null as THREE.Texture | null }, atlasN = { value: null as THREE.Texture | null }, atlasSize = { value: 2048 };
export function bakeAtlas(gl: THREE.WebGLRenderer, size: number) {
  if (atlasA.value && atlasSize.value === size) return;
  const g = buildAtlas(), scene = new THREE.Scene(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, -1, 1), old = gl.getRenderTarget(), cc = gl.getClearColor(new THREE.Color()), ca = gl.getClearAlpha();
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { uPass: { value: 0 } }, vertexShader: 'attribute vec3 color; varying vec3 vC, vN; void main() { vC = color; vN = normal; gl_Position = vec4(position.xy, -position.z, 1.0); }',
    fragmentShader: 'varying vec3 vC, vN; uniform int uPass; void main() { float bg = step(vC.r, -1e-5); if (uPass == 0) gl_FragColor = vec4(sqrt(abs(vC)), 1.0 - bg); else gl_FragColor = vec4(normalize(vN) * 0.5 + 0.5, 1.0); }' });
  const mesh = new THREE.Mesh(g, m); mesh.frustumCulled = false; scene.add(mesh);
  const out = [0, 1].map((p) => {
    const rt = new THREE.WebGLRenderTarget(size, size, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 4 });
    m.uniforms.uPass.value = p; gl.setRenderTarget(rt); gl.setClearColor(0x808080, 0); gl.clear(); gl.render(scene, cam); frameStats.baked[`atlas${p}`] = rt; return rt.texture;
  });
  gl.setRenderTarget(old); gl.setClearColor(cc, ca); g.dispose(); m.dispose(); atlasA.value?.dispose(); atlasN.value?.dispose();
  atlasA.value = out[0]; atlasN.value = out[1]; atlasSize.value = size;
}

const INST = `
  #ifdef USE_INSTANCING
    mat4 iMat = instanceMatrix;
  #else
    mat4 iMat = mat4(1.0);
  #endif
  vec3 iBase = (modelMatrix * vec4(iMat[3].xyz, 1.0)).xyz; float iS = length(iMat[1].xyz);`;
/** kind 0 card from the atlas, 1 furrowed bark, 2 smooth bark, 3 bare blade. `aMix` carries kind, occlusion and how freely a vertex flutters. */
export interface LeafOpts { lod?: { value: THREE.Vector4 }; alphaCover: boolean; ring?: { value: number }; back?: number }
export function leafMaterial(o: LeafOpts): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.9, side: THREE.DoubleSide, alphaToCoverage: o.alphaCover });
  m.defines = { ...m.defines, SURFACE_AO: '', LEAFY: 'leafK' };
  m.onBeforeCompile = (sh) => {
    attachEnv(sh as never); attachWind(sh as never); surfUniforms(sh as never);
    Object.assign(sh.uniforms, { uAtlasA: atlasA, uAtlasN: atlasN, uAtlasSize: atlasSize, uLod: o.lod ?? { value: new THREE.Vector4(-2, -1, 1e5, 2e5) }, uRing: o.ring ?? { value: 1e6 }, uEyeV: env.uEye });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n${WIND_GLSL} attribute vec3 aMix; varying vec2 vU; varying vec3 vMix; varying float vFade, vFade2, vHgt; varying vec3 vCol, vWP; uniform vec4 uLod; uniform vec3 uEyeV; uniform float uRing;`)
      .replace('#include <begin_vertex>', `vec3 transformed = position; ${INST} vU = uv; vMix = aMix; vHgt = position.y * iS;
        #ifdef USE_INSTANCING_COLOR
          vCol = instanceColor;
        #else
          vCol = vec3(1.0);
        #endif
        float eyeD = distance(iBase.xz, uEyeV.xz); vFade = smoothstep(uLod.x, uLod.y, eyeD); vFade2 = smoothstep(uLod.z, uLod.w, eyeD); transformed *= 1.0 - smoothstep(uRing * 0.72, uRing, eyeD);`)
      .replace('#include <project_vertex>', `vec4 wPos = modelMatrix * iMat * vec4(transformed, 1.0); wPos.xyz += windAt(iBase, transformed * iS, transformed.y * iS, aMix.z); vWP = wPos.xyz; vec4 mvPosition = viewMatrix * wPos; gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n precision highp sampler2DArray; varying vec2 vU; varying vec3 vMix; varying float vFade, vFade2, vHgt; varying vec3 vCol, vWP; uniform sampler2D uAtlasA, uAtlasN; uniform sampler2DArray uSurfA, uSurfN; uniform float uAtlasSize; float leafK = 1.0, surfaceAO = 1.0; vec2 mapN = vec2(0.0);
      float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }`)
      .replace('#include <color_fragment>', `
        vec2 tx = vU * uAtlasSize; vec2 ddx = dFdx(tx), ddy = dFdy(tx), bx = dFdx(vU), by = dFdy(vU); float lod = max(0.0, 0.5 * log2(max(dot(ddx, ddx), dot(ddy, ddy)))), eye = length(vViewPosition), dith = ign(gl_FragCoord.xy);
        vec4 card = textureLod(uAtlasA, vU, max(lod - 1.1, 0.0)); float kind = floor(vMix.x + 0.5), cov = card.a * (1.0 + lod * 0.07), fw = max(fwidth(cov), 1e-3);
        if (dith < vFade2 || dith >= vFade) discard;
        surfaceAO = vMix.y; float rough = 0.78;
        if (kind < 0.5) {
          #ifdef ALPHA_TO_COVERAGE
            diffuseColor.a = clamp((cov - 0.45) / fw + 0.5, 0.0, 1.0); if (diffuseColor.a < 0.02) discard;
          #else
            if (cov < 0.45) discard;
          #endif
          float nearLeaf = smoothstep(0.45, 1.5, eye); if (nearLeaf < 1.0 && dith > nearLeaf) discard;
          diffuseColor.rgb = card.rgb * card.rgb * vCol; mapN = texture2D(uAtlasN, vU).xy * 2.0 - 1.0;
        } else if (kind > 2.5) { diffuseColor.rgb = vCol * mix(vec3(0.3, 0.34, 0.26), vec3(1.15, 1.1, 1.0), vU.y * vU.y); rough = 0.7;
        } else {
          leafK = 0.0; float L = kind > 1.5 ? 6.0 : 5.0; vec4 a = textureGrad(uSurfA, vec3(vU, L), bx, by), b = textureGrad(uSurfN, vec3(vU, L), bx, by); vec3 c = a.rgb * a.rgb * mix(vec3(1.0), vCol, 0.45) * (kind > 1.5 && vMix.x < 2.2 ? vec3(0.5, 0.44, 0.38) : vec3(1.0)); mapN = (b.xy * 2.0 - 1.0) * 1.5; surfaceAO *= b.w; rough = b.z;
          vec4 nz = texture2D(uNoise, vWP.xz * 0.35 + vWP.y * vec2(0.11, 0.07)); float mk = smoothstep(0.5, 0.72, nz.r * 0.7 + nz.g * 0.35 + 0.24 * exp(-vHgt * 0.55) + 0.1 * dot(normalize(vNormal) * mat3(viewMatrix), vec3(0.0, 0.3, -0.9)) - vHgt * 0.012 + 0.03);
          vec4 ms = textureGrad(uSurfA, vec3(vU * 1.7, 1.0), bx * 1.7, by * 1.7); c = mix(c, ms.rgb * ms.rgb * 0.95, mk * 0.85); rough = mix(rough, 1.0, mk); diffuseColor.rgb = c * (1.0 - uWet * 0.38);
        }
        if (leafK > 0.5) { diffuseColor.rgb *= 1.0 - uWet * 0.16; rough = mix(rough, 0.45, uWet * 0.7); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = rough;')
      .replace('#include <normal_fragment_begin>', 'vec3 normal = normalize(vNormal); vec3 nonPerturbedNormal = normal;')
      .replace('#include <normal_fragment_maps>', `{ vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition), c1 = cross(q1, normal), c0 = cross(normal, q0), T = c1 * bx.x + c0 * by.x, B = c1 * bx.y + c0 * by.y; float dt = max(dot(T, T), dot(B, B)), iv = dt == 0.0 ? 0.0 : inversesqrt(dt); normal = normalize(normal + (T * mapN.x + B * mapN.y) * iv * (leafK > 0.5 ? 0.75 : 1.0)); }`);
  };
  m.customProgramCacheKey = () => `leaf-${o.alphaCover}`;
  return m;
}

/** Shadow pass twin of the leaf material: same sway, same holes between the leaves. */
export const leafDepth = once(() => {
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, uniforms: { uAtlasA: atlasA, uRing: { value: 1e6 } },
    vertexShader: `${WIND_GLSL} attribute vec3 aMix; varying vec2 vU; varying float vK; void main() { ${INST} vU = uv; vK = aMix.x; vec4 w = modelMatrix * iMat * vec4(position, 1.0); w.xyz += windAt(iBase, position * iS, position.y * iS, aMix.z); gl_Position = projectionMatrix * viewMatrix * w; }`,
    fragmentShader: `#include <packing>\n uniform sampler2D uAtlasA; varying vec2 vU; varying float vK; void main() { if (vK < 0.5 && texture2D(uAtlasA, vU).a < 0.3) discard; gl_FragColor = packDepthToRGBA(gl_FragCoord.z); }` });
  attachWind(m as never);
  return m;
});
