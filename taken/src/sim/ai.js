// Optional: lets Claude phrase replies when the game runs as a claude.ai artifact. The local engine still decides what happens and what may be revealed.
import { Store } from '../core/save.js';
let fn = null, state = 'idle', fails = 0;
export const Ai = {
  get available() { return !!window.claude?.use; }, get on() { return Store.settings.ai && this.available && fails < 3; }, get state() { return state; },
  async init() { if (state !== 'idle' || !this.available) return fn; state = 'asking'; try { fn = await window.claude.use('sample'); state = fn ? 'ready' : 'off'; } catch { state = 'off'; } return fn; },
  /** Returns reworded text or null. Never throws, never blocks longer than `ms`. */
  async reply(m, text, out, ms = 7000) {
    if (!this.on) return null; if (!fn) { this.init(); return null; } const c = m.c, cs = m.cs, know = ['captor', 'standoff'].includes(m.role) ? `Your reason: ${cs?.why} Your demand: ${cs?.demand}` : m.role === 'captive' ? `You have been taken. Why, as far as you know: you are not sure.` : m.role === 'witness' ? 'You know only what you personally saw.' : 'You know only ordinary facts about the missing person.';
    const prompt = `You voice one character in a fictional PG-13 crime drama game. Character: ${c.name}, ${c.age}, ${m.cs?.R?.C?.id === c.id ? cs.jobC : c.job}. ${c.bio} Role in this scene: ${m.role}. Current state: trust ${Math.round(m.trust)}/100, fear ${Math.round(m.fear)}/100, stress ${Math.round(m.stress)}/100, anger ${Math.round(m.anger)}/100. ${know}\nRecent lines:\n${m.log.slice(-8).map(l => (l[0] === 'you' ? 'PLAYER' : c.first.toUpperCase()) + ': ' + l[1]).join('\n')}\nThe player just said: ${JSON.stringify(text)}\nThe game has decided the meaning of the reply: ${JSON.stringify(out.say)}\nRewrite that reply so it answers the player's exact words, in ${c.first}'s voice. Keep the same decision, facts and attitude. Add no new facts, names, places or clues. No sexual content, no gore, no real-world instructions for harming, restraining or abducting anyone. One to three short spoken sentences. Return only the spoken words.`;
    try { const r = await Promise.race([fn(prompt), new Promise((_, j) => setTimeout(() => j(new Error('slow')), ms))]); let t = String(r?.text ?? r ?? '').trim().replace(/^["“]|["”]$/g, '').replace(/^[A-Z][a-z]+:\s*/, ''); if (!t || t.length > 420 || /[{}<>]/.test(t)) return null; fails = 0; return t; } catch { fails++; return null; }
  },
};
