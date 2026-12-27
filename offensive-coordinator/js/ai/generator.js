// AI Play Creation Engine (rule-based, no external model).
// 1. classifyObjective: maps natural-language objectives to a tactical template.
// 2. generatePlay: builds a full play (setup, steps, reads, endings, personnel).
// 3. generateCounters: derives offensive counters to every defensive reaction, as branches.
// 4. regenerate / variations: rebuild one part without rebuilding the whole play.
import { SPOTS, COURT, towardHoop, awayFromHoop, lerp2, clampCourt, dist, shotZone } from '../core/geometry.js';
import { buildReaction, REACTIONS } from '../intel/defense.js';
import { stateAfterSteps, validatePlay } from '../sim/engine.js';

export const GENERATOR_VERSION = 'rule-v1';

const mv = (id, to) => ({ id, to });

// ---------- templates ----------
const TEMPLATES = {
  pnr: {
    name: 'High Pick-and-Roll',
    system: 'Ball-screen action',
    formation: '1-3-1 spread (handler top, screener top-left)',
    tags: ['pnr', 'downhill', 'ball-screen'],
    situations: ['late-clock', 'transition', 'end-of-game'],
    build: () => ({
      off: { '1': [-9, 26], '2': [19, 19], '3': [22, 6], '4': [-22, 6], '5': [-4, 23] },
      ball: '1',
      steps: [
        { id: 's1', ms: 900, note: 'Screener sets the screen at the top-left; handler uses it', moves: [mv('5', [-8, 21])], screen: { by: '5', at: [-8, 21] } },
        { id: 's2', ms: 800, note: 'Handler turns the corner downhill', dribble: '1', moves: [mv('1', [-13, 16])] },
        { id: 's3', ms: 800, note: 'Screener rolls to the paint', moves: [mv('5', [-2, 8])] },
        { id: 's4', ms: 600, note: 'Pass to the rolling screener', pass: { from: '1', to: '5' } },
        { id: 's5', ms: 500, note: 'Finish at the rim', shot: { by: '5', type: 'layup' } },
      ],
      reads: [
        'Big hedges: attack the gap off the dribble.',
        'Big drops: pull up for the three from the wing.',
        'Switch: post or isolate the mismatch.',
        'Blitz: pass to the rolling big or skip to the weak side.',
      ],
      endings: ['Pull-up jumper off the dribble', 'Skip to the corner three if the weak-side defender helps'],
      personnel: 'Guard who penetrates; big who screens, rolls and finishes; shooters at 2, 3 and 4.',
    }),
  },
  corner: {
    name: 'Corner Three Spacing',
    system: 'Spacing action',
    formation: '5-out with ball reversal',
    tags: ['spacing', 'corner-three', 'reversal'],
    situations: ['need-three', 'protect-lead'],
    build: () => ({
      off: { '1': [0, 27], '2': [-19, 19], '3': [19, 19], '4': [-8, 6], '5': [6, 19] },
      ball: '1',
      steps: [
        { id: 's1', ms: 600, note: 'Reverse the ball to the right wing', pass: { from: '1', to: '3' } },
        { id: 's2', ms: 900, note: 'Left wing sprints to the corner to draw the wing defender', moves: [mv('2', [-22, 6])] },
        { id: 's3', ms: 600, note: 'Skip pass to the corner', pass: { from: '3', to: '2' } },
        { id: 's4', ms: 450, note: 'Corner catch-and-shoot', shot: { by: '2', type: 'corner three' } },
      ],
      reads: ['Wing helps: skip to the corner.', 'Corner defender closes late: drive the baseline.', 'Post defender rotates: enter 4 on the block.'],
      endings: ['Drive the baseline if the closeout is late', 'Reverse to the top for a three'],
      personnel: 'Wing passer; two corner shooters with 36%+ three-point shooting; one post who can seal.',
    }),
  },
  backdoor: {
    name: 'Backdoor Cut Counter',
    system: 'Princeton-style read',
    formation: '1-4 high with a passer at the top',
    tags: ['backdoor', 'read', 'princeton'],
    situations: ['protect-lead', 'half-court'],
    build: () => ({
      off: { '1': [0, 27], '2': [-19, 19], '3': [19, 19], '4': [-22, 6], '5': [6, 19] },
      ball: '1',
      steps: [
        { id: 's1', ms: 800, note: 'Wing cuts backdoor on the overplay', moves: [mv('3', [-3, 7])] },
        { id: 's2', ms: 500, note: 'Pass lane opens; the cutter finishes', pass: { from: '1', to: '3' } },
        { id: 's3', ms: 450, note: 'Layup at the rim', shot: { by: '3', type: 'layup' } },
      ],
      reads: ['Overplay on the wing: cut backdoor.', 'Defender flat: fake the cut and re-screen with 5.', 'Help leaves the corner: skip to the open corner.'],
      endings: ['Lob to the cutter if the help is in the lane', 'Dump to 5 at the elbow'],
      personnel: 'Passer who reads the overplay; wings who cut and finish; a big at the elbow.',
    }),
  },
  post: {
    name: 'Dominant Post Entry',
    system: 'Post-entry action',
    formation: '1-4 high with a low-block post',
    tags: ['post', 'entry', 'mismatch'],
    situations: ['after-timeout', 'half-court'],
    build: () => ({
      off: { '1': [0, 27], '2': [-19, 19], '3': [19, 19], '4': [22, 6], '5': [-14, 12] },
      ball: '1',
      steps: [
        { id: 's1', ms: 900, note: 'Post seals the block', moves: [mv('5', [-8, 6])] },
        { id: 's2', ms: 600, note: 'Entry to the wing', pass: { from: '1', to: '2' } },
        { id: 's3', ms: 600, note: 'Entry pass into the post', pass: { from: '2', to: '5' } },
        { id: 's4', ms: 500, note: 'Post shot', shot: { by: '5', type: 'post hook' } },
      ],
      reads: ['Double team: pass out to 3 on the weak-side wing.', 'Fronted post: lob over from 2.', 'Top defender helps: 1 cuts backdoor.'],
      endings: ['Reverse to 4 in the corner', 'Face-up jumper from the block'],
      personnel: 'Dominant post scorer; a wing passer; shooters on the weak side.',
    }),
  },
  zone: {
    name: 'High-Low vs Zone',
    system: 'Zone-attack action',
    formation: '2-2-1 with high and low posts',
    tags: ['zone-beater', 'high-low', 'reversal'],
    situations: ['half-court', 'need-three'],
    build: () => ({
      off: { '1': [0, 27], '2': [-19, 19], '3': [19, 19], '4': [-6, 19], '5': [-10, 8] },
      ball: '1',
      steps: [
        { id: 's1', ms: 600, note: 'Reverse the ball to the wing to shift the zone', pass: { from: '1', to: '2' } },
        { id: 's2', ms: 600, note: 'Pass into the high post', pass: { from: '2', to: '4' } },
        { id: 's3', ms: 700, note: 'Low post duck-in', moves: [mv('5', [-6, 8])] },
        { id: 's4', ms: 600, note: 'High-low pass', pass: { from: '4', to: '5' } },
        { id: 's5', ms: 500, note: 'Low post shot', shot: { by: '5', type: 'post hook' } },
      ],
      reads: ['Zone sags: pass to the high post at the elbow, then to the block.', 'High post swings to the wing if the short corner closes.', 'Corner three on the reversal.'],
      endings: ['Skip to 3 in the corner after the high-low', 'Shot from the elbow by 4'],
      personnel: 'High-post passer; low-post finisher; wing and corner shooters.',
    }),
  },
  ato: {
    name: 'End-of-Game Flare',
    system: 'After-timeout action',
    formation: '1-4 with a flare for the corner',
    tags: ['ato', 'flare', 'last-shot'],
    situations: ['end-of-game', 'last-second'],
    build: () => ({
      off: { '1': [0, 27], '2': [-19, 19], '3': [19, 19], '4': [-4, 19], '5': [-8, 6] },
      ball: '1',
      steps: [
        { id: 's1', ms: 900, note: 'Flare screen from 4 frees 2 for the corner', moves: [mv('4', [-8, 17]), mv('2', [-22, 6])], screen: { by: '4', at: [-8, 17] } },
        { id: 's2', ms: 600, note: 'Pass to the corner shooter', pass: { from: '1', to: '2' } },
        { id: 's3', ms: 500, note: 'Catch and shoot', shot: { by: '2', type: 'corner three' } },
      ],
      reads: ['Flare switched: 4 rolls to the rim, pass from 1 at the top.', 'Corner denied: 3 cuts to the rim off 1.'],
      endings: ['Drive to the rim off the dribble', 'Pass to 4 on the roll'],
      personnel: 'Two shooters who can make a corner three; a flare screener; a ball handler who can pass out.',
    }),
  },
  dho: {
    name: 'DHO Mismatch Attack',
    system: 'Dribble-handoff action',
    formation: '1-3-1 with a handoff at the wing',
    tags: ['dho', 'switch', 'mismatch'],
    situations: ['protect-lead', 'late-clock'],
    build: () => ({
      off: { '1': [-6, 24], '2': [-14, 20], '3': [19, 19], '4': [-22, 6], '5': [8, 6] },
      ball: '1',
      steps: [
        { id: 's1', ms: 600, note: 'Receiver cuts to the handoff spot', moves: [mv('2', [-7, 21])] },
        { id: 's2', ms: 400, note: 'Dribble hand-off', pass: { from: '1', to: '2' } },
        { id: 's3', ms: 700, note: 'Receiver attacks the mismatch', dribble: '2', moves: [mv('2', [-11, 13])] },
        { id: 's4', ms: 500, note: 'Pull-up jumper', shot: { by: '2', type: 'pull-up jumper' } },
      ],
      reads: ['Switch onto a big: attack the bigger defender off the dribble.', 'Defender goes under: pull-up three.', 'Help rotates: pass to 5 on the short roll.'],
      endings: ['Pass to 5 rolling to the rim', 'Pull-up three from the wing'],
      personnel: 'Two wings who can handle and shoot; a big who rolls; a shooter on the weak side.',
    }),
  },
};

