// Vehicle rendering: every car in the city (the player's cruiser included) is drawn from a small set of
// instanced batches. Named glTF materials are baked into vertex attributes so one car costs two draws.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/BufferGeometryUtils.js';
import { enhance, G } from './engine.js';

// name: [r,g,b, roughness, metalness, clearcoat, id]
export const ID = { paint: 1, livery: 2, plate: 3, led: 4, main: 5, fog: 6, turn: 7, tail: 8, rev: 9, red: 10, blue: 11, clear: 12, gauges: 13, screen: 14, mdt: 15, taxi: 16, cabin: 17 };
const M = {
  paint: [1, 1, 1, .42, .25, 1, 1], livery: [1, 1, 1, .42, .05, 1, 2], plate: [1, 1, 1, .5, 0, .3, 3], trim: [.011, .011, .012, .66, 0, 0, 0], gloss: [.010, .010, .012, .16, 0, .9, 0], lamp_in: [.42, .43, .45, .22, .85, 0, 0],
  led: [.80, .82, .85, .30, 0, 0, 4], led_main: [.72, .74, .78, .12, .6, 0, 5], led_fog: [.7, .7, .7, .3, 0, 0, 6], turn: [.60, .26, .05, .35, 0, .6, 7], tail: [.34, .012, .012, .30, 0, .6, 8], rev: [.62, .63, .65, .3, 0, .4, 9],
  grille: [.008, .008, .008, .8, 0, 0, 0], chrome: [.70, .71, .72, .12, 1, 0, 0], rubber: [.010, .010, .0105, .90, 0, 0, 0], rim: [.36, .37, .38, .30, .85, .2, 0], rim_dark: [.045, .046, .05, .38, .5, .3, 0], disc: [.34, .33, .32, .35, 1, 0, 0], gap: [.002, .002, .002, 1, 0, 0, 0],
  inner: [.006, .006, .006, 1, 0, 0, 17], handle: [1, 1, 1, .42, .25, 1, 1], mirror: [.80, .82, .84, .04, 1, 0, 0], dash: [.016, .016, .018, .72, 0, 0, 17], fabric: [.022, .022, .025, .96, 0, 0, 17], carpet: [.007, .007, .008, 1, 0, 0, 17], headliner: [.11, .105, .10, .96, 0, 0, 17],
  gauges: [.01, .01, .012, .3, 0, 0, 13], screen: [.01, .01, .012, .2, 0, 0, 14], mdt: [.01, .01, .012, .2, 0, 0, 15], taxi_sign: [.85, .82, .70, .4, 0, .4, 16], bar_red_led: [.55, .06, .05, .25, 0, .3, 10], bar_blue_led: [.05, .10, .62, .25, 0, .3, 11], bar_clear_led: [.7, .7, .72, .25, 0, .3, 12],
};
// glass: [r,g,b, roughness, 0, opacity, id]
const GL = { glass: [.010, .013, .014, .025, 0, .30, 0], glass_side: [.006, .008, .009, .025, 0, .62, 0], lens: [.03, .03, .032, .03, 0, .10, 0], tail_lens: [.30, .008, .008, .05, 0, .62, 8], bar_red: [.42, .010, .008, .08, 0, .58, 10], bar_blue: [.008, .030, .46, .08, 0, .58, 11], bar_clear: [.30, .30, .32, .08, 0, .30, 12] };

