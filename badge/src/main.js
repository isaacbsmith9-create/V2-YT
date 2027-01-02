// BADGE: boot, game state and the frame loop.
import * as THREE from 'three';
import { Engine, G, QUALITY } from './engine.js';
import { loadTextures } from './materials.js';
import { buildCity } from './city/city.js';
import { uSigT } from './city/props.js';
import { streetAt, LIMIT } from './city/layout.js';
import { Fleet, SPECS, uDash } from './vehicles.js';
import { Cast, CIVILIANS } from './characters.js';
import { World } from './physics.js';
import { Traffic, Crowd, parkCars } from './traffic.js';
import { Player, CameraRig } from './player.js';
import { Input } from './input.js';
import { Sound } from './audio.js';
import { UI } from './ui.js';
import { makeRain } from './rain.js';
import { makeGrass } from './city/grass.js';

const clamp = THREE.MathUtils.clamp, lerp = THREE.MathUtils.lerp, $ = s => document.querySelector(s), V3 = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const store = { get(k) { try { return JSON.parse(localStorage.getItem('badge.' + k)); } catch { return null; } }, set(k, v) { try { localStorage.setItem('badge.' + k, JSON.stringify(v)); } catch { } } };
const SKY = { clear: [.34, 0], cloudy: [.56, 0], overcast: [.93, 0], rain: [.97, 1] };
const START = { x: 20.6, z: -14.6, yaw: -2.05, cx: 17.5, cz: -19.5, cyaw: Math.PI / 2 };
const S = Object.assign({ quality: 'auto', weather: 'clear', hour: 17.55, flow: 1, fov: 55, vol: .8, sens: 1, invert: false, fps: false }, store.get('settings')); if (!(S.hour >= 0 && S.hour < 24)) S.hour = 17.55;

const mobile = matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 900;
function autoQuality() { // first guess from the GPU name; frame timing corrects it while playing
  let n = ''; try { const g = document.createElement('canvas').getContext('webgl2'), e = g.getExtension('WEBGL_debug_renderer_info'); n = g.getParameter(e ? e.UNMASKED_RENDERER_WEBGL : g.RENDERER); g.getExtension('WEBGL_lose_context')?.loseContext(); } catch { }
  if (mobile) return 'low'; if (/swiftshader|llvmpipe|software/i.test(n)) return 'low'; if (/intel|mali|adreno|powervr|radeon\(tm\) graphics|vega \d/i.test(n)) return 'medium'; return 'high';
}
const FOLK = mobile ? CIVILIANS.slice(0, 7) : CIVILIANS; // phones get a smaller cast to save memory
const fail = m => { $('#load p').textContent = m; $('.bar').style.display = 'none'; };

