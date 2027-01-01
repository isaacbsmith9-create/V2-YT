// Surface library: tiling PBR maps in metre units, with world-space wear so large walls and floors never look tiled.
import * as THREE from 'three';
import { tex } from '../core/assets.js';
const SIZE = { asphalt: 4, pavement: 2.4, bigtile: 2, floortile: 1.6, greyplaster: 2.4, lino: 1.8, parquet: 2, grass: 2.4, concrete: 2.6, concrete2: 2.6, brick: 1.6, brick2: 1.8, metal: 1.4, brushed: .8, rust: 1.6, plate: .9, paint: 2, carpet: 1.4, acoustic: 1.2, walltile: 1.1, marble: 2, paving: 1.6, paintwood: 1.6, wallpaper: 1.5, wood: 1.4, cloth: .6, cloth2: .6, rubber: .8 };
const METAL = new Set(['metal', 'brushed', 'rust', 'plate']), M = new Map();
const isGLB = n => /_/.test(n);
/** surf('floor_oak', {tint, size, rough, normal, wear, metal}) */
export function surf(name, o = {}) {
  const k = name + JSON.stringify(o); if (M.has(k)) return M.get(k);
  const s = 1 / (o.size || SIZE[name] || 2), T = (q, srgb) => { const t = tex(`mat_${name}_${q}.webp`, { srgb, repeat: true }).clone(); t.repeat.set(s, s); return t; };
  const src = { c: T('c', true), n: T('n', false), r: T('r', false) };
  const m = new THREE.MeshStandardMaterial({ map: src.c, normalMap: src.n, roughnessMap: src.r, color: o.tint || '#fff', roughness: o.rough ?? 1, metalness: (o.metal ?? METAL.has(name)) ? 1 : 0, envMapIntensity: o.env ?? 1, side: o.side || THREE.FrontSide });
  if (METAL.has(name)) m.metalnessMap = src.r; m.normalScale.setScalar(o.normal ?? 1); wear(m, o.wear ?? .5, o.wet || 0); M.set(k, m); m.name = name; return m;
}
const NOISE = `float h21( vec2 p ){ p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
float vn( vec2 p ){ vec2 i = floor( p ), f = fract( p ); f = f * f * ( 3. - 2. * f ); return mix( mix( h21( i ), h21( i + vec2( 1., 0. ) ), f.x ), mix( h21( i + vec2( 0., 1. ) ), h21( i + 1. ), f.x ), f.y ); }
float fbm( vec2 p ){ return vn( p ) * .55 + vn( p * 2.3 + 7. ) * .3 + vn( p * 5.1 + 3. ) * .15; }`;
export const WET = { value: 0 };
export function wear(m, amt, wet) {
  m.onBeforeCompile = s => {
    s.uniforms.uWet = WET; s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vWP; varying vec3 vWN;').replace('#include <project_vertex>', `#include <project_vertex>
      { vec4 wq = vec4( transformed, 1. ); mat3 wm = mat3( modelMatrix );
      #ifdef USE_INSTANCING
        wq = instanceMatrix * wq; wm = wm * mat3( instanceMatrix );
      #endif
      vWP = ( modelMatrix * wq ).xyz; vWN = wm * objectNormal; }`);
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>\nvarying vec3 vWP; varying vec3 vWN; uniform float uWet; ${NOISE} float gPud = 0.;`)
      .replace('#include <map_fragment>', `#include <map_fragment>
      { vec3 an = abs( normalize( vWN ) ); vec2 q = an.y > .6 ? vWP.xz : an.x > an.z ? vWP.zy : vWP.xy; float f = fbm( q * .55 ), g = fbm( q * 3.1 + 11. );
        diffuseColor.rgb *= 1. + ( f - .5 ) * ${(amt * .5).toFixed(3)} + ( g - .5 ) * ${(amt * .16).toFixed(3)};
        if ( an.y < .5 ) { float lo = exp( - max( vWP.y, 0. ) * 5. ); diffuseColor.rgb *= 1. - lo * ${(amt * .42).toFixed(3)} * ( .5 + g ); }
        ${wet ? 'if ( an.y > .6 ) { gPud = smoothstep( .42, .62, fbm( vWP.xz * .32 + 4. ) ) * uWet; diffuseColor.rgb *= 1. - .45 * uWet - .15 * gPud; } else diffuseColor.rgb *= 1. - .2 * uWet;' : ''} }`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n roughnessFactor = clamp( roughnessFactor + ( fbm( ( vWP.xz + vWP.y ) * 1.7 ) - .5 ) * ${(amt * .35).toFixed(3)}, .04, 1. ); ${wet ? 'roughnessFactor = mix( roughnessFactor * ( 1. - .55 * uWet ), .05, gPud );' : ''}`)
      .replace('#include <normal_fragment_maps>', `vec3 geoN = normal;\n#include <normal_fragment_maps>\n ${wet ? 'normal = normalize( mix( normal, geoN, gPud * .97 + uWet * .2 * ( 1. - gPud ) ) );' : ''}`);
  }; m.customProgramCacheKey = () => `wear${amt}${wet}`;
}
/** plain('#223', {rough, metal, ...}) – untextured paint, plastic, glass, metal */
export function plain(c, o = {}) {
  const k = 'p' + c + JSON.stringify(o); if (M.has(k)) return M.get(k);
  const m = o.clear !== undefined ? new THREE.MeshPhysicalMaterial({ color: c, roughness: o.rough ?? .5, metalness: o.metal ?? 0, clearcoat: o.clear, clearcoatRoughness: .08 }) : new THREE.MeshStandardMaterial({ color: c, roughness: o.rough ?? .6, metalness: o.metal ?? 0 });
  if (o.opacity !== undefined) { m.transparent = true; m.opacity = o.opacity; m.depthWrite = false; } if (o.side) m.side = o.side; if (o.glow) { m.emissive = new THREE.Color(o.glowColor || c); m.emissiveIntensity = o.glow; } M.set(k, m); return m;
}
export const glass = (o = {}) => { const k = 'glass' + JSON.stringify(o); if (!M.has(k)) { const m = new THREE.MeshPhysicalMaterial({ color: o.tint || '#aebfc4', roughness: o.rough ?? .04, metalness: 0, transparent: true, opacity: o.opacity ?? .16, depthWrite: false, side: THREE.DoubleSide, specularIntensity: 1 }); M.set(k, m); } return M.get(k); };
/** Emissive material; L.power scales it with the circuit it belongs to. */
export function glow(c, i = 4) { const m = new THREE.MeshStandardMaterial({ color: '#111', emissive: c, emissiveIntensity: i, roughness: .5 }); m.userData.base = i; return m; }
/** Canvas-drawn texture for screens, signs, whiteboards, paper. */
export function paint(w, h, fn, { srgb = true } = {}) { const c = document.createElement('canvas'); c.width = w; c.height = h; const g = c.getContext('2d'); fn(g, w, h); const t = new THREE.CanvasTexture(c); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; t.userData = { c, g }; return t; }
export const image = (t, o = {}) => o.glow ? new THREE.MeshStandardMaterial({ color: '#050505', emissive: '#fff', emissiveMap: t, emissiveIntensity: o.glow, roughness: .25 }) : new THREE.MeshStandardMaterial({ map: t, roughness: o.rough ?? .8, transparent: !!o.alpha, side: o.side || THREE.FrontSide });