const VP = 'attribute vec4 aSurf; attribute float aId; attribute vec4 iCol,iA,iB; varying vec4 vSurf,vCol4,vA,vB; varying vec3 vLoc; flat varying int vId;';
const VM = 'vSurf=aSurf; vId=int(aId*255.0+.5); vCol4=iCol; vA=iA; vB=iB; vLoc=position;';
const LAMPS = /* glsl */`
varying vec4 vSurf,vCol4,vA,vB; varying vec3 vLoc; flat varying int vId; uniform sampler2D uLivery,uPlates; uniform float uTime2; varying vec2 vMUv; vec3 gEm=vec3(0.0); float gDirt=0.0;
float pulse(float t,float n){ float f=fract(t); return step(f,.5)*step(.25,fract(f*n*2.0)); }          // burst of n flashes, then dark
vec3 lampEm(int id,vec3 l,vec4 A,vec4 B){ // A: head, brake, turnL, turnR   B: bar mode, reverse, phase, plate row
  float s=l.z<0.0?-1.0:1.0; vec3 c=vec3(0.0);
  if(id==4) c=vec3(.92,.96,1.0)*(.9+2.4*step(.5,A.x)); else if(id==5) c=vec3(1.0,.95,.86)*A.x*17.0; else if(id==6) c=vec3(1.0,.93,.82)*A.x*1.5;
  else if(id==7) c=vec3(1.0,.34,.02)*(s<0.0?A.z:A.w)*6.5; else if(id==8) c=vec3(1.0,.020,.010)*(.75*step(.5,A.x)+4.2*A.y); else if(id==9) c=vec3(1.0,.97,.92)*B.y*4.0;
  else if(id>=10&&id<=12&&B.x>.5){ float seg=floor(abs(l.z)/.16); float side=id==10?0.0:1.0; float t=uTime2*1.75+B.z; float p;
    if(id==12) p=B.x>1.5?pulse(t*2.0,3.0):0.0; else if(B.x>1.5) p=pulse(t+side*.5+mod(seg,2.0)*.25,2.0); else p=step(.5,fract(t*.55+side*.5));
    c=(id==10?vec3(1.0,.030,.018):(id==11?vec3(.045,.16,1.0):vec3(.95,.97,1.0)))*p*11.0; }
  else if(id==16) c=vec3(1.0,.72,.30)*.9*A.x; return c; }`;
const hud = /* glsl */`
float seg7(vec2 p,int n){ int m[10]=int[10](119,36,93,109,46,107,123,37,127,111); int b=m[n]; float w=.13,r=0.0; vec2 q=p; 
  #define S(i,a,c) if((b>>i&1)==1) r=max(r,step(abs(q.x-(a).x),(c).x)*step(abs(q.y-(a).y),(c).y));
  S(0,vec2(.5,.95),vec2(.38,w*.5)) S(1,vec2(.12,.73),vec2(w*.5,.18)) S(2,vec2(.88,.73),vec2(w*.5,.18)) S(3,vec2(.5,.5),vec2(.38,w*.5)) S(4,vec2(.12,.27),vec2(w*.5,.18)) S(5,vec2(.88,.27),vec2(w*.5,.18)) S(6,vec2(.5,.05),vec2(.38,w*.5)) return r; }
uniform vec4 uDash; // speed mph, rpm 0..1, gear, lights
vec3 cluster(vec2 u){ vec2 p=(u-.5)*vec2(3.2,1.0); vec3 c=vec3(.004,.006,.010); for(int i=0;i<2;i++){ vec2 q=p-vec2(i==0?-1.02:1.02,0.0); float r=length(q),a=atan(q.x,-q.y)/3.14159; float t=.5-a*.5; // 0 at bottom, clockwise
      float k=(t-.12)/.76; float on=step(0.0,k)*step(k,1.0); float v=i==0?uDash.y:clamp(uDash.x/140.0,0.0,1.0); c+=vec3(.75,.85,1.0)*on*smoothstep(.02,.0,abs(r-.42))*.5; c+=vec3(.9)*on*step(.34,r)*step(r,.41)*step(.90,fract(k*14.0+.05)); c+=vec3(1.0,.22,.05)*on*smoothstep(.012,.0,abs(k-v)*r)*step(.08,r)*step(r,.40)*2.0; c+=vec3(.05,.16,.34)*on*step(k,v)*step(.43,r)*step(r,.47)*3.0; }
    int s=int(uDash.x+.5); int d[3]=int[3](s/100%10,s/10%10,s%10); for(int j=0;j<3;j++){ if((j==0&&s<100)||(j==1&&s<10)) continue; vec2 q=(p-vec2(-.33+float(j)*.23,-.12))/vec2(.19,.34); if(q.x>0.0&&q.x<1.0&&q.y>0.0&&q.y<1.0) c+=vec3(.85,.93,1.0)*seg7(q,d[j]); } return c; }
vec3 mdtScreen(vec2 u){ vec3 c=vec3(.012,.030,.060); float top=step(.90,u.y); c=mix(c,vec3(.03,.12,.30),top); vec2 g=u*vec2(1.0,16.0); float row=floor(g.y); if(u.y<.88&&u.x<.46){ float w=.10+.32*fract(sin(row*12.9)*437.5); float t=step(.03,u.x)*step(u.x,w)*step(.3,fract(g.y))*step(fract(g.y),.72)*step(.28,fract(u.x*52.0+row*.3)); c+=vec3(.25,.55,.80)*t*.55; }
    if(u.x>.50&&u.y<.86&&u.y>.05){ vec2 m=(u-vec2(.5,.05))*vec2(1.7,1.3); c=vec3(.020,.045,.060); vec2 r=abs(fract(m*vec2(5.0,6.0)+vec2(.2,.35))-.5); c=mix(c,vec3(.10,.16,.20),step(.42,max(r.x,r.y))); c+=vec3(.1,.5,1.0)*smoothstep(.022,.012,length(m-vec2(.42,.52)))*(1.2+.8*sin(uTime2*5.0)); } return c*1.3; }`;

