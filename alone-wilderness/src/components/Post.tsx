// The camera: draws the world in high dynamic range, then adds contact shade, light shafts and bloom and develops the picture.
import { useEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { gfx, useGame } from '../game/store';
import { env, noiseTexture } from './gfx/env';
import { light } from './Atmosphere';
import { renderReflection } from './Water';
import { frameStats, renderScale } from './gfx/quality';

const VS = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
const pass = (fragmentShader: string, uniforms: Record<string, THREE.IUniform>, defines = {}) => new THREE.ShaderMaterial({ vertexShader: VS, fragmentShader, uniforms, defines, depthTest: false, depthWrite: false, toneMapped: false });
const u = <T,>(value: T) => ({ value });

const DEPTH = /* glsl */ `uniform sampler2D tDepth; uniform vec2 uNF; float lin(vec2 p) { float z = texture2D(tDepth, p).r; return uNF.x * uNF.y / (uNF.y - z * (uNF.y - uNF.x)); }`;

// r: light in the air, g: contact shade, b: distance
const AIR = /* glsl */ `varying vec2 vUv; ${DEPTH}\n#include <packing>\n
  uniform vec2 uProj, uTexel; uniform mat4 uCam, uM0, uM1; uniform sampler2D tS0, tS1, uNoise; uniform vec3 uDir; uniform float uTime, uFogD, uMist, uFogY; uniform vec2 uWindDir;
  vec3 at(vec2 p, float z) { return vec3((p * 2.0 - 1.0) * uProj * z, -z); }
  float ign(vec2 p) { return fract(52.9829189 * fract(dot(p, vec2(0.06711056, 0.00583715)))); }
  void main() {
    float z = lin(vUv), ao = 1.0, air = 0.0, n = ign(gl_FragCoord.xy); vec3 p = at(vUv, z);
    #ifdef AO
    if (z < 60.0) {
      vec2 o = uTexel; float zr = lin(vUv + vec2(o.x, 0)), zl = lin(vUv - vec2(o.x, 0)), zu = lin(vUv + vec2(0, o.y)), zd = lin(vUv - vec2(0, o.y));
      vec3 dx = abs(zr - z) < abs(z - zl) ? at(vUv + vec2(o.x, 0), zr) - p : p - at(vUv - vec2(o.x, 0), zl), dy = abs(zu - z) < abs(z - zd) ? at(vUv + vec2(0, o.y), zu) - p : p - at(vUv - vec2(0, o.y), zd);
      vec3 N = normalize(cross(dx, dy)); float R = 0.55 + z * 0.02, occ = 0.0;
      for (int i = 0; i < AO; i++) { float a = (float(i) + n) * 2.39996, r = sqrt((float(i) + 0.5) / float(AO)); vec2 q = vUv + vec2(cos(a), sin(a)) * r * R / (z * uProj * 2.0); float zq = lin(q); vec3 v = at(q, zq) - p; float l = dot(v, v); occ += max(0.0, dot(v, N) - 0.02 * z * 0.12 - 0.015) / (l + 0.02) * smoothstep(R * R * 2.2, 0.0, l); }
      ao = mix(clamp(1.0 - occ * 2.1 * R / float(AO), 0.0, 1.0), 1.0, smoothstep(30.0, 60.0, z)); }
    #endif
    #ifdef SHAFTS
    { vec3 dir = mat3(uCam) * p; float len = length(dir); dir /= len; vec3 eye = uCam[3].xyz; float far = min(len, 64.0), dt = far / float(SHAFTS);
      for (int i = 0; i < SHAFTS; i++) { float t = (float(i) + n) * dt; vec3 w = eye + dir * t; vec3 c = (uM0 * vec4(w, 1.0)).xyz; float s = 1.0;
        if (all(lessThan(abs(c.xy - 0.5), vec2(0.495))) && c.z < 1.0) s = step(c.z - 0.001, unpackRGBAToDepth(texture2D(tS0, c.xy)));
        else { c = (uM1 * vec4(w, 1.0)).xyz; if (all(lessThan(abs(c.xy - 0.5), vec2(0.495))) && c.z < 1.0) s = step(c.z - 0.002, unpackRGBAToDepth(texture2D(tS1, c.xy))); }
        vec3 q = w - vec3(uWindDir.x, 0.05, uWindDir.y) * uTime * 0.35; float d = texture2D(uNoise, q.xz * 0.021 + q.y * 0.013).r * 0.6 + texture2D(uNoise, q.xz * 0.07 + q.y * 0.05).g * 0.4;
        air += s * mix(1.0, smoothstep(0.25, 0.8, d) * 1.7, 0.35 + uMist * 0.6) * exp(-max(0.0, w.y - uFogY) * 0.035) * exp(-t * (0.012 + uFogD)) * dt; }
      float mu = dot(dir, uDir), g = 0.62; air *= (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5) * 0.0796; }
    #endif
    gl_FragColor = vec4(air, ao, z, 1.0); }`;
const SMOOTH = /* glsl */ `varying vec2 vUv; uniform sampler2D tA; uniform vec2 uTexel;
  void main() { vec4 c = texture2D(tA, vUv); vec3 s = vec3(0.0); float w = 0.0; for (int y = -2; y < 2; y++) for (int x = -2; x < 2; x++) { vec4 q = texture2D(tA, vUv + (vec2(x, y) + 0.5) * uTexel); float k = exp(-abs(q.b - c.b) / (0.04 * c.b + 0.05)) + 1e-3; s += q.rgb * vec3(k, k, 0.0); w += k; } gl_FragColor = vec4(s.rg / w, c.b, 1.0); }`;
const DOWN = /* glsl */ `varying vec2 vUv; uniform sampler2D tA; uniform vec2 uTexel; uniform float uFirst;
  vec3 s(vec2 o) { vec3 c = min(texture2D(tA, vUv + o * uTexel).rgb, vec3(24.0)); return uFirst > 0.5 ? c / (1.0 + max(c.r, max(c.g, c.b)) * 0.12) : c; }
  void main() { vec3 c = s(vec2(0)) * 0.25 + (s(vec2(-1, -1)) + s(vec2(1, -1)) + s(vec2(-1, 1)) + s(vec2(1, 1))) * 0.125 + (s(vec2(-2, 0)) + s(vec2(2, 0)) + s(vec2(0, 2)) + s(vec2(0, -2))) * 0.0625; gl_FragColor = vec4(c, 1.0); }`;
const UP = /* glsl */ `varying vec2 vUv; uniform sampler2D tA, tB; uniform vec2 uTexel;
  void main() { vec3 c = vec3(0.0); for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) c += texture2D(tA, vUv + vec2(x, y) * uTexel).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0); gl_FragColor = vec4(c / 16.0 * 0.62 + texture2D(tB, vUv).rgb * 0.38, 1.0); }`;
const FINAL = /* glsl */ `varying vec2 vUv; uniform sampler2D tColor, tAir, tBloom; uniform vec2 uTexel, uAirTexel; uniform vec3 uShaft; uniform float uExposure, uTime, uSharp, uNight, uHurt; ${DEPTH}
  vec3 agxC(vec3 x) { vec3 a = x * x, b = a * a; return 15.5 * b * a - 40.14 * b * x + 31.96 * b - 6.868 * a * x + 0.4298 * a + 0.1191 * x - 0.00232; }
  vec3 agx(vec3 c) { const mat3 A = mat3(0.856627153315983, 0.137318972929847, 0.11189821299995, 0.0951212405381588, 0.761241990602591, 0.0767994186031903, 0.0482516061458583, 0.101439036467562, 0.811302368396859);
    const mat3 B = mat3(1.1271005818144368, -0.1413297634984383, -0.14132976349843826, -0.11060664309660323, 1.157823702216272, -0.11060664309660294, -0.016493938717834573, -0.016493938717834257, 1.2519364065950405);
    const mat3 I = mat3(0.6274, 0.0691, 0.0164, 0.3293, 0.9195, 0.0880, 0.0433, 0.0113, 0.8956), O = mat3(1.6605, -0.1246, -0.0182, -0.5876, 1.1329, -0.1006, -0.0728, -0.0083, 1.1187);
    c = A * (I * c); c = clamp((log2(max(c, 1e-10)) + 12.47393) / 16.5, 0.0, 1.0); c = agxC(c);
    // a firmer print: a little more contrast and colour than the base curve
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = clamp(pow(max(vec3(0.0), c), vec3(1.2)), 0.0, 1.0); c = mix(c, c * c * (3.0 - 2.0 * c), 0.3); l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = l + 0.95 * (c - l);
    c = B * c; c = pow(max(vec3(0.0), c), vec3(2.2)); return clamp(O * c, 0.0, 1.0); }
  float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
  void main() {
    vec3 c = texture2D(tColor, vUv).rgb;
    if (uSharp > 0.0) { vec3 a = texture2D(tColor, vUv + vec2(uTexel.x, 0)).rgb, b = texture2D(tColor, vUv - vec2(uTexel.x, 0)).rgb, d = texture2D(tColor, vUv + vec2(0, uTexel.y)).rgb, e = texture2D(tColor, vUv - vec2(0, uTexel.y)).rgb; vec3 lo = min(c, min(min(a, b), min(d, e))), hi = max(c, max(max(a, b), max(d, e))); c = clamp(c + (c * 4.0 - a - b - d - e) * uSharp, lo, hi); }
    #ifdef AIR
    { float z = lin(vUv); vec2 f = vUv / uAirTexel - 0.5, i = floor(f); f -= i; vec2 s = vec2(0.0); float w = 0.0;
      for (int k = 0; k < 4; k++) { vec2 o = vec2(k & 1, k >> 1); vec3 q = texture2D(tAir, (i + o + 0.5) * uAirTexel).rgb; float g = (o.x > 0.5 ? f.x : 1.0 - f.x) * (o.y > 0.5 ? f.y : 1.0 - f.y); g = (g + 0.01) / (0.02 + abs(q.b - z) / z); s += q.rg * g; w += g; } s /= w;
      float lum = dot(c, vec3(0.3, 0.59, 0.11)) * uExposure; c *= mix(s.g, 1.0, smoothstep(0.25, 1.6, lum) * 0.75); c += uShaft * s.r; }
    #endif
    #ifdef BLOOM
      c = mix(c, texture2D(tBloom, vUv).rgb, 0.055);
    #endif
    vec2 q = vUv - 0.5; c *= 1.0 - dot(q, q) * 0.5;
    // eyes lose colour in the dark
    float l = dot(c, vec3(0.2126, 0.7152, 0.0722)); c = mix(c, l * vec3(0.72, 0.95, 1.22), uNight * 0.6 * smoothstep(0.05, 0.0, l));
    c = agx(c * uExposure); c = mix(c, vec3(dot(c, vec3(0.3, 0.59, 0.11))) * vec3(1.05, 0.9, 0.88), uHurt);
    c = mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
    float gr = h(gl_FragCoord.xy + fract(uTime * 7.0) * 61.0) - 0.5; c += gr * mix(0.006, 0.02, uNight); gl_FragColor = vec4(c, 1.0); }`;

export function Post() {
  const { gl, scene, camera, size } = useThree();
  const q = useGame((s) => s.settings.quality), fx = useGame((s) => gfx(s.settings, 'effects')), shadows = useGame((s) => gfx(s.settings, 'shadows'));
  const samples = [0, 2, 4, 4][q], ao = [0, 0, 10, 16][fx], shafts = shadows ? [0, 10, 18, 28][fx] : 0, bloom = fx > 0;
  const K = useMemo(() => {
    const half = { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    const main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    main.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    const airA = new THREE.WebGLRenderTarget(4, 4, half), airB = new THREE.WebGLRenderTarget(4, 4, half), chain = Array.from({ length: 5 }, () => new THREE.WebGLRenderTarget(4, 4, half)), ups = Array.from({ length: 4 }, () => new THREE.WebGLRenderTarget(4, 4, half));
    for (const t of [airA, airB]) t.texture.minFilter = t.texture.magFilter = THREE.NearestFilter;
    const nf = u(new THREE.Vector2()), depth = u(main.depthTexture);
    const air = pass(AIR, { tDepth: depth, uNF: nf, uProj: u(new THREE.Vector2()), uTexel: u(new THREE.Vector2()), uCam: u(new THREE.Matrix4()), uM0: u(new THREE.Matrix4()), uM1: u(new THREE.Matrix4()), tS0: u(null), tS1: u(null), uNoise: u(noiseTexture()), uDir: u(light.dir), uTime: env.uTime, uFogD: env.uFogD, uMist: env.uMist, uFogY: env.uFogY, uWindDir: env.uWindDir }, { ...(ao ? { AO: ao } : {}), ...(shafts ? { SHAFTS: shafts } : {}) });
    const smooth = pass(SMOOTH, { tA: u(airA.texture), uTexel: u(new THREE.Vector2()) });
    const down = pass(DOWN, { tA: u(null), uTexel: u(new THREE.Vector2()), uFirst: u(0) }), up = pass(UP, { tA: u(null), tB: u(null), uTexel: u(new THREE.Vector2()) });
    const useAir = ao > 0 || shafts > 0;
    const final = pass(FINAL, { tColor: u(main.texture), tAir: u(airB.texture), tBloom: u(ups[0].texture), tDepth: depth, uNF: nf, uTexel: u(new THREE.Vector2()), uAirTexel: u(new THREE.Vector2()), uShaft: u(new THREE.Color()), uExposure: u(1), uTime: env.uTime, uSharp: u(0), uNight: u(0), uHurt: u(0) }, { ...(useAir ? { AIR: '' } : {}), ...(bloom ? { BLOOM: '' } : {}) });
    const tri = new THREE.Mesh(new THREE.BufferGeometry().setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)).setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2)), final);
    tri.frustumCulled = false; const quad = new THREE.Scene(); quad.add(tri);
    return { main, airA, airB, chain, ups, air, smooth, down, up, final, tri, quad, cam: new THREE.Camera(), useAir };
  }, [samples, ao, shafts, bloom]);
  useEffect(() => () => { K.main.depthTexture?.dispose(); [K.main, K.airA, K.airB, ...K.chain, ...K.ups].forEach((t) => t.dispose()); [K.air, K.smooth, K.down, K.up, K.final].forEach((m) => m.dispose()); K.tri.geometry.dispose(); }, [K]);
  useEffect(() => { gl.toneMapping = THREE.NoToneMapping; gl.shadowMap.type = THREE.PCFShadowMap; gl.setPixelRatio(Math.min(window.devicePixelRatio, [1, 1.5, 2, 2][q])); }, [gl, q, size]);
  const dims = useRef(''), buf = useMemo(() => new THREE.Vector2(), []);

  useFrame(() => {
    const cam = camera as THREE.PerspectiveCamera, s = useGame.getState();
    gl.getDrawingBufferSize(buf);
    const w = Math.max(8, Math.round(buf.x * renderScale.value * s.settings.scale)), h = Math.max(8, Math.round(buf.y * renderScale.value * s.settings.scale)), hw = Math.ceil(w / 2), hh = Math.ceil(h / 2);
    const key = `${w}x${h}:${K.main.texture.uuid}`;
    if (dims.current !== key) {
      dims.current = key; K.main.setSize(w, h); K.airA.setSize(hw, hh); K.airB.setSize(hw, hh);
      let a = hw, b = hh; K.chain.forEach((t, i) => { t.setSize(a, b); K.ups[i]?.setSize(a, b); a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); });
    }
    const draw = (m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null) => { K.tri.material = m; gl.setRenderTarget(to); gl.render(K.quad, K.cam); };
    cam.updateMatrixWorld(); gl.info.autoReset = false; frameStats.calls = gl.info.render.calls; frameStats.tris = gl.info.render.triangles; frameStats.scene = scene; frameStats.gl = gl; gl.info.reset();
    gl.shadowMap.enabled = shadows > 0;
    gl.setRenderTarget(K.main); gl.render(scene, cam);
    // The mirror view for next frame's water reuses this frame's shadows
    renderReflection(gl, scene, cam, w, h);
    const A = K.air.uniforms, F = K.final.uniforms, th = Math.tan(THREE.MathUtils.degToRad(cam.fov) / 2);
    A.uNF.value.set(cam.near, cam.far);
    if (K.useAir) {
      A.uProj.value.set(th * cam.aspect, th); A.uTexel.value.set(1 / hw, 1 / hh); A.uCam.value.copy(cam.matrixWorld);
      if (light.near?.shadow.map && light.far?.shadow.map) { A.tS0.value = light.near.shadow.map.texture; A.tS1.value = light.far.shadow.map.texture; A.uM0.value.copy(light.near.shadow.matrix); A.uM1.value.copy(light.far.shadow.matrix); }
      draw(K.air, K.airA); K.smooth.uniforms.uTexel.value.set(1 / hw, 1 / hh); draw(K.smooth, K.airB);
    }
    if (bloom) {
      const D = K.down.uniforms, U = K.up.uniforms; let src: THREE.WebGLRenderTarget = K.main;
      K.chain.forEach((t, i) => { D.tA.value = src.texture; D.uTexel.value.set(1 / src.width, 1 / src.height); D.uFirst.value = i === 0 ? 1 : 0; draw(K.down, t); src = t; });
      for (let i = 3; i >= 0; i--) { U.tA.value = src.texture; U.tB.value = K.chain[i].texture; U.uTexel.value.set(1 / src.width, 1 / src.height); draw(K.up, K.ups[i]); src = K.ups[i]; }
    }
    const mist = env.uMist.value, sunny = light.dir.y;
    F.uTexel.value.set(1 / w, 1 / h); F.uAirTexel.value.set(1 / hw, 1 / hh); F.uExposure.value = light.exposure;
    F.uShaft.value.copy(light.color).multiplyScalar(light.strength * (0.0007 + light.cover * 0.0022 + env.uFogD.value * 0.1 + mist * 0.007) * (1.3 - sunny * 0.7));
    F.uSharp.value = [0.04, 0.09, 0.1, 0.1][q] + (w < buf.x * 0.9 ? 0.08 : 0); F.uNight.value = THREE.MathUtils.smoothstep(-env.uSunDir.value.y, 0.02, 0.2);
    F.uHurt.value = s.inGame ? THREE.MathUtils.clamp((32 - s.vitals.health) / 60, 0, 0.45) : 0;
    draw(K.final, null);
    frameStats.onFrame?.(gl.domElement);
  }, 1);
  return null;
}
