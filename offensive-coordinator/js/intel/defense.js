// Defensive intelligence.
// 1. SCHEMES: reference descriptions of coverages.
// 2. REACTIONS: rule-based defender responses to a screen/drive, computed from the play's geometry.
//    These are deterministic heuristics, not an autonomous basketball AI.
import { stateAfterSteps } from '../sim/engine.js';
import { towardHoop, lerp2, dist, clampCourt, COURT } from '../core/geometry.js';

export const SCHEMES = [
  { id: 'man', name: 'Man-to-man', desc: 'Each defender guards one offensive player; help and recover on drives.' },
  { id: 'zone-23', name: '2-3 zone', desc: 'Two top defenders, three at the baseline. Weak at the corners and the elbows.' },
  { id: 'zone-32', name: '3-2 zone', desc: 'Three top defenders, two low. Strong on the middle, exposed on the wings and short corners.' },
  { id: 'zone-131', name: '1-3-1 zone', desc: 'One top defender, three across the middle, one at the baseline. Pressure on the wings, gaps in the corners.' },
  { id: 'matchup', name: 'Matchup zone', desc: 'Zone rules that shift to match offensive players in each zone.' },
  { id: 'pack-line', name: 'Pack Line', desc: 'Defense sags to the paint and protects the rim; invites perimeter shots.' },
  { id: 'switch', name: 'Switching', desc: 'Defenders switch on screens. Creates mismatches for bigs and guards.' },
  { id: 'drop', name: 'Drop coverage', desc: 'Big defender drops back into the paint on a ball screen.' },
  { id: 'blitz', name: 'Blitzing', desc: 'Two defenders trap the ball handler on a screen.' },
  { id: 'hedge', name: 'Hedging', desc: 'Screener defender steps out briefly, then recovers.' },
  { id: 'ice', name: 'Ice coverage', desc: 'Defender forces the ball handler toward the sideline.' },
  { id: 'show-recover', name: 'Show and recover', desc: 'Defender shows high, then returns to the screener.' },
  { id: 'denial', name: 'Denial', desc: 'Defender takes away the passing lane to a key player.' },
  { id: 'help-side', name: 'Help-side rotations', desc: 'Weak-side defenders rotate to the ball and recover to shooters.' },
  { id: 'press', name: 'Press defense', desc: 'Pressure full court to force turnovers; rotation based on trap points.' },
];

export const REACTIONS = [
  { id: 'switch', name: 'Switch', evidence: 'Defender of the handler takes the screener; screener defender takes the handler.' },
  { id: 'drop', name: 'Drop', evidence: 'Screener defender drops into the paint; handler defender fights over.' },
  { id: 'blitz', name: 'Blitz', evidence: 'Screener defender traps the handler at the screen; the handler must pass out.' },
  { id: 'hedge', name: 'Hedge', evidence: 'Screener defender steps out, then recovers to the roll.' },
  { id: 'ice', name: 'Ice', evidence: 'Handler defender forces the ball to the sideline.' },
  { id: 'show-recover', name: 'Show and recover', evidence: 'Screener defender shows high, then recovers to the screener.' },
];

const sign = (v) => (v < 0 ? -1 : 1);

// Build defender moves for one reaction to a screen/drive at step `triggerIdx`.
// Returns { steps, roles, explanation } where steps can be appended to a play's steps.
export function buildReaction(reaction, play, triggerIdx) {
  const steps = play.steps || [];
  const trigger = steps[triggerIdx] || null;
  const before = stateAfterSteps(play, triggerIdx + 1);
  const handler = before.holder || play.setup.ball;
  const screener = trigger?.screen?.by
    || Object.keys(play.setup.off).filter((id) => id !== handler).sort((a, b) => dist(before.positions[a], before.positions[handler]) - dist(before.positions[b], before.positions[handler]))[0];
  const at = trigger?.screen?.at || lerp2(before.positions[handler], before.positions[screener], 0.5);

  const assign = play.setup.assign || {};
  const defOf = (offId) => Object.keys(assign).find((d) => assign[d] === offId) || `X${offId}`;
  const hD = defOf(handler);
  const sD = defOf(screener);

  // Where the handler and the screener go next, if the play already moves them.
  const nextDest = (id, fallback) => {
    for (const s of steps.slice(triggerIdx + 1)) {
      const m = (s.moves || []).find((mv) => mv.id === id);
      if (m) return m.to;
    }
    return fallback;
  };
  const hNext = nextDest(handler, towardHoop(before.positions[handler], 4));
  const rollPoint = nextDest(screener, towardHoop(at, 8));

  const hx = before.positions[handler][0];
  const hy = before.positions[handler][1];
  const ms = 650;
  const roles = { handler, screener, handlerDefender: hD, screenerDefender: sD, screenAt: at };
  let out = [];
  let explanation = '';

  switch (reaction) {
    case 'switch':
      out = [{ ms, moves: [{ id: hD, to: clampCourt(rollPoint) }, { id: sD, to: clampCourt(hNext) }] }];
      explanation = `Switch: ${hD} takes the screener, ${sD} takes the handler. Creates a size or speed mismatch if the offense has one.`;
      break;
    case 'drop':
      out = [{ ms, moves: [{ id: sD, to: clampCourt(towardHoop(at, 6)) }, { id: hD, to: clampCourt(towardHoop(hNext, 3)) }] }];
      explanation = `Drop: ${sD} sinks into the paint, ${hD} fights over the screen. Handler gets a pull-up three.`;
      break;
    case 'blitz':
      out = [{ ms, moves: [{ id: sD, to: clampCourt(towardHoop(hNext, 1)) }, { id: hD, to: clampCourt(lerp2(hNext, at, 0.25)) }] }];
      explanation = `Blitz: ${sD} and ${hD} trap the handler at the screen. The handler must pass out before the trap closes.`;
      break;
    case 'hedge':
      out = [
        { ms: 450, moves: [{ id: sD, to: clampCourt(lerp2(at, hNext, 0.35)) }, { id: hD, to: clampCourt(towardHoop(hNext, 3)) }] },
        { ms: 550, moves: [{ id: sD, to: clampCourt(rollPoint) }] },
      ];
      explanation = `Hedge: ${sD} steps out briefly, then recovers to the roll. The slip or the pop is the counter.`;
      break;
    case 'ice': {
      const s = sign(hx) || 1;
      out = [{ ms, moves: [{ id: hD, to: clampCourt([hx - s * 2, hy + 2]) }, { id: sD, to: clampCourt(towardHoop(at, 4)) }] }];
      explanation = `Ice: ${hD} stands on the middle side and forces the handler toward the sideline. The screener defender sags to help.`;
      break;
    }
    case 'show-recover':
      out = [
        { ms: 450, moves: [{ id: sD, to: clampCourt(lerp2(at, hNext, 0.45)) }, { id: hD, to: clampCourt(towardHoop(hNext, 2)) }] },
        { ms: 550, moves: [{ id: sD, to: clampCourt(rollPoint) }] },
      ];
      explanation = `Show and recover: ${sD} shows high to slow the handler, then returns to the screener.`;
      break;
    default:
      explanation = 'Unknown reaction.';
  }
  return { steps: out, roles, explanation, reaction };
}

// Defensive grade of a play: how many of the reactions leave a clean look for the offense.
export function reactionLabel(id) {
  return REACTIONS.find((r) => r.id === id)?.name || id;
}

export { COURT };
