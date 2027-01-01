// Level construction kit: walls, doors, windows, batched props, colliders, light circuits, navigation and interaction points.
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { rbox, cyl, sphere, torus, lathe, tube, cushion, drape } from './geo.js';
import { surf, plain, glass, glow, paint, image } from './materials.js';
import { glb, hdr, texReady } from '../core/assets.js';
import { ProbeAtlas, loadGI } from './gi.js';
import { clamp, damp, lerp, RNG, hash } from '../core/util.js';
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _s = new THREE.Vector3(), _p = new THREE.Vector3(), _e = new THREE.Euler();
const mat = m => typeof m === 'string' ? (m[0] === '#' ? plain(m) : surf(m)) : m;

/** Local-space builder: everything added is placed relative to one origin and heading. */
class At {
  constructor(L, x, y, z, ry) { this.L = L; this.m = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, 0)), new THREE.Vector3(1, 1, 1)); this.x = x; this.y = y; this.z = z; this.ry = ry; }
  w(x, y, z) { return new THREE.Vector3(x, y, z).applyMatrix4(this.m); }
  geo(m, g, x = 0, y = 0, z = 0, o = {}) { _e.set(o.rx || 0, o.ry || 0, o.rz || 0); _m.compose(_p.set(x, y, z), _q.setFromEuler(_e), typeof o.s === 'number' ? _s.setScalar(o.s) : o.s ? _s.set(...o.s) : _s.set(1, 1, 1)); this.L.push(mat(m), g, new THREE.Matrix4().multiplyMatrices(this.m, _m), o); return this; }
  box(m, w, h, d, x = 0, y = 0, z = 0, o = {}) { return this.geo(m, rbox(w, h, d, o.r ?? .006), x, y, z, o); }
  cyl(m, r, h, x = 0, y = 0, z = 0, o = {}) { return this.geo(m, cyl(r, o.r1 ?? r, h, o.seg || 20, o.open), x, y, z, o); }
  ball(m, r, x, y, z, o = {}) { return this.geo(m, sphere(r), x, y, z, o); }
  ring(m, r, t, x, y, z, o = {}) { return this.geo(m, torus(r, t, 8, 24, o.arc), x, y, z, o); }
  lathe(m, pts, x = 0, y = 0, z = 0, o = {}) { return this.geo(m, lathe(pts), x, y, z, o); }
  tube(m, pts, r, o = {}) { return this.geo(m, tube(pts, r, o.seg), 0, 0, 0, o); }
  soft(m, w, h, d, x = 0, y = 0, z = 0, o = {}) { return this.geo(m, cushion(w, h, d, o.puff), x, y, z, o); }
  drape(m, w, h, x, y, z, o = {}) { return this.geo(m, drape(w, h, o.folds, o.depth), x, y, z, o); }
  card(m, w, h, x, y, z, o = {}) { return this.geo(m, new THREE.PlaneGeometry(w, h), x, y, z, o); }
  solid(w, d, h, x = 0, z = 0, y = 0) { const p = this.w(x, y, z); return this.L.solid(p.x, p.z, w, d, p.y, p.y + h, this.ry); }
  /** wooden/metal legs in a rectangle */
  legs(m, w, d, h, t = .04, o = {}) { for (const a of [-1, 1]) for (const b of [-1, 1]) o.round ? this.cyl(m, t / 2, h, a * (w / 2 - t), 0, b * (d / 2 - t), { r1: t / 2 * 1.25 }) : this.box(m, t, h, t, a * (w / 2 - t / 2), 0, b * (d / 2 - t / 2)); return this; }
}

