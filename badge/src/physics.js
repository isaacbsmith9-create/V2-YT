// Collision queries and the vehicle dynamics model.
import * as THREE from 'three';
import { groundY, LIMIT } from './city/layout.js';

/** static world: axis-aligned boxes, circles and oriented parked cars in a uniform grid */
export class World {
  constructor(city) { this.cell = 12; this.grid = new Map(); this.boxes = []; for (const b of city.boxes) this.addBox(b); for (const c of city.circles) this.add({ k: 1, x: c[0], z: c[1], r: c[2], h: c[3] }, c[0] - c[2], c[1] - c[2], c[0] + c[2], c[1] + c[2]); for (const b of [[-999, -999, LIMIT.x0, 999, 9], [LIMIT.x1, -999, 999, 999, 9], [-999, -999, 999, LIMIT.z0, 9], [-999, LIMIT.z1, 999, 999, 9]]) this.boxes.push({ k: 0, x0: b[0], z0: b[1], x1: b[2], z1: b[3], h: 9 }); this.tmp = new Set(); }
  addBox(b) { this.add({ k: 0, x0: b[0], z0: b[1], x1: b[2], z1: b[3], h: b[4] }, b[0], b[1], b[2], b[3]); }
  /** moving bodies are tested separately from the grid */
  addDynamic(o) { (this.dyn ||= []).push(o); return o; }
  addObb(o) { const r = Math.hypot(o.hl, o.hw); this.add(Object.assign(o, { k: 2 }), o.x - r, o.z - r, o.x + r, o.z + r); return o; }
  add(o, x0, z0, x1, z1) { const s = this.cell; for (let i = Math.floor(x0 / s); i <= Math.floor(x1 / s); i++) for (let j = Math.floor(z0 / s); j <= Math.floor(z1 / s); j++) { const k = i * 4096 + j; let a = this.grid.get(k); if (!a) this.grid.set(k, a = []); a.push(o); } }
  query(x, z, r) { const s = this.cell, out = this.tmp; out.clear(); for (let i = Math.floor((x - r) / s); i <= Math.floor((x + r) / s); i++) for (let j = Math.floor((z - r) / s); j <= Math.floor((z + r) / s); j++) { const a = this.grid.get(i * 4096 + j); if (a) for (const o of a) out.add(o); } for (const b of this.boxes) out.add(b); return out; }
  /** push a disc out of everything; returns accumulated normal or null */
  disc(p, r, skip, extra) {
    let hit = null; const push = (nx, nz, d) => { p.x += nx * d; p.z += nz * d; hit = hit || { x: 0, z: 0, d: 0 }; hit.x += nx; hit.z += nz; hit.d = Math.max(hit.d, d); };
    const box = (x0, z0, x1, z1) => { const cx = Math.max(x0, Math.min(p.x, x1)), cz = Math.max(z0, Math.min(p.z, z1)), dx = p.x - cx, dz = p.z - cz, d2 = dx * dx + dz * dz; if (d2 > r * r) return; if (d2 > 1e-8) { const d = Math.sqrt(d2); push(dx / d, dz / d, r - d); } else { const m = [p.x - x0, x1 - p.x, p.z - z0, z1 - p.z], k = m.indexOf(Math.min(...m)); push(k === 0 ? -1 : k === 1 ? 1 : 0, k === 2 ? -1 : k === 3 ? 1 : 0, m[k] + r); } };
    const one = o => { if (o === skip) return; if (o.k === 0) box(o.x0, o.z0, o.x1, o.z1); else if (o.k === 1) { const dx = p.x - o.x, dz = p.z - o.z, d = Math.hypot(dx, dz), R = r + o.r; if (d < R && d > 1e-5) push(dx / d, dz / d, R - d); } else { const c = Math.cos(o.a), s = Math.sin(o.a), rx = p.x - o.x, rz = p.z - o.z, u = rx * c - rz * s, v = rx * s + rz * c, cu = Math.max(-o.hl, Math.min(u, o.hl)), cv = Math.max(-o.hw, Math.min(v, o.hw)); let du = u - cu, dv = v - cv, d = Math.hypot(du, dv); if (d >= r) return; let k; if (d > 1e-5) { du /= d; dv /= d; k = r - d; } else { const m = [o.hl - Math.abs(u), o.hw - Math.abs(v)]; if (m[0] < m[1]) { du = Math.sign(u) || 1; dv = 0; k = m[0] + r; } else { du = 0; dv = Math.sign(v) || 1; k = m[1] + r; } } push(du * c + dv * s, -du * s + dv * c, k); } };
    for (const o of this.query(p.x, p.z, r + .5)) one(o); if (this.dyn) for (const o of this.dyn) one(o); if (extra) for (const o of extra) one(o); return hit;
  }
  /** camera boom: how far a ray from a to b gets before hitting a building */
  ray(ax, ay, az, bx, by, bz) { let t = 1; const dx = bx - ax, dy = by - ay, dz = bz - az, n = Math.max(10, Math.ceil(Math.hypot(dx, dz) / 6)), seen = new Set(); for (let i = 0; i <= n; i++) for (const o of this.query(ax + dx * i / n, az + dz * i / n, .5)) { if (o.k !== 0 || seen.has(o) || o.h < 1.9) continue; seen.add(o); let t0 = 0, t1 = 1, ok = true; for (const [p, d, lo, hi] of [[ax, dx, o.x0 - .3, o.x1 + .3], [az, dz, o.z0 - .3, o.z1 + .3], [ay, dy, -1, o.h + .2]]) { if (Math.abs(d) < 1e-6) { if (p < lo || p > hi) { ok = false; break; } continue; } let a = (lo - p) / d, b = (hi - p) / d; if (a > b) [a, b] = [b, a]; t0 = Math.max(t0, a); t1 = Math.min(t1, b); if (t0 > t1) { ok = false; break; } } if (ok && t0 < t) t = t0; } return t; }
}

