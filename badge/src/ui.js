// Menu, HUD, map, settings and touch controls. Plain DOM over the canvas.
import { BLOCKS, V, H, SQUARE, LIMIT, SW } from './city/layout.js';
const $ = s => document.querySelector(s), el = (t, c, x) => { const e = document.createElement(t); if (c) e.className = c; if (x !== undefined) e.textContent = x; return e; };
export const clock = h => { const m = Math.floor(((h % 24) + 24) % 24 * 60), a = Math.floor(m / 60); return `${(a + 11) % 12 + 1}:${String(m % 60).padStart(2, '0')} ${a < 12 ? 'AM' : 'PM'}`; };

export class UI {
  constructor(set) { this.set = set; this.cb = {}; this.radioQ = []; this.mapC = $('#mini canvas'); this.bigC = $('#map canvas'); this.sel = 0; this.screen = 'load'; addEventListener('keydown', e => this.key(e)); this.buildSettings(); }
  progress(f, t) { $('#load i').style.transform = `scaleX(${f})`; if (t) $('#load p').textContent = t; }
  show(name) { this.screen = name; document.body.dataset.s = name; if (name === 'menu' || name === 'pause') this.buildMenu(); if (name === 'settings' || name === 'controls') (this.back = this.back || 'menu'); const f = $(`[data-screen~="${name}"] button:not([hidden])`); if (f && !this.touch && name !== 'load') f.focus({ preventScroll: true }); }
  buildMenu() {
    const n = $('#menu nav'); n.replaceChildren(); const items = this.screen === 'pause' ? [['Resume', 'resume'], ['Settings', 'settings'], ['Controls', 'controls'], ['Photo mode', 'photo'], ['Return to headquarters', 'reset'], ['Main menu', 'quit']] : [...(this.canContinue ? [['Continue patrol', 'continue']] : []), ['Free patrol', 'play'], ['Settings', 'settings'], ['Controls', 'controls']];
    for (const [t, k] of items) { const b = el('button', '', t); b.onclick = () => { this.cb.click?.(); this.go(k); }; n.append(b); } $('#menu h1').textContent = this.screen === 'pause' ? 'Paused' : 'BADGE';
  }
  go(k) { if (k === 'settings' || k === 'controls') { this.back = this.screen; this.show(k); } else this.cb[k]?.(); }
  key(e) {
    if (['play', 'load', 'photo'].includes(this.screen)) return; const b = [...document.querySelectorAll(`[data-screen~="${this.screen}"] button, [data-screen~="${this.screen}"] input`)].filter(x => x.offsetParent), i = b.indexOf(document.activeElement);
    if (e.code === 'ArrowDown' || e.code === 'ArrowUp') { b[(i + (e.code === 'ArrowDown' ? 1 : b.length - 1) + b.length) % b.length]?.focus(); e.preventDefault(); } else if (e.code === 'Escape' || e.code === 'KeyM' && this.screen === 'map') { if (this.screen === 'settings' || this.screen === 'controls') this.show(this.back); else if (this.screen === 'pause' || this.screen === 'map') this.cb.resume?.(); e.stopImmediatePropagation(); }
  }
  buildSettings() {
    const f = $('#settings .rows'), S = this.set, row = (name, node, out) => { const r = el('div', 'row'), l = el('label', '', name); if (node.id) l.htmlFor = node.id; r.append(l, node); if (out) r.append(out); f.append(r); };
    const pick = (name, key, opts) => { const g = el('div', 'seg'); g.setAttribute('role', 'group'); g.setAttribute('aria-label', name); const draw = () => [...g.children].forEach((b, i) => b.setAttribute('aria-pressed', S[key] === opts[i][1])); for (const [t, v] of opts) { const b = el('button', '', t); b.onclick = () => { S[key] = v; draw(); this.cb.click?.(); this.cb.set?.(key, v); }; g.append(b); } (this.redraw ||= {})[key] = draw; draw(); row(name, g); };
    const slide = (name, key, a, b, st, fmt) => { const i = el('input'); i.type = 'range'; i.id = 'set-' + key; i.min = a; i.max = b; i.step = st; i.value = S[key]; const o = el('output', '', fmt(S[key])), fill = () => i.style.setProperty('--f', (i.value - a) / (b - a)); i.oninput = () => { S[key] = +i.value; o.textContent = fmt(S[key]); fill(); this.cb.set?.(key, S[key]); }; fill(); (this.redraw ||= {})[key] = () => { i.value = S[key]; o.textContent = fmt(S[key]); fill(); }; row(name, i, o); };
    pick('Graphics', 'quality', [['Auto', 'auto'], ['Low', 'low'], ['Medium', 'medium'], ['High', 'high'], ['Ultra', 'ultra']]); pick('Weather', 'weather', [['Clear', 'clear'], ['Cloudy', 'cloudy'], ['Overcast', 'overcast'], ['Rain', 'rain']]); slide('Time of day', 'hour', 0, 23.95, .05, clock); pick('Time passes', 'flow', [['Frozen', 0], ['Real time', 1], ['Fast', 30]]);
    slide('Field of view', 'fov', 45, 75, 1, v => v + '°'); slide('Volume', 'vol', 0, 1, .05, v => Math.round(v * 100) + '%'); slide('Look speed', 'sens', .3, 2.5, .1, v => v.toFixed(1) + '×'); pick('Invert look', 'invert', [['Off', false], ['On', true]]); pick('Frame rate readout', 'fps', [['Off', false], ['On', true]]);
    for (const b of document.querySelectorAll('.back')) b.onclick = () => { this.cb.click?.(); this.show(this.back); };
  }
  sync(key) { this.redraw[key]?.(); }

