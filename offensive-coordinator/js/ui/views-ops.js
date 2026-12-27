import { store } from '../core/store.js';
import { h, field, textInput, textArea, select, modal, toast, empty, section, badge } from './dom.js';
import { recommendFromRoster, recommendCall, EVIDENCE, chat } from '../ai/coordinator.js';
import { generatePlay } from '../ai/generator.js';
import { SITUATIONS } from '../intel/knowledge.js';
import { SCHEMES, REACTIONS } from '../intel/defense.js';
import { offensiveEfficiency, groupedEfficiency, fmtPct, fmtNum } from '../core/analytics.js';

const RATINGS = [
  ['shooting', 'Shooting'], ['ballHandling', 'Ball handling'], ['passing', 'Passing'], ['finishing', 'Finishing'],
  ['screening', 'Screening'], ['cutting', 'Cutting'], ['post', 'Post play'], ['decisionMaking', 'Decision-making'],
  ['pnr', 'Pick-and-roll ability'], ['athleticism', 'Athleticism'],
];
const parseList = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

// ---------- PERSONNEL ----------
export function renderPersonnel(root, params = {}) {
  const players = store.all('players');
  const picked = new Set((params.lineup || '').split(',').filter(Boolean));

  const openEditor = (p) => {
    const rec = p || { name: '', position: '', height: '', role: '', ratings: {}, observations: '', tendencies: '' };
    const inputs = {
      name: textInput(rec.name),
      position: textInput(rec.position || ''),
      height: textInput(rec.height || '', { placeholder: "6'3\"" }),
      role: textInput(rec.role || '', { placeholder: 'Starter, sixth man, …' }),
    };
    const rat = Object.fromEntries(RATINGS.map(([k]) => [k, textInput(String(rec.ratings?.[k] ?? ''), { type: 'number', min: 1, max: 10 })]));
    const obs = textArea(rec.observations || '');
    const tend = textArea(rec.tendencies || '');
    modal({
      title: p ? `Edit ${p.name}` : 'Add player',
      body: h('div', {},
        h('div', { class: 'form-row' }, field('Name', inputs.name), field('Position', inputs.position), field('Height', inputs.height), field('Role', inputs.role)),
        h('div', { class: 'ratings-grid' }, ...RATINGS.map(([k, l]) => field(`${l} (1–10)`, rat[k]))),
        field('Scouting observations', obs), field('Offensive tendencies', tend)),
      actions: [{ label: 'Save', primary: true, onClick: (close) => {
        if (!inputs.name.value.trim()) return toast('Name is required.', 'error');
        const ratings = {};
        for (const [k] of RATINGS) {
          const v = rat[k].value === '' ? null : Math.max(1, Math.min(10, Math.round(Number(rat[k].value))));
          if (v != null) ratings[k] = v;
        }
        store.upsert('players', { ...(p ? { id: p.id } : {}), name: inputs.name.value.trim(), position: inputs.position.value.trim(), height: inputs.height.value.trim(), role: inputs.role.value.trim(), ratings, observations: obs.value, tendencies: tend.value });
        close();
        toast('Player saved.', 'success');
        window.dispatchEvent(new Event('boc:rerender'));
      } }],
    });
  };

  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Personnel and lineup intelligence'), h('h1', {}, `Roster (${players.length})`)), h('button', { class: 'btn primary', onclick: () => openEditor(null) }, 'Add player')),
  );

  if (!players.length) {
    root.append(empty('No players yet. Add the roster to get lineup-specific recommendations.'));
    return;
  }

  root.append(section('Players', h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, h('th', {}, 'Use'), h('th', {}, 'Name'), h('th', {}, 'Pos'), h('th', {}, 'Ht'), h('th', {}, 'Role'), ...RATINGS.map(([, l]) => h('th', { class: 'num' }, l.split(' ')[0])), h('th', {}, ''))),
    h('tbody', {}, ...players.map((p) => h('tr', {},
      h('td', {}, h('input', { type: 'checkbox', checked: picked.has(p.id), 'aria-label': `Include ${p.name} in lineup`, onchange: (e) => {
        const next = new Set(picked);
        if (e.target.checked) { if (next.size >= 5) { e.target.checked = false; return toast('A lineup has five players.', 'error'); } next.add(p.id); } else next.delete(p.id);
        location.hash = `#/personnel?lineup=${[...next].join(',')}`;
      } })),
      h('td', {}, p.name), h('td', {}, p.position || '—'), h('td', {}, p.height || '—'), h('td', {}, p.role || '—'),
      ...RATINGS.map(([k]) => h('td', { class: 'num' }, p.ratings?.[k] ?? '—')),
      h('td', { class: 'row-actions' }, h('button', { class: 'btn small', onclick: () => openEditor(p) }, 'Edit'), h('button', { class: 'btn small danger', onclick: () => modal({ title: 'Delete player?', body: h('p', {}, `Remove ${p.name} from the roster?`), actions: [{ label: 'Delete', danger: true, onClick: (close) => { store.remove('players', p.id); close(); location.hash = '#/personnel'; } }] }) }, 'Delete')),
    ))),
  ))));

  const lineupPlayers = players.filter((p) => picked.has(p.id));
  if (lineupPlayers.length) {
    const shooters = lineupPlayers.filter((p) => (p.ratings?.shooting || 0) >= 7).length;
    const handlers = lineupPlayers.filter((p) => (p.ratings?.ballHandling || 0) >= 7).length;
    const bigs = lineupPlayers.filter((p) => (p.ratings?.post || 0) >= 6 || (p.ratings?.screening || 0) >= 7).length;
    const rec = recommendFromRoster(lineupPlayers);
    root.append(section(`Lineup evaluation (${lineupPlayers.length} selected)`,
      h('div', { class: 'kpis' },
        h('div', {}, h('span', { class: 'kpi' }, String(shooters)), h('span', { class: 'muted' }, 'Shooters rated 7+')),
        h('div', {}, h('span', { class: 'kpi' }, String(handlers)), h('span', { class: 'muted' }, 'Handlers rated 7+')),
        h('div', {}, h('span', { class: 'kpi' }, String(bigs)), h('span', { class: 'muted' }, 'Screen or post bigs')),
      ),
      h('ul', { class: 'plain' }, ...rec.lines.map((l) => h('li', {}, l))),
      h('p', { class: 'muted small' }, lineupPlayers.length < 5 ? 'Select five players for a full lineup read.' : 'Spacing and creation read from the ratings you entered.'),
      h('div', { class: 'actions' }, h('a', { class: 'btn', href: '#/creator' }, 'Create a play for this lineup')),
    ));
  }
}

