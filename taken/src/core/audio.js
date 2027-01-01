// Audio: sample playback on buses, positional sound, ambience beds, footsteps, and a generated score that follows tension.
import * as THREE from 'three';
import { BASE } from './assets.js';
import { clamp } from './util.js';
const VOL = { door_open: .7, door_close: .7, door_metal: .8, click: .35, hover: .12, confirm: .4, back: .35, heartbeat: .8, siren: .35, horn: .35, riser: .5, boom: .7, phone: .5, note: .4, typing: .5, tubeflick: .4 };
export class Audio {
  constructor() { this.ctx = null; this.buf = new Map(); this.vol = { master: .9, music: .55, sfx: .9, amb: .7, voice: 1 }; this.beds = new Map(); this.tension = 0; this.mood = 'menu'; this.loops = new Set(); }
  /** Must be called from a user gesture. */
  async start() {
    if (this.ctx) { if (this.ctx.state === 'suspended') await this.ctx.resume().catch(() => {}); return; } const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return; const c = this.ctx = new AC(); await c.resume().catch(() => {});
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 3; comp.connect(c.destination); this.master = c.createGain(); this.master.connect(comp); this.bus = {};
    for (const k of ['music', 'sfx', 'amb', 'voice']) { const g = this.bus[k] = c.createGain(); g.connect(this.master); } const len = 2.2 * c.sampleRate, ir = c.createBuffer(2, len, c.sampleRate); for (let ch = 0; ch < 2; ch++) { const d = ir.getChannelData(ch); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3.2); } this.rev = c.createConvolver(); this.rev.buffer = ir; this.revG = c.createGain(); this.revG.gain.value = .22; this.rev.connect(this.revG); this.revG.connect(this.master);
    this.apply(); this.score(); if (this.wantBeds) this.ambience(this.wantBeds);
  }
  apply() { if (!this.ctx) return; const t = this.ctx.currentTime; this.master.gain.setTargetAtTime(this.vol.master, t, .05); for (const k in this.bus) this.bus[k].gain.setTargetAtTime(this.vol[k], t, .05); }
  load(n) { if (!this.buf.has(n)) this.buf.set(n, fetch(BASE + `audio/${n}.mp3`).then(r => { if (!r.ok) throw new Error(n); return r.arrayBuffer(); }).then(b => this.ctx.decodeAudioData(b)).catch(() => null)); return this.buf.get(n); }
  async play(n, { vol = 1, rate = 1, pos = null, bus = 'sfx', loop = false, filter = null, ref = 1.6, delay = 0 } = {}) {
    if (!this.ctx) return null; const b = await this.load(n); if (!b) return null; const c = this.ctx, s = c.createBufferSource(), g = c.createGain(); s.buffer = b; s.loop = loop; s.playbackRate.value = rate * (loop ? 1 : .96 + Math.random() * .08); g.gain.value = vol * (VOL[n] ?? .6); let o = s; if (filter) { const f = c.createBiquadFilter(); f.type = filter[0]; f.frequency.value = filter[1]; f.Q.value = filter[2] ?? .8; o.connect(f); o = f; } o.connect(g); let out = g, pan = null;
    if (pos) { pan = c.createPanner(); pan.panningModel = 'equalpower'; pan.distanceModel = 'inverse'; pan.refDistance = ref; pan.rolloffFactor = 1.25; pan.positionX.value = pos.x; pan.positionY.value = pos.y ?? 1; pan.positionZ.value = pos.z; g.connect(pan); out = pan; } out.connect(this.bus[bus]); if (bus === 'sfx') g.connect(this.rev); s.start(c.currentTime + delay);
    const h = { s, g, pan, stop: (f = .25) => { const t = c.currentTime; g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, f / 3); try { s.stop(t + f + .1); } catch {} this.loops.delete(h); }, move: p => { if (pan) { pan.positionX.value = p.x; pan.positionY.value = p.y; pan.positionZ.value = p.z; } } }; if (loop) this.loops.add(h); return h;
  }
  listen(cam) { if (!this.ctx) return; const l = this.ctx.listener, p = cam.position, f = this._f ??= new THREE.Vector3(); cam.getWorldDirection(f); if (l.positionX) { l.positionX.value = p.x; l.positionY.value = p.y; l.positionZ.value = p.z; l.forwardX.value = f.x; l.forwardY.value = f.y; l.forwardZ.value = f.z; l.upX.value = 0; l.upY.value = 1; l.upZ.value = 0; } else { l.setPosition(p.x, p.y, p.z); l.setOrientation(f.x, f.y, f.z, 0, 1, 0); } }
  step(surface, pos, vol = 1) { const k = ['wood', 'concrete', 'carpet', 'grass'].includes(surface) ? surface : 'concrete'; this.play(`step_${k}_${Math.floor(Math.random() * 4)}`, { vol: vol * .5, pos }); }
  /** Cross-fades to a set of looping beds: {name: volume}. */
  async ambience(set) {
    this.wantBeds = set; if (!this.ctx) return; for (const [n, h] of this.beds) if (!(n in set)) { h.then(q => q?.stop(1.4)); this.beds.delete(n); }
    for (const n in set) { if (this.beds.has(n)) { const v = set[n]; this.beds.get(n).then(q => q?.g.gain.setTargetAtTime(v, this.ctx.currentTime, .6)); } else { const p = this.play(n, { loop: true, bus: 'amb', vol: 0 }); this.beds.set(n, p); p.then(q => { q?.g.gain.setTargetAtTime(set[n], this.ctx.currentTime, .9); }); } }
  }
  silence() { for (const h of [...this.loops]) h.stop(.3); this.beds.clear(); this.wantBeds = null; }

  /* ---- generated score: low strings, pulse, piano fragments ---- */
  score() {
    const c = this.ctx, M = this.bus.music, lp = this.lp = c.createBiquadFilter(); lp.type = 'lowpass'; lp.frequency.value = 500; lp.connect(M); const rv = c.createGain(); rv.gain.value = .5; lp.connect(rv); rv.connect(this.rev); this.pads = [];
    for (let i = 0; i < 4; i++) { const g = c.createGain(); g.gain.value = 0; g.connect(lp); const os = [-5, 4].map(d => { const o = c.createOscillator(); o.type = 'sawtooth'; o.detune.value = d; o.frequency.value = 55; const q = c.createGain(); q.gain.value = .5; o.connect(q); q.connect(g); o.start(); return o; }); this.pads.push({ g, os }); }
    this.beat = 0; this.next = c.currentTime + .2; this.timer = setInterval(() => this.tick(), 90);
  }
  tick() {
    const c = this.ctx; if (!c || c.state !== 'running') return; while (this.next < c.currentTime + .3) { this.bar(this.next); this.next += 60 / (62 + this.tension * 34) / 2; this.beat++; }
  }
  bar(t) {
    const T = this.tension, moods = { menu: [[38, 45, 53, 57], [36, 43, 51, 55], [34, 41, 50, 53], [33, 40, 49, 52]], calm: [[38, 45, 50, 57], [34, 41, 50, 53], [41, 48, 53, 57], [36, 43, 48, 55]], tense: [[38, 45, 50, 53], [38, 44, 50, 53], [37, 44, 49, 52], [38, 45, 51, 53]], sad: [[41, 48, 56, 60], [36, 43, 51, 55], [34, 46, 50, 53], [39, 46, 51, 55]], hope: [[41, 48, 53, 57], [36, 43, 52, 55], [38, 45, 50, 57], [34, 46, 50, 53]] }, P = moods[this.mood] || moods.calm, f = m => 440 * Math.pow(2, (m - 69) / 12), b = this.beat; this.lp.frequency.setTargetAtTime(320 + T * 1100, t, .8);
    if (b % 16 === 0) { const ch = P[(b / 16) % P.length]; this.chord = ch; this.pads.forEach((p, i) => { p.os.forEach(o => o.frequency.setTargetAtTime(f(ch[i]), t, .35)); p.g.gain.setTargetAtTime([.05, .035, .02, .016][i] * (.8 + T * .5), t, 1.2); }); }
    const ch = this.chord || P[0], hit = (m, v, d, type = 'triangle') => { const o = this.ctx.createOscillator(), g = this.ctx.createGain(); o.type = type; o.frequency.value = f(m); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .008); g.gain.exponentialRampToValueAtTime(.0004, t + d); o.connect(g); g.connect(this.bus.music); g.connect(this.rev); o.start(t); o.stop(t + d + .05); };
    if (T < .55 && (b % 16 === 2 || (b % 16 === 9 && Math.random() < .6) || (b % 16 === 12 && Math.random() < .4))) { const m = ch[1 + Math.floor(Math.random() * 3)] + 24; hit(m, .05, 3.2); hit(m + 12, .012, 2); } if (T > .3) hit(ch[0], .11 * T, .24, 'sine'); if (T > .62 && b % 2 === 0) { hit(ch[0] - 12, .2 * T, .34, 'sine'); if (b % 8 === 6) hit(ch[2] + 24, .035, .18, 'square'); }
  }
  set(mood, tension) { if (mood) this.mood = mood; if (tension !== undefined) this.tension = clamp(tension); }
  sting(k = 'boom') { this.play(k, { bus: 'music', vol: .8 }); }
}