export const uDash = { value: new THREE.Vector4(0, 0, 0, 0) }, uTime2 = { value: 0 }, uLivery = { value: null }, uPlates = { value: null };
const UNI = { uDash, uTime2, uLivery, uPlates };
function bodyMaterial(shell) { // shell: two-sided variant so the cruiser has a roof, pillars and doors when seen from the driver's seat
  const m = new THREE.MeshPhysicalMaterial({ roughness: .5, metalness: .5, clearcoat: 1, clearcoatRoughness: .045, side: shell ? THREE.DoubleSide : THREE.FrontSide }); m.name = 'vehicle';
  return enhance(m, { key: shell ? 'vehin' : 'veh', uniforms: UNI, vpars: VP + 'varying vec2 vMUv;attribute vec3 aCol; varying vec3 vBase;', vmain: VM + 'vMUv=uv; vBase=aCol;', fpars: LAMPS + hud + 'varying vec3 vBase;',
    fcolor: /* glsl */`{ vec3 b=vBase; if(vId==1) b=vCol4.rgb; else if(vId==2) b=texture2D(uLivery,vMUv).rgb; else if(vId==3) b=texture2D(uPlates,vec2(vMUv.x,(vMUv.y+vB.w)*.25)).rgb;
      if(vId==1||vId==2||vId==0){ float g=texture2D(uMasks,vLoc.xy*.45+vCol4.a*3.0).b; gDirt=smoothstep(.95,.18,vLoc.y+g*.35-.12)*.30*vB.w*.33*(1.0-uWet*.5)*(1.0-step(abs(vLoc.z),.84)*step(abs(vLoc.x),2.0)*step(.40,vLoc.y)); b=mix(b,vec3(.060,.053,.045),gDirt*(vId==0?.5:1.0)); } diffuseColor.rgb=b;${shell ? 'if(!gl_FrontFacing){ diffuseColor.rgb=vLoc.y>1.5?vec3(.085,.082,.078):vec3(.020,.020,.022); }' : ''}
      if(vId>=4){ gEm=lampEm(vId,vLoc,vA,vB); if(vId==13) gEm=cluster(vMUv)*(.5+.5*uNight)*1.1*step(.5,vB.y+2.0); else if(vId==14) gEm=(vec3(.02,.05,.09)+vec3(.10,.22,.34)*step(.5,fract(vMUv.y*5.0))*step(.1,vMUv.x)*step(vMUv.x,.55))*.5; else if(vId==15) gEm=mdtScreen(1.0-vMUv)*.6; } }`,
    frough: 'roughnessFactor=mix(vSurf.x,.75,gDirt);' + (shell ? 'if(!gl_FrontFacing) roughnessFactor=.92;' : ''), fafter: 'metalnessFactor=vSurf.y*(1.0-gDirt);' + (shell ? 'if(!gl_FrontFacing) metalnessFactor=0.0;' : ''), fmaterial: 'material.clearcoat*=vSurf.z*(1.0-gDirt*.8);' + (shell ? 'if(!gl_FrontFacing) material.clearcoat=0.0;' : ''),
    flight: 'if(vId==17){ outgoingLight*=.72; outgoingLight+=diffuseColor.rgb*vec3(.55,.75,1.0)*uNight*.10; }' + (shell ? 'if(!gl_FrontFacing){ outgoingLight*=.75; outgoingLight+=diffuseColor.rgb*vec3(.55,.75,1.0)*uNight*.06; gEm=vec3(0.0); }' : '') + ' outgoingLight+=gEm;' });
}
function glassMat() {
  const m = new THREE.MeshStandardMaterial({ roughness: .03, metalness: 0, transparent: true, depthWrite: false, side: THREE.FrontSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor }); m.name = 'vehicleGlass';
  return enhance(m, { key: 'vgl', uniforms: UNI, vpars: VP + 'attribute vec3 aCol; varying vec3 vBase;varying vec2 vMUv;', vmain: VM + 'vBase=aCol; vMUv=uv;', fpars: LAMPS + 'varying vec3 vBase;', nofog: true,
    fcolor: 'diffuseColor=vec4(vBase,vSurf.z); if(vId>=4) gEm=lampEm(vId,vLoc,vA,vB);', frough: 'roughnessFactor=vSurf.x;',
    flight: /* glsl */`{ float nv=clamp(dot(normal,normalize(vViewPosition)),0.0,1.0); float F=.04+.96*pow(1.0-nv,5.0); outgoingLight=reflectedLight.directDiffuse*diffuseColor.a+reflectedLight.indirectDiffuse*diffuseColor.a+reflectedLight.directSpecular+reflectedLight.indirectSpecular; outgoingLight+=gEm*.34; diffuseColor.a=clamp(diffuseColor.a+F,0.0,1.0);
      vec3 wv=vWPos-cameraPosition; float fd=1.0-exp(-uFog.x*length(wv)); outgoingLight=mix(outgoingLight,skyBase(normalize(vec3(wv.x,max(wv.y,.02),wv.z)))*diffuseColor.a,fd); }` });
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** collapse a glTF node into {body, glass} geometries carrying surface attributes */
function bake(node, over = {}) {
  const out = { body: [], glass: [] }; node.updateWorldMatrix(true, true); const inv = new THREE.Matrix4().copy(node.matrixWorld).invert();
  node.traverse(o => {
    if (!o.isMesh) return; const name = o.material.name.replace(/\.\d+$/, ''), gl = GL[name], s = gl || over[name] || M[name]; if (!s) { console.warn('[badge] unmapped vehicle material', name); return; }
    const g = o.geometry, n = g.attributes.position.count, q = new THREE.BufferGeometry(), mt = new THREE.Matrix4().multiplyMatrices(inv, o.matrixWorld), v = V(), nm = new THREE.Matrix3().getNormalMatrix(mt), P = new Float32Array(n * 3), N = new Int8Array(n * 3), U = new Float32Array(n * 2), C = new Uint8Array(n * 3), S = new Uint8Array(n * 4), I = new Uint8Array(n);
    for (let i = 0; i < n; i++) {
      v.fromBufferAttribute(g.attributes.position, i).applyMatrix4(mt).toArray(P, i * 3); v.fromBufferAttribute(g.attributes.normal, i).applyMatrix3(nm).normalize(); N[i * 3] = v.x * 127; N[i * 3 + 1] = v.y * 127; N[i * 3 + 2] = v.z * 127;
      if (g.attributes.uv) { U[i * 2] = g.attributes.uv.getX(i); U[i * 2 + 1] = g.attributes.uv.getY(i); } for (let j = 0; j < 3; j++) C[i * 3 + j] = Math.round(Math.sqrt(s[j]) * 255); S[i * 4] = s[3] * 255; S[i * 4 + 1] = s[4] * 255; S[i * 4 + 2] = s[5] * 255; S[i * 4 + 3] = 255; I[i] = s[6];
    }
    q.setAttribute('position', new THREE.BufferAttribute(P, 3)); q.setAttribute('normal', new THREE.BufferAttribute(N, 3, true)); q.setAttribute('uv', new THREE.BufferAttribute(U, 2)); q.setAttribute('aCol', new THREE.BufferAttribute(C, 3, true)); q.setAttribute('aSurf', new THREE.BufferAttribute(S, 4, true)); q.setAttribute('aId', new THREE.BufferAttribute(I, 1, true));
    q.setIndex(new THREE.BufferAttribute(new Uint32Array(g.index.array), 1)); out[gl ? 'glass' : 'body'].push(q);
  });
  return { body: out.body.length ? mergeGeometries(out.body) : null, glass: out.glass.length ? mergeGeometries(out.glass) : null };
}

export const SPECS = {
  police: { file: 'police', wb: [1.5, -1.5], tr: .84, r: .39, len: 2.62, hw: 1.0, h: 1.78, mat: { rim: [.022, .022, .024, .34, .35, .4, 0], handle: [.008, .008, .009, .2, 0, .8, 0] } }, suv: { file: 'suv', wb: [1.5, -1.5], tr: .84, r: .39, len: 2.5, hw: .98, h: 1.75 },
  sedan: { file: 'sedan', wb: [1.42, -1.42], tr: .795, r: .338, len: 2.43, hw: .92, h: 1.45 }, van: { file: 'van', wb: [1.78, -1.72], tr: .87, r: .365, len: 2.75, hw: 1.0, h: 2.2 },
};
const HINGE = V(.9, .8, -.93), SAX = V(-Math.cos(24 * Math.PI / 180), Math.sin(24 * Math.PI / 180), 0);

class Batch { // one set of instanced meshes sharing per-instance data
  constructor(scene, geos, mats, cap, shadow) { // shadow: max cascade radius -> range table, or null
    this.cut = [0, 0, 0]; this.only = shadow?.only;
    this.cap = cap; this.n = 0; this.mat = new THREE.InstancedBufferAttribute(new Float32Array(cap * 16), 16); this.col = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.a = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4); this.b = new THREE.InstancedBufferAttribute(new Float32Array(cap * 4), 4);
    [this.mat, this.col, this.a, this.b].forEach(x => x.setUsage(THREE.DynamicDrawUsage)); this.meshes = [];
    for (const k of ['body', 'glass']) { const g = geos[k]; if (!g) continue; const h = g.clone(); h.setAttribute('iCol', this.col); h.setAttribute('iA', this.a); h.setAttribute('iB', this.b); const m = new THREE.InstancedMesh(h, mats[k], cap); m.instanceMatrix = this.mat; m.frustumCulled = false; m.castShadow = !!shadow && k === 'body'; if (m.castShadow) { m.onBeforeShadow = (r, o, c, sc) => { m.count = this.cut[sc.right < 30 ? 0 : sc.right < 100 ? 1 : 2]; }; m.onAfterShadow = () => { m.count = this.only ? 0 : this.shown; }; } m.receiveShadow = true; m.count = 0; if (k === 'glass') m.renderOrder = 20; scene.add(m); this.meshes.push(m); }
  }
  push(m, c) { if (this.n >= this.cap) return; const i = this.n++; for (let k = 0; k < 3; k++) if (c.d < this.range[k]) this.cut[k] = this.n; m.toArray(this.mat.array, i * 16); c.col.toArray(this.col.array, i * 4); this.a.array.set(c.A, i * 4); this.b.array.set(c.B, i * 4); }
  begin() { this.cut[0] = this.cut[1] = this.cut[2] = 0; }
  flush() { this.shown = this.n; for (const m of this.meshes) { m.count = this.only ? 0 : this.n; m.visible = this.n > 0; } if (this.n) for (const x of [this.mat, this.col, this.a, this.b]) { x.clearUpdateRanges(); x.addUpdateRange(0, this.n * x.itemSize); x.needsUpdate = true; } this.n = 0; }
}

