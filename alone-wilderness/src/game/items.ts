// Item, recipe, structure and skill definitions. All gameplay numbers live here or in survival.ts.

export type Category = 'material' | 'food' | 'medicine' | 'tool' | 'clothing' | 'container' | 'clue' | 'misc';
export type Slotname = 'head' | 'body' | 'legs' | 'feet' | 'outer';

export interface FoodProps {
  fullness: number;     // calories expressed as fullness points
  hydration: number;
  spoil: number;        // freshness lost per game hour
  illness: number;      // chance (0-1) of causing illness when eaten
  cooked?: boolean;
  poison?: number;      // illness intensity if eaten (poisonous mushrooms)
}
export interface ItemDef {
  id: string;
  name: string;
  cat: Category;
  kg: number;
  stack: number;
  desc: string;
  food?: FoodProps;
  equip?: Slotname;
  insulation?: number;
  waterproof?: number;
  bleedStop?: number;    // levels of bleeding stopped when applied
  illnessCure?: number;  // points of illness removed
  tool?: { power: number; kind: 'blade' | 'axe' | 'spear' | 'bow' | 'rod' | 'striker' | 'sleep' };
  durability?: number;
  fresh?: boolean;       // carries a freshness meter
}

const F = (fullness: number, hydration: number, spoil: number, illness: number, cooked = false, poison = 0): FoodProps =>
  ({ fullness, hydration, spoil, illness, cooked, poison });

export const ITEMS: Record<string, ItemDef> = {};
function def(d: ItemDef) { ITEMS[d.id] = d; }

// Materials
def({ id: 'stick', name: 'Dry Stick', cat: 'material', kg: 0.1, stack: 50, desc: 'Fallen dead branch. Kindling and shelter frames.' });
def({ id: 'stone', name: 'River Stone', cat: 'material', kg: 0.4, stack: 20, desc: 'Fist-sized stone. Can be knapped or used for fire rings.' });
def({ id: 'flint', name: 'Flint Nodule', cat: 'material', kg: 0.05, stack: 20, desc: 'Sharp-edged flint. Strikes sparks against steel or a knife edge.' });
def({ id: 'fiber', name: 'Plant Fiber', cat: 'material', kg: 0.01, stack: 40, desc: 'Stripped reed and nettle fiber. Twists into cordage.' });
def({ id: 'cordage', name: 'Cordage', cat: 'material', kg: 0.05, stack: 40, desc: 'Twisted plant cordage. Lashes frames and rigs.' });
def({ id: 'pinecone', name: 'Pinecone', cat: 'material', kg: 0.05, stack: 30, desc: 'Resinous cone. Holds a spark well as tinder.' });
def({ id: 'dry_grass', name: 'Dry Grass', cat: 'material', kg: 0.03, stack: 40, desc: 'Sun-bleached grass. Burns fast.' });
def({ id: 'tinder', name: 'Tinder Bundle', cat: 'material', kg: 0.03, stack: 40, desc: 'Shredded bark and dry grass, ready to catch a spark.' });
def({ id: 'firewood', name: 'Firewood', cat: 'material', kg: 1.2, stack: 10, desc: 'Split dry wood. Burns for about an hour and a half.' });
def({ id: 'log', name: 'Cut Log', cat: 'material', kg: 3, stack: 4, desc: 'A limbed section of trunk. The bones of a real shelter.' });
def({ id: 'plank', name: 'Split Plank', cat: 'material', kg: 0.8, stack: 12, desc: 'Log split and smoothed at a workbench.' });
def({ id: 'arrow', name: 'Arrow', cat: 'material', kg: 0.04, stack: 24, desc: 'Flint-tipped. Can often be recovered after a shot.' });
def({ id: 'fuse', name: 'Glass Fuse', cat: 'material', kg: 0.01, stack: 2, desc: 'Ten-amp fuse pulled from the winch panel. It would fit a radio set.' });
def({ id: 'hook', name: 'Fish Hook', cat: 'material', kg: 0.01, stack: 20, desc: 'Bent from a can lid. Sharp enough to hold a fish.' });
def({ id: 'tin_can', name: 'Tin Can', cat: 'material', kg: 0.1, stack: 10, desc: 'Rusted food can. Cut, bent and boiled into tools.' });
def({ id: 'cloth', name: 'Cloth Strip', cat: 'material', kg: 0.05, stack: 10, desc: 'Clean fabric strip. Can be torn into bandages.' });
def({ id: 'tent_cloth', name: 'Tent Fabric', cat: 'material', kg: 0.4, stack: 5, desc: 'Ripped nylon tent fly from the wreck.' });
def({ id: 'rope', name: 'Nylon Rope', cat: 'material', kg: 0.2, stack: 10, desc: 'Ten metres of good rope. Worth more than gold out here.' });
def({ id: 'matches', name: 'Waterproof Matches', cat: 'material', kg: 0.01, stack: 30, desc: 'Strike anywhere. Less reliable when damp.' });
def({ id: 'grub', name: 'Rotten-log Grub', cat: 'material', kg: 0.01, stack: 20, desc: 'Fat larva. Excellent bait for fish.' });
def({ id: 'hide', name: 'Animal Hide', cat: 'material', kg: 1.0, stack: 5, desc: 'Scraped hide. Stitch it into clothing at a workbench.', fresh: false });

