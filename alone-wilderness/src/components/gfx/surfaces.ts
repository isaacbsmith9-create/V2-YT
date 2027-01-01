// Ten tiling surface materials, generated on the GPU at start-up into two texture arrays:
//   A = colour + height,  N = normal.xy + roughness + occlusion.
import * as THREE from 'three';
import { attachEnv, once } from './env';

export const L = { litter: 0, moss: 1, dirt: 2, gravel: 3, rock: 4, bark: 5, smoothBark: 6, wood: 7, cloth: 8, sand: 9 } as const;
const LAYERS = 10;
const surfA = { value: null as THREE.Texture | null }, surfN = { value: null as THREE.Texture | null };

const GEN = /* glsl */ `
precision highp float; varying vec2 vUv; uniform int uLayer;
float h1(vec2 p, float P, float s) { p = mod(p, P); return fract(sin(dot(p, vec2(127.1, 311.7)) + s * 17.31) * 43758.5453); }
vec2 h2(vec2 p, float P, float s) { return vec2(h1(p, P, s), h1(p, P, s + 3.7)); }
float vn(vec2 u, float P, float s) { vec2 p = u * P, i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(h1(i, P, s), h1(i + vec2(1, 0), P, s), f.x), mix(h1(i + vec2(0, 1), P, s), h1(i + vec2(1, 1), P, s), f.x), f.y); }
float fb(vec2 u, float P, float s) { float a = 0.5, v = 0.0, n = 0.0; for (int i = 0; i < 6; i++) { v += a * vn(u, P, s); n += a; a *= 0.52; P *= 2.0; s += 5.0; } return v / n; }
// x: nearest distance, y: second nearest, z: cell id
vec3 wor(vec2 u, vec2 P, float s, float jit) { vec2 p = u * P, i = floor(p), f = fract(p); vec3 r = vec3(8.0, 8.0, 0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 g = vec2(x, y), q = mod(i + g, P); vec2 o = vec2(h1(q, 4096.0, s), h1(q, 4096.0, s + 9.0)) * jit + 0.5 * (1.0 - jit); float d = length(g + o - f);
    if (d < r.x) { r.y = r.x; r.x = d; r.z = h1(q, 4096.0, s + 21.0); } else if (d < r.y) r.y = d; } return r; }
// strewn needles and twigs: returns mask, rounded height, id
vec3 strew(vec2 u, float P, float len, float wid, float s, float dens) { vec2 p = u * P, i = floor(p), f = fract(p); vec3 r = vec3(0.0);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) for (int k = 0; k < 2; k++) { vec2 g = vec2(x, y); float ss = s + float(k) * 41.0, id = h1(i + g, P, ss + 2.0); if (id > dens) continue;
    vec2 c = g + h2(i + g, P, ss) - f; float a = h1(i + g, P, ss + 5.0) * 6.283; vec2 d = vec2(cos(a), sin(a)); float L1 = len * (0.5 + 0.5 * h1(i + g, P, ss + 7.0));
    vec2 q = -c; float t = clamp(dot(q, d), -L1, L1); vec2 bow = vec2(-d.y, d.x) * (t * t / L1) * 0.18 * (id - 0.5); float dd = length(q - d * t - bow) / wid; float m = smoothstep(1.0, 0.55, dd);
    if (m * (0.3 + id) > r.x * (0.3 + r.z)) r = vec3(m, sqrt(max(0.0, 1.0 - dd * dd)), id / dens); } return r; }
vec4 litter(vec2 u) {
  float b = fb(u, 6.0, 1.0), f = fb(u, 32.0, 2.0); vec3 c = mix(vec3(0.028, 0.019, 0.012), vec3(0.075, 0.05, 0.03), f * 0.7 + b * 0.4); float h = 0.12 + b * 0.16 + f * 0.1;
  for (int i = 0; i < 6; i++) { float s = float(i) * 13.0 + 60.0; vec3 n = strew(u, 26.0 + float(i) * 7.0, 0.85, 0.05, s, 0.85); float k = n.z;
    vec3 nc = mix(vec3(0.042, 0.025, 0.013), vec3(0.13, 0.078, 0.04), k * k); nc = mix(nc, vec3(0.055, 0.065, 0.025), step(0.9, fract(k * 7.3)) * 0.8); c = mix(c * mix(1.0, 0.8, smoothstep(0.0, 0.4, n.x)), nc * (0.6 + 0.5 * n.y), n.x); h = mix(h, h + 0.035 + n.y * 0.035, n.x); }
  // old leaves, ragged and half rotted
  for (int i = 0; i < 2; i++) { float s = 31.0 + float(i) * 7.0; vec2 q = u + (vec2(vn(u, 32.0, s), vn(u, 32.0, s + 1.0)) - 0.5) * 0.045; vec3 lf = wor(q, vec2(9.0 + float(i) * 6.0), s, 1.0); if (lf.z > 0.72) { float rag = vn(u, 64.0, s + 2.0), m = smoothstep(0.3, 0.26, lf.x + rag * 0.14) * step(0.28, rag + lf.x * 0.4); vec3 lc = mix(vec3(0.055, 0.034, 0.017), vec3(0.135, 0.085, 0.035), fract(lf.z * 31.0)); c = mix(c, lc * (0.55 + 0.9 * fb(u, 64.0, 8.0)), m * 0.85); h = mix(h, h + 0.07, m); } }
  vec3 tw = strew(u, 9.0, 0.85, 0.02, 7.0, 0.3); c = mix(c, vec3(0.062, 0.045, 0.032) * (0.6 + 0.6 * tw.y) * (0.7 + 0.5 * f), tw.x); h = mix(h, 0.62 + tw.y * 0.3, tw.x);
  return vec4(c, h); }
vec4 moss(vec2 u) {
  float b = fb(u, 5.0, 11.0), f = fb(u, 48.0, 12.0); vec3 w = wor(u, vec2(46.0), 13.0, 1.0), w2 = wor(u, vec2(19.0), 14.0, 1.0);
  float h = 0.2 + b * 0.35 + (1.0 - w.x) * 0.16 + (1.0 - w2.x) * 0.14 + f * 0.1;
  vec3 c = mix(vec3(0.03, 0.038, 0.012), vec3(0.105, 0.125, 0.036), smoothstep(0.3, 0.85, h)); c = mix(c, vec3(0.13, 0.115, 0.045), smoothstep(0.55, 0.8, fb(u, 9.0, 19.0)) * 0.55);
  for (int i = 0; i < 4; i++) { vec3 n = strew(u, 30.0 + float(i) * 6.0, 0.8, 0.055, 80.0 + float(i) * 9.0, 0.6); vec3 nc = mix(vec3(0.05, 0.07, 0.018), vec3(0.17, 0.165, 0.06), n.z); c = mix(c, nc * (0.6 + 0.5 * n.y), n.x * 0.85); h += n.x * n.y * 0.06; }
  return vec4(c, h); }
float pebbles(vec2 u, float P, float s, float fill, out float id, out float m) { vec2 wu = u + (vec2(vn(u, P * 2.0, s), vn(u, P * 2.0, s + 1.0)) - 0.5) * 0.35 / P; vec3 w = wor(wu, vec2(P), s, 0.85); id = w.z; float r = 0.5 * (0.55 + 0.45 * fract(w.z * 13.0)); float edge = min(r - w.x, (w.y - w.x) * 0.55); m = smoothstep(0.0, 0.05, edge) * step(1.0 - fill, fract(w.z * 7.7)); return sqrt(clamp(edge / r, 0.0, 1.0)) * m; }
vec3 stoneCol(float id) { vec3 a = mix(vec3(0.1, 0.1, 0.098), vec3(0.27, 0.255, 0.23), fract(id * 5.0)); a = mix(a, vec3(0.2, 0.15, 0.11), step(0.72, fract(id * 11.0)) * 0.7); return 0.72 * mix(a, vec3(0.07, 0.078, 0.082), step(0.8, fract(id * 23.0)) * 0.7); }
vec4 dirt(vec2 u) {
  float b = fb(u, 4.0, 21.0), f = fb(u, 40.0, 22.0); vec3 c = mix(vec3(0.055, 0.038, 0.025), vec3(0.135, 0.096, 0.063), b * 0.6 + f * 0.5); float h = 0.25 + b * 0.35 + f * 0.16, id, m;
  float p = pebbles(u, 22.0, 23.0, 0.3, id, m); c = mix(c, stoneCol(id) * 0.8, m); h += p * 0.16; p = pebbles(u, 60.0, 24.0, 0.35, id, m); c = mix(c, stoneCol(id) * 0.75, m); h += p * 0.06;
  vec3 n = strew(u, 24.0, 0.7, 0.045, 25.0, 0.25); c = mix(c, vec3(0.16, 0.1, 0.05), n.x); h += n.x * 0.04; return vec4(c, h); }
vec4 gravel(vec2 u) {
  float f = fb(u, 50.0, 31.0), id, m; vec3 c = mix(vec3(0.07, 0.06, 0.048), vec3(0.15, 0.13, 0.1), f); float h = 0.1 + f * 0.08;
  for (int i = 0; i < 4; i++) { float P = i == 0 ? 44.0 : i == 1 ? 27.0 : i == 2 ? 15.0 : 7.0, am = i == 0 ? 0.1 : i == 1 ? 0.18 : i == 2 ? 0.32 : 0.55, fl = i == 0 ? 0.9 : i == 1 ? 0.7 : i == 2 ? 0.5 : 0.26; float p = pebbles(u + float(i) * 0.137, P, 33.0 + float(i) * 4.0, fl, id, m);
    vec3 sc = stoneCol(id) * (0.72 + 0.5 * fb(u, 36.0, 39.0 + id)); sc *= 0.6 + 0.4 * smoothstep(0.0, 0.5, p); c = mix(c * (1.0 - 0.3 * m), sc, m); h = mix(h, h * 0.4 + 0.1 + p * am, m); } return vec4(c, h); }
vec4 rock(vec2 u) {
  vec2 wp = u + (vec2(fb(u, 4.0, 41.0), fb(u, 4.0, 42.0)) - 0.5) * 0.3; float b = fb(wp, 3.0, 43.0), f = fb(u, 24.0, 44.0), rg = 1.0 - abs(fb(wp, 7.0, 45.0) * 2.0 - 1.0);
  vec3 w = wor(wp, vec2(4.0, 6.0), 46.0, 1.0), w2 = wor(wp + 0.3, vec2(11.0, 15.0), 47.0, 1.0); float cr = smoothstep(0.0, 0.06, w.y - w.x), cr2 = smoothstep(0.0, 0.09, w2.y - w2.x);
  float step1 = floor(w.z * 5.0) / 5.0, h = 0.2 + b * 0.28 + step1 * 0.18 + rg * 0.14 + f * 0.1; h *= mix(0.55, 1.0, cr) * mix(0.86, 1.0, cr2);
  vec3 c = mix(vec3(0.105, 0.104, 0.1), vec3(0.25, 0.243, 0.225), b * 0.55 + f * 0.5); c *= 0.86 + 0.22 * w.z; c = mix(c, vec3(0.19, 0.155, 0.115), smoothstep(0.5, 0.78, fb(u, 6.0, 48.0)) * 0.5); c *= mix(0.45, 1.0, cr) * mix(0.72, 1.0, cr2);
  float li = smoothstep(0.58, 0.66, fb(u, 12.0, 49.0)) * smoothstep(0.35, 0.6, fb(u, 44.0, 50.0)); c = mix(c, mix(vec3(0.25, 0.27, 0.2), vec3(0.2, 0.19, 0.07), step(0.5, w.z)), li * 0.55); return vec4(c * 0.62, h); }
vec4 bark(vec2 u) {
  vec2 wp = u + vec2((fb(u, 5.0, 51.0) - 0.5) * 0.14, (fb(u, 4.0, 52.0) - 0.5) * 0.2); vec3 w = wor(wp, vec2(9.0, 3.0), 53.0, 0.95), w2 = wor(wp + 0.21, vec2(20.0, 9.0), 54.0, 1.0); float e = w.y - w.x, e2 = w2.y - w2.x;
  float plate = smoothstep(0.02, 0.34, e), f = fb(u * vec2(1.0, 1.0), 40.0, 55.0), fib = vn(u * vec2(1.0, 0.125) , 96.0, 56.0); float h = plate * (0.55 + 0.25 * smoothstep(0.0, 0.25, e2)) + fib * 0.1 + f * 0.1;
  vec3 c = mix(vec3(0.022, 0.016, 0.012), vec3(0.125, 0.094, 0.07), smoothstep(0.05, 0.75, h)); c = mix(c, vec3(0.17, 0.15, 0.125), smoothstep(0.6, 0.95, h) * 0.6 * f * 1.6); c *= 0.8 + 0.4 * w.z; c = mix(c, vec3(0.1, 0.115, 0.07), smoothstep(0.6, 0.75, fb(u, 7.0, 57.0)) * 0.45 * plate); return vec4(c, h); }
vec4 smoothBark(vec2 u) {
  float b = fb(u, 4.0, 61.0), f = fb(u, 42.0, 62.0); vec3 c = mix(vec3(0.13, 0.125, 0.112), vec3(0.27, 0.262, 0.235), b * 0.7 + f * 0.35); float h = 0.5 + b * 0.16 + f * 0.1;
  vec3 w = wor(u, vec2(7.0, 26.0), 63.0, 1.0); float ln = smoothstep(0.2, 0.12, length((fract(u * vec2(7.0, 26.0)) - 0.5) * vec2(0.45, 1.3))) * step(0.6, w.z); c *= 1.0 - ln * 0.55; h -= ln * 0.18;
  c = mix(c, vec3(0.33, 0.34, 0.3), smoothstep(0.55, 0.65, fb(u, 8.0, 64.0)) * 0.5); c = mix(c, vec3(0.085, 0.1, 0.045), smoothstep(0.6, 0.78, fb(u, 6.0, 65.0)) * 0.6); float cr = smoothstep(0.45, 0.5, abs(fb(u * vec2(1.0), 9.0, 66.0) - 0.5) * 6.0); c *= mix(0.72, 1.0, cr); h *= mix(0.85, 1.0, cr); return vec4(c, h); }
vec4 wood(vec2 u) {
  float wv = (fb(u, 3.0, 71.0) - 0.5) * 0.12, x = u.x + wv; float g = vn(vec2(x, u.y * 0.03125), 96.0, 72.0), g2 = vn(vec2(x, u.y * 0.0625), 32.0, 73.0), f = fb(u, 64.0, 74.0); float ck = smoothstep(0.1, 0.02, abs(vn(vec2(x, u.y * 0.125), 24.0, 75.0) - 0.5)) * smoothstep(0.5, 0.7, fb(u, 4.0, 76.0));
  float h = 0.55 + g * 0.2 + g2 * 0.14 + f * 0.06 - ck * 0.45; vec3 c = vec3(0.62, 0.6, 0.57) * (0.55 + g * 0.34 + g2 * 0.28 + f * 0.1); c *= 1.0 - ck * 0.7; return vec4(c * 0.8, h); }
vec4 cloth(vec2 u) {
  vec2 p = u * 128.0; float a = abs(sin(p.x * 3.14159)), b = abs(sin(p.y * 3.14159)), wv = mod(floor(p.x) + floor(p.y), 2.0) < 0.5 ? a : b; float w = fb(u, 5.0, 81.0), f = fb(u, 30.0, 82.0); float h = 0.3 + wv * 0.18 + w * 0.4; return vec4(vec3(0.5) * (0.62 + wv * 0.25 + w * 0.3 + f * 0.25), h); }
vec4 sand(vec2 u) {
  float b = fb(u, 4.0, 91.0), f = fb(u, 64.0, 92.0), g = h1(floor(u * 700.0), 700.0, 93.0), id, m; vec3 c = mix(vec3(0.125, 0.105, 0.078), vec3(0.235, 0.205, 0.16), b * 0.55 + f * 0.4) * (0.86 + g * 0.26); float h = 0.2 + b * 0.25 + f * 0.12 + 0.03 * sin(u.y * 75.4 + b * 9.0);
  for (int i = 0; i < 3; i++) { float P = i == 0 ? 46.0 : i == 1 ? 24.0 : 10.0; float p = pebbles(u + float(i) * 0.31, P, 94.0 + float(i) * 3.0, i == 0 ? 0.28 : i == 1 ? 0.22 : 0.16, id, m); c = mix(c, stoneCol(id) * (0.7 + 0.5 * f), m); h += p * (i == 2 ? 0.3 : 0.13); } return vec4(c, h); }
vec4 gen(vec2 u) { u = fract(u); if (uLayer == 0) return litter(u); if (uLayer == 1) return moss(u); if (uLayer == 2) return dirt(u); if (uLayer == 3) return gravel(u); if (uLayer == 4) return rock(u); if (uLayer == 5) return bark(u); if (uLayer == 6) return smoothBark(u); if (uLayer == 7) return wood(u); if (uLayer == 8) return cloth(u); return sand(u); }
void main() { vec4 c = gen(vUv); gl_FragColor = vec4(sqrt(clamp(c.rgb, 0.0, 1.0)), clamp(c.a, 0.0, 1.0)); }`;