const WARM = new THREE.Color('#fff0df'), lumi = c => c.r * .3 + c.g * .59 + c.b * .11;
/** Overcast city night: dark zenith, sodium glow on the horizon, broken cloud. */
let nsky; function nightSky() {
  if (nsky) return nsky; const W = 512, Hh = 256, d = new Uint16Array(W * Hh * 4), F = THREE.DataUtils.toHalfFloat, h = (x, y) => { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }, vn = (x, y, w) => { const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, a = f * f * (3 - 2 * f), b = g * g * (3 - 2 * g), m = q => ((q % w) + w) % w; return lerp(lerp(h(m(i), j), h(m(i + 1), j), a), lerp(h(m(i), j + 1), h(m(i + 1), j + 1), a), b); };
  for (let y = 0; y < Hh; y++) for (let x = 0; x < W; x++) { const e = 1 - y / (Hh / 2), i = (y * W + x) * 4, u = x / W, c = e > 0 ? clamp(vn(u * 10, e * 7, 10) * .5 + vn(u * 24, e * 16, 24) * .3 + vn(u * 60, e * 40, 60) * .2 - .32) * 1.5 : 0, g = Math.exp(-Math.abs(e) * 5.5); let r, v, b; if (e < 0) { r = .012; v = .012; b = .014; } else { r = .006 + g * .085 + c * (.02 + g * .05); v = .010 + g * .06 + c * (.02 + g * .035); b = .024 + g * .052 + c * (.028 + g * .02); } d[i] = F(r); d[i + 1] = F(v); d[i + 2] = F(b); d[i + 3] = F(1); }
  nsky = new THREE.DataTexture(d, W, Hh, THREE.RGBAFormat, THREE.HalfFloatType); nsky.flipY = true; nsky.minFilter = nsky.magFilter = THREE.LinearFilter; nsky.wrapS = THREE.RepeatWrapping; nsky.needsUpdate = true; return nsky;
}
export class Level {
  constructor(eng, name, seed = 1) {
    this.eng = eng; this.name = name; this.scene = new THREE.Scene(); this.rng = new RNG(hash(name + seed)); this.batches = new Map(); this.props = new Map(); this.solids = []; this.doors = []; this.fixtures = []; this.points = []; this.spots = {}; this.rooms = []; this.tick = []; this.circuits = { main: 1 }; this.dyn = new THREE.Group(); this.scene.add(this.dyn); this.floors = []; this.indoor = true; this.step = 'concrete'; this.glows = []; this.beds = []; this.emit = [];
    this.gi = new ProbeAtlas(); this.gi.visible = false; this.scene.add(this.gi); this.h = 2.7; this.chars = new Set(); this.zones = [];
  }
  at(x, y, z, ry = 0) { return new At(this, x, y, z, ry); }
  push(m, g, mx, o = {}) { const k = m.uuid + (o.noShadow ? 'n' : ''); if (!this.batches.has(k)) this.batches.set(k, { m, cast: !o.noShadow && !m.transparent, list: [] }); let q = g; if (!q.index) { const n = q.attributes.position.count; q = q.clone(); q.setIndex([...Array(n).keys()]); } this.batches.get(k).list.push([q, mx]); if (m.userData.base && !this.glows.some(w => w.m === m)) this.glows.push({ m, c: o.circuit || 'main' }); }
  solid(x, z, w, d, y0 = 0, y1 = 2.5, ry = 0, o = {}) { const s = { x, z, hx: w / 2, hz: d / 2, c: Math.cos(ry), s: Math.sin(ry), y0, y1, on: true, ...o }; this.solids.push(s); return s; }

