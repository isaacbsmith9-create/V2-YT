// Gameplay actions: everything the player can do. UI and input call into here.
import { BACKPACK_MAX_KG, BACKPACK_SLOTS, FRAME_KG, FRAME_SLOTS } from './constants';
import { ITEMS, STRUCTURES, StructureDef, SkillId, Slotname, skillLevel, itemName, STARTING_INVENTORY, STARTING_EQUIPMENT, STORE_SLOTS, STORE_SPOIL, RACK_SLOTS, RACK_HOURS, Recipe } from './items';
import { addJournal, INITIAL, pushMessage, useGame, journalSeqFromSave } from './store';
import type { Slot, Structure, Equipment, Drop } from './store';
import { DEFAULT_VITALS, Vitals } from './survival';
import { SPECIES, animalInFront, killAnimal, resetAnimals, tracks, TRACK_LIFE } from './wildlife';
import type { Animal, Track } from './wildlife';
import { projectiles } from './projectiles';
import { audio } from './audio';
import { collidersNear, discoverPoi, getHeight, LAKE, regionAt, felledTrees, chunkOf, nearWater, builtCabins, buildingAt, makeBuilding, CABIN, toWorld, onDock } from './world';
import type { Tree } from './world';
import { WATER_Y } from './constants';
import { P, resetPlayer } from './player';
import { readSave, writeSave, SAVE_FORMAT } from './save';
import { rng01 } from './rng';
import type { Pickup } from './world';

