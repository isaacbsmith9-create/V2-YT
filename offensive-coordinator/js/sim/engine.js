// Simulation engine: pure logic, no rendering.
//
// A play is { setup: { off, def, assign, ball }, steps: [...] }.
//  - setup.off / setup.def: { id: [x, y] } starting floor positions (feet).
//  - setup.assign: { defenderId: offensiveId } man assignments.
//  - setup.ball: offensive id holding the ball at the start.
// A step is one of:
//  { id, ms, note, moves: [{ id, to: [x,y] }], pass?: { from, to }, dribble?: id,
//    shot?: { by, type }, screen?: { by, at: [x,y] } }
// Steps run sequentially. Within a step every move interpolates linearly.

import { lerp2, clamp, dist, COURT } from '../core/geometry.js';

export const DEFAULT_MS = 700;

// Build a timeline with precomputed segment start/end positions so any time can be sampled.
export function buildTimeline(play) {
  const pos = {};
  for (const [id, p] of Object.entries({ ...play.setup.off, ...play.setup.def })) pos[id] = [...p];
  let holder = play.setup.ball || null;
  let t = 0;
  const segments = [];
  const offIds = Object.keys(play.setup.off || {});
  const defIds = Object.keys(play.setup.def || {});

  for (const step of play.steps || []) {
    const ms = Math.max(120, step.ms || DEFAULT_MS);
    const startPos = { ...pos };
    const endPos = { ...pos };
    const moveMap = {};
    for (const m of step.moves || []) {
      if (!(m.id in pos)) continue;
      moveMap[m.id] = { from: [...pos[m.id]], to: clampPoint(m.to) };
      endPos[m.id] = clampPoint(m.to);
    }
    let ball = null;
    if (step.pass && holder != null) {
      const from = step.pass.from ?? holder;
      const to = step.pass.to;
      ball = { mode: 'pass', from, to, startHolder: from, endHolder: to };
      holder = to;
    } else if (step.dribble) {
      holder = step.dribble;
      ball = { mode: 'dribble', from: holder, to: holder };
    } else if (step.shot) {
      ball = { mode: 'shot', from: step.shot.by, to: 'rim', shooter: step.shot.by, type: step.shot.type || 'jumper' };
    } else if (holder != null) {
      ball = { mode: 'hold', from: holder, to: holder };
    }
    segments.push({
      index: segments.length,
      stepId: step.id,
      start: t,
      end: t + ms,
      ms,
      startPos,
      endPos,
      moveMap,
      ball,
      holderAfter: holder,
      screen: step.screen ? { by: step.screen.by, at: clampPoint(step.screen.at) } : null,
      shot: step.shot || null,
      note: step.note || '',
      isDefense: (step.moves || []).some((m) => defIds.includes(m.id)) && !(step.moves || []).some((m) => offIds.includes(m.id)),
    });
    for (const [id, p] of Object.entries(endPos)) pos[id] = p;
    t += ms;
  }
  return { segments, duration: t, offIds, defIds, initialPos: { ...play.setup.off, ...play.setup.def }, initialBall: play.setup.ball || null };
}

function clampPoint(p) {
  return [clamp(p[0], -COURT.halfWidth, COURT.halfWidth), clamp(p[1], 0, COURT.halfLength)];
}