// Food and water
def({ id: 'blueberry', name: 'Wild Blueberries', cat: 'food', kg: 0.05, stack: 30, desc: 'Sweet and quick. Spoils within a day.', fresh: true, food: F(6, 3, 6, 0) });
def({ id: 'hazelnut', name: 'Hazelnuts', cat: 'food', kg: 0.04, stack: 30, desc: 'Dense, slow to spoil. Worth stopping for.', food: F(8, 0, 0, 0) });
def({ id: 'jerky', name: 'Dried Meat', cat: 'food', kg: 0.15, stack: 12, desc: 'Smoke-dried strips. Keeps for weeks.', fresh: true, food: F(24, -3, 0.25, 0, true) });
def({ id: 'stew', name: 'Camp Stew', cat: 'food', kg: 0.6, stack: 3, desc: 'Meat and forage simmered together. Hot food settles the nerves.', fresh: true, food: F(55, 22, 4, 0, true) });
def({ id: 'chanterelle', name: 'Golden Chanterelle', cat: 'food', kg: 0.05, stack: 20, desc: 'Fruity scent, ridged cap. Must be identified before eating.', fresh: true, food: F(9, 1, 5, 0.05) });
def({ id: 'amanita', name: 'White Cap Mushroom', cat: 'food', kg: 0.05, stack: 20, desc: 'Pale cap and white gills. Looks like an edible mushroom. It is not.', fresh: true, food: F(3, 0, 5, 1, false, 70) });
def({ id: 'venison_raw', name: 'Raw Venison', cat: 'food', kg: 0.8, stack: 6, desc: 'Fresh deer meat. Cook it before it spoils.', fresh: true, food: F(30, 4, 7, 0.25) });
def({ id: 'venison', name: 'Cooked Venison', cat: 'food', kg: 0.6, stack: 6, desc: 'Seared and safe. Keeps a good while.', fresh: true, food: F(44, 2, 2, 0, true) });
def({ id: 'rabbit_raw', name: 'Raw Rabbit', cat: 'food', kg: 0.4, stack: 6, desc: 'Small, lean, and risky raw.', fresh: true, food: F(13, 2, 7, 0.2) });
def({ id: 'rabbit', name: 'Cooked Rabbit', cat: 'food', kg: 0.3, stack: 6, desc: 'Lean roasted rabbit.', fresh: true, food: F(20, 2, 2, 0, true) });
def({ id: 'grouse_raw', name: 'Raw Grouse', cat: 'food', kg: 0.3, stack: 6, desc: 'Ground bird. Cook it first.', fresh: true, food: F(11, 2, 7, 0.15) });
def({ id: 'grouse', name: 'Cooked Grouse', cat: 'food', kg: 0.25, stack: 6, desc: 'Crisp skin, tender meat.', fresh: true, food: F(17, 2, 2, 0, true) });
def({ id: 'trout_raw', name: 'Raw Trout', cat: 'food', kg: 0.35, stack: 6, desc: 'Silver and firm. Parasites are common raw.', fresh: true, food: F(14, 3, 8, 0.12) });
def({ id: 'trout', name: 'Cooked Trout', cat: 'food', kg: 0.3, stack: 6, desc: 'Flaky and safe.', fresh: true, food: F(22, 3, 2, 0, true) });
def({ id: 'perch_raw', name: 'Raw Perch', cat: 'food', kg: 0.2, stack: 6, desc: 'Small lake perch.', fresh: true, food: F(9, 2, 8, 0.1) });
def({ id: 'perch', name: 'Cooked Perch', cat: 'food', kg: 0.18, stack: 6, desc: 'Sweet and light.', fresh: true, food: F(15, 2, 2, 0, true) });
def({ id: 'pike_raw', name: 'Raw Pike', cat: 'food', kg: 0.9, stack: 2, desc: 'A big lake pike. A full meal for several hours.', fresh: true, food: F(30, 3, 8, 0.12) });
def({ id: 'pike', name: 'Cooked Pike', cat: 'food', kg: 0.7, stack: 2, desc: 'Firm white fillet.', fresh: true, food: F(40, 3, 2, 0, true) });
def({ id: 'trail_mix', name: 'Trail Mix', cat: 'food', kg: 0.15, stack: 6, desc: 'Nuts, raisins and chocolate. Dense calories.', food: F(34, -2, 0, 0) });
def({ id: 'energy_bar', name: 'Energy Bar', cat: 'food', kg: 0.1, stack: 6, desc: 'Packaged bar. Expires never, tastes like cardboard.', food: F(28, -1, 0, 0) });
def({ id: 'hard_biscuit', name: 'Hard Biscuit', cat: 'food', kg: 0.12, stack: 6, desc: 'Rationed emergency biscuit.', food: F(20, -3, 0, 0) });

