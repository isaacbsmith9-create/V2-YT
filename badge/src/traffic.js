// Ambient life: signal-obeying traffic, kerbside parking and pedestrians.
import * as THREE from 'three';
import { V, H, BLOCKS, SQUARE, HQB, CURB, SW, groundY } from './city/layout.js';
import { sigState } from './city/props.js';
import { RNG } from './geo.js';
import { SPECS } from './vehicles.js';
import { CIVILIANS } from './characters.js';

const clamp = THREE.MathUtils.clamp, UP = new THREE.Vector3(0, 1, 0), lerp = (a, b, t) => a + (b - a) * t;
const PAINT = [[.50, .50, .49, .15], [.012, .012, .014, .2], [.16, .165, .17, .7], [.33, .34, .35, .8], [.055, .06, .065, .6], [.20, .012, .012, .35], [.018, .045, .13, .45], [.03, .07, .055, .4], [.24, .21, .16, .5], [.008, .02, .06, .3], [.42, .42, .40, .5], [.10, .028, .012, .4]];
const paint = r => { const p = r.pick(PAINT); return new THREE.Vector4(p[0] * r.r(.85, 1.15), p[1] * r.r(.85, 1.15), p[2] * r.r(.85, 1.15), p[3]); };

export function parkCars(fleet, city, world, q) {
  const r = RNG(515), out = []; for (const s of city.segs) {
    if (s.first || s.last) continue; for (const side of [-1, 1]) for (let t = s.a + 10.2; t < s.b - 9; t += 6.4) {
      const off = side * (s.w - 1.2), x = s.ns ? s.c + off : t, z = s.ns ? t : s.c + off; if (x > 10 && x < 20 && z > -58 && z < 22) continue; if (!r.chance(q.parked ?? .5)) continue; const type = r.pick(['sedan', 'sedan', 'suv', 'suv', 'sedan', 'van']), yaw = (s.ns ? (side > 0 ? Math.PI / 2 : -Math.PI / 2) : (side > 0 ? 0 : Math.PI)) + r.r(-.02, .02), sp = SPECS[type]; const taxi = type === 'sedan' && r.chance(.08);
      const c = fleet.add({ type, pos: new THREE.Vector3(x + r.r(-.15, .15), 0, z + r.r(-.12, .12)), quat: new THREE.Quaternion().setFromAxisAngle(UP, yaw), col: taxi ? new THREE.Vector4(.52, .30, .012, .2) : type === 'van' ? new THREE.Vector4(.48, .48, .46, .15) : paint(r), steer: r.chance(.25) ? r.r(-.3, .3) : 0, taxi }); world.addObb({ x: c.pos.x, z: c.pos.z, a: yaw, hl: sp.len - .05, hw: sp.hw - .03, h: sp.h }); out.push(c);
    }
  }
  for (const [z, a] of [[-46.6, 0], [-39.4, 0], [9.5, 0]]) { const yaw = Math.PI / 2 + a, c = fleet.add({ type: 'police', pos: new THREE.Vector3(17.55, 0, z), quat: new THREE.Quaternion().setFromAxisAngle(UP, yaw), col: new THREE.Vector4(.006, .006, .008, .1), B: [0, 0, 0, 0] }); world.addObb({ x: c.pos.x, z, a: yaw, hl: 2.6, hw: .98, h: 1.8 }); } return out;
}

