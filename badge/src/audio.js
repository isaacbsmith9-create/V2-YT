// All sound is synthesised at load: engine, siren, tyres, rain, city bed, footsteps and doors.
const clamp = (v, a, b) => Math.max(a, Math.min(b, v)), lerp = (a, b, t) => a + (b - a) * t;

export class Sound {
  constructor() { this.ctx = null; this.vol = .8; this.siren = 0; this.stepN = 0; }

  /** must be called from a click or key press */
  start() {
    if (this.ctx) { this.ctx.resume?.().catch(() => { }); return; }
    const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
    let c; try { c = this.ctx = new AC(); } catch { return; }
    c.resume?.().catch(() => { });
    const comp = c.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 5; comp.connect(c.destination);
    this.master = this.gain(0, comp); this.master.gain.setTargetAtTime(this.vol, c.currentTime, .6);
    this.ext = c.createBiquadFilter(); this.ext.type = 'lowpass'; this.ext.frequency.value = 18000; this.ext.connect(this.master); // muffled from inside the car
    this.verb = c.createConvolver(); this.verb.buffer = this.impulse(1.9); const vg = this.gain(.55, this.ext); this.verb.connect(vg);
    this.noiseBuf = this.noise(3); this.brownBuf = this.noise(5, true);
    this.buildEngine(); this.buildSiren(); this.buildBeds();
  }
  gain(v, to) { const g = this.ctx.createGain(); g.gain.value = v; if (to) g.connect(to); return g; }
  buf(sec, fn) { const r = this.ctx.sampleRate, b = this.ctx.createBuffer(1, Math.round(sec * r), r), d = b.getChannelData(0); fn(d, r); return b; }
  noise(sec, brown) { return this.buf(sec, d => { let l = 0; const n = d.length, x = 4000; for (let i = 0; i < n; i++) { const w = Math.random() * 2 - 1; l = brown ? (l + .02 * w) / 1.02 : w; d[i] = brown ? l * 3.4 : w * .6; } for (let i = 0; i < x; i++) { const t = i / x; d[i] = d[i] * t + d[n - x + i] * (1 - t); } }); }
  impulse(sec) { const r = this.ctx.sampleRate, b = this.ctx.createBuffer(2, sec * r, r); for (let k = 0; k < 2; k++) { const d = b.getChannelData(k); let l = 0; for (let i = 0; i < d.length; i++) { const t = i / r; l += (Math.random() * 2 - 1 - l) * .35; d[i] = l * Math.exp(-t * 3.6) * (t < .012 ? t / .012 : 1) * .5; } for (const e of [.041, .083, .142, .21]) { const i = Math.round((e + k * .009) * r); d[i] += .5 * (1 - e * 3); } } return b; }
  loop(buffer, to, rate = 1) { const s = this.ctx.createBufferSource(); s.buffer = buffer; s.loop = true; s.playbackRate.value = rate; s.connect(to); s.start(0, Math.random() * buffer.duration * .5); return s; }
  filt(type, f, q, to) { const b = this.ctx.createBiquadFilter(); b.type = type; b.frequency.value = f; b.Q.value = q; b.connect(to); return b; }

