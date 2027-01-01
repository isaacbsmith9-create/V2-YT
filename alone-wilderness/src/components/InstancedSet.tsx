import { useLayoutEffect, useRef } from 'react';
import * as THREE from 'three';

export interface Inst { x: number; y: number; z: number; sx: number; sy: number; sz: number; rot: number; tilt?: number; color?: number }

const dummy = new THREE.Object3D();
const tmpColor = new THREE.Color();

/** One draw call for many copies of a geometry. Rebuilt whenever the list identity changes. */
export function InstancedSet({ geo, material, items, cast = true }: { geo: THREE.BufferGeometry; material: THREE.Material; items: Inst[]; cast?: boolean }) {
  const ref = useRef<THREE.InstancedMesh>(null);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    for (let i = 0; i < items.length; i++) {
      const it = items[i];
      dummy.position.set(it.x, it.y, it.z);
      dummy.rotation.set(it.tilt ?? 0, it.rot, 0);
      dummy.scale.set(it.sx, it.sy, it.sz);
      dummy.updateMatrix();
      m.setMatrixAt(i, dummy.matrix);
      if (it.color !== undefined) m.setColorAt(i, tmpColor.setHex(it.color));
    }
    m.count = items.length;
    m.instanceMatrix.needsUpdate = true;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    m.computeBoundingSphere();
    m.computeBoundingBox();
  }, [items]);
  if (!items.length) return null;
  return <instancedMesh ref={ref} args={[geo, material, Math.max(1, items.length)]} castShadow={cast} receiveShadow frustumCulled />;
}
