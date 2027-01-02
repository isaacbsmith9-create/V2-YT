// Westbridge Civic Center: street grid, blocks and shared spatial queries. Metres, +X east, +Z south.
export const V = [{ x: -200, w: 5.8, name: 'Foundry St' }, { x: -98, w: 8.9, name: 'Mercer Ave' }, { x: 10, w: 8.9, name: 'Liberty Ave' }, { x: 112, w: 5.8, name: 'Harlan St' }, { x: 206, w: 5.8, name: 'Pier St' }];
export const H = [{ z: -168, w: 5.8, name: 'Union St' }, { z: -70, w: 8.9, name: 'Grand Ave' }, { z: 34, w: 5.8, name: 'Commerce St' }, { z: 128, w: 8.9, name: 'Bayard St' }];
export const SW = 4.5, CURB = .15, EXT = 118;          // sidewalk width, curb height, how far streets run past the district
export const OUT = { x0: V[0].x - V[0].w - EXT, x1: V[4].x + V[4].w + EXT, z0: H[0].z - H[0].w - EXT, z1: H[3].z + H[3].w + EXT };
const xs = [[OUT.x0, V[0].x - V[0].w], ...V.slice(0, 4).map((v, i) => [v.x + v.w, V[i + 1].x - V[i + 1].w]), [V[4].x + V[4].w, OUT.x1]];
const zs = [[OUT.z0, H[0].z - H[0].w], ...H.slice(0, 3).map((h, i) => [h.z + h.w, H[i + 1].z - H[i + 1].w]), [H[3].z + H[3].w, OUT.z1]];
/** kerb rectangles; col/row 1..4 / 1..3 are the playable blocks, the rim is the surrounding ring */
export const BLOCKS = []; for (let c = 0; c < 6; c++) for (let r = 0; r < 5; r++) BLOCKS.push({ c, r, x0: xs[c][0], x1: xs[c][1], z0: zs[r][0], z1: zs[r][1], inner: c > 0 && c < 5 && r > 0 && r < 4 });
export const block = (c, r) => BLOCKS.find(b => b.c === c && b.r === r);
export const SQUARE = block(2, 2), HQB = block(3, 2);
export const onWalk = (x, z) => { for (const b of BLOCKS) if (x > b.x0 && x < b.x1 && z > b.z0 && z < b.z1) { const R = 4, dx = Math.max(b.x0 + R - x, x - b.x1 + R, 0), dz = Math.max(b.z0 + R - z, z - b.z1 + R, 0); return dx * dx + dz * dz < R * R || !(dx && dz); } return false; };
export const groundY = (x, z) => onWalk(x, z) ? CURB : 0;
/** where players are allowed: barricades sit just past the outer intersections */
export const LIMIT = { x0: V[0].x - 27, x1: V[4].x + 27, z0: H[0].z - 27, z1: H[3].z + 30 };
/** street name at a position, for the HUD */
export function streetAt(x, z) {
  let a = null, b = null; for (const v of V) if (Math.abs(x - v.x) < v.w + SW) a = v.name; for (const h of H) if (Math.abs(z - h.z) < h.w + SW) b = h.name; if (a && b) return b + ' & ' + a; if (a || b) return a || b;
  if (x > SQUARE.x0 && x < SQUARE.x1 && z > SQUARE.z0 && z < SQUARE.z1) return 'Founders Square'; if (x > HQB.x0 && x < HQB.x1 && z > HQB.z0 && z < HQB.z1) return 'WPD Headquarters'; return 'Civic Center';
}
