// Coordinator intelligence: play calling, lineup recommendations, scouting reports and a
// rule-based chat router over saved data. No language model is connected; every answer is
// produced from saved records and the built-in knowledge library.
import { store } from '../core/store.js';
import { generatePlay, generateCounters } from './generator.js';
import { ALL_KNOWLEDGE, knowledgeByName, SITUATIONS } from '../intel/knowledge.js';
import { SCHEMES } from '../intel/defense.js';
import { offensiveEfficiency } from '../core/analytics.js';

// ---------- play calling ----------
// situation: { scoreDiff (our points minus theirs), secondsLeft, shotClock, defense (scheme id) }
export function recommendCall(situation = {}) {
  const { scoreDiff = 0, secondsLeft = 720, shotClock = 24, defense = null } = situation;
  const reasons = [];
  let want = [];
  let sitHint = null;

  if (secondsLeft <= 10 && scoreDiff <= 0) {
    reasons.push(`${secondsLeft}s left and ${scoreDiff === 0 ? 'tied' : `down ${-scoreDiff}`}: a last-possession situation.`);
    want = ['ato', 'last-shot', 'flare'];
    sitHint = 'end-of-game';
  } else if (scoreDiff <= -3 && secondsLeft <= 120) {
    reasons.push(`Down ${-scoreDiff} with ${secondsLeft}s left: need a quick three.`);
    want = ['spacing', 'corner-three', 'zone-beater'];
    sitHint = 'need-three';
  } else if (scoreDiff >= 1 && secondsLeft > 120) {
    reasons.push(`Ahead by ${scoreDiff} with time left: protect the lead with a controlled possession.`);
    want = ['dho', 'read', 'backdoor', 'mismatch'];
    sitHint = 'protect-lead';
  } else if (shotClock <= 7) {
    reasons.push(`Shot clock at ${shotClock}: choose a fast action that reaches a shot.`);
    want = ['late-clock', 'pnr', 'dho'];
    sitHint = 'late-clock';
  } else {
    reasons.push('Normal possession: choose a base action with options.');
    want = ['pnr', 'post', 'spacing'];
  }

  if (defense) {
    const label = SCHEMES.find((s) => s.id === defense)?.name || defense;
    reasons.push(`Defense shown: ${label}.`);
    if (defense.startsWith('zone')) want.push('zone-beater', 'high-low');
    if (defense === 'switch') want.push('dho', 'mismatch', 'post');
    if (defense === 'blitz' || defense === 'hedge') want.push('pnr', 'slip');
    if (defense === 'drop') want.push('spacing', 'pnr');
  }

  const plays = store.all('plays');
  if (!plays.length) return { empty: true, reasons, message: 'Playbook is empty. Create plays in AI Play Creator first.' };

  const eff = offensiveEfficiency(plays.map((p) => p.id));
  const scored = plays.map((p) => {
    let score = 0;
    for (const t of p.tags || []) if (want.includes(t)) score += 2;
    if (sitHint && (p.situations || []).includes(sitHint)) score += 3;
    if (defense && (p.defenseScheme === defense || (p.branches || []).some((b) => b.reaction === defense))) score += 1;
    const e = eff[p.id];
    if (e && e.possessions >= 5 && e.ppp != null) score += Math.max(-1, Math.min(2, (e.ppp - 1) * 4));
    return { play: p, score };
  }).sort((a, b) => b.score - a.score || (a.play.name < b.play.name ? -1 : 1));

  const [first, second] = scored;
  if (!first || first.score === 0) reasons.push('No saved play matches this situation directly; using the best available base action.');
  const primary = first?.play || null;
  const secondary = second?.play || null;
  const counterBranch = primary ? (primary.branches || [])[0] : null;
  return {
    reasons,
    primary,
    secondary,
    counter: counterBranch ? { name: counterBranch.name, why: counterBranch.why, reaction: counterBranch.reactionName } : null,
    alternative: scored.find((s) => s.play.id !== primary?.id && s.play.id !== secondary?.id)?.play || null,
  };
}