const NRM = /* glsl */ `
precision highp float; precision highp sampler2DArray; varying vec2 vUv; uniform int uLayer; uniform float uN; uniform sampler2DArray uA;
float H(vec2 o) { return textureLod(uA, vec3(fract(vUv + o / uN), float(uLayer)), 0.0).a; }
void main() {
  float e = uN / 1024.0, k = uLayer == 4 ? 9.0 : uLayer == 5 ? 9.0 : uLayer == 3 ? 7.0 : uLayer == 7 ? 4.0 : uLayer == 8 ? 2.6 : uLayer == 6 ? 4.0 : 6.0;
  float s = max(e, 1.0); float dx = (H(vec2(-s, 0)) - H(vec2(s, 0))) + 0.5 * (H(vec2(-2.0 * s, 0)) - H(vec2(2.0 * s, 0))), dy = (H(vec2(0, -s)) - H(vec2(0, s))) + 0.5 * (H(vec2(0, -2.0 * s)) - H(vec2(0, 2.0 * s)));
  vec3 n = normalize(vec3(dx * k * 0.5, dy * k * 0.5, 1.0)); float h = H(vec2(0)), oc = 0.0; for (int i = 0; i < 12; i++) { float a = float(i) * 2.4, r = (2.0 + float(i) * 1.3) * s; oc += max(0.0, H(vec2(cos(a), sin(a)) * r) - h) / 12.0; }
  float ro = uLayer == 4 ? 0.86 : uLayer == 3 ? 0.8 : uLayer == 9 ? 0.9 : uLayer == 7 ? 0.82 : 0.96;
  gl_FragColor = vec4(n.xy * 0.5 + 0.5, ro, clamp(1.0 - oc * 3.4, 0.22, 1.0)); }`;

