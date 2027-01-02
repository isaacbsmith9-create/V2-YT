// The officer: on-foot movement, entering and driving the cruiser, and the camera rig.
import * as THREE from 'three';
import { groundY, CURB } from './city/layout.js';
import { CarBody } from './physics.js';

const clamp = THREE.MathUtils.clamp, lerp = (a, b, t) => a + (b - a) * t, V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), wrap = a => Math.atan2(Math.sin(a), Math.cos(a)), damp = (a, b, k, dt) => lerp(a, b, 1 - Math.exp(-k * dt)), smooth = t => t * t * (3 - 2 * t);
const SEAT = V3(-.07, .235, -.38), EYE = V3(.02, 1.475, -.36), DOOR = V3(.15, 0, -1.62), WHEEL = V3(.54, 1.14, -.38), TILT = 24 * Math.PI / 180;

/** two-bone arm IK, world space */
const _a = V3(), _b = V3(), _c = V3(), _d = V3(), _t = V3(), _q = new THREE.Quaternion(), _q2 = new THREE.Quaternion(), _m = new THREE.Matrix4();
function aim(bone, child, target) { bone.updateWorldMatrix(true, false); child.updateWorldMatrix(true, false); _a.setFromMatrixPosition(bone.matrixWorld); _b.setFromMatrixPosition(child.matrixWorld).sub(_a).normalize(); _c.copy(target).sub(_a).normalize(); _q.setFromUnitVectors(_b, _c); bone.getWorldQuaternion(_q2); _q2.premultiply(_q); bone.parent.getWorldQuaternion(_q).invert(); bone.quaternion.copy(_q.multiply(_q2)); }
function armIK(up, fore, hand, target, pole) { up.updateWorldMatrix(true, true); const A = V3().setFromMatrixPosition(up.matrixWorld), B = V3().setFromMatrixPosition(fore.matrixWorld), C = V3().setFromMatrixPosition(hand.matrixWorld), l1 = A.distanceTo(B), l2 = B.distanceTo(C), D = target.clone().sub(A), d = clamp(D.length(), .05, l1 + l2 - .005); D.normalize(); const x = (l1 * l1 - l2 * l2 + d * d) / (2 * d), h = Math.sqrt(Math.max(0, l1 * l1 - x * x)), P = pole.clone().sub(A); P.addScaledVector(D, -P.dot(D)).normalize(); const E = A.clone().addScaledVector(D, x).addScaledVector(P, h); aim(up, fore, E); aim(fore, hand, target); }

