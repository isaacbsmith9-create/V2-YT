import { store } from '../core/store.js';
import { h, field, textInput, textArea, select, modal, toast, empty, section, badge } from './dom.js';
import { SYSTEMS, ACTIONS, knowledgeById } from '../intel/knowledge.js';
import { generatePlay, regeneratePart, playSummary } from '../ai/generator.js';
import { offensiveEfficiency, fmtNum } from '../core/analytics.js';

const fmtDate = (iso) => (iso ? new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }) : '—');
const list = (v) => (Array.isArray(v) ? v.join(', ') : v || '');
const parseList = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean);

export const STATUS = {
  live: ['Offensive Headquarters', 'Offensive Identity', 'Systems Library', 'Playbook', 'AI Play Creator', '3D Play Laboratory', 'Counter Generator', 'Personnel', 'Opponent Scouting', 'Game Planning', 'Situational Offense', 'Offensive Analytics (entered data)'],
  rule: ['Play generation (template rules)', 'Defensive reactions (rule-based)', 'Play calling (rule-based)', 'Coordinator chat (rule-based, saved data)'],
  partial: ['Defensive Intelligence (scheme reference; no observed-coverage recognition)', 'Lineup intelligence (rating rules only)'],
  planned: ['Language-model play generation', 'Automatic film or tracking-data import', 'Cloud sync across devices', 'Full-court and press breakers in the 3D lab'],
};