export function timeStr(hour: number): string {
  const h = Math.floor(hour) % 24;
  const m = Math.floor((hour - Math.floor(hour)) * 60);
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

// ----- Inventory -----
export function invCount(id: string): number {
  return useGame.getState().inv.reduce((a, s) => (s.id === id ? a + s.qty : a), 0);
}
export function invWeight(inv: Slot[]): number {
  return inv.reduce((a, s) => a + (ITEMS[s.id]?.kg ?? 0) * s.qty, 0);
}
/** Backpack limits; the pack frame extends both. */
export function packLimits(inv: Slot[] = useGame.getState().inv) {
  const frame = inv.some((x) => x.id === 'pack_frame');
  return { slots: BACKPACK_SLOTS + (frame ? FRAME_SLOTS : 0), kg: BACKPACK_MAX_KG + (frame ? FRAME_KG : 0) };
}
export function invAdd(id: string, qty = 1, fresh?: number, quiet = false): number {
  const def = ITEMS[id];
  if (!def) return 0;
  const inv = useGame.getState().inv.map((x) => ({ ...x }));
  const max = packLimits(inv);
  let left = qty;
  let weight = invWeight(inv);
  const room = () => Math.max(0, Math.floor((max.kg - weight) / def.kg + 1e-6));
  const freshIn = fresh ?? 100;
  for (const slot of inv) {
    if (left <= 0) break;
    if (slot.id !== id || slot.qty >= def.stack) continue;
    const n = Math.min(def.stack - slot.qty, left, room());
    if (n <= 0) break;
    if (slot.fresh !== undefined) slot.fresh = (slot.fresh * slot.qty + freshIn * n) / (slot.qty + n);
    slot.qty += n; left -= n; weight += n * def.kg;
  }
  while (left > 0 && inv.length < max.slots) {
    const n = Math.min(def.stack, left, room());
    if (n <= 0) break;
    inv.push({ id, qty: n, fresh: def.fresh ? freshIn : undefined });
    left -= n; weight += n * def.kg;
  }
  const added = qty - left;
  if (added > 0) useGame.setState({ inv });
  if (left > 0 && !quiet) pushMessage(room() <= 0 ? 'That is too heavy to carry.' : 'Your pack is full.', 'warn');
  return added;
}
/** Put something on the ground near the player. */
export function dropAt(item: string, qty: number, x: number, z: number, fresh?: number) {
  const s = useGame.getState();
  // merge with a matching pile so timber does not scatter into dozens of objects
  const near = s.drops.find((d) => d.item === item && Math.hypot(d.x - x, d.z - z) < 1.2);
  if (near) {
    useGame.setState({ drops: s.drops.map((d) => (d === near ? { ...d, qty: d.qty + qty, fresh: fresh === undefined ? d.fresh : Math.min(d.fresh ?? 100, fresh) } : d)) });
    return;
  }
  useGame.setState({ drops: [...s.drops, { id: s.nextId, item, qty, x, z, fresh }], nextId: s.nextId + 1 });
}
/** Add to the pack; whatever does not fit is left at the player's feet instead of vanishing. */
export function giveOrDrop(item: string, qty: number, fresh?: number) {
  const added = invAdd(item, qty, fresh, true);
  if (added < qty) {
    dropAt(item, qty - added, P.x - Math.sin(P.yaw) * 1.1, P.z - Math.cos(P.yaw) * 1.1, fresh);
    pushMessage(`No room: ${qty - added}× ${ITEMS[item].name} left on the ground.`, 'warn');
  }
  return added;
}
export function takeDrop(id: number) {
  const d = useGame.getState().drops.find((x) => x.id === id);
  if (!d) return;
  const n = invAdd(d.item, d.qty, d.fresh);
  if (n <= 0) return;
  useGame.setState((s) => ({ drops: n >= d.qty ? s.drops.filter((x) => x.id !== id) : s.drops.map((x) => (x.id === id ? { ...x, qty: x.qty - n } : x)) }));
  pushMessage(`Picked up ${n}× ${ITEMS[d.item].name}.`, 'info');
  audio.play('rustle');
}
/** Drop a whole stack from the pack by index. */
export function discardSlot(index: number) {
  const s = useGame.getState();
  const slot = s.inv[index];
  if (!slot) return;
  useGame.setState({ inv: s.inv.filter((_, i) => i !== index) });
  dropAt(slot.id, slot.qty, P.x - Math.sin(P.yaw) * 1.1, P.z - Math.cos(P.yaw) * 1.1, slot.fresh);
  if (s.held === slot.id && invCount(slot.id) < 1) useGame.setState({ held: null });
}
/** Food loses freshness in the pack, in storage and on the ground. */
export function spoilTick(hours: number) {
  const s = useGame.getState();
  const age = (slot: Slot, mult: number): Slot => {
    const rate = ITEMS[slot.id]?.food?.spoil ?? 0;
    return slot.fresh === undefined || rate <= 0 ? slot : { ...slot, fresh: Math.max(0, slot.fresh - rate * hours * mult) };
  };
  const inv = s.inv.map((x) => age(x, 1));
  for (let i = 0; i < inv.length; i++) if (s.inv[i].fresh !== undefined && s.inv[i].fresh! >= 30 && inv[i].fresh! < 30) pushMessage(`${ITEMS[inv[i].id].name} is starting to spoil.`, 'warn');
  const structures = s.structures.map((st) => {
    if (st.cache) return { ...st, cache: st.cache.map((x) => x && age(x, STORE_SPOIL[st.kind] ?? 1)) };
    if (st.rack?.length) {
      const warm = s.structures.some((f) => f.kind === 'fire' && f.lit && Math.hypot(f.x - st.x, f.z - st.z) < 5);
      const wet = s.weather.rain > 0.3 && !shelteredAt(st.x, st.z);
      const rate = (wet ? 0.15 : 1) * (warm ? 2 : 1);
      return { ...st, rack: st.rack.map((r) => ({ ...r, prog: Math.min(1, r.prog + (hours * rate) / RACK_HOURS) })) };
    }
    return st;
  });
  const drops = s.drops.some((d) => d.fresh !== undefined)
    ? s.drops.map((d) => (d.fresh === undefined ? d : { ...d, fresh: age({ id: d.item, qty: 1, fresh: d.fresh }, 1.5).fresh })) : s.drops;
  useGame.setState({ inv, structures, drops });
}
/** Move a whole stack between the pack and a storage structure. */
export function storeStack(structId: number, index: number) {
  const s = useGame.getState();
  const st = s.structures.find((x) => x.id === structId);
  const slot = s.inv[index];
  if (!st?.cache || !slot) return;
  const cache = st.cache.map((x) => x && { ...x });
  const max = ITEMS[slot.id].stack;
  let left = slot.qty;
  for (const c of cache) if (c && c.id === slot.id && c.qty < max && left > 0) {
    const n = Math.min(max - c.qty, left);
    if (c.fresh !== undefined) c.fresh = (c.fresh * c.qty + (slot.fresh ?? 100) * n) / (c.qty + n);
    c.qty += n; left -= n;
  }
  const free = cache.findIndex((x) => !x);
  if (left > 0 && free >= 0) { cache[free] = { ...slot, qty: left }; left = 0; }
  if (left > 0) pushMessage('Storage is full.', 'warn');
  const inv = left > 0 ? s.inv.map((x, i) => (i === index ? { ...x, qty: left } : x)) : s.inv.filter((_, i) => i !== index);
  useGame.setState({ inv, structures: s.structures.map((x) => (x.id === structId ? { ...x, cache } : x)) });
  if (s.held === slot.id && invCount(slot.id) < 1) useGame.setState({ held: null });
}
export function retrieveStack(structId: number, index: number) {
  const it = useGame.getState().structures.find((x) => x.id === structId)?.cache?.[index];
  if (!it) return;
  const n = invAdd(it.id, it.qty, it.fresh);
  if (n <= 0) return;
  useGame.setState((s) => ({ structures: s.structures.map((x) => (x.id === structId ? { ...x, cache: x.cache!.map((c, i) => (i === index ? (n >= it.qty ? null : { ...it, qty: it.qty - n }) : c)) } : x)) }));
}
export function invRemove(id: string, qty = 1): boolean {
  const s = useGame.getState();
  if (invCount(id) < qty) return false;
  let left = qty;
  const inv: Slot[] = [];
  for (const slot of s.inv) {
    if (slot.id === id && left > 0) {
      const n = Math.min(slot.qty, left);
      left -= n;
      if (slot.qty - n > 0) inv.push({ ...slot, qty: slot.qty - n });
    } else inv.push({ ...slot });
  }
  useGame.setState({ inv });
  return true;
}
export function hasAll(needs: [string, number][]): boolean {
  return needs.every(([id, q]) => invCount(id) >= q);
}
function consumeAll(needs: [string, number][]) {
  for (const [id, q] of needs) invRemove(id, q);
}
function hasTool(tool?: string): boolean {
  return !tool || invCount(tool) > 0 || useGame.getState().equip[tool as Slotname] === tool;
}

export function addXp(skill: SkillId, amount: number) {
  const s = useGame.getState();
  const before = skillLevel(s.skills[skill]);
  const skills = { ...s.skills, [skill]: s.skills[skill] + amount };
  useGame.setState({ skills });
  const after = skillLevel(skills[skill]);
  if (after > before) pushMessage(`Skill up: ${skill[0].toUpperCase()}${skill.slice(1)} ${after}`, 'good');
}
export const skillLvl = (id: SkillId) => skillLevel(useGame.getState().skills[id]);

// ----- Equipment -----
export function equipItem(id: string) {
  const def = ITEMS[id];
  if (!def?.equip || invCount(id) < 1) return;
  const slot = def.equip;
  const old = useGame.getState().equip[slot];
  invRemove(id, 1);
  useGame.setState((s) => ({ equip: { ...s.equip, [slot]: id } as Equipment }));
  if (old) giveOrDrop(old, 1);
  pushMessage(`Wearing ${def.name}.`, 'info');
}
export function unequip(slot: Slotname) {
  const id = useGame.getState().equip[slot];
  if (!id) return;
  useGame.setState((s) => { const equip = { ...s.equip }; delete equip[slot]; return { equip }; });
  giveOrDrop(id, 1);
}

export function setHeld(id: string | null) {
  useGame.setState({ held: id });
  if (id) pushMessage(`Holding ${ITEMS[id]?.name ?? id}.`, 'info');
}
export function cycleHeld() {
  const s = useGame.getState();
  const tools = ['knife', 'hatchet', 'bow', 'spear', 'fishing_rod'].filter((t) => invCount(t) > 0);
  const order: (string | null)[] = [null, ...tools];
  const idx = order.indexOf(s.held);
  setHeld(order[(idx + 1) % order.length]);
}

// ----- Crafting -----
export function stationNear(kind?: 'fire' | 'bench'): boolean {
  if (!kind) return true;
  return useGame.getState().structures.some((s) => s.kind === kind && (kind !== 'fire' || s.lit) && Math.hypot(s.x - P.x, s.z - P.z) < 3.6);
}
export function craft(r: Recipe): boolean {
  if (!hasAll(r.needs)) { pushMessage('You lack materials for that.', 'warn'); return false; }
  if (!hasTool(r.tool)) { pushMessage(`You need a ${ITEMS[r.tool!]?.name ?? r.tool}.`, 'warn'); return false; }
  if (!stationNear(r.station)) { pushMessage(r.station === 'fire' ? 'Stand beside a lit fire to cook this.' : 'Stand beside a workbench to make this.', 'warn'); return false; }
  if (r.skill && skillLvl(r.skill as SkillId) < (r.minSkill ?? 0)) { pushMessage('You lack the skill for that.', 'warn'); return false; }
  consumeAll(r.needs);
  // Boiled water goes into the pot, the bottle comes back.
  for (const [id, q] of r.needs) if (id === 'bottle_clean') giveOrDrop('bottle_empty', q);
  // A fresh tool is a whole tool.
  if (ITEMS[r.out[0]].durability && invCount(r.out[0]) < 1) useGame.setState((s) => { const durability = { ...s.durability }; delete durability[r.out[0]]; return { durability }; });
  giveOrDrop(r.out[0], r.out[1]);
  addXp('woodworking', 1);
  useGame.setState((s) => ({ stats: { ...s.stats, crafts: s.stats.crafts + 1 } }));
  pushMessage(`Crafted ${ITEMS[r.out[0]].name}.`, 'good');
  audio.play('craft');
  return true;
}

export function startBuild(def: StructureDef): boolean {
  if (!hasAll(def.needs)) { pushMessage('You lack materials for that.', 'warn'); return false; }
  if (def.tool && !hasTool(def.tool)) { pushMessage(`You need a ${ITEMS[def.tool].name} to build this.`, 'warn'); return false; }
  useGame.setState({ buildPlan: def.id, screen: 'playing' });
  pushMessage(`Place the ${def.name}. Left-click to build, right-click to cancel.`, 'info');
  return true;
}
export function cancelBuild() {
  useGame.setState({ buildPlan: null });
}

/** Where a planned structure would be placed: ahead of the player, snapped to ground. */
export function ghostSpot(): { x: number; z: number; ok: boolean; reason: string } {
  const s = useGame.getState();
  const big = s.buildPlan === 'cabin';
  const dist = big ? 6.5 : 2.6;
  const x = P.x - Math.sin(P.yaw) * dist;
  const z = P.z - Math.cos(P.yaw) * dist;
  const fail = (reason: string) => ({ x, z, ok: false, reason });
  if (getHeight(x, z) < WATER_Y + 0.3 || onDock(x, z)) return fail('Too close to water');
  if (regionAt(x, z) === 'lake' && Math.hypot(x - LAKE.x, z - LAKE.z) < LAKE.r) return fail('On the lake');
  const inCabin = buildingAt(x, z);
  const indoors = ['chest', 'bench', 'cache'].includes(s.buildPlan ?? '');
  if (inCabin && !indoors) return fail('Not inside a building');
  const need = big ? 5.5 : inCabin ? 1.2 : 2;
  for (const st of s.structures) {
    const r = st.kind === 'cabin' && !(inCabin && indoors) ? 4.6 : st.kind === 'cabin' ? 0 : need;
    if (Math.hypot(st.x - x, st.z - z) < r) return fail('Too close to another camp item');
  }
  for (const [ox, oz] of big ? [[0, 0], [-3, -2.5], [3, -2.5], [-3, 2.5], [3, 2.5], [0, 2.5], [0, -2.5]] : [[0, 0]]) {
    const [wx, wz] = toWorld({ x, z, rot: P.yaw }, ox, oz);
    if (big && Math.abs(getHeight(wx, wz) - getHeight(x, z)) > 1.1) return fail('Ground is too steep here');
    for (const c of collidersNear(wx, wz)) if (Math.hypot(c.x - wx, c.z - wz) < c.r + (big ? 1.4 : 0.9)) return fail('Blocked by trees or rocks');
  }
  return { x, z, ok: true, reason: 'Good site' };
}

export function placeStructure(): boolean {
  const s = useGame.getState();
  const kind = s.buildPlan;
  if (!kind) return false;
  const def = STRUCTURES.find((d) => d.id === kind)!;
  const spot = ghostSpot();
  if (!spot.ok) { pushMessage(spot.reason + '.', 'warn'); return false; }
  if (!hasAll(def.needs)) { pushMessage('You lack materials now.', 'warn'); cancelBuild(); return false; }
  consumeAll(def.needs);
  const st: Structure = {
    id: s.nextId, kind, x: spot.x, z: spot.z, rot: P.yaw, built: s.day * 24 + s.hour,
  };
  const slots = STORE_SLOTS[kind];
  if (slots) st.cache = Array.from({ length: slots }, () => null);
  if (kind === 'rack') st.rack = [];
  if (def.build) st.need = Object.fromEntries(def.build);
  if (kind === 'snare') { st.set = true; st.readyAt = s.day * 24 + s.hour + 2 + rng01() * 4; }
  if (kind === 'fire') { st.lit = false; st.fuel = 0; }
  useGame.setState({ structures: [...s.structures, st], nextId: s.nextId + 1, buildPlan: null });
  addXp('woodworking', 2);
  useGame.setState((x) => ({ stats: { ...x.stats, crafts: x.stats.crafts + 1 } }));
  pushMessage(def.build ? `${def.name} foundation laid. Bring materials to the site to raise it.` : `Built a ${def.name}.`, 'good');
  audio.play('chop', spot.x, spot.z);
  if (kind === 'fire') addJournal('Fire ring built', 'A safe ring of stones now marks a camp. Light it with tinder and kindling.', 'survival');
  return true;
}

/** Carry whatever the site still needs from the pack into the cabin frame. */
export function deliverToSite(st: Structure) {
  if (!st.need) return;
  const need = { ...st.need };
  let moved = 0;
  for (const id of Object.keys(need)) {
    const n = Math.min(need[id], invCount(id));
    if (n <= 0) continue;
    invRemove(id, n); need[id] -= n; moved += n;
    if (need[id] <= 0) delete need[id];
  }
  const left = Object.entries(need).map(([id, q]) => `${q} ${ITEMS[id].name.toLowerCase()}`).join(', ');
  if (!moved) { pushMessage(`The site still needs: ${left}.`, 'info'); return; }
  const done = !left;
  useGame.setState((s) => ({ structures: s.structures.map((x) => (x.id === st.id ? { ...x, need: done ? undefined : need } : x)) }));
  audio.play('chop', st.x, st.z);
  addXp('woodworking', Math.ceil(moved / 2));
  if (done) {
    syncCabins();
    pushMessage('The last log drops into place. You have a home out here.', 'good');
    addJournal('The cabin is finished', 'Four walls, a roof, a door of my own. It will be here after I am gone.', 'survival');
    audio.play('chord');
  } else pushMessage(`Added to the cabin. Still needed: ${left}.`, 'good');
}
/** How much of a cabin is built, 0-1. */
export function cabinProgress(st: Structure): number {
  if (!st.need) return 1;
  const def = STRUCTURES.find((d) => d.id === 'cabin')!;
  const total = def.build!.reduce((a, [, q]) => a + q, 0);
  return 1 - Object.values(st.need).reduce((a, q) => a + q, 0) / total;
}
/** Rebuild the walkable floors and wall collision from finished cabins. */
export function syncCabins() {
  builtCabins.length = 0;
  for (const st of useGame.getState().structures) if (st.kind === 'cabin' && !st.need) builtCabins.push(makeBuilding(st.x, st.z, st.rot, CABIN.w, CABIN.d));
}

/** Hang raw meat, or take down what has finished drying. */
export function tendRack(st: Structure) {
  const rack = st.rack ?? [];
  const ready = rack.filter((r) => r.prog >= 1);
  const set = (r: { id: string; prog: number }[]) => useGame.setState((s) => ({ structures: s.structures.map((x) => (x.id === st.id ? { ...x, rack: r } : x)) }));
  if (ready.length) {
    const qty = ready.reduce((a, r) => a + (r.id === 'venison_raw' || r.id === 'pike_raw' ? 2 : 1), 0);
    set(rack.filter((r) => r.prog < 1));
    giveOrDrop('jerky', qty);
    pushMessage(`You take down ${qty} strips of dried meat.`, 'good');
    return;
  }
  let free = RACK_SLOTS - rack.length;
  const next = [...rack];
  for (const slot of useGame.getState().inv.filter((x) => x.id.endsWith('_raw'))) {
    const n = Math.min(free, slot.qty);
    if (n <= 0) continue;
    invRemove(slot.id, n); free -= n;
    for (let i = 0; i < n; i++) next.push({ id: slot.id, prog: 0 });
  }
  if (next.length > rack.length) { set(next); pushMessage('You hang the meat in strips. It will take most of a day.', 'info'); }
  else if (rack.length) pushMessage(`Drying: ${Math.round(Math.min(...rack.map((r) => r.prog)) * 100)}% done.`, 'info');
  else pushMessage('You have no raw meat to dry.', 'info');
}

export function checkSnare(st: Structure) {
  const s = useGame.getState();
  const now = s.day * 24 + s.hour;
  if ((st.readyAt ?? 0) > now) { pushMessage('Nothing in the snare yet.', 'info'); return; }
  const caught = rng01() < 0.6;
  useGame.setState({ structures: s.structures.map((x) => (x.id === st.id ? { ...x, readyAt: now + 5 + rng01() * 6 } : x)) });
  if (!caught) { pushMessage('The snare was sprung but empty. You reset it.', 'info'); return; }
  giveOrDrop('rabbit_raw', 1);
  addXp('hunting', 2);
  pushMessage('The snare has a rabbit. You reset the loop.', 'good');
}

export function nearestStructure(range: number, kinds?: string[]): Structure | null {
  let best: Structure | null = null, bestD = range;
  for (const st of useGame.getState().structures) {
    if (kinds && !kinds.includes(st.kind)) continue;
    const d = Math.hypot(st.x - P.x, st.z - P.z);
    if (d < bestD) { bestD = d; best = st; }
  }
  return best;
}

export function fireWarmthAt(x: number, z: number): number {
  let w = 0;
  for (const st of useGame.getState().structures) {
    if (st.kind !== 'fire' || !st.lit) continue;
    const d = Math.hypot(st.x - x, st.z - z);
    if (d < 6) w = Math.max(w, 7 * (1 - d / 6));
  }
  return w;
}
export function shelteredAt(x: number, z: number): boolean {
  return useGame.getState().structures.some((s) => s.kind === 'leanto' && Math.hypot(s.x - x, s.z - z) < 2.6) || !!buildingAt(x, z);
}

export function ignite(st: Structure) {
  if (st.lit) return;
  const s = useGame.getState();
  const tinder = ['tinder', 'pinecone', 'dry_grass'].find((t) => invCount(t) > 0);
  if (!tinder) { pushMessage('You need tinder to catch a spark.', 'warn'); return; }
  if (invCount('stick') < 2) { pushMessage('You need two dry sticks for kindling.', 'warn'); return; }
  const matchesOk = invCount('matches') > 0;
  const striker = invCount('striker') > 0;
  if (!matchesOk && !striker) { pushMessage('You need matches or flint and steel.', 'warn'); return; }
  const lvl = skillLvl('firecraft');
  const base = matchesOk ? 0.78 : 0.38;
  const rain = s.env.rain > 0.3 && !s.env.sheltered && !nearShelterOf(st) ? 0.3 : 0;
  let chance = base + lvl * 0.05 - (s.vitals.wetness / 100) * 0.35 - s.env.wind * 0.15 - rain;
  chance = Math.max(0.05, Math.min(0.97, chance));
  invRemove(tinder, 1);
  invRemove('stick', 2);
  if (matchesOk) invRemove('matches', 1);
  if (rng01() < chance) {
    const structs = s.structures.map((x) => (x.id === st.id ? { ...x, lit: true, fuel: Math.max(x.fuel ?? 0, 0.75) } : x));
    useGame.setState({ structures: structs });
    addXp('firecraft', 5);
    pushMessage('The fire catches. Warmth spreads across the stones.', 'good');
    audio.play('fire', st.x, st.z);
    if (!s.journal.some((j) => j.title === 'First fire')) addJournal('First fire', 'Fire lit at camp. The sound of crackling makes the silence bearable.', 'survival');
  } else {
    addXp('firecraft', 1);
    pushMessage('The spark dies in the tinder. Try again.', 'warn');
  }
}
function nearShelterOf(st: Structure) {
  return useGame.getState().structures.some((s) => s.kind === 'leanto' && Math.hypot(s.x - st.x, s.z - st.z) < 4);
}

/** What E does at a lit fire: cook first if there is anything to cook, otherwise feed it. */
export function fireAction(st: Structure): 'light' | 'cook' | 'feed' | 'warm' {
  if (!st.lit) return 'light';
  if (useGame.getState().inv.some((x) => x.id.endsWith('_raw') || x.id === 'bottle_full')) return 'cook';
  return invCount('firewood') > 0 && (st.fuel ?? 0) <= 7 ? 'feed' : 'warm';
}
export function tendFire(st: Structure) {
  const a = fireAction(st);
  if (a === 'light') ignite(st);
  else if (a === 'cook') cookNearby(st);
  else if (a === 'feed') feedFire(st);
  else pushMessage(`The fire has about ${(st.fuel ?? 0).toFixed(1)} hours of fuel.`, 'info');
}

export function feedFire(st: Structure) {
  if (!st.lit || !invRemove('firewood', 1)) return;
  useGame.setState((s) => ({ structures: s.structures.map((x) => (x.id === st.id ? { ...x, fuel: Math.min(8.5, (x.fuel ?? 0) + 1.5) } : x)) }));
  pushMessage('You add firewood to the fire.', 'info');
  audio.play('fire', st.x, st.z);
}

export function cookNearby(st: Structure) {
  if (!st.lit) return;
  let cooked = 0;
  // One cut of each kind at a time keeps the other raw meat free for the drying rack.
  for (const slot of useGame.getState().inv) {
    const out = slot.id.endsWith('_raw') ? slot.id.replace(/_raw$/, '') : null;
    if (!out || !ITEMS[out] || !invRemove(slot.id, 1)) continue;
    giveOrDrop(out, 1, Math.max(60, slot.fresh ?? 100));
    cooked += 1;
  }
  if (cooked) { addXp('firecraft', cooked); pushMessage(cooked > 1 ? `You cook ${cooked} pieces over the coals.` : 'You cook the meat over the coals.', 'good'); }
  if (invCount('bottle_full') > 0) {
    invRemove('bottle_full', 1);
    giveOrDrop('bottle_clean', 1);
    cooked += 1;
    pushMessage('You boil the water. It is safe to drink now.', 'good');
  }
  if (cooked) audio.play('fire', st.x, st.z);
  else pushMessage('Nothing to cook here.', 'info');
}

// ----- Eating and medicine -----
export function eat(id: string) {
  const def = ITEMS[id];
  if (!def?.food || invCount(id) < 1) return;
  const s = useGame.getState();
  if (id === 'amanita' && s.identified.includes(id)) { pushMessage('You will not eat a mushroom you know is poison.', 'warn'); return; }
  const fresh = s.inv.find((x) => x.id === id)?.fresh ?? 100;
  invRemove(id, 1);
  const v: Vitals = { ...s.vitals };
  const f = def.food;
  v.fullness = Math.min(100, v.fullness + f.fullness * (fresh < 30 ? 0.6 : 1));
  v.hydration = Math.max(0, Math.min(100, v.hydration + f.hydration));
  const raw = id.endsWith('_raw');
  const risk = f.illness + (fresh < 30 ? 0.45 : 0);
  if (id === 'amanita') {
    v.illness = Math.min(100, v.illness + 70);
    v.stress = Math.min(100, v.stress + 12);
    pushMessage('That was a mistake. Nausea hits hard and fast.', 'bad');
    identify(id);
    addJournal('Poisoned', 'The pale mushroom was poison. White gills, a cup at the base. Yarrow eases the cramps. I will not make that mistake twice.', 'survival');
  } else if (Math.random() < risk) {
    v.illness = Math.min(100, v.illness + 28);
    pushMessage(fresh < 30 ? 'The spoiled food turns your stomach.' : raw ? 'Raw meat upsets your stomach.' : 'That did not sit well.', 'bad');
  } else {
    if (f.cooked) v.stress = Math.max(0, v.stress - (id === 'stew' ? 12 : 4));
    if (id === 'stew') v.core = Math.min(37.2, v.core + 0.4);
    pushMessage(`You eat the ${itemLabel(id).toLowerCase()}.${f.cooked && id !== 'jerky' ? ' Good and warm.' : ''}`, 'good');
  }
  if (id === 'chanterelle' && !s.identified.includes(id)) identify(id);
  useGame.setState({ vitals: v });
  audio.play('eat');
}
export function itemLabel(id: string) {
  return itemName(id, useGame.getState().identified.includes(id));
}

export function drink(id: 'bottle_full' | 'bottle_clean' | 'stream') {
  const s = useGame.getState();
  const v: Vitals = { ...s.vitals };
  audio.play('drink');
  if (id === 'stream') {
    v.hydration = Math.min(100, v.hydration + 22);
    if (Math.random() < 0.25) { v.illness = Math.min(100, v.illness + 26); pushMessage('Untreated stream water. Your stomach cramps later.', 'bad'); }
    else pushMessage('You drink from the stream.', 'info');
    useGame.setState({ vitals: v });
    return;
  }
  if (invCount(id) < 1) return;
  invRemove(id, 1);
  giveOrDrop('bottle_empty', 1);
  v.hydration = Math.min(100, v.hydration + 35);
  if (id === 'bottle_full' && Math.random() < 0.3) {
    v.illness = Math.min(100, v.illness + 24);
    pushMessage('Untreated water. Your gut will not thank you.', 'bad');
  } else pushMessage('That water is refreshing.', 'good');
  useGame.setState({ vitals: v });
}

export function fillBottle(dirty: boolean) {
  if (invCount('bottle_empty') < 1) return;
  if (dirty && !nearWater(P.x, P.z, 2.6)) { pushMessage('Stand at the water’s edge to fill it.', 'warn'); return; }
  invRemove('bottle_empty', 1);
  audio.play('drink');
  invAdd(dirty ? 'bottle_full' : 'bottle_clean', 1);
  pushMessage(dirty ? 'You fill the bottle. Boil it over a fire before drinking.' : 'You fill the bottle from the spring.', dirty ? 'warn' : 'good');
}

export function applyMedicine(id: string) {
  const def = ITEMS[id];
  if (!def || invCount(id) < 1) return;
  const s = useGame.getState();
  const v: Vitals = { ...s.vitals };
  let used = false;
  if (def.bleedStop) {
    if (v.bleeding > 0) {
      v.bleeding = Math.max(0, v.bleeding - def.bleedStop);
      used = true;
      pushMessage(v.bleeding > 0 ? 'Bleeding slowed.' : 'Bleeding stopped.', 'good');
    } else if (id === 'bandage' && v.sprain > 0) {
      v.sprain = Math.max(0, v.sprain - 1);
      used = true;
      pushMessage('You strap the ankle. It takes weight a little better.', 'good');
    } else pushMessage('You have no wound that needs it.', 'info');
  }
  if (def.illnessCure && v.illness <= 0) pushMessage('You are not ill. Save it.', 'info');
  else if (def.illnessCure) {
    v.illness = Math.max(0, v.illness - def.illnessCure);
    used = true;
    pushMessage('The herb eases the fever and cramps.', 'good');
  }
  if (used) { invRemove(id, 1); useGame.setState({ vitals: v }); audio.play('rustle'); }
}

export function identify(id: string) {
  const s = useGame.getState();
  if (!s.identified.includes(id)) useGame.setState({ identified: [...s.identified, id] });
}

// ----- Gathering -----
const PICK_MAP: Record<string, { item: string; qty: [number, number] }> = {
  blueberry_bush: { item: 'blueberry', qty: [3, 6] },
  chanterelle: { item: 'chanterelle', qty: [1, 2] },
  amanita: { item: 'amanita', qty: [1, 1] },
  plantain: { item: 'plantain', qty: [1, 2] },
  yarrow: { item: 'yarrow', qty: [1, 2] },
  fiber: { item: 'fiber', qty: [2, 4] },
  dry_grass: { item: 'dry_grass', qty: [2, 4] },
  pinecone: { item: 'pinecone', qty: [1, 2] },
  stick: { item: 'stick', qty: [1, 3] },
  stone: { item: 'stone', qty: [1, 1] },
  flint: { item: 'flint', qty: [1, 1] },
  hazelnut: { item: 'hazelnut', qty: [2, 5] },
  grub: { item: 'grub', qty: [1, 3] },
  matches: { item: 'matches', qty: [4, 8] },
  rope: { item: 'rope', qty: [1, 1] },
};
export function pickupLabel(type: string): string {
  const m = PICK_MAP[type];
  return ITEMS[m ? m.item : type]?.name ?? type.replace(/_/g, ' ');
}

export function gatherPickup(p: Pickup) {
  const s = useGame.getState();
  const mapped = PICK_MAP[p.type];
  const item = mapped ? mapped.item : p.type;
  const qty = mapped ? mapped.qty[0] + Math.floor(rng01() * (mapped.qty[1] - mapped.qty[0] + 1)) : 1;
  if (!ITEMS[item]) return;
  const isMushroom = item === 'chanterelle' || item === 'amanita';
  if (isMushroom && skillLvl('knowledge') < 1) pushMessage('You are unsure what this mushroom is.', 'warn');
  const added = invAdd(item, qty);
  if (added <= 0) return;
  audio.play('rustle');
  const gathered = { ...s.gathered, [p.id]: s.day * 24 + s.hour };
  useGame.setState({ gathered });
  const isBush = p.type === 'blueberry_bush';
  if (isBush) pushMessage(`Picked ${added} wild blueberries.`, 'good');
  else pushMessage(`Picked up ${added > 1 ? `${added}× ` : ''}${itemLabel(item)}.`, 'info');
  if (item === 'ranger_notes_2') { identify('amanita'); identify('chanterelle'); addXp('knowledge', 16); pushMessage('The field sketches show which mushrooms are safe.', 'good'); }
  if (isMushroom && skillLvl('knowledge') >= 1) {
    if (item === 'chanterelle' || skillLvl('knowledge') >= 3) identify(item);
  }
  if (['yarrow', 'plantain', 'blueberry', 'hazelnut'].includes(item)) addXp('knowledge', 1);
  if (['yarrow', 'plantain'].includes(item) && !s.journal.some((j) => j.title === ITEMS[item].name)) addJournal(ITEMS[item].name, ITEMS[item].desc, 'survival');
  if (item === 'firewood') addXp('woodworking', 1);
  if (ITEMS[item].cat === 'clue') {
    if (!s.clues.includes(item)) {
      useGame.setState((x) => ({ clues: [...x.clues, item] }));
      addJournal(ITEMS[item].name, ITEMS[item].desc, 'clue');
      pushMessage('This might explain what happened to the group.', 'good');
    }
  }
}

export const BUSH_REGROW_H = 24;
export function gatherBush(p: Pickup) {
  const s = useGame.getState();
  const t = s.gathered[p.id];
  if (t !== undefined && s.day * 24 + s.hour - t < BUSH_REGROW_H) return;
  gatherPickup(p);
}

/** Trees currently toppling, for the renderer. */
export const falling: { tree: Tree; t: number; dir: number }[] = [];
const chopProgress = new Map<string, number>();

export function treeChop(tree: Tree): boolean {
  const s = useGame.getState();
  if (s.held !== 'hatchet' || invCount('hatchet') < 1 || P.swing > 0.15 || felledTrees.has(tree.id)) return false;
  P.swing = 1;
  const progress = (chopProgress.get(tree.id) ?? 0) + 1;
  const need = Math.max(3, Math.round(6 * Math.min(1.3, tree.s)) - Math.floor(skillLvl('woodworking') / 2));
  audio.play('chop', tree.x, tree.z);
  useGame.setState((x) => ({ vitals: { ...x.vitals, energy: Math.max(0, x.vitals.energy - 0.35), stamina: Math.max(0, x.vitals.stamina - 6) } }));
  if (progress < need) {
    chopProgress.set(tree.id, progress);
    damageHeld(1);
    return true;
  }
  chopProgress.delete(tree.id);
  felledTrees.add(tree.id);
  // It falls away from the axe.
  const dir = Math.atan2(tree.x - P.x, tree.z - P.z);
  falling.push({ tree, t: 0, dir });
  useGame.setState((x) => ({ felled: { ...x.felled, [tree.id]: 1 } }));
  const fx = tree.x + Math.sin(dir) * 1.6, fz = tree.z + Math.cos(dir) * 1.6;
  dropAt('firewood', tree.kind === 3 ? 4 : 3, fx, fz);
  if (tree.kind !== 4) dropAt('log', tree.s > 1.1 ? 3 : 2, fx + Math.sin(dir) * 1.8, fz + Math.cos(dir) * 1.8);
  addXp('woodworking', 4);
  pushMessage('Timber! Logs and firewood lie where it fell.', 'good');
  audio.play('timber', tree.x, tree.z);
  damageHeld(2);
  return true;
}

function damageHeld(n: number) {
  const s = useGame.getState();
  if (!s.held) return;
  const def = ITEMS[s.held];
  if (!def?.durability) return;
  const wl = 1 + skillLvl('woodworking') * 0.1;
  const dur = (s.durability[s.held] ?? def.durability) - n / wl;
  if (dur <= 0) {
    invRemove(s.held, 1);
    pushMessage(`Your ${def.name.toLowerCase()} broke.`, 'bad');
    useGame.setState({ held: null });
    return;
  }
  useGame.setState({ durability: { ...s.durability, [s.held]: dur } });
}

export function meleeAttack(): boolean {
  const s = useGame.getState();
  const held = s.held;
  if (!held || invCount(held) < 1 || P.swing > 0.15) return false;
  const reach: Record<string, [number, number]> = { spear: [2.8, 34], knife: [1.7, 12], hatchet: [1.9, 20] };
  const r = reach[held];
  if (!r) return false;
  P.swing = 1;
  audio.play('whoosh');
  const a = animalInFront(P.x, P.z, P.yaw, r[0], 0.6);
  if (!a) return false;
  strikeAnimal(a, r[1]);
  damageHeld(1);
  return true;
}

function launch(item: 'arrow' | 'spear', speed: number, power: number) {
  const cp = Math.cos(P.pitch), spread = 0.012 * (1 - skillLvl('hunting') * 0.07) * (P.moving > 0.1 ? 2.5 : 1);
  const yaw = P.yaw + (rng01() - 0.5) * spread, pitch = P.pitch + (rng01() - 0.5) * spread;
  const dx = -Math.sin(yaw) * cp, dy = Math.sin(pitch), dz = -Math.cos(yaw) * cp;
  projectiles.push({ item, x: P.x + dx * 0.5, y: P.y - 0.06 + dy * 0.5, z: P.z + dz * 0.5, vx: dx * speed, vy: dy * speed, vz: dz * speed, power, life: 6 });
}
export function throwSpear(): boolean {
  const s = useGame.getState();
  if (s.held !== 'spear' || P.swing > 0.15 || !invRemove('spear', 1)) return false;
  P.swing = 1;
  launch('spear', 19, 46);
  audio.play('whoosh');
  if (invCount('spear') < 1) useGame.setState({ held: null });
  return true;
}
export function startDraw(): boolean {
  if (useGame.getState().held !== 'bow') return false;
  if (invCount('arrow') < 1) { pushMessage('You have no arrows.', 'warn'); return false; }
  P.drawing = true; P.draw = 0;
  audio.play('draw');
  return true;
}
export function releaseDraw(): boolean {
  const d = P.draw;
  P.drawing = false; P.draw = 0;
  if (d < 0.25 || useGame.getState().held !== 'bow' || !invRemove('arrow', 1)) return false;
  launch('arrow', 16 + d * 30, 14 + d * 26);
  audio.play('loose');
  damageHeld(1);
  return true;
}

export function strikeAnimal(a: Animal, basePower: number, pierce = false) {
  if (a.state === 'dead') return;
  const def = SPECIES[a.sp];
  const unaware = a.state === 'idle' || a.state === 'graze' || a.state === 'walk' || a.state === 'rest';
  a.hp -= basePower * (1 + skillLvl('hunting') * 0.08) * (unaware ? 1.5 : 1);
  audio.play('impact', a.x, a.z);
  if (a.hp <= 0) { slay(a); return; }
  if (pierce) a.bleed = Math.min(6, a.bleed + 2);
  if (def.predator) {
    a.provoked = 12; a.calm = 0; a.timer = 8; a.state = 'charge';
    pushMessage('You hit it. It comes for you!', 'warn');
  } else {
    a.state = 'alert'; a.timer = 0;
    pushMessage(pierce ? 'Hit. It bolts, bleeding. Follow the blood.' : 'You hit the animal. It bolts.', 'warn');
  }
}
/** Turn a dying animal into a carcass the player can butcher. */
export function slay(a: Animal) {
  const def = SPECIES[a.sp];
  killAnimal(a);
  useGame.setState((s) => ({
    carcasses: [...s.carcasses, { id: s.nextId, sp: a.sp, x: a.x, z: a.z, t: s.day * 24 + s.hour, meat: def.meat, meatQty: def.meatQty, hide: def.hide }],
    nextId: s.nextId + 1,
    stats: { ...s.stats, kills: s.stats.kills + 1 },
    vitals: { ...s.vitals, stress: Math.max(0, s.vitals.stress - 4) },
  }));
  addXp('hunting', def.predator || a.sp === 'elk' ? 8 : 5);
  pushMessage(`${def.name} down. Butcher it before the meat spoils.`, 'good');
}

/** Kneel and study a track: species, direction and age. */
export function readTrack(t: Track) {
  const lvl = skillLvl('tracking');
  const age = (TRACK_LIFE - t.life) / 50; // game hours
  const deg = (((Math.atan2(Math.sin(t.hd), -Math.cos(t.hd)) * 180) / Math.PI) + 360) % 360;
  const dir = ['north', 'north-east', 'east', 'south-east', 'south', 'south-west', 'west', 'north-west'][Math.round(deg / 45) % 8];
  const when = lvl < 1 ? '' : age < 1 ? ', less than an hour old' : `, about ${Math.round(age)} hours old`;
  pushMessage(`${t.blood ? 'Blood and ' : ''}${SPECIES[t.sp].name} tracks heading ${dir}${when}.`, 'info');
  if (!t.read) { t.read = true; addXp('tracking', 2); }
}
export function nearestTrack(range: number): Track | null {
  let best: Track | null = null, bd = range;
  for (const t of tracks) {
    const d = Math.hypot(t.x - P.x, t.z - P.z);
    if (!t.read && d < bd) { bd = d; best = t; }
  }
  return best;
}

export function butcher(id: number) {
  const s = useGame.getState();
  const c = s.carcasses.find((x) => x.id === id);
  if (!c) return;
  if (!(s.held === 'knife' || invCount('knife') > 0)) { pushMessage('You need a knife to butcher.', 'warn'); return; }
  const mult = 1 + skillLvl('hunting') * 0.05;
  const age = s.day * 24 + s.hour - c.t;
  const fresh = Math.max(0, 100 - age * 9);
  const qty = Math.max(1, Math.round(c.meatQty * mult));
  useGame.setState((x) => ({ carcasses: x.carcasses.filter((k) => k.id !== id) }));
  giveOrDrop(c.meat, qty, fresh);
  if (c.hide > 0) giveOrDrop('hide', c.hide);
  addXp('hunting', 3);
  pushMessage(`You butcher the carcass: ${qty} meat${c.hide ? ` and ${c.hide} hide` : ''}.${fresh < 30 ? ' Much of it has turned.' : ''}`, 'good');
  useGame.setState((x) => ({ vitals: { ...x.vitals, stress: Math.max(0, x.vitals.stress - 3) } }));
  audio.play('impact', c.x, c.z);
}

// ----- Fishing -----
export function castLine(): boolean {
  const s = useGame.getState();
  if (s.held !== 'fishing_rod' || invCount('fishing_rod') < 1) { pushMessage('Hold a fishing rod to fish.', 'warn'); return false; }
  const bait = invCount('grub') > 0;
  if (bait) invRemove('grub', 1);
  const lvl = skillLvl('fishing');
  const wait = (5 + rng01() * 10) * (bait ? 0.75 : 1) * (1 - lvl * 0.04);
  const reach = 7;
  P.swing = 1;
  useGame.setState({ fishing: { state: 'wait', t: Math.max(3, wait), bait, lengthT: 0, x: P.x - Math.sin(P.yaw) * reach, z: P.z - Math.cos(P.yaw) * reach } });
  audio.play('cast', P.x, P.z);
  pushMessage(bait ? 'You cast the line with bait.' : 'You cast the line. Wait for a bite.', 'info');
  return true;
}

export function reelFishing(kind: 'fish' | 'bite') {
  const s = useGame.getState();
  if (s.fishing.state === 'idle') return;
  if (s.fishing.state === 'wait') {
    useGame.setState({ fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 } });
    pushMessage('You reel in, nothing on the line.', 'info');
    audio.play('reel', P.x, P.z);
    return;
  }
  // bite
  if (kind === 'bite') {
    useGame.setState({ fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 } });
    const region = regionAt(P.x, P.z);
    const hour = s.hour;
    const bait = s.fishing.bait;
    const fishRoll = rng01();
    let fish = 'perch_raw';
    if (region === 'lake' || region === 'riverlands') {
      if (fishRoll < 0.4) fish = 'perch_raw';
      else if (fishRoll < 0.8) fish = 'trout_raw';
      else fish = 'pike_raw';
    }
    if (region === 'riverlands' && fishRoll < 0.6) fish = 'trout_raw';
    if (hour < 6 || hour > 19) fish = fishRoll < 0.5 ? 'perch_raw' : fish;
    const ok = rng01() < (bait ? 0.82 : 0.66) + skillLvl('fishing') * 0.02;
    damageHeld(1);
    if (ok) {
      giveOrDrop(fish, 1, 100);
      addXp('fishing', 5);
      useGame.setState((x) => ({ stats: { ...x.stats, catches: x.stats.catches + 1 } }));
      pushMessage(`Caught a ${ITEMS[fish].name.replace(' (raw)', '').replace('Raw ', '')}!`, 'good');
      if (!s.journal.some((j) => j.title === 'Caught a fish')) addJournal('Caught a fish', `A ${ITEMS[fish].name.toLowerCase().replace('raw ', '')} from ${region === 'lake' ? 'the Great Lake' : 'the river'}. Fishing keeps the camp fed.`, 'survival');
    } else {
      pushMessage('The fish got away. The hook came back empty.', 'warn');
      addXp('fishing', 1);
    }
    audio.play('splash', P.x, P.z);
    return;
  }
  useGame.setState({ fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 } });
  pushMessage('The fish let go.', 'warn');
}