// Water containers
def({ id: 'bottle_empty', name: 'Steel Bottle (empty)', cat: 'container', kg: 0.2, stack: 1, desc: 'Dented steel bottle with a screw cap.' });
def({ id: 'bottle_full', name: 'Untreated Water', cat: 'container', kg: 0.8, stack: 1, desc: 'Cloudy water. Boil it or risk a stomach illness.' });
def({ id: 'bottle_clean', name: 'Boiled Water', cat: 'container', kg: 0.8, stack: 1, desc: 'Boiled and cooled. Safe to drink.' });
def({ id: 'cookpot', name: 'Cookpot', cat: 'container', kg: 0.5, stack: 1, desc: 'Improvised pot. Lets you simmer stew beside a lit fire.' });

// Medicine
def({ id: 'bandage', name: 'Bandage', cat: 'medicine', kg: 0.02, stack: 10, desc: 'Stops bleeding. Also wraps sprains.', bleedStop: 1 });
def({ id: 'yarrow', name: 'Yarrow', cat: 'medicine', kg: 0.02, stack: 10, desc: 'Bitter herb. Eases fever and stomach trouble when chewed or brewed.', illnessCure: 30 });
def({ id: 'plantain', name: 'Plantain Leaves', cat: 'medicine', kg: 0.02, stack: 10, desc: 'Crushed leaves pressed onto cuts slow bleeding.', bleedStop: 0.5 });

// Tools and equipment
def({ id: 'knife', name: 'Knife', cat: 'tool', kg: 0.2, stack: 1, desc: 'Fixed-blade knife. Needed for butchering and crafting.', durability: 90, tool: { power: 12, kind: 'blade' } });
def({ id: 'hatchet', name: 'Hatchet', cat: 'tool', kg: 1.1, stack: 1, desc: 'Chops trees for firewood and timber.', durability: 120, tool: { power: 1, kind: 'axe' } });
def({ id: 'spear', name: 'Sharpened Spear', cat: 'tool', kg: 1.4, stack: 1, desc: 'Left-click or Enter to thrust, right-click or V to throw. Wolves give a raised spear room.', durability: 70, tool: { power: 34, kind: 'spear' } });
def({ id: 'bow', name: 'Hunting Bow', cat: 'tool', kg: 0.8, stack: 1, desc: 'Hold left-click or Enter to draw, release to loose. Needs arrows.', durability: 80, tool: { power: 34, kind: 'bow' } });
def({ id: 'pack_frame', name: 'Pack Frame', cat: 'tool', kg: 1.0, stack: 1, desc: 'Lashed frame for the backpack. Carry it to gain 8 slots and 10 kg.' });
def({ id: 'fishing_rod', name: 'Fishing Rod', cat: 'tool', kg: 0.3, stack: 1, desc: 'Improvised line and hook. Cast from the shore with E.', durability: 60, tool: { power: 0, kind: 'rod' } });
def({ id: 'striker', name: 'Flint and Steel', cat: 'tool', kg: 0.05, stack: 1, desc: 'Sparks fire with skill. Needs tinder and kindling.', durability: 200, tool: { power: 0, kind: 'striker' } });
def({ id: 'compass', name: 'Compass', cat: 'tool', kg: 0.05, stack: 1, desc: 'Shows heading. Helps reading terrain and landmarks.' });
def({ id: 'flashlight', name: 'Flashlight', cat: 'tool', kg: 0.2, stack: 1, desc: 'Press F to toggle. Batteries last a few hours.' });
def({ id: 'battery', name: 'Battery', cat: 'material', kg: 0.03, stack: 4, desc: 'Fresh battery for the flashlight.' });