// ---------- HEADQUARTERS ----------
export function renderHQ(root) {
  const id = store.activeIdentity();
  const plays = store.all('plays');
  const recent = [...plays].sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)).slice(0, 5);
  const favs = plays.filter((p) => p.favorite).slice(0, 6);
  const plans = [...store.all('gamePlans')].sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1)).slice(0, 3);
  const players = store.all('players');
  const scouting = [...store.all('scouting')].sort((a, b) => (b.createdAt > a.createdAt ? 1 : -1)).slice(0, 4);
  const eff = offensiveEfficiency();
  const totals = Object.values(eff).reduce((a, m) => ({ p: a.p + m.possessions, pts: a.pts + m.points }), { p: 0, pts: 0 });
  const ppp = totals.p ? (totals.pts / totals.p).toFixed(2) : '—';

  const askBox = h('form', { class: 'ask', onsubmit: (e) => {
    e.preventDefault();
    const v = e.target.q.value;
    if (!v.trim()) return;
    location.hash = `#/chat?q=${encodeURIComponent(v)}`;
  } },
    h('label', { class: 'sr-only', for: 'hq-ask' }, 'Ask the coordinator'),
    h('input', { id: 'hq-ask', name: 'q', placeholder: 'Describe an objective: "Create a play to get our point guard downhill"' }),
    h('button', { class: 'btn primary', type: 'submit' }, 'Ask coordinator'),
  );

  root.append(
    h('div', { class: 'page-head' },
      h('div', {}, h('p', { class: 'eyebrow' }, 'Offensive headquarters'), h('h1', {}, id ? id.name : 'No offensive identity set'), h('p', { class: 'muted' }, id?.philosophy || 'Define your offensive identity to focus every department.')),
      h('div', { class: 'actions' }, h('a', { class: 'btn primary', href: '#/creator' }, 'New AI play'), h('a', { class: 'btn', href: '#/identity' }, 'Identity')),
    ),
    section('AI Coordinator', askBox, h('div', { class: 'chips' },
      ...['Create a play against a 2-3 zone', 'Design an end-of-game possession', 'Compare Princeton and motion offense', 'Scouting report'].map((q) => h('button', { class: 'chip', onclick: () => { location.hash = `#/chat?q=${encodeURIComponent(q)}`; } }, q)))),
    h('div', { class: 'hq-grid' },
      section('Recently created plays',
        recent.length ? h('ul', { class: 'rows' }, ...recent.map((p) => h('li', {}, h('a', { href: `#/lab/${p.id}` }, p.name), h('span', { class: 'muted' }, fmtDate(p.createdAt))))) : empty('No plays yet.', h('a', { class: 'btn', href: '#/creator' }, 'Create a play'))),
      section('Favorite plays',
        favs.length ? h('ul', { class: 'rows' }, ...favs.map((p) => h('li', {}, h('a', { href: `#/playbook` }, p.name), h('span', { class: 'muted' }, p.system)))) : empty('Star a play in the Playbook to pin it here.')),
      section('Active offensive systems',
        id?.systems?.length ? h('div', { class: 'chips' }, ...id.systems.map((s) => h('span', { class: 'chip static' }, s))) : empty('No systems selected for this identity.', h('a', { class: 'btn', href: '#/identity' }, 'Set systems'))),
      section('Offensive priorities',
        id?.priorities?.length ? h('ol', { class: 'plain' }, ...id.priorities.map((p) => h('li', {}, p))) : empty('No priorities set.', h('a', { class: 'btn', href: '#/identity' }, 'Set priorities'))),
      section('Current game plans',
        plans.length ? h('ul', { class: 'rows' }, ...plans.map((g) => h('li', {}, h('a', { href: `#/gameplan/${g.id}` }, `vs ${g.opponent || 'Opponent'}`), h('span', { class: 'muted' }, `${(g.openingPlays || []).length} opening plays`)))) : empty('No game plans.', h('a', { class: 'btn', href: '#/gameplan' }, 'Create game plan'))),
      section('Personnel overview',
        players.length ? h('p', {}, `${players.length} players on the roster. ${players.filter((p) => (p.ratings?.shooting || 0) >= 7).length} rated 7+ shooting.`) : empty('No players yet.', h('a', { class: 'btn', href: '#/personnel' }, 'Add players'))),
      section('Recent scouting observations',
        scouting.length ? h('ul', { class: 'rows' }, ...scouting.map((n) => h('li', {}, h('span', {}, n.text), badge(n.evidence === 'observed' ? 'live' : 'partial')))) : empty('No observations yet.', h('a', { class: 'btn', href: '#/scouting' }, 'Add observation'))),
      section('Offensive performance',
        h('div', { class: 'kpis' },
          h('div', {}, h('span', { class: 'kpi' }, ppp), h('span', { class: 'muted' }, 'Points per possession (entered data)')),
          h('div', {}, h('span', { class: 'kpi' }, String(totals.p)), h('span', { class: 'muted' }, 'Possessions entered')),
          h('div', {}, h('span', { class: 'kpi' }, String(plays.length)), h('span', { class: 'muted' }, 'Plays in playbook')),
        ),
        h('p', { class: 'muted small' }, 'Metrics come only from runs you enter in Analytics. No simulated results are counted.')),
      section('System status',
        ...Object.entries({ live: 'Live', rule: 'Rule-based', partial: 'Partial', planned: 'Planned' }).map(([k, label]) =>
          h('div', { class: 'status-row' }, badge(k), h('span', {}, STATUS[k].join(' · ')))),
      ),
    ),
  );
}

// ---------- OFFENSIVE IDENTITY ----------
const IDENTITY_FIELDS = [
  ['philosophy', 'Offensive philosophy', 'textarea'],
  ['pace', 'Preferred pace', 'pace'],
  ['spacing', 'Offensive spacing', 'textarea'],
  ['ballMovement', 'Ball movement principles', 'textarea'],
  ['playerMovement', 'Player movement principles', 'textarea'],
  ['screening', 'Screening philosophy', 'textarea'],
  ['transition', 'Transition priorities', 'textarea'],
  ['shotPriorities', 'Shot selection priorities', 'textarea'],
  ['formations', 'Preferred formations (comma-separated)', 'list'],
  ['offReb', 'Offensive rebounding philosophy', 'textarea'],
  ['lateClock', 'Late-clock philosophy', 'textarea'],
];

