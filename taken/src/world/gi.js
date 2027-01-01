// Room-by-room baked indirect light. Probes store order-2 spherical harmonics; the shader side lives in core/shaderpatch.js,
// the baker in tools/tracer.js.
import * as THREE from 'three';
import { BASE } from '../core/assets.js';

export class ProbeAtlas extends THREE.Object3D {
  constructor() { super(); this.isLight = true; this.isLightProbeGrid = true; this.priority = 0; this.texture = null; this.boundingBox = new THREE.Box3(new THREE.Vector3(), new THREE.Vector3()); this.resolution = new THREE.Vector3(); this.intensity = 1; this.castShadow = false; }
  setRoom(r) { if (r) { this.boundingBox.min.fromArray(r.min); this.boundingBox.max.fromArray(r.max); this.resolution.fromArray(r.cap); } else this.boundingBox.min.set(0, 0, 0), this.boundingBox.max.set(0, 0, 0); }
  from(rooms, sh) {     // rooms: [{min,max,n}], sh: Float32Array per room, 27 values per probe
    const X = Math.max(4, ...rooms.map(r => r.n[0])), Y = Math.max(rooms.length, ...rooms.map(r => r.n[1])); let Z = 1; const off = rooms.map(r => { const o = Z; Z += r.n[2] * 7; return o; });
    const d = new Uint16Array(X * Y * Z * 4), H = THREE.DataUtils.toHalfFloat, put = (x, y, z, v) => { const i = (x + y * X + z * X * Y) * 4; for (let c = 0; c < 4; c++) d[i + c] = H(Math.min(6e4, v[c] || 0)); };
    rooms.forEach((r, k) => { put(0, k, 0, [...r.min, off[k]]); put(1, k, 0, [r.max[0] - r.min[0], r.max[1] - r.min[1], r.max[2] - r.min[2]]); put(2, k, 0, r.n);
      const [nx, ny, nz] = r.n; for (let z = 0; z < nz; z++) for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) { const o = (x + y * nx + z * nx * ny) * 27; for (let s = 0; s < 7; s++) put(x, y, off[k] + s * nz + z, sh[k].subarray(o + s * 4, Math.min(o + s * 4 + 4, o + 27))); } });
    put(3, 0, 0, [rooms.length]); this.texture?.dispose();
    const t = this.texture = new THREE.Data3DTexture(d, X, Y, Z); t.format = THREE.RGBAFormat; t.type = THREE.HalfFloatType; t.minFilter = t.magFilter = THREE.LinearFilter; t.needsUpdate = true; return this;
  }
}

export function packGI({ rooms, sh }) { const h = new TextEncoder().encode(JSON.stringify(rooms)), n = sh.reduce((a, s) => a + s.length, 0), b = new Uint8Array(4 + Math.ceil(h.length / 2) * 2 + n * 2); new DataView(b.buffer).setUint32(0, h.length, true); b.set(h, 4); const o = new Uint16Array(b.buffer, 4 + Math.ceil(h.length / 2) * 2); let i = 0; for (const s of sh) for (const v of s) o[i++] = THREE.DataUtils.toHalfFloat(v); return b; }
export async function loadGI(name) {
  const r = await fetch(BASE + `gi/${name}.bin`); if (!r.ok) throw new Error('no bake ' + name); const b = await r.arrayBuffer(), n = new DataView(b).getUint32(0, true), rooms = JSON.parse(new TextDecoder().decode(new Uint8Array(b, 4, n))), d = new Uint16Array(b, 4 + Math.ceil(n / 2) * 2); let o = 0;
  return { rooms, sh: rooms.map(r => { const c = r.n[0] * r.n[1] * r.n[2] * 27, a = new Float32Array(c); for (let i = 0; i < c; i++) a[i] = THREE.DataUtils.fromHalfFloat(d[o + i]); o += c; return a; }) };
}