// ---------- OPPONENT SCOUTING ----------
const CATEGORIES = ['Defensive coverage', 'Ball-screen defense', 'Help-side habits', 'Closeout tendencies', 'Switching tendencies', 'Zone usage', 'Transition defense', 'Defensive rebounding', 'Vulnerability'];

export function renderScouting(root, params = {}) {
  const notes = store.all('scouting');
  const teamFilter = params.team || '';
  const teams = [...new Set(notes.map((n) => n.team).filter(Boolean))];

  const team = textInput('', { placeholder: 'Team', list: 'team-list' });
  const subject = textInput('', { placeholder: 'Player, scheme or general' });
  const cat = select(CATEGORIES.map((c) => ({ value: c, label: c })), CATEGORIES[0]);
  const ev = select(Object.entries(EVIDENCE).map(([k, v]) => ({ value: k, label: v })), 'observed');
  const text = textArea('', { placeholder: 'What did you see, count, or suspect? Be specific: possession, time, player.' });
  const save = () => {
    if (!text.value.trim()) return toast('Write the observation.', 'error');
    store.upsert('scouting', { team: team.value.trim(), subject: subject.value.trim(), category: cat.value, evidence: ev.value, text: text.value.trim() });
    toast('Observation saved.', 'success');
    window.dispatchEvent(new Event('boc:rerender'));
  };
  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Opponent scouting'), h('h1', {}, 'Scouting')), h('span', { class: 'muted small' }, 'Label each note: observed, statistical, or hypothesis.')),
    section('Add observation',
      h('div', { class: 'form-row' }, field('Team', team), field('Subject', subject), field('Category', cat), field('Evidence type', ev)),
      field('Observation', text),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: save }, 'Save observation'))),
  );

  const filtered = notes.filter((n) => !teamFilter || n.team === teamFilter);
  root.append(section('Report',
    teams.length ? h('div', { class: 'chips' }, h('a', { class: `chip ${!teamFilter ? 'on' : ''}`, href: '#/scouting' }, 'All teams'), ...teams.map((t) => h('a', { class: `chip ${teamFilter === t ? 'on' : ''}`, href: `#/scouting?team=${encodeURIComponent(t)}` }, t))) : null,
    h('div', { class: 'report' }, ...Object.entries(EVIDENCE).map(([k, label]) => {
      const list = filtered.filter((n) => n.evidence === k);
      return h('div', { class: 'report-col' }, h('h3', {}, `${label} (${list.length})`), list.length ? h('ul', { class: 'rows' }, ...list.map((n) => h('li', {}, h('div', {}, n.text), h('div', { class: 'muted small' }, [n.team, n.subject, n.category].filter(Boolean).join(' · ')), h('button', { class: 'btn ghost small danger', onclick: () => { store.remove('scouting', n.id); window.dispatchEvent(new Event('boc:rerender')); } }, 'Delete')))) : h('p', { class: 'muted small' }, 'None.'));
    })),
    h('p', { class: 'muted small' }, 'Tactical hypotheses are not facts. Confirm them against film before building a plan on them.'),
  ));
  root.append(h('datalist', { id: 'team-list' }, ...teams.map((t) => h('option', { value: t }))));
}