// Sample the simulation at time t (ms).
export function sampleAt(timeline, t) {
  const tt = clamp(t, 0, timeline.duration);
  const seg = timeline.segments.find((s) => tt >= s.start && tt < s.end) || timeline.segments[timeline.segments.length - 1];
  if (!seg) {
    return { positions: { ...timeline.initialPos }, ball: { pos: [...(timeline.initialPos[timeline.initialBall] || [0, 0])], z: 3 }, holder: timeline.initialBall, screen: null, segment: null, progress: 0, t: 0 };
  }
  const u = seg.end === seg.start ? 1 : clamp((tt - seg.start) / (seg.end - seg.start), 0, 1);
  const ease = u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2; // smooth in/out

  const positions = {};
  for (const [id, p] of Object.entries(seg.startPos)) {
    const m = seg.moveMap[id];
    positions[id] = m ? lerp2(m.from, m.to, ease) : [...p];
  }

  const ball = { pos: [0, 0], z: 3 };
  const b = seg.ball;
  let holder = seg.holderAfter;
  if (b) {
    if (b.mode === 'pass') {
      const a = positions[b.startHolder] || seg.startPos[b.startHolder] || [0, 0];
      const c = positions[b.endHolder] || seg.endPos[b.endHolder] || [0, 0];
      ball.pos = lerp2(a, c, ease);
      ball.z = 3 + Math.sin(Math.PI * u) * 6;
      holder = u < 1 ? null : b.endHolder;
    } else if (b.mode === 'shot') {
      const a = positions[b.shooter] || seg.startPos[b.shooter] || [0, 0];
      ball.pos = lerp2(a, COURT.hoop, ease);
      ball.z = 6 + Math.sin(Math.PI * u) * 8 + (1 - u) * 3;
      holder = null;
    } else {
      ball.pos = [...(positions[b.from] || [0, 0])];
      ball.z = 3;
      holder = b.from;
    }
  }
  return {
    positions,
    ball,
    holder,
    screen: seg.screen,
    segment: seg,
    progress: u,
    t: tt,
  };
}

// Path polylines per actor: start plus every destination in order.
export function pathsFor(timeline) {
  const paths = {};
  const ids = [...timeline.offIds, ...timeline.defIds];
  for (const id of ids) {
    const pts = [timeline.initialPos[id] ? [...timeline.initialPos[id]] : [0, 0]];
    for (const seg of timeline.segments) {
      const m = seg.moveMap[id];
      if (m) pts.push([...m.to]);
    }
    paths[id] = pts;
  }
  return paths;
}

// Offensive state after the first `count` steps. Used by defense reactions and counters.
export function stateAfterSteps(play, count) {
  const tl = buildTimeline({ ...play, steps: (play.steps || []).slice(0, count) });
  const seg = tl.segments[tl.segments.length - 1];
  const positions = { ...tl.initialPos };
  if (seg) Object.assign(positions, seg.endPos);
  return { positions, holder: seg ? seg.holderAfter : play.setup.ball, duration: tl.duration };
}

// Light structural validation. Returns human-readable warnings, empty when the play is sound.
export function validatePlay(play) {
  const warnings = [];
  const off = play.setup?.off || {};
  const def = play.setup?.def || {};
  const ids = new Set([...Object.keys(off), ...Object.keys(def)]);
  if (!Object.keys(off).length) warnings.push('No offensive players placed.');
  if (Object.keys(off).length !== 5) warnings.push(`Expected 5 offensive players, found ${Object.keys(off).length}.`);
  if (Object.keys(def).length && Object.keys(def).length !== 5) warnings.push(`Expected 5 defenders, found ${Object.keys(def).length}.`);
  let holder = play.setup?.ball;
  if (holder && !(holder in off)) warnings.push('Ball starts with a player who is not on offense.');
  (play.steps || []).forEach((s, i) => {
    for (const m of s.moves || []) if (!ids.has(m.id)) warnings.push(`Step ${i + 1}: move references unknown player ${m.id}.`);
    if (s.pass) {
      if (s.pass.to && !(s.pass.to in off)) warnings.push(`Step ${i + 1}: pass target ${s.pass.to} is not on offense.`);
      if (holder && s.pass.from && s.pass.from !== holder) warnings.push(`Step ${i + 1}: pass from ${s.pass.from} but ball is with ${holder}.`);
      holder = s.pass.to;
    }
    if (s.dribble) {
      if (holder && s.dribble !== holder) warnings.push(`Step ${i + 1}: ${s.dribble} dribbles but ball is with ${holder}.`);
      holder = s.dribble;
    }
    if (s.shot && holder && s.shot.by !== holder) warnings.push(`Step ${i + 1}: shot by ${s.shot.by} but ball is with ${holder}.`);
  });
  return warnings;
}

export function distanceMoved(from, to) {
  return dist(from, to);
}
