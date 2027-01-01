// A rendered human: skinned parts, layered animation, face, gaze, IK and restraint props.
import * as THREE from 'three';
import { chr, anims, tex } from '../core/assets.js';
import { clamp, damp, lerp } from '../core/util.js';

const V = () => new THREE.Vector3(), Q = () => new THREE.Quaternion();
const _v = V(), _v2 = V(), _v3 = V(), _q = Q(), _q2 = Q(), _e = new THREE.Euler(0, 0, 0, 'YXZ'), _m = new THREE.Matrix4();
const UP = new THREE.Vector3(0, 1, 0);

/* ---------- materials ---------- */
const mats = new Map(), memo = (k, f) => { if (!mats.has(k)) mats.set(k, f()); return mats.get(k); };
let pore = null;
function poreNormal() {                        // tileable skin micro-relief, generated once
  if (pore) return pore; const S = 256, h = new Float32Array(S * S); let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 2600; i++) { const x = rnd() * S, y = rnd() * S, r = 1.2 + rnd() * 2.2, d = .4 + rnd() * .6; for (let a = -4; a <= 4; a++) for (let b = -4; b <= 4; b++) { const q = Math.exp(-(a * a + b * b) / (r * r)); h[((y + b + S | 0) % S) * S + (x + a + S | 0) % S] -= q * d; } }
  const d = new Uint8Array(S * S * 4); for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) { const g = (a, b) => h[((y + b + S) % S) * S + (x + a + S) % S]; const dx = (g(-1, 0) - g(1, 0)) * .5, dy = (g(0, -1) - g(0, 1)) * .5, l = Math.hypot(dx, dy, 1), i = (y * S + x) * 4; d[i] = (dx / l * .5 + .5) * 255; d[i + 1] = (dy / l * .5 + .5) * 255; d[i + 2] = (1 / l * .5 + .5) * 255; d[i + 3] = 255; }
  pore = new THREE.DataTexture(d, S, S); pore.wrapS = pore.wrapT = THREE.RepeatWrapping; pore.minFilter = THREE.LinearMipmapLinearFilter; pore.magFilter = THREE.LinearFilter; pore.generateMipmaps = true; pore.repeat.set(26, 26); pore.needsUpdate = true; return pore;
}
function skinMat(m) {
  return memo('skin:' + m.skin + m.skinTint, () => {
    const a = new THREE.MeshPhysicalMaterial({ map: tex(`skin_${m.skin}.webp`), color: m.skinTint, roughness: .56, specularIntensity: .55, normalMap: poreNormal(), normalScale: new THREE.Vector2(.32, .32), sheen: .25, sheenRoughness: .5, sheenColor: new THREE.Color('#ff9a80').multiplyScalar(.25) });
    a.defines = { ...a.defines, SKIN_SSS: 1 };
    a.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      { float lum = dot( diffuseColor.rgb, vec3( .3, .6, .1 ) ), red = diffuseColor.r - diffuseColor.g; roughnessFactor -= smoothstep( .10, .28, red ) * .12; roughnessFactor += ( .35 - lum ) * .1; }`); };
    a.customProgramCacheKey = () => 'skin3'; return a; });
}
const inCornea = 'vMapUv.x > .86 && vMapUv.y > .86';
const eyeMat = m => memo('eye:' + m.eyes, () => { const a = new THREE.MeshPhysicalMaterial({ map: tex(`eyes_${m.eyes}.webp`), roughness: .32, specularIntensity: .5 });
  a.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n if ( ${inCornea} ) discard; { float l = dot( diffuseColor.rgb, vec3( .3, .59, .11 ) ); diffuseColor.rgb = mix( vec3( l ), diffuseColor.rgb, .58 ) * vec3( .78, .765, .75 ); } diffuseColor.a = 1.;`); }; a.customProgramCacheKey = () => 'eye4'; return a; });