// ---------- GAME PLANNING ----------
export function renderGamePlan(root, params = {}) {
  const plans = store.all('gamePlans');
  const plays = store.all('plays');
  const current = params.id ? store.get('gamePlans', params.id) : null;
  const editing = params.new === '1' || current;

  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Game planning'), h('h1', {}, 'Game plans')), h('a', { class: 'btn primary', href: '#/gameplan?new=1' }, 'New game plan')),
    h('div', { class: 'split' },
      section('Plans', plans.length ? h('ul', { class: 'rows selectable' }, ...plans.map((g) => h('li', { class: g.id === current?.id ? 'on' : '' }, h('a', { href: `#/gameplan/${g.id}` }, `vs ${g.opponent || 'Opponent'}`), h('span', { class: 'muted small' }, g.gameDate || '')))) : empty('No game plans yet.')),
      editing ? planEditor(current, plays) : section('Select or create a plan', h('p', { class: 'muted' }, 'A plan holds opening plays, priorities and situational picks for one opponent.')),
    ),
  );
}

function planEditor(rec, plays) {
  const r = rec || { opponent: '', gameDate: '', priorities: [], openingPlays: [], firstQuarter: '', matchups: '', counters: '', adjustments: '', personnel: '', situational: '' };
  const f = {
    opponent: textInput(r.opponent || ''),
    gameDate: textInput(r.gameDate || '', { type: 'date' }),
    priorities: textArea((r.priorities || []).join('\n'), { placeholder: 'One priority per line' }),
    firstQuarter: textArea(r.firstQuarter || ''),
    matchups: textArea(r.matchups || ''),
    counters: textArea(r.counters || ''),
    adjustments: textArea(r.adjustments || ''),
    personnel: textArea(r.personnel || ''),
    situational: textArea(r.situational || ''),
  };
  const openers = plays.map((p) => ({ p, cb: h('input', { type: 'checkbox', value: p.id, checked: (r.openingPlays || []).includes(p.id) }) }));
  const save = () => {
    if (!f.opponent.value.trim()) return toast('Opponent is required.', 'error');
    const data = {
      opponent: f.opponent.value.trim(), gameDate: f.gameDate.value,
      priorities: f.priorities.value.split('\n').map((x) => x.trim()).filter(Boolean),
      openingPlays: openers.filter((o) => o.cb.checked).map((o) => o.cb.value),
      firstQuarter: f.firstQuarter.value, matchups: f.matchups.value, counters: f.counters.value,
      adjustments: f.adjustments.value, personnel: f.personnel.value, situational: f.situational.value,
    };
    const saved = store.upsert('gamePlans', rec ? { ...data, id: rec.id } : data);
    toast('Game plan saved.', 'success');
    location.hash = `#/gameplan/${saved.id}`;
  };
  return section(rec ? `Edit: vs ${rec.opponent}` : 'New game plan',
    h('div', { class: 'form-row' }, field('Opponent', f.opponent), field('Game date', f.gameDate)),
    field('Priorities (one per line)', f.priorities),
    field('First-quarter priorities', f.firstQuarter),
    h('h4', {}, 'Opening plays'),
    plays.length ? h('div', { class: 'checks stack' }, ...openers.map((o) => h('label', { class: 'check' }, o.cb, o.p.name))) : h('p', { class: 'muted small' }, 'Create plays first, then add them here.'),
    field('Matchup exploitation', f.matchups), field('Defensive counter preparation', f.counters),
    field('Personnel combinations', f.personnel), field('Second-half adjustments', f.adjustments), field('Situational play selections', f.situational),
    h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: save }, 'Save game plan'),
      rec ? h('button', { class: 'btn danger', onclick: () => modal({ title: 'Delete game plan?', body: h('p', {}, 'Plays are kept.'), actions: [{ label: 'Delete', danger: true, onClick: (close) => { store.remove('gamePlans', rec.id); close(); location.hash = '#/gameplan'; } }] }) }, 'Delete') : null),
  );
}

