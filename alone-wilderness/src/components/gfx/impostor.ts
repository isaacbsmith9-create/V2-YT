// Distant trees: every variant is photographed from two sides, colour and surface direction, and shown on a card that turns to the eye.
import * as THREE from 'three';
import { attachEnv, attachWind, env } from './env';
import { atlasA, atlasN } from './foliage';
import { surfUniforms } from './surfaces';
import { VARIANTS } from './plants';
import { frameStats } from './quality';

const COLS = VARIANTS.length, VIEWS = 2;
/** x, y, z, packed cell + mirror; width, height; tint. */
export const IMP_CAP = 16000;

export function bakeImpostors(gl: THREE.WebGLRenderer, high: boolean) {
  const CW = high ? 256 : 160, CH = high ? 512 : 320;
  const scene = new THREE.Scene(), cc = gl.getClearColor(new THREE.Color()), ca = gl.getClearAlpha(), old = gl.getRenderTarget();
  const m = new THREE.ShaderMaterial({ side: THREE.DoubleSide, toneMapped: false, uniforms: { uPass: { value: 0 }, uAtlasA: atlasA, uAtlasN: atlasN },
    vertexShader: 'attribute vec3 aMix; varying vec2 vU; varying vec3 vMix, vN, vP; void main() { vU = uv; vMix = aMix; vN = normalize(mat3(modelMatrix) * normal); vP = position; gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position, 1.0); }',
    fragmentShader: `precision highp sampler2DArray; varying vec2 vU; varying vec3 vMix, vN, vP; uniform int uPass; uniform sampler2D uAtlasA, uAtlasN; uniform sampler2DArray uSurfA;
      void main() { vec2 dx = dFdx(vU), dy = dFdy(vU); vec4 c = texture2D(uAtlasA, vU); float leaf = step(vMix.x, 0.5); vec3 col = c.rgb * c.rgb; if (leaf > 0.5) { if (c.a < 0.34) discard; } else { vec3 b = textureGrad(uSurfA, vec3(vU, vMix.x > 1.5 ? 6.0 : 5.0), dx, dy).rgb; col = b * b * (vMix.x > 1.5 && vMix.x < 2.2 ? vec3(0.5, 0.44, 0.38) : vec3(1.0)); }
        if (uPass == 0) gl_FragColor = vec4(sqrt(col * (0.25 + 0.75 * vMix.y)), 1.0); else gl_FragColor = vec4(normalize(vN + (leaf > 0.5 ? (texture2D(uAtlasN, vU).xyz * 2.0 - 1.0) * vec3(0.35, 0.35, 0.0) : vec3(0.0))) * 0.5 + 0.5, leaf); }` });
  surfUniforms(m as never);
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material>(undefined, m); mesh.frustumCulled = false; scene.add(mesh);
  const auto = gl.autoClear; gl.autoClear = false;
  const shots = [0, 1].map((p) => {
    const rt = new THREE.WebGLRenderTarget(CW * COLS, CH * VIEWS, { samples: 4, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, anisotropy: 2 });
    m.uniforms.uPass.value = p; gl.setRenderTarget(rt); gl.setClearColor(p ? new THREE.Color(0.5, 0.75, 0.85) : new THREE.Color(0.19, 0.25, 0.14), 0); gl.clear();
    VARIANTS.forEach((v, k) => { for (let w = 0; w < VIEWS; w++) {
      mesh.geometry = v.near(); mesh.rotation.y = w * 1.9; mesh.updateMatrixWorld();
      const cam = new THREE.OrthographicCamera(-v.w / 2, v.w / 2, v.h, 0, 0.1, 60); cam.position.set(0, 0, 30); cam.updateMatrixWorld();
      rt.viewport.set(CW * k, CH * w, CW, CH); rt.scissor.set(CW * k, CH * w, CW, CH); rt.scissorTest = true; gl.setRenderTarget(rt); gl.render(scene, cam);
    } });
    rt.viewport.set(0, 0, CW * COLS, CH * VIEWS); rt.scissorTest = false; frameStats.baked[`trees${p}`] = rt; return rt;
  });
  gl.autoClear = auto; gl.setRenderTarget(old); gl.setClearColor(cc, ca); m.dispose();

  const geo = new THREE.InstancedBufferGeometry(); geo.setIndex([0, 1, 2, 0, 2, 3]);
  geo.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0], 3)); geo.setAttribute('normal', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1], 3));
  const mk = (n: number, size: number) => { const a = new THREE.InstancedBufferAttribute(new Float32Array(n * size), size); a.setUsage(THREE.DynamicDrawUsage); return a; };
  const aPos = mk(IMP_CAP, 4), aDim = mk(IMP_CAP, 2), aTint = mk(IMP_CAP, 3); geo.setAttribute('aPos', aPos); geo.setAttribute('aDim', aDim); geo.setAttribute('aTint', aTint); geo.instanceCount = 0;
  const fade = { value: new THREE.Vector2(60, 70) };
  const mat = new THREE.MeshStandardMaterial({ roughness: 0.95, alphaToCoverage: high, side: THREE.DoubleSide }); mat.defines = { ...mat.defines, LEAFY: 'leafK' };
  mat.onBeforeCompile = (sh) => {
    attachEnv(sh as never); attachWind(sh as never); Object.assign(sh.uniforms, { uImpA: { value: shots[0].texture }, uImpN: { value: shots[1].texture }, uFadeI: fade, uEyeV: env.uEye, uImpSize: { value: new THREE.Vector2(CW * COLS, CH * VIEWS) } });
    sh.vertexShader = sh.vertexShader.replace('#include <common>', `#include <common>\n attribute vec4 aPos; attribute vec2 aDim; attribute vec3 aTint; varying vec2 vU; varying vec3 vR, vF, vTint; varying float vFadeI, vT, vX; uniform vec2 uFadeI; uniform vec3 uEyeV;`)
      .replace('#include <project_vertex>', `
        vec2 to = cameraPosition.xz - aPos.xz; float d = max(length(to), 0.01); to /= d; vec3 R = vec3(to.y, 0.0, -to.x); vR = R; vF = vec3(to.x, 0.0, to.y); vTint = aTint; vT = position.y; vX = position.x + 0.5;
        float cell = abs(aPos.w) - 1.0, mir = sign(aPos.w), view = floor(cell / ${COLS}.0), cx = cell - view * ${COLS}.0; vR *= mir;
        vU = vec2((cx + clamp(0.5 + position.x * mir, 0.004, 0.996)) / ${COLS}.0, (view + clamp(position.y, 0.002, 0.998)) / ${VIEWS}.0); vFadeI = smoothstep(uFadeI.x, uFadeI.y, distance(aPos.xz, uEyeV.xz));
        vec4 wPos = vec4(aPos.xyz + R * position.x * aDim.x + vec3(0.0, position.y * aDim.y, 0.0), 1.0); vec4 mvPosition = viewMatrix * wPos; gl_Position = projectionMatrix * mvPosition;`);
    sh.fragmentShader = sh.fragmentShader.replace('#include <lights_pars_begin>', `#include <lights_pars_begin>\n varying vec2 vU; varying vec3 vR, vF, vTint; varying float vFadeI, vT, vX; uniform sampler2D uImpA, uImpN; uniform vec2 uImpSize; float leafK = 0.85;`)
      .replace('#include <color_fragment>', `
        vec2 tx = vU * uImpSize, ax = dFdx(tx), ay = dFdy(tx); float lod = max(0.0, 0.5 * log2(max(dot(ax, ax), dot(ay, ay)))); vec4 im = textureLod(uImpA, vU, max(lod - 0.35, 0.0)); float cov = im.a * (1.0 + lod * 0.32) * smoothstep(0.0, exp2(lod) / (uImpSize.x / ${COLS}.0), min(vX, 1.0 - vX));
        float dith = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); if (dith >= vFadeI) discard;
        #ifdef ALPHA_TO_COVERAGE
          diffuseColor.a = clamp((cov - 0.42) / max(fwidth(cov), 1e-3) + 0.5, 0.0, 1.0); if (diffuseColor.a < 0.02) discard;
        #else
          if (cov < 0.42) discard;
        #endif
        diffuseColor.rgb = im.rgb * im.rgb * vTint * (1.0 - uWet * 0.16);`)
      .replace('#include <normal_fragment_begin>', 'vec4 inm = texture2D(uImpN, vU); vec3 nq = inm.xyz * 2.0 - 1.0; vec3 normal = normalize(mat3(viewMatrix) * (normalize(vR) * nq.x + vec3(0.0, 1.0, 0.0) * nq.y + vF * max(nq.z, 0.05))); vec3 nonPerturbedNormal = normal;');
  };
  mat.customProgramCacheKey = () => `impostor-${high}`;
  const out = new THREE.Mesh(geo, mat); out.frustumCulled = false; out.layers.enable(1);
  return { mesh: out, geo, aPos, aDim, aTint, fade, dispose: () => { shots.forEach((s) => s.dispose()); mat.dispose(); geo.dispose(); } };
}