  /* ---- shell ---- */
  floor(x0, z0, x1, z1, m, y = 0) { const g = rbox(x1 - x0, .1, z1 - z0, 0); this.push(mat(m), g, new THREE.Matrix4().makeTranslation((x0 + x1) / 2, y - .1, (z0 + z1) / 2), { noShadow: true }); this.floors.push({ x0, z0, x1, z1, y }); }
  ceil(x0, z0, x1, z1, m, h = this.h) { this.push(mat(m), rbox(x1 - x0, .1, z1 - z0, 0), new THREE.Matrix4().makeTranslation((x0 + x1) / 2, h, (z0 + z1) / 2), {}); }
  /** One enclosed room: registers probes, reflection capture, name and sound bed. */
  room(name, x0, z0, x1, z1, o = {}) {
    const h = o.h || this.h, sp = o.sp || 1.15, n = [clamp(Math.round((x1 - x0) / sp), 2, 14), o.ny || (h > 3.6 ? 4 : 3), clamp(Math.round((z1 - z0) / sp), 2, 14)];
    const r = { name, min: [x0, 0, z0], max: [x1, h, z1], n, cap: o.cap || [(x0 + x1) / 2, Math.min(1.7, h * .6), (z0 + z1) / 2], label: o.label || name, step: o.step || this.step, bed: o.bed, private: o.private, env: null }; this.rooms.push(r); return r;
  }
  roomAt(x, z) { for (const r of this.rooms) if (x >= r.min[0] - .05 && x <= r.max[0] + .05 && z >= r.min[2] - .05 && z <= r.max[2] + .05) return r; return null; }
  /** Wall from a to b (axis aligned) with openings [{at,w,h,y,kind,...}] measured from a. m = material for both faces or [left,right]. */
  wall(x0, z0, x1, z1, m, o = {}) {
    const h = o.h || this.h, t = o.t || .14, len = Math.hypot(x1 - x0, z1 - z0), ry = -Math.atan2(z1 - z0, x1 - x0), B = this.at(x0, o.y || 0, z0, ry), ms = Array.isArray(m) ? m : [m, m], op = (o.open || []).slice().sort((a, b) => a.at - b.at), base = o.base === undefined ? '#e6e3dc' : o.base;
    const seg = (a, b, y0, y1) => { if (b - a < .005 || y1 - y0 < .005) return; const w = b - a; for (const [i, s] of [[0, 1], [1, -1]]) B.box(ms[i], w, y1 - y0, t / 2, a + w / 2, y0, s * t / 4, { r: 0 }); };
    const skirt = (a, b) => { if (!base || b - a < .03) return; for (const s of [1, -1]) if (!(o.baseSide && o.baseSide !== s)) B.box(typeof base === 'string' ? plain(base, { rough: .5 }) : base, b - a, .09, .014, (a + b) / 2, 0, s * (t / 2 + .006), { r: .004 }); };
    let x = 0;
    for (const p of op) { const a = p.at - p.w / 2, b = p.at + p.w / 2, y0 = p.y || 0, y1 = y0 + p.h; seg(x, a, 0, h); skirt(x, a); this.solidAlong(B, x, a, t, 0, h); seg(a, b, 0, y0); if (y0) { skirt(a, b); } if (y0 > .05) this.solidAlong(B, a, b, t, 0, y0); seg(a, b, y1, h); if (p.kind !== 'arch') this[p.kind](B, p, t); else this.trim(B, p, t, p.trim); x = b; }
    seg(x, len, 0, h); skirt(x, len); this.solidAlong(B, x, len, t, 0, h); return this;
  }
  solidAlong(B, a, b, t, y0, y1) { if (b - a > .01) { const s = B.solid(b - a, t, y1 - y0, (a + b) / 2, 0, y0); s.wall = true; } }
  trim(B, p, t, c = '#dfdbd2') { if (c === null) return; const M = mat(c), d = t + .03, f = .07; B.box(M, f, p.h + f, d, p.at - p.w / 2 - f / 2 + .01, p.y || 0, 0); B.box(M, f, p.h + f, d, p.at + p.w / 2 + f / 2 - .01, p.y || 0, 0); B.box(M, p.w, f, d, p.at, (p.y || 0) + p.h - .005, 0); if (p.y) B.box(M, p.w + f * 2, .035, d + .05, p.at, p.y - .03, 0); }
  window(B, p, t) {
    const fr = mat(p.frame || '#e9e7e1'), y = p.y, w = p.w, h = p.h; this.trim(B, p, t, p.frame || '#dfdbd2'); const nx = p.nx || 2, ny = p.ny || 1;
    for (let i = 0; i <= nx; i++) B.box(fr, .045, h, .05, p.at - w / 2 + w * i / nx, y, 0); for (let i = 0; i <= ny; i++) B.box(fr, w, .045, .05, p.at, y + h * i / ny - .02, 0); B.card(glass({ opacity: .1 }), w, h, p.at, y + h / 2, 0, { noShadow: true });
    const s = B.solid(w, .1, h, p.at, 0, y); s.glass = true; if (y < .6) s.y0 = 0;
    const out = p.out || 1, c = B.w(p.at, y + h / 2, out * (t / 2 + .25)); this.openings ??= []; this.openings.push({ p: c, w, h, n: B.w(p.at, y + h / 2, out).sub(B.w(p.at, y + h / 2, 0)).normalize(), ry: B.ry, out });
    if (p.blinds) { const bl = plain('#cfcabd', { rough: .7, side: THREE.DoubleSide }); const n = Math.floor(h / .05); for (let i = 0; i < n * (p.blinds === true ? 1 : p.blinds); i++) B.box(bl, w - .02, .003, .045, p.at, y + h - .03 - i * .05, -out * (t / 2 - .02), { rx: .55 * out, r: 0 }); B.box(bl, w, .04, .05, p.at, y + h - .03, -out * (t / 2 - .02)); }
    if (p.curtain) { const cm = mat(p.curtain), gap = p.closed ? 0 : .3; for (const k of [-1, 1]) B.drape(cm, w * (p.closed ? .58 : .34), h + .35, p.at + k * w * (p.closed ? .27 : .5), y - .2, -out * (t / 2 + .07), { folds: p.closed ? 7 : 5 }); B.cyl('#3a332c', .012, w * 1.5, p.at - w * .75, y + h + .15, -out * (t / 2 + .08), { rz: -Math.PI / 2 }); }
    if (p.boards) for (let i = 0; i < 4; i++) B.box('paintwood', w * 1.15, .14, .025, p.at, y + .05 + i * h / 4, -out * (t / 2 + .02), { rz: (this.rng.next() - .5) * .12 });
  }
  /** Hinged door in a wall opening. p: {id,locked,to,label,style,swing} */
  door(B, p, t) {
    this.trim(B, p, t, p.trim); const g = new THREE.Group(), hinge = B.w(p.at - p.w / 2 * (p.flip ? -1 : 1), 0, 0), st = p.style || 'wood', w = p.w - .03, h = p.h - .02, k = p.flip ? -1 : 1, add = (m, geo, x, y, z, rx = 0, rz = 0) => { const q = new THREE.Mesh(geo, mat(m)); q.position.set(x * k, y, z); q.rotation.set(rx, 0, rz); q.castShadow = q.receiveShadow = true; g.add(q); return q; };
    const sk = { wood: plain('#6f4f35', { rough: .45 }), white: plain('#d9d6cd', { rough: .5 }), steel: 'metal', glass: glass({ opacity: .22 }), dark: plain('#2c2723', { rough: .4 }), grey: plain('#6d7479', { rough: .55 }), red: plain('#6b2a24', { rough: .5 }), green: plain('#33453c', { rough: .5 }), blue: plain('#2f4054', { rough: .5 }) }[st], dm = mat(p.skin || sk), D = .042;
    if (st === 'glass') { for (const [a, b, c, d] of [[.05, h, .025, 0], [.05, h, w - .025, 0]]) add('#2b2e31', rbox(a, b, D), c, d, 0); add('#2b2e31', rbox(w, .12, D), w / 2, 0, 0); add('#2b2e31', rbox(w, .07, D), w / 2, h - .07, 0); add(dm, rbox(w - .1, h - .19, .01, 0), w / 2, .12, 0).castShadow = false; }
    else { add(dm, rbox(w, h, D, .004), w / 2, .01, 0); if (st === 'wood' || st === 'white' || st === 'red' || st === 'green' || st === 'blue' || st === 'dark') for (const s of [1, -1]) for (const [y, hh] of [[.2, .62], [.98, .9]]) { add(dm, rbox(w - .26, hh, .012, .006), w / 2, y, s * (D / 2 + .002)); } if (st === 'steel' || st === 'grey') { add('#3c4145', rbox(w - .1, .25, .004, 0), w / 2, .05, D / 2 + .002); if (p.pane) { add('#111417', rbox(.16, .62, .05, .002), w * .78, 1.25, 0); add(glass({ opacity: .25 }), rbox(.12, .58, .055, 0), w * .78, 1.27, 0); } } if (p.num) { const tx = paint(128, 64, (c, a, b) => { c.fillStyle = '#c9a86a'; c.fillRect(0, 0, a, b); c.fillStyle = '#1c1814'; c.font = '600 44px Georgia'; c.textAlign = 'center'; c.fillText(p.num, a / 2, 48); }); const q = add(image(tx, { rough: .35 }), new THREE.PlaneGeometry(.16, .08), w / 2, 1.62, (p.numSide || 1) * (D / 2 + .012)); if (p.numSide === -1) q.rotation.y = Math.PI; } }
    const kn = plain('#b9a77f', { rough: .25, metal: 1 }); for (const s of [1, -1]) { add(st === 'glass' ? 'brushed' : kn, cyl(.027, .027, .01, 16), w - .07, 1.0, s * (D / 2), s * Math.PI / 2); if (st === 'glass') add('brushed', cyl(.012, .012, .5, 10), w - .07, .85, s * (D / 2 + .04)); else { add(kn, cyl(.009, .009, .045, 10), w - .07, 1.0, s * D / 2, s * Math.PI / 2); add(kn, rbox(.12, .018, .016, .005), w - .11, .992, s * (D / 2 + .046)); } }
    g.position.copy(hinge); g.rotation.y = B.ry; this.dyn.add(g);
    const col = B.solid(p.w, .08, p.h, p.at, 0); col.door = true; const d = { ...p, g, col, base: B.ry, open: 0, want: 0, k, pos: B.w(p.at, 1, 0), n: B.w(p.at, 1, 1).sub(B.w(p.at, 1, 0)), locked: !!p.locked, level: this }; col.owner = d; this.doors.push(d); d.point = this.point({ p: d.pos, r: 1.7, kind: 'door', door: d, label: () => d.to ? (d.label || 'Leave') : d.locked ? 'Locked' : d.want ? 'Close door' : 'Open door', icon: 'door' });
    if (d.startOpen) { d.want = d.open = 1; col.on = false; g.rotation.y = B.ry + 1.45 * k; } return d;
  }
  swing(d, open = !d.want, by = null) { if (d.want === (open ? 1 : 0)) return; d.want = open ? 1 : 0; if (open) { const s = by ? Math.sign(d.n.x * (by.x - d.pos.x) + d.n.z * (by.z - d.pos.z)) || 1 : 1; d.side = s; } d.col.on = false; this.onSound?.(d.style === 'steel' || d.style === 'grey' ? (open ? 'latch' : 'door_metal') : open ? 'door_open' : 'door_close', d.pos); this.shadowDirty = 1; }

