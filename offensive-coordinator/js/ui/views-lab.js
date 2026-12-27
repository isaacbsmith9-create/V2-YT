import { store } from '../core/store.js';
import { h, field, select, textInput, toast, empty, section, badge } from './dom.js';
import { CourtLab } from '../sim/lab3d.js';
import { buildTimeline, validatePlay, stateAfterSteps } from '../sim/engine.js';
import { REACTIONS, SCHEMES } from '../intel/defense.js';
import { generateCounters, branchSteps, regeneratePart, triggerIndexFor } from '../ai/generator.js';
import { COURT } from '../core/geometry.js';

let current = null; // { lab, cleanup }

export function teardownLab() {
  if (current) {
    current.lab.dispose();
    current = null;
  }
}

const ALL_IDS = ['1', '2', '3', '4', '5', 'X1', 'X2', 'X3', 'X4', 'X5'];
const STEP_TYPES = [
  { value: 'move', label: 'Move (cut, screen, roll)' },
  { value: 'pass', label: 'Pass' },
  { value: 'dribble', label: 'Dribble' },
  { value: 'shot', label: 'Shot' },
  { value: 'screen', label: 'Screen' },
];

function describeStep(s, i, holderBefore) {
  if (s.pass) return `Pass ${s.pass.from} → ${s.pass.to}`;
  if (s.dribble) return `Dribble ${s.dribble}`;
  if (s.shot) return `Shot by ${s.shot.by} (${s.shot.type || 'jumper'})`;
  if (s.screen) return `Screen by ${s.screen.by}`;
  const who = (s.moves || []).map((m) => m.id).join(', ');
  return `Move ${who || '—'}`;
}

