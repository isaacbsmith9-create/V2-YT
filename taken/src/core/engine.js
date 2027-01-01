// Renderer, post-processing and quality management.
import * as THREE from 'three';
import './shaderpatch.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { Pass, FullScreenQuad } from 'three/addons/postprocessing/Pass.js';
import { FXAAPass } from 'three/addons/postprocessing/FXAAPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { N8AOPass } from '../../vendor/N8AO.js';
import { damp } from './util.js';

export const QUALITY = {
  low:    { level: 1, scale: .7,  ao: false, msaa: 0, shadow: 1024, shadowLights: 1, lights: 4, bloom: true,  dof: false, mirror: 0,   probes: .6, crowd: 4,  dist: 160 },
  medium: { level: 2, scale: .85, ao: 'Low', msaa: 2, shadow: 1024, shadowLights: 2, lights: 5, bloom: true,  dof: true,  mirror: 0,   probes: .8, crowd: 7,  dist: 240 },
  high:   { level: 3, scale: 1,   ao: 'Medium', msaa: 4, shadow: 2048, shadowLights: 2, lights: 7, bloom: true, dof: true, mirror: 512, probes: 1, crowd: 10, dist: 320 },
  ultra:  { level: 4, scale: 1.25, ao: 'High', msaa: 4, shadow: 4096, shadowLights: 3, lights: 9, bloom: true, dof: true, mirror: 1024, probes: 1.2, crowd: 14, dist: 420 },
};