// ---------- objective classification ----------
export function classifyObjective(text = '') {
  const t = text.toLowerCase();
  const pick = (re) => re.test(t);
  let key = 'pnr';
  if (pick(/end[- ]of[- ]game|last[- ]second|last shot|ato|buzzer|final possession|game[- ]winning/)) key = 'ato';
  else if (pick(/post|dominant|big man|low block|seal|interior/)) key = 'post';
  else if (pick(/zone|2-3|3-2|1-3-1|matchup/)) key = 'zone';
  else if (pick(/backdoor|back door|overplay|princeton|read/)) key = 'backdoor';
  else if (pick(/switch|mismatch|iso|dho|hand[- ]?off|hand off/)) key = 'dho';
  else if (pick(/corner|spacing|three|3-pointer|spot|shooter|open look/)) key = 'corner';
  else if (pick(/pick|pnr|downhill|ball screen|attack|drive|point guard|guard/)) key = 'pnr';

  let scheme = null;
  if (pick(/2-3 zone|2-3/)) scheme = 'zone-23';
  else if (pick(/3-2 zone|3-2/)) scheme = 'zone-32';
  else if (pick(/1-3-1/)) scheme = 'zone-131';
  else if (pick(/zone/)) scheme = 'zone-23';
  else if (pick(/switch/)) scheme = 'switch';
  else if (pick(/blitz|trap|press/)) scheme = 'blitz';
  else if (pick(/drop/)) scheme = 'drop';
  else if (pick(/hedge/)) scheme = 'hedge';
  else if (pick(/ice/)) scheme = 'ice';
  else if (pick(/man/)) scheme = 'man';

  return { key, mirror: pick(/\bright\b/) && !pick(/\bleft\b/), defenseScheme: scheme || 'switch', tags: TEMPLATES[key].tags };
}