// ----- Interaction helpers used by sim -----
export function discoverNearby(x: number, z: number): boolean {
  const poi = discoverPoi(x, z);
  if (!poi) return false;
  const s = useGame.getState();
  if (s.discovered.includes(poi.id)) return false;
  useGame.setState({ discovered: [...s.discovered, poi.id] });
  addJournal(poi.name, poi.note ?? '', 'discovery');
  pushMessage(`Discovered: ${poi.name}`, 'good');
  addXp('navigation', 3);
  return true;
}

export function placeMarker(label: string, x = P.x, z = P.z) {
  const s = useGame.getState();
  useGame.setState({ markers: [...s.markers, { id: s.nextId, x, z, label }], nextId: s.nextId + 1 });
  pushMessage(`Marker placed: ${label}`, 'info');
}

export function addNote(title: string, text: string) {
  addJournal(title, text, 'note');
}

/** Quick key: treat the most urgent problem with whatever is in the pack. */
export function quickTreat() {
  const v = useGame.getState().vitals;
  if (v.bleeding > 0) {
    const m = ['bandage', 'plantain'].find((x) => invCount(x) > 0);
    if (m) applyMedicine(m); else pushMessage('Nothing to stop the bleeding. Plantain leaves would help.', 'warn');
  } else if (v.illness > 0 && invCount('yarrow')) applyMedicine('yarrow');
  else if (v.sprain > 0 && invCount('bandage')) applyMedicine('bandage');
  else pushMessage(v.illness > 10 ? 'You need yarrow for the fever.' : 'You have no wound that needs treating.', 'info');
}
export function quickDrink() {
  if (invCount('bottle_clean')) drink('bottle_clean');
  else if (invCount('bottle_full')) drink('bottle_full');
  else pushMessage('Your bottle is empty.', 'warn');
}