const FinalShader = {
  uniforms: {
    tDiffuse: { value: null }, tDepth: { value: null }, res: { value: new THREE.Vector2() }, time: { value: 0 },
    near: { value: .05 }, far: { value: 500 }, exposure: { value: 1 }, dof: { value: 0 }, focus: { value: 2 }, aperture: { value: 1 },
    lift: { value: new THREE.Vector3(0, 0, 0) }, gain: { value: new THREE.Vector3(1, 1, 1) }, sat: { value: 1 }, contrast: { value: 1.08 },
    vignette: { value: .32 }, grain: { value: .035 }, ca: { value: .0012 }, fade: { value: 1 }, stress: { value: 0 }, sharpen: { value: .22 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4( position.xy, 0., 1. ); }',
  fragmentShader: /* glsl */`
  varying vec2 vUv; uniform sampler2D tDiffuse, tDepth; uniform vec2 res;
  uniform float time, near, far, exposure, dof, focus, aperture, sat, contrast, vignette, grain, ca, fade, stress, sharpen;
  uniform vec3 lift, gain;
  float linZ( vec2 uv ){ float z = texture2D( tDepth, uv ).x * 2. - 1.; return 2. * near * far / ( far + near - z * ( far - near ) ); }
  float coc( float z ){ return clamp( ( 1. / focus - 1. / z ) * aperture * 9., -1., 1. ); }
  vec3 agx( vec3 v ){
    const mat3 m = mat3( .842479062253094, .0423282422610123, .0423756549057051, .0784335999999992, .878468636469772, .0784336, .0792237451477643, .0791661274605434, .879142973793104 );
    const mat3 mi = mat3( 1.19687900512017, -.0528968517574562, -.0529716355144438, -.0980208811401368, 1.15190312990417, -.0980434501171241, -.0990297440797205, -.0989611768448433, 1.15107367264116 );
    v = m * max( v, 1e-10 ); v = clamp( ( log2( v ) + 12.47393 ) / 16.5, 0., 1. );
    vec3 x2 = v * v, x4 = x2 * x2;
    v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + .4298 * x2 + .1191 * v - .00232;
    float l = dot( v, vec3( .2126, .7152, .0722 ) );
    v = pow( max( v, 0. ), vec3( 1.28 ) ) * 1.07; l = dot( v, vec3( .2126, .7152, .0722 ) ); v = l + ( v - l ) * 1.16;
    return pow( max( mi * v, 0. ), vec3( 2.2 ) );
  }
  float hash( vec2 p ){ p = fract( p * vec2( 123.34, 456.21 ) ); p += dot( p, p + 45.32 ); return fract( p.x * p.y ); }
  vec3 tap( vec2 uv ){ return min( texture2D( tDiffuse, uv ).rgb, vec3( 24. ) ); }
  void main(){
    vec2 uv = vUv, d = uv - .5; float r2 = dot( d, d );
    uv += d * r2 * stress * .06 * sin( time * 7. );
    vec3 c; float shift = ca * ( 1. + stress * 4. );
    c = vec3( tap( uv - d * r2 * shift * 8. ).r, tap( uv ).g, tap( uv + d * r2 * shift * 8. ).b );
    if ( sharpen > 0. && dof < .01 ) { vec2 p = 1. / res; vec3 n = tap( uv + vec2( p.x, 0. ) ) + tap( uv - vec2( p.x, 0. ) ) + tap( uv + vec2( 0., p.y ) ) + tap( uv - vec2( 0., p.y ) ); vec3 mn = min( c, n * .25 ); c = max( c + ( c - n * .25 ) * sharpen, mn * .5 ); }
    if ( dof > .01 ) {
      float z0 = linZ( uv ), c0 = coc( z0 ) * dof, asp = res.y / res.x, tot = 1.; vec3 acc = c; float rad = .4, maxR = 15.;
      float ang = hash( gl_FragCoord.xy ) * 6.283;
      for ( int i = 0; i < 44; i ++ ) { ang += 2.39996323; rad += .9 / max( rad, .9 ) * 1.6; if ( rad > maxR ) break;
        vec2 q = uv + vec2( cos( ang ) * asp, sin( ang ) ) * rad * .0011; float z = linZ( q ), s = abs( coc( z ) * dof ) * maxR;
        if ( z > z0 ) s = clamp( s, 0., abs( c0 ) * maxR * 1.2 ); float m = smoothstep( rad - .8, rad + .8, s ); vec3 t = tap( q ); acc += mix( acc / tot, t, m ); tot += 1.; }
      c = acc / tot; }
    c *= exposure; c = agx( c );
    c = pow( max( c, 0. ), vec3( 1. / 2.2 ) );
    c = c * gain + lift * ( 1. - c );
    c = ( c - .5 ) * contrast + .5; float l = dot( c, vec3( .2126, .7152, .0722 ) ); c = mix( vec3( l ), c, sat * ( 1. - stress * .45 ) );
    c *= 1. - smoothstep( .12, .62, r2 * ( 1. + stress * .7 ) ) * ( vignette + stress * .5 ) * 1.6;
    float g = hash( gl_FragCoord.xy + fract( time ) * 311. ) - .5; c += g * grain * ( 1. - l * .7 );
    gl_FragColor = vec4( clamp( c, 0., 1. ) * fade, 1. );
  }`,
};
class FinalPass extends Pass {
  constructor() { super(); this.material = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(FinalShader.uniforms), vertexShader: FinalShader.vertexShader, fragmentShader: FinalShader.fragmentShader, depthTest: false, depthWrite: false }); this.q = new FullScreenQuad(this.material); this.u = this.material.uniforms; }
  setSize(w, h) { this.u.res.value.set(w, h); }
  render(r, w, rd) { this.u.tDiffuse.value = rd.texture; r.setRenderTarget(this.renderToScreen ? null : w); this.q.render(r); }
}