export function renderIdentity(root, params = {}) {
  const ids = store.all('identities');
  const current = store.activeIdentity();
  const compareA = params.a || current?.id;
  const compareB = params.b || ids.find((i) => i.id !== compareA)?.id;

  const editor = (idRec) => {
    const rec = idRec || { name: '', pace: 'Balanced', systems: [], primaryActions: [], secondaryActions: [], priorities: [] };
    const inputs = {};
    const form = h('form', { class: 'grid-form', onsubmit: (e) => e.preventDefault() });
    inputs.name = textInput(rec.name, { required: true, placeholder: 'e.g. Pace-and-space vs. switching' });
    form.append(field('Identity name', inputs.name));
    for (const [key, label, kind] of IDENTITY_FIELDS) {
      if (kind === 'textarea') inputs[key] = textArea(rec[key] || '');
      else if (kind === 'pace') inputs[key] = select(['Fast', 'Balanced', 'Deliberate'].map((v) => ({ value: v, label: v })), rec.pace || 'Balanced');
      else inputs[key] = textInput(list(rec[key]));
      form.append(field(label, inputs[key]));
    }
    const sysBoxes = SYSTEMS.map((s) => {
      const cb = h('input', { type: 'checkbox', value: s.name, checked: (rec.systems || []).includes(s.name) });
      return { cb, node: h('label', { class: 'check' }, cb, s.name) };
    });
    const actBoxes = ACTIONS.map((a) => {
      const cb = h('input', { type: 'checkbox', value: a.name, checked: (rec.primaryActions || []).includes(a.name) });
      const cb2 = h('input', { type: 'checkbox', value: a.name, checked: (rec.secondaryActions || []).includes(a.name) });
      return { cb, cb2, node: h('div', { class: 'action-row' }, h('span', {}, a.name), h('label', { class: 'check' }, cb, 'Primary'), h('label', { class: 'check' }, cb2, 'Secondary')) };
    });
    const prio = textArea((rec.priorities || []).join('\n'));
    const save = () => {
      if (!inputs.name.value.trim()) return toast('Name the identity first.', 'error');
      const data = {
        ...(idRec ? { id: idRec.id } : {}),
        name: inputs.name.value.trim(),
        pace: inputs.pace.value,
        systems: sysBoxes.filter((b) => b.cb.checked).map((b) => b.cb.value),
        primaryActions: actBoxes.filter((b) => b.cb.checked).map((b) => b.cb.value),
        secondaryActions: actBoxes.filter((b) => b.cb2.checked).map((b) => b.cb2.value),
        priorities: prio.value.split('\n').map((x) => x.trim()).filter(Boolean),
      };
      for (const [key, , kind] of IDENTITY_FIELDS) {
        if (key === 'pace') continue;
        data[key] = kind === 'list' ? parseList(inputs[key].value) : inputs[key].value.trim();
      }
      const saved = store.upsert('identities', data);
      if (!store.activeIdentity() || store.activeIdentity().id === saved.id) store.setActiveIdentity(saved.id);
      toast(`Saved "${saved.name}".`, 'success');
      location.hash = `#/identity?a=${saved.id}`;
    };
    return h('div', {},
      form,
      h('div', { class: 'two-col' },
        field('Systems used', h('div', { class: 'checks' }, ...sysBoxes.map((b) => b.node))),
        field('Primary and secondary actions', h('div', { class: 'checks stack' }, ...actBoxes.map((b) => b.node))),
      ),
      field('Priorities (one per line; shown on Headquarters)', prio),
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: save }, idRec ? 'Save identity' : 'Create identity'),
        idRec ? h('button', { class: 'btn', onclick: () => { store.setActiveIdentity(idRec.id); toast('Set as active identity.', 'success'); renderRefresh(); } }, 'Set as active') : null,
        idRec ? h('button', { class: 'btn danger', onclick: () => modal({ title: 'Delete identity?', body: h('p', {}, `Delete "${idRec.name}"? Plays are kept.`), actions: [{ label: 'Delete', danger: true, onClick: (close) => { store.remove('identities', idRec.id); close(); toast('Identity deleted.'); location.hash = '#/identity'; } }] }) }, 'Delete') : null,
      ),
    );
  };

  const renderRefresh = () => window.dispatchEvent(new Event('boc:rerender'));
  const idList = h('ul', { class: 'rows' }, ...ids.map((i) => h('li', {},
    h('a', { href: `#/identity?a=${i.id}` }, i.name),
    i.id === current?.id ? badge('live') : null)));

  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Offensive identity engine'), h('h1', {}, 'Offensive identity')), h('a', { class: 'btn primary', href: '#/identity?new=1' }, 'New identity')),
    h('div', { class: 'split' },
      section('Identities', ids.length ? idList : empty('No identities yet. Create one to define how your offense plays.')),
      params.new || !current ? section('New identity', editor(null)) : section(`Edit: ${current.name}`, editor(current)),
    ),
  );

  if (ids.length >= 2) {
    const pick = (value, key) => select(ids.map((i) => ({ value: i.id, label: i.name })), value, { onchange: (e) => { location.hash = `#/identity?a=${key === 'a' ? e.target.value : compareA}&b=${key === 'b' ? e.target.value : compareB}`; } });
    const A = ids.find((i) => i.id === compareA);
    const B = ids.find((i) => i.id === compareB);
    if (A && B) {
      const fields = [['pace', 'Pace'], ['spacing', 'Spacing'], ['ballMovement', 'Ball movement'], ['screening', 'Screening'], ['transition', 'Transition'], ['shotPriorities', 'Shot priorities'], ['lateClock', 'Late clock'], ['systems', 'Systems'], ['primaryActions', 'Primary actions']];
      root.append(section('Compare identities',
        h('div', { class: 'compare-pick' }, pick(compareA, 'a'), h('span', { class: 'muted' }, 'vs'), pick(compareB, 'b')),
        h('table', { class: 'table' }, h('thead', {}, h('tr', {}, h('th', {}, 'Dimension'), h('th', {}, A.name), h('th', {}, B.name))),
          h('tbody', {}, ...fields.map(([k, label]) => h('tr', {}, h('td', {}, label), h('td', {}, list(A[k]) || '—'), h('td', {}, list(B[k]) || '—')))))));
    }
  }
}