// ---------- helpers ----------
function defaultDefense(off) {
  const def = {};
  const assign = {};
  for (const [id, p] of Object.entries(off)) {
    const d = `X${id}`;
    def[d] = clampCourt(towardHoop(p, 3.5));
    assign[d] = id;
  }
  return { def, assign };
}

function mapPoints(play, fn) {
  const out = JSON.parse(JSON.stringify(play));
  const mapMap = (obj) => Object.fromEntries(Object.entries(obj).map(([k, p]) => [k, fn(p)]));
  out.setup.off = mapMap(out.setup.off);
  out.setup.def = mapMap(out.setup.def);
  out.steps = out.steps.map((s) => ({
    ...s,
    moves: (s.moves || []).map((m) => ({ ...m, to: fn(m.to) })),
    screen: s.screen ? { ...s.screen, at: fn(s.screen.at) } : undefined,
  }));
  return out;
}

export function mirrorPlay(play) {
  return mapPoints(play, (p) => [-p[0], p[1]]);
}

// Who does what at a given trigger: the handler, the screener and the weak-side player.
export function rolesAt(play, triggerIdx) {
  const steps = play.steps || [];
  const trig = steps[triggerIdx] || null;
  const before = stateAfterSteps(play, triggerIdx + 1);
  const handler = before.holder || play.setup.ball;
  const others = Object.keys(play.setup.off).filter((id) => id !== handler);
  const screener = trig?.screen?.by || others.sort((a, b) => dist(before.positions[a], before.positions[handler]) - dist(before.positions[b], before.positions[handler]))[0];
  const weak = others
    .filter((id) => id !== screener)
    .sort((a, b) => Math.abs(before.positions[b][0] - before.positions[handler][0]) - Math.abs(before.positions[a][0] - before.positions[handler][0]))[0];
  return { handler, screener, weak, at: trig?.screen?.at || before.positions[screener], pos: before.positions };
}

