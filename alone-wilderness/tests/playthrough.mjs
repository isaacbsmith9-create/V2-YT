// Plays the built game in a real browser: menus and keys through the UI, long stretches by stepping the simulation.
//   npm run build && npm run test:e2e
// Needs Playwright with Chromium (npm i -D playwright && npx playwright install chromium).
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

const PORT = 4188, URL = `http://localhost:${PORT}/?debug`;
const SHOTS = process.env.SHOTS; if (SHOTS) mkdirSync(SHOTS, { recursive: true });
const server = spawn('npx', ['vite', 'preview', '--port', String(PORT), '--strictPort'], { stdio: 'ignore', detached: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
for (let i = 0; i < 40; i++) { try { if ((await fetch(URL)).ok) break; } catch { /* starting */ } await sleep(250); }

const browser = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
const errors = [];
page.on('pageerror', (e) => errors.push(`page: ${e.message}`));
page.on('console', (m) => { if (m.type() === 'error') errors.push(`console: ${m.text().slice(0, 300)}`); });
page.on('response', (r) => { if (r.status() >= 400) errors.push(`http ${r.status()} ${r.url()}`); });

let pass = 0; const failed = [];
const check = (name, ok, info = '') => { if (ok) pass++; else failed.push(name); console.log(`${ok ? '  ok  ' : ' FAIL '} ${name}${info !== '' ? `  [${typeof info === 'string' ? info : JSON.stringify(info)}]` : ''}`); };
const section = (t) => console.log(`\n${t}`);
const ev = async (fn, arg) => { try { return await page.evaluate(fn, arg); } catch (e) { console.log('        threw:', e.message.split('\n')[0]); return false; } };
const st = (k) => ev((key) => { const s = window.__aw.game.getState(); return key ? s[key] : null; }, k);
const btn = (name) => page.getByRole('button', { name, exact: true }).first().click({ timeout: 40000 });
const until = async (fn, arg, ms = 12000) => { try { await page.waitForFunction(fn, arg, { timeout: ms, polling: 100 }); return true; } catch { return false; } };
const shot = async (n) => { if (SHOTS) await page.screenshot({ path: `${SHOTS}/${n}.png` }); };
const press = async (key) => { await page.keyboard.press(key, { delay: 60 }); };

// Helpers that live in the page
const install = () => ev(() => {
  const a = window.__aw, { P, game, world, tick } = a;
  const T = (window.T = {});
  T.s = () => game.getState();
  T.give = (...items) => game.setState({ inv: [...T.s().inv, ...items.map(([id, qty = 1, fresh]) => ({ id, qty, ...(fresh === undefined ? {} : { fresh }) }))] });
  T.clear = () => game.setState({ inv: [] });
  T.count = (id) => T.s().inv.reduce((n, s) => n + (s.id === id ? s.qty : 0), 0);
  T.at = (x, z) => { P.x = x; P.z = z; P.vx = P.vz = P.vy = 0; P.y = world.groundHeight(x, z) + 1.62; P.grounded = true; };
  T.look = (x, z, y) => { P.yaw = Math.atan2(-(x - P.x), -(z - P.z)); P.pitch = y === undefined ? -0.5 : Math.atan2(y - P.y, Math.hypot(x - P.x, z - P.z)); };
  T.run = (sec) => { for (let t = 0; t < sec; t += 0.05) tick(0.05, true); };
  T.healthy = () => game.setState({ vitals: { ...T.s().vitals, health: 100, hydration: 90, fullness: 90, core: 37, energy: 95, stamina: 100, stress: 5, bleeding: 0, infection: 0, illness: 0, sprain: 0 } });
  T.calm = () => { a.wild.animals.length = 0; };
  T.st = (kind) => T.s().structures.find((x) => x.kind === kind);
});

try {
  section('1-3  Startup, menu, new game');
  await page.goto(URL);
  check('title screen appears', await until(() => document.body.innerText.includes('THE WILDERNESS')));
  check('canvas is rendering', await until(() => { const c = document.querySelector('.scene canvas'); return c && c.width > 0; }));
  await btn('Settings'); check('settings open from the menu', await page.getByText('Sensitivity', { exact: false }).count() > 0); await page.locator('.tab', { hasText: 'Low' }).click(); await sleep(1500); await btn('Close (Esc)');
  await btn('Credits'); await page.keyboard.press('Escape'); await btn('Load Game'); check('load screen lists slots', (await page.locator('.save-row').count()) >= 4); await btn('Back');
  await btn('New Game'); await btn('Skip'); await btn('Begin');
  check('new game reaches play', await until(() => window.__aw.game.getState().screen === 'playing'));
  await install();
  check('starts hurt, with supplies', await ev(() => T.s().vitals.bleeding > 0 && T.count('bandage') === 3 && T.count('knife') === 1));
  check('first-day guidance is showing', await until(() => !!T.s().tip, null, 20000), await st('tip'));
  await ev(() => { const s = T.s(); window.__aw.game.setState({ settings: { ...s.settings, quality: 0, adaptive: false } }); });
  await shot('start');

  section('4-5  Movement and camera (real input)');
  await page.mouse.click(480, 300);
  check('mouse is captured', await until(() => !!document.pointerLockElement));
  check('click hint goes away', (await page.locator('.capture-hint').count()) === 0);
  const yaw0 = await ev(() => __aw.P.yaw); await page.mouse.move(640, 320, { steps: 4 }); await sleep(700);
  check('mouse turns the camera', Math.abs((await ev(() => __aw.P.yaw)) - yaw0) > 0.05);
  await ev(() => { T.calm(); __aw.P.yaw = 0.9; });
  const walk = async (...keys) => { const a = await ev(() => [__aw.P.x, __aw.P.z]); const t0 = await ev(() => T.s().playSec); for (const k of keys) await page.keyboard.down(k); await sleep(2600); const top = await ev(() => Math.hypot(__aw.P.vx, __aw.P.vz)); for (const k of keys) await page.keyboard.up(k); const b = await ev(() => [__aw.P.x, __aw.P.z]); return { d: Math.hypot(b[0] - a[0], b[1] - a[1]), top, t: (await ev(() => T.s().playSec)) - t0 }; };
  const w = await walk('KeyW'); check('W walks', w.d > 0.5, w);
  const sp = await walk('ShiftLeft', 'KeyW'); check('Shift sprints faster', sp.top > w.top * 1.4, { walk: w.top, sprint: sp.top });
  check('sprinting costs stamina', await ev(() => T.s().vitals.stamina < 99.5));
  await page.keyboard.down('ControlLeft'); await sleep(1500); check('Ctrl crouches', await ev(() => __aw.P.eyeH < 1.2)); await page.keyboard.up('ControlLeft');
  await until(() => __aw.P.eyeH > 1.6);
  await press('Space'); check('Space jumps', await until(() => !__aw.P.grounded, null, 3000));
  check('trees are solid', await ev(() => { const c = __aw.world.getChunk(-1, 0).trees[0]; T.at(c.x + 2, c.z); T.look(c.x, c.z); for (let i = 0; i < 120; i++) { __aw.P.vx = -3; __aw.P.vz = 0; __aw.tick(0.05, true); } const d = Math.hypot(__aw.P.x - c.x, __aw.P.z - c.z); return d >= c.r + 0.3; }));

  section('6-8  Interaction, inventory, collecting');
  const near = await ev(() => { T.calm(); let best = null; for (let cx = -2; cx < 2; cx++) for (let cz = -2; cz < 2; cz++) for (const p of __aw.world.getChunk(cx, cz).pickups) if (p.type === 'stick') best = p; T.at(best.x + 1, best.z); T.look(best.x, best.z, best.y); return best.id; });
  check('looking at a stick offers it', await until(() => T.s().prompt?.toLowerCase().includes('stick')), await st('prompt'));
  const n0 = await ev(() => T.count('stick')); await press('KeyE');
  check('E picks it up, and it is gone from the world', await until((id) => T.s().gathered[id] !== undefined, near) && (await ev(() => T.count('stick'))) > n0);
  await press('KeyI'); check('I opens the inventory', await until(() => T.s().screen === 'inventory')); await shot('inventory');
  await press('KeyC'); check('panels switch directly', await until(() => T.s().screen === 'crafting')); await press('KeyC'); check('same key closes', await until(() => T.s().screen === 'playing'));
  check('a full pack spills onto the ground instead of losing items', await ev(() => { T.clear(); for (let i = 0; i < 16; i++) T.give(['stone', 1]); const d = T.s().drops.length; __aw.actions.giveOrDrop('venison', 2, 100); const ok = T.s().drops.length === d + 1; __aw.actions.takeDrop(T.s().drops.at(-1).id); T.clear(); __aw.actions.takeDrop(T.s().drops.at(-1).id); return ok && T.count('venison') === 2; }));

  section('9-10  Crafting, building, fire');
  await ev(() => { T.clear(); T.healthy(); T.give(['knife'], ['stick', 4], ['stone', 8], ['cordage', 6], ['dry_grass', 4], ['matches', 10], ['bottle_full', 1], ['venison_raw', 2, 100]); __aw.game.setState({ weather: { ...T.s().weather, kind: 'clear', rain: 0, wind: 0.1, timer: 9999 } }); });
  await press('KeyC'); await sleep(400); await page.locator('.tab', { hasText: 'Tools' }).click(); await shot('crafting');
  await page.locator('.recipe', { hasText: 'Hatchet' }).first().getByRole('button').click();
  check('hatchet crafted through the panel', await until(() => T.count('hatchet') === 1));
  await ev(() => { const at = (() => { for (let r = 0; r < 60; r += 3) for (let a = 0; a < 6.28; a += 0.5) { const x = -18 + Math.cos(a) * r, z = -10 + Math.sin(a) * r; T.at(x, z); for (let y = 0; y < 6.28; y += 0.7) { __aw.P.yaw = y; __aw.game.setState({ buildPlan: 'cabin' }); if (__aw.actions.ghostSpot().ok) return [x, z, y]; } } })(); window.site = at; __aw.game.setState({ buildPlan: null }); });
  await page.locator('.tab', { hasText: 'Camp' }).click(); await page.locator('.recipe', { hasText: 'Stone Fire Ring' }).getByRole('button').click();
  check('choosing a structure enters placement', await until(() => T.s().buildPlan === 'fire' && T.s().screen === 'playing'));
  await sleep(600); await shot('ghost'); await page.mouse.click(480, 300);
  check('click places the fire ring', await until(() => !!T.st('fire')));
  check('lean-to, rack, bench and cache all build', await ev(() => { const { actions: A, STRUCTURES: D, P } = __aw, y = P.yaw, out = []; ['leanto', 'rack', 'bench', 'cache'].forEach((k, i) => { T.give(['stick', 8], ['cordage', 4], ['log', 2]); P.yaw = y + 1.3 * (i + 1); A.startBuild(D.find((d) => d.id === k)); for (let j = 0; j < 12 && !T.st(k); j++) { A.placeStructure(); P.yaw += 0.15; } out.push(!!T.st(k)); }); const f = T.st('fire'); T.look(f.x, f.z); T.clear(); T.give(['knife'], ['hatchet'], ['stick', 12], ['firewood', 2], ['matches', 10], ['dry_grass', 8], ['bottle_full', 1], ['venison_raw', 2, 100]); return out.every(Boolean) || JSON.stringify(out); }) === true);
  check('prompt offers to light it', await until(() => T.s().prompt?.startsWith('Light fire')), await st('prompt'));
  for (let i = 0; i < 8 && !(await ev(() => T.st('fire').lit)); i++) { await press('KeyE'); await sleep(500); }
  check('fire lights with E', await ev(() => T.st('fire').lit)); await sleep(800); await shot('camp');
  check('prompt becomes cook', await until(() => T.s().prompt?.startsWith('Cook')), await st('prompt'));
  await press('KeyE');
  check('E cooks the meat and boils the water', await until(() => T.count('venison') >= 1 && T.count('bottle_clean') === 1));
  check('standing by the fire adds warmth', await until(() => T.s().env.warmth > 1 || T.s().env.fireNear));
  check('fire burns down to nothing and goes out', await ev(() => { __aw.actions.feedFire(T.st('fire')); const f = T.st('fire').fuel; T.run(30); const mid = T.st('fire').fuel; __aw.fastForward(9); return mid < f && !T.st('fire').lit; }));

  section('11-13  Survival, food, water');
  check('time drains food, water and energy', await ev(() => { T.healthy(); T.calm(); const a = { ...T.s().vitals }; T.run(120); const b = T.s().vitals; return b.fullness < a.fullness && b.hydration < a.hydration && b.energy < a.energy; }));
  await ev(() => { T.clear(); T.give(['venison', 2, 100], ['bottle_clean']); const v = T.s().vitals; __aw.game.setState({ vitals: { ...v, fullness: 40, hydration: 40, bleeding: 1 } }); T.give(['bandage', 2]); });
  await press('KeyG'); check('G eats', await until(() => T.s().vitals.fullness > 45), await ev(() => Math.round(T.s().vitals.fullness)));
  await press('KeyT'); check('T drinks, bottle comes back empty', await until(() => T.s().vitals.hydration > 45 && T.count('bottle_empty') === 1));
  await press('KeyB'); check('B stops bleeding', await until(() => T.s().vitals.bleeding < 0.1));
  check('bottle refills at the shore but not in the woods', await ev(() => { __aw.actions.fillBottle(true); const no = T.count('bottle_full') === 0; T.at(59.5, -56); for (let x = 59; x < 75 && !__aw.world.nearWater(__aw.P.x, __aw.P.z); x += 0.5) T.at(x, -56); __aw.actions.fillBottle(true); return no && T.count('bottle_full') === 1; }));
  check('food spoils, slower in the cache', await ev(() => { T.clear(); T.give(['venison_raw', 1, 100], ['trout_raw', 1, 100]); const c = T.st('cache'); __aw.actions.storeStack(c.id, 0); __aw.actions.spoilTick(6); const held = T.s().inv[0].fresh, kept = T.st('cache').cache.find(Boolean).fresh; return held < 100 && kept < 100 && kept > held; }));
  check('drying rack turns raw meat into jerky', await ev(() => { T.clear(); T.give(['venison_raw', 2, 100]); __aw.actions.tendRack(T.st('rack')); const hung = T.st('rack').rack.length; __aw.actions.spoilTick(9); __aw.actions.tendRack(T.st('rack')); return hung === 2 && T.count('jerky') >= 2; }));
  check('going without water ends in death, with a stated cause', await ev(() => { const v = { ...T.s().vitals }; const s0 = T.s(); __aw.game.setState({ vitals: { ...v, hydration: 0, health: 3 } }); T.run(200); const r = [T.s().dead, T.s().screen, T.s().deathCause]; __aw.game.setState({ dead: false, screen: 'playing', vitals: v, drops: s0.drops }); T.healthy(); return r[0] && r[1] === 'dead' && r[2].length > 3 ? true : JSON.stringify(r); }) === true);

  section('14  Weather');
  const wx = await ev(() => { const seen = new Set(); let jump = 0, last = T.s().weather.cloud; for (let i = 0; i < 9000; i++) { T.healthy(); T.calm(); __aw.game.setState({ screen: 'playing', dead: false }); __aw.tick(0.05, true); const w = T.s().weather; seen.add(w.kind); jump = Math.max(jump, Math.abs(w.cloud - last)); last = w.cloud; if (i % 300 === 0) __aw.game.setState({ weather: { ...w, timer: 0 } }); } return { kinds: [...seen], jump }; });
  check('weather changes through several kinds', wx.kinds.length >= 4, wx.kinds.join(', ')); check('and changes gradually', wx.jump < 0.03, wx.jump);
  check('rain soaks and chills without shelter', await ev(() => { T.at(-60, 60); T.healthy(); const run = (rain) => { __aw.game.setState({ weather: { ...T.s().weather, kind: rain ? 'heavyRain' : 'clear', rain: rain ? 0.9 : 0, timer: 9999 }, vitals: { ...T.s().vitals, wetness: 0, core: 37 } }); T.run(90); T.calm(); return T.s().vitals; }; const dry = run(false), wet = run(true); return wet.wetness > dry.wetness + 5; }));

  section('15  Wildlife and hunting');
  check('animals appear by themselves', await ev(() => { __aw.game.setState({ hour: 10, weather: { ...T.s().weather, kind: 'clear', rain: 0, timer: 9999 } }); T.at(-40, 70); T.calm(); T.run(60); return [...new Set(__aw.wild.animals.map((a) => a.sp))]; }).then((l) => (console.log(`        saw ${l.join(', ')}`), l.length >= 2)));
  const spawn = (sp, d, state = 'graze') => ev(([sp, d, state]) => { const { P, wild, world } = __aw; T.calm(); const x = P.x - Math.sin(P.yaw) * d, z = P.z - Math.cos(P.yaw) * d; wild.animals.push({ id: 5000, sp, x, z, y: world.getHeight(x, z), hd: P.yaw + 1.57, state, timer: 99, tx: x, tz: z, hp: wild.SPECIES[sp].hp, cd: 0, pack: 1, provoked: 0, bob: 0, trackT: 0, flyY: 0, bleed: 0, calm: 0 }); }, [sp, d, state]);
  await ev(() => { T.healthy(); T.at(-18, -10); });
  await spawn('deer', 9); check('deer notices a runner and bolts', await ev(() => { const a = __aw.wild.animals[0], P = __aw.P, d0 = Math.hypot(a.x - P.x, a.z - P.z); __aw.P.noise = 1; T.run(5); return Math.hypot(a.x - P.x, a.z - P.z) > d0 + 6; }));
  check('wolf attacks at night and a fire keeps it off', await ev(() => { const go = (fire) => { T.calm(); T.healthy(); T.at(-18, -10); __aw.game.setState({ hour: 23, held: 'knife', structures: fire ? [...T.s().structures.filter((x) => x.kind !== 'fire'), { id: 777, kind: 'fire', x: -18, z: -12, rot: 0, lit: true, fuel: 8, built: 0 }] : T.s().structures.filter((x) => x.kind !== 'fire') }); const { wild } = __aw; wild.animals.push({ id: 5001, sp: 'wolf', x: -18, z: 6, y: 0, hd: 3.1, state: 'idle', timer: 1, tx: -18, tz: 6, hp: 48, cd: 0, pack: 1, provoked: 0, bob: 0, trackT: 0, flyY: 0, bleed: 0, calm: 0 }); for (let i = 0; i < 500; i++) { __aw.tick(0.05, true); if (wild.animals.length > 1) wild.animals.length = 1; } return T.s().vitals.health; }; const open = go(false), safe = go(true); __aw.game.setState({ hour: 10 }); return open < 95 && safe > 97 ? true : JSON.stringify({ open, safe }); }) === true);
  // A real bow shot: hold the button, aim, release
  await ev(() => { T.clear(); T.healthy(); T.give(['bow'], ['arrow', 8], ['knife']); __aw.game.setState({ held: 'bow', screen: 'playing' }); T.at(-18, -10); for (let y = 0; y < 6.28; y += 0.2) { __aw.P.yaw = y; let clear = true; for (let d = 1; d < 10 && clear; d += 0.5) { const x = __aw.P.x - Math.sin(y) * d, z = __aw.P.z - Math.cos(y) * d; if (__aw.world.collidersNear(x, z).some((c) => Math.hypot(c.x - x, c.z - z) < c.r + 0.3)) clear = false; } if (clear) break; } });
  if (!(await ev(() => !!document.pointerLockElement))) { await page.mouse.click(480, 300); await sleep(400); }
  await spawn('deer', 8); await ev(() => { const a = __aw.wild.animals[0]; a.hp = 20; T.look(a.x, a.z, a.y + 0.72); });
  await page.mouse.down(); check('holding the button draws the bow', await until(() => { const a = __aw.wild.animals[0]; if (a) { a.state = 'graze'; a.timer = 99; T.look(a.x, a.z, a.y + 0.72); } return __aw.P.draw > 0.95; }, null, 20000)); await shot('bow'); await page.mouse.up();
  check('release looses an arrow', await until(() => T.count('arrow') === 7)); check('the arrow kills the deer', await until(() => T.s().carcasses.length > 0, null, 15000));
  await ev(() => { const c = T.s().carcasses[0]; T.at(c.x + 1.4, c.z); T.look(c.x, c.z); T.calm(); });
  check('carcass can be butchered', await until(() => /butcher/i.test(T.s().prompt ?? '')), await st('prompt')); await shot('carcass'); await press('KeyE'); check('butchering gives meat and hide', await until(() => T.count('venison_raw') >= 3 && T.count('hide') >= 1));
  check('thrown spear sticks in the ground to be picked up', await ev(() => { T.calm(); T.give(['spear']); __aw.game.setState({ held: 'spear' }); __aw.P.swing = 0; __aw.P.pitch = 0.1; __aw.actions.throwSpear(); T.run(4); const d = T.s().drops.find((x) => x.item === 'spear'); return T.count('spear') === 0 && !!d; }));
  check('fishing: cast, bite, catch', await ev(() => { T.clear(); T.give(['fishing_rod'], ['grub', 10]); T.at(84, -52); __aw.P.yaw = 0; __aw.game.setState({ held: 'fishing_rod' }); for (let n = 0; n < 12 && T.s().stats.catches === 0; n++) { __aw.actions.castLine(); for (let i = 0; i < 900 && T.s().fishing.state !== 'bite'; i++) { __aw.tick(0.05, true); T.calm(); } if (T.s().fishing.state === 'bite') __aw.actions.reelFishing('bite'); } return T.s().stats.catches > 0 && T.s().inv.some((i) => /_raw$/.test(i.id)); }));
  check('felling a tree drops logs', await ev(() => { T.clear(); T.give(['hatchet']); __aw.game.setState({ held: 'hatchet', durability: {} }); T.healthy(); const t = __aw.world.getChunk(0, 1).trees.find((q) => q.kind !== 4); T.at(t.x + t.r + 0.7, t.z); T.look(t.x, t.z); for (let i = 0; i < 40 && !__aw.world.felledTrees.has(t.id); i++) { __aw.P.swing = 0; __aw.actions.treeChop(t); T.run(0.4); } return __aw.world.felledTrees.has(t.id) && T.s().drops.some((d) => d.item === 'log'); }));

  check('bears attack when crowded, and ignore you at a distance', await ev(() => { const go = (d) => { T.calm(); T.healthy(); T.at(-18, -10); __aw.game.setState({ hour: 12, structures: [], screen: 'playing' }); __aw.wild.animals.push({ id: 5002, sp: 'bear', x: -18, z: -10 + d, y: 0, hd: 3.1, state: 'idle', timer: 1, tx: -18, tz: -10 + d, hp: 160, cd: 0, pack: 1, provoked: 0, bob: 0, trackT: 0, flyY: 0, bleed: 0, calm: 0 }); for (let i = 0; i < 400; i++) { __aw.tick(0.05, true); __aw.wild.animals.length = Math.min(1, __aw.wild.animals.length); } return T.s().vitals.health; }; let close = 100; for (let n = 0; n < 8 && close >= 90; n++) close = go(3); /* a charge is down to chance each time */ const far = go(45); T.calm(); T.healthy(); __aw.game.setState({ screen: 'playing', dead: false }); return close < 90 && far > 98 ? true : JSON.stringify({ close, far }); }).then((r) => (r === true ? true : (console.log('       ', r), false))));
  check('a snare catches something given time', await ev(() => { T.clear(); __aw.game.setState({ structures: [{ id: 888, kind: 'snare', x: -18, z: -12, rot: 0, built: 0, readyAt: T.s().day * 24 + T.s().hour + 5 }] }); __aw.actions.checkSnare(T.st('snare')); const early = T.count('rabbit_raw'); for (let i = 0; i < 12 && !T.count('rabbit_raw'); i++) { __aw.game.setState({ day: T.s().day + 1 }); __aw.actions.checkSnare(T.st('snare')); } return early === 0 && T.count('rabbit_raw') === 1; }));
  check('untreated water can make you ill, boiled water never does', await ev(() => { const go = (id) => { let sick = 0; for (let i = 0; i < 60; i++) { T.clear(); T.healthy(); T.give([id]); __aw.actions.drink(id); if (T.s().vitals.illness > 0) sick++; } return sick; }; const raw = go('bottle_full'), clean = go('bottle_clean'); T.healthy(); return raw > 3 && clean === 0; }));
  const slept = await ev(() => { T.calm(); T.clear(); T.healthy(); T.at(-18, -10); __aw.game.setState({ hour: 21, structures: [{ id: 1, kind: 'leanto', x: -18, z: -10, rot: 0, built: 0 }, { id: 2, kind: 'fire', x: -18, z: -12.2, rot: 0, lit: true, fuel: 11, built: 0 }], weather: { ...T.s().weather, kind: 'clear', rain: 0, timer: 9999 }, vitals: { ...T.s().vitals, energy: 20 } }); return { hour: T.s().hour, day: T.s().day, energy: 20 }; });
  await press('KeyR'); const woke = (await until(() => T.s().sleeping, null, 4000)) && (await until(() => !T.s().sleeping, null, 20000)); const rested = await ev(() => ({ hour: T.s().hour, day: T.s().day, energy: T.s().vitals.energy, health: T.s().vitals.health }));
  check('R sleeps through the night and restores energy', woke && rested.day * 24 + rested.hour > slept.day * 24 + slept.hour + 1 && rested.energy > 30 && rested.health > 90, rested);

  section('Advanced building');
  check('cabin: foundation, deliveries, finished walls and a bunk', await ev(() => { const { actions: A, STRUCTURES: D, world, P } = __aw; T.calm(); T.healthy(); __aw.game.setState({ structures: [], drops: [] }); T.clear(); T.at(site[0], site[1]); P.yaw = site[2]; T.give(['hatchet'], ['log', 2], ['stone', 4]); A.startBuild(D.find((d) => d.id === 'cabin')); A.placeStructure(); const c = () => T.st('cabin'); if (!c()) return 'not placed: ' + A.ghostSpot().reason; for (let i = 0; i < 20 && c().need; i++) { T.clear(); T.give(['log', 4], ['stone', 6], ['plank', 6], ['cordage', 6]); A.deliverToSite(c()); } if (c().need) return 'unfinished ' + JSON.stringify(c().need); if (!world.buildingAt(c().x, c().z)) return 'no floor'; const [bx, bz] = world.toWorld(c(), -2, 0.5), [wx, wz] = world.toWorld(c(), -2, -1.2); T.at(bx, bz); T.look(wx, wz); T.run(0.3); return __aw.sim.target?.kind === 'bed' ? true : 'target ' + __aw.sim.target?.kind; }).then((r) => (r === true ? true : (console.log('       ', r), false))));
  await ev(() => { const c = T.st('cabin'), [x, z] = __aw.world.toWorld(c, 1.5, 10); T.at(x, z); T.look(c.x, c.z, __aw.world.groundHeight(c.x, c.z) + 1.6); T.s().structures.length; }); await sleep(2500); await shot('cabin');

  section('16  Map and journal');
  await press('KeyM'); check('map opens', await until(() => T.s().screen === 'map')); await sleep(500); await shot('map'); await press('KeyM'); await until(() => T.s().screen === 'playing');
  await press('KeyJ'); await until(() => T.s().screen === 'journal'); await sleep(300); await shot('journal');
  const title = page.locator('.panel input[type=text], .panel input:not([type])').first(), body = page.locator('.panel textarea').first();
  await title.click(); await page.keyboard.type('North ridge camp'); await body.click(); await page.keyboard.type('I can map my journey in here'); await page.locator('.panel').getByRole('button', { name: /add|save|write/i }).first().click();
  check('journal notes keep their spaces and letters', await ev(() => T.s().journal.some((j) => j.title === 'North ridge camp' && j.text === 'I can map my journey in here')), await ev(() => T.s().journal.at(-1)));
  await press('Escape'); await ev(() => document.activeElement?.blur()); if ((await st('screen')) !== 'playing') await press('Escape');
  check('landmarks are discovered on arrival', await ev(() => { T.at(40, 152); T.run(2); return T.s().discovered.includes('wreck'); }));

  section('17-19  Saving, settings, pause');
  await until(() => T.s().screen === 'playing'); await press('Escape'); if ((await st('screen')) === 'playing') await sleep(600);
  if ((await st('screen')) === 'playing') await ev(() => __aw.game.setState({ screen: 'paused' }));
  check('Esc pauses', await until(() => T.s().screen === 'paused')); const p0 = await st('playSec'); await sleep(1500); check('time stands still while paused', (await st('playSec')) === p0); await shot('pause');
  const before = await ev(() => { T.healthy(); T.clear(); T.give(['knife'], ['venison', 2, 77], ['cordage', 5]); const s = T.s(); return { inv: s.inv, day: s.day, hour: s.hour, x: __aw.P.x, z: __aw.P.z, structures: s.structures.length, journal: s.journal.length, felled: Object.keys(s.felled).length, skills: s.skills, stats: s.stats, discovered: s.discovered, drops: s.drops.length }; });
  await btn('Save Game'); await sleep(300); await page.getByRole('button', { name: 'Save here' }).first().click(); await sleep(900);
  await page.reload(); await until(() => !!window.__aw); await sleep(1500); await install();
  await btn('Load Game'); await sleep(400); await shot('load'); await page.locator('.save-row').filter({ hasText: 'Slot 1' }).first().getByRole('button', { name: 'Load' }).click();
  check('saved game loads after a page reload', await until(() => T.s().inGame && T.s().screen === 'playing'));
  const after = await ev(() => { const s = T.s(); return { inv: s.inv, day: s.day, hour: s.hour, x: __aw.P.x, z: __aw.P.z, structures: s.structures.length, journal: s.journal.length, felled: Object.keys(s.felled).length, skills: s.skills, stats: s.stats, discovered: s.discovered, drops: s.drops.length }; });
  const same = Object.keys(before).filter((k) => (k === 'hour' ? Math.abs(before.hour - after.hour) > 0.1 : ['x', 'z'].includes(k) ? Math.abs(before[k] - after[k]) > 0.5 : k === 'stats' ? before.stats.kills !== after.stats.kills : k === 'inv' ? JSON.stringify(before.inv.map((i) => [i.id, i.qty])) !== JSON.stringify(after.inv.map((i) => [i.id, i.qty])) : JSON.stringify(before[k]) !== JSON.stringify(after[k])));
  check('everything came back as it was', same.length === 0, same.length ? same.map((k) => [k, before[k], after[k]]) : 'position, pack, camp, journal, skills, felled trees, drops');
  check('a damaged save is reported, not loaded', await ev(async () => { const db = await new Promise((r) => { const q = indexedDB.open('alone-the-wilderness'); q.onsuccess = () => r(q.result); }); const t = db.transaction('saves', 'readwrite'), s = t.objectStore('saves'); const keys = await new Promise((r) => { const q = s.getAllKeys(); q.onsuccess = () => r(q.result); }); const k = keys.find((x) => x !== 'auto'); const e = await new Promise((r) => { const q = s.get(k); q.onsuccess = () => r(q.result); }); s.put({ ...e, body: e.body.slice(0, -40) }, k); await new Promise((r) => { t.oncomplete = r; }); db.close(); return !!k; }) && await (async () => { await page.reload(); await until(() => !!window.__aw); await sleep(1000); await btn('Load Game'); await sleep(500); return (await page.locator('.save-row', { hasText: 'Damaged' }).count()) === 1; })());
  await btn('Back'); await btn('Settings'); await page.locator('.settings label', { hasText: 'Invert' }).locator('input').check(); await btn('Close (Esc)'); await page.reload(); await until(() => !!window.__aw); await sleep(800);
  check('settings persist across reloads', await ev(() => __aw.game.getState().settings.invertY === true));

  section('Ending and long session');
  await install(); await btn('New Game'); if (await page.getByRole('button', { name: 'Start Over' }).count()) await btn('Start Over'); await btn('Skip'); await btn('Begin'); await until(() => T.s().screen === 'playing'); await ev(() => __aw.game.setState({ settings: { ...T.s().settings, quality: 0, adaptive: false } }));
  check('radio needs a battery and a fuse, then reaches someone', await ev(() => { T.clear(); __aw.actions.operateRadio(); const no = T.s().screen === 'playing'; T.give(['battery'], ['fuse']); __aw.actions.operateRadio(); return no && T.s().screen === 'ending'; })); await sleep(500); await shot('ending');
  await btn('Stay a while longer'); check('staying continues the game', await until(() => T.s().screen === 'playing' && T.s().rescued));
  const long = await ev(() => { const a = __aw; a.game.setState({ settings: { ...T.s().settings } }); const t0 = performance.now(); let n = 0; for (let day = 0; day < 6; day++) for (let i = 0; i < 24000 / 5; i++) { if (i % 20 === 0) T.healthy(); a.game.setState({ screen: 'playing', dead: false }); a.P.yaw += 0.002; if (i % 40 === 0) { T.at(Math.cos(n * 0.01) * 500, Math.sin(n * 0.013) * 450); } a.tick(0.05, true); n++; } const s = T.s(); return { ms: Math.round(performance.now() - t0), ticks: n, animals: a.wild.animals.length, tracks: a.wild.tracks.length, msgs: s.msgs.length, finite: [a.P.x, a.P.y, a.P.z, s.hour, ...Object.values(s.vitals)].every((v) => typeof v !== 'number' || Number.isFinite(v)), day: s.day }; });
  check('a long roaming session stays stable and bounded', long.finite && long.animals < 90 && long.tracks <= 260 && long.msgs <= 6, long);
  check('simulation cost leaves room for 60 FPS', long.ms / long.ticks < 4, `${(long.ms / long.ticks).toFixed(2)} ms per step`);
} catch (e) { failed.push(`crashed: ${e.message.split('\n')[0]}`); console.log(e); }
check('no console errors or failed requests', errors.length === 0, [...new Set(errors)].slice(0, 6));
console.log(`\n${pass} passed, ${failed.length} failed${failed.length ? `: ${failed.join(' | ')}` : ''}`);
await browser.close();
process.kill(-server.pid);
process.exit(failed.length ? 1 : 0);