  /* ---- props ---- */
  /** Scanned furniture model (see tools/props.mjs). */
  prop(id, x, z, ry = 0, o = {}) { if (!this.props.has(id)) this.props.set(id, []); this.props.get(id).push({ x, z, y: o.y || 0, ry, s: o.s || 1, solid: o.solid !== false, pad: o.pad || 0 }); }
  point(o) { const q = { r: 1.6, on: true, ...o, p: Array.isArray(o.p) ? new THREE.Vector3(...o.p) : o.p }; this.points.push(q); return q; }
  /** Somewhere things can be hidden or found. The case decides what, if anything, is there. */
  hide(id, label, x, y, z, o = {}) { (this.hides ??= {})[id] = { id, label, p: new THREE.Vector3(x, y, z), room: o.room, ...o }; }
  /** Pair of points (stairs, lifts) that move a person between disconnected parts of the level. */
  link(id, a, b, la, lb) { for (const [f, t, l] of [[a, b, la], [b, a, lb]]) this.point({ id, kind: 'link', p: [f.x, 1.1, f.z], r: 1.7, label: l, icon: 'stairs', to: t, from: f }); (this.links ??= []).push({ a, b }); }
  spot(name, x, z, yaw = 0, o = {}) { this.spots[name] = { x, z, yaw, name, ...o }; }
  /** Add a light source to a circuit. kind: panel | bulb | lamp | down | window | sun */
  light(o) { const f = { kind: 'down', color: '#ffe3c2', power: 30, angle: 1.05, range: 7, circuit: 'main', on: true, pen: .8, dir: [0, -1, 0], flick: 0, k: 1, ...o }; f.p = new THREE.Vector3(...o.p); f.d = new THREE.Vector3(...f.dir).normalize(); f.c = new THREE.Color(f.color); if (!o.pure && f.c.r > f.c.b * 1.25) { const k = f.c.clone(); f.c.lerp(WARM, .5).multiplyScalar(lumi(k) / lumi(f.c)); } if (f.circuit === 'hold') f.power *= 1.45; f.room = this.roomAt(f.p.x, f.p.z); f.id = this.fixtures.length; this.fixtures.push(f); return f; }
  get layerPower() { return this.circuits; }