const clamp = THREE.MathUtils.clamp, RPM0 = 750, GEAR = [3.9, 2.3, 1.55, 1.15, .86, .68], FINAL = 3.35;
/** four-wheel model: weight transfer, slip-limited tyres, automatic gearbox, sprung body */
export class CarBody {
  constructor(car, spec) { Object.assign(this, { car, spec, x: car.pos.x, z: car.pos.z, yaw: 0, vx: 0, vz: 0, w: 0, steer: 0, rpm: RPM0, gear: 0, shiftT: 0, pitch: 0, roll: 0, pv: 0, rv: 0, hy: 0, hv: 0, thr: 0, brk: 0, hand: 0, rev: false, slip: 0, ax: 0, ay: 0, impact: 0, m: 2100, Iz: 3900, sus: [0, 0, 0, 0], siren: 0 }); this.q = new THREE.Quaternion(); this.e = new THREE.Euler(0, 0, 0, 'YZX'); }
  get speed() { return Math.hypot(this.vx, this.vz); } get fwd() { return this.vx * Math.cos(this.yaw) - this.vz * Math.sin(this.yaw); }
  /** input: throttle/brake 0..1, steer -1..1, handbrake */
  step(dt, inp, world, extra, wet) { const n = Math.max(1, Math.ceil(dt / .0085)); this.impact = 0; for (let i = 0; i < n; i++) this.sub(dt / n, inp, wet); this.collide(world, extra); this.pose(dt); }
  sub(dt, inp, wet) {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw); let u = this.vx * c - this.vz * s, v = this.vx * s + this.vz * c; // u forward, v to the right (+Z at yaw 0)
    const sp = Math.abs(u), a = 1.5, b = 1.5, L = a + b, mu = lerp(1.02, .72, wet), g = 9.81, hgt = .62;
    // steering slows and narrows with speed
    const maxS = lerp(.58, .085, clamp(sp / 42, 0, 1) ** .62), tgt = inp.steer * maxS, rate = (Math.abs(tgt) < Math.abs(this.steer) ? 3.4 : 2.1) * (1 - .45 * clamp(sp / 40, 0, 1)); this.steer += clamp(tgt - this.steer, -rate * dt, rate * dt);
    let thr = inp.thr, brk = inp.brk; if (this.rev) { if (inp.thr > .05 && u > -.6) this.rev = false; else[thr, brk] = [brk, thr]; } else if (brk > .05 && u < .5 && thr < .05) { this.rev = true;[thr, brk] = [brk, 0]; } this.thr += (thr - this.thr) * Math.min(1, dt * 9); this.brk += (brk - this.brk) * Math.min(1, dt * 14); this.hand = inp.hand;
    // driveline
    const ratio = (this.rev ? -3.6 : GEAR[this.gear]) * FINAL, wr = u / this.spec.r, want = Math.abs(wr * ratio) * 9.549, slipR = RPM0 + this.thr * 1900 * Math.exp(-sp * .28); this.rpm += (Math.max(want, slipR) - this.rpm) * Math.min(1, dt * 11); this.shiftT = Math.max(0, this.shiftT - dt);
    if (!this.rev && !this.shiftT) { const up = lerp(2500, 5900, this.thr), dn = lerp(1250, 2700, this.thr); if (this.rpm > up && this.gear < 5 && want > up * .9) { this.gear++; this.shiftT = .32; } else if (want < dn && this.gear > 0) { this.gear--; this.shiftT = .25; } }
    const k = this.rpm / 6200, tq = 505 * (1 - ((k - .58) / .78) ** 2) * (this.rpm > 6300 ? 0 : 1), cut = this.shiftT > .16 ? .25 : 1; let Fx = this.thr * tq * ratio * .86 / this.spec.r * cut; if (this.rev && u < -11) Fx = 0; const coast = -Math.sign(u) * Math.min(sp * 400, 260 + 90 * Math.abs(ratio) * .2) * (1 - this.thr);
    const Nf = this.m * (g * b - this.ax * hgt) / L, Nr = this.m * (g * a + this.ax * hgt) / L; const brF = Math.min(this.brk * 15800, 1e9), dirU = Math.abs(u) < .25 ? u / .25 : Math.sign(u);
    let Ff = Fx * .42 - dirU * brF * .63, Fr = Fx * .58 - dirU * brF * .37 + coast; if (this.hand) Fr = -dirU * Nr * mu * .74;
    // lateral tyre forces with a saturating slip curve
    const uu = Math.max(sp, 1.6), af = Math.atan2(v + this.w * a, uu) - this.steer * (u >= 0 ? 1 : -1), ar = Math.atan2(v - this.w * b, uu), curve = (al, N, B) => -N * mu * Math.sin(1.38 * Math.atan(B * al)); let Yf = curve(af, Nf, 10.8), Yr = curve(ar, Nr, 12.4) * (this.hand ? .46 : 1);
    const lim = (X, Y, N) => { const m = N * mu * 1.03; X = clamp(X, -m, m); const yl = Math.sqrt(Math.max(0, m * m - X * X * .72)); return [X, clamp(Y, -yl, yl)]; };[Ff, Yf] = lim(Ff, Yf, Nf);[Fr, Yr] = lim(Fr, Yr, Nr); this.slip = clamp(Math.max(Math.abs(af) - .11, Math.abs(ar) - .10, 0) * 5 * Math.min(1, sp / 5) + (this.brk > .85 && sp > 6 ? .35 : 0) + (this.hand && sp > 2 ? .7 : 0), 0, 1);
    const cs = Math.cos(this.steer), sn = Math.sin(this.steer), drag = -.52 * u * sp - 15 * u; let ax = (Ff * cs - Yf * sn + Fr + drag) / this.m, ay = (Ff * sn + Yf * cs + Yr) / this.m, al = ((Ff * sn + Yf * cs) * a - Yr * b) / this.Iz; // alpha: +ve turns toward +v
    if (sp < 2) { const f = 1 - Math.exp(-dt * 12 * (1 - sp / 2)); v -= v * f; this.w += (u * Math.tan(this.steer) / L - this.w) * f; }
    if (sp < .35 && thr < .05 && (brk > .05 || this.hand || sp < .12)) { u *= Math.exp(-dt * 14); ax = 0; if (Math.abs(u) < .06) { u = 0; v = 0; ay = 0; this.w = 0; al = 0; } }
    this.ax += (ax - this.ax) * Math.min(1, dt * 10); this.ay += (ay - this.ay) * Math.min(1, dt * 10); u += (ax + v * this.w) * dt; v += (ay - u * this.w) * dt; this.w += al * dt; this.w *= Math.exp(-dt * .35); this.yaw -= this.w * dt; const c2 = Math.cos(this.yaw), s2 = Math.sin(this.yaw); this.vx = u * c2 + v * s2; this.vz = -u * s2 + v * c2; this.x += this.vx * dt; this.z += this.vz * dt;
    for (let i = 0; i < 4; i++) { const lock = (i > 1 && this.hand) || (this.brk > .97 && sp < 1); this.car.spin[i] += (lock ? 0 : wr + (i > 1 && this.thr > .9 && sp < 6 && !this.rev ? 9 * (1 - sp / 6) : 0)) * dt; }
  }
  collide(world, extra) {
    const hl = this.spec.len - .78, P = new THREE.Vector3(); for (let it = 0; it < 2; it++) for (const o of [hl, 0, -hl]) { const c = Math.cos(this.yaw), s = Math.sin(this.yaw), rx = c * o, rz = -s * o; P.set(this.x + rx, 0, this.z + rz); const ox = P.x, oz = P.z, h = world.disc(P, .96, this.obb, extra); if (!h) continue; const dx = P.x - ox, dz = P.z - oz, d = Math.hypot(dx, dz) || 1e-6, nx = dx / d, nz = dz / d; this.x += dx; this.z += dz; const vx = this.vx - this.w * rz, vz = this.vz + this.w * rx, vn = vx * nx + vz * nz; if (vn < 0) { const rn = rx * nz - rz * nx, j = -vn * 1.18 / (1 + rn * rn * this.m / this.Iz); this.vx += nx * j; this.vz += nz * j; this.w += clamp(rn * j * this.m / this.Iz, -3, 3) * .5; const tx = -nz, tz = nx, vt = this.vx * tx + this.vz * tz; this.vx -= tx * vt * .05; this.vz -= tz * vt * .05; this.impact = Math.max(this.impact, -vn); } }
  }
  pose(dt) { // sprung body over four contact patches
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw), { wb, tr } = this.spec, H = []; for (let i = 0; i < 4; i++) { const lx = wb[i < 2 ? 0 : 1], lz = i % 2 ? tr : -tr; let y = 0; for (const o of [-.16, 0, .16]) y += groundY(this.x + c * (lx + o) + s * lz, this.z - s * (lx + o) + c * lz) / 3; H.push(y); } const mean = (H[0] + H[1] + H[2] + H[3]) / 4, pg = ((H[2] + H[3]) - (H[0] + H[1])) / 2 / 3, rg = ((H[1] + H[3]) - (H[0] + H[2])) / 2 / (2 * tr);
    const n = Math.max(1, Math.ceil(dt / .012)), h = dt / n; for (let i = 0; i < n; i++) { this.hv += ((mean - this.hy) * 150 - this.hv * 15) * h; this.hy += this.hv * h; const pt = -pg + this.ax * .0062, rt = rg + this.ay * .0078; this.pv += ((pt - this.pitch) * 95 - this.pv * 10.5) * h; this.pitch += this.pv * h; this.rv += ((rt - this.roll) * 88 - this.rv * 9.5) * h; this.roll += this.rv * h; }
    this.e.set(-this.roll, this.yaw, this.pitch, 'YZX'); this.car.quat.setFromEuler(this.e); this.car.pos.set(this.x, this.hy, this.z); for (let i = 0; i < 4; i++) { const lx = wb[i < 2 ? 0 : 1], lz = i % 2 ? tr : -tr, by = this.hy + lx * this.pitch + lz * this.roll; this.car.susp[i] = clamp(H[i] - by, -.11, .11); } this.car.steer = -this.steer; if (this.obb) { this.obb.x = this.x; this.obb.z = this.z; this.obb.a = this.yaw; }
  }
}
const lerp = (a, b, t) => a + (b - a) * t;
