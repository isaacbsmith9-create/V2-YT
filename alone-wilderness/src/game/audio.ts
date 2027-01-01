// Procedural environmental audio built with the Web Audio API. No external sound files are needed.
type Oneshot = 'footstep' | 'chop' | 'splash' | 'thunder' | 'bird' | 'snort' | 'howl' | 'impact' | 'click' | 'cast' | 'reel' | 'fire' | 'rustle' | 'growl';

class AudioEngine {
  ctx: AudioContext | null = null;
  master!: GainNode;
  ambBus!: GainNode;
  sfxBus!: GainNode;
  windGain!: GainNode;
  windFilter!: BiquadFilterNode;
  rainGain!: GainNode;
  fireGain!: GainNode;
  noiseBuf!: AudioBuffer;
  lastBird = 0;
  levels = { master: 0.8, ambience: 0.6, sfx: 0.8 };

  start() {
    if (this.ctx) { this.ctx.resume?.(); return; }
    const Ctx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.levels.master;
    this.master.connect(ctx.destination);
    this.ambBus = ctx.createGain();
    this.ambBus.gain.value = this.levels.ambience;
    this.ambBus.connect(this.master);
    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = this.levels.sfx;
    this.sfxBus.connect(this.master);

    const len = ctx.sampleRate * 4;
    this.noiseBuf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + white * 0.0555179;
      b1 = 0.99332 * b1 + white * 0.0750759;
      b2 = 0.969 * b2 + white * 0.153852;
      data[i] = (b0 + b1 + b2 + white * 0.5362) * 0.11;
    }