export class Engine {
  constructor(canvas) {
    this.canvas = canvas;
    const r = this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, stencil: false, depth: false, powerPreference: 'high-performance' });
    r.outputColorSpace = THREE.LinearSRGBColorSpace; r.toneMapping = THREE.NoToneMapping;
    r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.info.autoReset = false;
    this.camera = new THREE.PerspectiveCamera(62, 1, .05, 400);
    this.scene = new THREE.Scene();
    this.tier = 'high'; this.auto = true; this.dyn = 1; this.ft = 16; this.time = 0;
    this.look = { exposure: 1, dof: 0, focus: 2, aperture: 1, stress: 0, fade: 1 };
    this.build();
    addEventListener('resize', () => this.resize());
  }
  get q() { return QUALITY[this.tier]; }
  setQuality(t) { if (t === 'auto') { this.auto = true; t = this.guess(); } else this.auto = false; if (!QUALITY[t]) t = 'high'; this.tier = t; this.dyn = 1; this.build(); }
  guess() {
    const gl = this.renderer.getContext(), x = gl.getExtension('WEBGL_debug_renderer_info'), n = (x ? gl.getParameter(x.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER)) || '';
    this.gpu = n; if (/swiftshader|llvmpipe|software/i.test(n)) return 'low';
    if (/RTX|RX [67]\d{3}|RX 9\d{3}|Apple M[1-9].*(Pro|Max|Ultra)|Arc/i.test(n)) return 'high';
    if (/GTX|Radeon|Apple|Iris|Xe/i.test(n)) return 'medium'; return 'medium';
  }
  build() {
    const q = this.q, r = this.renderer; this.composer?.dispose(); this.ao?.dispose?.();
    const rt = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q.ao ? 0 : q.msaa }); if (!q.ao) rt.depthTexture = new THREE.DepthTexture(4, 4);
    this.composer = new EffectComposer(r, rt);
    this.ao = null; this.final = new FinalPass();
    if (q.ao) {
      const ao = this.ao = new N8AOPass(this.scene, this.camera, 4, 4); ao.setQualityMode(q.ao); ao.beautyRenderTarget.samples = q.msaa;
      Object.assign(ao.configuration, { aoRadius: .7, distanceFalloff: .6, intensity: 1.9, gammaCorrection: false, halfRes: this.tier === 'medium', transparencyAware: false }); ao.configuration.color = new THREE.Color(0, 0, 0);
      this.composer.addPass(ao); this.depth = () => ao.beautyRenderTarget.depthTexture;
    } else {
      const self = this, buf = this.plain = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples: q.msaa }); buf.depthTexture = new THREE.DepthTexture(4, 4);
      const p = new Pass(); p.needsSwap = false; p.setSize = (w, h) => buf.setSize(w, h); const cp = new FullScreenQuad(new THREE.ShaderMaterial({ uniforms: { t: { value: buf.texture } }, vertexShader: FinalShader.vertexShader, fragmentShader: 'varying vec2 vUv; uniform sampler2D t; void main(){ gl_FragColor = texture2D( t, vUv ); }', depthTest: false, depthWrite: false }));
      p.render = (rr, w, rd) => { rr.setRenderTarget(buf); rr.clear(); rr.render(self.scene, self.camera); rr.setRenderTarget(rd); cp.render(rr); };
      this.composer.addPass(p); this.depth = () => buf.depthTexture;
    }
    if (q.bloom) { this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), .13, .5, 1.8); this.composer.addPass(this.bloom); }
    this.composer.addPass(this.final); if (q.level > 1) this.composer.addPass(new FXAAPass()); this.resize();
  }
  resize() {
    const w = innerWidth || 1280, h = innerHeight || 720, pr = Math.min(devicePixelRatio || 1, 1.5) * this.q.scale * this.dyn;
    this.renderer.setPixelRatio(pr); this.renderer.setSize(w, h, false); this.composer.setPixelRatio(pr); this.composer.setSize(w, h);
    this.camera.aspect = w / h; this.camera.updateProjectionMatrix();
  }
  setScene(s) { this.scene = s; if (this.ao) this.ao.scene = s; }
  grade(g = {}) { const u = this.final.u; this.gradeCfg = g; u.lift.value.fromArray(g.lift || [0, 0, 0]); u.gain.value.fromArray(g.gain || [1, 1, 1]); u.sat.value = g.sat ?? 1; u.contrast.value = g.contrast ?? 1.08; u.vignette.value = g.vignette ?? .32; this.look.exposure = g.exposure ?? 1; if (this.bloom) { this.bloom.strength = g.bloom ?? .13; } }
  render(dt) {
    this.time += dt; const u = this.final.u, L = this.look, cam = this.camera;
    u.time.value = this.time % 100; u.tDepth.value = this.depth(); u.near.value = cam.near; u.far.value = cam.far; u.exposure.value = L.exposure;
    u.dof.value = this.q.dof ? damp(u.dof.value, L.dof, 6, dt) : 0; u.focus.value = damp(u.focus.value, L.focus, 7, dt); u.aperture.value = L.aperture; u.stress.value = damp(u.stress.value, L.stress, 2, dt); u.fade.value = L.fade;
    if (this.ao) { this.ao.scene = this.scene; this.ao.camera = cam; }
    this.renderer.info.reset(); this.composer.render(dt);
    if (this.auto && !this.locked) { this.ft = this.ft * .96 + dt * 1000 * .04; this.acc = (this.acc || 0) + dt; if (this.acc > 2.5) { this.acc = 0; const d = this.dyn; if (this.ft > 27 && d > .6) this.dyn = Math.max(.6, d - .1); else if (this.ft < 14.5 && d < 1) this.dyn = Math.min(1, d + .05); if (d !== this.dyn) this.resize(); } }
  }
}
