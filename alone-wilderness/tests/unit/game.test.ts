import { beforeEach, describe, expect, it } from 'vitest';
import { useGame } from '../../src/game/store';
import type { Structure } from '../../src/game/store';
import * as A from '../../src/game/actions';
import * as W from '../../src/game/world';
import { P } from '../../src/game/player';
import { DEFAULT_VITALS, stepVitals } from '../../src/game/survival';
import { ITEMS, RECIPES, STRUCTURES, STARTING_INVENTORY } from '../../src/game/items';
import { projectiles, stepProjectiles } from '../../src/game/projectiles';
import { animals, SPECIES } from '../../src/game/wildlife';
import type { Species } from '../../src/game/wildlife';

const s = () => useGame.getState();
const give = (...items: [string, number, number?][]) => useGame.setState({ inv: [...s().inv, ...items.map(([id, qty, fresh]) => ({ id, qty, ...(fresh === undefined ? {} : { fresh }) }))] });
beforeEach(() => { useGame.setState({ inv: [], drops: [], structures: [], equip: {} }); animals.length = 0; projectiles.length = 0; });

describe('data', () => {
  it('recipes, structures and loot only use items that exist', () => {
    const ids = [...RECIPES.flatMap((r) => [r.out[0], ...r.needs.map((n) => n[0]), ...(r.tool ? [r.tool] : [])]), ...STRUCTURES.flatMap((d) => [...d.needs, ...(d.build ?? [])].map((n) => n[0])), ...W.POIS.flatMap((p) => p.loot)];
    expect(ids.filter((id) => !ITEMS[id])).toEqual([]);
  });
  it('every raw food can be cooked', () => { for (const id of Object.keys(ITEMS).filter((i) => i.endsWith('_raw'))) expect(ITEMS[id.replace('_raw', '')], id).toBeTruthy(); });
  it('every crafting material can be gathered, crafted or looted', () => {
    const have = new Set<string>(['venison_raw', 'hide', 'log', 'firewood', 'stick', 'bottle_full', ...W.POIS.flatMap((p) => p.loot), ...STARTING_INVENTORY.map((x) => x[0])]);
    for (let x = -10; x <= 10; x++) for (let z = -10; z <= 8; z++) for (const p of W.getChunk(x, z).pickups) have.add(p.type);
    for (let i = 0; i < 6; i++) for (const r of RECIPES) if (r.needs.every(([id]) => have.has(id) || have.has(`${id}_raw`) || id === 'bottle_clean' || id === 'trout')) have.add(r.out[0]);
    expect([...RECIPES.flatMap((r) => r.needs.map((n) => n[0])), ...STRUCTURES.flatMap((d) => [...d.needs, ...(d.build ?? [])].map((n) => n[0]))].filter((id) => !have.has(id) && !have.has(`${id}_raw`) && !['bottle_clean', 'trout'].includes(id))).toEqual([]);
  });
});

describe('world', () => {
  it('is the same every time', () => { expect(W.getHeight(123.4, -56.7)).toBe(W.getHeight(123.4, -56.7)); expect(W.getChunk(2, 3).trees.length).toBeGreaterThan(5); });
  it('keeps landmarks on dry, reachable ground', () => { for (const p of W.POIS) if (p.kind !== 'dock') expect(W.getHeight(p.x, p.z), p.id).toBeGreaterThan(0.3); });
  it('puts indoor loot on the floor', () => { const b = W.poiBuildings()[0]; const loot = W.getChunk(...W.chunkOf(b.x, b.z)).pickups.filter((p) => p.id.startsWith('poi:cabin')); expect(loot.length).toBeGreaterThan(0); for (const l of loot) expect(W.buildingAt(l.x, l.z)).toBe(b); });
  it('walls stop you and the door does not', () => {
    const b = W.poiBuildings()[0];
    const walk = (lx: number) => { let [x, z] = W.toWorld(b, lx, b.d / 2 + 1.5); const [tx, tz] = W.toWorld(b, lx, 0); for (let i = 0; i < 100; i++) { const d = Math.hypot(tx - x, tz - z) || 1; [x, z] = W.resolveWalls(x + ((tx - x) / d) * 0.05, z + ((tz - z) / d) * 0.05, 0.35); } return !!W.buildingAt(x, z) && Math.abs(W.toLocal(b, x, z)[1]) < 1; };
    expect(walk(0)).toBe(true); expect(walk(2)).toBe(false);
  });
});