  // ------------------------------------------------------------ HUD
  text(sel, t) { const c = this.cache ||= {}; if (c[sel] !== t) { c[sel] = t; $(sel).textContent = t; } }
  flag(name, on) { const c = this.flags ||= {}; if (c[name] !== on) { c[name] = on; document.body.classList.toggle(name, on); } }
  prompt(k, t) { const s = k ? k + t : ''; if (this.pS === s) return; this.pS = s; const p = $('#prompt'); p.classList.toggle('on', !!k); if (k) { p.querySelector('kbd').textContent = k; p.querySelector('span').textContent = t; } }
  radio(who, msg, secs = 7) { this.radioQ.push([who, msg, secs]); if (!this.rT) this.nextRadio(); }
  nextRadio() { const r = this.radioQ.shift(), b = $('#radio'); if (!r) { b.classList.remove('on'); this.rT = 0; return; } this.cb.radio?.(); b.querySelector('b').textContent = r[0]; b.querySelector('span').textContent = r[1]; b.classList.add('on'); this.rT = setTimeout(() => this.nextRadio(), r[2] * 1000); }
  hud(s) {
    this.text('#street', s.street); this.text('#time', clock(s.hour)); this.flag('car', s.car); if (s.car) { this.text('#mph', String(s.mph)); this.text('#gear', s.gear); this.bar ||= $('#rpm i'); this.bar.style.transform = `scaleX(${s.rpm.toFixed(3)})`; this.flag('bar1', s.bar > 0); this.flag('siren', s.siren > 0); this.flag('heads', s.heads); } this.text('#fps', s.fps || '');
  }

  // ------------------------------------------------------------ map
  plate(city) { // static city plan, 2 px per metre
    const k = this.mk = 2, x0 = this.mx = LIMIT.x0 - 60, z0 = this.mz = LIMIT.z0 - 60, c = this.plan = document.createElement('canvas'); c.width = (LIMIT.x1 + 60 - x0) * k; c.height = (LIMIT.z1 + 60 - z0) * k; const g = c.getContext('2d'); g.scale(k, k); g.translate(-x0, -z0); g.fillStyle = '#5d646b'; g.fillRect(x0, z0, c.width, c.height); g.fillStyle = '#2b3035'; for (const b of BLOCKS) g.fillRect(b.x0, b.z0, b.x1 - b.x0, b.z1 - b.z0); g.fillStyle = '#3a6b45'; g.fillRect(SQUARE.x0 + 4, SQUARE.z0 + 4, SQUARE.x1 - SQUARE.x0 - 8, SQUARE.z1 - SQUARE.z0 - 8); g.fillStyle = '#8b9196'; g.beginPath(); g.arc(-44, -16.4, 9, 0, 7); g.fill();
    for (const b of city.boxes) { if (b[2] - b[0] < 6) continue; g.fillStyle = b[0] === 46 && b[1] === -50 ? '#2f74d0' : '#434a51'; g.fillRect(b[0], b[1], b[2] - b[0], b[3] - b[1]); }
  }
  draw(c, px, pz, yaw, scale, rot, car, big) {
    const d = Math.min(2, devicePixelRatio || 1), w = c.clientWidth * d, h = c.clientHeight * d; if (!w) return; if (c.width !== (w | 0) || c.height !== (h | 0)) { c.width = w; c.height = h; } const g = c.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.fillStyle = '#2b3035'; g.fillRect(0, 0, w, h); g.translate(w / 2, h / 2); g.scale(d * scale, d * scale); if (rot) g.rotate(rot); const cx = big ? 3 : px, cz = big ? -20 : pz; g.drawImage(this.plan, (this.mx - cx), (this.mz - cz), this.plan.width / this.mk, this.plan.height / this.mk);
    if (big) { g.fillStyle = '#fff'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.font = `600 ${13 / scale}px "Barlow Condensed",sans-serif`; for (const v of V) { g.save(); g.translate(v.x - cx, 74 - cz); g.rotate(-Math.PI / 2); g.fillText(v.name, 0, 0); g.restore(); } for (const q of H) g.fillText(q.name, -44 - cx, q.z - cz); g.fillText('Founders Square', -44 - cx, 2 - cz); g.fillText('WPD Headquarters', 73 - cx, -16 - cz); }
    if (car) { g.save(); g.translate(car.x - cx, car.z - cz); g.rotate(-car.yaw); const s = Math.max(1, 1.5 / scale * (big ? 2 : 1.4)); g.fillStyle = '#fff'; g.fillRect(-2.6 * s, -1.2 * s, 5.2 * s, 2.4 * s); g.fillStyle = '#2f74d0'; g.fillRect(-.9 * s, -1.2 * s, 1.5 * s, 2.4 * s); g.restore(); }
    g.save(); g.translate(px - cx, pz - cz); g.rotate(-yaw); const a = 7 / scale; g.beginPath(); g.moveTo(a * 1.25, 0); g.lineTo(-a * .85, a * .85); g.lineTo(-a * .4, 0); g.lineTo(-a * .85, -a * .85); g.closePath(); g.fillStyle = '#fff'; g.strokeStyle = '#0c0f12'; g.lineWidth = 2 / scale; g.stroke(); g.fill(); g.restore();
  }
  mini(px, pz, heading, camYaw, car, speed) { this.zoom = (this.zoom ?? 1.5) + ((1.55 - Math.min(speed, 30) * .022) - (this.zoom ?? 1.5)) * .05; this.draw(this.mapC, px, pz, heading, this.zoom, camYaw, car); }
  big(px, pz, heading, car) { const c = this.bigC, s = Math.min(c.clientWidth / 500, c.clientHeight / 390); this.draw(c, px, pz, heading, s, 0, car, true); }
}