export function triggerIndexFor(play) {
  const steps = play.steps || [];
  let i = steps.findIndex((s) => s.screen);
  if (i >= 0) return i;
  i = steps.findIndex((s) => s.dribble);
  if (i >= 0) return i;
  return 0;
}

// ---------- counters ----------
const COUNTER_TEMPLATES = {
  blitz: (r) => ({
    name: 'Skip pass to the weak side',
    why: 'A blitz leaves the weak side open for one beat. A skip pass to a shooter on the far side beats the rotation.',
    steps: [
      { id: 'c1', ms: 500, note: 'Handler passes out of the trap', pass: { from: r.handler, to: r.weak } },
      { id: 'c2', ms: 450, note: 'Skip-pass shot', shot: { by: r.weak, type: 'three' } },
    ],
  }),
  drop: (r) => ({
    name: 'Pull-up three off the drop',
    why: 'A dropped big leaves the handler a clean pull-up from the wing.',
    steps: [
      { id: 'c1', ms: 600, note: 'Handler attacks the gap and sets up', moves: [mv(r.handler, [r.pos[r.handler][0] * 0.6, 24])] },
      { id: 'c2', ms: 500, note: 'Pull-up three', shot: { by: r.handler, type: 'pull-up three' } },
    ],
  }),
  switch: (r) => ({
    name: 'Post the mismatch',
    why: 'A switch often puts a smaller defender on the screener. Posting him creates the matchup.',
    steps: [
      { id: 'c1', ms: 800, note: 'Screener posts up the switched defender', moves: [mv(r.screener, [r.at[0] * 0.5, 9])] },
      { id: 'c2', ms: 600, note: 'Entry pass', pass: { from: r.handler, to: r.screener } },
      { id: 'c3', ms: 450, note: 'Post shot', shot: { by: r.screener, type: 'post hook' } },
    ],
  }),
  hedge: (r) => ({
    name: 'Slip the screen',
    why: 'A hedge leaves the screener open to slip toward the rim before the big recovers.',
    steps: [
      { id: 'c1', ms: 500, note: 'Screener slips to the rim', moves: [mv(r.screener, [r.at[0] * 0.4, 8])] },
      { id: 'c2', ms: 450, note: 'Pass to the slipping screener', pass: { from: r.handler, to: r.screener } },
      { id: 'c3', ms: 450, note: 'Layup', shot: { by: r.screener, type: 'layup' } },
    ],
  }),
  ice: (r) => ({
    name: 'Reverse to the weak side',
    why: 'Icing forces the handler toward the sideline; a reversal to the far side uses the space the ice creates.',
    steps: [
      { id: 'c1', ms: 500, note: 'Handler reverses to the weak side', pass: { from: r.handler, to: r.weak } },
      { id: 'c2', ms: 450, note: 'Corner three off the reversal', shot: { by: r.weak, type: 'corner three' } },
    ],
  }),
  'show-recover': (r) => ({
    name: 'Pop to the elbow',
    why: 'A show-and-recover defender is high for a moment; the screener pops to the elbow into the gap.',
    steps: [
      { id: 'c1', ms: 500, note: 'Screener pops to the elbow', moves: [mv(r.screener, [r.at[0] * 0.5, 19])] },
      { id: 'c2', ms: 500, note: 'Pass to the elbow', pass: { from: r.handler, to: r.screener } },
      { id: 'c3', ms: 450, note: 'Elbow jumper', shot: { by: r.screener, type: 'elbow jumper' } },
    ],
  }),
};