/** The ranger station radio: the one way out, if the player ever wants it. */
export function operateRadio() {
  const s = useGame.getState();
  const missing = [['battery', 'a charged battery'], ['fuse', 'a fuse']].filter(([id]) => invCount(id) < 1).map(([, n]) => n);
  if (missing.length) { pushMessage(`The radio is dead. It needs ${missing.join(' and ')}.`, 'warn'); return; }
  if (!s.journal.some((j) => j.title === 'The radio works')) addJournal('The radio works', 'Static, then a voice. They made it out. All five. They have been asking about me every day.', 'story');
  document.exitPointerLock?.();
  useGame.setState({ screen: 'ending' });
  audio.play('chord');
}

// ----- Save / load -----
export const SAVE_KEYS = ['auto', 'slot1', 'slot2', 'slot3'];

export function snapshot(): Record<string, unknown> {
  const s = useGame.getState();
  return {
    seed: s.seed, day: s.day, hour: s.hour, playSec: s.playSec,
    weather: s.weather, vitals: s.vitals, inv: s.inv, equip: s.equip, held: s.held,
    skills: s.skills, structures: s.structures, nextId: s.nextId, felled: Object.keys(s.felled),
    gathered: s.gathered, identified: s.identified, discovered: s.discovered, explored: s.explored,
    markers: s.markers, journal: s.journal, clues: s.clues, carcasses: s.carcasses,
    flashlight: s.flashlight, flashBattery: s.flashBattery, stats: s.stats, introSeen: s.introSeen,
    durability: s.durability, drops: s.drops, tipsDone: s.tipsDone, rescued: s.rescued,
    pos: { x: P.x, y: P.y, z: P.z, yaw: P.yaw, pitch: P.pitch },
    savedAt: Date.now(), format: SAVE_FORMAT,
  };
}