// Clothing
def({ id: 'cap', name: 'Hiking Cap', cat: 'clothing', kg: 0.1, stack: 1, desc: 'Sun and drizzle cap.', equip: 'head', insulation: 0.1, waterproof: 0 });
def({ id: 'synthetic_shirt', name: 'Synthetic Shirt', cat: 'clothing', kg: 0.3, stack: 1, desc: 'Quick-dry base layer.', equip: 'body', insulation: 0.3, waterproof: 0 });
def({ id: 'wool_sweater', name: 'Wool Sweater', cat: 'clothing', kg: 0.7, stack: 1, desc: 'Keeps warmth even when damp.', equip: 'body', insulation: 0.75, waterproof: 0.1 });
def({ id: 'hiking_pants', name: 'Hiking Pants', cat: 'clothing', kg: 0.5, stack: 1, desc: 'Durable trousers.', equip: 'legs', insulation: 0.25, waterproof: 0.1 });
def({ id: 'hiking_boots', name: 'Hiking Boots', cat: 'clothing', kg: 1.0, stack: 1, desc: 'Leather boots with good grip.', equip: 'feet', insulation: 0.2, waterproof: 0.6 });
def({ id: 'light_jacket', name: 'Light Jacket', cat: 'clothing', kg: 0.6, stack: 1, desc: 'Water-resistant shell.', equip: 'outer', insulation: 0.35, waterproof: 0.5 });
def({ id: 'rain_poncho', name: 'Rain Poncho', cat: 'clothing', kg: 0.3, stack: 1, desc: 'Full waterproof poncho.', equip: 'outer', insulation: 0.1, waterproof: 1 });

def({ id: 'hide_coat', name: 'Hide Coat', cat: 'clothing', kg: 1.6, stack: 1, desc: 'Heavy stitched hide. Warm enough for the Highlands.', equip: 'outer', insulation: 0.95, waterproof: 0.6 });
def({ id: 'fur_hat', name: 'Fur Hat', cat: 'clothing', kg: 0.2, stack: 1, desc: 'Covers the ears. You notice the difference at once.', equip: 'head', insulation: 0.35, waterproof: 0.2 });

// Clues and story
def({ id: 'torn_map', name: 'Torn Trail Map', cat: 'clue', kg: 0.02, stack: 1, desc: 'Half a trail map. The old dock on the lake is circled, and beside it: “If we get split up — dock first. Then the station, west.”' });
def({ id: 'expedition_roster', name: 'Expedition Roster', cat: 'clue', kg: 0.02, stack: 1, desc: 'Six names. Five are ticked. Yours has a question mark beside it.' });
def({ id: 'expedition_note', name: 'Cairn Note', cat: 'clue', kg: 0.02, stack: 1, desc: '“Day 3. We can see weather coming and Priya’s wrist is bad. We are going down to the ranger station to use the radio. If you find this, we have NOT stopped looking. — M.”' });
def({ id: 'lake_note', name: 'Note at the Dock', cat: 'clue', kg: 0.02, stack: 1, desc: '“Waited here two nights. Fire kept going for you. Food is low so we are heading for high ground to look for your smoke. — M.”' });
def({ id: 'cave_note', name: 'Charcoal Message', cat: 'clue', kg: 0.02, stack: 1, desc: 'A page weighted with a stone: “Sheltered here from the storm, all five of us. Arrow points to the ridge. Going up to the cairn when it clears.”' });
def({ id: 'ranger_notes_1', name: 'Cabin Weather Log', cat: 'clue', kg: 0.02, stack: 1, desc: 'Daily temperatures and a note: “The creek floods in spring. Fish the bend.”' });
def({ id: 'ranger_notes_2', name: 'Ranger Field Notes', cat: 'clue', kg: 0.03, stack: 1, desc: 'Plant and mushroom sketches. Amanita cap is smooth and white, with a cup at the base.' });

export interface Recipe {
  id: string;
  name: string;
  out: [string, number];
  needs: [string, number][];
  tool?: string;         // tool needed in the backpack
  skill?: string;
  minSkill?: number;
  category: 'basic' | 'tools' | 'camp' | 'medicine' | 'bench';
  station?: 'fire' | 'bench'; // must be standing beside a lit fire or a workbench
}

