// What every perspective shares: clock, barks, phone threads, saving, endings.
import { Voice } from '../core/voice.js';
import { Store } from '../core/save.js';
import { Mind, speakFill } from '../sim/dialogue.js';
import { makeCase, ledgerKey, HOLDS } from '../sim/case.js';
import { CAST } from '../story/cast.js';
import { clamp, clockText, RNG, hash } from '../core/util.js';
import { V } from '../game/game.js';
export { V, CAST, HOLDS, Mind, clamp, clockText, Store };
export class Mode {
  constructor(app, opts, o = {}) { this.app = app; this.g = app.g; this.ui = this.g.ui; this.opts = opts; this.cs = makeCase(opts); this.opts.seed = this.cs.seed; this.ep = o.ep || null; this.r = new RNG(hash(this.kind + this.cs.seed)); this.over = false; this.threads = []; this.s = { t: 0, flags: {}, log: [] }; this.diff = this.cs.difficulty; this.g.mode = this; this.start0 = 21 * 60; this.total = 540; this.speed = .75; this.led = Store.ledger[ledgerKey(this.cs)] || {}; }
  get level() { return this.g.level; } get p() { return this.g.player; } get left() { return this.total - this.s.t; } get hour() { return clockText(this.start0 + this.s.t); }
  f(t) { return speakFill(t, { c: CAST[this.cs.captor], id: '', role: '', cs: this.cs }); }
  log(t) { this.s.log.push([this.hour, this.f(t)]); }
  tick(dt) { if (this.g.cut || this.over) return; this.s.t += dt * this.speed * (this.g.talking ? .35 : 1); this.g.clock = this.hour; const l = this.left, h = Math.floor(l / 60), m = Math.floor(l % 60); this.ui.when(this.hour, this.where || '', l < 75); this.late = l < 75; return l; }
  /** A line spoken in passing: no camera change. */
  async bark(n, text, emo, { far } = {}) { if (!n || this.over) return; const t = speakFill(text, n.mind || { c: CAST[n.id], id: n.id, role: '', cs: this.cs }), d = Math.max(1.5, t.length * .058 + .4); n.ch.emotion = emo || n.ch.emotion; n.ch.say(t, d); this.ui.sub(far ? CAST[n.id].first + ', muffled' : CAST[n.id].first, t, d); Voice.speak(t, CAST[n.id]); await this.g.sleep(d); }
  text(id, msg, replies) { let t = this.threads.find(q => q.id === id); if (!t) this.threads.push(t = { id, name: CAST[id]?.name || id, msgs: [] }); t.msgs.push(['them', this.f(msg)]); t.replies = replies || []; t.unread = true; this.ui.toast(`Text from ${CAST[id]?.first || id}`, this.f(msg).slice(0, 92), {}); }
  ledger(v) { this.led = { ...this.led, ...v }; if (!this.ep) Store.saveLedger(ledgerKey(this.cs), v); this.g.app.flags?.(v); }
  /** kind: 'good' | 'mixed' | 'bad' */
  async finish(id, kind, title, text, facts = []) { if (this.over) return; this.over = true; this.g.playing = false; this.ui.talkClose(); this.ui.show(false); this.ui.prompt(); this.ui.rhythm(false); this.g.audio.set(kind === 'good' ? 'hope' : 'sad', .1); await this.ui.black(true); this.ledger({ [this.kind]: id }); this.app.result({ mode: this.kind, id, kind, title, text: this.f(text), facts: facts.map(([a, b]) => [a, this.f(String(b))]), log: this.s.log, cs: this.cs, opts: this.opts, ep: this.ep }); }
  save() { return { mode: this.kind, opts: this.opts, ep: this.ep?.id ?? null, s: this.pack(), threads: this.threads, title: this.cs.title, hour: this.hour, where: this.where }; }
  onKey(c) { if (c === 'KeyP' && this.openPhone) this.openPhone(); if (c === 'Tab') this.openBoard?.(); if (c === 'KeyM') this.openMap?.(); if (c === 'KeyF') this.torch?.(); }
  async comp(t, s) { await this.g.sleep(t); }
  notes() { return this.ui.stack.length ? null : this.app.notes(this); } openBoard() { this.app.notes(this); }
  dispose() { this.over = true; Voice.stop(); this.ui.rhythm(false); this.ui.ringE?.remove(); this.ui.ringE = null; this.ui.phoneClose?.(); this.ui.goal(''); this.ui.vitals([]); this.ui.keys([]); this.ui.when('', ''); }
}
/** What a captive could mention on a call without saying it outright. */
export const HINTS = {
  house: { say: '“Remember Aunt May’s laundry room? I keep thinking about it.”', text: 'Remember Aunt May’s laundry room? I keep thinking about it.', re: /laundry|washing|basement|cellar|underground|bird|garden|downstairs/, out: /basement|cellar|underground/ }, apartment: { say: '“Tell the dog next door I said hi.”', text: 'Tell the dog next door I said hi. He never stops, does he.', re: /dog|neighbou?r|traffic|third floor|stairs|radiator|upstairs/, out: /apartment|alder|third floor/ },
  hotel: { say: '“It’s like our anniversary weekend, all that red carpet.”', text: 'It’s like that anniversary weekend. All that red carpet.', re: /carpet|elevator|lift|ding|chime|room service|anniversary|housekeep/, out: /hotel|grand|room \d|floor/ }, warehouse: { say: '“I hope the roof holds in this wind.”', text: 'I hope the roof holds in this wind. You know how tin sounds.', re: /tin|roof|wind|forklift|truck|pallet|metal|echo/, out: /warehouse|kestrel|freight|loading/ },
  diner: { say: '“I’d give anything for two eggs, no toast.”', text: 'I’d give anything for two eggs, no toast. I can almost smell them.', re: /egg|toast|fry|kitchen|plates|coffee|jukebox|smell|bacon/, out: /diner|pappas|restaurant|storeroom/ }, office: { say: '“I’m still at work, aren’t I. I’m always at work.”', text: 'I’m always at work. Even now. You always said so.', re: /work|office|files|paper|printer|overtime|boss|archive/, out: /tower|ashworth|31st|archive/ },
  railcar: { say: '“Like the sleeper to your mother’s, except it never leaves.”', text: 'Like the sleeper to your mother’s, except this one never leaves.', re: /train|sleeper|track|horn|conductor|station|rail|ticket/, out: /rail ?yard|rail ?car|carriage/ }, cabin: { say: '“It’s quiet here. Like the summer with the canoe.”', text: 'It’s quiet here. Like that summer with the canoe.', re: /quiet|canoe|lake|pine|fire|stars|woods|summer|crickets/, out: /cabin|tamsen|upstate/ },
};