export async function saveTo(key: string, label?: string) {
  const s = useGame.getState();
  const text = label ?? `Day ${s.day}, ${timeStr(s.hour)} — ${REGION_LABEL(P.x, P.z)}`;
  try {
    await writeSave(key, text, snapshot());
    useGame.setState({ lastAutosave: performance.now(), saveNote: `Saved to ${key === 'auto' ? 'autosave' : key}` });
    if (key !== 'auto') pushMessage('Game saved.', 'good');
    return true;
  } catch (e) {
    pushMessage(`Save failed: ${(e as Error).message}`, 'bad');
    return false;
  }
}
function REGION_LABEL(x: number, z: number) {
  const names: Record<string, string> = { evergreen: 'Evergreen Forest', lake: 'Great Lake', riverlands: 'Riverlands', highlands: 'Highlands', forgotten: 'Forgotten Territory', deep: 'Deep Wilderness' };
  return names[regionAt(x, z)];
}

export function restoreFrom(snap: Record<string, unknown>): boolean {
  try {
    const n = (v: unknown, d: number) => (typeof v === 'number' && isFinite(v) ? v : d);
    const arr = <T,>(v: unknown, d: T[]): T[] => (Array.isArray(v) ? (v as T[]) : d);
    const obj = <T,>(v: unknown, d: T): T => (v && typeof v === 'object' && !Array.isArray(v) ? (v as T) : d);
    const pos = obj(snap.pos, { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 } as Record<string, number>);
    const inv = arr<Slot>(snap.inv, []).filter((x) => x && ITEMS[x.id]);
    const vitals = { ...DEFAULT_VITALS, ...obj<Partial<Vitals>>(snap.vitals, {}) };
    resetAnimals();
    felledTrees.clear();
    for (const k of arr<string>(snap.felled, [])) felledTrees.add(k);
    useGame.setState({
      ...INITIAL,
      settings: useGame.getState().settings,
      durability: obj<Record<string, number>>(snap.durability, {}),
      openCache: null,
      screen: 'playing',
      inGame: true,
      seed: n(snap.seed, INITIAL.seed),
      day: n(snap.day, 1),
      hour: n(snap.hour, 7.5),
      playSec: n(snap.playSec, 0),
      weather: { ...INITIAL.weather, ...obj(snap.weather, {}) } as typeof INITIAL.weather,
      vitals,
      inv,
      equip: obj<Equipment>(snap.equip, {}),
      held: typeof snap.held === 'string' ? snap.held : null,
      skills: { ...INITIAL.skills, ...obj<Record<SkillId, number>>(snap.skills, {} as Record<SkillId, number>) },
      structures: arr<Structure>(snap.structures, []),
      nextId: n(snap.nextId, 1000),
      felled: Object.fromEntries(arr<string>(snap.felled, []).map((k) => [k, 1])),
      gathered: obj<Record<string, number>>(snap.gathered, {}),
      identified: arr<string>(snap.identified, []),
      discovered: arr<string>(snap.discovered, []),
      explored: arr<string>(snap.explored, []),
      markers: arr(snap.markers, []),
      journal: arr(snap.journal, []),
      clues: arr<string>(snap.clues, []),
      carcasses: arr(snap.carcasses, []),
      drops: arr<Drop>(snap.drops, []).filter((d) => d && ITEMS[d.item]),
      tipsDone: arr<string>(snap.tipsDone, []),
      rescued: !!snap.rescued,
      flashlight: !!snap.flashlight,
      flashBattery: n(snap.flashBattery, 0),
      stats: { ...INITIAL.stats, ...obj(snap.stats, {}) },
      introSeen: true,
      dead: false,
      deathCause: '',
      buildPlan: null,
      fishing: { state: 'idle', t: 0, bait: false, lengthT: 0 },
      prompt: null,
      msgs: [],
    } as never);
    const id = useGame.getState().journal.reduce((m, j) => Math.max(m, j.id), 0);
    journalSeqFromSave(id);
    projectiles.length = 0; falling.length = 0; chopProgress.clear();
    syncCabins();
    resetPlayer(n(pos.x, 0), n(pos.z, 0), n(pos.yaw, 0));
    P.y = n(pos.y, P.y);
    P.pitch = n(pos.pitch, 0);
    return true;
  } catch {
    return false;
  }
}