  /* ---- assembly ---- */
  async finish({ gi = null, sky = null, skyPower = 1 } = {}) {
    for (const [id, list] of this.props) { const g = await glb(id); g.scene.updateMatrixWorld(true); const box = new THREE.Box3().setFromObject(g.scene), sz = box.getSize(new THREE.Vector3()), ct = box.getCenter(new THREE.Vector3());
      g.scene.traverse(o => { if (!o.isMesh) return; const im = new THREE.InstancedMesh(o.geometry, o.material, list.length); list.forEach((t, i) => { im.setMatrixAt(i, new THREE.Matrix4().compose(new THREE.Vector3(t.x, t.y - box.min.y * t.s, t.z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, t.ry, 0)), new THREE.Vector3(t.s, t.s, t.s)).multiply(new THREE.Matrix4().makeTranslation(-ct.x, 0, -ct.z)).multiply(o.matrixWorld)); }); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; im.userData.bake = true; this.scene.add(im); });
      for (const t of list) if (t.solid) this.solid(t.x, t.z, sz.x * t.s * .94 + t.pad, sz.z * t.s * .94 + t.pad, t.y, t.y + sz.y * t.s, t.ry); }
    for (const { m, cast, list } of this.batches.values()) { const keep = ['position', 'normal', 'uv'], gs = list.map(([g, mx]) => { const c = new THREE.BufferGeometry(); for (const a of keep) c.setAttribute(a, g.attributes[a].clone()); c.setIndex(g.index.clone()); c.applyMatrix4(mx); return c; }); const mg = mergeGeometries(gs); if (!mg) { console.warn('merge failed', m.name); continue; } mg.computeBoundingSphere(); const q = new THREE.Mesh(mg, m); q.castShadow = cast; q.receiveShadow = true; if (m.transparent) q.renderOrder = 2; this.scene.add(q); }
    this.batches.clear(); if (sky) { const t = sky === 'procedural' ? nightSky() : await hdr(sky); t.mapping = THREE.EquirectangularReflectionMapping; this.sky = t; this.scene.background = t; this.scene.backgroundIntensity = skyPower; this.skyPower = skyPower; }
    await texReady(); this.makePool(); this.nav = new Nav(this); this.scene.updateMatrixWorld(true);
    if (this.indoor) { let ok = false; if (gi) try { const g = await loadGI(gi); this.gi.from(g.rooms, g.sh); this.gi.visible = ok = true; } catch (e) { console.warn(e.message); } if (!ok) this.scene.add(this.flat = new THREE.HemisphereLight('#cfd8e6', '#6b6258', 1.1)); }
    else { this.scene.environment = this.sky; this.scene.environmentIntensity = this.envPower ?? 1; this.sun.shadow.autoUpdate = false; }
    return this;
  }
  makePool() {
    const q = this.eng.q, r = this.eng.renderer, size = Math.min(1024, q.shadow); this.pool = [];
    for (let i = 0; i < q.lights; i++) { const l = new THREE.SpotLight('#fff', 0, 8, 1, .8, 2); l.castShadow = true; l.shadow.mapSize.set(i < q.shadowLights ? size : size / 2, i < q.shadowLights ? size : size / 2); l.shadow.camera.near = .12; l.shadow.camera.far = 12; l.shadow.bias = -.0006; l.shadow.normalBias = .02; l.shadow.radius = 3; l.shadow.autoUpdate = false; l.shadow.needsUpdate = true; this.scene.add(l, l.target); this.pool.push({ l, f: null, k: 0, age: 0 }); }
    this.key = new THREE.SpotLight('#ffe9d2', 0, 6, .55, 1, 2); this.key.shadow.autoUpdate = false; this.scene.add(this.key, this.key.target);   // conversation key light, normally off
    if (this.sunDef) { const s = this.sunDef, l = this.sun = new THREE.DirectionalLight(s.color, s.power); l.position.copy(s.dir).multiplyScalar(40); l.castShadow = true; const b = new THREE.Box3(); for (const r of this.rooms) b.expandByPoint(new THREE.Vector3(...r.min)).expandByPoint(new THREE.Vector3(...r.max)); if (b.isEmpty()) b.set(new THREE.Vector3(-34, 0, -34), new THREE.Vector3(34, 26, 34)); const c = b.getCenter(new THREE.Vector3()); l.target.position.copy(c); l.position.copy(s.dir).multiplyScalar(60).add(c); l.updateMatrixWorld(); l.target.updateMatrixWorld(); l.shadow.camera.position.copy(l.position); l.shadow.camera.lookAt(c); l.shadow.camera.updateMatrixWorld(); const v = l.shadow.camera.matrixWorldInverse.copy(l.shadow.camera.matrixWorld).invert(), e = new THREE.Box3(), p = new THREE.Vector3(); for (let i = 0; i < 8; i++) e.expandByPoint(p.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z).applyMatrix4(v)); Object.assign(l.shadow.camera, { left: e.min.x - 1, right: e.max.x + 1, top: e.max.y + 1, bottom: e.min.y - 1, near: 1, far: 190 }); l.shadow.camera.updateProjectionMatrix(); l.shadow.mapSize.set(Math.min(4096, q.shadow * 2), Math.min(4096, q.shadow * 2)); l.shadow.bias = -.0004; l.shadow.normalBias = .04; this.scene.add(l, l.target); }
  }
  put(s, f) { s.f = f; const l = s.l; l.position.copy(f.p); l.target.position.copy(f.p).add(f.d); l.angle = Math.min(1.45, f.angle); l.penumbra = f.pen; l.distance = f.range; l.color.copy(f.c); l.shadow.camera.far = f.range; l.shadow.needsUpdate = true; l.updateMatrixWorld(); l.target.updateMatrixWorld(); }
  captureEnv(r) { const R = this.eng.renderer, rt = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), c = new THREE.CubeCamera(.1, 120, rt); c.position.fromArray(r.cap); const hid = []; for (const k of this.chars) { hid.push([k.root, k.root.visible]); k.root.visible = false; } const e = this.scene.environment; this.scene.environment = this.indoor ? null : this.sky; c.update(R, this.scene); this.scene.environment = e; for (const [o, v] of hid) o.visible = v; this.pmrem ??= new THREE.PMREMGenerator(R); const t = this.pmrem.fromCubemap(rt.texture); rt.dispose(); r.env?.dispose?.(); r.env = t; return t; }
  setCircuit(c, v) { this.circuits[c] = v; this.envDirty = true; for (const g of this.glows) if (g.c === c) g.m.emissiveIntensity = g.m.userData.base * v; const tot = this.fixtures.reduce((a, f) => a + f.power, 0) || 1, lit = this.fixtures.reduce((a, f) => a + f.power * (this.circuits[f.circuit] ?? 1), 0); this.giGoal = lerp(.06, 1, lit / tot); }
  refreshEnv() { for (const r of this.rooms) { r.env?.dispose?.(); r.env = null; } this.room = null; }

  /* ---- frame ---- */
  update(dt, cam, focus = cam.position) {
    this.time = (this.time || 0) + dt;
    for (const d of this.doors) if (Math.abs(d.open - d.want) > .002) { d.open = damp(d.open, d.want, d.want ? 5 : 8, dt); if (Math.abs(d.open - d.want) <= .002) { d.open = d.want; } d.g.rotation.y = d.base + d.open * 1.45 * (d.side || 1) * d.k; d.col.on = !d.want && d.open < .2; this.shadowDirty = 1; }
    for (const d of this.doors) if (d.auto > 0 && d.want && (d.auto -= dt) <= 0) this.swing(d, false);
    for (const f of this.tick) f(dt, this.time);
    if (this.indoor && this.gi.visible) { this.gi.intensity = damp(this.gi.intensity, (this.giGoal ?? 1) * (this.giBase ?? 1), 9, dt); const r = this.roomAt(cam.position.x, cam.position.z); if (r && (r !== this.room || this.envDirty && this.time - (this.envT || 0) > .6)) { if (this.envDirty) { for (const q of this.rooms) { q.env?.dispose?.(); q.env = null; } this.envDirty = false; } this.envT = this.time; if (!r.env) this.captureEnv(r); this.room = r; this.scene.environment = r.env.texture; this.gi.setRoom(r); } }
    if (!this.indoor && this.sun) { const q = this.sunC ??= new THREE.Vector3(1e6, 0, 0), dx = Math.abs(focus.x - q.x), dz = Math.abs(focus.z - q.z); if (dx > 6 || dz > 6) { q.set(Math.round(focus.x / 4) * 4, 0, Math.round(focus.z / 4) * 4); this.sun.target.position.copy(q); this.sun.position.copy(this.sunDef.dir).multiplyScalar(90).add(q); this.sun.updateMatrixWorld(); this.sun.target.updateMatrixWorld(); } if ((this.frame & 1) === 0) this.sun.shadow.needsUpdate = true; const r = this.area ??= { cap: [1e6, 1.8, 0] }; if (this.pool[0].f && Math.hypot(focus.x - r.cap[0], focus.z - r.cap[2]) > 26) { const o = r.env; r.env = null; r.cap = [focus.x, 2.2, focus.z]; this.captureEnv(r); this.scene.environment = r.env.texture; o?.dispose?.(); } }
    this.pickT = (this.pickT || 0) - dt; if (this.pickT <= 0) { this.pickT = .2; this.pick(focus); }
    const dirty = this.shadowDirty; this.shadowDirty = 0; let i = 0;
    for (const s of this.pool) { const f = s.f; if (!f) { s.l.intensity = 0; continue; } let w = f.on ? (this.circuits[f.circuit] ?? 1) * f.k : 0; if (f.flick) w *= f.flick > .99 ? 1 : (Math.sin(this.time * 41 + f.id) * Math.sin(this.time * 17.3 + f.id * 3) > 1 - f.flick * .9 ? .12 : 1); s.k = damp(s.k, s.drop ? 0 : 1, 9, dt); s.l.intensity = f.power * w * s.k * f.fade; if (dirty || i < this.eng.q.shadowLights && (this.frame & 1) === (i & 1)) s.l.shadow.needsUpdate = true; if (s.drop && s.k < .03) { s.k = 0; this.put(s, s.drop); s.drop = null; } i++; }
    this.frame = (this.frame || 0) + 1;
  }
  pick(p) {
    const room = this.roomAt(p.x, p.z), list = this.fixtures.filter(f => f.on && (this.circuits[f.circuit] ?? 1) > .01).map(f => ({ f, d: f.p.distanceTo(p) * (f.room === room ? .7 : 1) / (.6 + .4 * Math.min(2, f.power / 30)) })).sort((a, b) => a.d - b.d), N = this.pool.length, cut = list[N]?.d ?? 1e3;
    const want = list.slice(0, N); for (const w of want) w.f.fade = clamp((cut - w.d) / 1.4 + .05); const have = new Set(this.pool.map(s => s.f)), need = want.filter(w => !have.has(w.f) && !this.pool.some(s => s.drop === w.f)).map(w => w.f), keep = new Set(want.map(w => w.f));
    for (const s of this.pool) if (!need.length) break; else if (!s.f) { this.put(s, need.shift()); s.k = 0; } else if (!keep.has(s.f) && !s.drop) s.drop = need.shift();
    // characters cast moving shadows from the nearest lights
    this.pool.sort((a, b) => (a.f ? a.f.p.distanceToSquared(p) : 1e9) - (b.f ? b.f.p.distanceToSquared(p) : 1e9));
  }

  /* ---- collision ---- */
  push2(p, r, y = 0, h = 1.6) {
    for (let k = 0; k < 3; k++) { let hit = false; for (const s of this.solids) { if (!s.on || s.y1 < y + .28 || s.y0 > y + h) continue; const dx = p.x - s.x, dz = p.z - s.z, lx = dx * s.c - dz * s.s, lz = dx * s.s + dz * s.c, cx = clamp(lx, -s.hx, s.hx), cz = clamp(lz, -s.hz, s.hz); let ex = lx - cx, ez = lz - cz; const d = Math.hypot(ex, ez); if (d >= r) continue; let nx, nz, m; if (d > 1e-5) { nx = ex / d; nz = ez / d; m = r - d; } else { const ax = s.hx - Math.abs(lx), az = s.hz - Math.abs(lz); if (ax < az) { nx = Math.sign(lx) || 1; nz = 0; m = ax + r; } else { nx = 0; nz = Math.sign(lz) || 1; m = az + r; } } p.x += (nx * s.c + nz * s.s) * m; p.z += (-nx * s.s + nz * s.c) * m; hit = true; } if (!hit) break; } return p;
  }
  /** distance along a ray before something solid (glass optionally ignored); returns max if clear */
  ray(o, d, max, { glass = false, pad = 0, skip = null } = {}) {
    let t = max; for (const s of this.solids) { if (!s.on || s === skip || (glass && s.glass)) continue; const dx = o.x - s.x, dz = o.z - s.z, ox = dx * s.c - dz * s.s, oz = dx * s.s + dz * s.c, vx = d.x * s.c - d.z * s.s, vz = d.x * s.s + d.z * s.c; let a = 0, b = t; const ax = (q, v, h) => { if (Math.abs(v) < 1e-7) { if (Math.abs(q) > h) a = 1e9; return; } let p = (-h - q) / v, r = (h - q) / v; if (p > r) [p, r] = [r, p]; a = Math.max(a, p); b = Math.min(b, r); }; ax(ox, vx, s.hx + pad); ax(oz, vz, s.hz + pad); ax(o.y - (s.y0 + s.y1) / 2, d.y, (s.y1 - s.y0) / 2 + pad); if (a < b && a < t) t = a; } if (d.y < 0) { const f = (.02 - o.y) / d.y; if (f < t && this.indoor) t = f; } if (this.indoor && d.y > 0) { const r = this.roomAt(o.x, o.z), c = ((r ? r.max[1] : this.h) - .05 - o.y) / d.y; if (c < t) t = Math.max(0, c); } return t;
  }
  sees(a, b) { const d = _p.copy(b).sub(a).clone(), l = d.length(); d.divideScalar(l); return this.ray(a, d, l, { glass: true }) >= l - .12; }
  add(ch) { this.chars.add(ch); this.scene.add(ch.root); ch.level = this; }
  remove(ch) { this.chars.delete(ch); ch.root.removeFromParent(); }
  dispose() { this.scene.traverse(o => { if (o.isMesh && !o.isSkinnedMesh) { o.geometry?.dispose?.(); o.dispose?.(); } if (o.isLight) o.dispose?.(); }); for (const r of this.rooms) r.env?.dispose?.(); this.gi.texture?.dispose(); this.pmrem?.dispose(); this.scene.clear(); }
}