export class Player {
  constructor(cast, car, spec, world) {
    this.a = cast.actor('officer'); this.world = world; this.car = car; this.body = new CarBody(car, spec); this.body.obb = world.addDynamic({ k: 2, x: 0, z: 0, a: 0, hl: 2.5, hw: .97, h: 1.8, hero: 1 }); this.p = V3(); this.yaw = 0; this.v = 0; this.mode = 'foot'; this.t = 0; this.y = CURB; this.step = 0; this.onStep = null; this.doorT = 0; this.vel = V3();
    const b = n => this.a.bone('Bip01_' + n); this.arm = { L: [b('L_UpperArm'), b('L_Forearm'), b('L_Hand')], R: [b('R_UpperArm'), b('R_Forearm'), b('R_Hand')] }; this.head = b('Head'); this.neck = b('Neck'); this.spine = b('Spine1');
    this.parkedStatic = true;
  }
  spawn(x, z, yaw, cx, cz, cyaw) { this.p.set(x, groundY(x, z), z); this.y = this.p.y; this.yaw = yaw; this.v = 0; const b = this.body; Object.assign(b, { x: cx, z: cz, yaw: cyaw, vx: 0, vz: 0, w: 0, steer: 0, hy: 0, gear: 0, rev: false, rpm: 750, thr: 0, brk: 0, roll: 0, pitch: 0 }); b.pose(.5); this.mode = 'foot'; this.car.door = 0; this.sync(0); }
  get pos() { return this.mode === 'foot' ? this.p : this.car.pos; }
  local(v, out = V3()) { return out.copy(v).applyQuaternion(this.car.quat).add(this.car.pos); }
  nearCar() { if (this.mode !== 'foot' || this.body.speed > 1) return false; const l = this.toLocal(this.p, _t); return Math.hypot(Math.max(0, Math.abs(l.x) - 2.6), Math.max(0, Math.abs(l.z) - 1)) < 2.3; }
  toLocal(v, out) { return out.copy(v).sub(this.car.pos).applyQuaternion(_q.copy(this.car.quat).invert()); }
  /** walk round the bodywork to the driver's door */
  plan() { const l = this.toLocal(this.p, V3()), P = [this.p.clone()], c = (x, z) => P.push(this.local(V3(x, 0, z))); if (l.z > -1.0) { const e = l.x > 0 ? 3.05 : -3.05; if (l.z > 1.0) c(e, 1.35); c(e, -1.5); } P.push(this.local(DOOR)); this.path = P; this.len = [0]; for (let i = 1; i < P.length; i++) this.len.push(this.len[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z)); }
  along(d, out) { const P = this.path, L = this.len; let i = 1; while (i < P.length - 1 && L[i] < d) i++; const k = clamp((d - L[i - 1]) / Math.max(.01, L[i] - L[i - 1]), 0, 1); this.seg = Math.atan2(P[i].x - P[i - 1].x, P[i].z - P[i - 1].z); return out.lerpVectors(P[i - 1], P[i], k); }
  toggle() { if (this.mode === 'foot' && this.nearCar()) { this.plan(); this.mode = 'enter'; this.t = this.sit = 0; } else if (this.mode === 'car' && this.body.speed < 2.2) { const D = this.local(DOOR); const probe = { x: D.x, z: D.z }; if (this.world.disc(probe, .3, this.body.obb) && Math.hypot(probe.x - D.x, probe.z - D.z) > .8) return 'blocked'; this.mode = 'exit'; this.t = 0; } }
  update(dt, inp, camYaw, dyn) {
    if (this.mode === 'foot') this.walk(dt, inp, camYaw, dyn); else if (this.mode === 'car') { /* driven from the main loop */ } else this.transition(dt); this.car.door = damp(this.car.door, this.doorT, 7, dt); if (this.car.door < .004) this.car.door = 0; this.sync(dt);
  }
  walk(dt, inp, camYaw, dyn) {
    const mx = inp.mx, mz = inp.my, m = Math.min(1, Math.hypot(mx, mz)), max = inp.sprint ? 5.7 : inp.walk ? 1.45 : 3.1, tgt = m * max; this.v = damp(this.v, tgt, tgt > this.v ? 5.5 : 9, dt); if (this.v < .03) this.v = 0;
    if (m > .05) { const want = camYaw + Math.atan2(mx, mz); const dy = wrap(want - this.yaw); this.yaw += dy * (1 - Math.exp(-dt * (this.v > 4 ? 7 : 11))); if (Math.abs(dy) > 1.9 && this.v > 2) this.v *= 1 - dt * 5; }
    const ox = this.p.x, oz = this.p.z, c = { x: ox + Math.sin(this.yaw) * this.v * dt, z: oz + Math.cos(this.yaw) * this.v * dt }; this.world.disc(c, .31, null, dyn); this.p.x = c.x; this.p.z = c.z; this.real = Math.hypot(this.p.x - ox, this.p.z - oz) / Math.max(dt, 1e-4); const g = groundY(this.p.x, this.p.z); this.y = damp(this.y, g, 14, dt); this.p.y = this.y;
    this.step += Math.min(this.real, this.v + .5) * dt; const len = this.v > 4 ? 1.35 : this.v > 2.2 ? 1.05 : .74; if (this.step > len) { this.step = 0; this.onStep?.(this.v); }
  }
  transition(dt) {
    this.t += dt; const t = this.t, D = this.local(DOOR), S = this.local(SEAT), cy = this.body.yaw + Math.PI / 2; // facing forward in seat
    const seg = (a, b) => smooth(clamp((t - a) / (b - a), 0, 1)); if (this.mode === 'enter') { const far = this.len.at(-1), pace = far > 3 ? 2.9 : 2.1, w = Math.max(.25, far / pace); this.doorT = t > w - .25 && t < w + 1.25 ? 1.12 : 0; if (t < w) { this.along(far * clamp(t / w, 0, 1), this.p); this.p.y = this.y = damp(this.y, groundY(this.p.x, this.p.z), 14, dt); const face = far > .3 && w - t > .25 ? this.seg : cy; this.yaw += wrap(face - this.yaw) * (1 - Math.exp(-dt * 10)); this.v = far > .25 ? pace * .95 : 0; this.sit = 0; } else { this.v = 0; const k = seg(w + .25, w + 1.05); this.p.lerpVectors(D, S, k); this.p.y = lerp(this.y, S.y, k); this.yaw += wrap(cy - .9 * (1 - k) - this.yaw) * (1 - Math.exp(-dt * 9)); this.sit = k; } if (t > w + 1.45) { this.mode = 'car'; this.sit = 1; this.doorT = 0; } }
    else { this.doorT = t < 1.45 ? 1.12 : 0; const k = seg(.38, 1.15); this.y = groundY(D.x, D.z); this.p.lerpVectors(S, D, k); this.p.y = lerp(S.y, this.y, k); this.yaw = cy - .9 * k; this.sit = 1 - k; this.v = 0; if (t > 1.3) { this.mode = 'foot'; this.sit = 0; } }
  }
  sync(dt) {
    const a = this.a; if (this.mode === 'foot') { a.locomote(Math.min(this.v, (this.real ?? this.v) + .6), dt); a.pos.copy(this.p); a.root.rotation.set(0, this.yaw, 0); a.root.scale.setScalar(1); return; }
    if (this.mode === 'car') { a.blend({ sit: 1 }, dt, 20); a.act.sit.timeScale = .4; a.mixer.update(dt); const S = this.local(SEAT); a.pos.copy(S); a.root.quaternion.copy(this.car.quat).multiply(_q.setFromAxisAngle(V3(0, 1, 0), Math.PI / 2)); a.root.updateMatrixWorld(true); this.hands(); return; }
    if (this.sit > 0) a.blend({ sit: this.sit, idle: 1 - this.sit }, dt, 14), a.mixer.update(dt); else a.locomote(this.v, dt); a.pos.copy(this.p); a.root.rotation.set(0, this.yaw, 0);
  }
  /** palm and finger axes in hand space, read once from the rest pose */
  rig(k) { const H = this.arm[k][2], f = n => H.getObjectByName(`Bip01_${k}_Finger${n}`), F = V3(); for (const n of [1, 2, 3, 4]) F.add(f(n).position); F.normalize(); const S = f(1).position.clone().sub(f(4).position); S.addScaledVector(F, -S.dot(F)).normalize(); const N = k === 'L' ? V3().crossVectors(F, S) : V3().crossVectors(S, F); return { F, N, inv: new THREE.Matrix4().makeBasis(F, N, V3().crossVectors(F, N)).invert(), tips: [0, 1, 2, 3, 4].map(n => [f(n), f(n + '1') || f(n * 10 + 1), f(n + '2') || f(n * 10 + 2)].filter(Boolean)), len: H.getWorldPosition(V3()).distanceTo(f(2).getWorldPosition(V3())) }; }
  /** hold the rim at ten and two, following the wheel as it turns */
  hands() {
    if (!this.arm.L[0]) return; this.grip ||= { L: this.rig('L'), R: this.rig('R') }; const st = clamp(this.car.steer * 9, -1.05, 1.05), cq = this.car.quat, axis = V3(Math.cos(TILT), -Math.sin(TILT), 0).applyQuaternion(cq), C = this.local(WHEEL);
    for (const [k, s] of [['L', -1], ['R', 1]]) {
      const ang = s * 1.18 - st, r = .182, y = Math.cos(ang) * r, z = Math.sin(ang) * r, P = this.local(V3(WHEEL.x + y * Math.sin(TILT), WHEEL.y + y * Math.cos(TILT), WHEEL.z + z)), n = C.clone().sub(P).normalize(), g = this.grip[k], f = axis.clone().multiplyScalar(.86).addScaledVector(n, .30).addScaledVector(V3(0, 1, 0), .25); f.normalize(); n.addScaledVector(f, -n.dot(f)).normalize();
      const W = P.clone().addScaledVector(f, -g.len * .98).addScaledVector(n, -.018); armIK(...this.arm[k], W, this.local(V3(.05, .50, -.38 + s * .60))); const H = this.arm[k][2], Q = new THREE.Quaternion().setFromRotationMatrix(_m.makeBasis(f, n, V3().crossVectors(f, n)).multiply(g.inv)); H.parent.getWorldQuaternion(_q).invert(); H.quaternion.copy(_q).multiply(Q); H.updateWorldMatrix(true, true);
      const bend = V3().crossVectors(f, n); g.tips.forEach((j, i) => j.forEach((b, q) => { if (!b) return; b.getWorldQuaternion(_q2); _q2.premultiply(_q.setFromAxisAngle(bend, i ? [.72, 1.02, .60][q] : [.20, .35, .30][q])); b.parent.getWorldQuaternion(_q).invert(); b.quaternion.copy(_q).multiply(_q2); b.updateWorldMatrix(false, true); }));
    }
  }
  firstPerson(on) { if (this.fp === on) return; this.fp = on; const s = on ? .001 : 1; this.head?.scale.setScalar(s); }
  eye(out) { return this.local(EYE, out); }
}

