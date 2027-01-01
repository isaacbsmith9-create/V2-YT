import { useMemo } from 'react';
import * as THREE from 'three';
import { useFrame } from '@react-three/fiber';
import { WATER_Y } from '../game/constants';
import { gfx, useGame } from '../game/store';
import { FALLS, getChunk, getHeight, LAKE, meshHeight, RIVER, riverDistance, riverStones } from '../game/world';
import { clamp, mulberry, smoothstep } from '../game/rng';
import { attachEnv, env, noiseTexture, once, SKY_GLSL } from './gfx/env';
import { RIPPLE_GLSL } from './gfx/surfaces';
import { light } from './Atmosphere';

/** Tiling wave slopes: many directions and lengths summed, so no single ripple repeats to the eye. */
const waveTexture = once(() => {
  const N = 256, r = mulberry(77), H = new Float32Array(N * N);
  const waves = Array.from({ length: 64 }, () => { const k = 1 + Math.floor(Math.pow(r(), 1.7) * 20), a = r() * 6.283; return { x: Math.round(Math.cos(a) * k), y: Math.round(Math.sin(a) * k), p: r() * 6.283 }; }).filter((w) => w.x || w.y);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { let v = 0; for (const w of waves) { const s = Math.sin(((x * w.x + y * w.y) / N) * 6.2832 + w.p), k = Math.hypot(w.x, w.y); v += (1 - Math.abs(s)) * 2 / Math.pow(k, 1.15); } H[y * N + x] = v; }
  const d = new Uint8Array(N * N * 4), at = (x: number, y: number) => H[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) { const i = (y * N + x) * 4; d[i] = clamp(128 + (at(x - 1, y) - at(x + 1, y)) * 210, 0, 255); d[i + 1] = clamp(128 + (at(x, y - 1) - at(x, y + 1)) * 210, 0, 255); d[i + 2] = clamp(H[y * N + x] * 14, 0, 255); d[i + 3] = 255; }
  const t = new THREE.DataTexture(d, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 8; t.needsUpdate = true;
  return t;
});

const WX = -160, WZ = -370, WW = 490, WD = 450;
const mirror = { tex: { value: null as THREE.Texture | null }, on: { value: 0 }, mat: { value: new THREE.Matrix4() } };
let target: THREE.WebGLRenderTarget | null = null;
const cam2 = new THREE.PerspectiveCamera(), plane = new THREE.Plane(), v4 = new THREE.Vector4(), fr = new THREE.Frustum(), box = new THREE.Box3(new THREE.Vector3(WX, -0.3, WZ), new THREE.Vector3(WX + WW, 0.3, WZ + WD)), M = new THREE.Matrix4();
/** True while the mirror view is being drawn, so instanced sets can hand over their wider lists. */
export const reflecting = { value: false };

/** Draw the world upside down in the lake. Skipped entirely when no water could be in view. */
export function renderReflection(gl: THREE.WebGLRenderer, scene: THREE.Scene, cam: THREE.PerspectiveCamera, w: number, h: number) {
  const level = gfx(useGame.getState().settings, 'water');
  cam.updateMatrixWorld(); fr.setFromProjectionMatrix(M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const e = cam.matrixWorld.elements, dx = Math.max(WX - e[12], 0, e[12] - WX - WW), dz = Math.max(WZ - e[14], 0, e[14] - WZ - WD);
  if (!level || Math.hypot(dx, dz) > 60 || e[13] < 0.05 || !fr.intersectsBox(box)) { mirror.on.value = Math.max(0, mirror.on.value - (level ? 0 : 1)); return; }
  const k = [0, 0.34, 0.5, 0.75][level], tw = Math.ceil(w * k), th = Math.ceil(h * k);
  if (!target) target = new THREE.WebGLRenderTarget(tw, th, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
  if (target.width !== tw || target.height !== th) target.setSize(tw, th);
  cam2.fov = cam.fov; cam2.aspect = cam.aspect; cam2.near = cam.near; cam2.far = cam.far; cam2.updateProjectionMatrix(); cam2.layers.set(1);
  cam2.position.set(e[12], -e[13], e[14]);
  const f = new THREE.Vector3(-e[8], e[9], -e[10]), up = new THREE.Vector3(e[4], -e[5], e[6]);
  cam2.up.copy(up); cam2.lookAt(f.add(cam2.position)); cam2.updateMatrixWorld();
  mirror.mat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(cam2.projectionMatrix).multiply(cam2.matrixWorldInverse);
  // Slant the near plane onto the water so nothing below the surface shows
  plane.set(new THREE.Vector3(0, 1, 0), 0.02).applyMatrix4(cam2.matrixWorldInverse); v4.set(plane.normal.x, plane.normal.y, plane.normal.z, plane.constant);
  const p = cam2.projectionMatrix.elements, q = new THREE.Vector4((Math.sign(v4.x) + p[8]) / p[0], (Math.sign(v4.y) + p[9]) / p[5], -1, (1 + p[10]) / p[14]);
  v4.multiplyScalar(2 / v4.dot(q)); p[2] = v4.x; p[6] = v4.y; p[10] = v4.z + 1; p[14] = v4.w; cam2.projectionMatrixInverse.copy(cam2.projectionMatrix).invert();
  const auto = gl.shadowMap.autoUpdate; gl.shadowMap.autoUpdate = false; reflecting.value = true;
  gl.setRenderTarget(target); gl.render(scene, cam2); gl.shadowMap.autoUpdate = auto; reflecting.value = false;
  mirror.tex.value = target.texture; mirror.on.value = 1;
}

const WATER_FS = /* glsl */ `varying vec3 vW; uniform sampler2D uMap, uN, uMirror; uniform vec4 uRect; uniform mat4 uMirrorM; uniform float uMirrorOn, uRain, uDayE; uniform vec3 uEye, uSunE, uSkyE, uLightDir;
  ${SKY_GLSL}${RIPPLE_GLSL}
  vec2 wv(vec2 p) { return texture2D(uN, p).xy * 2.0 - 1.0; }
  void main() {
    vec4 m = texture2D(uMap, (vW.xz - uRect.xy) / uRect.zw); float depth = m.r; if (depth < 0.0) discard;
    vec2 flow = m.gb; float cur = length(flow), t = uTime, white = clamp(m.a - 1.0, 0.0, 1.0), lake = clamp(m.a, 0.0, 1.0);
    vec3 v = cameraPosition - vW; float dist = length(v); v /= dist;
    float gust = texture2D(uNoise, (vW.xz - uWindDir * t * 2.2) * 0.0075).r, blow = uWind * (0.35 + 1.3 * smoothstep(0.3, 0.75, gust));
    // open water: small wind waves riding on a slow swell
    vec2 wd = uWindDir, s1 = wv(vW.xz * 0.031 - wd * t * 0.012), s2 = wv(vW.xz * 0.11 + vec2(0.3, -0.2) * t * 0.05), s3 = wv(vW.xz * 0.37 - wd * t * 0.085), s4 = wv(vW.yx * 0.0 + vW.zx * 0.83 + t * 0.06);
    vec2 open = s1 * (0.05 + blow * 0.2) + s2 * (0.055 + blow * 0.24) + (s3 * 0.055 + s4 * 0.03) * (0.5 + blow * 2.6) * (1.0 - smoothstep(25.0, 160.0, dist));
    // running water: two phases of a texture carried by the current, cross-faded so it never resets
    vec2 run = vec2(0.0); float fw = 0.0;
    if (cur > 0.02) { float p0 = fract(t * 0.45), p1 = fract(t * 0.45 + 0.5), k = abs(p0 * 2.0 - 1.0); vec2 a = vW.xz * 0.2, d = flow * 0.62; run = mix(wv(a - d * p0), wv(a + 0.37 - d * p1), k) * 0.3 + mix(wv(a * 3.1 - d * p0 * 2.6), wv(a * 3.1 + 0.2 - d * p1 * 2.6), k) * 0.2;
      vec2 b = vW.xz * 0.55; float f0 = texture2D(uNoise, b * 0.5 - d * p0 * 0.9).g * texture2D(uNoise, b * 1.7 - d * p0 * 2.6).r, f1 = texture2D(uNoise, b * 0.5 + 0.4 - d * p1 * 0.9).g * texture2D(uNoise, b * 1.7 + 0.1 - d * p1 * 2.6).r; fw = mix(f0, f1, k); }
    vec2 nn = mix(open, run * (0.55 + white * 1.3), clamp(cur, 0.0, 1.0));
    nn *= mix(0.25, 1.0, smoothstep(0.0, 0.5, depth)) / (1.0 + dist * 0.006);
    if (uRain > 0.02 && dist < 55.0) nn += ripples(vW.xz, t, uRain * 0.95) * 0.34 * (1.0 - dist / 55.0);
    nn += (vec2(rh(floor(vW.xz * 9.0) + floor(t * 9.0)), rh(floor(vW.zx * 9.0) - floor(t * 9.0))) - 0.5) * 0.0;
    vec3 n = normalize(vec3(nn.x, 1.0, nn.y)); float nv = max(dot(n, v), 0.0), rough = uRain * 0.2 + blow * 0.06;
    float fres = 0.02 + 0.98 * pow(1.0 - nv, 5.0) * mix(1.0, 0.72, clamp(rough * 3.0, 0.0, 1.0));
    vec3 r = reflect(-v, n); r.y = abs(r.y); vec3 refl = skyBase(r);
    if (uMirrorOn > 0.5) { vec4 c = uMirrorM * vec4(vW.x, 0.0, vW.z, 1.0); vec2 uv = c.xy / c.w + nn * vec2(0.11, 0.2) * smoothstep(0.0, 14.0, dist) * (0.45 + 0.55 * smoothstep(0.0, 1.0, depth)); float ey = smoothstep(0.0, 0.04, uv.y) * smoothstep(1.0, 0.96, uv.y); uv.x = 1.0 - abs(1.0 - abs(uv.x)); refl = mix(refl, texture2D(uMirror, clamp(uv, 0.002, 0.998)).rgb, mix(0.35, 1.0, ey)); }
    else refl = mix(refl, uSkyE * vec3(0.012, 0.017, 0.010) + uSunE * 0.006, smoothstep(0.16, 0.02, r.y + (texture2D(uNoise, r.xz * 2.0).r - 0.5) * 0.12) * 0.85);
    // light entering, scattering back green-brown from peat and silt; green in the thin backlit crests
    vec3 E = uSunE * (0.25 + 0.75 * max(uLightDir.y, 0.0)) + uSkyE;
    vec3 deep = mix(vec3(0.0042, 0.0115, 0.0112), vec3(0.0105, 0.0185, 0.0135), cur) * E, T = exp(-depth * vec3(1.25, 0.62, 0.78) * (1.0 + 0.8 / max(nv, 0.25)));
    vec3 col = deep * (1.0 - T) + uSunE * vec3(0.004, 0.012, 0.009) * max(0.0, dot(n.xz, -uLightDir.xz)) * 2.0;
    vec3 h = normalize(v + uLightDir); float spec = pow(max(dot(n, h), 0.0), mix(900.0, 220.0, clamp(rough * 4.0, 0.0, 1.0))); vec3 glint = uSunE * spec * 7.0 * (0.05 + fres);
    float foam = 0.0; if (cur > 0.02) foam = smoothstep(mix(0.44, 0.17, white), mix(0.62, 0.42, white), fw) * mix(0.05, 1.0, white) * smoothstep(0.15, 0.5, cur);
    float lap = depth - 0.035 - 0.03 * sin(t * 0.9 + texture2D(uNoise, vW.xz * 0.05).r * 14.0); foam += smoothstep(0.05, 0.0, abs(lap)) * smoothstep(0.35, 0.7, texture2D(uNoise, vW.xz * 0.45 + t * 0.01).g) * (0.25 + blow * 0.7) * 0.7;
    foam += smoothstep(0.62, 0.8, gust) * smoothstep(0.55, 0.95, uWind) * smoothstep(0.56, 0.72, texture2D(uNoise, vW.xz * vec2(0.12, 0.3) - wd * t * 0.05).b) * lake * 0.5;
    float a = 1.0 - (T.r + T.g + T.b) / 3.0; a = clamp(a + fres * (1.0 - a), 0.0, 1.0) * smoothstep(0.0, 0.05, depth);
    col = (col * (1.0 - fres) + refl * fres + glint) / max(a, 0.08) * smoothstep(0.0, 0.05, depth); a = max(a, 0.08 * smoothstep(0.0, 0.05, depth));
    foam = clamp(foam, 0.0, 0.92); col = mix(col, E * 0.19, foam); a = max(a, foam);
    gl_FragColor = vec4(applyFog(col, vW - cameraPosition), a);
  }`;

/** One sheet of water over the lake and river. A baked map gives it depth, current, broken water and shoreline. */
export function Water() {
  const lit = useMemo(() => ({ sun: new THREE.Color(), sky: new THREE.Color() }), []);
  const [geo, material] = useMemo(() => {
    const N = 384, data = new Float32Array(N * N * 4), rocks: { x: number; z: number; s: number }[] = [];
    for (let cx = Math.floor(WX / 64); cx <= Math.floor((WX + WW) / 64); cx++) for (let cz = Math.floor(WZ / 64); cz <= Math.floor((WZ + WD) / 64); cz++) if (riverDistance(cx * 64 + 32, cz * 64 + 32) < 60) for (const r of getChunk(cx, cz).rocks) if (riverDistance(r.x, r.z) < 8) rocks.push(r);
    for (const r of riverStones()) rocks.push(r);
    for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) {
      const x = WX + ((i + 0.5) / N) * WW, z = WZ + ((j + 0.5) / N) * WD, k = (j * N + i) * 4; let best = 1e9, fx = 0, fz = 0, along = 0, run = 0;
      for (let s = 0; s < RIVER.length - 1; s++) {
        const [ax, az] = RIVER[s], [bx, bz] = RIVER[s + 1], dx = bx - ax, dz = bz - az, l = Math.hypot(dx, dz), t = clamp(((x - ax) * dx + (z - az) * dz) / (l * l), 0, 1), d = Math.hypot(x - ax - dx * t, z - az - dz * t);
        if (d < best) { best = d; fx = dx / l; fz = dz / l; along = run + t * l; } run += l;
      }
      const inLake = smoothstep(LAKE.r + 10, LAKE.r - 20, Math.hypot(x - LAKE.x, z - LAKE.z)), near = best < 24 || inLake > 0, depth = near ? WATER_Y - getHeight(x, z) : -2;
      // the river quickens through two stony stretches and below the falls
      let white = Math.max(smoothstep(26, 4, Math.hypot(x - FALLS.x - FALLS.dx * 6, z - FALLS.z - FALLS.dz * 6)), smoothstep(22, 8, Math.abs(along - 62)) * 0.8, smoothstep(20, 6, Math.abs(along - 205)) * 0.75) * (1 - inLake);
      for (const r of rocks) { const d = Math.hypot(x - r.x, z - r.z); if (d < r.s * 1.5 + 1.6) { const dn = ((x - r.x) * fx + (z - r.z) * fz) / (d + 0.01); white = Math.max(white, smoothstep(r.s * 1.5 + 1.6, r.s * 0.8, d) * (0.5 + 0.5 * dn) * (1 - inLake)); } }
      const flow = (1 - inLake) * smoothstep(24, 6, best) * (0.55 + white * 0.6);
      data[k] = depth; data[k + 1] = fx * flow; data[k + 2] = fz * flow; data[k + 3] = inLake > 0.5 ? inLake : inLake + (white > 0.02 ? 1 + white : 0);
    }
    const map = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.FloatType); map.minFilter = map.magFilter = THREE.LinearFilter; map.needsUpdate = true;
    noiseTexture();
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, toneMapped: false, vertexShader: 'varying vec3 vW; void main() { vec4 w = modelMatrix * vec4(position, 1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }', fragmentShader: WATER_FS,
      uniforms: { uMap: { value: map }, uN: { value: waveTexture() }, uRect: { value: new THREE.Vector4(WX, WZ, WW, WD) }, uMirror: mirror.tex, uMirrorOn: mirror.on, uMirrorM: mirror.mat, uSunE: { value: lit.sun }, uSkyE: { value: lit.sky }, uLightDir: { value: light.dir } },
    });
    attachEnv(m as never);
    const g = new THREE.PlaneGeometry(WW, WD).rotateX(-Math.PI / 2).translate(WX + WW / 2, WATER_Y, WZ + WD / 2);
    return [g, m] as const;
  }, [lit]);
  useFrame(() => { lit.sun.copy(light.color).multiplyScalar(light.strength); lit.sky.copy(env.uZenith.value).lerp(env.uHorizon.value, 0.5).multiplyScalar(Math.PI * 1.2); });
  return <><mesh geometry={geo} material={material} renderOrder={2} /><Falls /></>;
}

