// Weather you can stand in: rain that thickens with the storm, splashes, drips from the canopy, lightning, and the small
// things that hang in still air when it is dry.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { gfx, useGame } from '../game/store';
import { lightning } from '../game/sim';
import { buildingAt, builtCabins, groundHeight, poiBuildings } from '../game/world';
import { WATER_Y } from '../game/constants';
import { attachEnv, env, SKY_GLSL, wind } from './gfx/env';
import { view } from './view';
import { renderScale } from './gfx/quality';

const ROOFS = 3, COUNT = [1400, 3200, 6000, 9000], SPLASH = [60, 160, 300, 420], MOTES = [0, 90, 200, 320];
const roofs = { value: Array.from({ length: ROOFS }, () => new THREE.Vector4(0, 0, 0, 0)) }, roofDim = { value: Array.from({ length: ROOFS }, () => new THREE.Vector3()) };
/** Half the width of a pixel at one metre, so streaks never break up into dashes. */
const pix = { value: 0.001 };
const ROOF_GLSL = `uniform vec4 uRoof[${ROOFS}]; uniform vec3 uRoofD[${ROOFS}];
  float underRoof(vec3 p) { float k = 0.0; for (int i = 0; i < ${ROOFS}; i++) { vec2 d = p.xz - uRoof[i].xz; float c = cos(uRoof[i].w), s = sin(uRoof[i].w); vec2 q = abs(vec2(d.x * c - d.y * s, d.x * s + d.y * c)); k = max(k, step(q.x, uRoofD[i].x) * step(q.y, uRoofD[i].y) * step(p.y, uRoof[i].y + uRoofD[i].z)); } return k; }`;
const quadBox = (n: number, vertsY: [number, number]) => {
  const g = new THREE.InstancedBufferGeometry(); g.setIndex([0, 1, 2, 0, 2, 3]); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, vertsY[0], 0, 1, vertsY[0], 0, 1, vertsY[1], 0, -1, vertsY[1], 0], 3));
  const s = new Float32Array(n * 4); for (let i = 0; i < n * 4; i++) s[i] = Math.random(); g.setAttribute('aSeed', new THREE.InstancedBufferAttribute(s, 4)); g.instanceCount = n; return g;
};