async function boot(resume) {
  if (!document.createElement('canvas').getContext('webgl2')) return fail('This browser has WebGL 2 turned off, and Badge cannot draw without it. Try an up-to-date Chrome, Edge, Firefox or Safari.');
  const ui = new UI(S), q0 = S.quality === 'auto' ? autoQuality() : S.quality; let done = 0; const total = 22 + 12 + FOLK.length + 11 + 16, tick = (n = 1, t) => { done += n; ui.progress(Math.min(1, done / total), t); };
  const E = new Engine($('#c'), q0); E.r.getContext().canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); document.body.dataset.s = 'load'; fail('The graphics driver stopped responding. Reload the page, and pick a lower graphics setting if it happens again.'); });
  const fleet = new Fleet(E.scene), cast = new Cast(E.scene), max = QUALITY.ultra; ui.progress(.01, 'Loading surfaces');
  const [tx] = await Promise.all([loadTextures(E.q.aniso, () => tick(1, 'Loading surfaces')), cast.load(FOLK, () => tick(1, 'Calling in the shift'))]); await fleet.load(tx, { hi: { police: 5, suv: 4, sedan: 5, van: 3 }, lo: { police: 8, suv: 90, sedan: 110, van: 60 } }, () => tick(1, 'Fuelling the cars'));
  await Promise.all(['500 20px "Barlow Condensed"', '600 20px "Barlow Condensed"', '700 20px "Barlow Condensed"'].map(f => document.fonts?.load(f))).catch(() => { }); fleet.rearDecal();
  ui.progress(done / total, 'Building the Civic Center'); await new Promise(r => setTimeout(r, 20)); const city = await buildCity(E.scene, tx, E.q); E.hideInRefl.push(...city.hideInRefl); tick(10, 'Building the Civic Center');

  const world = new World(city); parkCars(fleet, city, world, { parked: .5 });
  const hero = fleet.add({ type: 'police', hero: true, pos: V3(START.cx, 0, START.cz), col: new THREE.Vector4(.006, .006, .008, .1), B: [0, 0, 0, 0] }), player = new Player(cast, hero, SPECS.police, world), body = player.body, rig = new CameraRig(E.camera, world), traffic = new Traffic(fleet, E.q.cars), crowd = new Crowd(cast, E.q.peds, FOLK), rain = makeRain(), grass = makeGrass(city); E.scene.add(rain, grass); E.hideInRefl.push(rain, grass);
  const input = new Input($('#c'), $('#touch')), snd = new Sound(); input.sens = S.sens; input.invert = S.invert; snd.vol = S.vol; rig.base = S.fov; document.body.classList.toggle('touch', input.touch); ui.touch = input.touch; ui.plate(city);
  player.onStep = v => snd.step(v, G.uWet.value); E.onStreetEnv = t => { const m = city.mats.glass, first = !m.envMap; m.envMap = t; if (first) m.needsUpdate = true; };

  // ------------------------------------------------------------ world clock and sky
  const sky = { cover: SKY[S.weather][0], rain: SKY[S.weather][1], wet: SKY[S.weather][1] }; let lit = -99, envAt = -99, probeAt = -99, lw = '';
  function weather(dt, force) {
    const [c, r] = SKY[S.weather], k = force ? 1 : 1 - Math.exp(-dt * .5); sky.cover = lerp(sky.cover, c, k); sky.rain = lerp(sky.rain, r, k); if (sky.rain < .004) sky.rain = 0; sky.wet = force ? r : clamp(sky.wet + (r ? dt * .12 : -dt * .035), 0, 1); rain.visible = sky.rain > .01; const key = [sky.cover, sky.rain, sky.wet].map(v => v.toFixed(2)).join();
    if (force || key !== lw || Math.abs(S.hour - lit) > .012) { lw = key; lit = S.hour; E.hour = S.hour; E.weather = { ...sky }; E.applyTime(); const sum = S.hour + sky.cover * 3; if (force || Math.abs(sum - envAt) > .12) { envAt = sum; E.skyEnv(); } if (force || Math.abs(sum - probeAt) > .5) { probeAt = sum; if (force) { E.probeStart(V3(4, 14, -40)); while (E.probe) E.probeStep(); } else E.probeStart(V3(4, 14, -40)); } }
  }

  // ------------------------------------------------------------ cruiser equipment
  const gear = { bar: 0, siren: 0, heads: 0 }; // heads: 0 auto, 1 on, 2 off
  const headsOn = () => gear.heads === 1 || gear.heads === 0 && (G.uNight.value > .12 || sky.rain > .3 || sky.cover > .9 && G.uDayIn.value < .7);
  const pulse = (t, n) => { const f = ((t % 1) + 1) % 1; return f < .5 && (f * n * 2) % 1 > .25 ? 1 : 0; }, HP = G.uHP.value, HD = G.uHD.value, st = G.uStrobe.value, fv = V3(), cv = V3();
  function equipment() {
    const on = headsOn(), run = player.mode === 'car' || player.mode === 'exit'; hero.A[0] = on ? 1 : 0; hero.A[1] = run && (body.brk > .06 || body.hand) ? 1 : 0; hero.B[0] = gear.bar; hero.B[1] = body.rev && run ? 1 : 0; uDash.value.set(Math.abs(body.fwd) * 2.237, clamp(body.rpm / 7000, 0, 1), body.gear + 1, on ? 1 : 0); traffic.lights = G.uNight.value > .12 || sky.rain > .3;
    // emergency light spill, in step with the lamps themselves
    if (gear.bar) { const t = (G.uTime.value % 4096) * 1.75 + hero.B[2]; const r = gear.bar > 1 ? pulse(t, 2) : (t * .55 % 1 > .5 ? 1 : 0), b = gear.bar > 1 ? pulse(t + .5, 2) : ((t * .55 + .5) % 1 > .5 ? 1 : 0), w = gear.bar > 1 ? pulse(t * 2, 3) * .18 : 0; st.set(r * 1.0 + b * .05 + w, r * .04 + b * .16 + w, r * .03 + b * 1.0 + w, lerp(.7, 2.0, G.uNight.value)); G.uStrobePos.value.set(hero.pos.x, 2.1, hero.pos.z); } else st.w = 0;
    // headlight pools from the cruiser and its nearest neighbours
    let n = 0; const put = (c, len) => { fv.set(1, 0, 0).applyQuaternion(c.quat); HP[n].set(c.pos.x + fv.x * len, .82, c.pos.z + fv.z * len, 5.2); HD[n].set(fv.x, -.03, fv.z, 0).normalize(); n++; }; if (G.uNight.value > .03) { if (on) put(hero, 2.7); if (traffic.lights) { const near = traffic.cars.map(o => [o, (o.obb.x - E.camera.position.x) ** 2 + (o.obb.z - E.camera.position.z) ** 2]).sort((a, b) => a[1] - b[1]); for (const [o, d] of near) { if (n > 5 || d > 9000) break; put(o.car, o.sp.len + .1); } } } for (; n < 6; n++) HP[n].w = 0;
  }

  // ------------------------------------------------------------ menu camera moves
  const shots = [ // from, to, look from, look to, fov, seconds
    [[11.2, 1.05, -25.6], [9.4, 1.35, -21.6], [18.6, 1.25, -17.0], [18.4, 1.35, -16.4], 38, 11], [[-66, 1.7, 6], [-58, 2.0, 1.5], [-44, 4.4, -16.4], [-40, 6, -24], 46, 10], [[6.5, 2.1, 60], [6.5, 2.6, 46], [12, 9, -60], [12, 9, -60], 42, 10], [[-92, 1.5, -58], [-92, 1.9, -47], [-106, 6, -20], [-108, 7, -14], 52, 10], [[-20, 26, 60], [-4, 30, 50], [6, 10, -60], [14, 12, -60], 48, 12], [[104, 2.2, 30.6], [88, 2.2, 31.0], [20, 7, 33], [10, 7, 33], 40, 10]];
  let sh = 0, shT = 0; const fade = $('#fade'), setFade = v => { fade.style.opacity = v; };
  function cine(dt) { const s = shots[sh], dur = s[5]; shT += dt; const k = clamp(shT / dur, 0, 1), L = (a, b, o) => o.set(lerp(a[0], b[0], k), lerp(a[1], b[1], k), lerp(a[2], b[2], k)); L(s[0], s[1], E.camera.position); E.camera.near = .1; E.camera.fov = s[4] * (innerWidth < innerHeight ? 1.35 : 1); E.camera.lookAt(L(s[2], s[3], cv)); E.camera.updateProjectionMatrix(); setFade(clamp(Math.max(1 - shT / .9, 1 - (dur - shT) / .7), 0, 1)); if (shT > dur) { shT = 0; sh = (sh + 1) % shots.length; } }

  // ------------------------------------------------------------ state changes
  let state = 'menu', idleT = 0, told = {}; const save = () => ({ v: 1, x: player.p.x, z: player.p.z, yaw: player.yaw, cx: body.x, cz: body.z, cyaw: body.yaw, in: player.mode === 'car', hour: S.hour, weather: S.weather }), ok = s => s && s.v === 1 && [s.x, s.z, s.yaw, s.cx, s.cz, s.cyaw].every(Number.isFinite) && s.cx > LIMIT.x0 && s.cx < LIMIT.x1 && s.cz > LIMIT.z0 && s.cz < LIMIT.z1;
  const saved = () => { const s = resume?.v ? resume : store.get('patrol'); return ok(s) ? s : null; }, persist = () => { if (state !== 'menu') store.set('patrol', save()); store.set('settings', S); }; ui.canContinue = !!saved();
  const go = s => { state = s; ui.show(s); input.press.clear(); input.on = s === 'play' || s === 'photo'; if (!input.on) { input.unlock(); input.drop(); } snd.mute(s === 'pause' || s === 'map'); };
  function place(s) { player.spawn(s.x, s.z, s.yaw, s.cx, s.cz, s.cyaw); body.obb.x = body.x; body.obb.z = body.z; body.obb.a = body.yaw; if (s.in) { player.mode = 'car'; player.sit = 1; } gear.bar = gear.siren = 0; rig.yaw = s.in ? s.cyaw - Math.PI / 2 : s.yaw + Math.PI; rig.pitch = -.10; rig.idle = 0; rig.snap(); }
  function begin(s, fresh) { snd.start(); place(s); setFade(1); go('play'); input.lock(); idleT = 0; let t = 0; fadeIn = .9; if (fresh) { told = {}; setTimeout(() => state === 'play' && ui.radio('Dispatch', 'Unit 214, you are clear for patrol. Your cruiser is at the curb in front of headquarters.', 8), 1800); } }
  let fadeIn = 0;
  Object.assign(ui.cb, { play: () => begin(START, true), continue: () => { const s = saved(); if (s) { if (s.hour >= 0 && s.hour < 24) S.hour = s.hour; if (SKY[s.weather]) S.weather = s.weather; ui.sync('hour'); ui.sync('weather'); weather(0, true); } begin(s || START, !s); }, resume: () => { go('play'); input.lock(); }, reset: () => begin(START, false), quit: () => { persist(); ui.canContinue = true; resume = null; state = 'menu'; place(START); sh = shT = 0; go('menu'); gear.bar = 1; }, photo: () => { photoFrom(); go('photo'); input.lock(); }, click: () => snd.click(), radio: () => snd.squelch(),
    set: (k, v) => { if (k === 'quality') { pin = v !== 'auto'; setQ(v === 'auto' ? autoQuality() : v); } else if (k === 'vol') snd.volume(v); else if (k === 'sens') input.sens = v; else if (k === 'invert') input.invert = v; else if (k === 'fov') rig.base = v; else if (k === 'hour') weather(0, false); persist(); } });
  $('#mapx').onclick = () => ui.cb.resume(); $('#photox').onclick = () => ui.cb.resume(); input.onUnlock = () => { if (state === 'play') { persist(); go('pause'); } else if (state === 'photo') go('pause'); }; document.addEventListener('visibilitychange', () => { if (document.hidden && state === 'play') { persist(); go('pause'); } }); addEventListener('pagehide', persist); window.claude?.hot?.snapshot?.(() => state === 'menu' ? {} : save());
  const free = { p: V3(), yaw: 0, pitch: 0, fov: 50 }, photoFrom = () => { free.p.copy(E.camera.position); const d = E.camera.getWorldDirection(cv); free.yaw = Math.atan2(-d.x, -d.z); free.pitch = Math.asin(clamp(d.y, -1, 1)); free.fov = E.camera.fov; player.firstPerson(false); fleet.cockpit(false); };

  // ------------------------------------------------------------ performance governor
  let pin = S.quality !== 'auto', ema = 16, slow = 0, fast = 0, govT = 0; const order = ['low', 'medium', 'high', 'ultra'];
  function setQ(n) { if (n === E.qName) return; E.setQuality(n); traffic.setCount(E.q.cars); crowd.setCount(E.q.peds); E.resize(true); ema = 16; slow = fast = 0; govT = -2; }
  function govern(ms, dt) { ema = lerp(ema, Math.min(ms, 120), .06); govT += dt; if (govT < 1.2) return; if (ema > 21) { slow += dt; fast = 0; } else if (ema < 14.5) { fast += dt; slow = 0; } else slow = fast = 0; if (slow > .7) { slow = 0; if (E.dyn > .62) { E.dyn = Math.max(.6, E.dyn - .1); E.resize(true); } else if (!pin && ema > 27) { const i = order.indexOf(E.qName); if (i > 0) setQ(order[i - 1]); } } if (fast > 5 && E.dyn < 1) { fast = 0; E.dyn = Math.min(1, E.dyn + .1); E.resize(true); } }

  // ------------------------------------------------------------ simulation
  const none = { mx: 0, my: 0, thr: 0, brk: 0, steer: 0, hand: false, horn: false, lx: 0, ly: 0 }, idleDrive = { thr: 0, brk: 0, steer: 0, hand: true };
  function simulate(dt, I) {
    uSigT.value = (uSigT.value + dt) % 30; traffic.t = (traffic.t || 0) + dt; const obbs = traffic.obbs, drive = player.mode === 'car';
    body.step(dt, drive ? I : idleDrive, world, obbs, sky.wet); if (body.impact > .9) { snd.hit(body.impact); rig.shake = Math.min(1.4, body.impact * .16); if (body.impact > 1.2) for (const o of traffic.cars) if (Math.hypot(o.obb.x - body.x, o.obb.z - body.z) < 5.6) { o.hz = 9; o.v *= .3; } }
    const m0 = player.mode, d0 = player.doorT; player.update(dt, I, rig.yaw, obbs); if (d0 === 0 && player.doorT > 0) snd.door(false); if (d0 > 0 && player.doorT === 0) snd.door(true); if (m0 === 'enter' && player.mode === 'car') { rig.idle = 9; if (!told.car && state === 'play') { told.car = 1; ui.radio('Dispatch', input.touch ? '214, show you mobile. Lights and siren are on the right side of your screen.' : '214, show you mobile. Q works the lightbar, E the siren, C puts you behind the wheel.', 9); } }
    const moving = body.speed > .5; traffic.update(dt, { x: body.x, z: body.z, yaw: body.yaw, speed: body.speed }, crowd.peds, gear.bar > 1 && drive); crowd.update(dt, E.camera, { x: body.x, z: body.z, vx: body.vx, vz: body.vz }, moving ? body.speed : 0);
  }
  function play(dt) {
    const I = input.poll(dt, player.mode === 'car'); if (I.pause) { persist(); return go('pause'); } if (I.map) return go('map'); if (I.photo) { photoFrom(); return go('photo'); } const car = player.mode === 'car';
    if (I.use) { if (player.toggle() === 'blocked') ui.radio('Cruiser', 'Something is blocking your door. Move the car a little.', 4); } if (car) { if (I.lights) { gear.bar = (gear.bar + 1) % 3; snd.click(); if (!gear.bar) gear.siren = 0; } if (I.siren) { gear.siren = (gear.siren + 1) % 3; snd.click(); if (gear.siren && gear.bar < 2) gear.bar = 2; } if (I.head) { gear.heads = headsOn() ? 2 : 1; snd.click(); } if (I.cam) rig.mode ^= 1; } else if (player.mode === 'exit') gear.siren = 0;
    rig.look(I.lx, I.ly); simulate(dt, I); rig.update(dt, player); fleet.cockpit(car && rig.mode === 1);
    const P = player.pos, near = player.nearCar(); ui.flag('near', near); if (near) ui.prompt(input.device === 'pad' ? 'Y' : 'F', 'Get in'); else if (car && body.speed < .6 && !I.thr && (idleT += dt) > 3.5) ui.prompt(input.device === 'pad' ? 'Y' : 'F', 'Get out'); else ui.prompt(); if (body.speed > 1) idleT = 0; const heading = player.mode === 'foot' ? player.yaw - Math.PI / 2 : body.yaw;
    ui.hud({ street: streetAt(P.x, P.z), hour: S.hour, car, mph: Math.round(Math.abs(body.fwd) * 2.237), gear: body.rev ? 'R' : body.speed < .2 && !I.thr ? 'P' : 'D' + (body.gear + 1), rpm: clamp(body.rpm / 6500, 0, 1), bar: gear.bar, siren: gear.siren, heads: headsOn(), fps: S.fps ? `${Math.round(1000 / ema)} fps, ${E.qName}, ${Math.round(E.pr * 100)}%` : '' }); if (E.frame % 2) ui.mini(P.x, P.z, heading, rig.yaw, player.mode === 'foot' ? { x: body.x, z: body.z, yaw: body.yaw } : null, body.speed);
    return I;
  }
  function photo(dt) { const I = input.poll(dt, false); if (I.photo || I.pause) return go(I.pause ? 'pause' : 'play'); free.yaw -= I.lx * .7; free.pitch = clamp(free.pitch - I.ly * .7, -1.5, 1.5); free.fov = clamp(free.fov + I.wheel * 2.5, 14, 90); const v = (I.sprint ? 22 : 5) * dt, s = Math.sin(free.yaw), c = Math.cos(free.yaw), cp = Math.cos(free.pitch); free.p.x += (s * cp * I.my + c * I.mx) * v; free.p.z += (c * cp * I.my - s * I.mx) * v; free.p.y = clamp(free.p.y - Math.sin(free.pitch) * I.my * v + I.up * v, .25, 160); free.p.x = clamp(free.p.x, LIMIT.x0 - 60, LIMIT.x1 + 60); free.p.z = clamp(free.p.z, LIMIT.z0 - 60, LIMIT.z1 + 60); const C = E.camera; C.position.copy(free.p); C.near = .1; C.fov = free.fov; C.rotation.set(free.pitch, free.yaw, 0, 'YXZ'); C.updateProjectionMatrix(); }

  // eye adaptation: open up a little in building shade and inside the cabin
  let adapt = 1, adT = 0, shade = 0; function exposure(dt) { adT -= dt; if (adT < 0) { adT = .25; const c = E.camera.position, d = G.uSunDir.value; shade = G.uNight.value > .5 || world.ray(c.x, c.y, c.z, c.x + d.x * 150, c.y + d.y * 150, c.z + d.z * 150) < .999 ? 1 : 0; } const day = 1 - G.uNight.value, cab = state === 'play' && player.mode === 'car' && rig.mode === 1; adapt = lerp(adapt, 1 + shade * .30 * day + (cab ? .16 : 0), 1 - Math.exp(-dt * 1.3)); E.expMul = adapt; }

  const old = V3(); let last = performance.now(), saveT = 0, auto = true;
  function frame(dt) {
    let I = none; if (state === 'menu' || (ui.screen === 'settings' || ui.screen === 'controls') && ui.back === 'menu') { simulate(dt, none); cine(dt); } else if (state === 'play') { I = play(dt) || none; if (fadeIn > 0) { fadeIn -= dt; setFade(clamp(fadeIn / .9, 0, 1)); } saveT += dt; if (saveT > 8) { saveT = 0; persist(); } } else if (state === 'photo') photo(dt); else input.poll(dt, false);
    if (state === 'map' && ui.screen === 'map') { const P = player.pos; ui.big(P.x, P.z, player.mode === 'foot' ? player.yaw - Math.PI / 2 : body.yaw, player.mode === 'foot' ? { x: body.x, z: body.z, yaw: body.yaw } : null); }
    const live = state === 'play' || state === 'menu'; if (live && S.flow) S.hour = (S.hour + dt * S.flow / 3600) % 24; weather(dt, false); equipment(); fleet.update(E.camera); if (E.frame % 3 === 0) E.probeStep();
    const cock = state === 'play' && player.mode === 'car' && rig.mode === 1; rain.userData.vel.copy(E.camera.position).sub(old).divideScalar(Math.max(dt, .004)).clampLength(0, 45); rain.userData.inside.value = cock ? 1 : 0; old.copy(E.camera.position);
    if (snd.ctx && live) { const c = E.camera.position, near = traffic.cars.map(o => ({ x: o.obb.x, z: o.obb.z, v: o.v, a: o.a, d: (o.obb.x - c.x) ** 2 + (o.obb.z - c.z) ** 2 })).sort((a, b) => a.d - b.d).slice(0, 3); snd.update({ cam: c, fwd: E.camera.getWorldDirection(cv), inCar: player.mode === 'car', cockpit: cock, run: player.mode === 'car' ? 1 : clamp(1 - Math.hypot(c.x - body.x, c.z - body.z) / 24, 0, 1) * .5, rpm: body.rpm, thr: body.thr, speed: body.speed, slip: body.slip, siren: gear.siren, horn: I.horn && player.mode === 'car', rain: sky.rain, wet: sky.wet, night: G.uNight.value, height: c.y, cars: near }); }
    exposure(dt); E.render(live ? dt : 0);
  }
  function loop(now) { requestAnimationFrame(loop); if (!auto) return; const ms = now - last; last = now; E.resize(); if (ms < 400) govern(ms, ms / 1000); frame(clamp(ms / 1000, .001, .05)); }

  place(START); gear.bar = 1; weather(0, true); E.initPost(); cine(.01); equipment(); fleet.update(E.camera); ui.progress(.97, 'Lighting the streets'); await new Promise(r => setTimeout(r, 30)); try { E.r.setRenderTarget(E.composer.inputBuffer); await E.r.compileAsync(E.scene, E.camera); } catch { } E.r.setRenderTarget(null); frame(.016); ui.progress(1);
  window.BADGE = { E, G, S, player, body, rig, traffic, crowd, fleet, world, city, gear, ui, input, snd, sky, begin, go, place, weather, START, setQ, THREE, get state() { return state; }, manual() { auto = false; }, step(n = 1, dt = .033) { for (let i = 0; i < n; i++) frame(dt); E.r.getContext().finish(); return { ...E.r.info.render }; }, sim(n, dt = .033, I = none) { for (let i = 0; i < n; i++) simulate(dt, { ...none, ...I }); }, shot(i, t = 1) { sh = i; shT = t; } };
  go('menu'); requestAnimationFrame(t => { last = t; loop(t); }); console.log('[badge] ready', E.qName); window.__ready = 1;
}
const hot = window.claude?.hot, start = d => boot(d).catch(e => { console.error(e); window.__failed = 1; fail('Badge could not finish loading. Reload the page to try again.'); }); hot?.ready ? hot.ready(start) : start(hot?.data ?? {});