// ---------- SYSTEMS LIBRARY ----------
export function renderSystems(root, params = {}) {
  const tab = params.tab || 'systems';
  const q = (params.q || '').toLowerCase();
  const items = tab === 'actions' ? ACTIONS : SYSTEMS;
  const selected = knowledgeById(params.id) || items[0];
  const search = textInput(params.q || '', { placeholder: 'Search…', oninput: (e) => { location.hash = `#/systems?tab=${tab}&q=${encodeURIComponent(e.target.value)}`; } });
  const custom = store.all('customSystems');

  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Offensive systems library'), h('h1', {}, 'Systems and actions')), h('span', { class: 'muted small' }, 'Reference material. General basketball concepts, not any team\'s playbook.')),
    h('div', { class: 'tabs' },
      ...[['systems', 'Systems'], ['actions', 'Actions'], ['custom', 'Custom systems']].map(([k, l]) => h('a', { class: `tab ${tab === k ? 'on' : ''}`, href: `#/systems?tab=${k}` }, l))),
  );

  if (tab === 'custom') {
    const nameIn = textInput('', { placeholder: 'Custom system name' });
    const descIn = textArea('');
    const boxes = ACTIONS.map((a) => ({ id: a.id, cb: h('input', { type: 'checkbox', value: a.id }) }));
    root.append(section('Compose a custom system',
      h('div', { class: 'two-col' },
        h('div', {}, field('Name', nameIn), field('Description: how the actions connect', descIn)),
        h('div', { class: 'checks stack' }, ...boxes.map((b) => h('label', { class: 'check' }, b.cb, knowledgeById(b.id).name)))),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: () => {
        const picked = boxes.filter((b) => b.cb.checked).map((b) => b.id);
        if (!nameIn.value.trim() || !picked.length) return toast('Name the system and pick at least one action.', 'error');
        store.upsert('customSystems', { name: nameIn.value.trim(), description: descIn.value.trim(), actions: picked });
        toast('Custom system saved.', 'success');
        location.hash = '#/systems?tab=custom';
      } }, 'Save custom system'))));
    root.append(section('Saved custom systems', custom.length ? h('div', { class: 'cards' }, ...custom.map((c) => h('div', { class: 'card' },
      h('h3', {}, c.name), h('p', { class: 'muted' }, c.description || ''), h('div', { class: 'chips' }, ...c.actions.map((a) => h('span', { class: 'chip static' }, knowledgeById(a)?.name || a))),
      h('button', { class: 'btn danger small', onclick: () => { store.remove('customSystems', c.id); renderRefresh(); } }, 'Delete')))) : empty('No custom systems yet.')));
    return;
  }

  const renderRefresh = () => window.dispatchEvent(new Event('boc:rerender'));
  const filtered = items.filter((k) => !q || (k.name + k.summary).toLowerCase().includes(q));
  const idRec = store.activeIdentity();

  const detail = selected ? h('article', { class: 'detail' },
    h('h2', {}, selected.name),
    h('p', { class: 'lead' }, selected.summary),
    ...[['Positioning', selected.positioning], ['Player responsibilities', selected.responsibilities], ['Timing and sequencing', selected.timing], ['Required personnel', selected.personnel], ['Advantages', list(selected.advantages)], ['Limitations', list(selected.limitations)], ['Common defensive responses', list(selected.defenseResponses)], ['Offensive counters', list(selected.counters)], ['Appropriate situations', list(selected.situations)]]
      .map(([k, v]) => h('div', { class: 'kv' }, h('h4', {}, k), h('p', {}, v))),
    idRec ? h('div', { class: 'actions' }, h('button', { class: 'btn', onclick: () => {
      const key = selected.kind === 'system' ? 'systems' : 'primaryActions';
      const cur = idRec[key] || [];
      if (cur.includes(selected.name)) return toast('Already in the active identity.');
      store.upsert('identities', { id: idRec.id, [key]: [...cur, selected.name] });
      toast(`Added to ${idRec.name}.`, 'success');
    } }, `Add to ${idRec.name}`)) : null,
  ) : empty('Select an item.');

  root.append(h('div', { class: 'split wide-left' },
    section(tab === 'actions' ? 'Actions' : 'Systems', h('div', { class: 'toolbar' }, search), h('ul', { class: 'rows selectable' }, ...filtered.map((k) =>
      h('li', { class: k.id === selected?.id ? 'on' : '' }, h('a', { href: `#/systems?tab=${tab}&id=${k.id}${q ? `&q=${encodeURIComponent(q)}` : ''}` }, k.name))))),
    section('Detail', detail),
  ));
}