/** Must run once with the renderer before anything textured is drawn. */
export function bakeSurfaces(gl: THREE.WebGLRenderer, size: number) {
  const mk = () => {
    const rt = new THREE.WebGLArrayRenderTarget(size, size, LAYERS, { depthBuffer: false, format: THREE.RGBAFormat, type: THREE.UnsignedByteType });
    const t = rt.texture; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = false; t.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy());
    return rt;
  };
  const a = mk(), n = mk(), old = gl.getRenderTarget(), cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1), scene = new THREE.Scene();
  const vs = 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }';
  const ma = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: GEN, uniforms: { uLayer: { value: 0 } }, depthTest: false, depthWrite: false, toneMapped: false });
  const mn = new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: NRM, uniforms: { uLayer: { value: 0 }, uN: { value: size }, uA: { value: a.texture } }, depthTest: false, depthWrite: false, toneMapped: false });
  const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), ma); q.frustumCulled = false; scene.add(q);
  const ctx = gl.getContext() as WebGL2RenderingContext;
  const mips = (rt: THREE.WebGLArrayRenderTarget) => {
    const h = (gl.properties.get(rt.texture) as { __webglTexture: WebGLTexture }).__webglTexture;
    gl.state.bindTexture(ctx.TEXTURE_2D_ARRAY as never, h as never); ctx.generateMipmap(ctx.TEXTURE_2D_ARRAY); gl.state.unbindTexture();
  };
  for (const [rt, m] of [[a, ma], [n, mn]] as const) {
    q.material = m;
    for (let i = 0; i < LAYERS; i++) { m.uniforms.uLayer.value = i; gl.setRenderTarget(rt, i); gl.render(scene, cam); }
    mips(rt);
  }
  gl.setRenderTarget(old); ma.dispose(); mn.dispose(); q.geometry.dispose();
  surfA.value?.dispose(); surfN.value?.dispose();
  surfA.value = a.texture; surfN.value = n.texture;
}