export function generateCounters(play) {
  const triggerIdx = triggerIndexFor(play);
  const roles = rolesAt(play, triggerIdx);
  const branches = [];
  for (const reaction of REACTIONS) {
    const built = buildReaction(reaction.id, play, triggerIdx);
    const counterDef = COUNTER_TEMPLATES[reaction.id](roles);
    const all = [...(play.steps || []).slice(0, triggerIdx + 1), ...built.steps, ...counterDef.steps];
    const warnings = validatePlay({ ...play, steps: all });
    branches.push({
      id: `br-${reaction.id}`,
      reaction: reaction.id,
      reactionName: reaction.name,
      name: counterDef.name,
      explanation: built.explanation,
      why: counterDef.why,
      triggerIndex: triggerIdx,
      reactionSteps: built.steps,
      counterSteps: counterDef.steps,
      warnings,
    });
  }
  return branches;
}

// Steps for a branch timeline: main play to the trigger, then reaction, then counter.
export function branchSteps(play, branch) {
  return [...(play.steps || []).slice(0, (branch.triggerIndex ?? 0) + 1), ...(branch.reactionSteps || []), ...(branch.counterSteps || [])];
}

// ---------- play generation ----------
export function generatePlay(objective, opts = {}) {
  const cls = classifyObjective(objective);
  const tpl = TEMPLATES[cls.key];
  const built = tpl.build();
  let play = {
    name: tpl.name,
    objective: objective.trim() || tpl.name,
    system: tpl.system,
    formation: tpl.formation,
    tags: [...tpl.tags],
    situations: [...tpl.situations],
    setup: { off: built.off, ...defaultDefense(built.off), ball: built.ball },
    steps: built.steps,
    reads: built.reads,
    endings: built.endings,
    personnel: built.personnel,
    defenseScheme: cls.defenseScheme,
    favorite: false,
    source: 'ai',
    generatorVersion: GENERATOR_VERSION,
    notes: '',
  };
  if (cls.mirror) play = mirrorPlay(play);
  if (opts.situation) {
    play.situations = [...new Set([...play.situations, opts.situation])];
    play.tags.push(`situation:${opts.situation}`);
  }
  if (opts.personnelNote) play.personnel = `${play.personnel} Roster fit: ${opts.personnelNote}`;
  play.name = `${play.name}${cls.mirror ? ' (right side)' : ''}`;
  play.branches = generateCounters(play);
  return play;
}

