// Optional spoken dialogue. Off by default; uses the browser's own voices, or Claude's voices when the game runs as an artifact.
import { Store } from './save.js';
let tts = null, asked = false, last = null; const cap = () => { if (asked) return; asked = true; try { window.claude?.use?.('tts')?.then?.(t => { tts = t; }).catch?.(() => {}); } catch {} };
export const Voice = {
  get browser() { return 'speechSynthesis' in window; }, get claude() { return !!window.claude?.use; },
  speak(text, c) {
    const m = Store.settings.voice; if (m === 'off' || !text) return; this.stop(); const v = c?.voice || {}; if (m === 'claude') { cap(); if (tts?.speak) { try { const r = tts.speak(text, { voice: v.tts || 'buttery', rate: v.rate || 1 }); last = r; r?.catch?.(() => {}); } catch {} return; } }
    if (this.browser) try { const u = new SpeechSynthesisUtterance(text), vs = speechSynthesis.getVoices().filter(x => x.lang.startsWith('en')); const f = /female|samantha|victoria|zira|karen|moira|tessa|serena|aria|jenny|hazel|susan/i, g = vs.filter(x => f.test(x.name) === (c?.g === 'f')); const L = g.length ? g : vs; if (L.length) u.voice = L[(c?.id || '').length % L.length]; u.pitch = v.pitch || 1; u.rate = v.rate || 1; u.volume = Store.settings.sfx; speechSynthesis.speak(u); } catch {}
  },
  stop() { try { if (this.browser) speechSynthesis.cancel(); tts?.stop?.(); } catch {} },
};