const SAMPLE = /* glsl */ `
precision highp sampler2DArray; uniform sampler2DArray uSurfA, uSurfN;
struct Surf { vec3 c; float h; vec2 n; float r; float ao; };
Surf surf(float l, vec2 uv, vec2 dx, vec2 dy) { vec4 a = textureGrad(uSurfA, vec3(uv, l), dx, dy), b = textureGrad(uSurfN, vec3(uv, l), dx, dy); return Surf(a.rgb * a.rgb, a.a, b.xy * 2.0 - 1.0, b.z, b.w); }
Surf mixS(Surf a, Surf b, float k) { return Surf(mix(a.c, b.c, k), mix(a.h, b.h, k), mix(a.n, b.n, k), mix(a.r, b.r, k), mix(a.ao, b.ao, k)); }
`;
export const RIPPLE_GLSL = /* glsl */ `
#ifndef RIPPLE_LIB
#define RIPPLE_LIB
float rh(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5); }
/** Expanding rings from raindrops: returns a slope to add to the surface normal. */
vec2 ripples(vec2 p, float t, float amount) { vec2 s = vec2(0.0);
  for (int l = 0; l < 3; l++) { float sc = l == 0 ? 2.6 : l == 1 ? 3.7 : 5.3; vec2 q = p * sc + float(l) * 17.3, i = floor(q), f = fract(q); float id = rh(i), ph = t * (0.9 + id * 0.5) + id * 9.0, n = floor(ph), a = fract(ph);
    if (rh(i + n * 3.1) > amount) continue; vec2 c = vec2(rh(i + n), rh(i + n + 7.0)) * 0.4 + 0.3, d = f - c; float r = length(d), w = r - a * 0.3; s += (d / max(r, 0.02)) * sin(w * 62.0) * exp(-w * w * 420.0) * (1.0 - a) * 0.9; } return s; }
#endif
`;

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };
/** Give a material the two surface arrays. */
export const surfUniforms = (sh: { uniforms: Record<string, THREE.IUniform> }) => { sh.uniforms.uSurfA = surfA as THREE.IUniform; sh.uniforms.uSurfN = surfN as THREE.IUniform; };
const addSurf = (sh: Shader) => { attachEnv(sh); sh.uniforms.uSurfA = surfA as THREE.IUniform; sh.uniforms.uSurfN = surfN as THREE.IUniform; };
const WORLD_VERT = `#include <project_vertex>
  vec4 wp0 = vec4(transformed, 1.0); vec3 wn0 = objectNormal;
  #ifdef USE_INSTANCING
    wp0 = instanceMatrix * wp0; wn0 = mat3(instanceMatrix) * wn0;
  #endif
  vW = (modelMatrix * wp0).xyz; vWN = normalize(mat3(modelMatrix) * wn0);`;