export const RECIPES: Recipe[] = [
  { id: 'cordage', name: 'Twist cordage', out: ['cordage', 1], needs: [['fiber', 3]], category: 'basic' },
  { id: 'tinder', name: 'Make tinder bundle', out: ['tinder', 1], needs: [['dry_grass', 2], ['pinecone', 1]], category: 'basic' },
  { id: 'stone_knife', name: 'Knapped stone knife', out: ['knife', 1], needs: [['stone', 1], ['stick', 1], ['cordage', 1]], category: 'tools' },
  { id: 'hook', name: 'Bend fish hook', out: ['hook', 1], needs: [['tin_can', 1]], tool: 'knife', category: 'tools' },
  { id: 'striker', name: 'Flint striker', out: ['striker', 1], needs: [['flint', 1]], tool: 'knife', category: 'tools' },
  { id: 'hatchet', name: 'Stone hatchet', out: ['hatchet', 1], needs: [['stone', 2], ['stick', 1], ['cordage', 2]], category: 'tools' },
  { id: 'spear', name: 'Hardwood spear', out: ['spear', 1], needs: [['stick', 2], ['stone', 1], ['cordage', 1]], tool: 'knife', skill: 'woodworking', minSkill: 0, category: 'tools' },
  { id: 'fishing_rod', name: 'Fishing rod', out: ['fishing_rod', 1], needs: [['stick', 1], ['cordage', 2], ['hook', 1]], tool: 'knife', category: 'tools' },
  { id: 'cookpot', name: 'Cookpot', out: ['cookpot', 1], needs: [['tin_can', 2], ['cordage', 1]], tool: 'knife', category: 'tools' },
  { id: 'bow', name: 'Hunting bow', out: ['bow', 1], needs: [['stick', 3], ['cordage', 3]], tool: 'knife', category: 'tools' },
  { id: 'arrows', name: 'Flint arrows', out: ['arrow', 4], needs: [['stick', 2], ['flint', 1], ['fiber', 2]], tool: 'knife', category: 'tools' },
  { id: 'stew', name: 'Simmer stew', out: ['stew', 2], needs: [['venison', 1], ['chanterelle', 2], ['bottle_clean', 1]], tool: 'cookpot', station: 'fire', category: 'basic' },
  { id: 'fish_stew', name: 'Simmer fish stew', out: ['stew', 1], needs: [['trout', 1], ['hazelnut', 3], ['bottle_clean', 1]], tool: 'cookpot', station: 'fire', category: 'basic' },
  { id: 'plank', name: 'Split planks', out: ['plank', 3], needs: [['log', 1]], tool: 'hatchet', station: 'bench', category: 'bench' },
  { id: 'pack_frame', name: 'Pack frame', out: ['pack_frame', 1], needs: [['plank', 3], ['cordage', 4], ['hide', 1]], station: 'bench', category: 'bench' },
  { id: 'hide_coat', name: 'Hide coat', out: ['hide_coat', 1], needs: [['hide', 4], ['cordage', 4]], tool: 'knife', station: 'bench', category: 'bench' },
  { id: 'fur_hat', name: 'Fur hat', out: ['fur_hat', 1], needs: [['hide', 1], ['cordage', 1]], tool: 'knife', station: 'bench', category: 'bench' },
  { id: 'arrows_bench', name: 'Fletch arrows in bulk', out: ['arrow', 12], needs: [['plank', 1], ['flint', 2], ['fiber', 4]], tool: 'knife', station: 'bench', category: 'bench' },
  { id: 'cloth', name: 'Tear tent fabric to strips', out: ['cloth', 3], needs: [['tent_cloth', 1]], tool: 'knife', category: 'medicine' },
  { id: 'bandage', name: 'Roll bandages', out: ['bandage', 2], needs: [['cloth', 1]], tool: 'knife', category: 'medicine' },
];

export interface StructureDef {
  id: 'fire' | 'leanto' | 'cache' | 'snare' | 'bench' | 'rack' | 'chest' | 'cabin';
  name: string;
  needs: [string, number][];
  tool?: string;
  desc: string;
  radius: number;
  tier: 'Basic' | 'Intermediate' | 'Advanced';
  build?: [string, number][]; // further materials delivered to the site over several trips
}

