// The shared light model. Every material, the sky, the water and the post passes read these uniforms, so land, air and
// water always agree. Importing this file patches three's fog and light shader chunks once, for every material.
import * as THREE from 'three';
import { mulberry } from '../../game/rng';

export const wind = { uTime: { value: 0 }, uWind: { value: 0.3 } };
export function once<T>(fn: () => T): () => T { let v: T | undefined; return () => (v === undefined ? (v = fn()) : v); }

/** Four independent tiling noises, each already several octaves deep. */
export const noiseTexture = once(() => {
  const N = 256, data = new Uint8Array(N * N * 4);
  for (let ch = 0; ch < 4; ch++) {
    const r = mulberry(900 + ch * 31), layers = [4, 8, 16, 32, 64, 128].map((c) => ({ c, g: Float32Array.from({ length: c * c }, () => r()) }));
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      let v = 0, a = 0.5, n = 0;
      for (const l of layers) {
        const u = (x / N) * l.c, w = (y / N) * l.c, xi = Math.floor(u), yi = Math.floor(w), fx = u - xi, fy = w - yi, sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
        const at = (i: number, j: number) => l.g[(j % l.c) * l.c + (i % l.c)];
        v += a * ((at(xi, yi) * (1 - sx) + at(xi + 1, yi) * sx) * (1 - sy) + (at(xi, yi + 1) * (1 - sx) + at(xi + 1, yi + 1) * sx) * sy); n += a; a *= 0.55;
      }
      data[(y * N + x) * 4 + ch] = THREE.MathUtils.clamp(((v / n - 0.5) * 1.75 + 0.5) * 255, 0, 255);
    }
  }
  const t = new THREE.DataTexture(data, N, N);
  t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.needsUpdate = true;
  return t;
});

const CANOPY_RES = 512;
/** Tree cover seen from above, centred on the player. R: how closed the canopy is, A: height of the tree tops. */
export const canopyTarget = once(() => new THREE.WebGLRenderTarget(CANOPY_RES, CANOPY_RES, { type: THREE.HalfFloatType, depthBuffer: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter }));

const v3 = (x: number, y: number, z: number) => ({ value: new THREE.Vector3(x, y, z) });
const col = (r = 0, g = 0, b = 0) => ({ value: new THREE.Color(r, g, b) });
/** Written once per frame by Atmosphere. Colours are linear light, not display colours. */
export const env = {
  uHorizon: col(0.6, 0.75, 0.9), uZenith: col(0.1, 0.22, 0.5), uGlow: col(), uSunDir: v3(0.5, 0.6, 0.4), uMoonDir: v3(-0.5, 0.6, -0.4),
  uSunColor: col(1, 0.95, 0.85), uCloud: { value: 0.2 }, uCloudLit: col(1, 1, 1), uCloudDark: col(0.4, 0.45, 0.5),
  uStars: { value: 0 }, uWet: { value: 0 }, uPuddle: { value: 0 }, uRain: { value: 0 }, uFlash: { value: 0 },
  uEye: v3(0, 0, 0), uFogD: { value: 0.001 }, uFogK: { value: 0.05 }, uFogY: { value: 0 }, uHaze: { value: 0.0006 }, uMist: { value: 0 },
  uCanopy: { value: null as THREE.Texture | null }, uCanopyRect: { value: new THREE.Vector3(0, 0, 1) },
  uNoise: { value: null as THREE.Texture | null }, uTime: wind.uTime, uWind: wind.uWind, uWindDir: { value: new THREE.Vector2(0.8, 0.6) },
  /** Strength of the cloud shadows that drift over open ground. */
  uCloudShadow: { value: 0 },
};