// ------------------------------------------------------------------ traffic
const key = (i, j) => i * 10 + j, DIR = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // E S W N
class Lane { // straight run between two junctions
  constructor(i, j, d, l) { this.i = i; this.j = j; this.d = d; this.l = l; const [dx, dz] = DIR[d], i2 = i + dx, j2 = j + dz; this.to = [i2, j2]; const ns = dz !== 0, st = ns ? V[i] : H[j], cr = ns ? H : V, w0 = ns ? H[j].w : V[i].w, w1 = ns ? H[j2].w : V[i2].w; this.big = st.w > 7; const off = this.big ? (l ? 4.95 : 1.65) : 1.7, rx = -dz, rz = dx, a = (ns ? H[j].z : V[i].x), b = (ns ? H[j2].z : V[i2].x), s = ns ? dz : dx; const p = t => ns ? [V[i].x + rx * off, t] : [t, H[j].z + rz * off]; this.A = p(a + s * (w0 + 5.5)); this.B = p(b - s * (w1 + 6.6)); this.dx = dx; this.dz = dz; this.len = Math.abs(this.A[0] - this.B[0]) + Math.abs(this.A[1] - this.B[1]); this.ew = !ns; }
  at(s, o) { o.x = this.A[0] + this.dx * s; o.z = this.A[1] + this.dz * s; o.a = Math.atan2(-this.dz, this.dx); return o; }
}
class Turn { constructor(a, b, kind) { this.kind = kind; this.P = [a.B, null, null, b.A]; const k = Math.hypot(b.A[0] - a.B[0], b.A[1] - a.B[1]) * (kind === 0 ? .33 : kind > 0 ? .50 : .56); this.P[1] = [a.B[0] + a.dx * k, a.B[1] + a.dz * k]; this.P[2] = [b.A[0] - b.dx * k, b.A[1] - b.dz * k]; this.T = [0]; let p = this.raw(0), L = 0; for (let i = 1; i <= 16; i++) { const q = this.raw(i / 16); L += Math.hypot(q[0] - p[0], q[1] - p[1]); this.T.push(L); p = q; } this.len = L; }
  raw(t) { const u = 1 - t, [a, b, c, d] = this.P, f = k => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k]; return [f(0), f(1)]; }
  at(s, o) { s = clamp(s, 0, this.len); let i = 0; while (i < 15 && this.T[i + 1] < s) i++; const t = (i + (s - this.T[i]) / (this.T[i + 1] - this.T[i] || 1)) / 16, p = this.raw(t), q = this.raw(Math.min(1, t + .02)), r = this.raw(Math.max(0, t - .02)); o.x = p[0]; o.z = p[1]; o.a = Math.atan2(-(q[1] - r[1]), q[0] - r[0]); return o; } }