export const STRUCTURES: StructureDef[] = [
  { id: 'fire', tier: 'Basic', name: 'Stone Fire Ring', needs: [['stone', 6]], desc: 'Warmth, cooking and boiling water. Rain burns through fuel twice as fast unless it is under shelter.', radius: 1.4 },
  { id: 'leanto', tier: 'Basic', name: 'Lean-to Shelter', needs: [['stick', 8], ['cordage', 3]], tool: 'hatchet', desc: 'Keeps rain and most of the wind off. Sleep under it.', radius: 2.2 },
  { id: 'snare', tier: 'Basic', name: 'Rabbit Snare', needs: [['cordage', 2], ['stick', 2]], desc: 'Set it, leave it, come back in a few hours.', radius: 0.6 },
  { id: 'cache', tier: 'Basic', name: 'Storage Cache', needs: [['stick', 6], ['cordage', 2]], tool: 'hatchet', desc: 'Raised cache for 8 stacks. Food inside spoils at half speed.', radius: 0.9 },
  { id: 'rack', tier: 'Intermediate', name: 'Drying Rack', needs: [['stick', 8], ['cordage', 4]], tool: 'knife', desc: 'Dries raw meat and fish into food that keeps for weeks. Takes about 8 hours; faster beside a lit fire.', radius: 1.1 },
  { id: 'bench', tier: 'Intermediate', name: 'Workbench', needs: [['log', 2], ['stick', 4], ['cordage', 2]], tool: 'hatchet', desc: 'Unlocks planks, hide clothing, a pack frame and bulk arrows while you stand beside it.', radius: 1.2 },
  { id: 'chest', tier: 'Advanced', name: 'Plank Chest', needs: [['plank', 8], ['cordage', 2]], tool: 'hatchet', desc: 'Solid storage for 24 stacks. Food inside spoils at a third of the speed.', radius: 0.9 },
  { id: 'cabin', tier: 'Advanced', name: 'Log Cabin', needs: [['log', 2], ['stone', 4]], build: [['log', 16], ['stone', 8], ['plank', 9], ['cordage', 6]], tool: 'hatchet', desc: 'A permanent home with walls, a roof and a door. Lay the foundation, then carry materials to the site over as many trips as you need.', radius: 4.2 },
];

export const STORE_SLOTS: Partial<Record<StructureDef['id'], number>> = { cache: 8, chest: 24 };
/** Multiplier on spoilage for food kept in storage. */
export const STORE_SPOIL: Partial<Record<StructureDef['id'], number>> = { cache: 0.5, chest: 0.33 };
export const RACK_SLOTS = 6;
export const RACK_HOURS = 8;

export type SkillId = 'fishing' | 'firecraft' | 'hunting' | 'tracking' | 'navigation' | 'woodworking' | 'knowledge';
export const SKILLS: { id: SkillId; name: string; desc: string }[] = [
  { id: 'fishing', name: 'Fishing', desc: 'Faster bites and better catches at the water.' },
  { id: 'firecraft', name: 'Firecraft', desc: 'Higher chance to light fires in damp or windy conditions.' },
  { id: 'hunting', name: 'Hunting', desc: 'Stronger spear lunges and more meat per animal.' },
  { id: 'tracking', name: 'Tracking', desc: 'Read animal tracks on the ground and follow them.' },
  { id: 'navigation', name: 'Navigation', desc: 'Reveals more of the map as you walk.' },
  { id: 'woodworking', name: 'Woodworking', desc: 'Tools last longer and chopping goes faster.' },
  { id: 'knowledge', name: 'Field Knowledge', desc: 'Identify plants and mushrooms safely.' },
];

export function skillLevel(xp: number): number {
  return Math.min(10, Math.floor(Math.sqrt(xp / 4)));
}

export const STARTING_INVENTORY: [string, number][] = [
  ['bottle_full', 1], ['trail_mix', 2], ['energy_bar', 2], ['hard_biscuit', 2],
  ['bandage', 3], ['matches', 12], ['compass', 1], ['flashlight', 1], ['battery', 1],
  ['knife', 1], ['cordage', 2],
];
export const STARTING_EQUIPMENT: Partial<Record<Slotname, string>> = {
  head: 'cap', body: 'synthetic_shirt', legs: 'hiking_pants', feet: 'hiking_boots', outer: 'light_jacket',
};

export function itemName(id: string, identified = true): string {
  const d = ITEMS[id];
  if (!d) return id;
  if (!identified && (id === 'chanterelle' || id === 'amanita')) return 'Unidentified Mushroom';
  return d.name;
}
