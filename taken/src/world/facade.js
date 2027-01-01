// City buildings drawn as one instanced mesh per wall material. Windows are recessed and show ray-cast rooms behind the glass.
import * as THREE from 'three';
import { tex } from '../core/assets.js';
export const NIGHT = { value: 0 };
const GLSL = `
varying vec3 vF; flat varying vec3 vFT; flat varying vec3 vFN; varying vec3 vFW; flat varying vec4 vA; flat varying vec4 vB; flat varying vec4 vC; uniform float uNight;
float hh( vec2 p ){ p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
vec3 gEm; float gGl;
vec3 room( vec2 p, vec2 cs, vec3 d, vec2 id, float seed, float lit, bool shop, out vec3 em ){
  float dp = shop ? 5.5 : 3.6, r1 = hh( id + seed ), r2 = hh( id * 1.7 + seed + 3.1 ), r3 = hh( id.yx * 2.3 + seed + 7.7 );
  vec3 t3 = vec3( ( d.x > 0. ? cs.x - p.x : - p.x ) / d.x, ( d.y > 0. ? cs.y - p.y : - p.y ) / d.y, dp / d.z ); float t = min( t3.x, min( t3.y, t3.z ) ); vec3 q = vec3( p, 0. ) + d * t;
  vec3 wc = mix( vec3( .62, .58, .5 ), vec3( .42, .48, .52 ), r2 ) * ( .7 + .4 * r3 ), c = wc; float fall = exp( - q.z * .16 );
  if ( t == t3.y ) c = d.y > 0. ? vec3( .8 ) : vec3( .2, .16, .13 ); else if ( t == t3.x ) c *= .78; else if ( shop && vC.w < 1.5 ) { vec2 g = floor( q.xy / vec2( .34, .42 ) ); c = mix( vec3( .2 ), vec3( hh( g + seed ), hh( g + 5.3 ), hh( g + 9.1 ) ) * .8 + .1, step( .25, hh( g * 1.3 + id ) ) ) * step( .08, fract( q.y / .42 ) ); } else { vec2 g = abs( q.xy - cs * vec2( .3 + r2 * .4, .55 ) ); if ( g.x < .45 && g.y < .3 ) c = vec3( r1, r2, r3 ) * .5; }
  float tz = dp * ( .35 + .3 * r3 ); vec2 f = p + d.xy / d.z * tz; if ( tz / d.z < t && f.y < .5 + r1 * .5 && f.x > cs.x * r2 * .5 && f.x < cs.x * ( .45 + r2 * .5 ) ) { c = vec3( .12, .1, .09 ) + .12 * r3; }
  float on = step( r1, lit ); vec3 lc = mix( vec3( 1., .74, .45 ), vec3( .86, .94, 1. ), step( .68, r3 ) ) * ( .45 + r2 * .8 );
  float cu = step( r3, .34 ); if ( ! shop && cu > .5 ) { float e = .18 + r1 * .34; if ( min( p.x, cs.x - p.x ) < cs.x * e ) { c = vec3( .58, .53, .46 ) * ( .7 + .3 * sin( p.x * 42. ) ); fall = .5; } }
  if ( ! shop && r2 > .82 && p.y > cs.y * ( .35 + r1 * .4 ) ) { c = vec3( .55 ) * ( .75 + .25 * step( .4, fract( p.y * 22. ) ) ); fall = .5; }
  em = c * lc * on * fall * mix( .12, 1., uNight ) * ( shop ? 1.25 : .95 ); return c * .16 * fall; }
void facade( inout vec4 dc ){
  gEm = vec3( 0. ); gGl = 0.; if ( abs( vFN.y ) > .5 ) { dc.rgb = vec3( .16, .165, .17 ) * ( .8 + .4 * hh( floor( vFW.xz * 1.5 ) ) ); return; }
  float fh = vA.x, span = vF.z, n = max( 1., floor( span / vA.y + .01 ) ), bw = span / n, gh = vC.x, gf = vB.w, H = vC.y; vec2 w = vF.xy; vec3 V = vFW - cameraPosition, d = vec3( dot( V, vFT ), V.y, max( .02, - dot( V, vFN ) ) ); d = normalize( d );
  bool shop = w.y < gh; vec2 cs = shop ? vec2( span / max( 1., floor( span / vC.z + .01 ) ), gh ) : vec2( bw, fh ); vec2 id = shop ? vec2( floor( w.x / cs.x ), - 7. ) : vec2( floor( w.x / bw ), floor( ( w.y - gh ) / fh ) ), p = shop ? vec2( mod( w.x, cs.x ), w.y ) : vec2( mod( w.x, bw ), mod( w.y - gh, fh ) ); id += floor( vFN.xz * 13. + 20.5 ) * 31.;
  vec2 lo = shop ? vec2( .22, .42 ) : vec2( bw * ( .5 - gf * .5 ), mix( 1., .1, smoothstep( .5, .95, gf ) ) ), hi = shop ? vec2( cs.x - .22, gh - 1.05 ) : vec2( bw * ( .5 + gf * .5 ), fh - mix( .5, .08, smoothstep( .5, .95, gf ) ) );
  if ( w.y > H - 1.05 || ( vC.w > .5 && vC.w < 1.5 && shop ) ) return; if ( p.x < lo.x || p.y < lo.y || p.x > hi.x || p.y > hi.y ) { if ( ! shop && p.y > lo.y - .1 && p.y < lo.y && p.x > lo.x - .08 && p.x < hi.x + .08 ) dc.rgb *= 1.35; return; }
  float rc = shop ? .22 : .16; vec2 g = p + d.xy / d.z * rc; if ( g.x < lo.x || g.y < lo.y || g.x > hi.x || g.y > hi.y ) { dc.rgb *= g.y > hi.y ? .3 : g.y < lo.y ? .9 : .55; return; }
  vec2 e = min( g - lo, hi - g ); float fw = shop ? .07 : .05, mid = abs( g.x - ( lo.x + hi.x ) * .5 ); bool bar = min( e.x, e.y ) < fw || ( hi.x - lo.x > 1.15 && mid < fw * .5 ) || ( ! shop && gf < .7 && abs( g.y - mix( lo.y, hi.y, .55 ) ) < .025 );
  if ( bar ) { dc.rgb = mix( vec3( .05 ), vec3( .6, .58, .54 ), step( .5, fract( vA.z * 7.3 ) ) * step( gf, .7 ) ); return; }
  vec3 em; dc.rgb = room( g, cs, d, id, vA.z, shop ? .82 : vA.w, shop, em ); gEm = em; gGl = 1.; }
`;
/** list: {x,z,w,d,h,ry,wall:'brick'|'concrete'|'greyplaster',tint,floor,bay,glass(0..1),ground,shop(width, 0=blank),lit} */
export function buildFacades(L, list) {
  const by = {}; for (const b of list) (by[b.wall || 'concrete'] ??= []).push(b); const box = new THREE.BoxGeometry(1, 1, 1).translate(0, .5, 0);
  for (const [wall, bs] of Object.entries(by)) {
    const T = (q, s) => tex(`mat_${wall}_${q}.webp`, { srgb: s, repeat: true }), m = new THREE.MeshStandardMaterial({ map: T('c', true), normalMap: T('n', false), roughness: .9, metalness: 0 }); m.normalScale.setScalar(.7);
    m.onBeforeCompile = s => { s.uniforms.uNight = NIGHT; s.vertexShader = s.vertexShader.replace('#include <common>', `#include <common>\nattribute vec4 iA; attribute vec4 iB; attribute vec4 iC; varying vec3 vF; flat varying vec3 vFT; flat varying vec3 vFN; varying vec3 vFW; flat varying vec4 vA; flat varying vec4 vB; flat varying vec4 vC;`).replace('#include <uv_vertex>', `#include <uv_vertex>
        { vec3 sc = vec3( length( instanceMatrix[0].xyz ), length( instanceMatrix[1].xyz ), length( instanceMatrix[2].xyz ) ); mat3 R = mat3( instanceMatrix[0].xyz / sc.x, instanceMatrix[1].xyz / sc.y, instanceMatrix[2].xyz / sc.z ); vec3 p = position * sc; bool sx = abs( normal.x ) > .5; vec3 tl = sx ? vec3( 0., 0., - sign( normal.x ) ) : vec3( sign( normal.z ), 0., 0. ); float sp = sx ? sc.z : sc.x; vF = vec3( dot( p, tl ) + sp * .5, p.y, sp ); vFT = R * tl; vFN = R * normal; vFW = ( instanceMatrix * vec4( position, 1. ) ).xyz; vA = iA; vB = iB; vC = iC;
        vMapUv = vF.xy / 2.4; vNormalMapUv = vMapUv; }`);
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\n' + GLSL).replace('#include <map_fragment>', '#include <map_fragment>\n diffuseColor.rgb *= vB.rgb; facade( diffuseColor );').replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix( roughnessFactor, .045, gGl );').replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n metalnessFactor = mix( 0., .18 + .25 * step( .8, vB.w ), gGl ); diffuseColor.rgb = mix( diffuseColor.rgb, mix( diffuseColor.rgb, vec3( .5, .56, .6 ), .3 ), gGl );').replace('#include <normal_fragment_maps>', 'vec3 gN0 = normal;\n#include <normal_fragment_maps>\n normal = normalize( mix( normal, gN0, gGl ) );').replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n totalEmissiveRadiance += gEm * 1.5 + diffuseColor.rgb * vec3( 1., .68, .4 ) * uNight * step( .99, uNight ) * ( 1. - gGl ) * ( .16 * exp( - vF.y * .2 ) + .012 );'); }; m.customProgramCacheKey = () => 'facade';
    const g = box.clone(), N = bs.length, A = new Float32Array(N * 4), B = new Float32Array(N * 4), C = new Float32Array(N * 4), im = new THREE.InstancedMesh(g, m, N), M = new THREE.Matrix4(), q = new THREE.Quaternion(), c = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
    bs.forEach((b, i) => { im.setMatrixAt(i, M.compose(new THREE.Vector3(b.x, b.y ?? .14, b.z), q.setFromAxisAngle(up, b.ry || 0), new THREE.Vector3(b.w, b.h, b.d))); c.set(b.tint || '#fff'); A.set([b.floor || 3.3, b.bay || 2.8, (b.seed ?? L.rng.next()) * 50, b.lit ?? .34], i * 4); B.set([c.r, c.g, c.b, b.glass ?? .55], i * 4); C.set([b.ground ?? 4.2, b.h, b.shop || 4, b.shop === 0 ? 1 : b.lobby ? 2 : 0], i * 4); if (b.solid !== false) L.solid(b.x, b.z, b.w, b.d, 0, b.h, b.ry || 0); });
    g.setAttribute('iA', new THREE.InstancedBufferAttribute(A, 4)); g.setAttribute('iB', new THREE.InstancedBufferAttribute(B, 4)); g.setAttribute('iC', new THREE.InstancedBufferAttribute(C, 4)); im.castShadow = im.receiveShadow = true; im.frustumCulled = false; L.scene.add(im);
  }
}