// ---------- PLAYBOOK ----------
export function renderPlaybook(root, params = {}) {
  const plays = store.all('plays');
  const q = (params.q || '').toLowerCase();
  const onlyFav = params.fav === '1';
  const eff = offensiveEfficiency();
  const filtered = plays
    .filter((p) => !q || `${p.name} ${p.objective} ${p.system} ${(p.tags || []).join(' ')}`.toLowerCase().includes(q))
    .filter((p) => !onlyFav || p.favorite)
    .sort((a, b) => (b.updatedAt > a.updatedAt ? 1 : -1));

  const search = textInput(params.q || '', { placeholder: 'Search by name, objective, tag…', oninput: (e) => { location.hash = `#/playbook?q=${encodeURIComponent(e.target.value)}${onlyFav ? '&fav=1' : ''}`; } });

  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'Playbook management'), h('h1', {}, `Playbook (${plays.length})`)), h('div', { class: 'actions' },
      h('a', { class: `btn ${onlyFav ? '' : 'primary'}`, href: `#/playbook?q=${encodeURIComponent(params.q || '')}` }, 'All'),
      h('a', { class: `btn ${onlyFav ? 'primary' : ''}`, href: `#/playbook?fav=1` }, 'Favorites'),
      h('a', { class: 'btn', href: '#/creator' }, 'New play'))),
    h('div', { class: 'toolbar' }, search),
  );

  if (!filtered.length) {
    root.append(empty(plays.length ? 'No plays match this filter.' : 'The playbook is empty.', h('a', { class: 'btn primary', href: '#/creator' }, 'Create a play with AI')));
    return;
  }

  const table = h('table', { class: 'table' },
    h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, 'Play'), h('th', {}, 'System'), h('th', {}, 'Situations'), h('th', {}, 'PPP'), h('th', {}, 'Updated'), h('th', {}, 'Actions'))),
    h('tbody', {}, ...filtered.map((p) => {
      const e = eff[p.id];
      return h('tr', {},
        h('td', {}, h('button', { class: `btn ghost star ${p.favorite ? 'on' : ''}`, title: 'Favorite', 'aria-pressed': p.favorite ? 'true' : 'false', onclick: () => { store.upsert('plays', { id: p.id, favorite: !p.favorite }); window.dispatchEvent(new Event('boc:rerender')); } }, p.favorite ? '★' : '☆')),
        h('td', {}, h('a', { href: `#/lab/${p.id}` }, p.name), h('div', { class: 'muted small' }, p.objective)),
        h('td', {}, p.system),
        h('td', {}, (p.situations || []).join(', ') || '—'),
        h('td', {}, e?.ppp != null ? fmtNum(e.ppp) : '—'),
        h('td', {}, fmtDate(p.updatedAt)),
        h('td', { class: 'row-actions' },
          h('a', { class: 'btn small', href: `#/lab/${p.id}` }, 'Lab'),
          h('a', { class: 'btn small', href: `#/counters/${p.id}` }, 'Counters'),
          h('button', { class: 'btn small', onclick: () => editPlay(p) }, 'Edit'),
          h('button', { class: 'btn small', onclick: () => duplicatePlay(p) }, 'Duplicate'),
          h('button', { class: 'btn small danger', onclick: () => modal({ title: 'Delete play?', body: h('p', {}, `Delete "${p.name}" from the playbook? Analytics runs for it are kept but unlinked.`), actions: [{ label: 'Delete', danger: true, onClick: (close) => { store.remove('plays', p.id); close(); toast('Play deleted.'); window.dispatchEvent(new Event('boc:rerender')); } }] }) }, 'Delete'),
        ),
      );
    })));
  root.append(section('Saved plays', h('div', { class: 'table-wrap' }, table)));
}