export function renderLab(root, params = {}) {
  teardownLab();
  const play = store.get('plays', params.id);
  if (!play) {
    root.append(empty('Play not found. It may have been deleted.', h('a', { class: 'btn', href: '#/playbook' }, 'Back to playbook')));
    return;
  }

  // Working copy: edits stay in memory until saved.
  let working = structuredClone(play);
  let dirty = false;
  let mode = 'base'; // base | reaction
  let reaction = params.branch ? (play.branches || []).find((b) => b.id === params.branch)?.reaction || 'switch' : 'base';
  let includeCounter = true;
  let pickMode = false;
  let pickTarget = null;
  let editing = false;
  let selectedId = null;

  const stage = h('div', { class: 'stage', 'aria-label': '3D court, half court' });
  const title = h('h1', {}, play.name);
  const caption = h('p', { class: 'muted small', role: 'status' });
  const timeBar = h('input', { type: 'range', min: 0, max: 1000, value: 0, class: 'scrub', 'aria-label': 'Timeline' });
  const timeLabel = h('span', { class: 'mono' }, '0.0 s');
  const stepList = h('ol', { class: 'steps' });
  const warnBox = h('div', { class: 'warnings' });
  const reactionBox = h('div', { class: 'reaction-note' });
  const pickBtn = h('button', { class: 'btn small', onclick: () => togglePick(), 'aria-pressed': 'false' }, 'Pick destination on court');
  const statusBadge = badge('rule');

  const activeTimeline = () => {
    if (mode === 'reaction') {
      const br = (working.branches || []).find((b) => b.reaction === reaction);
      if (br) {
        const steps = includeCounter ? branchSteps(working, br) : [...working.steps.slice(0, br.triggerIndex + 1), ...br.reactionSteps];
        return buildTimeline({ ...working, steps });
      }
    }
    return buildTimeline(working);
  };

  let timeline = activeTimeline();
  const lab = new CourtLab(stage, {
    onPlayerMove: (id, p, commit) => {
      if (!editing) return;
      if (working.setup.off[id]) working.setup.off[id] = [...p];
      else if (working.setup.def[id]) working.setup.def[id] = [...p];
      else return;
      dirty = true;
      if (commit) store.upsert('plays', { id: working.id, setup: working.setup });
      refresh(false);
    },
    onFloorClick: (p) => {
      if (!pickMode || !pickTarget) return;
      pickTarget(p);
      togglePick(false);
    },
    onTick: ({ t, sample, ended }) => {
      timeBar.value = String(Math.round((t / Math.max(1, timeline.duration)) * 1000));
      timeLabel.textContent = `${(t / 1000).toFixed(1)} s`;
      if (sample?.segment) caption.textContent = sample.segment.note || '';
      if (ended) caption.textContent = `Finished. ${caption.textContent}`;
    },
  });
  lab.setTimeline(timeline);
  current = { lab, cleanup: () => {} };

  const togglePick = (force) => {
    pickMode = force ?? !pickMode;
    pickBtn.setAttribute('aria-pressed', String(pickMode));
    pickBtn.classList.toggle('primary', pickMode);
    lab.setPickMode(pickMode);
  };

  const refresh = (rebuildSteps = true) => {
    timeline = activeTimeline();
    lab.setTimeline(timeline);
    const w = validatePlay(working);
    warnBox.replaceChildren(...w.map((x) => h('div', { class: 'warn' }, x)));
    if (rebuildSteps) renderSteps();
    statusBadge.textContent = dirty ? 'Unsaved changes' : 'Saved';
    statusBadge.className = `badge ${dirty ? 'badge-partial' : 'badge-live'}`;
  };

  const renderSteps = () => {
    stepList.replaceChildren();
    if (!working.steps.length) stepList.append(h('li', { class: 'muted' }, 'No steps yet. Add a step below.'));
    working.steps.forEach((s, i) => {
      const seg = timeline.segments.find((x) => x.stepId === s.id);
      stepList.append(h('li', { class: 'step' },
        h('button', { class: 'step-go', onclick: () => { if (seg) lab.stepTo(seg.index); } }, `${i + 1}. ${describeStep(s, i)}`),
        h('span', { class: 'muted small' }, s.note || ''),
        h('span', { class: 'row-actions' },
          h('button', { class: 'btn ghost small', 'aria-label': 'Move step up', disabled: i === 0, onclick: () => moveStep(i, -1) }, '↑'),
          h('button', { class: 'btn ghost small', 'aria-label': 'Move step down', disabled: i === working.steps.length - 1, onclick: () => moveStep(i, 1) }, '↓'),
          h('button', { class: 'btn ghost small danger', 'aria-label': 'Delete step', onclick: () => { working.steps.splice(i, 1); dirty = true; refresh(); } }, '✕'),
        ),
      ));
    });
  };

  const moveStep = (i, d) => {
    const j = i + d;
    [working.steps[i], working.steps[j]] = [working.steps[j], working.steps[i]];
    dirty = true;
    refresh();
  };

  // Step editor
  const typeSel = select(STEP_TYPES, 'move');
  const actorSel = select(ALL_IDS.map((v) => ({ value: v, label: v })), '1');
  const recvSel = select(['1', '2', '3', '4', '5'].map((v) => ({ value: v, label: v })), '2');
  const xIn = textInput('', { placeholder: 'x (-25 to 25)', 'aria-label': 'Destination x in feet' });
  const yIn = textInput('', { placeholder: 'y (0 to 47)', 'aria-label': 'Destination y in feet' });
  const msIn = textInput('700', { 'aria-label': 'Duration in milliseconds' });
  const shotIn = textInput('jumper', { 'aria-label': 'Shot type' });
  let dest = null;
  const setDest = (p) => { dest = p; xIn.value = p[0].toFixed(1); yIn.value = p[1].toFixed(1); };
  pickTarget = setDest;

  const addStep = () => {
    const type = typeSel.value;
    const actor = actorSel.value;
    const ms = Math.max(120, Number(msIn.value) || 700);
    const x = Number(xIn.value);
    const y = Number(yIn.value);
    const hasDest = xIn.value !== '' && yIn.value !== '' && Number.isFinite(x) && Number.isFinite(y);
    const pt = hasDest ? [Math.max(-COURT.halfWidth, Math.min(COURT.halfWidth, x)), Math.max(0, Math.min(COURT.halfLength, y))] : null;
    const holder = stateAfterSteps(working, working.steps.length).holder || working.setup.ball;
    const id = `s${Date.now().toString(36)}`;
    let step = null;
    if (type === 'move') {
      if (!pt) return toast('Pick or enter a destination.', 'error');
      step = { id, ms, note: `${actor} moves`, moves: [{ id: actor, to: pt }] };
    } else if (type === 'pass') {
      if (!holder) return toast('No ball holder at this point.', 'error');
      if (recvSel.value === holder) return toast('Receiver is the ball holder.', 'error');
      step = { id, ms, note: `${holder} passes to ${recvSel.value}`, pass: { from: holder, to: recvSel.value } };
    } else if (type === 'dribble') {
      if (holder !== actor) return toast(`Ball is with ${holder ?? 'nobody'}. Dribble with the ball holder.`, 'error');
      step = { id, ms, note: `${actor} dribbles`, dribble: actor, moves: pt ? [{ id: actor, to: pt }] : [] };
    } else if (type === 'shot') {
      step = { id, ms, note: `${actor} shoots`, shot: { by: actor, type: shotIn.value || 'jumper' } };
    } else if (type === 'screen') {
      if (!pt) return toast('Pick the screen location.', 'error');
      step = { id, ms, note: `${actor} sets a screen`, moves: [{ id: actor, to: pt }], screen: { by: actor, at: pt } };
    }
    working.steps.push(step);
    dirty = true;
    setDest(pt || [0, 0]);
    refresh();
    toast('Step added.', 'success');
  };

  const stepForm = h('div', { class: 'step-form' },
    h('div', { class: 'form-row' },
      field('Type', typeSel), field('Player', actorSel), field('Pass receiver', recvSel), field('Duration (ms)', msIn), field('Shot type', shotIn)),
    h('div', { class: 'form-row' }, field('Destination x', xIn), field('Destination y', yIn), pickBtn),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: addStep }, 'Add step'), h('span', { class: 'muted small' }, 'Pass uses the current ball holder. Dribble requires the holder as the player.')),
  );

  // Controls
  const playBtn = h('button', { class: 'btn primary', onclick: () => { lab.play(); } }, 'Play');
  const pauseBtn = h('button', { class: 'btn', onclick: () => lab.pause() }, 'Pause');
  const replayBtn = h('button', { class: 'btn', onclick: () => lab.replay() }, 'Replay');
  const rewindBtn = h('button', { class: 'btn', onclick: () => { lab.pause(); lab.setTime(0); } }, 'Rewind');
  const prevBtn = h('button', { class: 'btn ghost', 'aria-label': 'Previous step', onclick: () => {
    const idx = timeline.segments.findIndex((s) => lab.t < s.end);
    const target = Math.max(0, (idx <= 0 ? 0 : idx - 1));
    if (timeline.segments[target]) lab.stepTo(target);
  } }, '⏮ Step');
  const nextBtn = h('button', { class: 'btn ghost', 'aria-label': 'Next step', onclick: () => {
    const idx = timeline.segments.findIndex((s) => lab.t < s.end);
    const target = idx < 0 ? timeline.segments.length - 1 : Math.min(timeline.segments.length - 1, idx + 1);
    lab.stepTo(target);
  } }, 'Step ⏭');
  const speedSel = select([0.25, 0.5, 1, 2].map((v) => ({ value: String(v), label: `${v}×` })), '1', { 'aria-label': 'Animation speed', onchange: (e) => lab.setSpeed(Number(e.target.value)) });
  timeBar.addEventListener('input', () => { lab.pause(); lab.setTime((Number(timeBar.value) / 1000) * timeline.duration); });
  const cams = ['perspective', 'overhead', 'sideline'].map((c) => h('button', { class: 'btn small', onclick: () => lab.setCamera(c) }, c === 'perspective' ? 'Perspective' : c === 'overhead' ? 'Overhead' : 'Sideline'));

  const defenseSel = select([{ value: 'base', label: 'Base play (no defensive reaction)' }, ...REACTIONS.map((r) => ({ value: r.id, label: `Defense: ${r.name}` }))], mode === 'reaction' ? reaction : 'base', {
    'aria-label': 'Defensive reaction',
    onchange: (e) => {
      if (e.target.value === 'base') mode = 'base';
      else { mode = 'reaction'; reaction = e.target.value; }
      lab.pause();
      refresh(false);
      renderReactionNote();
    },
  });
  const counterToggle = h('input', { type: 'checkbox', checked: includeCounter, onchange: (e) => { includeCounter = e.target.checked; refresh(false); renderReactionNote(); } });

  const renderReactionNote = () => {
    reactionBox.replaceChildren();
    if (mode !== 'reaction') return reactionBox.append(h('p', { class: 'muted small' }, `Scheme reference for this play: ${SCHEMES.find((s) => s.id === working.defenseScheme)?.name || working.defenseScheme}. Pick a defensive reaction to see the response.`));
    const br = (working.branches || []).find((b) => b.reaction === reaction);
    if (!br) return reactionBox.append(h('p', {}, 'No branch generated for this reaction. Regenerate counters.'));
    reactionBox.append(
      h('p', {}, h('strong', {}, br.reactionName + ': '), br.explanation),
      h('p', {}, h('strong', {}, 'Counter: '), `${br.name}. `, br.why),
      h('label', { class: 'check' }, counterToggle, 'Show the counter after the reaction'),
      h('p', { class: 'muted small' }, `Branch starts after step ${br.triggerIndex + 1} (the trigger). Reaction and counter steps are generated from the play, not from observed defense.`),
    );
  };

  // Edit mode and save
  const editToggle = h('button', { class: 'btn', 'aria-pressed': 'false', onclick: () => {
    editing = !editing;
    editToggle.setAttribute('aria-pressed', String(editing));
    editToggle.classList.toggle('primary', editing);
    editToggle.textContent = editing ? 'Done editing positions' : 'Edit positions (drag)';
    lab.setEditable(editing);
    toast(editing ? 'Drag players to set starting positions.' : 'Position editing off.');
  } }, 'Edit positions (drag)');

  const saveBtn = h('button', { class: 'btn primary', onclick: () => {
    store.upsert('plays', { id: working.id, name: working.name, setup: working.setup, steps: working.steps, branches: working.branches ?? [] });
    dirty = false;
    refresh(false);
    toast('Play saved. Branches regenerate when you press Regenerate counters.', 'success');
  } }, 'Save changes');
  const discardBtn = h('button', { class: 'btn ghost', onclick: () => {
    if (!dirty) return toast('No unsaved changes.');
    working = structuredClone(store.get('plays', play.id));
    dirty = false;
    refresh();
    toast('Changes discarded.');
  } }, 'Discard changes');
  const regenBtn = h('button', { class: 'btn', onclick: () => {
    working = regeneratePart(working, 'counters');
    store.upsert('plays', { id: working.id, branches: working.branches, steps: working.steps, setup: working.setup });
    dirty = false;
    refresh();
    toast('Counters regenerated and saved.', 'success');
  } }, 'Regenerate counters');
  const favBtn = h('button', { class: 'btn ghost', onclick: () => { store.upsert('plays', { id: play.id, favorite: !play.favorite }); toast(play.favorite ? 'Removed from favorites.' : 'Added to favorites.'); window.dispatchEvent(new Event('boc:rerender')); } }, play.favorite ? '★ Favorite' : '☆ Favorite');

  const scrubRow = h('div', { class: 'scrub-row' }, timeBar, timeLabel);

  root.append(
    h('div', { class: 'page-head' },
      h('div', {}, h('p', { class: 'eyebrow' }, '3D play laboratory'), title, h('p', { class: 'muted' }, working.objective)),
      h('div', { class: 'actions' }, statusBadge, favBtn, h('a', { class: 'btn', href: `#/counters/${play.id}` }, 'Counter tree'), h('a', { class: 'btn', href: '#/playbook' }, 'Playbook'))),
    h('div', { class: 'lab-layout' },
      h('div', { class: 'lab-main' },
        stage,
        scrubRow,
        h('div', { class: 'transport' }, rewindBtn, prevBtn, playBtn, pauseBtn, nextBtn, replayBtn, speedSel),
        h('div', { class: 'transport' }, h('span', { class: 'muted small' }, 'Camera'), ...cams, h('span', { class: 'spacer' }), defenseSel),
        caption,
        reactionBox,
        warnBox,
      ),
      h('aside', { class: 'lab-side' },
        section('Sequence', stepList),
        section('Edit', h('div', { class: 'actions wrap' }, editToggle, saveBtn, discardBtn, regenBtn), h('p', { class: 'muted small' }, 'Dragging sets starting positions. Step destinations are set in the editor below.'), stepForm),
        section('Reads and endings',
          h('h4', {}, 'Decision reads'), h('ul', { class: 'plain' }, ...(working.reads || []).map((r) => h('li', {}, r))),
          h('h4', {}, 'Alternative endings'), h('ul', { class: 'plain' }, ...(working.endings || []).map((r) => h('li', {}, r))),
          h('h4', {}, 'Ideal personnel'), h('p', {}, working.personnel || '—')),
      ),
    ),
  );

  renderSteps();
  renderReactionNote();
  refresh(false);
  lab.select(null);
}