// ---------- PLAY CALLING ----------
export function renderCalling(root) {
  const diff = textInput('0', { type: 'number', 'aria-label': 'Score difference, our points minus theirs' });
  const secs = textInput('720', { type: 'number', min: 0, 'aria-label': 'Seconds left in the game' });
  const clock = textInput('24', { type: 'number', min: 0, max: 24, 'aria-label': 'Shot clock' });
  const def = select([{ value: '', label: 'Not known' }, ...SCHEMES.map((s) => ({ value: s.id, label: s.name }))], '');
  const out = h('div', { class: 'call-out', role: 'status' });
  const run = () => {
    const rec = recommendCall({ scoreDiff: Number(diff.value) || 0, secondsLeft: Number(secs.value) || 0, shotClock: Number(clock.value) || 0, defense: def.value || null });
    out.replaceChildren();
    if (rec.empty) return out.append(empty(rec.message));
    out.append(
      h('h3', {}, 'Reasoning'), h('ul', { class: 'plain' }, ...rec.reasons.map((r) => h('li', {}, r))),
      h('div', { class: 'cards' },
        callCard('Recommended', rec.primary),
        callCard('Primary option', rec.primary),
        callCard('Secondary option', rec.secondary),
        callCard('Alternative', rec.alternative)),
      rec.counter ? h('p', {}, h('strong', {}, 'Defensive counter to prepare: '), `${rec.counter.name} (vs ${rec.counter.reaction}). `, rec.counter.why) : null,
      h('p', { class: 'muted small' }, 'Human decision: the coordinator recommends, the coach calls. No live game data is read.'),
    );
  };
  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Offensive play calling'), h('h1', {}, 'Play-call recommendation')), h('span', { class: 'badge badge-rule' }, 'Rule-based')),
    section('Game situation',
      h('div', { class: 'form-row' }, field('Score (ours minus theirs)', diff), field('Seconds left', secs), field('Shot clock', clock), field('Defense shown', def)),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: run }, 'Recommend a play'))),
    section('Recommendation', out),
  );
  run();
}

function callCard(label, play) {
  return h('div', { class: 'card' }, h('h4', {}, label), play ? h('div', {}, h('strong', {}, play.name), h('p', { class: 'muted small' }, play.objective), h('a', { class: 'btn small', href: `#/lab/${play.id}` }, 'Open in lab')) : h('p', { class: 'muted small' }, 'None available.'));
}