export async function loadFrom(key: string): Promise<{ ok: boolean; error?: string }> {
  const r = await readSave(key);
  if (!r.ok) return { ok: false, error: r.error };
  const good = restoreFrom(r.snapshot);
  if (!good) return { ok: false, error: 'The save contents were incomplete.' };
  return { ok: true };
}

// ----- New game and flow -----
export function startNewGame() {
  resetAnimals();
  felledTrees.clear();
  chopProgress.clear(); projectiles.length = 0; falling.length = 0; builtCabins.length = 0;
  const inv: Slot[] = [];
  for (const [id, qty] of STARTING_INVENTORY) {
    const def = ITEMS[id];
    inv.push({ id, qty: Math.min(qty, def.stack), fresh: def.fresh ? 100 : undefined });
  }
  const spawn = { x: -18, z: -10 };
  resetPlayer(spawn.x, spawn.z, 0.5);
  useGame.setState({
    ...INITIAL,
    settings: useGame.getState().settings,
    screen: 'intro',
    inGame: true,
    inv,
    equip: { ...STARTING_EQUIPMENT },
    held: 'knife',
    // The slide left its mark: a cut that needs a bandage and a rattled mind.
    vitals: { ...DEFAULT_VITALS, health: 82, bleeding: 0.9, stress: 26, energy: 84 },
    introSeen: false,
    dead: false,
    structures: [],
    nextId: 1,
    journal: [],
    msgs: [],
    pos: { x: spawn.x, z: spawn.z, yaw: 0.5, region: 'evergreen', chunk: chunkOf(spawn.x, spawn.z) },
  } as never);
  journalSeqFromSave(0);
  addJournal('Day 1 — The slide', 'The ridge gave way under the traverse. The rope snapped, and when the dust settled the group was gone. My arm is cut and still bleeding. I have my pack, a bottle, and the compass. The others are somewhere up or down this valley. The plan was to meet at the lake. I will start there.', 'story');
  addJournal('Survival first', 'Water, warmth, shelter, then food. In that order, no matter how the day is going.', 'survival');
}

