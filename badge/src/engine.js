// BADGE renderer: HDR forward pipeline with a shared atmosphere, cascaded sun,
// street-canyon sky occlusion, baked streetlight irradiance and planar wet-road reflections.
import * as THREE from 'three';
import { EffectComposer, RenderPass, EffectPass, BloomEffect, SMAAEffect, Effect, BlendFunction } from 'postprocessing';
import { N8AOPostPass } from 'n8ao';

export const WORLD = 720;                     // metres covered by the top-down light/occlusion maps
const V3 = (x, y, z) => new THREE.Vector3(x, y, z);
const col = (r, g, b) => new THREE.Color(r, g, b);

/** uniforms shared by every material in the game */
export const G = {
  uTime: { value: 0 }, uSunDir: { value: V3(0, 1, 0) }, uSunCol: { value: col(1, 1, 1) },
  uZenith: { value: col(.1, .2, .5) }, uHorizon: { value: col(.6, .7, .8) }, uGlow: { value: col(1, .5, .2) },
  uCloud: { value: col(1, 1, 1) }, uCloudDk: { value: col(.3, .3, .35) }, uCover: { value: .45 }, uDisc: { value: 1 }, uStars: { value: 0 },
  uFog: { value: new THREE.Vector2(.0011, 90) }, uBounce: { value: col(.2, .15, .1) }, uNight: { value: 0 }, uLit: { value: .3 }, uDayIn: { value: 1 },
  uVis: { value: null }, uLamp: { value: null }, uLampI: { value: 0 }, uWet: { value: 0 }, uRain: { value: 0 },
  uRefl: { value: null }, uReflOn: { value: 0 }, uRes: { value: new THREE.Vector2(1, 1) }, uMasks: { value: null }, uCas: { value: new THREE.Vector3(17, 60, 230) },
  uHP: { value: Array.from({ length: 6 }, () => new THREE.Vector4()) }, uHD: { value: Array.from({ length: 6 }, () => new THREE.Vector4(1, 0, 0, 0)) },
  uStrobe: { value: new THREE.Vector4(0, 0, 0, 0) }, uStrobePos: { value: V3(0, -99, 0) },
};

// ---------------------------------------------------------------- global chunk patch: one sun, three cascades
{
  const C = THREE.ShaderChunk, a = 'directionalLight = directionalLights[ i ];';
  let s = C.lights_fragment_begin; const at = s.indexOf(a), end = s.indexOf('#pragma unroll_loop_end', at);
  const body = s.slice(at, end), close = body.lastIndexOf('}');
  s = s.slice(0, at) + 'if ( UNROLLED_LOOP_INDEX == badgeCascade ) {\n' + body.slice(0, close) + '}\n}\n' + s.slice(end);
  s = s.replace('DirectionalLight directionalLight;', 'DirectionalLight directionalLight;\n float badgeD = length( vViewPosition );\n int badgeCascade = badgeD < BADGE_C0 ? 0 : ( badgeD < BADGE_C1 ? 1 : 2 );');
  C.lights_fragment_begin = '#ifndef BADGE_C0\n#define BADGE_C0 16.5\n#define BADGE_C1 58.0\n#endif\n' + s;
}

export const ATMOS = /* glsl */`
uniform vec3 uSunDir,uSunCol,uZenith,uHorizon,uGlow; uniform vec2 uFog;
vec3 skyBase(vec3 d){
  float h=max(d.y,0.0); vec3 c=mix(uHorizon,uZenith,pow(1.0-exp(-h*3.4),0.8));
  float s=max(dot(d,uSunDir),0.0); float az=max(dot(normalize(d.xz+1e-4),normalize(uSunDir.xz+1e-4)),0.0);
  return c+uGlow*(az*az*az*exp(-h*5.5)*.75+pow(s,10.0)*.45+pow(s,90.0)*1.3);
}
vec3 atmos(vec3 c,vec3 wp){
  vec3 v=wp-cameraPosition; float d=length(v); v/=max(d,1e-3);
  float k=v.y/uFog.y; float t=abs(k)<1e-5?d:(1.0-exp(-clamp(k*d,-30.0,30.0)))/k;
  float f=1.0-exp(-uFog.x*exp(-max(cameraPosition.y,0.0)/uFog.y)*t);
  return mix(c,skyBase(normalize(vec3(v.x,max(v.y,0.015),v.z))),clamp(f,0.0,1.0));
}`;