// ---------- SITUATIONAL ----------
export function renderSituational(root) {
  const plays = store.all('plays');
  root.append(h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Situational offense'), h('h1', {}, 'Situations and their plays'))));
  const cards = SITUATIONS.map((s) => {
    const linked = plays.filter((p) => (p.situations || []).includes(s.id));
    return h('article', { class: 'card' },
      h('h3', {}, s.name),
      h('p', { class: 'muted' }, s.objective),
      linked.length ? h('ul', { class: 'rows' }, ...linked.map((p) => h('li', {}, h('a', { href: `#/lab/${p.id}` }, p.name)))) : h('p', { class: 'muted small' }, 'No plays yet.'),
      h('button', { class: 'btn small primary', onclick: () => {
        const play = generatePlay(s.objective, { situation: s.id });
        const saved = store.upsert('plays', { ...play, identityId: store.activeIdentity()?.id || null });
        toast(`Created "${saved.name}" for ${s.name}.`, 'success');
        location.hash = `#/lab/${saved.id}`;
      } }, 'Create play for this situation'));
  });
  root.append(h('div', { class: 'cards' }, ...cards));
}

// ---------- ANALYTICS ----------
export function renderAnalytics(root, params = {}) {
  const plays = store.all('plays');
  const runs = store.all('analyticsRuns');
  const playSel = select([{ value: '', label: 'No play (team total)' }, ...plays.map((p) => ({ value: p.id, label: p.name }))], params.play || '');
  const inputs = {};
  const numFields = [['possessions', 'Possessions'], ['points', 'Points'], ['fga', 'FG attempts'], ['fgm', 'FG made'], ['fg3a', '3PA'], ['fg3m', '3PM'], ['tov', 'Turnovers'], ['ast', 'Assists']];
  for (const [k] of numFields) inputs[k] = textInput('', { type: 'number', min: 0, 'aria-label': k });
  const lineup = textInput('', { placeholder: 'Lineup label (optional)' });
  const system = textInput('', { placeholder: 'System (optional)' });

  const submit = () => {
    const rec = { playId: playSel.value || null, lineup: lineup.value.trim(), system: system.value.trim() };
    for (const [k] of numFields) rec[k] = Number(inputs[k].value || 0);
    if (rec.possessions <= 0) return toast('Enter possessions above zero.', 'error');
    if (rec.fgm > rec.fga || rec.fg3m > rec.fg3a || rec.fg3a > rec.fga) return toast('Check shooting: makes cannot exceed attempts, and 3PA counts within FGA.', 'error');
    store.upsert('analyticsRuns', rec);
    toast('Run recorded.', 'success');
    window.dispatchEvent(new Event('boc:rerender'));
  };

  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Offensive analytics'), h('h1', {}, 'Analytics')), h('span', { class: 'muted small' }, 'Only entered data. Simulated results are never counted.')),
    section('Record a run',
      h('div', { class: 'form-row' }, field('Play', playSel), field('Lineup', lineup), field('System', system)),
      h('div', { class: 'form-row wrap' }, ...numFields.map(([k, l]) => field(l, inputs[k]))),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: submit }, 'Record run'))),
  );

  const byPlay = offensiveEfficiency();
  const rows = plays.filter((p) => byPlay[p.id]).map((p) => ({ name: p.name, m: byPlay[p.id] }));
  root.append(section('Play efficiency',
    rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'table' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Play'), h('th', { class: 'num' }, 'Poss'), h('th', { class: 'num' }, 'PPP'), h('th', { class: 'num' }, 'eFG%'), h('th', { class: 'num' }, 'TOV%'), h('th', { class: 'num' }, '3PA rate'))),
      h('tbody', {}, ...rows.map((r) => h('tr', {}, h('td', {}, r.name), h('td', { class: 'num' }, r.m.possessions), h('td', { class: 'num' }, fmtNum(r.m.ppp)), h('td', { class: 'num' }, fmtPct(r.m.efg)), h('td', { class: 'num' }, fmtPct(r.m.tovPct)), h('td', { class: 'num' }, fmtPct(r.m.threeRate)))))))
      : empty('No run data yet. Record possessions for a play to see its efficiency.')));

  const bySystem = groupedEfficiency((r) => r.system || (r.playId ? plays.find((p) => p.id === r.playId)?.system : null));
  const sysRows = Object.entries(bySystem);
  const byLineup = groupedEfficiency((r) => r.lineup);
  const lRows = Object.entries(byLineup);
  root.append(section('Systems and lineups',
    sysRows.length ? h('ul', { class: 'rows' }, ...sysRows.map(([k, m]) => h('li', {}, h('span', {}, k), h('span', { class: 'mono' }, `PPP ${fmtNum(m.ppp)} · eFG ${fmtPct(m.efg)} · ${m.possessions} poss`)))) : h('p', { class: 'muted small' }, 'Systems appear once runs are tagged with a system or a play.'),
    h('h4', {}, 'Lineups'),
    lRows.length ? h('ul', { class: 'rows' }, ...lRows.map(([k, m]) => h('li', {}, h('span', {}, k), h('span', { class: 'mono' }, `PPP ${fmtNum(m.ppp)} · ${m.possessions} poss`)))) : h('p', { class: 'muted small' }, 'Tag runs with a lineup label to compare lineups.'),
  ));

  if (runs.length) {
    root.append(section('Recent runs', h('ul', { class: 'rows' }, ...runs.slice(-8).reverse().map((r) => h('li', {}, h('span', {}, `${plays.find((p) => p.id === r.playId)?.name || 'Team total'}${r.lineup ? ` · ${r.lineup}` : ''}`), h('button', { class: 'btn ghost small danger', onclick: () => { store.remove('analyticsRuns', r.id); window.dispatchEvent(new Event('boc:rerender')); } }, 'Delete'))))));
  }
}