// ---------- lineup and personnel ----------
export function recommendFromRoster(players = store.all('players')) {
  if (!players.length) return { empty: true, lines: ['Add players in Personnel to get lineup-specific recommendations.'] };
  const by = (fn) => [...players].sort((a, b) => fn(b) - fn(a))[0];
  const rate = (p, k) => Number(p.ratings?.[k] ?? 0);
  const handler = by((p) => rate(p, 'ballHandling') + rate(p, 'decisionMaking'));
  const screener = by((p) => rate(p, 'screening') + rate(p, 'pnr') * 0.5);
  const post = by((p) => rate(p, 'post'));
  const shooters = players.filter((p) => rate(p, 'shooting') >= 7);
  const lines = [];
  if (handler && rate(handler, 'ballHandling') >= 6) {
    const actionPick = screener && screener.id !== handler.id && rate(screener, 'screening') >= 6 ? 'High pick-and-roll' : 'Dribble-drive attack';
    lines.push(`${handler.name} (ball handling ${rate(handler, 'ballHandling')}) → run ${actionPick}.`);
  }
  if (post && rate(post, 'post') >= 7) lines.push(`${post.name} (post ${rate(post, 'post')}) → post entry and high-low options.`);
  if (shooters.length >= 3) lines.push(`${shooters.length} shooters rated 7+ → spacing actions: corner three, DHO, flare.`);
  else if (shooters.length) lines.push(`Only ${shooters.length} shooter(s) rated 7+ → use screens to create catch-and-shoot looks, avoid four-out spacing.`);
  if (!lines.length) lines.push('Ratings are mostly below 6; no strong archetype yet. Re-rate after the next evaluation.');
  return { empty: false, lines, handler, screener, post, shooters };
}

// ---------- scouting report ----------
export function scoutingReport(team = null) {
  const notes = store.all('scouting').filter((n) => !team || (n.team || '').toLowerCase() === team.toLowerCase());
  const groups = { observed: [], statistical: [], hypothesis: [] };
  for (const n of notes) (groups[n.evidence] || groups.observed).push(n);
  return { total: notes.length, groups };
}

export const EVIDENCE = {
  observed: 'Confirmed observation',
  statistical: 'Statistical evidence',
  hypothesis: 'Tactical hypothesis',
};

// ---------- chat router ----------
const help = [
  'I can work from your saved data. Try:',
  '• "Create a play to get our point guard downhill"',
  '• "Create a play against a 2-3 zone"',
  '• "Compare Princeton and motion offense"',
  '• "What is a DHO?"',
  '• "What should I call down 2 with 12 seconds?"',
  '• "Show my playbook", "Show my identity", "Show my roster", "Scouting report"',
].join('\n');