/** The ground: five materials blended by height, with trails, wetness, puddles, a wet shoreline and light under water. */
export const terrainMaterial = once(() => {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  m.defines = { ...m.defines, SURFACE_AO: '' };
  m.onBeforeCompile = (sh) => {
    addSurf(sh as never);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vW, vWN; attribute vec4 aMat; varying vec4 vMat; attribute float aTrail; varying float vTrail;')
      .replace('#include <project_vertex>', WORLD_VERT + ' vMat = aMat; vTrail = aTrail;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n varying vec3 vW, vWN; varying vec4 vMat; varying float vTrail; uniform float uPuddle, uRain; ${SAMPLE}${RIPPLE_GLSL}
      // Two scales, turned against each other, so no tile ever lines up with itself
      Surf ground(float l, float sc, float k) { vec2 u = vW.xz * sc, v = mat2(0.8, 0.6, -0.6, 0.8) * vW.xz * sc * 0.43 + 0.37; Surf a = surf(l, u, dFdx(u), dFdy(u)), b = surf(l, v, dFdx(v), dFdy(v)); b.n = b.n * mat2(0.8, 0.6, -0.6, 0.8); return mixS(a, b, k); }
      float surfaceAO = 1.0, puddle = 0.0, wetness = 0.0; vec3 groundN;`)
      .replace('#include <color_fragment>', `
        vec4 nz = texture2D(uNoise, vW.xz * 0.011), nf = texture2D(uNoise, vW.xz * 0.09); float eye = length(vViewPosition);
        vec3 wn = normalize(vWN), fn = normalize(cross(dFdx(vW), dFdy(vW))); float slope = max(1.0 - wn.y, (1.0 - abs(fn.y)) * 0.9 * smoothstep(0.2, 0.4, 1.0 - abs(fn.y))), detile = smoothstep(0.38, 0.62, nz.b * 0.6 + nf.r * 0.4);
        float path = 1.0 - smoothstep(0.35, 1.5, vTrail + (nz.g - 0.5) * 2.4 + (nf.r - 0.5) * 1.1);
        float jit = (nf.g - 0.5) * 0.7 + (nz.r - 0.5) * 0.7;
        float wMoss = clamp(vMat.x + jit, 0.0, 1.0), wGrav = clamp(vMat.y + jit * vMat.y * 1.6, 0.0, 1.0), wRock = clamp(smoothstep(0.16, 0.34, slope + jit * 0.12) + vMat.z + (vMat.z > 0.02 ? jit * 1.1 : 0.0), 0.0, 1.0), wSand = clamp(vMat.w + jit * vMat.w, 0.0, 1.0);
        Surf S = ground(0.0, 0.58, detile); S.c *= 0.75 + nz.g * 0.5; float hh = S.h;
        #define LAYER(W, SURF) if (W > 0.01) { Surf T = SURF; float a = W * 1.35 + T.h * 0.45 * step(0.02, W), b = (1.0 - W) * 1.35 + hh * 0.45; float k = smoothstep(-0.14, 0.14, a - b); S = mixS(S, T, k); hh = S.h; }
        LAYER(wMoss, ground(1.0, 0.5, detile))
        LAYER(path, ground(2.0, 0.4, detile))
        LAYER(wSand, ground(9.0, 0.4, detile))
        LAYER(wGrav, ground(3.0, 0.36, detile))
        if (wRock > 0.01) {
          vec3 an = pow(abs(wn), vec3(4.0)); an /= an.x + an.y + an.z; Surf T = Surf(vec3(0.0), 0.0, vec2(0.0), 0.0, 0.0); vec3 tn = vec3(0.0);
          if (an.y > 0.05) { Surf q = ground(4.0, 0.17, detile); T.c += q.c * an.y; T.h += q.h * an.y; T.r += q.r * an.y; T.ao += q.ao * an.y; tn += vec3(q.n.x, 0.0, q.n.y) * an.y; }
          if (an.x > 0.05) { vec2 u = vW.zy * 0.17; Surf q = surf(4.0, u, dFdx(u), dFdy(u)); T.c += q.c * an.x; T.h += q.h * an.x; T.r += q.r * an.x; T.ao += q.ao * an.x; tn += vec3(0.0, q.n.y, q.n.x) * an.x; }
          if (an.z > 0.05) { vec2 u = vW.xy * 0.17; Surf q = surf(4.0, u, dFdx(u), dFdy(u)); T.c += q.c * an.z; T.h += q.h * an.z; T.r += q.r * an.z; T.ao += q.ao * an.z; tn += vec3(q.n.x, q.n.y, 0.0) * an.z; }
          float k = smoothstep(-0.14, 0.14, wRock * 1.35 + T.h * 0.45 - (1.0 - wRock) * 1.35 - hh * 0.45); groundN = mix(vec3(S.n.x, 0.0, S.n.y), tn, k); S = mixS(S, T, k); S.n = vec2(0.0); hh = S.h;
        } else groundN = vec3(S.n.x, 0.0, S.n.y);
        diffuseColor.rgb = S.c * vColor.rgb * (0.82 + nz.a * 0.36);
        surfaceAO = mix(S.ao, 1.0, smoothstep(20.0, 70.0, eye)); groundN *= 1.0 - smoothstep(25.0, 90.0, eye) * 0.7;
        // water: soaked ground, standing puddles in the hollows, the dark band where waves reach
        float shoreWet = smoothstep(0.42, 0.08, vW.y + (nf.b - 0.5) * 0.25);
        wetness = max(uWet * (0.75 + 0.25 * skyWet()), shoreWet);
        puddle = smoothstep(0.03, 0.0, slope) * smoothstep(0.56, 0.68, nz.r * 0.5 + nf.a * 0.28 + (1.0 - S.h) * 0.22 + path * 0.1) * uPuddle * step(0.1, vW.y);
        diffuseColor.rgb *= mix(1.0, 0.5, wetness) * mix(1.0, 0.5, puddle);
        if (vW.y < 0.0) { float dp = -vW.y; vec2 cu = vW.xz * 0.32; float c1 = texture2D(uNoise, cu + uTime * 0.02).r, c2 = texture2D(uNoise, cu * 1.31 - uTime * 0.017).g; diffuseColor.rgb *= mix(vec3(1.0), vec3(0.75, 0.82, 0.7), clamp(dp, 0.0, 1.0)) * (0.85 + 1.5 * pow(1.0 - abs(c1 - c2), 16.0) * exp(-dp * 0.8)); }`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = mix(mix(S.r, S.r * 0.52, wetness), 0.05, puddle);')
      .replace('#include <normal_fragment_maps>', `
        vec3 gn = groundN * mix(1.0, 0.55, wetness) * (1.0 - puddle);
        if (puddle > 0.05 && uRain > 0.02 && eye < 30.0) { vec2 rp = ripples(vW.xz, uTime, uRain * 0.95) * (1.0 - eye / 30.0) * puddle; gn += vec3(rp.x, 0.0, rp.y) * 0.5; }
        normal = normalize(mat3(viewMatrix) * normalize(wn + gn));`)
      .replace('float surfaceAO = 1.0', 'float skyWet() { vec4 cm = texture2D(uCanopy, (vW.xz - uCanopyRect.xy) / uCanopyRect.z + 0.5); return 1.0 - clamp(cm.r, 0.0, 1.0) * 0.7; }\n float surfaceAO = 1.0');
  };
  m.customProgramCacheKey = () => 'terrain2';
  return m;
});

export interface SurfOpts { layer: number; scale: number; uv?: boolean; moss?: number; tint?: boolean; strength?: number; layerAttr?: boolean; /** uv1m runs 0-1 round and along; scale it by the instance's girth and length */ perLength?: boolean; /** project in the object's own space, for things that travel with the camera */ local?: boolean }
/** Textured props, rocks, trunks and logs. Uses mesh UVs in metres when `uv`, otherwise projects from three sides. */
export function surfaceMaterial(m: THREE.MeshStandardMaterial, o: SurfOpts, extra?: (sh: Shader) => void): THREE.MeshStandardMaterial {
  const key = `surf-${JSON.stringify(o)}-${extra ? extra.toString().length : 0}`, K = o.strength ?? 1;
  m.defines = { ...m.defines, SURFACE_AO: '' };
  m.onBeforeCompile = (sh) => {
    addSurf(sh as never);
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\nvarying vec3 vW, vWN; varying vec2 vSU; varying float vLayer; ${o.layerAttr ? 'attribute float aLayer;' : ''} ${o.uv ? 'attribute vec2 uv1m;' : ''}`)
      .replace('#include <project_vertex>', WORLD_VERT + (o.perLength ? '\n #ifdef USE_INSTANCING\n vSU = uv1m * vec2(floor(length(instanceMatrix[0].xyz) * 6.283 * 1.25 + 1.0) / 0.8, length(instanceMatrix[2].xyz));\n #else\n vSU = uv1m;\n #endif\n' : o.uv ? ' vSU = uv1m;' : ' vSU = vec2(0.0);') + (o.local ? ' vW = position; vWN = normal;' : '') + (o.layerAttr ? ' vLayer = aLayer;' : ` vLayer = ${o.layer.toFixed(1)};`));
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n varying vec3 vW, vWN; varying vec2 vSU; varying float vLayer; ${SAMPLE}\n float surfaceAO = 1.0; vec3 propN = vec3(0.0); vec2 propT = vec2(0.0);`)
      .replace('#include <color_fragment>', `
        vec3 wn = normalize(vWN); Surf S; float lay = floor(vLayer + 0.5);
        ${o.uv ? `{ vec2 u = vSU * ${o.scale.toFixed(3)}; S = surf(lay, u, dFdx(u), dFdy(u)); propT = S.n * ${K.toFixed(2)}; }` : `{
          vec3 an = pow(abs(wn), vec3(4.0)); an /= an.x + an.y + an.z; S = Surf(vec3(0.0), 0.0, vec2(0.0), 0.0, 0.0); vec2 ux = vW.zy * ${o.scale.toFixed(3)}, uy = vW.xz * ${o.scale.toFixed(3)}, uz = vW.xy * ${o.scale.toFixed(3)}; vec2 ax = dFdx(ux), bx = dFdy(ux), ay = dFdx(uy), by = dFdy(uy), az = dFdx(uz), bz = dFdy(uz);
          if (an.x > 0.04) { Surf q = surf(lay, ux, ax, bx); S.c += q.c * an.x; S.h += q.h * an.x; S.r += q.r * an.x; S.ao += q.ao * an.x; propN += vec3(0.0, q.n.y, q.n.x) * an.x; }
          if (an.y > 0.04) { Surf q = surf(lay, uy, ay, by); S.c += q.c * an.y; S.h += q.h * an.y; S.r += q.r * an.y; S.ao += q.ao * an.y; propN += vec3(q.n.x, 0.0, q.n.y) * an.y; }
          if (an.z > 0.04) { Surf q = surf(lay, uz, az, bz); S.c += q.c * an.z; S.h += q.h * an.z; S.r += q.r * an.z; S.ao += q.ao * an.z; propN += vec3(q.n.x, q.n.y, 0.0) * an.z; }
          float w1 = max(an.x + an.y + an.z, 1e-3); propN *= ${K.toFixed(2)}; }`}
        #if defined( USE_COLOR ) || defined( USE_INSTANCING_COLOR )
          vec3 tint = vColor.rgb;
        #else
          vec3 tint = vec3(1.0);
        #endif
        ${o.tint ? `// neutral texture, coloured by the part\n diffuseColor.rgb *= tint * S.c * ${({ 4: 5.2, 7: 2.2, 8: 2.0, 2: 9.0 } as Record<number, number>)[o.layer]?.toFixed(1) ?? '3.0'};` : 'diffuseColor.rgb = S.c * tint;'}
        ${o.moss ? `{ vec4 nz = texture2D(uNoise, vW.xz * 0.05 + vW.y * 0.03), nf = texture2D(uNoise, vW.xz * 0.31 + vW.y * 0.2); float k = smoothstep(0.42, 0.62, wn.y * 0.55 + nz.r * 0.45 + nf.g * 0.28 - S.h * 0.14 - ${(0.62 - o.moss * 0.4).toFixed(3)}); vec2 u = vW.xz * 0.9 + vW.y * 0.5; if (k > 0.01) { Surf M = surf(1.0, u, dFdx(u), dFdy(u)); S.r = mix(S.r, 1.0, k); S.ao = mix(S.ao, M.ao, k); diffuseColor.rgb = mix(diffuseColor.rgb, M.c * (0.75 + nz.g * 0.6), k); propN = mix(propN, vec3(M.n.x, 0.0, M.n.y), k); } }` : ''}
        surfaceAO = S.ao; float soak = ${o.local ? 'uWet * 0.5' : 'max(uWet * smoothstep(-0.4, 0.5, wn.y), smoothstep(0.3, 0.05, vW.y))'}; diffuseColor.rgb *= mix(1.0, 0.58, soak);`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = clamp(roughness * mix(S.r, 1.0, 0.3), 0.05, 1.0) * mix(1.0, 0.5, soak);')
      .replace('#include <normal_fragment_maps>', o.uv
        ? `{ vec3 q0 = dFdx(-vViewPosition), q1 = dFdy(-vViewPosition); vec2 s0 = dFdx(vSU), s1 = dFdy(vSU); vec3 c1 = cross(q1, normal), c0 = cross(normal, q0); vec3 T = c1 * s0.x + c0 * s1.x, B = c1 * s0.y + c0 * s1.y; float dt = max(dot(T, T), dot(B, B)); float iv = dt == 0.0 ? 0.0 : inversesqrt(dt); normal = normalize(normal + (T * propT.x + B * propT.y) * iv + mat3(viewMatrix) * propN); }`
        : o.local ? 'normal = normalize(normal + propN);' : 'normal = normalize(normal + mat3(viewMatrix) * propN);');
    extra?.(sh as never);
  };
  m.customProgramCacheKey = () => key;
  return m;
}