// ---------- DEFENSIVE INTELLIGENCE ----------
export function renderDefense(root) {
  root.append(h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Defensive intelligence'), h('h1', {}, 'Coverages and reactions')), badge('partial')));
  root.append(section('Coverages (reference)',
    h('table', { class: 'table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Scheme'), h('th', {}, 'Typical look'))),
      h('tbody', {}, ...SCHEMES.map((s) => h('tr', {}, h('td', {}, s.name), h('td', {}, s.desc)))))),
    h('p', { class: 'muted small' }, 'Scheme descriptions are reference knowledge. The app does not yet recognize a team\'s coverage from film or tracking data; that needs a data import (planned).'));
  root.append(section('Rule-based reactions (tested in the 3D lab)',
    h('ul', { class: 'rows' }, ...REACTIONS.map((r) => h('li', {}, h('strong', {}, r.name), h('span', { class: 'muted' }, r.evidence))))),
    h('a', { class: 'btn', href: '#/playbook' }, 'Choose a play and select a reaction in its lab'));
  root.append(section('Observed vs. inferred',
    h('p', {}, 'Every coverage note in Opponent Scouting carries an evidence label: observed, statistical, or hypothesis. Reactions in the lab are inferred from geometry and are labeled that way on screen.')));
}

// ---------- COORDINATOR CHAT ----------
export function renderChat(root, params = {}) {
  const log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite' });
  const input = textInput(params.q ? decodeURIComponent(params.q) : '', { placeholder: 'Ask about a play, system, lineup or situation', 'aria-label': 'Message the coordinator' });
  const addMsg = (who, content, links = []) => {
    const m = h('div', { class: `msg ${who}` },
      h('div', { class: 'who' }, who === 'you' ? 'You' : 'Coordinator'),
      h('pre', { class: 'pre' }, content),
      links.length ? h('div', { class: 'chips' }, ...links.map((l) => h('a', { class: 'chip', href: l.href }, l.label))) : null);
    log.append(m);
    log.scrollTop = log.scrollHeight;
  };
  const send = (text) => {
    if (!text.trim()) return;
    addMsg('you', text);
    const res = chat(text);
    addMsg('coord', res.text, res.links || []);
  };
  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Coordinator intelligence chat'), h('h1', {}, 'Coordinator')), h('span', { class: 'badge badge-rule' }, 'Rule-based, no language model')),
    section('Conversation',
      log,
      h('form', { class: 'ask', onsubmit: (e) => { e.preventDefault(); const v = input.value; input.value = ''; send(v); } }, input, h('button', { class: 'btn primary', type: 'submit' }, 'Send')),
      h('p', { class: 'muted small' }, 'Answers come from your saved playbook, identity, roster, scouting and the built-in library. Nothing is sent to an external service.'),
    ),
  );
  addMsg('coord', 'Ready. Ask for a play, a comparison, a play call, or a report from your saved data. Type "help" for examples.');
  if (params.q) send(decodeURIComponent(params.q));
}