export function chat(input) {
  const text = (input || '').trim();
  const t = text.toLowerCase();
  if (!text) return { text: 'Ask about a play, a system, a lineup or a situation.' };
  if (/^(help|\?)$/.test(t)) return { text: help };

  if (/^(create|generate|design|build|make|add)\b/.test(t) || /\bplay (against|to|for|that)\b/.test(t)) {
    const play = generatePlay(text);
    const saved = store.upsert('plays', { ...play, identityId: store.activeIdentity()?.id || null });
    return {
      text: `Created "${saved.name}" and saved it to the playbook.\nObjective: ${saved.objective}\nSystem: ${saved.system}\nReaction branches: ${saved.branches.length}.`,
      links: [{ label: 'Open in 3D Lab', href: `#/lab/${saved.id}` }, { label: 'Counters', href: `#/counters/${saved.id}` }],
    };
  }

  const cmp = t.match(/compare (.+?) (?:and|vs\.?|versus|with) (.+)/);
  if (cmp) {
    const a = knowledgeByName(findKnowledgeName(cmp[1]));
    const b = knowledgeByName(findKnowledgeName(cmp[2]));
    if (!a || !b) return { text: 'I could not find both items in the library. Check the names in Systems Library.' };
    const rows = ['summary', 'positioning', 'timing', 'personnel', 'limitations'];
    return {
      text: [`${a.name} vs ${b.name}`, ...rows.map((r) => `${r}:\n  A: ${a[r]}\n  B: ${b[r]}`)].join('\n'),
      links: [{ label: 'Open Systems Library', href: '#/systems' }],
    };
  }

  const what = t.match(/^(?:what is|what's|explain|define|tell me about)\s+(?:an?\s+|the\s+)?(.+?)[?.!]?$/);
  if (what) {
    const k = ALL_KNOWLEDGE.find((x) => t.includes(x.name.toLowerCase()) || x.name.toLowerCase().includes(what[1]));
    if (!k) return { text: 'Not in the library yet. Browse Systems Library for the full list.' };
    return {
      text: [k.name, k.summary, `Positioning: ${k.positioning}`, `Timing: ${k.timing}`, `Personnel: ${k.personnel}`, `Advantages: ${k.advantages.join('; ')}`, `Limitations: ${k.limitations.join('; ')}`, `Counters: ${k.counters.join('; ')}`].join('\n'),
      links: [{ label: 'Open in Systems Library', href: '#/systems' }],
    };
  }

  if (/call|down \d|up \d|seconds|shot clock|what should we run/.test(t)) {
    const d = t.match(/(down|up) (\d+)/);
    const s = t.match(/(\d+)\s*(?:seconds|sec|s\b)/);
    const sc = t.match(/shot clock (?:at )?(\d+)/);
    const diff = d ? (d[1] === 'down' ? -Number(d[2]) : Number(d[2])) : 0;
    const rec = recommendCall({ scoreDiff: diff, secondsLeft: s ? Number(s[1]) : 720, shotClock: sc ? Number(sc[1]) : 24 });
    if (rec.empty) return { text: rec.message };
    return {
      text: [...rec.reasons, `Primary: ${rec.primary?.name || '—'}`, `Secondary: ${rec.secondary?.name || '—'}`, rec.counter ? `Counter to watch: ${rec.counter.name} (${rec.counter.why})` : ''].filter(Boolean).join('\n'),
      links: rec.primary ? [{ label: 'Open primary', href: `#/lab/${rec.primary.id}` }] : [],
    };
  }

  if (/playbook|my plays|show plays/.test(t)) {
    const plays = store.all('plays');
    if (!plays.length) return { text: 'The playbook is empty. Ask me to create a play.' };
    return { text: plays.map((p) => `• ${p.name}${p.favorite ? ' ★' : ''}: ${p.objective}`).join('\n'), links: [{ label: 'Open Playbook', href: '#/playbook' }] };
  }

  if (/identity/.test(t)) {
    const id = store.activeIdentity();
    if (!id) return { text: 'No offensive identity yet. Create one in Offensive Identity.', links: [{ label: 'Create identity', href: '#/identity' }] };
    return { text: `${id.name}\nPhilosophy: ${id.philosophy || '—'}\nPace: ${id.pace || '—'}\nSpacing: ${id.spacing || '—'}\nPrimary actions: ${(id.primaryActions || []).join(', ') || '—'}`, links: [{ label: 'Open identity', href: '#/identity' }] };
  }

  if (/roster|players|lineup|personnel/.test(t)) {
    const r = recommendFromRoster();
    return { text: r.empty ? r.lines[0] : r.lines.join('\n'), links: [{ label: 'Open Personnel', href: '#/personnel' }] };
  }

  if (/scout/.test(t)) {
    const r = scoutingReport();
    if (!r.total) return { text: 'No scouting notes saved yet. Add observations in Opponent Scouting.', links: [{ label: 'Opponent Scouting', href: '#/scouting' }] };
    return {
      text: Object.entries(r.groups).map(([k, list]) => `${EVIDENCE[k]} (${list.length}):\n${list.slice(0, 5).map((n) => `  • ${n.text}`).join('\n') || '  none'}`).join('\n'),
      links: [{ label: 'Open Opponent Scouting', href: '#/scouting' }],
    };
  }

  if (/counter/.test(t)) {
    const play = store.all('plays').find((p) => t.includes(p.name.toLowerCase().split(' (')[0])) || store.all('plays')[0];
    if (!play) return { text: 'No plays to counter yet.' };
    const br = play.branches?.length ? play.branches : generateCounters(play);
    return { text: `${play.name}:\n${br.map((b) => `• vs ${b.reactionName}: ${b.name} — ${b.why}`).join('\n')}`, links: [{ label: 'Open counters', href: `#/counters/${play.id}` }] };
  }

  if (/situation|situational/.test(t)) {
    return { text: SITUATIONS.map((s) => `• ${s.name}: ${s.objective}`).join('\n'), links: [{ label: 'Situational Offense', href: '#/situational' }] };
  }

  return { text: `I do not have a rule for that yet.\n\n${help}` };
}

function findKnowledgeName(fragment) {
  const f = fragment.trim().toLowerCase();
  const hit = ALL_KNOWLEDGE.find((k) => k.name.toLowerCase().includes(f) || f.includes(k.name.toLowerCase().split(' (')[0]));
  return hit ? hit.name : fragment;
}