// Regenerate one part of an existing play without rebuilding the rest.
export function regeneratePart(play, part) {
  if (part === 'counters') return { ...play, branches: generateCounters(play) };
  if (part === 'entry') {
    // Alternative entry: swap the two wing players and re-derive counters.
    const swapped = swapIds(play, '2', '3');
    return { ...swapped, name: `${play.name} – alt entry`, branches: generateCounters(swapped) };
  }
  if (part === 'mirror') {
    const m = mirrorPlay(play);
    return { ...m, name: `${play.name} – mirror`, branches: generateCounters(m) };
  }
  if (part === 'late-clock') {
    // Keep the base steps but drop their final shot, then attack from the actual ball holder.
    const base = (play.steps || []).filter((s) => !s.shot);
    const after = stateAfterSteps({ ...play, steps: base }, base.length);
    const handler = after.holder || play.setup.ball;
    const pos = after.positions[handler] || [0, 20];
    const variant = {
      ...play,
      name: `${play.name} – late clock`,
      tags: [...new Set([...play.tags, 'late-clock'])],
      steps: [
        ...base,
        { id: 'lc1', ms: 700, note: 'Late clock: attack off the dribble', dribble: handler, moves: [mv(handler, [pos[0] * 0.5, 16])] },
        { id: 'lc2', ms: 450, note: 'Pull-up before the buzzer', shot: { by: handler, type: 'pull-up jumper' } },
      ],
    };
    return { ...variant, branches: generateCounters(variant) };
  }
  if (part === 'endings') {
    return { ...play, endings: [...(play.endings || []), 'Late-clock pull-up off the dribble'] };
  }
  throw new Error(`Unknown part: ${part}`);
}

function swapIds(play, a, b) {
  const sw = (id) => (id === a ? b : id === b ? a : id);
  const swapObj = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, v]));
  const out = JSON.parse(JSON.stringify(play));
  const off = {};
  for (const [k, p] of Object.entries(out.setup.off)) off[sw(k)] = p;
  out.setup.off = off;
  out.setup.assign = Object.fromEntries(Object.entries(out.setup.assign).map(([d, o]) => [d, sw(o)]));
  out.setup.ball = sw(out.setup.ball);
  out.steps = out.steps.map((s) => ({
    ...s,
    moves: (s.moves || []).map((m) => ({ ...m, id: sw(m.id) })),
    pass: s.pass ? { from: sw(s.pass.from), to: sw(s.pass.to) } : undefined,
    dribble: s.dribble ? sw(s.dribble) : undefined,
    shot: s.shot ? { ...s.shot, by: sw(s.shot.by) } : undefined,
    screen: s.screen ? { ...s.screen, by: sw(s.screen.by) } : undefined,
  }));
  void swapObj;
  return out;
}

export function playSummary(play) {
  return {
    shots: (play.steps || []).filter((s) => s.shot).map((s) => `${s.shot.by} ${s.shot.type}`),
    passes: (play.steps || []).filter((s) => s.pass).length,
    screens: (play.steps || []).filter((s) => s.screen).length,
    zone: play.steps?.find((s) => s.shot) ? shotZone(play.setup.off[play.steps.find((s) => s.shot).shot.by] || [0, 0]) : null,
  };
}

export { COURT, SPOTS, lerp2, awayFromHoop };
