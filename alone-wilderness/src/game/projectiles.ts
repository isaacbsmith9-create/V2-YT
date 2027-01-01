// Arrows and thrown spears: simple ballistic flight with terrain, tree and animal hits.
import { animals, SPECIES, alertNear } from './wildlife';
import type { Animal } from './wildlife';
import { collidersNear, groundHeight } from './world';
import { WATER_Y } from './constants';

export interface Projectile { item: 'arrow' | 'spear'; x: number; y: number; z: number; vx: number; vy: number; vz: number; power: number; life: number }
export const projectiles: Projectile[] = [];

export type ProjectileHit =
  | { kind: 'animal'; p: Projectile; animal: Animal }
  | { kind: 'land'; p: Projectile; water: boolean };

/** Distance from point to segment ab in 3D. */
function segDist(ax: number, ay: number, az: number, bx: number, by: number, bz: number, px: number, py: number, pz: number) {
  const dx = bx - ax, dy = by - ay, dz = bz - az;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / (dx * dx + dy * dy + dz * dz || 1)));
  return Math.hypot(ax + dx * t - px, ay + dy * t - py, az + dz * t - pz);
}

export function stepProjectiles(dt: number): ProjectileHit[] {
  const hits: ProjectileHit[] = [];
  for (let i = projectiles.length - 1; i >= 0; i--) {
    const p = projectiles[i];
    const ox = p.x, oy = p.y, oz = p.z;
    p.vy -= 9.8 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
    p.life -= dt;
    let hit: ProjectileHit | null = null;
    for (const a of animals) {
      if (a.state === 'dead') continue;
      const [L, H] = SPECIES[a.sp].body;
      // Three overlapping spheres cover the body front to back.
      for (const side of [-0.3, 0, 0.3]) {
        const cx = a.x + Math.sin(a.hd) * L * side, cz = a.z + Math.cos(a.hd) * L * side;
        if (segDist(ox, oy, oz, p.x, p.y, p.z, cx, a.y + H * 0.68, cz) < Math.max(0.24, H * 0.4)) hit = { kind: 'animal', p, animal: a };
      }
      if (hit) break;
    }
    if (!hit) {
      const g = groundHeight(p.x, p.z);
      if (p.y < WATER_Y && g < WATER_Y) hit = { kind: 'land', p, water: true };
      else if (p.y <= g) { p.y = g; hit = { kind: 'land', p, water: false }; }
      else for (const c of collidersNear(p.x, p.z)) {
        if (p.y - g < 6 && Math.hypot(c.x - p.x, c.z - p.z) < c.r) { p.x = ox; p.z = oz; p.y = groundHeight(ox, oz); hit = { kind: 'land', p, water: false }; break; }
      }
      if (hit) alertNear(p.x, p.z, 9);
      else if (p.life <= 0) hit = { kind: 'land', p, water: true };
    }
    if (hit) { projectiles.splice(i, 1); hits.push(hit); }
  }
  return hits;
}