/** Grid path-finding over the finished colliders. */
export class Nav {
  constructor(L, cell = L.indoor ? .2 : .5) {
    const F = L.floors.length ? L.floors : [{ x0: -5, z0: -5, x1: 5, z1: 5 }]; this.c = cell; this.x0 = Math.min(...F.map(f => f.x0)); this.z0 = Math.min(...F.map(f => f.z0)); this.w = Math.ceil((Math.max(...F.map(f => f.x1)) - this.x0) / cell); this.d = Math.ceil((Math.max(...F.map(f => f.z1)) - this.z0) / cell); this.L = L; this.g = new Uint8Array(this.w * this.d).fill(1); this.build(F);
  }
  build(F) {
    const { c, w, d, g, x0, z0, L } = this; for (const f of F) for (let j = Math.max(0, Math.floor((f.z0 - z0) / c)); j < Math.min(d, (f.z1 - z0) / c); j++) for (let i = Math.max(0, Math.floor((f.x0 - x0) / c)); i < Math.min(w, (f.x1 - x0) / c); i++) g[j * w + i] = 0;
    for (const s of L.solids) { if (s.door || s.y0 > 1.6 || s.y1 < .25) continue; const R = Math.hypot(s.hx, s.hz) + .3; for (let j = Math.max(0, Math.floor((s.z - R - z0) / c)); j < Math.min(d, (s.z + R - z0) / c); j++) for (let i = Math.max(0, Math.floor((s.x - R - x0) / c)); i < Math.min(w, (s.x + R - x0) / c); i++) { const dx = x0 + (i + .5) * c - s.x, dz = z0 + (j + .5) * c - s.z, lx = Math.abs(dx * s.c - dz * s.s), lz = Math.abs(dx * s.s + dz * s.c); if (Math.hypot(Math.max(0, lx - s.hx), Math.max(0, lz - s.hz)) < .24) g[j * w + i] = 1; } }
  }
  /** Connected areas, so a seat boxed in by furniture still resolves to the side people can walk to. */
  areas() { const { w, d, g } = this, A = this.a = new Int32Array(w * d); let n = 0; const st = []; for (let i = 0; i < w * d; i++) { if (g[i] || A[i]) continue; n++; A[i] = n; st.push(i); while (st.length) { const c = st.pop(), x = c % w; for (const k of [x > 0 ? c - 1 : -1, x < w - 1 ? c + 1 : -1, c - w, c + w]) if (k >= 0 && k < w * d && !g[k] && !A[k]) { A[k] = n; st.push(k); } } } this.sz = new Int32Array(n + 1); for (let i = 0; i < w * d; i++) this.sz[A[i]]++; }
  cell(x, z, area = 0, R = 9) { if (!this.a) this.areas(); const i = clamp(Math.floor((x - this.x0) / this.c), 0, this.w - 1), j = clamp(Math.floor((z - this.z0) / this.c), 0, this.d - 1), ok = k => !this.g[k] && (area ? this.a[k] === area : this.sz[this.a[k]] > 30); if (ok(j * this.w + i)) return j * this.w + i; for (let r = 1; r < R; r++) { let best = -1, bd = 1e9; for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) { if (Math.max(Math.abs(a), Math.abs(b)) !== r) continue; const I = i + a, J = j + b; if (I >= 0 && J >= 0 && I < this.w && J < this.d && ok(J * this.w + I) && a * a + b * b < bd) { bd = a * a + b * b; best = J * this.w + I; } } if (best >= 0) return best; } return -1; }
  path(ax, az, bx, bz) {
    const s = this.cell(ax, az), e = s < 0 ? -1 : this.cell(bx, bz, this.a[s], 6); if (s < 0 || e < 0) return null; const { w, d, g } = this, N = w * d, G = new Float64Array(N).fill(1e9), C = new Uint8Array(N), P = new Int32Array(N).fill(-1), ex = e % w, ez = (e / w) | 0, heap = [[0, s]], H = i => Math.hypot(i % w - ex, ((i / w) | 0) - ez); G[s] = 0;
    const up = v => { heap.push(v); let i = heap.length - 1; while (i) { const q = (i - 1) >> 1; if (heap[q][0] <= heap[i][0]) break; [heap[q], heap[i]] = [heap[i], heap[q]]; i = q; } }, pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let i = 0; for (;;) { let m = i; const a = i * 2 + 1; if (a < heap.length && heap[a][0] < heap[m][0]) m = a; if (a + 1 < heap.length && heap[a + 1][0] < heap[m][0]) m = a + 1; if (m === i) break; [heap[m], heap[i]] = [heap[i], heap[m]]; i = m; } } return t; };
    let it = 0; while (heap.length && it++ < 400000) { const [, c] = pop(); if (c === e) break; if (C[c]) continue; C[c] = 1; const x = c % w, z = (c / w) | 0; for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) { if (!a && !b) continue; const X = x + a, Z = z + b; if (X < 0 || Z < 0 || X >= w || Z >= d) continue; const n = Z * w + X; if (g[n] || (a && b && (g[z * w + X] || g[Z * w + x]))) continue; const k = G[c] + (a && b ? 1.414 : 1); if (k < G[n]) { G[n] = k; P[n] = c; up([k + H(n), n]); } } }
    if (P[e] < 0 && s !== e) return null; const out = []; for (let c = e; c >= 0; c = P[c]) out.push([this.x0 + (c % w + .5) * this.c, this.z0 + (((c / w) | 0) + .5) * this.c]); out.reverse();
    const r = [out[0]]; let i = 0; while (i < out.length - 1) { let j = out.length - 1; while (j > i + 1 && !this.clear(out[i], out[j])) j--; r.push(out[j]); i = j; } return r;
  }
  clear(a, b) { const n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / (this.c * .6)); for (let i = 1; i < n; i++) { const x = lerp(a[0], b[0], i / n), z = lerp(a[1], b[1], i / n), I = Math.floor((x - this.x0) / this.c), J = Math.floor((z - this.z0) / this.c); if (this.g[J * this.w + I]) return false; } return true; }
}
export { surf, plain, glass, glow, paint, image, THREE };