export class Traffic {
  constructor(fleet, n) {
    this.fleet = fleet; this.cars = []; this.lanes = []; this.out = new Map(); for (let i = 0; i < 5; i++) for (let j = 0; j < 4; j++) for (let d = 0; d < 4; d++) { const [dx, dz] = DIR[d], a = i + dx, b = j + dz; if (a < 0 || b < 0 || a > 4 || b > 3) continue; const big = (dz ? V[i] : H[j]).w > 7; for (let l = 0; l < (big ? 2 : 1); l++) { const L = new Lane(i, j, d, l); this.lanes.push(L); const k = key(i, j) * 10 + d; (this.out.get(k) || this.out.set(k, []).get(k)).push(L); } }
    const r = this.r = RNG(8080); this.used = new Set(); for (let k = 0; k < n; k++) this.spawn(); this.p = {}; this.p2 = {}; this.place(); }
  get obbs() { return this._o ||= this.cars.map(c => c.obb); }
  setCount(n) { while (this.cars.length < n) this.spawn(true); while (this.cars.length > n) { const o = this.cars.pop(), k = this.fleet.cars.indexOf(o.car); if (k >= 0) this.fleet.cars.splice(k, 1); } this._o = null; }
  spawn(clear) { const { r, fleet, used } = this; let L, s; for (let t = 0; t < 40; t++) { L = r.pick(this.lanes); s = r.r(6, L.len - 12); L.at(s, this.p ||= {}); if (clear) { if (this.cars.every(c => Math.hypot(c.obb.x - this.p.x, c.obb.z - this.p.z) > 14)) break; continue; } const id = this.lanes.indexOf(L) + ':' + Math.floor(s / 14); if (!used.has(id)) { used.add(id); break; } } const taxi = r.chance(.2), type = taxi ? 'sedan' : r.pick(['sedan', 'sedan', 'suv', 'suv', 'van']); const c = fleet.add({ type, taxi, col: taxi ? new THREE.Vector4(.52, .30, .012, .2) : type === 'van' ? new THREE.Vector4(.50, .50, .48, .15) : paint(r) }); const sp = SPECS[type]; const o = { car: c, sp, path: L, s, v: 7, a: 0, off: 0, next: null, turn: null, v0: r.r(10.5, 13), obb: { k: 2, x: 0, z: 0, a: 0, hl: sp.len - .05, hw: sp.hw - .02, h: sp.h, car: c }, stuck: 0, hold: 0, wob: r() * 9, steer: 0, hz: 0 }; this.plan(o); this.cars.push(o); this._o = null; }
  plan(o) { const L = o.path, [i, j] = L.to, opts = []; for (const t of [0, 1, -1]) { const d = (L.d + t + 4) % 4, ls = this.out.get(key(i, j) * 10 + d); if (!ls) continue; if (L.big) { if (t === 1 && L.l === 0 || t === -1 && L.l === 1) continue; } for (const n of ls) { if (t === 0 && n.big && L.big && n.l !== L.l) continue; if (t === 1 && n.l === 0 && n.big) continue; if (t === -1 && n.l === 1) continue; opts.push([n, t, t === 0 ? 2.2 : 1]); } } if (!opts.length) { const ls = [0, 1, -1].map(t => [t, this.out.get(key(i, j) * 10 + (L.d + t + 4) % 4)]).filter(x => x[1]); const [t, l] = this.r.pick(ls); opts.push([l[0], t, 1]); } let w = opts.reduce((s, x) => s + x[2], 0) * this.r(), k = 0; while ((w -= opts[k][2]) > 0 && k < opts.length - 1) k++; o.next = opts[k][0]; o.kind = opts[k][1]; o.turn = new Turn(L, o.next, o.kind); }
  ahead(o, d, out) { let p = o.path, s = o.s + d; if (s > p.len) { s -= p.len; if (p instanceof Lane) { p = o.turn; if (s > p.len) { s -= p.len; p = o.next; } } else p = o.next; } p.at(Math.min(s, p.len), out); out.x += Math.sin(out.a) * o.off; out.z += Math.cos(out.a) * o.off; return out; }
  update(dt, hero, people, siren) {
    const p = this.p; for (const o of this.cars) {
      const lane = o.path instanceof Lane; let gap = 999, lead = 0; const hl = o.sp.len; o.hz = Math.max(0, o.hz - dt);
      // look along the planned path for anything in the way
      for (let d = hl + 1; d < hl + 8 + o.v * 2.4; d += 2.1) { this.ahead(o, d, p); let hit = false; for (const c of this.cars) { if (c === o) continue; const dx = c.obb.x - p.x, dz = c.obb.z - p.z; if (dx * dx + dz * dz > 20) continue; const ca = Math.cos(c.obb.a), sa = Math.sin(c.obb.a), u = Math.abs(dx * ca - dz * sa), v = Math.abs(dx * sa + dz * ca); if (u < c.obb.hl + .5 && v < c.obb.hw + .75) { const same = Math.cos(c.obb.a - o.obb.a) > .3; if (!same && o.hold > 6) continue; hit = true; lead = Math.max(0, c.v * Math.cos(c.obb.a - o.obb.a)); } } if (hero && !hit) { const dx = hero.x - p.x, dz = hero.z - p.z; if (dx * dx + dz * dz < 30) { const ca = Math.cos(hero.yaw), sa = Math.sin(hero.yaw), u = Math.abs(dx * ca - dz * sa), v = Math.abs(dx * sa + dz * ca); if (u < 2.9 && v < 1.75) { hit = true; lead = Math.max(0, hero.speed * Math.cos(hero.yaw - o.obb.a)); } } } if (!hit && d < hl + 14) for (const q of people) { const dx = q.x - p.x, dz = q.z - p.z; if (dx * dx + dz * dz < 2.1) { hit = true; lead = 0; break; } } if (hit) { gap = Math.max(.3, d - hl - 1.2); break; } }
      let v0 = o.v0 * (lane ? 1 : o.kind === 0 ? .95 : o.kind > 0 ? .40 : .55); if (lane) { const left = o.path.len - o.s - hl + .9; if (o.kind !== 0) v0 = Math.min(v0, Math.sqrt(Math.max(0, left) * 3.2 + 22)); const [i, j] = o.path.to, st = sigState(i, j, o.path.ew); let stop = st === 0 || (st === 1 && left > o.v * o.v / 6.5);
        if (!stop && left < 9 && left > -.5) { // box must be clear, left turns give way
          for (const c of this.cars) if (c !== o && c.path === o.next && c.s < c.sp.len * 2 + 3 && c.v < 2) stop = true; if (o.kind === -1) for (const c of this.cars) { if (c === o) continue; const L = c.path; if (L instanceof Lane && L.to[0] === i && L.to[1] === j && (L.d + 2) % 4 === o.path.d && c.kind !== -1 && L.len - c.s < 9 + c.v * 2.6 && c.v > .8) stop = true; if (L instanceof Turn && c.from && c.from.to[0] === i && c.from.to[1] === j && (c.from.d + 2) % 4 === o.path.d && c.kind !== -1) stop = true; } if (o.hold > 14) stop = st === 0; }
        if (stop && left > -1.2) { const g = Math.max(.25, left); if (g < gap) { gap = g; lead = 0; } } }
      // give way to the siren: ease right and crawl
      let want = 0; if (siren && hero) { const dx = hero.x - o.obb.x, dz = hero.z - o.obb.z, d = Math.hypot(dx, dz), ca = Math.cos(o.obb.a), sa = Math.sin(o.obb.a), f = dx * ca - dz * sa; if (d < 55 && f < 8 && lane) { want = .95; v0 = Math.min(v0, 3.0); } } o.off += clamp(want - o.off, -dt * .8, dt * .8) * Math.min(1, o.v / 2);
      if (o.hz > 0) v0 = .01; const ss = 2.4 + o.v * 1.25 + o.v * (o.v - lead) / 5.2, acc = 1.9 * (1 - (o.v / Math.max(.1, v0)) ** 4 - (Math.max(0, ss) / gap) ** 2); o.a = lerp(o.a, clamp(acc, -7.5, 2), Math.min(1, dt * 8)); o.v = Math.max(0, o.v + o.a * dt); if (gap < .6 && o.v < .6) o.v = 0; o.hold = o.v < .25 ? o.hold + dt : 0; o.s += o.v * dt;
      if (o.s >= o.path.len) { o.s -= o.path.len; if (o.path instanceof Lane) { o.from = o.path; o.path = o.turn; } else { o.path = o.next; this.plan(o); } }
    } this.place(dt);
  }
  place(dt = .016) { const p = this.p, q = this.p2; for (const o of this.cars) { const c = o.car, hb = o.sp.wb[0]; this.ahead(o, hb, p); const fx = p.x, fz = p.z; this.ahead(o, 0, q); const dx = fx - q.x, dz = fz - q.z, yaw = Math.atan2(-dz, dx); let st = Math.atan2(Math.sin(p.a - yaw), Math.cos(p.a - yaw)) * 1.7; o.steer = lerp(o.steer, st, Math.min(1, dt * 8)); const x = fx - Math.cos(yaw) * hb, z = fz + Math.sin(yaw) * hb; o.obb.x = x; o.obb.z = z; o.obb.a = yaw; c.pos.set(x, 0, z); const pitch = clamp(o.a * .006, -.03, .015), roll = clamp(o.v * o.steer * .01, -.03, .03); c.quat.setFromEuler(E.set(-roll, yaw, pitch, 'YZX')); c.steer = o.steer; for (let i = 0; i < 4; i++) { c.spin[i] += o.v / o.sp.r * dt; c.susp[i] = -(o.sp.wb[i < 2 ? 0 : 1] * pitch); }
      const night = this.lights ? 1 : 0, bl = (this.t % .8) < .42 ? 1 : 0, L = o.path instanceof Lane, sig = o.kind && (!L || o.path.len - o.s < 38); c.A[0] = night; c.A[1] = o.a < -.5 || o.v < .1 ? 1 : 0; c.A[2] = (sig && o.kind === -1) || o.hz > 0 ? bl : 0; c.A[3] = (sig && o.kind === 1) || o.hz > 0 ? bl : 0; } }
}
const E = new THREE.Euler();