    // Wind: looping brown-ish noise through a moving lowpass
    const wind = ctx.createBufferSource();
    wind.buffer = this.noiseBuf; wind.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'lowpass'; this.windFilter.frequency.value = 500; this.windFilter.Q.value = 0.6;
    this.windGain = ctx.createGain(); this.windGain.gain.value = 0;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.ambBus);
    wind.start();
    const lfo = ctx.createOscillator(); lfo.frequency.value = 0.13;
    const lfoGain = ctx.createGain(); lfoGain.gain.value = 260;
    lfo.connect(lfoGain).connect(this.windFilter.frequency); lfo.start();

    // Rain: highpassed noise
    const rain = ctx.createBufferSource();
    rain.buffer = this.noiseBuf; rain.loop = true;
    const rainHP = ctx.createBiquadFilter(); rainHP.type = 'highpass'; rainHP.frequency.value = 1800;
    this.rainGain = ctx.createGain(); this.rainGain.gain.value = 0;
    rain.connect(rainHP).connect(this.rainGain).connect(this.ambBus);
    rain.start();

    // Fire crackle base hiss
    const fire = ctx.createBufferSource();
    fire.buffer = this.noiseBuf; fire.loop = true;
    const fireBP = ctx.createBiquadFilter(); fireBP.type = 'bandpass'; fireBP.frequency.value = 1100; fireBP.Q.value = 0.9;
    this.fireGain = ctx.createGain(); this.fireGain.gain.value = 0;
    fire.connect(fireBP).connect(this.fireGain).connect(this.sfxBus);
    fire.start();
  }

  setVolumes(v: { master: number; ambience: number; sfx: number }) {
    this.levels = { master: v.master, ambience: v.ambience, sfx: v.sfx };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.master.gain.setTargetAtTime(v.master, t, 0.05);
    this.ambBus.gain.setTargetAtTime(v.ambience, t, 0.05);
    this.sfxBus.gain.setTargetAtTime(v.sfx, t, 0.05);
  }

  /** Smoothly sets environmental beds from the world state. */
  setEnvironment(wind: number, rain: number, fire: number, daylight: number) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.windGain.gain.setTargetAtTime(0.05 + wind * 0.22 * (0.7 + daylight * 0.3), t, 0.6);
    this.windFilter.frequency.setTargetAtTime(300 + wind * 900, t, 0.6);
    this.rainGain.gain.setTargetAtTime(rain * 0.16, t, 0.5);
    this.fireGain.gain.setTargetAtTime(fire * 0.05, t, 0.3);
  }

  setListener(x: number, y: number, z: number, yaw: number) {
    if (!this.ctx) return;
    const l = this.ctx.listener;
    if (l.positionX) {
      l.positionX.value = x; l.positionY.value = y; l.positionZ.value = z;
      l.forwardX.value = -Math.sin(yaw); l.forwardY.value = 0; l.forwardZ.value = -Math.cos(yaw);
    }
  }

  private noise(dur: number, type: BiquadFilterType, freq: number, q: number, gain: number, attack: number, dest: AudioNode) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
    const g = ctx.createGain();
    const t = ctx.currentTime;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    src.connect(f).connect(g).connect(dest);
    src.start(t, Math.random() * 2, dur + 0.05);
  }

  private tone(f0: number, f1: number, dur: number, type: OscillatorType, gain: number, dest: AudioNode, delay = 0) {
    const ctx = this.ctx!;
    const o = ctx.createOscillator(); o.type = type;
    const g = ctx.createGain();
    const t = ctx.currentTime + delay;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private dest(x?: number, z?: number): AudioNode {
    if (x === undefined || z === undefined || !this.ctx || !this.ctx.createPanner) return this.sfxBus;
    const p = this.ctx.createPanner();
    p.panningModel = 'HRTF';
    p.distanceModel = 'inverse';
    p.refDistance = 4;
    p.rolloffFactor = 1.2;
    p.positionX.value = x; p.positionY.value = 1; p.positionZ.value = z;
    p.connect(this.sfxBus);
    return p;
  }

  play(kind: Oneshot, x?: number, z?: number) {
    if (!this.ctx) return;
    const d = this.dest(x, z);
    switch (kind) {
      case 'footstep': this.noise(0.09, 'bandpass', 700 + Math.random() * 300, 1.2, 0.22, 0.004, d); break;
      case 'chop': this.noise(0.18, 'highpass', 1400, 0.7, 0.45, 0.002, d); this.tone(260, 110, 0.12, 'square', 0.08, d); break;
      case 'splash': this.noise(0.6, 'highpass', 2200, 0.5, 0.35, 0.01, d); break;
      case 'thunder': this.noise(3.2, 'lowpass', 140, 0.7, 0.9, 0.25, this.sfxBus); break;
      case 'bird': {
        const base = 2400 + Math.random() * 1200;
        this.tone(base, base * 1.3, 0.09, 'sine', 0.06, d);
        this.tone(base * 1.1, base * 1.5, 0.08, 'sine', 0.05, d, 0.12);
        break;
      }
      case 'snort': this.noise(0.35, 'bandpass', 520, 2.2, 0.35, 0.02, d); break;
      case 'howl': this.tone(330, 560, 2.2, 'sine', 0.09, d); this.tone(340, 520, 2.0, 'triangle', 0.05, d, 0.05); break;
      case 'growl': this.tone(90, 60, 0.9, 'sawtooth', 0.08, d); break;
      case 'impact': this.noise(0.18, 'lowpass', 800, 0.8, 0.45, 0.003, d); break;
      case 'click': this.tone(1200, 800, 0.04, 'square', 0.04, this.sfxBus); break;
      case 'cast': this.noise(0.5, 'bandpass', 1400, 0.9, 0.25, 0.05, d); break;
      case 'reel': this.tone(180, 240, 0.25, 'sawtooth', 0.03, d); break;
      case 'fire': this.noise(0.12, 'highpass', 2500, 0.6, 0.2, 0.002, d); break;
      case 'rustle': this.noise(0.25, 'bandpass', 2000, 0.6, 0.18, 0.02, d); break;
    }
  }
}

export const audio = new AudioEngine();