describe('pack', () => {
  it('stacks, and averages freshness', () => { A.invAdd('venison', 1, 100); A.invAdd('venison', 1, 50); expect(s().inv).toHaveLength(1); expect(s().inv[0].fresh).toBe(75); });
  it('never destroys what does not fit', () => { for (let i = 0; i < 40; i++) A.giveOrDrop('log', 1); const held = s().inv.reduce((n, x) => n + x.qty, 0), down = s().drops.reduce((n, x) => n + x.qty, 0); expect(held + down).toBe(40); expect(down).toBeGreaterThan(0); });
  it('crafting uses exactly its materials', () => { give(['stone', 3], ['stick', 2], ['cordage', 2]); expect(A.craft(RECIPES.find((r) => r.id === 'hatchet')!)).toBe(true); expect([A.invCount('hatchet'), A.invCount('stone'), A.invCount('stick'), A.invCount('cordage')]).toEqual([1, 1, 1, 0]); });
  it('bench recipes need a bench', () => { give(['hatchet', 1], ['log', 1]); const r = RECIPES.find((x) => x.id === 'plank')!; expect(A.craft(r)).toBe(false); useGame.setState({ structures: [{ id: 1, kind: 'bench', x: P.x, z: P.z, rot: 0, built: 0 } as Structure] }); expect(A.craft(r)).toBe(true); });
});

describe('survival', () => {
  const env = { ...useGame.getState().env, ambient: 12 }, act = { moving: 0, sprint: false, carryKg: 5, sleeping: false };
  const after = (h: number, e = env, v = DEFAULT_VITALS) => { let x = { ...v }; for (let i = 0; i < h * 60; i++) x = stepVitals(x, e, act, 1 / 60); return x; };
  it('a rested, fed person is fine for hours and in trouble after days', () => { expect(after(6).health).toBeGreaterThan(70); const d = after(72); expect(d.health).toBeLessThan(40); });
  it('cold rain without shelter drops core temperature; a fire prevents it', () => { const wet = { ...env, ambient: 3, rain: 0.9, wind: 0.6, insulation: 0.4, waterproof: 0, sheltered: false }; const a = after(6, wet), b = after(6, { ...wet, rain: 0.07, sheltered: true, warmth: 12, fireNear: true }); expect(a.core).toBeLessThan(b.core); expect(a.wetness).toBeGreaterThan(b.wetness); });
  it('stays within bounds', () => { const v = after(200); for (const [k, x] of Object.entries(v)) expect(Number.isFinite(x), k).toBe(true); expect(v.health).toBeGreaterThanOrEqual(0); });
});

describe('arrows', () => {
  for (const sp of Object.keys(SPECIES) as Species[]) it(`hit a ${sp} broadside through the middle`, () => {
    const [, H] = SPECIES[sp].body, x = -18, z = -10, y = W.getHeight(x, z);
    animals.push({ id: 1, sp, x, z, y, hd: Math.PI / 2, state: 'graze', timer: 9, tx: x, tz: z, hp: 50, cd: 0, pack: 0, provoked: 0, bob: 0, trackT: 0, flyY: 0, bleed: 0, calm: 0 });
    projectiles.push({ item: 'arrow', x, y: y + H * 0.68, z: z + 1.5, vx: 0, vy: 0, vz: -40, power: 30, life: 3 });
    const hits = [1, 2, 3].flatMap(() => stepProjectiles(0.05));
    expect(hits.map((h) => h.kind)).toEqual(['animal']);
  });
});