const WORLD_GLSL = /* glsl */`
varying vec3 vWPos; varying vec3 vWNor;
uniform sampler2D uVis,uLamp,uMasks; uniform float uLampI,uNight,uTime,uWet; uniform vec3 uBounce;
uniform vec4 uStrobe; uniform vec3 uStrobePos;
vec2 worldUv(vec2 p){ return p/${WORLD.toFixed(1)}+.5; }
float skyVis(vec3 p){                                   // baked sky visibility at 1 / 12 / 35 / 80 m
  vec4 v=texture2D(uVis,worldUv(p.xz)); float y=p.y;
  return y<12.0?mix(v.x,v.y,clamp((y-1.0)/11.0,0.0,1.0)):(y<35.0?mix(v.y,v.z,(y-12.0)/23.0):mix(v.z,v.w,clamp((y-35.0)/45.0,0.0,1.0)));
}
vec3 lampIrr(vec3 p,vec3 n){
  vec3 l=texture2D(uLamp,worldUv(p.xz+n.xz*1.6)).rgb; float h=p.y;
  float up=clamp(n.y,0.0,1.0), side=1.0-abs(n.y);
  return l*uLampI*(up*exp(-h*.05)+side*.52*exp(-max(h-7.5,0.0)*.30)+.07);
}
uniform vec4 uHP[6],uHD[6];
vec3 headIrr(vec3 p,vec3 n){                             // low-beam pools from the six nearest cars
  float s=0.0; for(int i=0;i<6;i++){ float w=uHP[i].w; if(w<.01) continue; vec3 v=p-uHP[i].xyz; float d2=dot(v,v); if(d2>4900.0) continue; vec3 l=v/sqrt(d2+1e-3); vec3 f=uHD[i].xyz; float a=dot(l,f); if(a<.80) continue;
    float h=(l.x*-f.z+l.z*f.x)/a, y=l.y; float lobe=exp(-pow((h-.07)*5.2,2.0))+exp(-pow((h+.07)*5.2,2.0)); float cut=smoothstep(.035,-.02,y-.03*step(0.0,h))*.96+.04; s+=w*lobe*cut*smoothstep(.80,.90,a)*(max(dot(n,-l),0.0)*.9+.1)/(1.0+d2*.0085); }
  return vec3(1.0,.93,.80)*s; }
float hash12(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float hash13(vec3 p){ p=fract(p*.1031); p+=dot(p,p.zyx+31.32); return fract((p.x+p.y)*p.z); }
`;
const INDIRECT = /* glsl */`
{
  vec3 wn=normalize(vWNor); float vis=skyVis(vWPos+wn*1.3);
  reflectedLight.indirectDiffuse*=vis;
  reflectedLight.indirectSpecular*=mix(vis,1.0,.30);
  #ifdef USE_CLEARCOAT
    clearcoatSpecularIndirect*=mix(vis,1.0,.45);
  #endif
  vec3 extra=uBounce*(1.0-vis)*(.62-.38*wn.y)+lampIrr(vWPos,wn); if(uNight>.03) extra+=headIrr(vWPos,wn);
  vec3 sv=uStrobePos-vWPos; float sd=dot(sv,sv);          // emergency strobes wash nearby surfaces
  extra+=uStrobe.rgb*uStrobe.a*max(dot(wn,normalize(sv))*.8+.2,0.0)*smoothstep(3.0,9.0,sd)/(1.0+sd*.040);
  #if defined( PHYSICAL ) || defined( STANDARD )
    reflectedLight.indirectDiffuse+=extra*material.diffuseContribution*RECIPROCAL_PI;
  #endif
}`;