// ---------- COUNTER GENERATOR ----------
export function renderCounters(root, params = {}) {
  const play = store.get('plays', params.id);
  if (!play) return root.append(empty('Play not found.', h('a', { class: 'btn', href: '#/playbook' }, 'Back to playbook')));
  const branches = play.branches?.length ? play.branches : generateCounters(play);
  const trig = triggerIndexFor(play);
  const trigStep = play.steps[trig];

  root.append(
    h('div', { class: 'page-head' },
      h('div', {}, h('p', { class: 'eyebrow' }, 'Automatic counter generator'), h('h1', {}, play.name), h('p', { class: 'muted' }, 'Each defensive reaction is tested against the play, then an offensive counter is derived from the same geometry.')),
      h('div', { class: 'actions' }, h('a', { class: 'btn', href: `#/lab/${play.id}` }, 'Open in lab'), h('button', { class: 'btn primary', onclick: () => {
        const regen = regeneratePart(play, 'counters');
        store.upsert('plays', { id: play.id, branches: regen.branches });
        toast('Counters regenerated and saved.', 'success');
        window.dispatchEvent(new Event('boc:rerender'));
      } }, 'Regenerate counters'))),
    section('Decision tree',
      h('ul', { class: 'tree' },
        h('li', {}, h('strong', {}, 'Initial action: '), trigStep ? (trigStep.note || describeStep(trigStep)) : 'Play starts'),
        h('li', {}, h('strong', {}, 'Defense chooses one of:'),
          h('ul', {}, ...branches.map((b) => h('li', {},
            h('span', { class: 'badge badge-partial' }, b.reactionName), ' → ',
            h('strong', {}, b.name), ' · ', h('a', { href: `#/lab/${play.id}?branch=${b.id}` }, 'Visualize'),
            h('div', { class: 'muted small' }, b.why),
            b.warnings?.length ? h('div', { class: 'warn' }, b.warnings.join(' ')) : null,
          ))))),
    ),
    section('Counters in detail',
      h('div', { class: 'cards' }, ...branches.map((b) => h('article', { class: 'card' },
        h('h3', {}, b.name),
        h('p', {}, h('span', { class: 'badge badge-rule' }, `vs ${b.reactionName}`)),
        h('p', {}, h('strong', {}, 'Defense: '), b.explanation),
        h('p', {}, h('strong', {}, 'Why it works: '), b.why),
        h('ol', { class: 'plain' }, ...b.counterSteps.map((s) => h('li', {}, s.note))),
        h('a', { class: 'btn small primary', href: `#/lab/${play.id}?branch=${b.id}` }, 'Visualize in 3D lab'),
      ))),
    ),
  );
}