const corneaMat = () => memo('cornea', () => { const a = new THREE.MeshPhysicalMaterial({ map: tex('eyes_brown.webp'), color: '#000', roughness: .05, specularIntensity: 1, blending: THREE.AdditiveBlending, transparent: true, depthWrite: false });
  a.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>\n if ( ! ( ${inCornea} ) ) discard; diffuseColor.a = 1.;`); }; a.customProgramCacheKey = () => 'cornea'; return a; });
function hairMat(p, m, soft) {
  return memo(`hair:${p.mat.diffuse}:${m.hairTint}:${soft}`, () => {
    const d = m.hairTint && p.mat.dye, a = new THREE.MeshPhysicalMaterial({ map: tex((d ? p.mat.dye : p.mat.diffuse).replace(/\.\w+$/, '.webp')), color: d ? m.hairTint : '#ffffff', roughness: .52, specularIntensity: .7, side: THREE.DoubleSide, sheen: .3, sheenRoughness: .4, sheenColor: new THREE.Color(.16, .14, .12) });
    if (soft) { a.transparent = true; a.depthWrite = false; a.alphaTest = .05; } else { a.alphaTest = .55; a.alphaToCoverage = true; }
    a.onBeforeCompile = s => { s.fragmentShader = s.fragmentShader.replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n normal = normalize( normal + vec3( 0., .25, 0. ) );'); }; a.customProgramCacheKey = () => 'hair3'; return a; });
}
function clothMat(p, m) {
  const tint = p.kind === 'shoes' ? m.shoesTint : m.outfitTint, d = p.kind === 'outfit' && m.dye && p.mat.dye, f = (d ? p.mat.dye : p.mat.diffuse).replace(/\.\w+$/, '.webp');
  return memo(`cloth:${f}:${tint}`, () => { const a = new THREE.MeshPhysicalMaterial({ map: tex(f), color: tint || '#ffffff', roughness: p.kind === 'shoes' ? .42 : .86, side: p.mat.doubleSided ? THREE.DoubleSide : THREE.FrontSide, specularIntensity: p.kind === 'shoes' ? .8 : .35 });
    if (p.kind !== 'shoes') { a.sheen = .35; a.sheenRoughness = .7; a.sheenColor = new THREE.Color(.3, .3, .32); }
    if (p.mat.normal) { a.normalMap = tex(p.mat.normal.replace(/\.\w+$/, '.webp'), { srgb: false }); a.normalScale.set(.9, .9); }
    if (/png$/.test(p.mat.diffuse)) a.alphaTest = .4; return a; });
}
const faceBit = (p, soft = true) => memo(`bit:${p.mat.diffuse}`, () => new THREE.MeshStandardMaterial({ map: tex(p.mat.diffuse.replace(/\.\w+$/, '.webp')), roughness: .7, transparent: soft, alphaTest: soft ? .08 : .4, depthWrite: !soft, side: THREE.DoubleSide, polygonOffset: soft, polygonOffsetFactor: -1 }));
const inner = (p) => memo('in:' + p.kind, () => new THREE.MeshPhysicalMaterial({ map: p.mat ? tex(p.mat.diffuse.replace(/\.\w+$/, '.webp')) : null, color: p.kind === 'teeth' ? '#b9b2a6' : '#8a4a46', roughness: .35, clearcoat: .6, clearcoatRoughness: .2 }));

/* ---------- emotion presets ---------- */
export const EMOTIONS = {
  neutral: { browUp: .22, browIn: .06, smile: .05 }, calm: { smile: .08, browIn: .05 }, warm: { smile: .42, squint: .16, browUp: .1 }, happy: { smile: .75, squint: .3, part: .25 }, smirk: { smile: .3, sneer: .12, browDown: .1, squint: .18 },
  sad: { frown: .45, browIn: .75, squint: .12 }, crying: { frown: .7, browIn: .95, squint: .45, part: .2, strain: .25 }, afraid: { browIn: .7, browUp: .45, eyeWide: .55, part: .3, wide: .25, strain: .3 }, terrified: { browIn: .8, browUp: .7, eyeWide: .9, part: .45, wide: .4, strain: .6 },
  angry: { browDown: .85, squint: .25, press: .35, sneer: .25 }, furious: { browDown: 1, sneer: .6, part: .4, strain: .55, eyeWide: .2 }, suspicious: { browDown: .4, squint: .42, press: .15 }, worried: { browIn: .55, press: .2, browUp: .12 },
  surprised: { browUp: .9, eyeWide: .7, jawOpen: .22 }, tired: { blink: .24, frown: .12, browIn: .12 }, determined: { browDown: .45, press: .3 }, guilty: { browIn: .5, frown: .3, blink: .12, press: .15 }, disgust: { sneer: .75, browDown: .4, squint: .3 }, pain: { browDown: .5, browIn: .6, squint: .7, wide: .5, part: .5, strain: .6 },
};
const VIS = { a: { jawOpen: .5, wide: .12 }, e: { jawOpen: .24, wide: .34 }, i: { jawOpen: .16, wide: .42 }, o: { jawOpen: .36, funnel: .55 }, u: { jawOpen: .14, pucker: .65 }, w: { pucker: .7 }, m: { press: .75 }, b: { press: .8 }, p: { press: .85 }, f: { press: .2, part: .35, sneer: .1 }, v: { press: .15, part: .35 }, l: { jawOpen: .2, part: .2 }, r: { jawOpen: .14, funnel: .25 }, s: { part: .35, wide: .2 }, t: { part: .3, jawOpen: .1 }, d: { part: .3, jawOpen: .12 }, n: { part: .25, jawOpen: .1 }, k: { jawOpen: .2 }, g: { jawOpen: .2 }, h: { jawOpen: .24 }, y: { wide: .3, jawOpen: .14 }, c: { part: .3 }, z: { part: .3, wide: .2 }, ' ': {} };
const UPPER = b => /spine_0[23]|clavicle|upperarm|lowerarm|hand|thumb|index|middle|ring|pinky|neck|head/.test(b);

export class Character {
  static async load(id) { const [h, lib] = await Promise.all([chr(id), anims()]); return new Character(id, h, lib); }
  constructor(id, h, lib) {
    this.id = id; this.h = h; this.lib = lib; this.root = new THREE.Group(); this.root.name = id; this.body = new THREE.Group(); this.root.add(this.body);
    const J = i => new THREE.Vector3().fromArray(h.joints, i * 3); this.J = h.bones.map((_, i) => J(i));
    this.bones = h.bones.map((n, i) => { const b = new THREE.Bone(); b.name = n; const p = h.parent[i]; b.position.copy(this.J[i]); if (p >= 0) b.position.sub(this.J[p]); return b; });
    this.b = {}; this.bones.forEach((b, i) => { this.b[h.bones[i]] = b; const p = h.parent[i]; (p >= 0 ? this.bones[p] : this.body).add(b); });
    this.upper = h.bones.map(UPPER); this.rest = this.bones.map(b => b.position.clone());
    const inv = this.J.map(j => new THREE.Matrix4().makeTranslation(-j.x, -j.y, -j.z)); this.skeleton = new THREE.Skeleton(this.bones, inv);
    this.meshes = []; this.morph = Object.fromEntries(h.morphs.map(m => [m, 0])); this.morphGoal = {}; this.hipH = this.J[1].y; this.scaleHip = this.hipH / .90206;
    for (const p of h.parts) this.addPart(p);
    this.height = Math.max(...h.parts.filter(p => p.kind === 'skin').map(p => p.geometry.boundingSphere.center.y + p.geometry.boundingSphere.radius));
    const N = h.bones.length; this.pose = new Float32Array(N * 4); this.hip = new Float32Array(3); this.a = { clip: null, t: 0, rate: 1 }; this.prev = null; this.mix = 1; this.fade = .25; this.ov = null;
    this.seed = Math.random() * 100; this.t = this.seed; this.emotion = 'neutral'; this.emoW = 1; this.blinkT = 1 + Math.random() * 3; this.blink = 0;
    this.look = { target: null, yaw: 0, pitch: 0, w: 1, eyeOnly: false }; this.sac = { x: 0, y: 0, t: 0 }; this.speech = null; this.stress = 0; this.visible = true; this.ik = {}; this.props = []; this.lean = 0;
    this.play('idle', 0);
  }
  addPart(p) {
    const m = this.h.mats; let list = [];
    if (p.kind === 'skin') list = [skinMat(m)]; else if (p.kind === 'eyes') list = [eyeMat(m), corneaMat()]; else if (p.kind === 'hair') list = [hairMat(p, m, false), hairMat(p, m, true)];
    else if (p.kind === 'brows' || p.kind === 'lashes') list = [faceBit(p)]; else if (p.kind === 'teeth' || p.kind === 'tongue') list = [inner(p)]; else list = [clothMat(p, m)];
    list.forEach((mat, i) => { const s = new THREE.SkinnedMesh(p.geometry, mat); s.bind(this.skeleton, new THREE.Matrix4()); s.frustumCulled = false; s.castShadow = i === 0 && !['brows', 'lashes', 'teeth', 'tongue', 'eyes'].includes(p.kind); s.receiveShadow = p.kind !== 'eyes'; s.userData.kind = p.kind; s.userData.morphs = p.morphs; if (mat.transparent) s.renderOrder = 3 + i; this.meshes.push(s); this.body.add(s); });
  }
  setDetail(near) { for (const m of this.meshes) if (['brows', 'lashes', 'teeth', 'tongue'].includes(m.userData.kind) || m.material.transparent) m.visible = near && !m.userData.off; this.near = near; }
  get pos() { return this.root.position; }
  get yaw() { return this.root.rotation.y; } set yaw(v) { this.root.rotation.y = v; }
  headPos(t = V()) { return this.b.head.getWorldPosition(t).add(_v.set(0, .07, 0)); }
  eyePos(t = V()) { this.b.eye_l.getWorldPosition(t); this.b.eye_r.getWorldPosition(_v); return t.add(_v).multiplyScalar(.5); }

  /* ---- clips ---- */
  play(name, fade = .28, { rate = 1, then = null, force = false } = {}) {
    const c = this.lib.clips[name]; if (!c) { console.warn('no clip', name); return 0; }
    if (this.a.clip === c && !force && c.loop) { this.a.rate = rate; return c.dur; }
    this.prev = this.a.clip ? { ...this.a } : null; this.a = { clip: c, t: c.loop && fade ? Math.random() * c.dur : 0, rate, then }; this.mix = fade > 0 && this.prev ? 0 : 1; this.fade = fade; return c.dur / rate;
  }
  /** Upper-body layer over whatever the legs are doing. */
  gesture(name, { w = 1, hold = false, rate = 1, fade = .3 } = {}) { const c = this.lib.clips[name]; if (!c) return 0; this.ov = { clip: c, t: 0, w, hold, rate, fade, k: 0, out: false }; return c.dur / rate; }
  stopGesture() { if (this.ov) this.ov.out = true; }
  sample(c, t, out, hip) {
    const N = this.bones.length, x = clamp(t / c.dur) * (c.f - 1), f0 = Math.min(Math.floor(x), c.f - 1), f1 = Math.min(f0 + 1, c.f - 1), k = x - f0, q = c.q, A = f0 * N * 4, B = f1 * N * 4;
    for (let i = 0; i < (N - 2) * 4; i++) out[i] = (q[A + i] + (q[B + i] - q[A + i]) * k) / 32767;
    if (hip) for (let i = 0; i < 3; i++) hip[i] = lerp(c.h[f0 * 3 + i], c.h[f1 * 3 + i], k);
  }
  step(a, dt) { a.t += dt * a.rate; if (a.clip.loop) a.t %= a.clip.dur; else if (a.t >= a.clip.dur) { a.t = a.clip.dur; if (a.then) { const t = a.then; a.then = null; typeof t === 'function' ? t() : this.play(t, .35); } } }

  /* ---- speech ---- */
  say(text, dur) { const s = text.toLowerCase().replace(/[^a-z ,.!?']/g, ''); this.speech = { s, t: 0, dur: dur || Math.max(1, s.length * .062), amp: 1 }; return this.speech.dur; }
  hush() { this.speech = null; }
  get speaking() { return !!this.speech; }

  /* ---- IK: place a wrist (world space) with a hinge hint ---- */
  solveArm(side, target, w, hint) {
    const U = this.b['upperarm_' + side], L = this.b['lowerarm_' + side], H = this.b['hand_' + side]; U.updateWorldMatrix(true, true);
    const pu = U.getWorldPosition(V()), pl = L.getWorldPosition(V()), ph = H.getWorldPosition(V()), a = pu.distanceTo(pl), b = pl.distanceTo(ph), d = clamp(target.distanceTo(pu), .05, (a + b) * .998);
    const dir = target.clone().sub(pu).normalize(), pole = hint.clone().sub(pu); pole.addScaledVector(dir, -pole.dot(dir)).normalize();
    const c = clamp((a * a + d * d - b * b) / (2 * a * d), -1, 1), s = Math.sqrt(1 - c * c), elbow = pu.clone().addScaledVector(dir, a * c).addScaledVector(pole, a * s);
    const turn = (bone, from, to) => { _q.setFromUnitVectors(from.normalize(), to.normalize()); const P = bone.parent.getWorldQuaternion(_q2); const g = bone.getWorldQuaternion(Q()).premultiply(_q); const l = P.invert().multiply(g); bone.quaternion.slerp(l, w); bone.updateWorldMatrix(false, true); };
    turn(U, pl.clone().sub(pu), elbow.clone().sub(pu)); L.getWorldPosition(pl); H.getWorldPosition(ph); turn(L, ph.sub(pl), target.clone().sub(pl));
  }

  /* ---- restraint visuals: purely how the character is shown to be held ---- */
  setHold(mode, anchor = null) {
    if (this.hold?.mode === mode) return; for (const p of this.props) { p.removeFromParent(); } this.props = []; this.hold = mode && mode !== 'free' ? { mode, anchor, w: 0 } : null; if (!this.hold) return;
    const cuffs = mode === 'cuffed', mat = cuffs ? memo('steel', () => new THREE.MeshStandardMaterial({ color: '#b9bec4', metalness: 1, roughness: .28 })) : memo('tie', () => new THREE.MeshStandardMaterial({ color: '#2b2d31', roughness: .6 }));
    const geo = memo(cuffs ? 'cuffg' : 'tieg', () => new THREE.TorusGeometry(cuffs ? .036 : .034, cuffs ? .0045 : .0055, 8, 24));
    for (const s of mode === 'cuffed' ? ['l'] : ['l', 'r']) { const t = new THREE.Mesh(geo, mat); t.castShadow = true; const off = this.J[this.h.bones.indexOf('hand_' + s)].clone().sub(this.J[this.h.bones.indexOf('lowerarm_' + s)]); t.position.copy(off).multiplyScalar(.93); t.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), off.clone().normalize()); this.b['lowerarm_' + s].add(t); this.props.push(t); }
  }

  /** A knitted face covering, made by growing a shell over the head and cutting eye and mouth openings. */
  setMask(on) {
    if (!on) { this.mask?.removeFromParent(); this.mask = null; for (const m of this.meshes) if (['hair', 'brows'].includes(m.userData.kind)) m.userData.off = false; return; } if (this.mask) return; const skin = this.meshes.find(m => m.userData.kind === 'skin'), j = n => this.J[this.h.bones.indexOf(n)], e = j('eye_l'), hd = j('head');
    const mat = new THREE.MeshStandardMaterial({ color: '#17191c', roughness: .95 }); mat.onBeforeCompile = s => { s.uniforms.uE = { value: new THREE.Vector4(e.y, e.z, hd.y, e.x) }; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vR;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvR = position; transformed += normalize(objectNormal) * .0065;'); s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vR; uniform vec4 uE;').replace('#include <map_fragment>', `#include <map_fragment>
      if (vR.y < uE.z - .055 || abs(vR.x) > .13) discard; float ex = (abs(vR.x) - uE.w) / .027, ey = (vR.y - uE.x) / .0165; if (vR.z > uE.y - .04 && ex * ex + ey * ey < 1.) discard; float mx = vR.x / .027, my = (vR.y - uE.x + .068) / .011; if (vR.z > uE.y - .02 && mx * mx + my * my < 1.) discard;
      float kn = sin(vR.y * 1900.) * .5 + .5, kx = sin(atan(vR.x, vR.z) * 260. + floor(vR.y * 302.) * 3.14) * .5 + .5; diffuseColor.rgb *= .62 + .5 * kn * kx;`); }; mat.customProgramCacheKey = () => 'mask';
    const m = new THREE.SkinnedMesh(skin.geometry, mat); m.bind(this.skeleton, new THREE.Matrix4()); m.morphTargetInfluences = skin.morphTargetInfluences; m.morphTargetDictionary = skin.morphTargetDictionary; m.frustumCulled = false; m.castShadow = true; m.receiveShadow = true; this.mask = m; this.body.add(m); for (const q of this.meshes) if (['hair', 'brows'].includes(q.userData.kind)) { q.userData.off = true; q.visible = false; }
  }

  /* ---- frame update ---- */
  update(dt, cam) {
    this.t += dt; const N = this.bones.length, h = this.hip, P = this.pose;
    this.step(this.a, dt); this.sample(this.a.clip, this.a.t, P, h);
    if (this.mix < 1 && this.prev) { this.mix = Math.min(1, this.mix + dt / Math.max(.01, this.fade)); this.step(this.prev, dt); const T = this._t ??= new Float32Array(N * 4), H = this._h ??= new Float32Array(3); this.sample(this.prev.clip, this.prev.t, T, H); const k = this.mix * this.mix * (3 - 2 * this.mix);
      for (let i = 0; i < (N - 2) * 4; i += 4) this.blend(T, P, i, k); for (let i = 0; i < 3; i++) h[i] = lerp(H[i], h[i], k); }
    if (this.ov) { const o = this.ov; o.t += dt * o.rate; const end = !o.clip.loop && o.t >= o.clip.dur - o.fade; if (o.clip.loop) o.t %= o.clip.dur; if (o.out || (end && !o.hold)) { o.k -= dt / o.fade; if (o.k <= 0) this.ov = null; } else o.k = Math.min(1, o.k + dt / o.fade);
      const T = this._o ??= new Float32Array(N * 4); this.sample(o.clip, Math.min(o.t, o.clip.dur), T); const k = clamp(o.k) * o.w; for (let b = 0; b < N - 2; b++) if (this.upper[b]) this.blend(P, T, b * 4, k, P); }
    for (let i = 0; i < N - 2; i++) { const k = i * 4, l = Math.hypot(P[k], P[k + 1], P[k + 2], P[k + 3]) || 1; this.bones[i].quaternion.set(P[k] / l, P[k + 1] / l, P[k + 2] / l, P[k + 3] / l); }
    this.b.pelvis.position.copy(this.rest[1]).add(_v.set(h[0], h[1], h[2]).multiplyScalar(this.scaleHip));
    const nr = this.narrow = damp(this.narrow ?? 0, /^(idle2?|talk|arms|phone|listen|drink|confused|interact|door|pickTable|yes|no|torch)$/.test(this.a.clip.name) ? 1 : 0, 6, dt); if (nr > .01) for (const [s, g] of [['l', 1], ['r', -1]]) { this.rot('thigh_' + s, 0, 0, -.075 * g * nr); this.rot('foot_' + s, 0, 0, .075 * g * nr); }
    // breathing, tremor, weight
    const br = Math.sin(this.t * (1.5 + this.stress * 2.4)), am = .012 + this.stress * .018; this.rot('spine_03', -br * am, 0, 0); this.rot('spine_02', -br * am * .6 + this.lean, 0, 0); this.rot('neck_01', br * am * .9, 0, 0);
    if (this.stress > .35) { const k = (this.stress - .35) * .02; this.rot('spine_03', Math.sin(this.t * 31) * k * .4, 0, Math.sin(this.t * 27) * k * .4); this.rot('head', Math.sin(this.t * 23) * k * .5, Math.sin(this.t * 19) * k * .5, 0); }
    if (this.speech) { const e = Math.sin(this.t * 3.1) * .5 + Math.sin(this.t * 5.3) * .5; this.rot('head', e * .035, Math.sin(this.t * 1.7) * .04, Math.sin(this.t * 2.3) * .025); }
    this.root.updateWorldMatrix(true, false); if (this.visible) { this.gaze(dt, cam); this.holdPose(dt); for (const s of ['l', 'r']) if (this.ik[s]?.w > .01) this.solveArm(s, this.ik[s].target, this.ik[s].w, this.ik[s].hint || _v3.copy(this.pos).add(_v.set(0, .6, 0))); }
    if (this.near !== false) this.face(dt);
  }
  blend(A, B, i, k, out = B) { let d = A[i] * B[i] + A[i + 1] * B[i + 1] + A[i + 2] * B[i + 2] + A[i + 3] * B[i + 3], s = d < 0 ? -1 : 1; for (let c = 0; c < 4; c++) out[i + c] = A[i + c] + (B[i + c] * s - A[i + c]) * k; }
  rot(b, x, y, z) { _e.set(x, y, z); this.b[b].quaternion.multiply(_q.setFromEuler(_e)); }
  gaze(dt) {
    const L = this.look; let yaw = 0, pitch = 0, on = 0;
    if (L.target) { const p = L.target.isVector3 ? L.target : L.target.eyePos ? L.target.eyePos(_v2) : L.target.getWorldPosition(_v2); const base = this.b.spine_03; base.updateWorldMatrix(true, true); const e = this.eyePos(V()); const d = _v3.copy(p).sub(e); const q = base.getWorldQuaternion(_q).invert(); d.applyQuaternion(q); yaw = Math.atan2(d.x, d.z); pitch = -Math.atan2(d.y, Math.hypot(d.x, d.z)); on = Math.abs(yaw) < 2.1 ? L.w : 0; yaw = clamp(yaw, -1.25, 1.25); pitch = clamp(pitch, -.6, .6); }
    L.k = damp(L.k || 0, on, 4, dt); L.yaw = damp(L.yaw, yaw, 5.5, dt); L.pitch = damp(L.pitch, pitch, 5.5, dt);
    const s = this.sac; s.t -= dt; if (s.t <= 0) { s.t = .5 + Math.random() * (L.target ? 1.9 : 2.6); const a = L.target ? .05 : .28; s.x = (Math.random() - .5) * a; s.y = (Math.random() - .5) * a * .5; }
    const k = L.k, hk = L.eyeOnly ? .15 : 1, tw = (b, yy, pp) => { const B = this.b[b]; B.parent.updateWorldMatrix(true, false); const pq = B.parent.getWorldQuaternion(_q), sq = this.b.spine_03.parent.getWorldQuaternion(_q2); _e.set(pp, yy, 0); const r = Q().setFromEuler(_e); const w = sq.clone().multiply(r).multiply(sq.clone().invert()); const l = pq.clone().invert().multiply(w).multiply(pq); B.quaternion.premultiply(l); };
    if (k > .01) { tw('neck_01', L.yaw * .34 * k * hk, L.pitch * .3 * k * hk); tw('head', L.yaw * .46 * k * hk, L.pitch * .45 * k * hk); }
    this.b.head.updateWorldMatrix(true, true);
    for (const n of ['eye_l', 'eye_r']) { const B = this.b[n]; let y = s.x, x = s.y; if (L.target && k > .05) { const p = L.target.isVector3 ? L.target : L.target.eyePos ? L.target.eyePos(_v2) : L.target.getWorldPosition(_v2); const d = _v3.copy(p).sub(B.getWorldPosition(_v)).applyQuaternion(this.b.head.getWorldQuaternion(_q).invert()); y += clamp(Math.atan2(d.x, d.z), -.55, .55) * k; x += clamp(-Math.atan2(d.y, Math.hypot(d.x, d.z)), -.35, .35) * k; } _e.set(x, y, 0); B.quaternion.slerp(_q.setFromEuler(_e), 1 - Math.exp(-28 * dt)); }
  }
  holdPose(dt) {
    const H = this.hold; if (!H) return; H.w = Math.min(1, H.w + dt * 2); this.b.pelvis.updateWorldMatrix(true, true); const g = Math.sin(this.t * .9) * .006, w = H.w;
    const P = (x, y, z) => new THREE.Vector3(x, y, z).applyQuaternion(this.root.getWorldQuaternion(Q())).add(this.b.pelvis.getWorldPosition(V()));
    if (H.mode === 'front') { this.solveArm('l', P(.045, .1 + g, .27), w, P(.5, .05, -.05)); this.solveArm('r', P(-.045, .1 + g, .27), w, P(-.5, .05, -.05)); }
    if (H.mode === 'behind') { this.solveArm('l', P(.06, .06 + g, -.2), w, P(.55, .2, -.4)); this.solveArm('r', P(-.06, .06 + g, -.2), w, P(-.55, .2, -.4)); }
    if (H.mode === 'cuffed' && H.anchor) this.solveArm('l', _v3.copy(H.anchor), w, P(.5, -.2, .2));
  }
  face(dt) {
    const M = this.morph, G = {}; const E = EMOTIONS[this.emotion] || {}; for (const k in E) G[k] = Math.min(1, E[k] * this.emoW * 1.35);
    this.blinkT -= dt * (1 + this.stress); if (this.blinkT <= 0) { this.blink = 1; this.blinkT = 1.6 + Math.random() * 4; } this.blink = Math.max(0, this.blink - dt * 7); const bl = this.blink > .5 ? (1 - this.blink) * 2 : this.blink * 2;
    const S = this.speech; if (S) { S.t += dt; if (S.t >= S.dur) this.speech = null; else { const x = S.t / S.dur * S.s.length, v = VIS[S.s[Math.floor(x)]] || {}, w = VIS[S.s[Math.floor(x) + 1]] || {}, f = x % 1; for (const k of ['jawOpen', 'wide', 'funnel', 'pucker', 'press', 'part', 'sneer']) { const a = lerp(v[k] || 0, w[k] || 0, f); G[k] = Math.max((G[k] || 0) * .5, a * S.amp); } } }
    for (const k in M) { const g = G[k] || 0, sp = S && ['jawOpen', 'wide', 'funnel', 'pucker', 'press', 'part'].includes(k) ? 20 : 6; M[k] = damp(M[k], g, sp, dt); }
    const B = Math.max(M.blink, bl); for (const m of this.meshes) { const inf = m.morphTargetInfluences; if (!inf) continue; const ns = m.userData.morphs; for (let i = 0; i < ns.length; i++) inf[i] = ns[i] === 'blink' ? B : M[ns[i]]; }
  }
  dispose() { this.root.removeFromParent(); this.skeleton.dispose(); }
}