const clip = (s, token, add, before) => { if (!s.includes(token)) throw new Error('shader token missing: ' + token); return s.replace(token, before ? add + '\n' + token : token + '\n' + add); };
/** give a material the shared world lighting; opts.vert/frag hooks let special surfaces extend it */
export function enhance(m, o = {}) {
  if (m.userData.enh) return m; m.userData.enh = 1; m.fog = false;
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, G, o.uniforms || {});
    let v = s.vertexShader, f = s.fragmentShader;
    v = clip(v, '#include <common>', 'varying vec3 vWPos; varying vec3 vWNor;' + (o.vc ? 'attribute vec4 aTint; varying vec3 vTint;' : '') + (o.vpars || ''));
    v = clip(v, '#include <fog_vertex>', `{ vec4 w=vec4(transformed,1.0);
      #ifdef USE_INSTANCING
        w=instanceMatrix*w;
      #endif
      vWPos=(modelMatrix*w).xyz; vWNor=normalize((vec4(transformedNormal,0.0)*viewMatrix).xyz); ${o.vc ? 'vTint=aTint.rgb*aTint.rgb;' : ''} ${o.vmain || ''} }`);
    f = clip(f, '#include <common>', WORLD_GLSL + ATMOS + (o.vc ? 'varying vec3 vTint;' : '') + (o.fpars || ''));
    if (o.vc) f = clip(f, '#include <color_fragment>', 'diffuseColor.rgb*=vTint;');
    if (o.fcolor) f = clip(f, '#include <alphatest_fragment>', o.fcolor, true);
    if (o.frough) f = clip(f, '#include <roughnessmap_fragment>', o.frough);
    if (m.userData.packed) {       // normal.xy + roughness packed in one texture
      f = f.replace('#include <normal_fragment_maps>', `vec3 nrS=texture2D(normalMap,vNormalMapUv).rgb; vec3 mapN=vec3(nrS.xy*2.0-1.0,0.0); mapN.z=sqrt(max(1.0-dot(mapN.xy,mapN.xy),.05)); mapN.xy*=normalScale; ${o.fnormal || ''} normal=normalize(tbn*mapN); roughnessFactor*=nrS.b*1.02; ${o.fafter || ''}`);
    } else if (o.fafter) f = clip(f, '#include <normal_fragment_maps>', o.fafter);
    if (o.fmaterial) f = clip(f, '#include <lights_physical_fragment>', o.fmaterial);
    f = clip(f, '#include <aomap_fragment>', INDIRECT);
    if (o.flight) f = clip(f, '#include <opaque_fragment>', o.flight, true);
    f = clip(f, '#include <fog_fragment>', o.nofog ? '' : 'gl_FragColor.rgb=atmos(gl_FragColor.rgb,vWPos);');
    s.vertexShader = v; s.fragmentShader = f;
  };
  const key = 'b' + (o.key || '') + (o.vc ? 'v' : '') + (m.userData.packed ? 'p' : ''); m.customProgramCacheKey = () => key;
  return m;
}

// ---------------------------------------------------------------- sky
const SKY_F = /* glsl */`
precision highp float; varying vec3 vDir; ${ATMOS}
uniform vec3 uCloud,uCloudDk; uniform float uCover,uDisc,uStars,uTime;
float h21(vec2 p){ vec3 q=fract(vec3(p.xyx)*.1031); q+=dot(q,q.yzx+33.33); return fract((q.x+q.y)*q.z); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*f*(f*(f*6.0-15.0)+10.0); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }
const mat2 R=mat2(1.6,1.2,-1.2,1.6);
float fbm(vec2 p){ float a=.5,s=0.0; for(int i=0;i<6;i++){ s+=a*vn(p); p=R*p; a*=.5; } return s; }
float fbm3(vec2 p){ float a=.5,s=0.0; for(int i=0;i<3;i++){ s+=a*vn(p); p=R*p; a*=.5; } return s; }
void main(){
  vec3 d=normalize(vDir); vec3 c=skyBase(d);
  if(d.y<0.0) c=mix(c,uHorizon*.55,smoothstep(0.0,-.25,d.y));
  float s=max(dot(d,uSunDir),0.0);
  if(uStars>.01&&d.y>0.0){ vec2 g=floor(d.xz/(d.y+.35)*430.0); float r=h21(g); c+=vec3(.80,.88,1.0)*step(.9982,r)*uStars*(.25+.75*h21(g+7.0))*smoothstep(0.0,.3,d.y); }
  if(d.y>.005){
    vec2 p=d.xz/(d.y+.16); vec2 w=vec2(uTime*.0035,uTime*.0012);
    vec2 q=p*.62+w; float warp=fbm3(q*1.7+3.1); float n=fbm(q+warp*.55);
    float cov=mix(.72,.30,uCover); float den=smoothstep(cov,cov+.26,n);
    vec2 ld=normalize(uSunDir.xz+1e-4)*.13; float n2=fbm3(q+ld+warp*.55)+.06; float lit=clamp(.5+(n-n2)*3.4,0.0,1.0);
    vec3 cc=mix(uCloudDk,uCloud,lit); cc+=uSunCol*.10*pow(s,8.0)*(1.0-den)*4.0*uDisc; cc+=uGlow*pow(s,4.0)*.35;
    float ci=fbm(p*vec2(.35,1.25)+w*2.0+9.0); float cir=smoothstep(.50,.86,ci)*.35*(1.0-uCover*.6);
    c=mix(c,mix(c,uCloud,.75),cir*smoothstep(.02,.25,d.y)); c=mix(c,mix(cc,c,exp(-d.y*9.0)),den*smoothstep(.005,.10,d.y)*.96);
    float disc=smoothstep(.99988,.99994,s); c+=uSunCol*uDisc*disc*22.0*(1.0-den*.96);
  }
  gl_FragColor=vec4(max(c,0.0),1.0);
}`;
export function makeSky() {
  const m = new THREE.ShaderMaterial({ uniforms: G, side: THREE.BackSide, depthWrite: false, depthTest: true, vertexShader: 'varying vec3 vDir; void main(){ vDir=position; vec4 p=projectionMatrix*mat4(mat3(modelViewMatrix))*vec4(position,1.0); gl_Position=p.xyww; }', fragmentShader: SKY_F });
  const s = new THREE.Mesh(new THREE.SphereGeometry(1, 48, 24), m); s.frustumCulled = false; s.renderOrder = 10; s.name = 'sky'; return s;
}

