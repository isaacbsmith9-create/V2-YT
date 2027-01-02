// Skinned characters: one shared clip library retargeted by bone name onto every avatar.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { loadModel } from './models.js';
import { clone as cloneSkinned } from 'three/addons/SkeletonUtils.js';
import { enhance } from './engine.js';

export const CIVILIANS = ['business_female_01', 'business_male_02', 'male_adult_04', 'female_adult_05', 'male_adult_07', 'female_adult_01', 'business_male_05', 'female_adult_07', 'male_adult_12', 'business_female_04', 'male_adult_02', 'female_adult_14', 'construction_male_08', 'male_adult_17'];
const CLIPS = ['idle', 'walk', 'run', 'sprint', 'look', 'fwalk', 'walk2', 'fidle', 'sit', 'phone'];
const SKIN = /* glsl */`{ float wrap=clamp(dot(normal,normalize((viewMatrix*vec4(uSunDir,0.0)).xyz))*.5+.5,0.0,1.0); outgoingLight+=diffuseColor.rgb*diffuseColor.rgb*vec3(.55,.16,.08)*reflectedLight.indirectDiffuse*.9; outgoingLight+=diffuseColor.rgb*vec3(.9,.25,.12)*uSunCol*wrap*(1.0-wrap)*.045*clamp(reflectedLight.directDiffuse.r*6.0+.15,0.0,1.0); }`;

export class Cast {
  constructor(scene) { this.scene = scene; this.src = {}; this.clips = {}; this.speed = {}; this.actors = []; }
  async load(names, tick) {
    const L = new GLTFLoader().register(p => { p.textureLoader = new THREE.TextureLoader(p.options.manager); return { name: 'BADGE_image_textures' }; }), get = async u => { const g = await loadModel(u, L); tick?.(); return g; };
    await Promise.all([...CLIPS.map(async n => { const g = await get(`assets/people/clips/${n}.glb`); this.addClip(n, g.animations[0]); }), ...['officer', ...names].map(async n => { const g = await get(`assets/people/${n}.glb`); this.prep(n, g.scene); })]);
  }
  addClip(name, c) {
    const keep = []; for (const t of c.tracks) {
      const i = t.name.lastIndexOf('.'), node = t.name.slice(0, i), prop = t.name.slice(i + 1);
      if (/^Rig/.test(node)) { t.name = 'Rig.' + prop; if (prop === 'position') { const v = t.values, n = v.length / 3; this.speed[name] = Math.hypot(v[(n - 1) * 3] - v[0], v[(n - 1) * 3 + 2] - v[2]) / c.duration; for (let k = 0; k < n; k++) v[k * 3] = v[k * 3 + 2] = 0; } if (prop !== 'scale') keep.push(t); }
      else if (prop === 'quaternion') keep.push(t);
    } c.tracks = keep; c.name = name; this.clips[name] = c;
  }
  prep(name, root) {
    root.traverse(o => { if (!o.isMesh) return; const s = o.material, head = /head/i.test(s.name), m = new THREE.MeshStandardMaterial({ map: s.map, normalMap: s.normalMap, roughness: head ? .58 : .84, metalness: 0, transparent: false, alphaTest: /opacity|hair/i.test(s.name) || s.alphaMode === 'MASK' || s.transparent ? .5 : 0, side: s.side }); m.name = s.name; m.normalScale.set(.9, .9); if (s.map) s.map.anisotropy = 4; if (/equip/i.test(s.name)) m.roughness = .42; enhance(m, { key: head ? 'skin' : 'cloth', flight: head ? SKIN : '' }); o.material = m; o.castShadow = o.receiveShadow = true; o.frustumCulled = false; }); this.src[name] = root;
  }
  actor(name, o = {}) {
    const root = cloneSkinned(this.src[name]), a = new Actor(this, root, name, o); this.scene.add(root); this.actors.push(a); return a;
  }
}
export class Actor {
  constructor(cast, root, name, o) {
    this.cast = cast; this.root = root; this.name = name; this.fem = /female/.test(name); this.mixer = new THREE.AnimationMixer(root); this.act = {}; this.w = {}; this.pos = root.position; this.yaw = 0; this.meshes = []; root.traverse(m => { if (!m.isMesh) return; this.meshes.push(m); const R = m.geometry.drawRange; // people only cast into cascades where they can be seen
      m.onBeforeShadow = (r, o, c, sc) => { const d = (c.position.x - root.position.x) ** 2 + (c.position.z - root.position.z) ** 2; if (sc.right > 100 || d > (sc.right < 30 ? 900 : 3600)) R.count = 0; }; m.onAfterShadow = () => { R.count = Infinity; }; }); root.scale.setScalar(o.scale || 1); this.bone = n => root.getObjectByName(n); this.hide = false;
  }
  play(n) { if (!this.act[n]) { const a = this.act[n] = this.mixer.clipAction(this.cast.clips[n]); a.play(); a.setEffectiveWeight(0); this.w[n] = 0; } return this.act[n]; }
  /** blend toward a set of target weights */
  blend(t, dt, k = 9) { for (const n in t) this.play(n); let sum = 0; const f = 1 - Math.exp(-dt * k); for (const n in this.act) { this.w[n] += ((t[n] || 0) - this.w[n]) * f; if (this.w[n] < .002) this.w[n] = 0; sum += this.w[n]; } for (const n in this.act) { const a = this.act[n]; a.enabled = this.w[n] > 0; a.setEffectiveWeight(sum ? this.w[n] / sum : 0); } }
  /** standing -> walking -> running set by real ground speed so feet do not slide */
  locomote(v, dt, run = 'run') {
    const s = this.cast.speed, W = this.fem ? 'fwalk' : (this.walkClip || 'walk'), I = this.idleClip || (this.fem ? 'fidle' : 'idle'), sw = s[W], sr = s[run] || 2.7, sp = s.sprint || 4; const t = {};
    if (v < .08) t[I] = 1; else if (v < sw) { t[W] = v / sw; t[I] = 1 - v / sw; if (t[W] > .5) { t[W] = 1; t[I] = 0; } } else if (v < 2.2) t[W] = 1; else if (v < 4.6) { const k = THREE.MathUtils.smoothstep(v, 2.0, 2.9); t[W] = 1 - k; t[run] = k; } else { const k = THREE.MathUtils.smoothstep(v, 4.6, 5.8); t[run] = 1 - k; t.sprint = k; }
    this.blend(t, dt); const set = (n, r) => { if (this.act[n]) this.act[n].timeScale = r; }; set(W, THREE.MathUtils.clamp(v / sw, .6, 1.75)); set(run, THREE.MathUtils.clamp(v / sr, .8, 1.7)); set('sprint', THREE.MathUtils.clamp(v / sp, .8, 1.6)); this.mixer.update(dt);
  }
  show(v) { if (this.root.visible !== v) this.root.visible = v; }
}