export class Fleet {
  constructor(scene) { this.scene = scene; this.cars = []; this.sets = {}; this.mats = { body: bodyMaterial(), glass: glassMat() }; this.shell = bodyMaterial(true); this.hiRange = 30; this.midRange = 62; this.loRange = 340; this._m = new THREE.Matrix4(); this._w = new THREE.Matrix4(); this._q = new THREE.Quaternion(); this._s = V(1, 1, 1); }
  async load(tx, caps, tick) {
    uLivery.value = tx.livery; uPlates.value = tx.plates; const L = new GLTFLoader();
    await Promise.all(Object.entries(SPECS).map(async ([type, sp]) => {
      const [hi, lo, far] = await Promise.all(['', '_lod', '_far'].map(x => L.loadAsync(`assets/cars/${sp.file}${x}.glb`).then(g => (tick?.(), g.scene)))); const near = [30 * 30, 0, 0], all = [0, 110 * 110, 260 * 260], mk = (root, suf, cap, range) => {
        const N = n => root.getObjectByName(n + suf), part = (n, c = cap) => { const o = N(n); if (!o) return null; const b = new Batch(this.scene, bake(o, sp.mat), this.mats, c, {}); b.range = range; return b; };
        return { body: part('Body'), wl: part('Wheel_FL', cap * 2), wr: part('Wheel_FR', cap * 2), door: part('Door_FL'), steer: part('Steering'), steerPos: N('Steering')?.position.clone(), taxi: part('TaxiSign') };
      }; const fb = bake(far.getObjectByName('Body_F'), sp.mat), sh = new Batch(this.scene, { body: fb.body, glass: null }, this.mats, 110, { only: 1 }); sh.range = all; const fr = new Batch(this.scene, fb, this.mats, 110, null); fr.range = [0, 0, 0];
      this.sets[type] = { hi: mk(hi, '', caps.hi[type] ?? 4, near), lo: mk(lo, '_L', caps.lo[type] ?? 40, near), far: { body: fr }, sh: { body: sh } };
    }));
  }
  /** reflective rear lettering, projected onto the tailgate so it follows the sheet metal */
  rearDecal() {
    const c = document.createElement('canvas'); c.width = 1024; c.height = 192; const g = c.getContext('2d'); g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = '700 168px "Barlow Condensed","Arial Narrow",Arial,sans-serif'; if ('letterSpacing' in g) g.letterSpacing = '34px'; g.fillText('POLICE', 530, 104); const t = new THREE.CanvasTexture(c); t.anisotropy = 8; t.colorSpace = THREE.SRGBColorSpace; t.flipY = true;
    const ray = new THREE.Raycaster(), body = this.sets.police.hi.body.meshes[0], probe = new THREE.Mesh(body.geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide })), nx = 24, ny = 4, P = [], U = [], I = [], w = 1.06, h = .20, y0 = .585; for (let j = 0; j <= ny; j++) for (let i = 0; i <= nx; i++) { const z = (i / nx - .5) * w, y = y0 + j / ny * h; ray.set(V(-4, y, z), V(1, 0, 0)); const q = ray.intersectObject(probe)[0]; P.push((q ? q.point.x : -2.6) - .006, y, z); U.push(i / nx, j / ny); }
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const a = j * (nx + 1) + i, b = a + 1, d = a + nx + 1, e = d + 1; I.push(a, b, d, b, e, d); } const geo = new THREE.BufferGeometry(); geo.setAttribute('position', new THREE.Float32BufferAttribute(P, 3)); geo.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2)); geo.setIndex(I); geo.computeVertexNormals();
    const m = enhance(new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: .45, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2 }), { key: 'rear' }); this.rear = new THREE.InstancedMesh(geo, m, 6); this.rear.count = 0; this.rear.frustumCulled = false; this.rear.renderOrder = 5; this.scene.add(this.rear);
  }
  /** swap the cruiser's shell material when the camera moves inside */
  cockpit(on) { if (this.inside === on) return; this.inside = on; const h = this.sets.police.hi; for (const k of ['body', 'door']) for (const m of h[k]?.meshes || []) if (m.material !== this.mats.glass) m.material = on ? this.shell : this.mats.body; }
  add(o) { const c = Object.assign({ type: 'sedan', pos: V(), quat: new THREE.Quaternion(), col: new THREE.Vector4(.3, .3, .32, .3), A: [0, 0, 0, 0], B: [0, 0, Math.random() * 7, 1 + Math.floor(Math.random() * 3)], spin: [0, 0, 0, 0], susp: [0, 0, 0, 0], steer: 0, door: 0, wheel: 0, taxi: false, visible: true }, o); c.sp = SPECS[c.type]; this.cars.push(c); return c; }
  update(camera) {
    const cam = camera.position; camera.updateMatrixWorld(); this._f ||= new THREE.Frustum(); this._pv ||= new THREE.Matrix4(); this._pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse); this._f.setFromProjectionMatrix(this._pv); if (this.rear) this.rear.count = 0; this._sp ||= new THREE.Sphere(new THREE.Vector3(), 3.4); for (const t in this.sets) for (const l in this.sets[t]) for (const k in this.sets[t][l]) this.sets[t][l][k]?.begin?.();
    uTime2.value = G.uTime.value % 4096; const { _m: m, _w: w, _q: q, _s: s } = this, p = V(), ax = V(0, 0, -1), up = V(0, 1, 0), q2 = new THREE.Quaternion();
    for (const c of this.cars) c.d = c.visible ? c.pos.distanceToSquared(cam) * (c.hero ? .01 : 1) : 1e9; this.cars.sort((a, b) => a.d - b.d);
    for (const c of this.cars) {
      if (c.d > this.loRange * this.loRange) break; const set = this.sets[c.type]; m.compose(c.pos, c.quat, s); set.sh.body.push(m, c); const seen = this._f.intersectsSphere((this._sp.center.copy(c.pos), this._sp)); if (!seen && c.d > 900) continue; if (c.d > this.midRange * this.midRange) { if (!c.taxi || c.d > 14400) { set.far.body.push(m, c); continue; } } let S = set.lo; if (c.d < this.hiRange * this.hiRange && set.hi.body.n < set.hi.body.cap) S = set.hi; S.body.push(m, c); if (c.type === 'police' && this.rear && this.rear.count < 6) this.rear.setMatrixAt(this.rear.count++, m); const sp = c.sp;
      for (let i = 0; i < 4; i++) { const front = i < 2, left = i % 2 === 0; p.set(sp.wb[front ? 0 : 1], sp.r + c.susp[i], left ? -sp.tr : sp.tr); q.setFromAxisAngle(up, front ? c.steer : 0); q2.setFromAxisAngle(ax, c.spin[i]); q.multiply(q2); w.compose(p, q, s).premultiply(m); (left ? S.wl : S.wr).push(w, c); }
      if (S.door) { q.setFromAxisAngle(up, -c.door); w.compose(HINGE, q, s).premultiply(m); S.door.push(w, c); } if (S.steer) { q.setFromAxisAngle(SAX, c.steer * 9 + c.wheel); w.compose(S.steerPos, q, s).premultiply(m); S.steer.push(w, c); } if (c.taxi && S.taxi) { w.makeTranslation(-.28, 1.46, 0).premultiply(m); S.taxi.push(w, c); }
    }
    if (this.rear) this.rear.instanceMatrix.needsUpdate = true;
    for (const t in this.sets) for (const l in this.sets[t]) for (const k in this.sets[t][l]) this.sets[t][l][k]?.flush?.();
  }
}