// ---------------------------------------------------------------- time of day
// hour: sun colour/intensity, zenith, horizon, glow, cloud lit/dark, bounce, exposure, lamps, window light, fog
const K = [
  [0, [.10, .13, .22], [.0030, .0050, .0120], [.020, .020, .026], [0, 0, 0], [.022, .022, .028], [.008, .009, .014], [0, 0, 0], 3.1, 1, .30, .0019],
  [5.2, [.10, .13, .22], [.006, .010, .024], [.030, .032, .044], [.01, .01, .012], [.030, .030, .038], [.010, .012, .018], [0, 0, 0], 2.9, 1, .22, .0024],
  [6.3, [2.4, 1.05, .42], [.055, .095, .20], [.34, .27, .25], [.55, .22, .07], [.62, .42, .34], [.10, .11, .16], [.06, .04, .03], 1.35, .5, .30, .0026],
  [7.6, [5.2, 3.5, 2.1], [.11, .22, .47], [.52, .55, .58], [.34, .20, .09], [1.05, .92, .80], [.30, .33, .40], [.32, .25, .19], .90, 0, .24, .0019],
  [12, [6.6, 6.1, 5.4], [.13, .29, .64], [.55, .69, .86], [.06, .06, .06], [1.35, 1.34, 1.32], [.46, .51, .60], [.52, .48, .43], .80, 0, .16, .0011],
  [16, [6.4, 5.35, 4.1], [.13, .27, .58], [.57, .66, .77], [.14, .10, .06], [1.30, 1.22, 1.10], [.42, .46, .54], [.48, .41, .34], .94, 0, .18, .0012],
  [17.9, [6.6, 3.9, 1.85], [.115, .215, .44], [.56, .50, .47], [.62, .33, .12], [1.20, .86, .60], [.26, .29, .38], [.36, .26, .19], 1.20, .10, .30, .0018],
  [18.9, [2.6, .95, .32], [.055, .095, .215], [.40, .27, .24], [.78, .27, .07], [.78, .38, .24], [.10, .10, .15], [.08, .05, .035], 1.30, .75, .42, .0022],
  [19.7, [.10, .10, .14], [.020, .040, .105], [.125, .105, .135], [.16, .07, .045], [.15, .11, .13], [.030, .034, .055], [.006, .005, .005], 2.05, 1, .48, .0021],
  [20.8, [.10, .13, .22], [.0042, .0074, .0165], [.034, .031, .042], [.012, .009, .008], [.034, .031, .040], [.011, .012, .019], [0, 0, 0], 2.85, 1, .46, .0019],
  [24, [.10, .13, .22], [.0030, .0050, .0120], [.020, .020, .026], [0, 0, 0], [.022, .022, .028], [.008, .009, .014], [0, 0, 0], 3.1, 1, .30, .0019],
];
const lerp = (a, b, t) => a + (b - a) * t;
export function sampleTOD(h) {
  h = ((h % 24) + 24) % 24; let i = 0; while (K[i + 1][0] < h) i++; const a = K[i], b = K[i + 1], t = (h - a[0]) / (b[0] - a[0]), mix = k => Array.isArray(a[k]) ? a[k].map((v, j) => lerp(v, b[k][j], t)) : lerp(a[k], b[k], t);
  return { sun: mix(1), zen: mix(2), hor: mix(3), glow: mix(4), cl: mix(5), cd: mix(6), bounce: mix(7), exp: mix(8), lamp: mix(9), lit: mix(10), fog: mix(11) };
}
export function sunVector(h, out) {
  const t = (h - 6) / 13, el = Math.sin(t * Math.PI) * 58 * Math.PI / 180, az = (90 + t * 180) * Math.PI / 180;
  if (h > 6.02 && h < 19.1) return out.set(Math.sin(az) * Math.cos(el), Math.max(Math.sin(el), .035), -Math.cos(az) * Math.cos(el)).normalize();
  return out.set(.45, .74, .50).normalize();      // moon
}

