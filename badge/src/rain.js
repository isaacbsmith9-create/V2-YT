// Falling rain: camera-following streaks lit by the sky and the streetlights.
import * as THREE from 'three';
import { G, ATMOS } from './engine.js';
export function makeRain(n = 5200) {
  const g = new THREE.InstancedBufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0]), 3)); g.setIndex([0, 1, 2, 2, 1, 3]); const r = new Float32Array(n * 4); for (let i = 0; i < r.length; i++) r[i] = Math.random(); g.setAttribute('aR', new THREE.InstancedBufferAttribute(r, 4)); g.instanceCount = n;
  const u = { uTime: G.uTime, uRain: G.uRain, uLamp: G.uLamp, uLampI: G.uLampI, uHorizon: G.uHorizon, uZenith: G.uZenith, uSunDir: G.uSunDir, uSunCol: G.uSunCol, uGlow: G.uGlow, uFog: G.uFog, uVel: { value: new THREE.Vector3() }, uInside: { value: 0 }, uStrobe: G.uStrobe, uStrobePos: G.uStrobePos };
  const m = new THREE.ShaderMaterial({ uniforms: u, transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.ZeroFactor, blendDstAlpha: THREE.OneFactor,
    vertexShader: /* glsl */`attribute vec4 aR; uniform float uTime,uRain,uLampI,uInside; uniform sampler2D uLamp; uniform vec3 uVel,uHorizon,uStrobePos; uniform vec4 uStrobe; varying vec3 vC; varying vec2 vU;
      void main(){ vec3 B=vec3(34.0,17.0,34.0); float sp=8.6+aR.w*2.6; vec3 p=vec3(aR.x,aR.y,aR.z)*B; p.y-=uTime*sp; p.x+=uTime*.9; p=mod(p-cameraPosition+B*.5,B)-B*.5+cameraPosition;
        vec3 d=normalize(vec3(.9,-sp,0.0)-uVel*.55); float len=.20+.16*aR.w; vec3 v=p-cameraPosition; vec3 side=normalize(cross(d,v)); float dist=length(v); float w=max(.0016,dist*.00075);
        vec3 q=p+d*len*(position.y)+side*position.x*w; vU=position.xy; float on=step(aR.w*.999,uRain)*step(.05,q.y)*step(mix(.9,3.4,uInside),dist);
        vec3 lamp=texture2D(uLamp,p.xz/720.0+.5).rgb*uLampI*exp(-abs(p.y-4.0)*.10); vec3 s=uStrobePos-p; vC=(uHorizon*.16+lamp*.16+uStrobe.rgb*uStrobe.a*.05/(1.0+dot(s,s)*.03))*on*smoothstep(17.0,9.0,dist)*.9; gl_Position=projectionMatrix*viewMatrix*vec4(q,1.0); if(on<.5) gl_Position=vec4(2.0,2.0,2.0,1.0); }`,
    fragmentShader: 'varying vec3 vC; varying vec2 vU; void main(){ float a=(1.0-vU.x*vU.x)*smoothstep(0.0,.25,vU.y)*smoothstep(1.0,.6,vU.y); gl_FragColor=vec4(vC*a,0.0); }' });
  const o = new THREE.Mesh(g, m); o.frustumCulled = false; o.renderOrder = 30; o.name = 'rain'; o.userData.vel = u.uVel.value; o.userData.inside = u.uInside; return o;
}