function duplicatePlay(p) {
  const { id, createdAt, updatedAt, ...rest } = p;
  const copy = store.upsert('plays', { ...rest, name: `${p.name} (copy)` });
  toast('Duplicated.', 'success');
  location.hash = `#/lab/${copy.id}`;
}

function editPlay(p) {
  const name = textInput(p.name);
  const objective = textArea(p.objective || '');
  const notes = textArea(p.notes || '');
  const tags = textInput((p.tags || []).join(', '));
  const sits = textInput((p.situations || []).join(', '), { placeholder: 'end-of-game, need-three, …' });
  modal({
    title: 'Edit play',
    body: h('div', {}, field('Name', name), field('Objective', objective), field('Tags (comma-separated)', tags), field('Situations (comma-separated)', sits), field('Coaching notes', notes)),
    actions: [{ label: 'Save', primary: true, onClick: (close) => {
      if (!name.value.trim()) return toast('Name is required.', 'error');
      store.upsert('plays', { id: p.id, name: name.value.trim(), objective: objective.value.trim(), notes: notes.value, tags: parseList(tags.value), situations: parseList(sits.value) });
      close();
      toast('Play updated. Same record, no duplicate.', 'success');
      window.dispatchEvent(new Event('boc:rerender'));
    } }],
  });
}

// ---------- AI PLAY CREATOR ----------
const EXAMPLES = [
  'Create an action against aggressive switching',
  'Design a play to create a corner three',
  'Build an action that gets our point guard downhill',
  'Create a Princeton-style backdoor counter',
  'Design an action against a 2-3 zone',
  'Create a play for a dominant post player',
  'Generate an end-of-game scoring opportunity',
];

let draft = null;

