// Geometry builders and seeded randomness used by the city generator.
import * as THREE from 'three';
export function RNG(a) { const f = () => { a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; f.r = (a, b) => a + (b - a) * f(); f.i = (a, b) => Math.floor(f.r(a, b + 1)); f.pick = l => l[Math.floor(f() * l.length)]; f.chance = p => f() < p; return f; }

/** growing triangle mesh; `ex` adds the window attributes */
export class GB {
  constructor(ex = false) { this.p = []; this.n = []; this.u = []; this.c = []; this.i = []; this.ex = ex; if (ex) { this.w = []; this.rm = []; this.of = []; } this.col = [1, 1, 1, .8, 0, 0]; }
  /** colour (linear), roughness, metalness, glow */
  set(r, g, b, ro = .8, me = 0, em = 0) { this.col = [r, g, b, ro, me, em]; return this; }
  quad(a, b, c, d, n, uv, e) {
    const k = this.p.length / 3, { p, n: N, u, c: C, col, i } = this; p.push(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
    for (let j = 0; j < 4; j++) { N.push(n[0], n[1], n[2]); C.push(col[0], col[1], col[2], col[3], col[4], col[5]); } u.push(...uv); i.push(k, k + 1, k + 2, k, k + 2, k + 3);
    if (this.ex) for (let j = 0; j < 4; j++) { this.w.push(e[0], e[1]); this.rm.push(e[2], e[3], e[4], e[5]); this.of.push(e[6], e[7]); }
  }
  tri(a, b, c, n, uv) { const k = this.p.length / 3; this.p.push(...a, ...b, ...c); for (let j = 0; j < 3; j++) { this.n.push(...n); this.c.push(...this.col); } this.u.push(...uv); this.i.push(k, k + 1, k + 2); }
  /** axis-aligned box, uv in metres. skip: string of faces to omit (t b n s e w) */
  box(x0, y0, z0, x1, y1, z1, skip = '') {
    const q = (a, b, c, d, n, u0, v0, u1, v1) => this.quad(a, b, c, d, n, [u0, v0, u1, v0, u1, v1, u0, v1]);
    if (!skip.includes('s')) q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], x0, y0, x1, y1);
    if (!skip.includes('n')) q([x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0], [0, 0, -1], -x1, y0, -x0, y1);
    if (!skip.includes('e')) q([x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [1, 0, 0], -z1, y0, -z0, y1);
    if (!skip.includes('w')) q([x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0], [-1, 0, 0], z0, y0, z1, y1);
    if (!skip.includes('t')) q([x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0], [0, 1, 0], x0, -z1, x1, -z0);
    if (!skip.includes('b')) q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], x0, z0, x1, z1);
  }
  /** cylinder / cone between two points */
  cyl(a, b, r0, r1 = r0, seg = 8, caps = true) {
    const A = new THREE.Vector3(...a), B = new THREE.Vector3(...b), t = B.clone().sub(A), L = t.length(); t.normalize(); const u = Math.abs(t.y) > .99 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0).cross(t).normalize(), w = t.clone().cross(u), k = this.p.length / 3;
    for (let j = 0; j <= seg; j++) { const q = j / seg * Math.PI * 2, c = Math.cos(q), s = Math.sin(q), n = u.clone().multiplyScalar(c).addScaledVector(w, s); for (const [P, r, v] of [[A, r0, 0], [B, r1, L]]) { this.p.push(P.x + n.x * r, P.y + n.y * r, P.z + n.z * r); this.n.push(n.x, n.y, n.z); this.c.push(...this.col); this.u.push(j / seg * r0 * 6.283, v); } }
    for (let j = 0; j < seg; j++) { const o = k + j * 2; this.i.push(o, o + 2, o + 1, o + 1, o + 2, o + 3); }
    if (caps) for (const [P, r, s] of [[A, r0, -1], [B, r1, 1]]) { if (r < 1e-4) continue; const o = this.p.length / 3; this.p.push(P.x, P.y, P.z); this.n.push(t.x * s, t.y * s, t.z * s); this.c.push(...this.col); this.u.push(0, 0); for (let j = 0; j <= seg; j++) { const q = j / seg * Math.PI * 2, x = u.x * Math.cos(q) + w.x * Math.sin(q), y = u.y * Math.cos(q) + w.y * Math.sin(q), z = u.z * Math.cos(q) + w.z * Math.sin(q); this.p.push(P.x + x * r, P.y + y * r, P.z + z * r); this.n.push(t.x * s, t.y * s, t.z * s); this.c.push(...this.col); this.u.push(x * r, z * r); } for (let j = 0; j < seg; j++) s > 0 ? this.i.push(o, o + 1 + j, o + 2 + j) : this.i.push(o, o + 2 + j, o + 1 + j); }
  }
  /** lathe about Y: profile [[r,y],...] bottom to top */
  lathe(cx, cz, prof, seg = 16) {
    const k = this.p.length / 3, m = prof.length; for (let j = 0; j <= seg; j++) { const q = j / seg * Math.PI * 2, c = Math.cos(q), s = Math.sin(q); for (let e = 0; e < m; e++) { const [r, y] = prof[e], a = prof[Math.max(0, e - 1)], b = prof[Math.min(m - 1, e + 1)]; let nr = b[1] - a[1], ny = a[0] - b[0]; const l = Math.hypot(nr, ny) || 1; nr /= l; ny /= l; this.p.push(cx + c * r, y, cz + s * r); this.n.push(c * nr, ny, s * nr); this.c.push(...this.col); this.u.push(j / seg * 6.283 * Math.max(r, .2), y); } }
    for (let j = 0; j < seg; j++) for (let e = 0; e < m - 1; e++) { const o = k + j * m + e; this.i.push(o, o + 1, o + m, o + 1, o + m + 1, o + m); }
  }
  get empty() { return !this.i.length; }
  geo() {
    const g = new THREE.BufferGeometry(), F = (a, s) => new THREE.BufferAttribute(new Float32Array(a), s); g.setAttribute('position', F(this.p, 3)); g.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.n.map(v => Math.round(v * 127))), 3, true)); g.setAttribute('uv', F(this.u, 2)); const n = this.p.length / 3, c = this.c, co = new Uint8Array(n * 4), su = this.surf ? new Uint8Array(n * 4) : null;
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { co[i * 4 + j] = Math.min(255, Math.max(0, c[i * 6 + j]) ** .5 * 255 + .5); if (su) su[i * 4 + j] = Math.min(255, c[i * 6 + 3 + j] * 255 + .5); }
    g.setAttribute('aTint', new THREE.BufferAttribute(co, 4, true)); if (su) g.setAttribute('aSurf', new THREE.BufferAttribute(su, 4, true));
    if (this.ex) { g.setAttribute('aWin', F(this.w, 2)); g.setAttribute('aRoom', F(this.rm, 4)); g.setAttribute('aOff', F(this.of, 2)); }
    g.setIndex(this.p.length / 3 > 65535 ? new THREE.BufferAttribute(new Uint32Array(this.i), 1) : new THREE.BufferAttribute(new Uint16Array(this.i), 1)); return g;
  }
  mesh(mat, cast = true, recv = true) { const m = new THREE.Mesh(this.geo(), mat); m.castShadow = cast; m.receiveShadow = recv; m.matrixAutoUpdate = false; return m; }
}
/** a wall: local (u along wall, v up, d outward) -> world */
export class Wall {
  constructor(o, d, len) { this.o = o; this.d = d; this.len = len; this.n = [-d[1], 0, d[0]].map(v => v + 0); this.n = [d[1] * -1, 0, d[0]]; }
  P(u, v, o = 0) { return [this.o[0] + this.d[0] * u + this.n[0] * o, v, this.o[1] + this.d[1] * u + this.n[2] * o]; }
  q(g, u0, v0, u1, v1, o = 0, e, uo = 0, vo = 0) { g.quad(this.P(u0, v0, o), this.P(u1, v0, o), this.P(u1, v1, o), this.P(u0, v1, o), this.n, [u0 - uo, v0 - vo, u1 - uo, v0 - vo, u1 - uo, v1 - vo, u0 - uo, v1 - vo], e); }
  /** box standing off the wall from depth d0 to d1 */
  b(g, u0, v0, u1, v1, d0, d1, f = 'ftblr') {
    const { d, n } = this, t = [d[0], 0, d[1]], mt = [-d[0], 0, -d[1]], D = d1 - d0;
    if (f.includes('f')) this.q(g, u0, v0, u1, v1, d1);
    if (f.includes('t')) g.quad(this.P(u0, v1, d1), this.P(u1, v1, d1), this.P(u1, v1, d0), this.P(u0, v1, d0), [0, 1, 0], [u0, 0, u1, 0, u1, D, u0, D]);
    if (f.includes('b')) g.quad(this.P(u0, v0, d0), this.P(u1, v0, d0), this.P(u1, v0, d1), this.P(u0, v0, d1), [0, -1, 0], [u0, 0, u1, 0, u1, D, u0, D]);
    if (f.includes('l')) g.quad(this.P(u0, v0, d0), this.P(u0, v0, d1), this.P(u0, v1, d1), this.P(u0, v1, d0), mt, [0, v0, D, v0, D, v1, 0, v1]);
    if (f.includes('r')) g.quad(this.P(u1, v0, d1), this.P(u1, v0, d0), this.P(u1, v1, d0), this.P(u1, v1, d1), t, [0, v0, D, v0, D, v1, 0, v1]);
  }
  /** the four inward faces of an opening recessed by r */
  reveal(g, u0, v0, u1, v1, r) {
    const { d } = this, t = [d[0], 0, d[1]], mt = [-d[0], 0, -d[1]];
    g.quad(this.P(u0, v0, 0), this.P(u1, v0, 0), this.P(u1, v0, -r), this.P(u0, v0, -r), [0, 1, 0], [u0, 0, u1, 0, u1, r, u0, r]);
    g.quad(this.P(u0, v1, -r), this.P(u1, v1, -r), this.P(u1, v1, 0), this.P(u0, v1, 0), [0, -1, 0], [u0, 0, u1, 0, u1, r, u0, r]);
    g.quad(this.P(u0, v0, 0), this.P(u0, v0, -r), this.P(u0, v1, -r), this.P(u0, v1, 0), t, [0, v0, r, v0, r, v1, 0, v1]);
    g.quad(this.P(u1, v0, -r), this.P(u1, v0, 0), this.P(u1, v1, 0), this.P(u1, v1, -r), mt, [0, v0, r, v0, r, v1, 0, v1]);
  }
}