export const SKY_GLSL = /* glsl */ `
#ifndef SKY_LIB
#define SKY_LIB
uniform vec3 uHorizon, uZenith, uGlow, uSunDir, uMoonDir, uSunColor, uCloudLit, uCloudDark;
uniform float uCloud, uStars, uTime, uFlash, uFogD, uFogK, uFogY, uHaze, uMist, uWind;
uniform vec2 uWindDir; uniform sampler2D uNoise;
vec3 skyBase(vec3 d) {
  float h = clamp(d.y, 0.0, 1.0);
  vec3 col = mix(uHorizon, uZenith, 1.0 - pow(1.0 - h, 3.4));
  float mu = dot(d, uSunDir), az = dot(normalize(d.xz + 1e-5), normalize(uSunDir.xz + 1e-5));
  float low = pow(1.0 - h, 7.0);
  col += uGlow * low * (0.16 + 0.84 * pow(az * 0.5 + 0.5, 3.0));
  float g = 0.78, hg = (1.0 - g * g) / pow(1.0 + g * g - 2.0 * g * mu, 1.5);
  col += uSunColor * hg * 0.0042 * (1.0 - uCloud * 0.8);
  return col + vec3(0.55, 0.62, 0.8) * uFlash * 0.9;
}
/** Haze plus a layer of fog that thins with height, tinted by the sky behind it. */
vec3 fogT(vec3 ray, float camY) {
  float dist = length(ray), ry = ray.y / max(dist, 1e-3), k = uFogK;
  float a = clamp(k * ry * dist, -40.0, 40.0);
  float f = abs(a) < 1e-3 ? 1.0 : (1.0 - exp(-a)) / a;
  float od = uFogD * dist * exp(-k * clamp(camY - uFogY, -6.0, 60.0)) * f;
  vec2 drift = uWindDir * uTime * (0.35 + uWind * 1.6);
  vec2 hit = cameraPosition.xz + ray.xz * min(1.0, 70.0 / max(dist, 1.0));
  float patchy = texture2D(uNoise, (hit - drift) * 0.0065).r * 0.65 + texture2D(uNoise, (hit - drift * 1.6) * 0.021).g * 0.35;
  od *= mix(1.0, 0.35 + 1.5 * smoothstep(0.3, 0.75, patchy), uMist * smoothstep(0.0, 25.0, dist));
  return exp(-(vec3(od) + uHaze * dist * vec3(0.62, 0.9, 1.4)));
}
vec3 fogIn(vec3 d) { d.y = max(d.y, 0.015); return skyBase(normalize(d)); }
vec3 applyFog(vec3 c, vec3 ray) { vec3 t = fogT(ray, cameraPosition.y); return c * t + fogIn(ray / max(length(ray), 1e-3)) * (1.0 - t); }
#endif
`;

const C = THREE.ShaderChunk as Record<string, string>;
C.fog_pars_vertex = '#ifdef USE_FOG\n varying vec3 vFogV;\n#endif';
C.fog_vertex = '#ifdef USE_FOG\n vFogV = mvPosition.xyz;\n#endif';
C.fog_pars_fragment = `#ifdef USE_FOG\n varying vec3 vFogV;\n${SKY_GLSL}\n#endif`;
C.fog_fragment = '#ifdef USE_FOG\n gl_FragColor.rgb = applyFog(gl_FragColor.rgb, vFogV * mat3(viewMatrix));\n#endif';

// Lights: two shadow ranges for one sun, canopy shade beyond them, leaves that glow when backlit, sky in the gloss.
const begin = C.lights_fragment_begin;
const dirStart = begin.indexOf('#if ( NUM_DIR_LIGHTS > 0 )'), dirEnd = begin.indexOf('#if ( NUM_RECT_AREA_LIGHTS > 0 )');
const DIR = /* glsl */ `
vec3 worldP = cameraPosition - vViewPosition * mat3(viewMatrix);
float skyOpen = 1.0, sunOpen = 1.0;
#ifdef USE_FOG
{
  vec2 cuv = (worldP.xz - uCanopyRect.xy) / uCanopyRect.z + 0.5;
  float inMap = step(abs(cuv.x - 0.5), 0.498) * step(abs(cuv.y - 0.5), 0.498);
  vec4 cm = texture2D(uCanopy, cuv);
  float below = smoothstep(1.0, 0.25, (worldP.y - cm.a + 20.0) / 20.0);
  skyOpen = 1.0 - inMap * clamp(cm.r, 0.0, 1.0) * below * CANOPY_DARK;
  vec2 off = uSunDir.xz / max(uSunDir.y, 0.16) * 7.0;
  vec4 cs = texture2D(uCanopy, cuv + off / uCanopyRect.z);
  sunOpen = 1.0 - inMap * smoothstep(0.1, 0.75, cs.r) * smoothstep(1.0, 0.5, (worldP.y - cs.a + 20.0) / 20.0) * 0.9;
  float cl = texture2D(uNoise, (worldP.xz + uSunDir.xz / max(uSunDir.y, 0.2) * 300.0 - uWindDir * uTime * 3.5) * 0.0011).r;
  sunOpen *= 1.0 - uCloudShadow * smoothstep(0.42, 0.62, cl);
}
#endif
#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )
{
  DirectionalLight directionalLight = directionalLights[0];
  getDirectionalLightInfo( directionalLight, directLight );
  float sh = 1.0;
  #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 1
    if (receiveShadow && directLight.visible) {
      DirectionalLightShadow s0 = directionalLightShadows[0], s1 = directionalLightShadows[1];
      vec3 c0 = abs(vDirectionalShadowCoord[0].xyz * 2.0 - 1.0), c1 = abs(vDirectionalShadowCoord[1].xyz * 2.0 - 1.0);
      float k0 = smoothstep(0.84, 0.97, max(c0.x, c0.y)), k1 = smoothstep(0.8, 0.97, max(max(c1.x, c1.y), vDirectionalShadowCoord[1].z > 1.0 ? 1.0 : 0.0));
      float a = k0 < 1.0 ? getShadow( directionalShadowMap[0], s0.shadowMapSize, 1.0, s0.shadowBias, s0.shadowRadius, vDirectionalShadowCoord[0] ) : 1.0;
      float b = k0 > 0.0 && k1 < 1.0 ? getShadow( directionalShadowMap[1], s1.shadowMapSize, 1.0, s1.shadowBias, s1.shadowRadius, vDirectionalShadowCoord[1] ) : 1.0;
      sh = mix(a, mix(b, sunOpen, k1), k0);
      sh *= 1.0 - uCloudShadow * smoothstep(0.42, 0.62, texture2D(uNoise, (worldP.xz + uSunDir.xz / max(uSunDir.y, 0.2) * 300.0 - uWindDir * uTime * 3.5) * 0.0011).r);
    }
  #else
    sh = sunOpen;
  #endif
  directLight.color *= sh;
  #ifdef LEAFY
    float nl = dot(geometryNormal, directLight.direction);
    float back = pow(saturate(dot(geometryViewDir, -directLight.direction)), 4.0) * 0.9 + 0.2 * saturate(-nl);
    vec3 lit = directLight.color * (saturate(mix(nl, nl * 0.8 + 0.2, LEAFY)) + back * vec3(1.15, 1.1, 0.6) * LEAFY);
    reflectedLight.directDiffuse += lit * BRDF_Lambert(mix(vec3(dot(material.diffuseColor, vec3(0.3, 0.59, 0.11))), material.diffuseColor, 0.82));
    reflectedLight.directSpecular += directLight.color * saturate(nl) * 0.012 * pow(saturate(dot(geometryNormal, normalize(directLight.direction + geometryViewDir))), 14.0) * (1.0 + uWet * 5.0);
  #else
    RE_Direct( directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight );
  #endif
}
#endif
`;
C.lights_fragment_begin = begin.slice(0, dirStart) + DIR + begin.slice(dirEnd);
C.lights_fragment_end = `
#if defined( USE_FOG ) && defined( RE_IndirectDiffuse )
  irradiance *= skyOpen;
  #ifdef SURFACE_AO
    irradiance *= surfaceAO;
  #endif
  #if defined( RE_IndirectSpecular ) && !defined( LEAFY )
  { vec3 rw = reflect(-geometryViewDir, geometryNormal) * mat3(viewMatrix);
    radiance += skyBase(normalize(vec3(rw.x, abs(rw.y) + 0.02, rw.z))) * mix(skyOpen * skyOpen, 1.0, 0.06) * (1.0 - material.roughness * 0.5) * smoothstep(-0.3, 0.2, rw.y); }
  #endif
#endif
` + C.lights_fragment_end;
C.lights_pars_begin = `#ifndef CANOPY_DARK
  #ifdef LEAFY
    #define CANOPY_DARK 0.42
  #else
    #define CANOPY_DARK 0.52
  #endif
#endif
#ifdef USE_FOG
uniform sampler2D uCanopy; uniform vec3 uCanopyRect; uniform float uCloudShadow, uWet;
#endif
` + C.lights_pars_begin;