export function Weather() {
  const fx = useGame((s) => gfx(s.settings, 'effects'));
  const K = useMemo(() => {
    const mk = (vertexShader: string, fragmentShader: string, extra: Record<string, THREE.IUniform> = {}, add = false) => { const m = new THREE.ShaderMaterial({ vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: add ? THREE.AdditiveBlending : THREE.NormalBlending, uniforms: { uRoof: roofs, uRoofD: roofDim, ...extra } }); attachEnv(m as never); return m; };
    const canopy = 'uniform sampler2D uCanopy; uniform vec3 uCanopyRect; uniform float uRain; vec4 cover(vec2 p) { return texture2D(uCanopy, (p - uCanopyRect.xy) / uCanopyRect.z + 0.5); }';
    // Streaks live in a box that wraps round the eye; each keeps its own fall speed and only shows above its share of the intensity
    const rain = mk(`attribute vec4 aSeed; varying float vA; varying vec2 vQ; varying vec3 vP; ${canopy} ${ROOF_GLSL} uniform vec3 uEye; uniform float uTime, uWind, uPix; uniform vec2 uWindDir;
      void main() { vec3 B = vec3(26.0, 15.0, 26.0); float sp = 8.0 + aSeed.w * 3.5; vec3 vel = vec3(uWindDir.x * uWind * 7.0, -sp, uWindDir.y * uWind * 7.0);
        vec3 p = aSeed.xyz * B + vel * uTime; p = mod(p - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition; vec4 cm = cover(p.xz); float under = clamp(cm.r * 1.2, 0.0, 1.0) * smoothstep(0.0, 3.0, cm.a - p.y);
        float show = step(fract(aSeed.w * 7.13 + aSeed.x), uRain * uRain * 0.45 + uRain * 0.55) * step(fract(aSeed.y * 31.7), 1.0 - under * 0.5) * (1.0 - underRoof(p));
        vec3 dir = normalize(vel), to = normalize(cameraPosition - p), side = normalize(cross(dir, to)); float d = distance(p, cameraPosition), len = 0.16 + 0.3 * uRain, w = 0.0009 + d * uPix;
        vQ = position.xy; vA = show * smoothstep(0.7, 2.2, d) * smoothstep(13.0, 8.0, d) * 0.3; vP = p; vec3 q = p + side * position.x * w + dir * position.y * len; gl_Position = show > 0.5 ? projectionMatrix * viewMatrix * vec4(q, 1.0) : vec4(2.0, 2.0, 2.0, 1.0); }`,
      `varying float vA; varying vec2 vQ; varying vec3 vP; ${SKY_GLSL} void main() { vec3 d = normalize(vP - cameraPosition); vec3 c = mix(uHorizon, uZenith, 0.25) * 1.25 + vec3(0.6, 0.68, 0.85) * uFlash; gl_FragColor = vec4(c, vA * clamp(1.0 - vQ.x * vQ.x * 0.6, 0.0, 1.0) * smoothstep(1.0, 0.2, abs(vQ.y))); }`, { uPix: pix });
    const rainM = new THREE.Mesh(quadBox(COUNT[fx], [-1, 1]), rain);
    // Impact crowns on whatever the drops reach
    const SN = SPLASH[fx], sg = new THREE.InstancedBufferGeometry(); sg.setIndex([0, 1, 2, 0, 2, 3]); sg.setAttribute('position', new THREE.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 1, 0], 3)); const sA = new THREE.InstancedBufferAttribute(new Float32Array(SN * 4).fill(-99), 4); sA.setUsage(THREE.DynamicDrawUsage); sg.setAttribute('aS', sA); sg.instanceCount = SN;
    const splash = mk(`attribute vec4 aS; varying vec2 vQ; varying float vT; uniform float uTime; void main() { float t = (uTime - aS.w) / 0.32; vT = t; vec3 R = vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]); float s = 0.025 + 0.055 * sqrt(clamp(t, 0.0, 1.0)); vQ = position.xy; gl_Position = t < 0.0 || t > 1.0 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(aS.xyz + R * position.x * s + vec3(0.0, position.y * s * 1.4, 0.0), 1.0); }`,
      `varying vec2 vQ; varying float vT; ${SKY_GLSL} void main() { float r = length(vec2(vQ.x, vQ.y * 0.9)); float ring = smoothstep(0.22, 0.0, abs(r - 0.7)) * (0.5 + 0.5 * sin(atan(vQ.y, vQ.x) * 9.0)); gl_FragColor = vec4(uHorizon * 1.5, ring * (1.0 - vT) * 0.5); }`);
    const splashM = new THREE.Mesh(sg, splash);
    // Dust, seeds and midges that catch the light between the trees
    const motes = mk(`attribute vec4 aSeed; varying vec2 vQ; varying float vA; ${canopy} uniform vec3 uSunDir; uniform float uTime, uWind; uniform vec2 uWindDir;
      void main() { vec3 B = vec3(18.0, 7.0, 18.0); vec3 p = aSeed.xyz * B + vec3(uWindDir.x * uWind * 1.6, -0.06, uWindDir.y * uWind * 1.6) * uTime; p += vec3(sin(uTime * 0.7 + aSeed.w * 40.0), sin(uTime * 0.9 + aSeed.x * 50.0), cos(uTime * 0.6 + aSeed.y * 60.0)) * 0.28; p = mod(p - cameraPosition + B * 0.5, B) - B * 0.5 + cameraPosition;
        float d = distance(p, cameraPosition), lit = 1.0 - smoothstep(0.05, 0.55, cover(p.xz + uSunDir.xz / max(uSunDir.y, 0.2) * 8.0).r) * 0.85; vec3 R = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), U = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]); float s = 0.0035 + 0.006 * aSeed.w * aSeed.w; vQ = position.xy; vA = lit * smoothstep(0.5, 1.5, d) * smoothstep(9.0, 4.0, d) * (1.0 - uRain * 3.0) * smoothstep(0.03, 0.2, uSunDir.y);
        gl_Position = vA < 0.01 ? vec4(2.0, 2.0, 2.0, 1.0) : projectionMatrix * viewMatrix * vec4(p + R * position.x * s + U * position.y * s, 1.0); }`,
      `varying vec2 vQ; varying float vA; uniform vec3 uSunColor; void main() { gl_FragColor = vec4(uSunColor * 0.05 * vA * smoothstep(1.0, 0.1, length(vQ)), 1.0); }`, {}, true);
    const motesM = new THREE.Mesh(quadBox(Math.max(1, MOTES[fx]), [-1, 1]), motes);
    for (const m of [rainM, splashM, motesM]) { m.frustumCulled = false; m.renderOrder = 8; m.visible = false; }
    return { rainM, splashM, motesM, sA, SN, next: 0, mats: [rain, splash, motes] };
  }, [fx]);
  useEffect(() => () => { [K.rainM, K.splashM, K.motesM].forEach((m) => m.geometry.dispose()); K.mats.forEach((m) => m.dispose()); }, [K]);

  // A forked bolt, redrawn for every strike
  const bolt = useMemo(() => { const m = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, blending: THREE.AdditiveBlending, uniforms: { uB: { value: 0 } }, vertexShader: 'attribute float aE; varying float vE; void main() { vE = aE; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }', fragmentShader: 'varying float vE; uniform float uB; void main() { float k = 1.0 - abs(vE); gl_FragColor = vec4(vec3(0.62, 0.72, 1.0) * uB * (k * k * 1.2 + smoothstep(0.72, 0.95, k) * 14.0), 1.0); }' })); m.frustumCulled = false; m.visible = false; m.renderOrder = 7; m.layers.enable(1); return m; }, []);
  const last = useRef(0);
  const strike = () => {
    const e = env.uEye.value, near = lightning.strength > 0.8, a = Math.random() * 6.283, D = (near ? 260 : 620) + Math.random() * 500, x0 = e.x + Math.cos(a) * D, z0 = e.z + Math.sin(a) * D, rx = -Math.sin(a), rz = Math.cos(a), p: number[] = [], f: number[] = [], idx: number[] = [];
    const run = (u: number, y: number, ang: number, w: number, depth: number) => { const end = depth ? y - 60 - Math.random() * 120 : -10; while (y > end) { const s = 9 + Math.random() * 16, nu = u + Math.sin(ang) * s + (Math.random() - 0.5) * 15, ny = y - Math.abs(Math.cos(ang)) * s, b = p.length / 3; for (const [q, v] of [[u, y], [nu, ny]]) { p.push(x0 + rx * (q - w), v, z0 + rz * (q - w), x0 + rx * (q + w), v, z0 + rz * (q + w)); f.push(-1, 1); } idx.push(b, b + 1, b + 2, b + 1, b + 3, b + 2); u = nu; y = ny; if (depth < 2 && Math.random() < 0.13) run(u, y, ang + (Math.random() < 0.5 ? 1 : -1) * (0.5 + Math.random() * 0.6), w * 0.5, depth + 1); } };
    run(0, 300 + D * 0.25, 0, D * 0.0042, 0);
    bolt.geometry.dispose(); const g = (bolt.geometry = new THREE.BufferGeometry()); g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3)); g.setAttribute('aE', new THREE.Float32BufferAttribute(f, 1)); g.setIndex(idx);
  };

  useFrame(({ gl, camera }) => {
    pix.value = Math.tan(((camera as THREE.PerspectiveCamera).fov * Math.PI) / 360) / (gl.domElement.height * renderScale.value * useGame.getState().settings.scale) * 0.8;
    const s = useGame.getState(), rain = s.inGame ? s.weather.rain : view.weather.rain, e = env.uEye.value, t = wind.uTime.value;
    // nearest roofs keep the rain out
    const list = [...poiBuildings(), ...builtCabins, ...s.structures.filter((c) => c.kind === 'leanto').map((c) => ({ x: c.x, y: groundHeight(c.x, c.z) - 1.9, z: c.z, rot: c.rot, w: 2.6, d: 2 }))].sort((a, b) => Math.hypot(a.x - e.x, a.z - e.z) - Math.hypot(b.x - e.x, b.z - e.z));
    for (let i = 0; i < ROOFS; i++) { const b = list[i]; if (b) { roofs.value[i].set(b.x, b.y, b.z, b.rot); roofDim.value[i].set(b.w / 2 + 0.35, b.d / 2 + 0.35, 3.4); } else roofDim.value[i].set(0, 0, 0); }
    K.rainM.visible = rain > 0.01; K.splashM.visible = rain > 0.04; K.motesM.visible = MOTES[fx] > 0 && rain < 0.1 && env.uSunDir.value.y > 0.03;
    if (rain > 0.04) {
      const A = K.sA.array as Float32Array, per = Math.ceil(K.SN / 20 * rain);
      for (let i = 0; i < per; i++) { const k = K.next = (K.next + 1) % K.SN, a = Math.random() * 6.283, d = 1 + Math.sqrt(Math.random()) * 11, x = e.x + Math.cos(a) * d, z = e.z + Math.sin(a) * d; if (buildingAt(x, z)) continue; A[k * 4] = x; A[k * 4 + 1] = Math.max(groundHeight(x, z), WATER_Y) + 0.005; A[k * 4 + 2] = z; A[k * 4 + 3] = t + Math.random() * 0.05; }
      K.sA.needsUpdate = true;
    }
    if (lightning.t > last.current + 0.3 && s.inGame) strike(); last.current = lightning.t;
    bolt.visible = lightning.t > 0.45; (bolt.material as THREE.ShaderMaterial).uniforms.uB.value = env.uFlash.value * 2.2 * lightning.t;
  });
  return <><primitive object={K.rainM} /><primitive object={K.splashM} /><primitive object={K.motesM} /><primitive object={bolt} /></>;
}