  /** V6 firing pulses at 2000 rpm, rendered as a seamless loop and pitched by engine speed */
  buildEngine() {
    const cycles = 10, sec = cycles * 2 * 60 / 2000, amp = [1, .84, .95, .78, 1.02, .88];
    const make = (bright, rough) => this.buf(sec, (d, r) => {
      const n = d.length, fires = cycles * 6; for (let k = 0; k < fires; k++) {
        const at = (k + (k % 2 ? .035 : 0)) / fires * n, a = amp[k % 6] * (1 + (Math.random() - .5) * .10), len = r * .05; for (let i = 0; i < len; i++) { const t = i / r, e = Math.exp(-t * lerp(85, 150, bright)) * (1 - Math.exp(-t * 2600)); const s = Math.sin(6.283 * 92 * t) + .62 * Math.sin(6.283 * 187 * t + .6) + bright * .5 * Math.sin(6.283 * 430 * t + 1.1) + bright * .28 * Math.sin(6.283 * 910 * t) + rough * (Math.random() * 2 - 1); d[Math.floor(at + i) % n] += s * e * a * .5; }
      }
    });
    this.eLow = make(.1, .10); this.eHigh = make(1, .42);
    const bus = this.eng = this.gain(0, this.master); this.eLp = this.filt('lowpass', 900, .5, bus); this.eg1 = this.gain(1, this.eLp); this.eg2 = this.gain(0, this.eLp); this.e1 = this.loop(this.eLow, this.eg1); this.e2 = this.loop(this.eHigh, this.eg2);
    this.tyG = this.gain(0, this.ext); this.ty = this.filt('bandpass', 980, 6, this.tyG); const t2 = this.filt('bandpass', 1480, 9, this.tyG); this.loop(this.noiseBuf, this.ty); this.loop(this.noiseBuf, t2, .9);
    this.roG = this.gain(0, this.master); this.ro = this.filt('lowpass', 380, .3, this.roG); this.loop(this.noiseBuf, this.ro, .8);
    this.wiG = this.gain(0, this.master); this.loop(this.noiseBuf, this.filt('bandpass', 620, .5, this.wiG), .7);
    this.spG = this.gain(0, this.ext); this.loop(this.noiseBuf, this.filt('highpass', 2400, .3, this.spG), .9);
    // nearby traffic: three positional engines handed to whichever cars are closest
    this.near = [0, 1, 2].map(() => { const p = this.pan(5, 1.5, this.ext), g = this.gain(0, p), l = this.filt('lowpass', 520, .4, g), s = this.loop(this.eLow, l, .5), n = this.gain(0, g); this.loop(this.noiseBuf, this.filt('bandpass', 700, .6, n), .8); return { p, g, s, n }; });
  }
  pan(ref, roll, to) { const p = this.ctx.createPanner(); p.panningModel = 'equalpower'; p.distanceModel = 'inverse'; p.refDistance = ref; p.rolloffFactor = roll; p.connect(to); return p; }
  /** electronic siren: horn-loaded square wave sweeping between 620 and 1480 Hz */
  buildSiren() {
    const sweep = (period, up, reps) => this.buf(period * reps, (d, r) => { const n = d.length; let ph = 0, total = 0; const f = t => { const x = (t / period) % 1, k = x < up ? 1 - Math.exp(-3.2 * x / up) : Math.exp(-3.0 * (x - up) / (1 - up)) - .05; return 620 + 860 * clamp(k, 0, 1); }; for (let i = 0; i < n; i++) total += f(i / r) / r; const fix = Math.round(total) / total; for (let i = 0; i < n; i++) { ph += f(i / r) / r * fix; const p = ph % 1; d[i] = (Math.tanh(Math.sin(6.283 * p) * 4) * .7 + .3 * (p * 2 - 1)) * .5; } });
    this.siG = this.gain(0, this.ext); this.siG.connect(this.verb); const hp = this.filt('highpass', 480, .6, this.siG), pk = this.ctx.createBiquadFilter(); pk.type = 'peaking'; pk.frequency.value = 1250; pk.gain.value = 7; pk.Q.value = .9; pk.connect(hp); this.wG = this.gain(0, pk); this.yG = this.gain(0, pk); this.loop(sweep(4.4, .38, 1), this.wG); this.loop(sweep(.31, .45, 12), this.yG);
    this.hoG = this.gain(0, this.ext); this.hoG.connect(this.verb); const hl = this.filt('lowpass', 1900, .7, this.hoG); for (const f of [349, 440]) { const o = this.ctx.createOscillator(); o.type = 'sawtooth'; o.frequency.value = f; o.connect(hl); o.start(); }
  }
  buildBeds() {
    this.ciG = this.gain(0, this.ext); this.loop(this.brownBuf, this.filt('lowpass', 420, .3, this.ciG)); this.loop(this.brownBuf, this.filt('bandpass', 160, .8, this.ciG), .61);
    this.lvG = this.gain(0, this.ext); this.loop(this.noiseBuf, this.filt('bandpass', 3100, .5, this.lvG), .5);
    this.raG = this.gain(0, this.ext); this.loop(this.noiseBuf, this.filt('highpass', 1300, .2, this.raG), .85); this.loop(this.brownBuf, this.filt('bandpass', 620, .4, this.raG), 1.5);
    this.rrG = this.gain(0, this.master); this.loop(this.noiseBuf, this.filt('bandpass', 310, .9, this.rrG), .5); // rain on the roof
    this.foP = this.pan(6, 1.8, this.ext); this.foP.positionX ? (this.foP.positionX.value = -44, this.foP.positionY.value = 1.5, this.foP.positionZ.value = -16.4) : this.foP.setPosition(-44, 1.5, -16.4); this.foG = this.gain(.34, this.foP); this.loop(this.noiseBuf, this.filt('bandpass', 1500, .35, this.foG), .75);
  }
  volume(v) { this.vol = v; if (this.ctx) this.master.gain.setTargetAtTime(v, this.ctx.currentTime, .08); }
  mute(on) { if (this.ctx) this.master.gain.setTargetAtTime(on ? 0 : this.vol, this.ctx.currentTime, .15); }