/** Wire the shared uniforms into a material being compiled. */
export function attachEnv(sh: { uniforms: Record<string, THREE.IUniform> }) {
  env.uNoise.value ??= noiseTexture(); env.uCanopy.value ??= canopyTarget().texture;
  for (const [k, u] of Object.entries(env)) sh.uniforms[k] ??= u as THREE.IUniform;
}
THREE.Material.prototype.onBeforeCompile = function (sh) { attachEnv(sh as never); };

/** Wind in world space: slow gust fronts cross the forest, tips flutter, trunks lean with the square of height. */
export const WIND_GLSL = /* glsl */ `
#ifndef WIND_LIB
#define WIND_LIB
uniform float uWindT, uWindS; uniform vec2 uWindD; uniform sampler2D uWindN;
vec3 windAt(vec3 base, vec3 local, float h, float flex) {
  float gust = texture2D(uWindN, (base.xz - uWindD * uWindT * 7.0) * 0.006).r;
  float s = uWindS * (0.35 + 1.3 * gust), ph = base.x * 0.37 + base.z * 0.21;
  float lean = h * h * (0.00045 + 0.0016 * s) * (0.7 * s + 0.5 * sin(uWindT * (0.7 + 0.3 * fract(ph)) + ph));
  float flut = flex * (0.018 + 0.085 * s);
  vec3 o = vec3(uWindD.x, 0.0, uWindD.y) * lean;
  o += flut * vec3(sin(uWindT * 2.3 + local.y * 1.7 + ph), 0.8 * sin(uWindT * 1.9 + local.x * 1.3 + local.z * 1.1 + ph * 2.0), cos(uWindT * 2.1 + local.y * 1.3 + ph));
  o += flut * s * 0.5 * sin(uWindT * 7.0 + local.x * 5.0 + local.z * 4.0);
  return o;
}
#endif
`;
export function attachWind(sh: { uniforms: Record<string, THREE.IUniform> }) {
  sh.uniforms.uWindT = wind.uTime; sh.uniforms.uWindS = wind.uWind; sh.uniforms.uWindD = env.uWindDir; env.uNoise.value ??= noiseTexture(); sh.uniforms.uWindN = env.uNoise as THREE.IUniform;
}
