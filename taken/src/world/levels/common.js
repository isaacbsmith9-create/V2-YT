// Shared pieces for interiors: daylight, backdrops and time-of-day presets.
import * as THREE from 'three';
import { surf, plain, glass, glow, paint, image } from '../materials.js';
export const TIMES = {
  day:   { sky: 'day', skyPower: .9, win: '#dbe9ff', winPower: 46, sun: '#fff1d6', sunPower: 5.5, sunDir: [.55, .62, .56], lamps: .75, grade: { lift: [.0, .002, .006], gain: [1.02, 1, .97], sat: 1.02, contrast: 1.1, exposure: .84 } },
  dusk:  { sky: 'dusk', skyPower: .8, win: '#ffb98a', winPower: 26, sun: '#ff9a55', sunPower: 4, sunDir: [.8, .22, .5], lamps: 1, grade: { lift: [.006, 0, .01], gain: [1.05, .99, .93], sat: 1.05, contrast: 1.08, exposure: 1.05 } },
  night: { sky: 'night', skyPower: .42, win: '#8fb0e6', winPower: 5, sun: null, lamps: 1, grade: { lift: [0, .004, .014], gain: [1.0, 1, 1.03], sat: .9, contrast: 1.02, exposure: 1.62 } },
};
export function timeSetup(L, time) {
  const T = TIMES[time] || TIMES.night; L.giBase = time === 'night' ? 1.35 : 1.1; L.time0 = time; L.T = T; L.skyName = T.sky; L.gradeCfg = T.grade;
  if (T.sun && L.sunny !== false) { const d = new THREE.Vector3(...T.sunDir).normalize(); L.sunDef = { color: T.sun, power: T.sunPower, dir: d, extent: L.extent || 16 }; }
  for (const o of L.openings || []) { const p = o.p; L.light({ kind: 'window', p: [p.x, p.y + .1, p.z], dir: [-o.n.x, -.42, -o.n.z], color: T.win, power: T.winPower * Math.min(3, o.w * o.h) * .55, angle: 1.1, range: 9, circuit: 'sky', pen: 1 }); }
}
/** Ring of distant buildings so windows look out onto a city. */
export function skyline(L, time, { r = 46, y = -14, n = 26, gap = null } = {}) {
  const lit = time === 'night' ? 1 : time === 'dusk' ? .6 : 0, tx = (seed) => paint(256, 512, (g, w, h) => { const R = i => Math.abs((Math.sin(seed * 91.7 + i * 12.9898) * 43758.5453) % 1); g.fillStyle = time === 'night' ? '#0b0f16' : ['#6f7780', '#7d766c', '#5f6a72', '#857f78'][seed % 4]; g.fillRect(0, 0, w, h); let i = 0; for (let b = 8; b < h - 8; b += 15) for (let a = 8; a < w - 8; a += 14) { const k = R(i++); g.fillStyle = lit && k < .36 * lit ? ['#ffd9a0', '#ffe9c9', '#cfe0ff', '#ffc27a'][Math.floor(R(i * 3) * 4)] : time === 'night' ? '#131a24' : '#39434c'; g.globalAlpha = lit && k < .36 ? .55 + R(i * 7) * .45 : .9; g.fillRect(a, b, 8, 10); } g.globalAlpha = 1; });
  const ms = [1, 2, 3, 4].map(s => time === 'night' ? image(tx(s), { glow: .9 }) : new THREE.MeshBasicMaterial({ map: tx(s), color: time === 'day' ? '#c9d2da' : '#b98a78' }));
  for (let i = 0; i < n; i++) { const a = i / n * Math.PI * 2, q = L.rng.next(), R = r + q * 18, x = Math.cos(a) * R, z = Math.sin(a) * R; if (gap && gap(x, z)) continue; const w = 8 + L.rng.next() * 8, h = 18 + L.rng.next() * 34, m = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), ms[i % 4]); m.position.set(x, y + h / 2, z); m.rotation.y = -a + L.rng.next() * .3; m.castShadow = false; L.scene.add(m); }
  const g = new THREE.Mesh(new THREE.CircleGeometry(r + 30, 40).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: time === 'night' ? '#0c0f13' : '#4a4e50', roughness: .9 })); g.position.y = y; L.scene.add(g);
}
export { THREE, surf, plain, glass, glow, paint, image };
