// Non-player movement: walk somewhere, sit, wait, turn to people, patrol.
import { clamp, damp, wrapPi } from '../core/util.js';
export class Npc {
  constructor(game, ch, mind = null) { this.g = game; this.ch = ch; this.mind = mind; this.path = null; this.seat = null; this.speed = 1.3; this.idle = 'idle'; this.faceP = null; this.stepD = 0; ch.npc = this; }
  get pos() { return this.ch.pos; } get x() { return this.ch.pos.x; } get z() { return this.ch.pos.z; }
  place(s, clip) { this.path = null; this.done?.(); this.done = null; const c = this.ch; c.pos.set(s.x, this.g.level.groundY?.(s.x, s.z) || 0, s.z); c.yaw = s.yaw ?? c.yaw; this.seat = s.sit || s.floor ? s : null; c.play(clip || (s.floor ? 'floor' : s.sit ? 'sit' : this.idle), 0); return this; }
  /** Resolves when they arrive (or are redirected). */
  go(s, { run = false, clip = null, near = .12 } = {}) {
    this.done?.(); const L = this.g.level; if (this.seat) { const q = this.seat; this.seat = null; this.ch.pos.x += Math.sin(q.yaw) * .5; this.ch.pos.z += Math.cos(q.yaw) * .5; L.push2(this.ch.pos, .25, this.ch.pos.y); } for (const k of L.links || []) { const side = p => Math.hypot(p.x - k.a.x, p.z - k.a.z) < Math.hypot(p.x - k.b.x, p.z - k.b.z); if (side(this.pos) !== side(s) && !L.nav.path(this.x, this.z, s.x, s.z)) { const b = side(s) ? k.a : k.b; this.ch.pos.x = b.x; this.ch.pos.z = b.z; break; } }
    const p = L.nav.path(this.x, this.z, s.x, s.z); this.goal = s; this.near = near; this.run = run; this.end = clip; if (!p || p.length < 2) { this.arrive(); return Promise.resolve(true); } this.path = p.slice(1); this.path[this.path.length - 1] = [s.x, s.z]; this.ch.play(run ? 'jog' : 'walk', .3); return new Promise(r => this.done = r);
  }
  arrive() { const s = this.goal; this.path = null; const c = this.ch; if (s) { if (s.sit) { c.pos.x = s.x; c.pos.z = s.z; } if (s.yaw !== undefined) this.turn = s.yaw; this.seat = s.sit || s.floor ? s : null; } c.play(this.end || (s?.floor ? 'floor' : s?.sit ? 'sit' : this.idle), .35); const d = this.done; this.done = null; d?.(true); }
  stop() { this.path = null; this.ch.play(this.seat ? 'sit' : this.idle, .3); const d = this.done; this.done = null; d?.(false); }
  face(p) { this.turn = undefined; this.faceP = p; }
  act(clip, back) { const d = this.ch.play(clip, .3, { then: back || (this.seat ? 'sit' : this.idle) }); return new Promise(r => setTimeout(r, d * 1000)); }
  update(dt) {
    const c = this.ch, L = this.g.level; if (this.path) { const [x, z] = this.path[0], dx = x - c.pos.x, dz = z - c.pos.z, d = Math.hypot(dx, dz), v = this.run ? 3 : this.speed; for (const dr of L.doors) if (!dr.to && !dr.want && Math.hypot(dr.pos.x - c.pos.x, dr.pos.z - c.pos.z) < 1.1 && Math.hypot(dr.pos.x - x, dr.pos.z - z) < 8 && !(dr.locked && this.noKey)) { L.swing(dr, true, c.pos); dr.auto = 1.6; }
      const b = this.g.player; if (b && b.mode !== 'seat' && Math.hypot(b.x - c.pos.x, b.z - c.pos.z) < .62 && (b.x - c.pos.x) * dx + (b.z - c.pos.z) * dz > 0) { c.play(this.idle, .25); this.block = (this.block || 0) + dt; if (this.block < 2.2) { c.update(0); return; } } else this.block = 0;
      c.play(this.run ? 'jog' : 'walk', .25, { rate: this.run ? 1 : v / 1.4 }); const s = Math.min(d, v * dt); if (d > 1e-4) { c.pos.x += dx / d * s; c.pos.z += dz / d * s; } c.yaw += wrapPi(Math.atan2(dx, dz) - c.yaw) * Math.min(1, dt * 7); this.stepD += s; if (this.stepD > .76) { this.stepD = 0; const r = L.roomAt(c.pos.x, c.pos.z); this.g.audio.step(r?.step || L.step, c.pos, this.run ? 1.1 : .75); } if (d < Math.max(.08, this.path.length > 1 ? .2 : this.near)) { this.path.shift(); if (!this.path.length) this.arrive(); } }
    else { let y = this.turn; if (y === undefined && this.faceP && !this.seat) { const p = this.faceP.pos || this.faceP; y = Math.atan2(p.x - c.pos.x, p.z - c.pos.z); } if (y !== undefined) c.yaw += wrapPi(y - c.yaw) * Math.min(1, dt * 4.5); }
    c.pos.y = damp(c.pos.y, this.seat ? c.pos.y : L.groundY?.(c.pos.x, c.pos.z) || 0, 12, dt);
  }
}