// ---------------------------------------------------------------- filmic grade
class Grade extends Effect {
  constructor() {
    super('Grade', /* glsl */`
uniform float uExp,uGrain,uVig,uSat,uT,uCon; 
vec3 agx(vec3 v){
  const mat3 A=mat3(.842479062253094,.0423282422610123,.0423756549057051,.0784335999999992,.878468636469772,.0784336,.0792237451477643,.0791661274605434,.879142973793104);
  const mat3 B=mat3(1.19687900512017,-.0528968517574562,-.0529716355144438,-.0980208811401368,1.15190312990417,-.0980434501171241,-.0990297440797205,-.0989611768448433,1.15107367264116);
  v=A*v; v=clamp(log2(max(v,1e-10)),-12.47393,4.026069); v=(v+12.47393)/16.5;
  vec3 x2=v*v,x4=x2*x2; v=15.5*x4*x2-40.14*x4*v+31.96*x4-6.868*x2*v+.4298*x2+.1191*v-.00232;
  float l=dot(v,vec3(.2126,.7152,.0722)); v=pow(max(v,0.0),vec3(uCon)); v=mix(v,v*v*(3.0-2.0*v),.34); v=mix(vec3(dot(v,vec3(.2126,.7152,.0722))),v,uSat);
  v=B*v; return pow(max(v,0.0),vec3(2.2));
}
void mainImage(const in vec4 i,const in vec2 uv,out vec4 o){
  vec3 c=i.rgb*uExp; vec2 q=uv-.5; c*=1.0-uVig*smoothstep(.15,.95,length(q*vec2(1.05,1.0))*1.25);
  c=agx(c); float g=fract(sin(dot(uv*resolution+uT,vec2(12.9898,78.233)))*43758.5453)-.5; c+=g*uGrain*(.25+sqrt(max(c,0.0))*.5); o=vec4(max(c,0.0),i.a);
}`, { blendFunction: BlendFunction.SRC, uniforms: new Map([['uExp', new THREE.Uniform(1)], ['uGrain', new THREE.Uniform(.010)], ['uVig', new THREE.Uniform(.34)], ['uSat', new THREE.Uniform(1.16)], ['uT', new THREE.Uniform(0)], ['uCon', new THREE.Uniform(1.16)]]) });
  }
}

export const QUALITY = {
  low: { pr: .8, msaa: 0, ao: 0, refl: 0, shadow: 1024, cas: 1, bloom: true, aniso: 2, peds: 12, cars: 12, smaa: false },
  medium: { pr: 1, msaa: 2, ao: 1, refl: .34, shadow: 1536, cas: 1, bloom: true, aniso: 4, peds: 20, cars: 20, smaa: true },
  high: { pr: 1.25, msaa: 4, ao: 2, refl: .5, shadow: 2048, cas: 1, bloom: true, aniso: 8, peds: 30, cars: 28, smaa: true },
  ultra: { pr: 2, msaa: 4, ao: 3, refl: .75, shadow: 4096, cas: 1, bloom: true, aniso: 16, peds: 40, cars: 34, smaa: true },
};