// ------------------------------------------------------------------ pedestrians
export class Crowd {
  constructor(cast, n, names) {
    this.cast = cast; this.names = names; this.walkers = 0; this.peds = []; this.r = RNG(321); const inner = BLOCKS.filter(b => b.inner), hot = this.hot = [SQUARE, SQUARE, HQB, ...inner.filter(b => Math.abs(b.c - 2.5) < 1 || b.r === 2)]; this.setCount(n); this.posts(n); }
  setCount(n) { while (this.walkers < n) this.walker(this.walkers++); while (this.walkers > n) { const k = this.peds.findLastIndex(p => p.mode === 'walk'); this.peds[k].a.show(false); this.peds[k].a.root.removeFromParent(); this.peds.splice(k, 1); this.walkers--; } }
  walker(i) { const { cast, names, hot, r } = this; { const name = names[i % names.length], a = cast.actor(name, { scale: r.r(.96, 1.04) }), b = r.pick(hot), p = { a, b, dir: r.chance(.5) ? 1 : -1, off: b === SQUARE ? r.r(5.2, 6.6) : r.r(2.15, 3.6), v: r.r(1.1, 1.5), k: 0, x: 0, z: 0, yaw: 0, flee: 0, wait: 0, mode: 'walk', acc: r() * .1, cv: 0 }; a.walkClip = a.fem ? 'fwalk' : r.pick(['walk', 'walk2']); const R = this.ring(p); p.k = r.i(0, 3); const A = R[p.k], B2 = R[(p.k + 1) % 4], t = r.r(.1, .9); p.x = lerp(A[0], B2[0], t); p.z = lerp(A[1], B2[1], t); if (p.dir > 0) p.k = (p.k + 1) % 4; this.peds.push(p); } }
  posts(n) { const { cast, names } = this;
    // people with somewhere to be
    const st = (name, x, z, yaw, clip, y = CURB) => { if (!cast.src[name]) name = names[0]; const a = cast.actor(name); this.peds.push({ a, x, z, yaw, mode: 'still', clip, y, acc: 0, flee: 0 }); }; const nm = k => names[k % names.length];
    st('officer', 39.4, -22.5, -Math.PI / 2 - .3, 'look'); if (n > 9) { st(nm(3), -24.4, 11.9, 1.9, 'fidle'); st(nm(1), -23.2, 11.6, -1.3, 'phone'); st(nm(5), -66, -18.95, 0, 'sit', .0); st(nm(2), -22, -13.85, Math.PI, 'sit', .0); st(nm(4), 2.5 - 3.9, .6, Math.PI / 2, 'phone'); }
  }
  ring(p) { const b = p.b, o = p.off; return [[b.x0 + o, b.z0 + o], [b.x1 - o, b.z0 + o], [b.x1 - o, b.z1 - o], [b.x0 + o, b.z1 - o]]; } // NW NE SE SW
  update(dt, camera, car, carSpeed) {
    const cam = camera.position, dir = camera.getWorldDirection(this._d ||= new THREE.Vector3());
    for (const p of this.peds) {
      const d2 = (p.x - cam.x) ** 2 + (p.z - cam.z) ** 2, vis = d2 < 120 * 120 && (d2 < 400 || (p.x - cam.x) * dir.x + (p.z - cam.z) * dir.z > 0); p.a.show(vis); p.acc += dt; const every = d2 < 900 ? 0 : d2 < 3600 ? .033 : .066;
      if (p.mode === 'still') { if (vis && p.acc > every) { p.a.blend({ [p.clip]: 1 }, 1, 50); p.a.mixer.update(p.acc); p.a.pos.set(p.x, p.y, p.z); p.a.root.rotation.y = p.yaw; p.acc = 0; } else if (!vis) p.acc = 0; continue; }
      const R = this.ring(p); let tx, tz, v = p.v; if (p.cross) { tx = p.cross[0]; tz = p.cross[1]; if (p.waitSig) { const [i, j, ew] = p.waitSig, c = sigState(i, j, ew); if (c === 2) { p.waitSig = null; } else v = 0; } else v = p.v * 1.15; } else { tx = R[p.k][0]; tz = R[p.k][1]; }
      let dx = tx - p.x, dz = tz - p.z, d = Math.hypot(dx, dz); if (v && d < .5) { if (p.cross) { p.b = p.nb; p.cross = null; p.k = p.nk; } else this.corner(p); d = 1; }
      // jump clear of a fast-approaching car
      if (car && carSpeed > 2.5) { const cx = p.x - car.x, cz = p.z - car.z, cd = Math.hypot(cx, cz); if (cd < 4 + carSpeed * .7) { const f = (cx * car.vx + cz * car.vz) / carSpeed, s = (cx * -car.vz + cz * car.vx) / carSpeed; if (f > -1 && Math.abs(s) < 2.2) { const k = s >= 0 ? 1 : -1; p.fx = -car.vz / carSpeed * k; p.fz = car.vx / carSpeed * k; p.flee = .7; } } } else if (car) { const cx = p.x - car.x, cz = p.z - car.z, cd = Math.hypot(cx, cz); if (cd < 2.2 && cd > .01) { p.x += cx / cd * dt * 1.5; p.z += cz / cd * dt * 1.5; } }
      if (p.flee > 0) { p.flee -= dt; dx = p.fx; dz = p.fz; d = 1; v = 4.2; } p.cv = lerp(p.cv, v, 1 - Math.exp(-dt * 5)); if (p.cv < .04) p.cv = 0; if (d > .01 && p.cv) { const ya = Math.atan2(dx, dz); p.yaw += Math.atan2(Math.sin(ya - p.yaw), Math.cos(ya - p.yaw)) * (1 - Math.exp(-dt * 6)); } p.x += Math.sin(p.yaw) * p.cv * dt; p.z += Math.cos(p.yaw) * p.cv * dt;
      if (vis && p.acc > every) { p.a.locomote(p.cv, p.acc); const gy = groundY(p.x, p.z); p.y = p.y === undefined ? gy : lerp(p.y, gy, 1 - Math.exp(-p.acc * 12)); p.a.pos.set(p.x, p.y, p.z); p.a.root.rotation.y = p.yaw; p.acc = 0; } else if (!vis) p.acc = 0;
    }
  }
  corner(p) { // at a corner: carry on round the block or take the crossing
    const r = this.r, k = p.k, b = p.b, nx = (k + (p.dir > 0 ? 1 : 3)) % 4; if (r.chance(.45)) { const ew = r.chance(.5), sx = k === 1 || k === 2 ? 1 : -1, sz = k >= 2 ? 1 : -1, nb = BLOCKS.find(q => q.c === b.c + (ew ? sx : 0) && q.r === b.r + (ew ? 0 : sz)); if (nb && nb.inner) { p.nb = nb; const o2 = nb === SQUARE ? r.r(5.2, 6.6) : r.r(2.15, 3.6), i = k === 1 || k === 2 ? b.c : b.c - 1, j = k >= 2 ? b.r : b.r - 1; const nk = ew ? [1, 0, 3, 2][k] : [3, 2, 1, 0][k]; const q = { b: nb, off: o2 }, T = this.ring(q)[nk]; // the painted crossing sits 1.1-4.1 m inside the kerb line
          const cw = ew ? { x: null, z: (sz > 0 ? b.z1 - 2.6 : b.z0 + 2.6) } : { x: (sx > 0 ? b.x1 - 2.6 : b.x0 + 2.6), z: null }; p.off = o2; p.nk = nk; if (ew) { p.cross = [sx > 0 ? nb.x0 + 2.6 : nb.x1 - 2.6, cw.z]; } else p.cross = [cw.x, sz > 0 ? nb.z0 + 2.6 : nb.z1 - 2.6]; p.waitSig = [i, j, ew]; return; } } if (r.chance(.12)) { p.dir *= -1; } p.k = (p.k + (p.dir > 0 ? 1 : 3)) % 4; }
}
