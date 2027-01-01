// Keyboard and mouse. Game keys are ignored while the player is typing or a panel has focus.
export const KEYS = { fwd: ['KeyW', 'ArrowUp'], back: ['KeyS', 'ArrowDown'], left: ['KeyA', 'ArrowLeft'], right: ['KeyD', 'ArrowRight'], run: ['ShiftLeft', 'ShiftRight'], crouch: ['KeyC', 'ControlLeft'], use: ['KeyE'], work: ['KeyR'], view: ['KeyV'], phone: ['KeyP'], board: ['Tab'], map: ['KeyM'], torch: ['KeyF'], listen: ['KeyQ'], menu: ['Escape'], talk: ['KeyT'], siren: ['KeyG'] };
export class Input {
  constructor(el) {
    this.el = el; this.down = new Set(); this.hit = new Set(); this.dx = this.dy = 0; this.locked = false; this.enabled = true; this.wheel = 0; this.drag = false; this.onKey = null; const typing = e => /INPUT|TEXTAREA|SELECT/.test(e.target?.tagName || '');
    addEventListener('keydown', e => { if (typing(e)) return; if (['Tab', 'Space', 'ArrowUp', 'ArrowDown'].includes(e.code)) e.preventDefault(); if (!e.repeat) { this.hit.add(e.code); this.onKey?.(e.code, e); } this.down.add(e.code); }); addEventListener('keyup', e => this.down.delete(e.code)); addEventListener('blur', () => this.down.clear());
    document.addEventListener('pointerlockchange', () => { this.locked = document.pointerLockElement === el; this.onLock?.(this.locked); }); document.addEventListener('pointerlockerror', () => { this.noLock = true; });
    addEventListener('mousemove', e => { if (this.locked || this.drag) { this.dx += e.movementX || 0; this.dy += e.movementY || 0; } }); el.addEventListener('mousedown', e => { if (!this.enabled) return; this.click = true; if (!this.locked) { this.drag = true; this.lock(); } }); addEventListener('mouseup', () => { this.drag = false; }); el.addEventListener('wheel', e => { this.wheel += Math.sign(e.deltaY); }, { passive: true }); el.addEventListener('contextmenu', e => e.preventDefault());
  }
  lock() { if (this.noLock || this.locked || !this.enabled) return; try { const p = this.el.requestPointerLock?.(); p?.catch?.(() => { this.noLock = true; }); } catch { this.noLock = true; } }
  unlock() { this.drag = false; if (document.pointerLockElement) try { document.exitPointerLock(); } catch {} }
  is(a) { return this.enabled && KEYS[a].some(k => this.down.has(k)); } was(a) { return this.enabled && KEYS[a].some(k => this.hit.has(k)); }
  end() { this.hit.clear(); this.dx = this.dy = 0; this.wheel = 0; this.click = false; }
}