export class CameraRig {
  constructor(cam, world) { this.cam = cam; this.world = world; this.yaw = 0; this.pitch = -.06; this.dist = 3; this.mode = 0; this.idle = 9; this.fov = 55; this.p = V3(); this.tgt = V3(); this.shake = 0; this.cy = 0; this.cp = 0; this.sp = V3(); this.first = true; this.boom = 1; this.base = 55; }
  look(dx, dy) { if (dx || dy) { this.idle = 0; this.yaw -= dx; this.pitch = clamp(this.pitch - dy, -1.15, .72); } }
  snap() { this.first = true; }
  update(dt, pl) {
    this.idle += dt; const c = this.cam, t = this.tgt, B = pl.body; let fov = this.base; const car = pl.mode === 'car'; pl.firstPerson(car && this.mode === 1);
    if (car && this.mode === 1) { // behind the wheel
      const face = B.yaw - Math.PI / 2; if (!this.inside) { this.yaw = face; this.pitch = -.10; } else this.yaw += wrap(face - this.lastFace); this.lastFace = face; this.inside = true; this.cy = clamp(wrap(this.yaw - face), -2.3, 2.3); if (this.idle > 2.2 && B.speed > 2) { this.cy = damp(this.cy, 0, 3.2, dt); this.pitch = damp(this.pitch, -.10, 3.2, dt); } this.yaw = face + this.cy; pl.eye(c.position); const lean = V3(0, 0, clamp(-this.cy, -1, 1) * .03).applyQuaternion(pl.car.quat); c.position.add(lean);
      c.quaternion.copy(pl.car.quat).multiply(_q.setFromEuler(new THREE.Euler(clamp(this.pitch, -.8, .6), -Math.PI / 2 + this.cy, 0, 'YXZ'))); this.first = true; c.near = .06; this.setFov(dt, 66); return;
    }
    if (this.inside) { this.inside = false; this.pitch = -.14; } c.near = .1; let dist, h, side = 0; if (car || pl.mode === 'enter' && pl.t > 1.2 || pl.mode === 'exit' && pl.t < .6) { const sp = B.speed, face = B.yaw - Math.PI / 2, vdir = sp > 3 && B.fwd > 0 ? Math.atan2(-B.vx, -B.vz) : face; t.copy(pl.car.pos); t.y += 1.35; dist = 6.1 + clamp(sp * .035, 0, 1.3); if (this.idle > 1.6 && sp > 1.5) { const want = B.rev && B.fwd < -2 ? face : lerp(0, wrap(vdir - face), .5) + face; this.yaw += wrap(want - this.yaw) * (1 - Math.exp(-dt * clamp(sp * .32, .8, 4.2))); this.pitch = damp(this.pitch, -.13, 1.8, dt); } fov = this.base + 3 + clamp((sp - 8) * .42, 0, 15); } else { t.copy(pl.p); t.y += 1.52; dist = 2.75; side = .42; fov = this.base + clamp(pl.v - 3, 0, 3) * 1.6; }
    if (this.first) { this.p.copy(t); this.dist = dist; } const k = car ? 16 : 13; this.p.x = damp(this.p.x, t.x, k, dt); this.p.z = damp(this.p.z, t.z, k, dt); this.p.y = damp(this.p.y, t.y, 9, dt); if (car) { const lag = .9; this.p.x = lerp(this.p.x, t.x, lag); this.p.z = lerp(this.p.z, t.z, lag); } this.dist = damp(this.dist, dist, 4, dt); this.side = damp(this.side ?? side, side, 5, dt);
    const cp = Math.cos(this.pitch), dx = Math.sin(this.yaw) * cp, dz = Math.cos(this.yaw) * cp, dy = -Math.sin(this.pitch), rx = Math.cos(this.yaw) * this.side, rz = -Math.sin(this.yaw) * this.side, ax = this.p.x + rx, az = this.p.z + rz, ay = this.p.y, D = this.dist; const hit = this.world.ray(ax, ay, az, ax + dx * D, ay + dy * D, az + dz * D), want = Math.max(.16, hit - .04); this.boom = want < this.boom || this.first ? want : damp(this.boom, want, 4, dt); const r = D * this.boom;
    c.position.set(ax + dx * r, Math.max(ay + dy * r, groundY(ax + dx * r, az + dz * r) + .28), az + dz * r); this.shake = damp(this.shake, 0, 5, dt); const j = this.shake * .05, vib = car ? clamp((B.speed - 18) / 30, 0, 1) * .006 : 0, n = performance.now() * .001; c.position.y += Math.sin(n * 61) * (j + vib); c.position.x += Math.sin(n * 47) * (j + vib * .6); _t.set(ax, ay, az).addScaledVector(V3(dx, 0, dz), -4); _t.y -= dy * 4; c.lookAt(_t); this.setFov(dt, fov); this.first = false;
  }
  setFov(dt, f) { this.fov = damp(this.fov, f, 4, dt); if (Math.abs(this.cam.fov - this.fov) > .02) { this.cam.fov = this.fov; } this.cam.updateProjectionMatrix(); }
}