/** White water over the cliff at the head of the river, with its own feeder stream and spray. */
function Falls() {
  const [stream, spray, sm, pm] = useMemo(() => {
    const pos: number[] = [], uv: number[] = [], idx: number[] = []; let n = 0, run = 0, lx = 0, ly = 0, foot = 9;
    const row = (a: number, y: number, w: number, grain = 0.16) => {
      const c0 = -Math.sin(a * 0.11) * 2.2 * smoothstep(12, 30, a); if (n) run += Math.hypot(a - lx, y - ly) * grain; lx = a; ly = y;
      for (let i = 0; i <= 8; i++) { const c = c0 + (i / 8 - 0.5) * w, bow = -Math.pow(Math.abs(i / 4 - 1), 2) * 0.22; pos.push(FALLS.x + FALLS.dx * a - FALLS.dz * c, y + bow, FALLS.z + FALLS.dz * a + FALLS.dx * c); uv.push(i / 8, run); if (n && i) { const k = n * 9 + i; idx.push(k - 10, k - 9, k - 1, k - 9, k, k - 1); } }
      n++;
    };
    const top = (a: number) => meshHeight(FALLS.x + FALLS.dx * a - FALLS.dz * (-Math.sin(a * 0.11) * 2.2 * smoothstep(12, 30, a)), FALLS.z + FALLS.dz * a + FALLS.dx * (-Math.sin(a * 0.11) * 2.2 * smoothstep(12, 30, a)));
    for (let a = 62; a > 15; a -= 2) row(a, top(a) + 0.32, 2.6);
    // Over the edge: an arc that always stays in front of the cliff as it is drawn, across the whole width of the sheet
    const y0 = top(14) + 0.32, face = (y: number) => { for (let a = 0; a < 15; a += 0.25) for (let c = -2.6; c <= 2.6; c += 0.65) if (meshHeight(FALLS.x + FALLS.dx * a - FALLS.dz * c, FALLS.z + FALLS.dz * a + FALLS.dx * c) > y) return a; return 14; };
    let front = 14; for (let i = 0; i <= 20; i++) { const t = i / 20, y = y0 - t * t * (y0 + 0.5); front = Math.min(front - 0.03, 13.6 - Math.sqrt(t) * 2.6, face(y - 0.35) - 0.4); row(front, y, 2.9 + t * 1.9, 0.055); }
    foot = front;
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
    const m = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, side: THREE.DoubleSide, toneMapped: false, uniforms: { uSunE: { value: lightE.sun }, uSkyE: { value: lightE.sky } },
      vertexShader: 'varying vec3 vW, vN; varying vec2 vU; void main() { vU = uv; vN = normal; vW = position; gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0); }',
      fragmentShader: `varying vec3 vW, vN; varying vec2 vU; uniform vec3 uSunE, uSkyE; ${SKY_GLSL}
        void main() { float drop = smoothstep(0.85, 0.35, abs(normalize(vN).y)); vec2 p = vec2(vU.x * 0.55, vU.y - uTime * 0.27);
          float a = texture2D(uNoise, p * vec2(2.0, 1.0)).r, b = texture2D(uNoise, p * vec2(5.0, 2.3) + 0.3).g, c = texture2D(uNoise, p * vec2(9.0, 5.0)).b; float f = a * 0.45 + b * 0.35 + c * 0.25, edge = smoothstep(0.0, 0.16, vU.x) * smoothstep(1.0, 0.84, vU.x);
          float w = smoothstep(mix(0.55, 0.3, drop), mix(0.75, 0.62, drop), f * (0.6 + 0.4 * edge)); vec3 E = uSunE * 0.55 + uSkyE; vec3 body = mix(vec3(0.012, 0.02, 0.018) * E + skyBase(vec3(0.0, 1.0, 0.0)) * 0.08, E * 0.2, w);
          gl_FragColor = vec4(applyFog(body, vW - cameraPosition), clamp(edge * mix(0.72, 1.0, w) * smoothstep(0.1, 0.35, f + w), 0.0, 1.0)); }` });
    attachEnv(m as never);
    const R = mulberry(8), sp = new Float32Array(90 * 4); for (let i = 0; i < 90; i++) { sp[i * 4] = (R() - 0.5) * 5; sp[i * 4 + 1] = R(); sp[i * 4 + 2] = R() * 6; sp[i * 4 + 3] = R(); }
    const q = new THREE.InstancedBufferGeometry(); q.index = new THREE.PlaneGeometry(1, 1).index; q.setAttribute('position', new THREE.PlaneGeometry(1, 1).attributes.position); q.setAttribute('uv', new THREE.PlaneGeometry(1, 1).attributes.uv); q.setAttribute('aS', new THREE.InstancedBufferAttribute(sp, 4)); q.instanceCount = 90;
    const s = new THREE.ShaderMaterial({ transparent: true, depthWrite: false, toneMapped: false, uniforms: { uSunE: { value: lightE.sun }, uSkyE: { value: lightE.sky }, uO: { value: new THREE.Vector3(FALLS.x + FALLS.dx * foot, 0.2, FALLS.z + FALLS.dz * foot) }, uD: { value: new THREE.Vector2(FALLS.dx, FALLS.dz) } },
      vertexShader: 'attribute vec4 aS; varying vec2 vU; varying float vA; varying vec3 vW; uniform float uTime; uniform vec3 uO; uniform vec2 uD; void main() { vU = uv; float t = fract(uTime * (0.16 + aS.w * 0.12) + aS.y); vec3 c = uO + vec3(-uD.y, 0.0, uD.x) * aS.x * (1.0 + t) - vec3(uD.x, 0.0, uD.y) * (t * 6.0 + aS.z * 0.4) + vec3(0.0, 0.3 + (1.0 - pow(1.0 - t, 2.0)) * (1.6 + aS.w * 2.2), 0.0); vA = smoothstep(0.0, 0.15, t) * (1.0 - t); vec4 mv = viewMatrix * vec4(c, 1.0); mv.xy += position.xy * (1.4 + t * 4.5); vW = c; gl_Position = projectionMatrix * mv; }',
      fragmentShader: `varying vec2 vU; varying float vA; varying vec3 vW; uniform vec3 uSunE, uSkyE; ${SKY_GLSL} void main() { float d = length(vU - 0.5) * 2.0, n = texture2D(uNoise, vU * 0.35 + vW.xy * 0.03).r; float a = smoothstep(1.0, 0.1, d) * smoothstep(0.25, 0.8, n) * vA * 0.28; gl_FragColor = vec4(applyFog((uSunE * 0.45 + uSkyE) * 0.17, vW - cameraPosition), a); }` });
    attachEnv(s as never);
    return [g, q, m, s] as const;
  }, []);
  useFrame(() => { lightE.sun.copy(light.color).multiplyScalar(light.strength); lightE.sky.copy(env.uZenith.value).lerp(env.uHorizon.value, 0.5).multiplyScalar(Math.PI * 1.2); });
  return <><mesh geometry={stream} material={sm} renderOrder={3} /><mesh geometry={spray} material={pm} renderOrder={6} frustumCulled={false} /></>;
}
const lightE = { sun: new THREE.Color(), sky: new THREE.Color() };