export function renderCreator(root, params = {}) {
  const prompt = textArea(params.q ? decodeURIComponent(params.q) : (draft?.objective || ''), { placeholder: 'Describe the objective in plain language.' });
  const preview = h('div', { class: 'preview' });
  const status = h('p', { class: 'muted small', role: 'status' }, 'Rule-based generator. Output is a starting point to refine in the 3D Lab.');

  const generate = () => {
    if (!prompt.value.trim()) return toast('Describe an objective first.', 'error');
    draft = generatePlay(prompt.value);
    renderPreview();
  };

  const renderPreview = () => {
    preview.replaceChildren();
    if (!draft) return preview.append(empty('Describe an objective and generate a play.'));
    const s = playSummary(draft);
    const off = draft.setup.off;
    const steps = draft.steps || [];
    const passes = steps.filter((x) => x.pass).map((x) => `${x.pass.from} → ${x.pass.to}`);
    const screens = steps.filter((x) => x.screen).map((x) => `${x.screen.by} at (${x.screen.at.map((v) => v.toFixed(0)).join(', ')})`);
    const totalMs = steps.reduce((a, x) => a + (x.ms || 0), 0);
    const nameIn = textInput(draft.name);
    const notesIn = textArea(draft.notes || '');
    nameIn.addEventListener('input', () => { draft.name = nameIn.value; });
    notesIn.addEventListener('input', () => { draft.notes = notesIn.value; });
    const rows = [
      ['Objective', draft.objective],
      ['Offensive formation', draft.formation],
      ['System family', draft.system],
      ['Starting positions', Object.entries(off).map(([id, p]) => `${id}: (${p.map((v) => v.toFixed(0)).join(', ')})`).join('  ·  ')],
      ['Ball location', `Player ${draft.setup.ball} at the start`],
      ['Initial action', steps[0] ? `${steps[0].note}` : '—'],
      ['Movement sequence', steps.map((x, i) => `${i + 1}. ${x.note}`).join('\n') || '—'],
      ['Passing sequence', passes.join('  →  ') || 'None'],
      ['Screening sequence', screens.join('; ') || 'None'],
      ['Timing and spacing', `About ${(totalMs / 1000).toFixed(1)} seconds. Keep the weak side spaced at 3-point distance.`],
      ['Primary scoring opportunity', s.shots[0] || '—'],
      ['Secondary scoring options', (draft.endings || []).join('; ') || '—'],
      ['Decision-making reads', (draft.reads || []).join('\n')],
      ['Defensive responses (tested in the lab)', (draft.branches || []).map((b) => `${b.reactionName}: ${b.explanation}`).join('\n')],
      ['Counters', (draft.branches || []).map((b) => `${b.name} (vs ${b.reactionName})`).join('\n')],
      ['Alternative endings', (draft.endings || []).join('\n')],
      ['Ideal personnel', draft.personnel],
    ];
    const regen = h('div', { class: 'actions wrap' }, 'Regenerate only:',
      ...[['entry', 'Alternative entry'], ['mirror', 'Other side'], ['late-clock', 'Late-clock variation'], ['counters', 'Counters']].map(([k, label]) =>
        h('button', { class: 'btn small', onclick: () => { draft = regeneratePart(draft, k); renderPreview(); toast(`${label} regenerated.`, 'success'); } }, label)));
    preview.append(
      h('div', { class: 'preview-head' }, h('h2', {}, draft.name), badge('rule')),
      h('div', { class: 'two-col' }, field('Play name', nameIn), field('Coaching notes', notesIn)),
      h('dl', { class: 'defs' }, ...rows.flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, h('pre', { class: 'pre' }, v))])),
      regen,
      h('div', { class: 'actions' },
        h('button', { class: 'btn primary', onclick: () => {
          const saved = store.upsert('plays', { ...draft, identityId: store.activeIdentity()?.id || null });
          draft = { ...saved };
          toast('Saved to playbook.', 'success');
          location.hash = `#/lab/${saved.id}`;
        } }, 'Save and open in 3D Lab'),
        h('button', { class: 'btn', onclick: () => { const saved = store.upsert('plays', { ...draft, identityId: store.activeIdentity()?.id || null }); toast('Saved to playbook.', 'success'); draft = { ...saved }; renderPreview(); } }, 'Save to playbook'),
        h('button', { class: 'btn ghost', onclick: generate }, 'Generate again'),
      ),
    );
  };

  root.append(
    h('div', { class: 'page-head' }, h('div', {}, h('p', { class: 'eyebrow' }, 'AI play creation engine'), h('h1', {}, 'Create a play')), h('span', { class: 'badge badge-rule' }, 'Rule-based')),
    section('Objective',
      prompt,
      h('div', { class: 'chips' }, ...EXAMPLES.map((ex) => h('button', { class: 'chip', onclick: () => { prompt.value = ex; } }, ex))),
      h('div', { class: 'actions' }, h('button', { class: 'btn primary', onclick: generate }, 'Generate play')),
      status),
    section('Generated play', preview),
  );
  renderPreview();
}