export class Engine {
  constructor(canvas, quality) {
    this.q = QUALITY[quality]; this.qName = quality;
    const r = this.r = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance', stencil: false, depth: false });
    r.toneMapping = THREE.NoToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false; r.shadowMap.autoUpdate = false;
    this.scene = new THREE.Scene(); this.camera = new THREE.PerspectiveCamera(58, 1, .08, 2600); this.sky = makeSky(); this.scene.add(this.sky);
    this.suns = [17, 60, 235].map((R, i) => {
      const l = new THREE.DirectionalLight(0xffffff, 1); l.castShadow = true; l.shadow.mapSize.set(this.q.shadow, this.q.shadow); const c = l.shadow.camera; c.left = c.bottom = -R; c.right = c.top = R; c.near = 1; c.far = 900;
      l.shadow.bias = [-.00012, -.00022, -.0006][i]; l.shadow.normalBias = [.022, .07, .30][i]; l.shadow.radius = [2.2, 1.6, 1.1][i]; l.shadow.autoUpdate = false; l.userData.R = R; this.scene.add(l, l.target); return l;
    });
    this.hour = 18; this.weather = { cover: .42, rain: 0, wet: 0 }; this.dyn = 1; this.frame = 0; this.hideInRefl = []; this._sv = V3(0, 0, 0);
    this.pmrem = new THREE.PMREMGenerator(r); this.mirrorCam = new THREE.PerspectiveCamera(); this.composer = null;
  }
  initPost() {
    const { r, q } = this; this.composer?.dispose();
    const c = this.composer = new EffectComposer(r, { frameBufferType: THREE.HalfFloatType, multisampling: q.msaa }); c.addPass(new RenderPass(this.scene, this.camera));
    if (q.ao) {
      const ao = this.ao = new N8AOPostPass(this.scene, this.camera, 8, 8); const k = ao.configuration; k.aoRadius = 1.9; k.distanceFalloff = .9; k.intensity = 2.5; k.color.setRGB(.01, .012, .016); k.halfRes = q.ao < 3; k.depthAwareUpsampling = true; k.gammaCorrection = false; k.aoSamples = [0, 8, 12, 16][q.ao]; k.denoiseSamples = [0, 4, 6, 8][q.ao]; k.denoiseRadius = 8; k.screenSpaceRadius = false; c.addPass(ao);
    }
    this.bloom = new BloomEffect({ mipmapBlur: true, luminanceThreshold: 1.1, luminanceSmoothing: .35, intensity: .55, radius: .78 }); this.grade = new Grade();
    c.addPass(new EffectPass(this.camera, this.bloom, this.grade)); if (q.smaa) c.addPass(new EffectPass(this.camera, new SMAAEffect()));
    this.reflRT?.dispose(); this.reflRT = null;
    if (q.refl) { this.reflRT = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }); G.uRefl.value = this.reflRT.texture; }
    this.resize(true);
  }
  resize(force) {
    const w = innerWidth, h = innerHeight, pr = Math.min(devicePixelRatio || 1, this.q.pr) * (this.q.pr < 1 ? this.q.pr : 1) * this.dyn;
    if (!force && w === this.w && h === this.h && pr === this.pr) return; this.w = w; this.h = h; this.pr = pr;
    this.r.setPixelRatio(pr); this.composer.setSize(w, h); this.camera.aspect = w / h; this.camera.updateProjectionMatrix(); this.r.getDrawingBufferSize(G.uRes.value); this.reflRT?.setSize(Math.max(8, G.uRes.value.x * this.q.refl | 0), Math.max(8, G.uRes.value.y * this.q.refl | 0));
  }
  /** push time and weather into every shader */
  applyTime() {
    const k = sampleTOD(this.hour), w = this.weather, oc = THREE.MathUtils.smoothstep(w.cover, .62, 1), day = Math.max(0, 1 - k.lamp);
    const set = (u, a) => u.value.setRGB(a[0], a[1], a[2]); sunVector(this.hour, G.uSunDir.value);
    const lum = a => a[0] * .3 + a[1] * .59 + a[2] * .11, grey = (a, t, g = 1) => { const l = lum(a) * g; return a.map(v => lerp(v, l, t)); };
    set(G.uSunCol, k.sun); set(G.uZenith, grey(k.zen, oc * .85, 1.5)); set(G.uHorizon, grey(k.hor, oc * .8, .95)); set(G.uGlow, k.glow.map(v => v * (1 - oc * .9))); set(G.uCloud, grey(k.cl, oc * .7, lerp(1, .62, oc))); set(G.uCloudDk, grey(k.cd, oc * .6, lerp(1, .9, oc))); set(G.uBounce, k.bounce.map(v => v * (1 - oc * .8)));
    G.uCover.value = w.cover; G.uNight.value = THREE.MathUtils.smoothstep(k.lamp, .2, .95); G.uStars.value = THREE.MathUtils.smoothstep(k.exp, 2.3, 2.9) * Math.max(0, 1 - w.cover * 1.25); G.uLit.value = k.lit; G.uLampI.value = THREE.MathUtils.clamp(k.lamp + oc * .25 * day, 0, 1); G.uDayIn.value = THREE.MathUtils.clamp(lum(k.hor) * 1.6, 0, 1);
    G.uFog.value.set(k.fog * (1 + oc * 1.4 + w.rain * 1.6), 90); G.uWet.value = w.wet; G.uRain.value = w.rain; this.exposure = k.exp * (1 + oc * .22);
    const moon = this.hour > 19.1 || this.hour < 6.02, e = (moon ? .9 : 1) * (1 - oc * .93); this.suns.forEach(l => { l.color.setRGB(...k.sun); l.intensity = e; }); this.sunDirty = 3;
  }
  /** capture sky + city into the image-based light */
  captureEnv(pos, which = 'scene') {
    const rt = new THREE.WebGLCubeRenderTarget(256, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cc = new THREE.CubeCamera(.3, 2400, rt); cc.position.copy(pos); this.scene.add(cc);
    const on = G.uReflOn.value; G.uDisc.value = 0; G.uReflOn.value = 0; cc.update(this.r, this.scene); G.uDisc.value = 1; G.uReflOn.value = on; this.scene.remove(cc);
    const t = this.pmrem.fromCubemap(rt.texture); rt.dispose(); const old = this['_env' + which]; this['_env' + which] = t; if (which === 'scene') this.scene.environment = t.texture; else this.onStreetEnv?.(t.texture); old?.dispose(); return t.texture;
  }
  /** refresh the street reflection probe one cube face per frame so it never hitches */
  probeStart(pos) { if (this.probe) return; const rt = new THREE.WebGLCubeRenderTarget(128, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter }), cc = new THREE.CubeCamera(.3, 2400, rt); cc.position.copy(pos); cc.coordinateSystem = this.r.coordinateSystem; cc.updateCoordinateSystem(); cc.updateMatrixWorld(true); this.probe = { rt, cc, i: 0 }; }
  probeStep() {
    const p = this.probe; if (!p) return; const r = this.r, old = r.getRenderTarget(), on = G.uReflOn.value, su = r.shadowMap.needsUpdate; G.uDisc.value = 0; G.uReflOn.value = 0; r.shadowMap.needsUpdate = false; p.rt.texture.generateMipmaps = p.i === 5; r.setRenderTarget(p.rt, p.i); r.clear(); r.render(this.scene, p.cc.children[p.i]); r.setRenderTarget(old); G.uDisc.value = 1; G.uReflOn.value = on; r.shadowMap.needsUpdate = su;
    if (++p.i === 6) { const t = this.pmrem.fromCubemap(p.rt.texture), prev = this._envstreet; this._envstreet = t; this.onStreetEnv?.(t.texture); prev?.dispose(); p.rt.dispose(); this.probe = null; }
  }
  setQuality(name) {
    this.q = QUALITY[name]; this.qName = name; this.dyn = 1; for (const l of this.suns) { l.shadow.mapSize.set(this.q.shadow, this.q.shadow); l.shadow.map?.dispose(); l.shadow.map = null; } this.sunDirty = 3; this.initPost();
  }
  skyEnv() { const s = new THREE.Scene(), k = makeSky(); s.add(k); G.uDisc.value = 0; const t = this.pmrem.fromScene(s, 0, .1, 100); G.uDisc.value = 1; this._envscene?.dispose(); this._envscene = t; this.scene.environment = t.texture; }
  updateSuns() {
    const d = G.uSunDir.value, cam = this.camera.position;
    this.suns.forEach((l, i) => {
      const every = [1, 2, 8][i]; if (!this.sunDirty && this.frame % every) { l.shadow.needsUpdate = false; return; }
      const R = l.userData.R, tx = 2 * R / l.shadow.mapSize.x, v = this._sv.copy(cam); v.y = Math.min(v.y, 30);
      // snap to shadow texels so edges do not crawl
      const z = d, x = V3(0, 1, 0).cross(z).normalize(), y = V3(0, 0, 0).crossVectors(z, x), a = Math.round(v.dot(x) / tx) * tx, b = Math.round(v.dot(y) / tx) * tx, c = v.dot(z); v.set(0, 0, 0).addScaledVector(x, a).addScaledVector(y, b).addScaledVector(z, c);
      l.target.position.copy(v); l.position.copy(v).addScaledVector(d, 440); l.target.updateMatrixWorld(); l.updateMatrixWorld(); l.shadow.needsUpdate = true;
    });
    if (this.sunDirty) this.sunDirty--; this.r.shadowMap.needsUpdate = true;
  }
  renderReflection() {
    const use = this.reflRT && (G.uWet.value > .02 || this.alwaysRefl); G.uReflOn.value = use ? 1 : 0; if (!use) return;
    const c = this.camera, m = this.mirrorCam; m.copy(c, false); m.matrixAutoUpdate = false; c.updateMatrixWorld();
    const S = new THREE.Matrix4().makeScale(1, -1, 1); m.matrixWorld.copy(S).multiply(c.matrixWorld).multiply(new THREE.Matrix4().makeScale(1, -1, 1)); m.matrix.copy(m.matrixWorld); m.matrixWorldInverse.copy(m.matrixWorld).invert(); m.matrixWorld.decompose(m.position, m.quaternion, m.scale); m.projectionMatrix.copy(c.projectionMatrix); m.projectionMatrixInverse.copy(c.projectionMatrixInverse);
    const vis = this.hideInRefl.map(o => o.visible); this.hideInRefl.forEach(o => o.visible = false); G.uReflOn.value = 0; const su = this.r.shadowMap.needsUpdate; this.r.shadowMap.needsUpdate = false;
    const rt = this.r.getRenderTarget(); this.r.setRenderTarget(this.reflRT); this.r.clear(); this.r.render(this.scene, m); this.r.setRenderTarget(rt); this.r.shadowMap.needsUpdate = su; this.hideInRefl.forEach((o, i) => o.visible = vis[i]); G.uReflOn.value = 1;
  }
  render(dt) {
    this.frame++; this.r.info.reset(); G.uTime.value += dt; this.sky.position.copy(this.camera.position); this.camera.updateMatrixWorld(); this.updateSuns(); this.renderReflection();
    const u = this.grade.uniforms; u.get('uExp').value = this.exposure * (this.expMul || 1); u.get('uT').value = (this.frame * 7.13) % 61; this.bloom.intensity = lerp(.42, .85, G.uNight.value); this.bloom.luminanceMaterial.threshold = lerp(2.6, 1.0, G.uNight.value) / this.exposure; this.composer.render(dt);
  }
}

const LT = new THREE.TextureLoader();
export async function loadTex(url, srgb, aniso = 8, repeat = true) {
  const t = await LT.loadAsync(url); t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = aniso; return t;
}
/** standard surface built from a <name>.webp + packed <name>_nr.jpg pair; uv are in metres */
export function surface(tx, name, size, o = {}) {
  const m = new THREE.MeshStandardMaterial({ map: tx[name], normalMap: tx[(o.nr || name) + '_nr'], roughness: o.rough ?? 1, metalness: 0 }); const sz = Array.isArray(size) ? size : [size, size]; m.map.repeat.set(1 / sz[0], 1 / sz[1]); m.normalMap.repeat.set(1 / sz[0], 1 / sz[1]); m.userData.packed = 1; m.normalScale.setScalar(o.bump ?? 1); if (o.color) m.color.set(o.color);
  m.name = name; return enhance(m, o);
}