  burst(o) { // one-shot filtered noise with an optional low thump
    const c = this.ctx; if (!c) return; const t = c.currentTime, g = this.gain(0, o.to || this.ext); if (o.verb) g.connect(this.verb); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(o.g, t + (o.at || .004)); g.gain.exponentialRampToValueAtTime(.0005, t + o.len); const f = this.filt(o.type || 'bandpass', o.f, o.q || .8, g), s = c.createBufferSource(); s.buffer = this.noiseBuf; s.playbackRate.value = o.rate || 1; s.connect(f); s.start(t, Math.random() * 2, o.len + .05);
    if (o.thump) { const k = c.createOscillator(), kg = this.gain(0, o.to || this.ext); k.frequency.setValueAtTime(o.thump, t); k.frequency.exponentialRampToValueAtTime(o.thump * .45, t + .12); kg.gain.setValueAtTime(o.tg ?? o.g, t); kg.gain.exponentialRampToValueAtTime(.0005, t + .16); k.connect(kg); k.start(t); k.stop(t + .2); }
  }
  step(v, wet) { const k = clamp(v / 5, .25, 1); this.burst({ f: 1500 + Math.random() * 900, q: .7, g: .05 + .09 * k, len: .07, thump: 105 + Math.random() * 20, tg: .10 + .14 * k }); if (wet > .4) this.burst({ f: 3600, q: .5, g: .05 * wet, len: .13 }); }
  door(close) { if (close) { this.burst({ type: 'lowpass', f: 900, g: .5, len: .12, thump: 92, tg: .6, verb: true }); } else { this.burst({ f: 2300, q: 2, g: .16, len: .045 }); setTimeout(() => this.burst({ f: 1100, q: 1, g: .11, len: .10 }), 60); } }
  hit(v) { const k = clamp(v / 12, .08, 1); this.burst({ type: 'lowpass', f: 1400 + 2600 * k, g: .9 * k, len: .18 + .3 * k, thump: 78, tg: k, verb: true }); if (v > 5) this.burst({ f: 4200, q: 1.4, g: .22 * k, len: .5 }); }
  click() { this.burst({ f: 2600, q: 3, g: .10, len: .03, to: this.master }); }
  squelch() { const c = this.ctx; if (!c) return; const t = c.currentTime, o = c.createOscillator(), g = this.gain(0, this.master); o.frequency.value = 1180; g.gain.setValueAtTime(.045, t); g.gain.setValueAtTime(0, t + .07); g.gain.setValueAtTime(.045, t + .11); g.gain.setValueAtTime(0, t + .18); o.connect(g); o.start(t); o.stop(t + .2); setTimeout(() => this.burst({ f: 2100, q: .9, g: .07, len: .22, to: this.master }), 190); }

  /** per-frame mix. s: {cam, fwd, inCar, cockpit, rpm, thr, speed, slip, siren, horn, rain, wet, night, height, cars, run} */
  update(s) {
    const c = this.ctx; if (!c || c.state !== 'running') return; const t = c.currentTime, set = (p, v, k = .06) => p.setTargetAtTime(v, t, k), L = c.listener;
    if (L.positionX) { set(L.positionX, s.cam.x, .03); set(L.positionY, s.cam.y, .03); set(L.positionZ, s.cam.z, .03); set(L.forwardX, s.fwd.x, .03); set(L.forwardY, s.fwd.y, .03); set(L.forwardZ, s.fwd.z, .03); } else { L.setPosition(s.cam.x, s.cam.y, s.cam.z); L.setOrientation(s.fwd.x, s.fwd.y, s.fwd.z, 0, 1, 0); }
    set(this.ext.frequency, s.cockpit ? 1250 : 18000, .2); const rate = clamp(s.rpm / 2000, .3, 3.3); set(this.e1.playbackRate, rate, .03); set(this.e2.playbackRate, rate, .03); set(this.eg1.gain, 1 - s.thr * .45); set(this.eg2.gain, .10 + s.thr * .75); set(this.eLp.frequency, (s.cockpit ? 420 : 760) + s.rpm * (s.cockpit ? .18 : .42) + s.thr * 700); set(this.eng.gain, s.run * (s.cockpit ? .34 : .46) * (.42 + .30 * s.thr + .28 * clamp(s.rpm / 6000, 0, 1)), .08);
    const sp = s.inCar ? s.speed : 0; set(this.roG.gain, clamp(sp / 34, 0, 1) * (s.cockpit ? .26 : .17)); set(this.ro.frequency, 220 + sp * 15); set(this.wiG.gain, clamp((sp - 9) / 34, 0, 1) ** 1.5 * .20); set(this.tyG.gain, s.slip * clamp(sp / 9, 0, 1) * lerp(1.5, .25, s.wet), .05); set(this.ty.frequency, 880 + sp * 9); set(this.spG.gain, s.wet * clamp(sp / 24, 0, 1) * .16);
    set(this.siG.gain, s.siren ? (s.inCar ? .15 : .20) : 0, .04); set(this.wG.gain, s.siren === 1 ? 1 : 0, .02); set(this.yG.gain, s.siren === 2 ? 1 : 0, .02); set(this.hoG.gain, s.horn ? .17 : 0, .012);
    const hi = clamp(1 - s.height / 90, .25, 1); set(this.ciG.gain, (.44 - .18 * s.night) * hi, .5); set(this.lvG.gain, .014 * hi, .5); set(this.raG.gain, s.rain * .17, .4); set(this.rrG.gain, s.cockpit ? s.rain * .5 : 0, .2);
    this.near.forEach((n, i) => { const o = s.cars[i]; if (!o) { set(n.g.gain, 0); return; } const p = n.p; if (p.positionX) { set(p.positionX, o.x, .03); set(p.positionY, .7, .03); set(p.positionZ, o.z, .03); } else p.setPosition(o.x, .7, o.z); set(n.s.playbackRate, .38 + o.v * .035 + Math.max(0, o.a) * .12); set(n.g.gain, .50); set(n.n.gain, clamp(o.v / 14, 0, 1) * (1 + s.wet) * .5); });
  }
}
