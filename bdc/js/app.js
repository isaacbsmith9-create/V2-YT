/* BDC application: routing, views, actions. Rendering is string-based; all user text goes through esc(). */

const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clamp = E.clamp;
const pctTxt = v => (v == null ? '—' : `${v}%`);
const fmtSec = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
const linesOf = t => String(t || '').split('\n').map(x => x.trim()).filter(Boolean);
const unitLabel = mode => (mode === 'makes' ? 'attempts' : mode === 'reps' ? 'reps' : 'sec');
const catName = E.catName;
const diffDots = n => `<span class="dots" aria-label="Difficulty ${n} of 5">${'●'.repeat(n || 0)}${'○'.repeat(5 - (n || 0))}</span>`;
const badge = (t, cls = '') => `<span class="badge ${cls}">${esc(t)}</span>`;
const tag = t => `<span class="tag">${esc(t)}</span>`;

const ICON = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  train: '<circle cx="12" cy="12" r="9"/><path d="M10 8.5l5.5 3.5-5.5 3.5z"/>',
  library: '<path d="M4 4h6a2 2 0 0 1 2 2v14a2 2 0 0 0-2-2H4z"/><path d="M20 4h-6a2 2 0 0 0-2 2v14a2 2 0 0 1 2-2h6z"/>',
  video: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M10 9.5l4.5 2.5-4.5 2.5z"/>',
  perf: '<path d="M4 20V11M10 20V5M16 20v-6M22 20H2"/>',
  dev: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.2"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  up: '<path d="M6 15l6-6 6 6"/>',
  down: '<path d="M6 9l6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6L6 18"/>',
  swap: '<path d="M7 7h11l-3-3M17 17H6l3 3"/>',
  refresh: '<path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7"/>',
  back: '<path d="M15 6l-6 6 6 6"/>'
};
const svg = (name, cls = 'ic') => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name] || ''}</svg>`;

const NAV = [
  { id: 'home', label: 'Home', icon: 'home' },
  { id: 'train', label: 'Train', icon: 'train' },
  { id: 'library', label: 'Library', icon: 'library' },
  { id: 'video', label: 'Video Lab', icon: 'video' },
  { id: 'performance', label: 'Performance', icon: 'perf' },
  { id: 'development', label: 'Development', icon: 'dev' }
];
const TITLES = { home: 'Command Center', train: 'Train', library: 'Drill Library', video: 'Video Lab', performance: 'Performance', development: 'My Development' };

const UI = { libCat: 'all', libQ: '', knCat: 'all', perfRange: 30 };
const ACT = {}, FORM = {}, CHG = {};

/* ---------- Shared UI helpers ---------- */
let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2400);
}
function openModal(html) { $('#modalRoot').innerHTML = `<div class="modal-back"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`; }
function closeModal() { $('#modalRoot').innerHTML = ''; }
// Native confirm() is blocked in the artifact sandbox, so destructive actions use this in-page dialog.
let pendingConfirm = null;
function confirmThen(msg, fn) {
  pendingConfirm = fn;
  openModal(`<h3>Are you sure?</h3><p class="muted">${esc(msg)}</p>
    <div class="btn-row"><button class="btn btn-danger" data-act="confirm-yes">Yes, continue</button><button class="btn btn-ghost" data-act="modal-close">Cancel</button></div>`);
}
ACT['confirm-yes'] = () => { const fn = pendingConfirm; pendingConfirm = null; closeModal(); if (fn) fn(); };
function emptyState(title, text, actions = []) {
  return `<div class="empty card"><h2>${esc(title)}</h2><p>${esc(text)}</p>
    <div class="btn-row center">${actions.map(([t, h, c]) => `<a class="btn ${c}" href="${h}">${esc(t)}</a>`).join('')}</div></div>`;
}
function bars(items, unit = '') {
  const max = Math.max(1, ...items.map(i => i.value));
  return `<div class="bars">${items.map(i => `
    <div class="bar-row">
      <div class="bar-label">${esc(i.label)}</div>
      <div class="bar-track"><div class="bar-fill" style="width:${Math.round((i.value / max) * 100)}%"></div></div>
      <div class="bar-val">${esc(i.text ?? i.value)}${unit}</div>
    </div>`).join('')}</div>`;
}
function lineChart(points) {
  if (points.length < 2) return `<div class="empty-inline">Log at least two sessions with recorded shots to see a trend.</div>`;
  const w = 600, h = 160, pad = 26;
  const ys = points.map(p => p.y);
  const min = Math.max(0, Math.min(...ys) - 10), max = Math.min(100, Math.max(...ys) + 10), span = Math.max(1, max - min);
  const X = i => pad + (i * (w - 2 * pad)) / (points.length - 1);
  const Y = v => h - pad - ((v - min) / span) * (h - 2 * pad);
  const path = points.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(p.y).toFixed(1)}`).join('');
  const dots = points.map((p, i) => `<circle cx="${X(i).toFixed(1)}" cy="${Y(p.y).toFixed(1)}" r="4" class="pt"><title>${esc(p.x)}: ${p.y}% (${p.a} att.)</title></circle>`).join('');
  return `<svg class="chart" viewBox="0 0 ${w} ${h}" role="img" aria-label="Shooting percentage by session">
    <line x1="${pad}" x2="${w - pad}" y1="${Y(min)}" y2="${Y(min)}" class="axis"/>
    <path d="${path}" class="line"/>${dots}</svg>
    <div class="chart-foot"><span>${esc(points[0].x)}</span><span>${esc(points[points.length - 1].x)}</span></div>`;
}
const statusBadge = s => ({
  pending: badge('Ready for review', 'gold'),
  saved: badge('Saved', 'ok'),
  'needs-input': badge('Needs transcript', 'warn'),
  discarded: badge('Discarded', 'muted')
})[s] || '';
const origin = o => (o === 'interpreted' ? '<span class="o o-interp">AI interpretation</span>' : '<span class="o o-stated">Stated in source</span>');

/* ---------- Routing ---------- */
function route() {
  const p = location.hash.replace(/^#/, '').split('-').filter(Boolean);
  return { top: p[0] || 'home', sub: p[1] || '', id: p[2] || '' };
}
function go(path) {
  const target = '#' + path.replace(/\//g, '-');
  if (location.hash === target) render(); else location.hash = target;
}
function renderNav(top) {
  const items = NAV.map(n => `<a href="#${n.id}" class="${top === n.id ? 'on' : ''}" ${top === n.id ? 'aria-current="page"' : ''}>${svg(n.icon)}<span>${n.label}</span></a>`).join('');
  $('#sidebar').innerHTML = `
    <div class="brand"><div class="mark">BDC</div><div><div class="brand-name">Basketball Development Center</div><div class="tag">Your Development. Your Advantage.</div></div></div>
    <nav class="side-nav" aria-label="Primary">${items}</nav>`;
  $('#tabbar').innerHTML = items;
}
function render() {
  const r = route();
  renderNav(r.top);
  $('#topTitle').textContent = TITLES[r.top] || 'BDC';
  $('#topActions').innerHTML = DB.s.active && r.top !== 'train'
    ? '<a class="pill-active" href="#train-active">Workout in progress</a>' : '';
  let html;
  try {
    switch (r.top) {
      case 'train':
        if (r.sub === 'active') html = viewActive();
        else if (r.sub === 'complete') html = viewComplete();
        else if (r.sub === 'summary') html = viewSummary();
        else html = viewBuilder();
        break;
      case 'library':
        if (r.sub === 'drill') html = viewDrill(r.id);
        else if (r.sub === 'edit') html = viewDrillForm(r.id);
        else if (r.sub === 'new') html = viewDrillForm('');
        else html = viewLibrary();
        break;
      case 'video':
        if (r.sub === 'knowledge') html = viewKnowledge();
        else if (r.sub) html = viewVideoRecord(r.sub);
        else html = viewVideo();
        break;
      case 'performance': html = viewPerformance(); break;
      case 'development': html = viewDevelopment(); break;
      default: html = viewHome();
    }
  } catch (err) {
    console.error(err);
    html = emptyState('Something went wrong', 'This screen could not be drawn. Your saved data is untouched.', [['Go home', '#home', 'btn-ghost']]);
  }
  $('#view').innerHTML = html;
}

/* ---------- Home ---------- */
function ensurePlan() {
  if (!DB.s.todayPlan || DB.s.todayPlan.date !== E.todayKey() || DB.s.todayPlan.v !== 2) {
    DB.s.todayPlan = { ...E.recommend(), date: E.todayKey() };
    DB.save();
  }
  return DB.s.todayPlan;
}

function viewHome() {
  const plan = ensurePlan();
  const today = E.todayKey();
  const r = E.readinessToday();
  const mins14 = E.categoryMinutes(E.win(14));
  const maxMin = Math.max(1, ...CATEGORIES.map(c => mins14[c.id] || 0));
  const weekCount = E.sessionsSince(7).length;
  const target = DB.s.settings.weeklyTarget;
  const todays = DB.s.sessions.filter(s => E.dayKey(s.date) === today);
  const goals = DB.s.goals.filter(g => !g.done && g.cat === 'shooting');
  const gaps = E.priorityGaps(2);
  const recent = DB.s.sessions.slice(-3).reverse();
  const knows = DB.s.knowledge.slice(-3).reverse();
  const weekDots = [...Array(7)].map((_, i) => {
    const d = E.dayKey(Date.now() - (6 - i) * 864e5);
    const hit = DB.s.sessions.some(s => E.dayKey(s.date) === d);
    const letter = new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'narrow' });
    return `<div class="day ${hit ? 'on' : ''} ${d === today ? 'today' : ''}" title="${d}"><span>${letter}</span></div>`;
  }).join('');

  const planList = plan.blocks.map((b, i) => {
    const d = E.getDrill(b.drillId);
    return `<li><span class="num">${i + 1}</span><div class="li-main">
      <div class="li-name">${esc(d ? d.name : 'Removed drill')}</div>
      <div class="li-meta">${catName(d ? d.cat : '')} · ${b.sets} spots × ${b.target} ${unitLabel(b.mode)} · rest ${b.rest}s</div></div></li>`;
  }).join('');
  const whys = plan.blocks.map(b => {
    const d = E.getDrill(b.drillId);
    return `<li><b>${esc(d ? d.name : '')}:</b> ${esc(b.why)}</li>`;
  }).join('');

  const readinessRow = (k, label, cur) => `
    <div class="scale-row"><span>${label}</span><div class="scale">${[1, 2, 3, 4, 5].map(n =>
      `<button class="${cur === n ? 'on' : ''}" data-act="ready-set" data-k="${k}" data-v="${n}" aria-label="${label} ${n} of 5">${n}</button>`).join('')}</div></div>`;

  const goalsHtml = goals.length ? goals.map(g => {
    const cur = E.goalCurrent(g);
    const p = cur == null ? 0 : clamp(cur / g.target, 0, 1) * 100;
    return `<div class="goal-mini"><div class="row"><span>${esc(g.title)}</span><b>${cur == null ? 'No data' : cur + (g.unit || '%')}</b></div>
      <div class="progress"><div style="width:${Math.round(p)}%"></div></div><div class="muted small">Target ${g.target}${g.unit || '%'}</div></div>`;
  }).join('') : `<p class="muted">No shooting goals yet. <a href="#development">Set one in My Development</a>.</p>`;

  return `
  <div class="page-head"><h1>${esc(DB.s.profile.name ? `Hey, ${DB.s.profile.name}` : 'Command Center')}</h1>
    <p>${new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}. What matters today.</p></div>

  ${todays.length ? `<div class="notice ok">Completed today: <b>${esc(todays[todays.length - 1].name)}</b>, rated ${todays[todays.length - 1].rating}/5. The plan below is your next session.</div>` : ''}

  <section class="card hero">
    <div class="eyebrow">Today's recommended workout</div>
    <h2 class="hero-title">${esc(plan.name)}</h2>
    <div class="stat-row">
      <div><b>${plan.minutes}</b><span>min est.</span></div>
      <div><b>${plan.reps || 0}</b><span>total reps</span></div>
      <div><b>${esc(plan.primary ? catName(plan.primary) : '—')}</b><span>primary priority</span></div>
    </div>
    <ol class="plan-list">${planList}</ol>
    ${plan.notes.map(n => `<div class="notice warn">${esc(n)}</div>`).join('')}
    <details class="why-all"><summary>Why each drill was selected</summary><ul>${whys}</ul></details>
    <div class="btn-row">
      ${DB.s.active
        ? '<a class="btn btn-gold btn-xl" href="#train-active">Resume active workout</a>'
        : '<button class="btn btn-gold btn-xl" data-act="start-plan">START TRAINING</button>'}
      <button class="btn btn-ghost" data-act="plan-new">New plan</button>
    </div>
  </section>

  <div class="grid-2">
    <section class="card">
      <div class="card-head"><h3>Readiness</h3><span class="muted small">${r ? 'Logged today' : 'Log today'}</span></div>
      ${readinessRow('fatigue', 'Fatigue', r?.fatigue)}
      ${readinessRow('soreness', 'Soreness', r?.soreness)}
      <p class="muted small">High fatigue (4+) trims today's volume automatically.</p>
    </section>

    <section class="card">
      <div class="card-head"><h3>Weekly consistency</h3><span class="muted small">${weekCount} / ${target} sessions</span></div>
      <div class="progress"><div style="width:${Math.min(100, Math.round((weekCount / target) * 100))}%"></div></div>
      <div class="days">${weekDots}</div>
    </section>

    <section class="card">
      <div class="card-head"><h3>Development breakdown</h3><span class="muted small">Last 14 days</span></div>
      ${bars(CATEGORIES.map(c => ({ label: c.name, value: Math.round(mins14[c.id] || 0), text: `${Math.round(mins14[c.id] || 0)} min` })))}
    </section>

    <section class="card">
      <div class="card-head"><h3>Shooting goals</h3></div>
      ${goalsHtml}
    </section>

    <section class="card">
      <div class="card-head"><h3>Next development areas</h3></div>
      <ul class="list-plain">${gaps.map(id => `<li><b>${esc(catName(id))}</b> <span class="muted">· ${Math.round(mins14[id] || 0)} min in 14 days · priority #${E.priorityRank(id)}</span></li>`).join('')}</ul>
    </section>

    <section class="card">
      <div class="card-head"><h3>Recent progress</h3><a class="small" href="#performance">Performance →</a></div>
      ${recent.length ? `<ul class="list-plain">${recent.map(s => {
        const sp = E.shotSummary([s]);
        return `<li><b>${esc(s.name)}</b><div class="muted small">${E.dayLabel(s.date)} · rating ${s.rating}/5 · shooting ${pctTxt(sp.pct)}${sp.attempts ? ` (${sp.makes}/${sp.attempts})` : ''}</div></li>`;
      }).join('')}</ul>` : '<p class="muted">No completed workouts yet. Your progress will appear here after your first session.</p>'}
    </section>

    <section class="card span-2-desk">
      <div class="card-head"><h3>Recent knowledge</h3><a class="small" href="#video-knowledge">Knowledge library →</a></div>
      ${knows.length ? `<ul class="list-plain">${knows.map(k => `<li><b>${esc(k.title)}</b> ${tag(KNOWLEDGE_CATEGORIES.find(c => c.id === k.category)?.name || 'General')}<div class="muted small">${esc((k.summary || '').slice(0, 140))}</div></li>`).join('')}</ul>`
        : '<p class="muted">Nothing saved yet. Submit a video transcript in the <a href="#video">Video Lab</a>, review it, and approve what is useful.</p>'}
    </section>
  </div>`;
}

/* ---------- Train: builder ---------- */
function draft() {
  if (!DB.s.draft) DB.s.draft = { name: '', minutes: DB.s.settings.minutes, focus: 'all', blocks: [] };
  return DB.s.draft;
}
function makeBlockFromDrill(d) {
  return { uid: uid(), drillId: d.id, sets: d.sets, target: E.scaledTarget(d), rest: d.rest, mode: d.mode, level: E.levelFor(d.id), why: 'Added manually. Your level applies to the target.' };
}

function viewBuilder() {
  const d = draft();
  const est = Math.round(d.blocks.reduce((a, b) => a + E.blockMinutes(b), 0));
  const rows = d.blocks.map((b, i) => blockRow(b, i, d.blocks.length)).join('')
    || '<div class="empty-inline">No drills yet. Generate a session or add drills from the library.</div>';
  const saved = DB.s.workouts.slice().reverse().map(w => `
    <div class="list-row"><div><b>${esc(w.name)}</b><div class="muted small">${w.blocks.length} drills · ~${Math.round(w.blocks.reduce((a, b) => a + E.blockMinutes(b), 0))} min</div></div>
      <div class="btn-row tight"><button class="btn btn-ghost sm" data-act="workout-load" data-id="${w.id}">Load</button>
      <button class="btn btn-quiet sm" data-act="workout-del" data-id="${w.id}">Delete</button></div></div>`).join('')
    || '<p class="muted">No saved workouts yet.</p>';
  const recent = DB.s.sessions.slice(-5).reverse().map(s => `
    <div class="list-row"><div><b>${esc(s.name)}</b><div class="muted small">${E.dayLabel(s.date)} · ${s.blocks.length} drills</div></div>
      <button class="btn btn-ghost sm" data-act="session-dup" data-id="${s.id}">Duplicate</button></div>`).join('')
    || '<p class="muted">Completed sessions can be duplicated here.</p>';

  return `
  <div class="page-head"><h1>Workout Builder</h1><p>Generate a session from your priorities, then adjust every drill.</p></div>
  <section class="card">
    <div class="form-grid">
      <label>Workout name<input class="input" value="${esc(d.name)}" data-chg="draft-name" placeholder="e.g. Guard shooting day"></label>
      <label>Available time<select class="input" data-chg="draft-meta" data-f="minutes">
        ${[30, 45, 60, 75, 90, 120].map(m => `<option value="${m}" ${d.minutes == m ? 'selected' : ''}>${m} min</option>`).join('')}</select></label>
    </div>
    ${skillPickerHTML(d.skills || [])}
    <div class="btn-row">
      <button class="btn btn-gold" data-act="draft-gen">${svg('refresh')} Build workout</button>
      <button class="btn btn-ghost" data-act="draft-add-open">${svg('plus')} Add drill</button>
    </div>
  </section>

  <section class="card">
    <div class="card-head"><h3>Build from the court</h3><span class="muted small">Tap a spot, choose the shot and reps</span></div>
    ${courtSVG()}
  </section>

  <section class="card">
    <div class="card-head"><h3>Drills</h3><span class="muted small">${d.blocks.length} drills · ~${est} min est.</span></div>
    <div class="blocks">${rows}</div>
    <div class="btn-row sticky">
      <button class="btn btn-gold btn-xl" data-act="draft-start" ${d.blocks.length ? '' : 'disabled'}>START TRAINING</button>
      <button class="btn btn-ghost" data-act="draft-save" ${d.blocks.length ? '' : 'disabled'}>Save workout</button>
      <button class="btn btn-quiet" data-act="draft-clear" ${d.blocks.length ? '' : 'disabled'}>Clear</button>
    </div>
  </section>

  <div class="grid-2">
    <section class="card"><h3>Saved workouts</h3>${saved}</section>
    <section class="card"><h3>Duplicate a previous session</h3>${recent}</section>
  </div>`;
}

function blockRow(b, i, n) {
  const d = E.getDrill(b.drillId);
  return `
  <div class="block-row">
    <div class="block-top">
      <span class="num">${i + 1}</span>
      <div class="block-main">
        <div class="li-name">${esc(d ? d.name : 'Removed drill')}</div>
        <div class="li-meta">${catName(d ? d.cat : '')} · ${esc(MODES[b.mode] || '')} · ~${E.blockMinutes(b).toFixed(1)} min${b.level ? ` · level ${b.level > 0 ? '+' : ''}${b.level}` : ''}</div>
        ${d ? `<div class="li-meta">${esc(E.progressionText(d))}</div>` : ''}
      </div>
      <div class="block-ctrl">
        <button class="icon-btn" data-act="draft-move" data-i="${i}" data-dir="-1" aria-label="Move up" ${i === 0 ? 'disabled' : ''}>${svg('up')}</button>
        <button class="icon-btn" data-act="draft-move" data-i="${i}" data-dir="1" aria-label="Move down" ${i === n - 1 ? 'disabled' : ''}>${svg('down')}</button>
        <button class="icon-btn" data-act="draft-regen" data-i="${i}" aria-label="Regenerate this drill">${svg('refresh')}</button>
        <button class="btn btn-ghost sm" data-act="draft-sub" data-i="${i}" aria-label="Swap this drill">${svg('swap')} Swap</button>
        <button class="icon-btn" data-act="draft-remove" data-i="${i}" aria-label="Remove">${svg('x')}</button>
      </div>
    </div>
    <div class="block-fields">
      <div class="field"><span>Spots</span>
        <div class="stepper"><button data-act="draft-sets" data-i="${i}" data-d="-1" aria-label="Fewer spots">−</button><b>${b.sets}</b><button data-act="draft-sets" data-i="${i}" data-d="1" aria-label="More sets">+</button></div></div>
      <label class="field"><span>${unitLabel(b.mode)} / spot</span><input class="input sm" type="number" min="1" value="${b.target}" data-chg="draft-field" data-i="${i}" data-f="target"></label>
      <label class="field"><span>Rest (sec)</span><input class="input sm" type="number" min="0" value="${b.rest}" data-chg="draft-field" data-i="${i}" data-f="rest"></label>
    </div>
    ${b.why ? `<details class="why"><summary>Why this drill</summary><p>${esc(b.why)}</p></details>` : ''}
  </div>`;
}

function pickerHTML(drills, action, extra = '') {
  return `<input class="input" type="search" placeholder="Search drills…" data-filter data-scope="#pickList" autofocus>
    <div id="pickList" class="picker">${drills.map(d => `
      <button class="pick filterable" data-q="${esc((d.name + ' ' + catName(d.cat)).toLowerCase())}" data-act="${action}" data-id="${d.id}" ${extra}>
        <span class="pick-name">${esc(d.name)}</span><span class="muted small">${catName(d.cat)} · ${diffDots(d.diff)}</span></button>`).join('')}</div>`;
}

/* ---------- Train: active workout ---------- */
function snapshot(b) {
  const d = E.getDrill(b.drillId) || {};
  return {
    uid: b.uid || uid(), drillId: b.drillId, name: d.name || 'Removed drill', cat: d.cat || '',
    shot: d.shot || null, zone: d.zone || null, mode: b.mode || d.mode, sets: b.sets, target: b.target,
    rest: b.rest ?? d.rest ?? 30, level: b.level || 0, setsDone: 0, shots: [], reps: 0, makes: 0, attempts: 0,
    status: 'pending', instr: d.instr || '', purpose: d.purpose || '', cues: d.cues || [], prog: d.prog || [],
    transfer: d.transfer || '', equip: d.equip || '', solo: d.solo || '', partner: d.partner || 'none'
  };
}
function startActive(name, planBlocks) {
  if (DB.s.active) return go('train/active');
  if (!planBlocks.length) return toast('Add at least one drill first.');
  DB.s.active = { id: uid(), name, startedAt: Date.now(), timer: null, blocks: planBlocks.map(snapshot) };
  DB.save();
  go('train/active');
}
function currentBlock(a) { return a.blocks.find(b => b.status === 'pending'); }
function recalc(b) {
  b.attempts = b.shots.length;
  b.makes = b.shots.filter(x => x === 1).length;
}

function viewActive() {
  const a = DB.s.active;
  if (!a) return emptyState('No active workout', 'Start from today\'s plan or build a workout.', [['Today\'s plan', '#home', 'btn-gold'], ['Build a workout', '#train', 'btn-ghost']]);
  if (a.timer && a.timer.end <= Date.now()) a.timer = null;

  const cur = currentBlock(a);
  const total = a.blocks.length;
  const finished = a.blocks.filter(b => b.status !== 'pending').length;
  const setsPlanned = a.blocks.reduce((s, b) => s + b.sets, 0);
  const setsDone = a.blocks.reduce((s, b) => s + (b.status === 'skipped' ? 0 : Math.min(b.setsDone, b.sets)), 0);
  const completion = Math.round((setsDone / setsPlanned) * 100);
  const elapsed = Math.round((Date.now() - a.startedAt) / 60000);
  const header = `
    <div class="active-bar">
      <div><b>${esc(a.name)}</b><div class="muted small">${elapsed} min elapsed · ${finished} of ${total} drills · ${completion}% of spots complete</div></div>
      <div class="progress wide"><div style="width:${completion}%"></div></div>
    </div>`;

  if (!cur) {
    return `<div class="page-head"><h1>Workout complete</h1><p>Every drill is done or skipped. Log the results to improve future sessions.</p></div>
      ${header}
      <div class="btn-row"><a class="btn btn-gold btn-xl" href="#train-complete">Log results & finish</a></div>`;
  }

  const idx = a.blocks.indexOf(cur);
  const next = a.blocks.slice(idx + 1).find(b => b.status === 'pending');
  const acc = cur.attempts ? `${cur.makes}/${cur.attempts} · ${pctTxt(E.pctOf(cur.makes, cur.attempts))}` : 'No attempts yet';

  let controls;
  if (cur.mode === 'makes') {
    controls = `
      <div class="make-row">
        <button class="btn-make" data-act="act-shot" data-make="1">MAKE</button>
        <button class="btn-miss" data-act="act-shot" data-make="0">MISS</button>
      </div>
      <div class="sub-stats">Makes <b>${cur.makes}</b> / attempts <b>${cur.attempts}</b> · ${acc}</div>
      <div class="btn-row center tight"><button class="btn btn-quiet sm" data-act="act-undo" ${cur.shots.length ? '' : 'disabled'}>Undo last</button></div>`;
  } else if (cur.mode === 'reps') {
    controls = `
      <div class="rep-row">
        <button class="btn-round" data-act="act-rep" data-d="-1" aria-label="Minus one rep">−</button>
        <div class="big-num">${cur.reps}</div>
        <button class="btn-round btn-round-gold" data-act="act-rep" data-d="1" aria-label="Plus one rep">+</button>
      </div>
      <div class="sub-stats center">Total reps logged this drill</div>`;
  } else {
    const t = a.timer && a.timer.kind === 'set' ? a.timer : null;
    controls = t
      ? `<div class="countdown" id="countdown" data-end="${t.end}">${fmtSec(Math.ceil((t.end - Date.now()) / 1000))}</div>`
      : `<div class="btn-row center"><button class="btn btn-ghost btn-xl" data-act="act-set-timer">Start ${cur.target}s spot timer</button></div>`;
  }

  const restRunning = a.timer && a.timer.kind === 'rest';
  const restBlock = restRunning
    ? `<div class="rest-box"><div class="eyebrow">Rest</div><div class="countdown" id="countdown" data-end="${a.timer.end}">${fmtSec(Math.ceil((a.timer.end - Date.now()) / 1000))}</div>
       <button class="btn btn-ghost sm" data-act="act-timer-clear">Skip rest</button></div>`
    : '';

  return `
  ${header}
  <section class="card active-card">
    <div class="row between">
      <span class="tag">${esc(catName(cur.cat))}</span>
      <span class="muted small">Drill ${idx + 1} of ${total}</span>
    </div>
    <h2 class="active-title">${esc(cur.name)}</h2>
    <div class="set-line">Spot <b>${Math.min(cur.setsDone + 1, cur.sets)}</b> of ${cur.sets} · target <b>${cur.target} ${unitLabel(cur.mode)}</b> per spot${cur.level ? ` · level ${cur.level > 0 ? '+' : ''}${cur.level}` : ''}</div>
    ${cur.mode === 'makes' ? `<div class="muted small">Progression: ${esc(cur.prog[clamp(cur.level, 0, Math.max(0, cur.prog.length - 1))] || '')}</div>` : ''}
    ${controls}
    <div class="btn-row center">
      <button class="btn btn-gold btn-xl" data-act="act-set-done">Complete spot ${Math.min(cur.setsDone + 1, cur.sets)}/${cur.sets}</button>
    </div>
    ${restBlock}
    <details class="instr" open>
      <summary>Instructions & cues</summary>
      <p>${esc(cur.instr)}</p>
      <ul>${cur.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul>
      ${cur.solo && cur.partner !== 'none' ? `<p class="muted small"><b>No partner?</b> ${esc(cur.solo)}</p>` : ''}
    </details>
    <div class="btn-row between-row">
      <button class="btn btn-ghost sm" data-act="act-skip">Skip drill</button>
      <button class="btn btn-ghost sm" data-act="act-done-early">Mark drill done</button>
      <button class="btn btn-ghost sm" data-act="act-sub">${svg('swap')} Swap</button>
      <button class="btn btn-ghost sm" data-act="act-edit">Edit spots</button>
    </div>
  </section>

  <section class="card next-card">
    <div class="muted small">Next</div>
    ${next ? `<div><b>${esc(next.name)}</b> <span class="muted small">· ${next.sets} × ${next.target} ${unitLabel(next.mode)}</span></div>` : '<div class="muted">Last drill.</div>'}
  </section>

  <div class="btn-row center">
    <a class="btn btn-ghost" href="#train-complete">Finish workout</a>
    <button class="btn btn-quiet" data-act="act-discard">Discard</button>
  </div>`;
}

/* ---------- Train: completion ---------- */
// Workout summary shown right after a session is saved.
function viewSummary() {
  const s = DB.s.sessions.find(x => x.id === DB.s.lastSessionId);
  if (!s) return emptyState('No summary yet', 'Finish a workout to see its summary here.', [['Train', '#train', 'btn-gold']]);
  const shot = E.shotSummary([s]);
  const done = s.blocks.filter(b => !b.skipped && b.status !== 'skipped').length;
  const rows = s.blocks.map(b => `<li><div class="row between"><b>${esc(b.name)}</b>
      <span class="muted small">${b.skipped ? 'Skipped' : b.mode === 'makes' && b.attempts ? `${b.makes}/${b.attempts} · ${pctTxt(E.pctOf(b.makes, b.attempts))}` : `${b.setsDone}/${b.sets} spots`}</span></div></li>`).join('');
  return `
  <div class="page-head"><h1>Workout summary</h1><p>${esc(s.name)} · ${E.dayLabel(s.date)}</p></div>
  <div class="tiles">
    <div class="tile"><span>Drills done</span><b>${done}/${s.blocks.length}</b></div>
    <div class="tile"><span>Shots</span><b>${shot.makes}/${shot.attempts}</b></div>
    <div class="tile gold"><span>Shooting</span><b>${pctTxt(shot.pct)}</b></div>
    <div class="tile"><span>Minutes</span><b>${Math.round(s.minutes || 0)}</b></div>
  </div>
  <section class="card">
    <div class="card-head"><h3>Court map</h3><span class="muted small">Makes / attempts from each spot in this workout</span></div>
    ${courtMapSVG(E.spotSummary([s]))}
  </section>
  <section class="card"><h3>Drills</h3><ul class="list-plain">${rows}</ul></section>
  <div class="btn-row">
    <a class="btn btn-gold" href="#home">Done</a>
    <a class="btn btn-ghost" href="#train">Build another workout</a>
  </div>`;
}

function viewComplete() {
  const a = DB.s.active;
  if (!a) return emptyState('Nothing to log', 'Start a workout first, then finish it here.', [['Train', '#train', 'btn-gold']]);
  const rows = a.blocks.map((b, i) => {
    const d = E.getDrill(b.drillId);
    const mk = b.mode === 'makes';
    return `
    <div class="review-item">
      <div class="row between"><div><b>${esc(b.name)}</b><div class="muted small">${catName(b.cat)} · planned ${b.sets} × ${b.target} ${unitLabel(b.mode)}</div></div>
        ${badge(b.status === 'pending' ? 'Not reached' : b.status, b.status === 'done' ? 'ok' : 'muted')}</div>
      <div class="form-grid tight">
        <label>Spots done<input class="input sm" type="number" min="0" max="${b.sets}" name="sets_${i}" value="${Math.min(b.setsDone, b.sets)}"></label>
        ${mk ? `<label>Makes<input class="input sm" type="number" min="0" name="makes_${i}" value="${b.makes}"></label>
        <label>Attempts<input class="input sm" type="number" min="0" name="attempts_${i}" value="${b.attempts}"></label>` : ''}
        ${b.mode === 'reps' ? `<label>Total reps<input class="input sm" type="number" min="0" name="reps_${i}" value="${b.reps}"></label>` : ''}
      </div>
      <div class="check-row">
        <label class="check"><input type="checkbox" name="easy_${i}"> Felt easy → harder next time</label>
        <label class="check"><input type="checkbox" name="hard_${i}"> Felt hard → simpler next time</label>
      </div>
    </div>`;
  }).join('');
  const radio = (name, def) => [1, 2, 3, 4, 5].map(n => `<label class="pill-radio"><input type="radio" name="${name}" value="${n}" ${n === def ? 'checked' : ''}><span>${n}</span></label>`).join('');
  return `
  <div class="page-head"><h1>Log your workout</h1><p>Quick edits only. Whatever you change here is what gets recorded.</p></div>
  <form class="card" data-form="session-form">
    ${rows}
    <div class="form-grid">
      <div><div class="field-label">How hard was this session? <span class="muted small">1 easy · 5 maximal</span></div><div class="pill-row">${radio('difficulty', 3)}</div></div>
      <div><div class="field-label">Overall workout rating <span class="muted small">1 poor · 5 excellent</span></div><div class="pill-row">${radio('rating', 4)}</div></div>
    </div>
    <label class="span-2">Notes <textarea class="input" name="notes" rows="3" placeholder="What felt good? What broke down? Anything for next time?"></textarea></label>
    <div class="btn-row">
      <button class="btn btn-gold btn-xl" type="submit">Save session</button>
      <a class="btn btn-ghost" href="#train-active">Back to workout</a>
    </div>
  </form>`;
}

/* ---------- Library ---------- */
function drillCard(d) {
  const src = d.builtIn ? 'Built-in' : d.source === 'video' ? 'From video' : 'Custom';
  return `
  <a class="card drill-card filterable" href="#library-drill-${d.id}" data-q="${esc((d.name + ' ' + catName(d.cat) + ' ' + (d.equip || '') + ' ' + (d.shot || '')).toLowerCase())}">
    <div class="dc-top"><span class="tag">${esc(catName(d.cat))}</span><span class="src ${d.builtIn ? '' : 'src-custom'}">${src}</span></div>
    <div class="dc-name">${esc(d.name)}</div>
    <div class="dc-meta">${esc(MODES[d.mode])} · ${d.sets} × ${d.target} ${unitLabel(d.mode)} · ${diffDots(d.diff)}</div>
  </a>`;
}
function viewLibrary() {
  const all = E.allDrills();
  const list = all.filter(d => UI.libCat === 'all' || d.cat === UI.libCat)
    .sort((a, b) => CATEGORIES.findIndex(c => c.id === a.cat) - CATEGORIES.findIndex(c => c.id === b.cat) || a.name.localeCompare(b.name));
  const chips = [['all', 'All'], ...CATEGORIES.map(c => [c.id, c.name])].map(([id, n]) =>
    `<button class="chip ${UI.libCat === id ? 'on' : ''}" data-act="lib-cat" data-cat="${id}">${esc(n)}</button>`).join('');
  return `
  <div class="page-head row between wrap">
    <div><h1>Drill Library</h1><p>${all.length} drills: built-in concepts, custom, and imported from video.</p></div>
    <a class="btn btn-gold" href="#library-new">${svg('plus')} New drill</a>
  </div>
  <div class="toolbar">
    <input class="input" type="search" placeholder="Search name, equipment, shot type…" data-filter data-scope="#libList">
    <div class="chips">${chips}</div>
  </div>
  <div id="libList" class="grid-cards">${list.map(drillCard).join('')}</div>`;
}

function viewDrill(id) {
  const d = E.getDrill(id);
  if (!d) return emptyState('Drill not found', 'It may have been deleted.', [['Back to library', '#library', 'btn-ghost']]);
  const prog = d.prog || [];
  const lv = E.levelFor(d.id);
  const curIdx = prog.length ? clamp(lv, 0, prog.length - 1) : -1;
  const src = d.builtIn ? BUILT_IN_SOURCE : d.sourceUrl ? `<a href="${esc(d.sourceUrl)}" target="_blank" rel="noopener noreferrer">${esc(d.sourceTitle || 'Source video')} ↗</a>` : esc(d.source || 'Custom');
  return `
  <div class="page-head"><a class="back" href="#library">${svg('back')} Library</a>
    <h1>${esc(d.name)}</h1>
    <div class="row-tags">${tag(catName(d.cat))} ${badge('Difficulty ' + d.diff + '/5')} ${d.shot ? tag(SHOT_TYPES.find(s => s.id === d.shot)?.name || d.shot) : ''} ${d.zone ? tag(ZONES.find(z => z.id === d.zone)?.name || d.zone) : ''}</div>
  </div>
  <div class="btn-row">
    <button class="btn btn-gold" data-act="drill-add-draft" data-id="${d.id}">Add to workout</button>
    <a class="btn btn-ghost" href="#library-edit-${d.id}">Edit</a>
    ${d.builtIn
      ? (d.edited ? `<button class="btn btn-quiet" data-act="drill-reset" data-id="${d.id}">Restore original</button>` : '')
      : `<button class="btn btn-danger" data-act="drill-delete" data-id="${d.id}">Delete</button>`}
  </div>
  <div class="grid-2">
    <section class="card">
      <h3>Prescription</h3>
      <dl class="spec">
        <dt>Mode</dt><dd>${esc(MODES[d.mode])}</dd>
        <dt>Spots × target</dt><dd>${d.sets} × ${d.target} ${unitLabel(d.mode)}</dd>
        <dt>Rest</dt><dd>${d.rest} s</dd>
        <dt>Equipment</dt><dd>${esc(d.equip || 'None listed')}</dd>
        <dt>Partner</dt><dd>${esc(PARTNER_LABELS[d.partner] || '')}</dd>
        ${d.partner !== 'none' ? `<dt>Solo option</dt><dd>${esc(d.solo || 'Not provided')}</dd>` : ''}
        <dt>Source</dt><dd>${src}</dd>
      </dl>
    </section>
    <section class="card">
      <h3>Instructions</h3><p>${esc(d.instr || 'Not provided')}</p>
      <h3>Purpose</h3><p>${esc(d.purpose || 'Not provided')}</p>
      <h3>Game transfer</h3><p>${esc(d.transfer || 'Not provided')}</p>
    </section>
    <section class="card">
      <h3>Coaching cues</h3>
      ${d.cues && d.cues.length ? `<ul>${d.cues.map(c => `<li>${esc(c)}</li>`).join('')}</ul>` : '<p class="muted">Not provided.</p>'}
    </section>
    <section class="card">
      <h3>Progressions</h3>
      ${prog.length ? `<ol class="prog">${prog.map((p, i) => `<li class="${i === curIdx ? 'on' : ''}">${esc(p)}</li>`).join('')}</ol>
        <p class="muted small">Your level: ${lv > 0 ? '+' : ''}${lv}. Drills that feel easy move you up; hard ones move you down.</p>` : '<p class="muted">Not provided.</p>'}
    </section>
  </div>`;
}

function viewDrillForm(id) {
  const d = id ? E.getDrill(id) : null;
  const pre = !id ? DB.s.drillDraft : null;   // prefilled from a Video Lab source
  const v = (k, def = '') => { const src = d || pre; return src && src[k] != null ? src[k] : def; };
  const sel = (name, opts, cur) => `<select class="input" name="${name}">${opts.map(([val, lab]) => `<option value="${val}" ${String(cur) === String(val) ? 'selected' : ''}>${esc(lab)}</option>`).join('')}</select>`;
  return `
  <div class="page-head"><a class="back" href="${d ? '#library-drill-' + d.id : '#library'}">${svg('back')} Back</a>
    <h1>${d ? 'Edit drill' : 'New drill'}</h1><p>Names must be unique. Built-in drills keep their original, and your edits sit on top.</p></div>
  <form class="card form-grid" data-form="drill-form">
    <input type="hidden" name="id" value="${esc(d ? d.id : '')}">
    <input type="hidden" name="sourceUrl" value="${esc(v('sourceUrl'))}">
    <input type="hidden" name="sourceTitle" value="${esc(v('sourceTitle'))}">
    <label>Name<input class="input" name="name" required value="${esc(v('name'))}"></label>
    <label>Category${sel('cat', CATEGORIES.map(c => [c.id, c.name]), v('cat', 'shooting'))}</label>
    <label>Difficulty (1–5)${sel('diff', [1, 2, 3, 4, 5].map(n => [n, n]), v('diff', 3))}</label>
    <label>Mode${sel('mode', Object.entries(MODES), v('mode', 'makes'))}</label>
    <label>Spots<input class="input" type="number" name="sets" min="1" max="20" value="${v('sets', 4)}"></label>
    <label>Target per spot (attempts, reps or seconds)<input class="input" type="number" name="target" min="1" value="${v('target', 8)}"></label>
    <label>Rest (seconds)<input class="input" type="number" name="rest" min="0" value="${v('rest', 45)}"></label>
    <label>Partner${sel('partner', Object.entries(PARTNER_LABELS), v('partner', 'none'))}</label>
    <label>Shot type${sel('shot', [['', 'Not a shot drill'], ...SHOT_TYPES.map(s => [s.id, s.name])], v('shot', ''))}</label>
    <label>Zone${sel('zone', [['', '—'], ...ZONES.map(z => [z.id, z.name])], v('zone', ''))}</label>
    <label>Equipment<input class="input" name="equip" value="${esc(v('equip'))}"></label>
    <label>Solo alternative (no partner)<input class="input" name="solo" value="${esc(v('solo'))}"></label>
    <label class="span-2">Instructions<textarea class="input" name="instr" rows="3">${esc(v('instr'))}</textarea></label>
    <label class="span-2">Purpose<textarea class="input" name="purpose" rows="2">${esc(v('purpose'))}</textarea></label>
    <label>Coaching cues (one per line)<textarea class="input" name="cues" rows="4">${esc((v('cues', []) || []).join('\n'))}</textarea></label>
    <label>Progressions (easiest first, one per line)<textarea class="input" name="prog" rows="4">${esc((v('prog', []) || []).join('\n'))}</textarea></label>
    <label class="span-2">Game transfer<textarea class="input" name="transfer" rows="2">${esc(v('transfer'))}</textarea></label>
    <div class="btn-row span-2"><button class="btn btn-gold" type="submit">Save drill</button><a class="btn btn-ghost" href="${d ? '#library-drill-' + d.id : '#library'}">Cancel</a></div>
  </form>`;
}

/* ---------- Video Lab ---------- */
function viewVideo() {
  const recs = DB.s.videos.slice().reverse();
  return `
  <div class="page-head"><h1>Video Lab</h1><p>Teach BDC from sources you find yourself. Review everything before it is saved.</p></div>
  <div class="chips tabs"><a class="chip on" href="#video">Submit & records</a><a class="chip" href="#video-knowledge">Knowledge library (${DB.s.knowledge.length})</a></div>

  <section class="card notice-card">
    <h3>What BDC can and cannot read</h3>
    <ul>
      <li>BDC runs in your browser. It <b>cannot open</b> YouTube, Instagram or TikTok or fetch their captions.</li>
      <li>To analyze a source, paste its transcript or captions, upload a subtitle file (.srt, .vtt or .txt), or add your own notes.</li>
      <li>The local analysis is keyword-based on the text you supply. For a deeper read, copy the analysis prompt, run it in a Claude conversation, and paste the JSON result back below.</li>
    </ul>
  </section>

  <form class="card form-grid" id="videoForm" data-form="video-form">
    <label>Source URL (optional)<input class="input" name="url" type="url" placeholder="https://www.youtube.com/watch?v=…"></label>
    <label>Title<input class="input" name="title" placeholder="e.g. Separation off the dribble"></label>
    <label class="span-2">Transcript or captions<textarea class="input" name="transcript" rows="8" placeholder="Paste the transcript here. Use the video's 'Show transcript' option, or copy captions."></textarea></label>
    <label class="span-2">Upload subtitles or transcript file<input class="input" type="file" accept=".srt,.vtt,.txt" data-chg="vid-file"></label>
    <label class="span-2">Your notes (optional)<textarea class="input" name="notes" rows="3" placeholder="Anything you noticed, what you want to remember, or the drills you saw."></textarea></label>
    <div class="btn-row span-2">
      <button class="btn btn-gold" type="submit">Analyze source</button>
      <button class="btn btn-ghost" type="button" data-act="vid-copy-prompt">Copy analysis prompt</button>
    </div>
  </form>

  <form class="card form-grid" data-form="video-json">
    <div class="span-2"><h3>Import a Claude analysis</h3>
      <p class="muted small">Paste the JSON that Claude returned from the analysis prompt. Its items are marked "AI interpretation" so you can tell them apart from source text.</p></div>
    <label class="span-2">JSON<textarea class="input mono" name="json" rows="5" placeholder='{"title": "...", "summary": "...", "drills": [...], "concepts": [...]}'></textarea></label>
    <label>Source URL (optional)<input class="input" name="url" type="url"></label>
    <div class="btn-row span-2"><button class="btn btn-ghost" type="submit">Import for review</button></div>
  </form>

  <section class="card">
    <div class="card-head"><h3>Source records</h3><span class="muted small">${recs.length} total</span></div>
    ${recs.length ? `<div class="list">${recs.map(r => `
      <a class="list-row link" href="#video-${r.id}">
        <div><b>${esc(r.title)}</b><div class="muted small">${esc(r.platform)} · ${E.dayLabel(r.createdAt)}${r.analysis ? ` · ${r.analysis.drills.length} drill candidates · ${r.analysis.concepts.length} concepts` : ''}</div></div>
        ${statusBadge(r.status)}
      </a>`).join('')}</div>`
      : '<p class="muted">No sources yet.</p>'}
  </section>`;
}

function needsInputPanel(rec) {
  return `
  <section class="card notice-card">
    <h3>No readable text yet</h3>
    <p>BDC could not access this source's video, captions or transcript from the browser. Nothing has been analyzed or invented. Paste a transcript or upload a subtitle file below, or add notes.</p>
  </section>
  <form class="card form-grid" data-form="video-add-text">
    <input type="hidden" name="id" value="${rec.id}">
    <label class="span-2">Transcript or captions<textarea class="input" name="transcript" rows="8"></textarea></label>
    <label class="span-2">Upload subtitles or transcript file<input class="input" type="file" accept=".srt,.vtt,.txt" data-chg="vid-file"></label>
    <label class="span-2">Notes<textarea class="input" name="notes" rows="3"></textarea></label>
    <div class="btn-row span-2"><button class="btn btn-gold" type="submit">Analyze</button>
      <button class="btn btn-quiet" type="button" data-act="vid-delete" data-id="${rec.id}">Delete record</button></div>
  </form>`;
}

function viewVideoRecord(id) {
  const rec = DB.s.videos.find(v => v.id === id);
  if (!rec) return emptyState('Record not found', 'It may have been deleted.', [['Back to Video Lab', '#video', 'btn-ghost']]);
  const head = `
    <div class="page-head"><a class="back" href="#video">${svg('back')} Video Lab</a>
      <h1>${esc(rec.title)}</h1>
      <div class="row-tags">${badge(rec.platform)} ${statusBadge(rec.status)} <span class="muted small">${E.dayLabel(rec.createdAt)}</span></div>
      ${rec.url ? `<a class="source-link" href="${esc(rec.url)}" target="_blank" rel="noopener noreferrer">Open source ↗</a>` : ''}
    </div>`;
  if (rec.status === 'needs-input' || !rec.analysis) return head + needsInputPanel(rec);
  if (rec.status === 'saved') {
    return head + `<div class="notice ok">Approved. The knowledge and drills from this source are saved to your libraries.</div>
      <section class="card"><p>${esc(rec.analysis.summary)}</p><a class="btn btn-ghost" href="#video-knowledge">Open knowledge library</a></section>`;
  }
  if (rec.status === 'discarded') return head + `<div class="notice">Discarded. Nothing from this source was saved.</div>`;

  const a = rec.analysis;
  const concepts = a.concepts.map((c, i) => `
    <div class="review-item">
      <label class="check"><input type="checkbox" name="kc_${i}" checked> Keep</label>
      <input class="input" name="kct_${i}" value="${esc(c.title)}">
      <textarea class="input" name="kcx_${i}" rows="2">${esc(c.text)}</textarea>
      <div class="row between wrap">
        <select class="input sm" name="kcc_${i}">${KNOWLEDGE_CATEGORIES.map(k => `<option value="${k.id}" ${k.id === c.category ? 'selected' : ''}>${k.name}</option>`).join('')}</select>
        ${origin(c.origin)}
      </div>
    </div>`).join('') || '<p class="muted">No key concepts were identified in the text.</p>';

  const drills = a.drills.map((d, i) => `
    <div class="review-item">
      <label class="check"><input type="checkbox" name="kd_${i}" ${d.existing ? 'disabled' : 'checked'}> ${d.existing ? 'Already in library (not saved again)' : 'Save to drill library'}</label>
      <input class="input" name="dn_${i}" value="${esc(d.name)}">
      <div class="form-grid tight">
        <label>Category<select class="input sm" name="dc_${i}">${CATEGORIES.map(c => `<option value="${c.id}" ${c.id === d.cat ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
        <label>Spots<input class="input sm" type="number" min="1" name="ds_${i}" value="${d.sets ?? ''}"></label>
        <label>Reps / spot<input class="input sm" type="number" min="1" name="dr_${i}" value="${d.reps ?? ''}"></label>
        <label>Seconds / spot<input class="input sm" type="number" min="1" name="dsec_${i}" value="${d.seconds ?? ''}"></label>
        <label>Difficulty 1–5<input class="input sm" type="number" min="1" max="5" name="dd_${i}" value="${d.diff ?? ''}"></label>
        <label>Equipment<input class="input sm" name="de_${i}" value="${esc(d.equip || '')}"></label>
      </div>
      <label>Instructions (as stated)<textarea class="input" name="di_${i}" rows="2">${esc(d.instr || '')}</textarea></label>
      <label>Coaching cues (one per line)<textarea class="input" name="dcu_${i}" rows="2">${esc((d.cues || []).join('\n'))}</textarea></label>
      <div class="row between wrap">
        <div class="missing">${d.missing.length ? `Missing in source: ${esc(d.missing.join(', '))}` : 'Core fields stated.'}</div>
        ${origin('stated')}
      </div>
    </div>`).join('') || '<p class="muted">No drill was detected in this text. Paste a fuller transcript, or use <b>Add a drill from this source</b> to enter one yourself.</p>';

  return head + `
  <section class="card">
    <div class="row between wrap"><h3>Analysis</h3>
      <div class="row wrap">${badge('Method: keyword extraction')} ${badge('Confidence: ' + a.confidence, a.confidence === 'low' ? 'warn' : '')}</div></div>
    <div class="legend"><span class="o o-stated">Stated in source</span><span class="o o-interp">AI interpretation</span><span class="o o-missing">Missing in source</span></div>
    <ul class="limits">${a.limitations.map(l => `<li>${esc(l)}</li>`).join('')}</ul>
  </section>
  <form class="card form-grid" data-form="video-approve">
    <input type="hidden" name="id" value="${rec.id}">
    <label>Title<input class="input" name="title" value="${esc(rec.title)}"></label>
    <label class="span-2">Summary <span class="o o-stated">Stated in source (keyword summary; edit freely)</span><textarea class="input" name="summary" rows="4">${esc(a.summary)}</textarea></label>
    <label class="span-2">Key takeaways (one per line)<textarea class="input" name="takeaways" rows="4">${esc(a.takeaways.join('\n'))}</textarea></label>
    <div class="span-2"><h3>Concepts</h3><div class="review-list">${concepts}</div></div>
    <div class="span-2"><h3>Drills</h3><div class="review-list">${drills}</div></div>
    <div class="btn-row span-2">
      <button class="btn btn-gold btn-xl" type="submit">Approve & save selected</button>
      <button class="btn btn-ghost" type="button" data-act="vid-new-drill" data-id="${rec.id}">Add a drill from this source</button>
      <button class="btn btn-ghost" type="button" data-act="vid-discard" data-id="${rec.id}">Discard source</button>
    </div>
  </form>`;
}

function viewKnowledge() {
  const items = DB.s.knowledge.slice().reverse();
  const chips = [['all', 'All'], ...KNOWLEDGE_CATEGORIES.map(c => [c.id, c.name])].map(([id, n]) =>
    `<button class="chip ${UI.knCat === id ? 'on' : ''}" data-act="kn-cat" data-cat="${id}">${esc(n)}</button>`).join('');
  const shown = items.filter(k => UI.knCat === 'all' || k.category === UI.knCat);
  return `
  <div class="page-head"><h1>Knowledge Library</h1><p>Approved concepts, summaries and sources. BDC uses these when it builds and explains workouts.</p></div>
  <div class="chips tabs"><a class="chip" href="#video">Submit & records</a><a class="chip on" href="#video-knowledge">Knowledge library (${items.length})</a></div>
  <div class="toolbar">
    <input class="input" type="search" placeholder="Search title, summary, takeaways…" data-filter data-scope="#knList">
    <div class="chips">${chips}</div>
  </div>
  <div id="knList" class="list">
    ${shown.length ? shown.map(k => `
      <article class="card kn filterable" data-q="${esc((k.title + ' ' + k.summary + ' ' + (k.takeaways || []).join(' ')).toLowerCase())}">
        <div class="row between wrap"><h3>${esc(k.title)}</h3>${tag(KNOWLEDGE_CATEGORIES.find(c => c.id === k.category)?.name || 'General')}</div>
        <p class="clamp">${esc(k.summary)}</p>
        ${k.takeaways && k.takeaways.length ? `<ul class="small">${k.takeaways.slice(0, 3).map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : ''}
        ${k.drillNames && k.drillNames.length ? `<div class="row-tags">${k.drillNames.map(n => tag(n)).join('')}</div>` : ''}
        <div class="row between wrap"><span class="muted small">${k.sourceUrl ? `<a href="${esc(k.sourceUrl)}" target="_blank" rel="noopener noreferrer">Source ↗</a>` : 'No URL'} · ${esc(k.platform || '')} · confidence ${esc(k.confidence || '')}</span>
          <div class="btn-row tight"><button class="btn btn-ghost sm" data-act="kn-edit" data-id="${k.id}">Edit</button>
          <button class="btn btn-quiet sm" data-act="kn-delete" data-id="${k.id}">Delete</button></div></div>
      </article>`).join('')
      : emptyState('No knowledge saved yet', 'Analyze a source in the Video Lab, review it, and approve what you want to keep.', [['Video Lab', '#video', 'btn-gold']])}
  </div>`;
}

/* ---------- Performance ---------- */
function viewPerformance() {
  if (!DB.s.sessions.length) {
    return `<div class="page-head"><h1>Performance</h1><p>Analytics use only what you record.</p></div>
      ${emptyState('No training data yet', 'Complete a workout and your shooting, training and development analytics appear here. Nothing is estimated before then.', [['Start training', '#train', 'btn-gold']])}`;
  }
  const days = UI.perfRange;
  const range = days ? E.win(days) : E.ALL();
  const sess = E.sessionsIn(range);
  const shot = E.shotSummary(sess);
  const pts = E.shotPoints(sess);
  const cons = E.spread(pts);
  const mins = sess.reduce((a, s) => a + s.blocks.reduce((b, x) => b + (x.minutes || 0), 0), 0);
  const planned = sess.reduce((a, s) => a + s.blocks.length, 0);
  const done = sess.reduce((a, s) => a + s.blocks.filter(b => !b.skipped && b.setsDone >= b.sets).length, 0);
  const completion = planned ? E.pctOf(done, planned) : null;
  const weekly = E.weeklyCounts(8);
  const activeWeeks = weekly.filter(w => w.value > 0).length;
  const skill = E.categoryMinutes(range);
  const skillTotal = Math.max(1, ...CATEGORIES.map(c => skill[c.id] || 0));
  const chips = [[14, '14 days'], [30, '30 days'], [90, '90 days'], [0, 'All time']].map(([d, n]) =>
    `<button class="chip ${UI.perfRange === d ? 'on' : ''}" data-act="perf-range" data-d="${d}">${n}</button>`).join('');
  const byShot = SHOT_TYPES.filter(t => shot.byShot[t.id]).map(t => {
    const x = shot.byShot[t.id];
    return { label: t.name, value: x.makes, text: `${x.makes}/${x.attempts} · ${pctTxt(E.pctOf(x.makes, x.attempts))}` };
  });
  const byZone = ZONES.filter(z => shot.byZone[z.id]).map(z => {
    const x = shot.byZone[z.id];
    return { label: z.name, value: x.makes, text: `${x.makes}/${x.attempts} · ${pctTxt(E.pctOf(x.makes, x.attempts))}` };
  });

  // Development: last 14 days vs the 14 before
  const curMin = E.categoryMinutes(E.win(14)), prevMin = E.categoryMinutes(E.win(14, 14));
  const shotNow = E.shotPct(E.win(14)), shotPrev = E.shotPct(E.win(14, 14));
  const devRows = CATEGORIES.map(c => {
    const t = E.trendFor(c.id);
    const cls = { Increasing: 'ok', Steady: '', Declining: 'bad', Starting: 'gold', 'No data': 'muted' }[t] || '';
    return `<tr><td>${esc(c.name)}</td><td>${Math.round(curMin[c.id] || 0)} min</td><td>${Math.round(prevMin[c.id] || 0)} min</td><td>${badge(t, cls)}</td></tr>`;
  }).join('');
  const shotDelta = shotNow && shotPrev ? shotNow.pct - shotPrev.pct : null;

  return `
  <div class="page-head row between wrap"><div><h1>Performance</h1><p>Recorded makes, attempts, time and sessions only.</p></div>
    <div class="chips">${chips}</div></div>

  <div class="tiles">
    <div class="tile"><span>Sessions</span><b>${sess.length}</b></div>
    <div class="tile"><span>Shots</span><b>${shot.makes}/${shot.attempts}</b></div>
    <div class="tile gold"><span>Shooting</span><b>${pctTxt(shot.pct)}</b></div>
    <div class="tile"><span>Minutes</span><b>${Math.round(mins)}</b></div>
    <div class="tile"><span>Completion</span><b>${pctTxt(completion)}</b></div>
  </div>

  <section class="card">
    <div class="card-head"><h3>Court map</h3><span class="muted small">Makes / attempts from each spot in this range</span></div>
    ${courtMapSVG(E.spotSummary(sess))}
  </section>

  <div class="grid-2">
    <section class="card span-2-desk">
      <div class="card-head"><h3>Shooting analytics</h3><span class="muted small">Makes-and-attempts drills only</span></div>
      ${shot.attempts ? `
        <div class="grid-2 inner">
          <div><h4>By shot type</h4>${byShot.length ? bars(byShot) : '<p class="muted small">No shot-typed drills recorded.</p>'}</div>
          <div><h4>By location</h4>${byZone.length ? bars(byZone) : '<p class="muted small">No zone data recorded.</p>'}</div>
        </div>
        <h4>Shooting % by session</h4>
        ${lineChart(pts)}
        <p class="muted small">${cons == null ? 'Consistency needs at least 3 sessions with recorded shots.' : `Session-to-session spread: ±${cons.toFixed(1)} pts (lower is more consistent).`}</p>
      ` : '<p class="muted">No makes-and-attempts drills recorded in this range.</p>'}
    </section>

    <section class="card">
      <div class="card-head"><h3>Training analytics</h3></div>
      <h4>Sessions per week (last 8)</h4>
      ${bars(weekly.map(w => ({ label: 'Wk of ' + w.label, value: w.value })))}
      <p class="muted small">Active weeks: ${activeWeeks} of 8 · Target ${DB.s.settings.weeklyTarget}/week</p>
      <h4>Skill distribution</h4>
      ${bars(CATEGORIES.map(c => ({ label: c.name, value: Math.round(skill[c.id] || 0), text: `${Math.round(skill[c.id] || 0)} min` })))}
    </section>

    <section class="card">
      <div class="card-head"><h3>Development analytics</h3><span class="muted small">Last 14 vs prior 14 days</span></div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Area</th><th>Now</th><th>Before</th><th>Trend</th></tr></thead>
        <tbody>${devRows}</tbody>
      </table></div>
      <p class="muted small">${shotDelta == null ? 'Shooting change needs ≥10 attempts in both 14-day windows.' : `Shooting ${shotDelta >= 0 ? 'up' : 'down'} ${Math.abs(shotDelta)} pts (${shotPrev.pct}% → ${shotNow.pct}%).`}</p>
    </section>
  </div>`;
}

/* ---------- My Development ---------- */
function viewDevelopment() {
  const p = DB.s.profile;
  const ins = E.insights();
  const goals = DB.s.goals.slice().sort((a, b) => Number(a.done) - Number(b.done));
  const goalRows = goals.length ? goals.map(g => {
    const cur = E.goalCurrent(g);
    const pr = cur == null ? 0 : clamp(cur / g.target, 0, 1) * 100;
    return `<div class="goal ${g.done ? 'done' : ''}">
      <div class="row between wrap"><div><b>${esc(g.title)}</b><div class="muted small">${esc(catName(g.cat))} · target ${g.target}${esc(g.unit || '')}${g.metric === 'shot_pct' ? ' · ' + esc(SHOT_TYPES.find(s => s.id === g.shot)?.name || '') : ''}</div></div>
        <div class="row wrap"><b>${cur == null ? 'No data' : cur + (g.unit || '')}</b>
        <button class="btn btn-ghost sm" data-act="goal-toggle" data-id="${g.id}">${g.done ? 'Reopen' : 'Mark done'}</button>
        <button class="btn btn-quiet sm" data-act="goal-del" data-id="${g.id}">Delete</button></div></div>
      <div class="progress"><div style="width:${Math.round(pr)}%"></div></div></div>`;
  }).join('') : '<p class="muted">No goals yet. Set one measurable target below.</p>';
  const prios = p.priorities.map((id, i) => `
    <li class="prio"><span class="num">${i + 1}</span><span class="grow">${esc(catName(id))}</span>
      <button class="icon-btn" data-act="prio-move" data-id="${id}" data-dir="-1" aria-label="Raise priority" ${i === 0 ? 'disabled' : ''}>${svg('up')}</button>
      <button class="icon-btn" data-act="prio-move" data-id="${id}" data-dir="1" aria-label="Lower priority" ${i === p.priorities.length - 1 ? 'disabled' : ''}>${svg('down')}</button></li>`).join('');
  const ms = DB.s.milestones.slice().sort((a, b) => Number(a.done) - Number(b.done));
  const sch = DB.s.schedule.slice().filter(x => x.date >= E.todayKey()).sort((a, b) => a.date.localeCompare(b.date));

  return `
  <div class="page-head"><h1>My Development</h1><p>Your profile, priorities, goals and roadmap. Everything here drives the next recommendation.</p></div>

  <div class="grid-2">
    <section class="card">
      <h3>Profile</h3>
      <form class="form-grid tight" data-form="profile-form">
        <label>Name<input class="input" name="name" value="${esc(p.name)}"></label>
        <label>Position<input class="input" name="position" value="${esc(p.position)}"></label>
        <label>Height<input class="input" name="height" value="${esc(p.height)}" placeholder="e.g. 5'10&quot;"></label>
        <label>Team / level<input class="input" name="team" value="${esc(p.team)}"></label>
        <label class="span-2">Season focus<input class="input" name="season" value="${esc(p.season)}" placeholder="e.g. Make varsity, shooting consistency"></label>
        <label class="span-2">Strengths (your words)<textarea class="input" name="strengths" rows="2">${esc(p.strengths)}</textarea></label>
        <label class="span-2">Weaknesses (your words)<textarea class="input" name="weaknesses" rows="2">${esc(p.weaknesses)}</textarea></label>
        <div class="span-2"><button class="btn btn-gold" type="submit">Save profile</button></div>
      </form>
    </section>

    <section class="card">
      <h3>Development priorities</h3>
      <p class="muted small">Top of the list gets the most weight. Change it and tomorrow's recommendations shift.</p>
      <ol class="prio-list">${prios}</ol>
    </section>

    <section class="card">
      <h3>Strengths & areas to improve</h3>
      <h4>Working</h4>
      ${ins.strengths.length ? `<ul>${ins.strengths.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : '<p class="muted small">Recorded data will show strengths here once there is enough of it (20+ attempts per shot type, or 3+ sessions per area).</p>'}
      <h4>Needs attention</h4>
      ${ins.weaknesses.length ? `<ul>${ins.weaknesses.map(s => `<li>${esc(s)}</li>`).join('')}</ul>` : '<p class="muted small">Nothing flagged. Flags come from your recorded training.</p>'}
    </section>

    <section class="card span-2-desk">
      <div class="card-head"><h3>Goals</h3></div>
      <div class="goals">${goalRows}</div>
      <form class="form-grid tight goal-form" data-form="goal-form">
        <label>Goal<input class="input" name="title" required placeholder="e.g. 40% on catch-and-shoot threes"></label>
        <label>Area<select class="input" name="cat">${CATEGORIES.map(c => `<option value="${c.id}">${c.name}</option>`).join('')}</select></label>
        <label>Measured by<select class="input" name="metric">
          <option value="shot_pct">Shooting % (recorded)</option>
          <option value="sessions_week">Sessions per week (recorded)</option>
          <option value="manual">Manual value</option></select></label>
        <label>Shot type (for shooting %)<select class="input" name="shot"><option value="">Any shot</option>${SHOT_TYPES.map(s => `<option value="${s.id}">${s.name}</option>`).join('')}</select></label>
        <label>Target<input class="input" type="number" step="any" name="target" required placeholder="40"></label>
        <label>Current (manual only)<input class="input" type="number" step="any" name="current"></label>
        <label>Unit<input class="input" name="unit" value="%" placeholder="%, sessions, makes"></label>
        <div class="span-2"><button class="btn btn-gold" type="submit">Add goal</button></div>
      </form>
    </section>

    <section class="card">
      <h3>Roadmap & milestones</h3>
      <ul class="list-plain">${ms.length ? ms.map(m => `<li class="row between ${m.done ? 'done' : ''}">
        <label class="check"><input type="checkbox" data-chg="ms-toggle" data-id="${m.id}" ${m.done ? 'checked' : ''}> <span>${esc(m.title)}</span></label>
        <span class="row wrap"><span class="muted small">${esc(m.due || '')}</span><button class="icon-btn" data-act="ms-del" data-id="${m.id}" aria-label="Delete milestone">${svg('x')}</button></span></li>`).join('') : '<p class="muted small">Add milestones such as "Make the varsity tryout" or "Hit 45% on catch-and-shoot threes for 3 sessions".</p>'}</ul>
      <form class="form-grid tight" data-form="ms-form">
        <label class="span-2">Milestone<input class="input" name="title" required></label>
        <label>Target date<input class="input" type="date" name="due"></label>
        <div class="btn-row"><button class="btn btn-ghost" type="submit">Add milestone</button></div>
      </form>
    </section>

    <section class="card">
      <h3>Schedule</h3>
      <p class="muted small">Practices and games here reduce volume the day before and the day of.</p>
      <ul class="list-plain">${sch.length ? sch.map(x => `<li class="row between"><span><b>${esc(x.date)}</b> · ${esc(x.type)}${x.note ? ` · <span class="muted">${esc(x.note)}</span>` : ''}</span><button class="icon-btn" data-act="sch-del" data-id="${x.id}" aria-label="Delete">${svg('x')}</button></li>`).join('') : '<li class="muted small">Nothing upcoming.</li>'}</ul>
      <form class="form-grid tight" data-form="sch-form">
        <label>Date<input class="input" type="date" name="date" required value="${E.todayKey()}"></label>
        <label>Type<select class="input" name="type"><option value="practice">Practice</option><option value="game">Game</option></select></label>
        <label class="span-2">Note<input class="input" name="note" placeholder="e.g. Varsity tryout"></label>
        <div class="btn-row"><button class="btn btn-ghost" type="submit">Add</button></div>
      </form>
    </section>

    <section class="card">
      <h3>Data</h3>
      <p class="muted small">Everything is stored on this device. Export a backup regularly, especially before clearing browser data.</p>
      <div class="btn-row">
        <button class="btn btn-gold" data-act="export">Export backup</button>
        <label class="btn btn-ghost file-btn">Import backup<input type="file" accept="application/json" data-chg="import-file" hidden></label>
        <button class="btn btn-danger" data-act="reset">Erase all data</button>
      </div>
    </section>
  </div>`;
}

/* ---------- Actions ---------- */
ACT['lib-cat'] = d => { UI.libCat = d.cat; render(); };
ACT['kn-cat'] = d => { UI.knCat = d.cat; render(); };
ACT['perf-range'] = d => { UI.perfRange = Number(d.d); render(); };

ACT['ready-set'] = d => {
  const t = E.todayKey();
  let r = DB.s.readiness.find(x => x.date === t);
  if (!r) { r = { date: t, fatigue: null, soreness: null }; DB.s.readiness.push(r); }
  r[d.k] = Number(d.v);
  DB.s.todayPlan = null;
  DB.save(); render();
};
ACT['plan-new'] = () => { DB.s.todayPlan = null; DB.save(); render(); toast('New plan generated.'); };
ACT['start-plan'] = () => { const p = ensurePlan(); startActive(p.name, p.blocks); };

// Builder
// Skill tiles: pick up to 3 skills to focus the session. None selected = full session.
function skillPickerHTML(sel) {
  const vol = E.categoryMinutes(E.win(14));
  const tiles = CATEGORIES.filter(c => !HIDDEN_CATS.includes(c.id)).map(c => {
    const on = sel.includes(c.id);
    const count = E.allDrills().filter(x => x.cat === c.id).length;
    return `<button class="skill-tile ${on ? 'on' : ''}" data-act="skill-toggle" data-id="${c.id}" aria-pressed="${on}">
      <span class="skill-tag">${on ? '✓ Selected' : count + ' drills'}</span>
      <b>${esc(c.name)}</b>
      <span class="skill-sub">${Math.round(vol[c.id] || 0)} min in 14 days</span></button>`;
  }).join('');
  const msg = sel.length ? `${sel.length} of 3 selected` : 'Select up to 3 skills, or leave empty for a full session';
  return `<div class="card-head"><h3>Choose skills to focus on</h3><span class="muted small">${msg}</span></div>
    <div class="skill-grid">${tiles}</div>`;
}
ACT['skill-toggle'] = d => {
  const dr = draft();
  dr.skills = dr.skills || [];
  const i = dr.skills.indexOf(d.id);
  if (i >= 0) dr.skills.splice(i, 1);
  else if (dr.skills.length >= 3) return toast('Pick up to 3 skills. Tap one to remove it.');
  else dr.skills.push(d.id);
  DB.save(); render();
};
ACT['draft-gen'] = () => {
  const d = draft();
  const gen = () => {
    const p = E.recommend({ minutes: d.minutes, focus: d.skills || [] });
    d.blocks = p.blocks;
    if (!d.name) d.name = p.name;
    DB.save(); render();
    p.notes.forEach(n => toast(n));
  };
  if (d.blocks.length) confirmThen('Replace the current drills with a newly generated session?', gen);
  else gen();
};
ACT['draft-move'] = d => {
  const b = draft().blocks, i = Number(d.i), j = i + Number(d.dir);
  if (j < 0 || j >= b.length) return;
  [b[i], b[j]] = [b[j], b[i]];
  DB.save(); render();
};
ACT['draft-remove'] = d => { draft().blocks.splice(Number(d.i), 1); DB.save(); render(); };
ACT['draft-sets'] = d => { const b = draft().blocks[Number(d.i)]; if (b) { b.sets = clamp(b.sets + Number(d.d), 1, 12); DB.save(); render(); } };
ACT['draft-regen'] = d => {
  const dr = draft(), i = Number(d.i), cur = dr.blocks[i];
  if (!cur) return;
  const curDrill = E.getDrill(cur.drillId);
  const inUse = new Set(dr.blocks.map(b => b.drillId));
  const pool = E.allDrills().filter(x => x.cat === (curDrill && curDrill.cat) && !inUse.has(x.id));
  if (!pool.length) return toast('No other drill in this category to swap in.');
  dr.blocks[i] = makeBlockFromDrill(pool[Math.floor(Math.random() * pool.length)]);
  DB.save(); render();
};
ACT['draft-sub'] = d => {
  const cur = draft().blocks[Number(d.i)];
  const cd = cur && E.getDrill(cur.drillId);
  if (!cd) return;
  const pool = E.allDrills().filter(x => x.cat === cd.cat && x.id !== cd.id);
  openModal(`<div class="row between"><h3>Substitute ${esc(cd.name)}</h3><button class="icon-btn" data-act="modal-close" aria-label="Close">${svg('x')}</button></div>
    <p class="muted small">Same category: ${esc(catName(cd.cat))}</p>${pickerHTML(pool, 'draft-sub-pick', `data-i="${d.i}"`)}`);
};
ACT['draft-sub-pick'] = d => {
  const dr = draft(), i = Number(d.i), nd = E.getDrill(d.id);
  if (!nd || !dr.blocks[i]) return;
  dr.blocks[i] = makeBlockFromDrill(nd);
  closeModal(); DB.save(); render();
};
// Half-court spots: id, label, zone (drives the three/mid/close bucket used in analytics).
const COURT_SPOTS = [
  { id: 'corner-l', label: 'Corner L', x: 28,  y: 200, zone: 'three' },
  { id: 'wing-l',   label: 'Wing L',   x: 52,  y: 140, zone: 'three' },
  { id: 'top',      label: 'Top',      x: 150, y: 130, zone: 'three' },
  { id: 'ft-line',  label: 'FT Line',  x: 150, y: 66,  zone: 'mid' },
  { id: 'deep-l',   label: 'Deep L',   x: 44,  y: 62,  zone: 'three' },
  { id: 'deep-r',   label: 'Deep R',   x: 256, y: 62,  zone: 'three' },
  { id: 'wing-r',   label: 'Wing R',   x: 248, y: 140, zone: 'three' },
  { id: 'corner-r', label: 'Corner R', x: 272, y: 200, zone: 'three' },
  { id: 'elbow-l',  label: 'Elbow L',  x: 88,  y: 92,  zone: 'mid' },
  { id: 'elbow-r',  label: 'Elbow R',  x: 212, y: 92,  zone: 'mid' },
  { id: 'block-l',  label: 'Block L',  x: 80,  y: 30,  zone: 'close' },
  { id: 'block-r',  label: 'Block R',  x: 220, y: 30,  zone: 'close' }
];
function courtSVG() {
  const spots = COURT_SPOTS.map(p => `
    <g class="court-spot" data-act="court-spot" data-spot="${p.id}" role="button" tabindex="0" aria-label="${p.label}">
      <circle cx="${p.x}" cy="${p.y}" r="15"></circle>
      <text x="${p.x}" y="${p.y + 30}" text-anchor="middle">${p.label}</text>
    </g>`).join('');
  return `<div class="court-wrap"><svg class="court" viewBox="0 0 300 260" role="img" aria-label="Half court. Tap a spot to add a shot.">
    <rect x="4" y="4" width="292" height="252" rx="6" class="court-line"></rect>
    <path d="M4 150 H296" class="court-line"></path>
    <path d="M34 4 V118 Q34 210 150 210 Q266 210 266 118 V4" class="court-line" fill="none"></path>
    <rect x="110" y="4" width="80" height="60" class="court-line" fill="none"></rect>
    <circle cx="150" cy="58" r="8" class="court-line" fill="none"></circle>
    <path d="M122 30 H178" class="court-line"></path>
    <path d="M28 200 V258 M272 200 V258" class="court-line"></path>
    ${spots}
  </svg></div>`;
}
// Court map coloured by make percentage. Spots with no attempts stay neutral.
function courtMapSVG(stats) {
  const spots = COURT_SPOTS.map(p => {
    const x = stats[p.id];
    const pct = x && x.attempts ? Math.round((x.makes / x.attempts) * 100) : null;
    const tone = pct == null ? '' : pct >= 50 ? 'hot' : pct >= 35 ? 'warm' : 'cold';
    return `<g class="court-spot ${tone}"><circle cx="${p.x}" cy="${p.y}" r="17"></circle>
      <text x="${p.x}" y="${p.y + 4}" text-anchor="middle" class="court-val">${x && x.attempts ? pct + '%' : '–'}</text>
      <text x="${p.x}" y="${p.y + 32}" text-anchor="middle">${esc(p.label)}${x && x.attempts ? ` ${x.makes}/${x.attempts}` : ''}</text></g>`;
  }).join('');
  return `<div class="court-wrap"><svg class="court" viewBox="0 0 300 260" role="img" aria-label="Court map of makes by spot">
    <rect x="4" y="4" width="292" height="252" rx="6" class="court-line"></rect>
    <path d="M4 150 H296" class="court-line"></path>
    <path d="M34 4 V118 Q34 210 150 210 Q266 210 266 118 V4" class="court-line" fill="none"></path>
    <rect x="110" y="4" width="80" height="60" class="court-line" fill="none"></rect>
    ${spots}
  </svg><p class="muted small">Green 50%+, gold 35–49%, red under 35%. Spots appear once you record attempts there.</p></div>`;
}
ACT['court-spot'] = d => {
  const sp = COURT_SPOTS.find(p => p.id === d.spot);
  if (!sp) return;
  openModal(`<h3>${esc(sp.label)} · ${sp.zone === 'three' ? 'Three' : sp.zone === 'mid' ? 'Mid-range' : 'Close'}</h3>
    <form data-form="court-add" class="form-grid">
      <input type="hidden" name="spot" value="${sp.id}">
      <label>Shot<select class="input" name="shot">${SHOT_TYPES.map(t => `<option value="${t.id}">${t.name}</option>`).join('')}</select></label>
      <label>Reps (attempts)<input class="input" type="number" name="reps" min="1" max="200" value="10"></label>
      <div class="btn-row"><button class="btn btn-gold" type="submit">Add to workout</button><button class="btn btn-ghost" type="button" data-act="modal-close">Cancel</button></div>
    </form>`);
};
FORM['court-add'] = f => {
  const sp = COURT_SPOTS.find(p => p.id === f.get('spot'));
  if (!sp) return;
  const shot = SHOT_TYPES.find(t => t.id === f.get('shot')) || SHOT_TYPES[0];
  const reps = clamp(Number(f.get('reps')) || 10, 1, 200);
  const id = 'court-' + sp.id + '-' + shot.id;
  const name = `Court: ${sp.label} · ${shot.name}`;
  const drill = { id, name, cat: 'shooting', diff: 3, equip: 'Ball, hoop', mode: 'makes', sets: 1, target: reps, rest: 30,
    partner: 'none', solo: '', shot: shot.id, zone: sp.zone, spot: sp.id, instr: `Shoot ${reps} ${shot.name.toLowerCase()} attempts from the ${sp.label.toLowerCase()} spot.`,
    purpose: 'Court spot drill you built.', cues: [], prog: [], transfer: '', source: 'court' };
  DB.s.customDrills = DB.s.customDrills.filter(x => x.id !== id).concat([{ ...drill, createdAt: new Date().toISOString() }]);
  draft().blocks.push({ uid: uid(), drillId: id, sets: 1, target: reps, rest: 30, mode: 'makes', level: 0, why: 'Built from the court.' });
  closeModal(); DB.save(); render();
  toast(`Added ${sp.label}, ${shot.name.toLowerCase()}, ${reps} attempts.`);
};
ACT['draft-add-open'] = () => {
  openModal(`<div class="row between"><h3>Add a drill</h3><button class="icon-btn" data-act="modal-close" aria-label="Close">${svg('x')}</button></div>
    ${pickerHTML(E.allDrills(), 'draft-add-pick')}`);
};
ACT['draft-add-pick'] = d => {
  const nd = E.getDrill(d.id);
  if (!nd) return;
  draft().blocks.push(makeBlockFromDrill(nd));
  closeModal(); DB.save(); render();
  toast(`Added ${nd.name}.`);
};
ACT['drill-add-draft'] = d => {
  const nd = E.getDrill(d.id);
  if (!nd) return;
  draft().blocks.push(makeBlockFromDrill(nd));
  DB.save(); toast(`Added ${nd.name} to your builder.`); go('train');
};
ACT['draft-clear'] = () => confirmThen('Clear all drills from the builder?', () => { draft().blocks = []; DB.save(); render(); });
ACT['draft-start'] = () => { const dr = draft(); startActive(dr.name || 'Custom workout', dr.blocks); };
ACT['draft-save'] = () => {
  const dr = draft();
  if (!dr.blocks.length) return;
  const name = dr.name.trim() || `Workout ${DB.s.workouts.length + 1}`;
  DB.s.workouts.push({ id: uid(), name, createdAt: new Date().toISOString(), blocks: JSON.parse(JSON.stringify(dr.blocks)) });
  DB.save(); toast(`Saved "${name}".`); render();
};
ACT['workout-load'] = d => {
  const w = DB.s.workouts.find(x => x.id === d.id);
  if (!w) return;
  DB.s.draft = { name: w.name, minutes: DB.s.settings.minutes, focus: 'all', blocks: w.blocks.map(b => ({ ...b, uid: uid() })) };
  DB.save(); toast(`Loaded "${w.name}".`); render();
};
ACT['workout-del'] = d => {
  const w = DB.s.workouts.find(x => x.id === d.id);
  if (!w) return;
  confirmThen(`Delete "${w.name}"?`, () => { DB.s.workouts = DB.s.workouts.filter(x => x.id !== d.id); DB.save(); render(); });
};
ACT['session-dup'] = d => {
  const s = DB.s.sessions.find(x => x.id === d.id);
  if (!s) return;
  DB.s.draft = {
    name: `${s.name} (copy)`, minutes: DB.s.settings.minutes, focus: 'all',
    blocks: s.blocks.map(b => ({ uid: uid(), drillId: b.drillId, sets: b.sets, target: b.target, rest: b.rest, mode: b.mode, level: b.level || 0, why: 'Duplicated from a previous session.' }))
  };
  DB.save(); toast('Session copied to the builder.'); render();
};

// Active workout
ACT['act-shot'] = d => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  b.shots.push(Number(d.make) ? 1 : 0);
  recalc(b);
  DB.save(); render();
};
ACT['act-undo'] = () => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b || !b.shots.length) return;
  b.shots.pop(); recalc(b);
  DB.save(); render();
};
ACT['act-rep'] = d => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  b.reps = Math.max(0, b.reps + Number(d.d));
  DB.save(); render();
};
ACT['act-set-done'] = () => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  b.setsDone += 1;
  if (b.setsDone >= b.sets) { b.status = 'done'; a.timer = null; toast(`${b.name} complete.`); }
  else a.timer = { kind: 'rest', end: Date.now() + b.rest * 1000 };
  DB.save(); render();
};
ACT['act-set-timer'] = () => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  a.timer = { kind: 'set', end: Date.now() + b.target * 1000 };
  DB.save(); render();
};
ACT['act-timer-clear'] = () => { if (DB.s.active) { DB.s.active.timer = null; DB.save(); render(); } };
ACT['act-skip'] = () => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  b.status = 'skipped'; a.timer = null; DB.save(); render();
};
ACT['act-done-early'] = () => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  b.status = 'done'; a.timer = null; DB.save(); render();
};
ACT['act-sub'] = () => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  const pool = E.allDrills().filter(x => x.cat === b.cat && x.id !== b.drillId);
  openModal(`<div class="row between"><h3>Substitute ${esc(b.name)}</h3><button class="icon-btn" data-act="modal-close" aria-label="Close">${svg('x')}</button></div>
    <p class="muted small">Same category. Progress is kept only if the scoring mode matches.</p>${pickerHTML(pool, 'act-sub-pick')}`);
};
ACT['act-sub-pick'] = d => {
  const a = DB.s.active, b = a && currentBlock(a);
  const nd = E.getDrill(d.id);
  if (!b || !nd) return;
  const sameMode = nd.mode === b.mode;
  Object.assign(b, {
    drillId: nd.id, name: nd.name, cat: nd.cat, shot: nd.shot || null, zone: nd.zone || null,
    mode: nd.mode, target: E.scaledTarget(nd), rest: nd.rest, instr: nd.instr || '', purpose: nd.purpose || '',
    cues: nd.cues || [], prog: nd.prog || [], transfer: nd.transfer || '', equip: nd.equip || '',
    solo: nd.solo || '', partner: nd.partner || 'none', level: E.levelFor(nd.id)
  });
  if (!sameMode) { b.shots = []; b.reps = 0; recalc(b); }
  closeModal(); DB.save(); render();
};
ACT['act-edit'] = () => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  openModal(`<div class="row between"><h3>Edit ${esc(b.name)}</h3><button class="icon-btn" data-act="modal-close" aria-label="Close">${svg('x')}</button></div>
    <form class="form-grid tight" data-form="act-edit-form">
      <label>Spots<input class="input" type="number" min="1" name="sets" value="${b.sets}"></label>
      <label>${unitLabel(b.mode)} / spot<input class="input" type="number" min="1" name="target" value="${b.target}"></label>
      <label>Rest (sec)<input class="input" type="number" min="0" name="rest" value="${b.rest}"></label>
      <div class="btn-row span-2"><button class="btn btn-gold" type="submit">Apply</button></div>
    </form>`);
};
ACT['act-discard'] = () => confirmThen('Discard this workout? Nothing will be logged.', () => { DB.s.active = null; DB.save(); go('home'); });
ACT['modal-close'] = () => closeModal();

// Completion
ACT['drill-delete'] = d => {
  const c = DB.s.customDrills.find(x => x.id === d.id);
  if (!c) return;
  confirmThen(`Delete "${c.name}"? Past sessions keep their record.`, () => { DB.s.customDrills = DB.s.customDrills.filter(x => x.id !== d.id); DB.save(); go('library'); });
};
ACT['drill-reset'] = d => confirmThen('Restore the original built-in version of this drill?', () => { delete DB.s.drillEdits[d.id]; DB.save(); render(); });

// Knowledge
ACT['kn-edit'] = d => {
  const k = DB.s.knowledge.find(x => x.id === d.id);
  if (!k) return;
  openModal(`<div class="row between"><h3>Edit knowledge</h3><button class="icon-btn" data-act="modal-close" aria-label="Close">${svg('x')}</button></div>
    <form class="form-grid tight" data-form="kn-form">
      <input type="hidden" name="id" value="${k.id}">
      <label class="span-2">Title<input class="input" name="title" value="${esc(k.title)}" required></label>
      <label>Category<select class="input" name="category">${KNOWLEDGE_CATEGORIES.map(c => `<option value="${c.id}" ${c.id === k.category ? 'selected' : ''}>${c.name}</option>`).join('')}</select></label>
      <label class="span-2">Summary<textarea class="input" name="summary" rows="4">${esc(k.summary)}</textarea></label>
      <label class="span-2">Takeaways (one per line)<textarea class="input" name="takeaways" rows="4">${esc((k.takeaways || []).join('\n'))}</textarea></label>
      <div class="btn-row span-2"><button class="btn btn-gold" type="submit">Save</button></div>
    </form>`);
};
ACT['kn-delete'] = d => {
  const k = DB.s.knowledge.find(x => x.id === d.id);
  if (!k) return;
  confirmThen(`Delete "${k.title}" from the knowledge library?`, () => { DB.s.knowledge = DB.s.knowledge.filter(x => x.id !== d.id); DB.save(); render(); });
};

// Video Lab
ACT['vid-copy-prompt'] = (d, el) => {
  const fd = new FormData(el.closest('form'));
  const prompt = buildAnalysisPrompt(fd.get('url') || '', fd.get('transcript') || '', fd.get('notes') || '');
  navigator.clipboard?.writeText(prompt).then(
    () => toast('Analysis prompt copied. Paste it into a Claude conversation.'),
    () => openModal(`<h3>Copy this prompt</h3><textarea class="input mono" rows="12" readonly>${esc(prompt)}</textarea>`)
  );
};
ACT['vid-new-drill'] = d => {
  const rec = DB.s.videos.find(v => v.id === d.id);
  DB.s.drillDraft = { sourceUrl: rec ? rec.url : '', sourceTitle: rec ? rec.title : '', cat: 'basketball_iq', diff: 3, mode: 'reps', sets: 3, target: 8, rest: 45, partner: 'none' };
  DB.save();
  go('library-new');
};
ACT['vid-discard'] = d => {
  const r = DB.s.videos.find(v => v.id === d.id);
  if (r) { r.status = 'discarded'; DB.save(); toast('Source discarded. Its record stays for reference.'); render(); }
};
ACT['vid-delete'] = d => confirmThen('Delete this source record?', () => { DB.s.videos = DB.s.videos.filter(v => v.id !== d.id); DB.save(); go('video'); });

function buildAnalysisPrompt(url, transcript, notes) {
  return `You are analyzing a basketball source for a personal guard-development app. Use ONLY the text below. Do not invent drills, sets, reps, times or coaching points. If the source does not state something, say so in "limitations" and leave the field null.

Return ONLY valid JSON, no commentary, in this shape:
{
  "title": string,
  "summary": string,
  "takeaways": [string],
  "drills": [{ "name": string, "sets": number|null, "reps": number|null, "duration_seconds": number|null, "equipment": string|null, "difficulty_1_to_5": number|null, "cues": [string], "progressions": [string], "skill_category": "shooting"|"ball_handling"|"finishing"|"pick_roll"|"basketball_iq"|"off_ball"|"defense"|"athletic", "instructions": string }],
  "concepts": [{ "title": string, "text": string, "category": "shooting"|"shot_creation"|"ball_handling"|"finishing"|"pick_roll"|"off_ball"|"basketball_iq"|"defense"|"athletic"|"training_philosophy"|"general" }],
  "confidence": "low"|"medium"|"high",
  "limitations": [string]
}

Source URL: ${url || 'none'}
Notes from the user: ${notes || 'none'}

Source text:
<<<
${transcript || '(no transcript supplied)'}
>>>`;
}

function createVideoRecord({ url, title, transcript, notes }) {
  const text = [transcript, notes].filter(Boolean).join('\n');
  const platform = E.detectPlatform(url);
  const rec = {
    id: uid(), createdAt: new Date().toISOString(), url: url || '',
    title: title || (url ? `${platform} source` : 'Pasted source'), platform,
    transcript: transcript || '', notes: notes || '', status: 'pending', analysis: null
  };
  if (!text.trim()) {
    rec.status = 'needs-input';
  } else {
    rec.analysis = E.analyzeText(text);
    if (['YouTube', 'Instagram', 'TikTok'].includes(platform) && !transcript) {
      rec.analysis.limitations.unshift(`${platform} video was not accessed. Analysis uses only the notes you supplied.`);
    }
  }
  DB.s.videos.push(rec);
  DB.save();
  return rec;
}

function cleanSubtitles(raw) {
  const out = [];
  raw.replace(/\r/g, '').split('\n').forEach(line => {
    const t = line.replace(/<[^>]+>/g, '').trim();
    if (!t || /^WEBVTT/i.test(t) || /-->/.test(t) || /^\d+$/.test(t) || /^(NOTE|STYLE|Kind:|Language:)/i.test(t)) return;
    if (out[out.length - 1] !== t) out.push(t);   // drop consecutive duplicates from auto-captions
  });
  return out.join(' ');
}

CHG['vid-file'] = (d, el) => {
  const file = el.files && el.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    const field = el.closest('form').querySelector('[name=transcript]');
    if (field) field.value = cleanSubtitles(String(reader.result));
    toast('Subtitle file loaded into the transcript box.');
  };
  reader.readAsText(file);
};

FORM['video-form'] = f => {
  const transcript = (f.get('transcript') || '').trim();
  const notes = (f.get('notes') || '').trim();
  const url = (f.get('url') || '').trim();
  const rec = createVideoRecord({ url, title: (f.get('title') || '').trim(), transcript, notes });
  toast(rec.status === 'needs-input' ? 'No text supplied. Add a transcript to analyze.' : 'Analysis ready for review.');
  go('video/' + rec.id);
};
FORM['video-json'] = f => {
  let obj;
  try { obj = JSON.parse(f.get('json') || ''); }
  catch (e) { return toast('That is not valid JSON. Paste the full object Claude returned.'); }
  const rec = {
    id: uid(), createdAt: new Date().toISOString(), url: (f.get('url') || '').trim(),
    title: obj.title || 'Imported analysis', platform: E.detectPlatform(f.get('url')),
    transcript: '', notes: '', status: 'pending',
    analysis: {
      method: 'imported', summary: obj.summary || '', takeaways: obj.takeaways || [],
      drills: (obj.drills || []).map(d => ({
        name: d.name || 'Unnamed drill', cat: d.skill_category || 'basketball_iq',
        sets: d.sets ?? null, reps: d.reps ?? null, seconds: d.duration_seconds ?? null,
        equip: d.equipment || null, diff: d.difficulty_1_to_5 ?? null,
        cues: d.cues || [], prog: d.progressions || [], instr: d.instructions || '',
        origin: 'interpreted', existing: hasDrillNamed(d.name)
      })).map(d => ({ ...d, missing: missingOf(d) })),
      concepts: (obj.concepts || []).map(c => ({ title: c.title || 'Concept', text: c.text || '', category: c.category || 'general', origin: 'interpreted' })),
      confidence: ['low', 'medium', 'high'].includes(obj.confidence) ? obj.confidence : 'low',
      limitations: [...(obj.limitations || []), 'Imported analysis: items are AI interpretation. Check them against the source before saving.'],
      wordCount: 0
    }
  };
  DB.s.videos.push(rec); DB.save();
  toast('Imported for review.');
  go('video/' + rec.id);
};
function hasDrillNamed(name) { return !!name && E.allDrills().some(x => x.name.toLowerCase() === String(name).toLowerCase()); }
function missingOf(d) {
  const m = [];
  if (d.sets == null) m.push('sets');
  if (d.reps == null && d.seconds == null) m.push('reps or duration');
  if (!d.equip) m.push('equipment');
  if (d.diff == null) m.push('difficulty');
  if (!d.cues.length) m.push('cues');
  if (!d.prog.length) m.push('progressions');
  return m;
}
FORM['video-add-text'] = f => {
  const rec = DB.s.videos.find(v => v.id === f.get('id'));
  if (!rec) return;
  rec.transcript = (f.get('transcript') || '').trim();
  rec.notes = (f.get('notes') || '').trim();
  const text = [rec.transcript, rec.notes].filter(Boolean).join('\n');
  if (!text) return toast('Add a transcript or notes first.');
  rec.analysis = E.analyzeText(text);
  rec.status = 'pending';
  if (['YouTube', 'Instagram', 'TikTok'].includes(rec.platform) && !rec.transcript) rec.analysis.limitations.unshift(`${rec.platform} video was not accessed. Analysis uses only the notes you supplied.`);
  DB.save(); render();
};

FORM['video-approve'] = f => {
  const rec = DB.s.videos.find(v => v.id === f.get('id'));
  if (!rec || !rec.analysis) return;
  const a = rec.analysis;
  const keptConcepts = [];
  a.concepts.forEach((c, i) => {
    if (f.get(`kc_${i}`) !== 'on') return;
    keptConcepts.push({ title: (f.get(`kct_${i}`) || c.title).trim(), text: (f.get(`kcx_${i}`) || c.text).trim(), category: f.get(`kcc_${i}`) || 'general', origin: c.origin });
  });
  const summary = (f.get('summary') || '').trim();
  const takeaways = linesOf(f.get('takeaways'));
  const savedNames = [];
  const skipped = [];
  let added = 0;
  a.drills.forEach((d, i) => {
    if (d.existing || f.get(`kd_${i}`) !== 'on') return;
    const name = (f.get(`dn_${i}`) || d.name).trim();
    if (!name) return;
    if (E.allDrills().some(x => x.name.toLowerCase() === name.toLowerCase())) { skipped.push(name); return; }
    const sec = Number(f.get(`dsec_${i}`)) || null, reps = Number(f.get(`dr_${i}`)) || null;
    if (!sec && !reps) { skipped.push(`${name} (no reps or duration stated)`); return; }
    const sets = Number(f.get(`ds_${i}`)) || null;
    const diff = clamp(Number(f.get(`dd_${i}`)) || 3, 1, 5);
    const missing = [];
    if (!sets) missing.push('sets');
    if (!f.get(`dd_${i}`)) missing.push('difficulty');
    if (!f.get(`de_${i}`)) missing.push('equipment');
    DB.s.customDrills.push({
      id: uid(), name, cat: f.get(`dc_${i}`) || 'basketball_iq', diff,
      equip: (f.get(`de_${i}`) || '').trim(), mode: sec ? 'time' : 'reps',
      sets: sets || 1, target: sec || reps, rest: 45, partner: 'none', solo: '', shot: null, zone: null,
      instr: (f.get(`di_${i}`) || '').trim(), purpose: `From a Video Lab source${missing.length ? `. Not stated and defaulted or left blank: ${missing.join(', ')}. Review before use.` : '.'}`,
      cues: linesOf(f.get(`dcu_${i}`)), prog: [], transfer: '',
      source: 'video', sourceUrl: rec.url, sourceTitle: rec.title, createdAt: new Date().toISOString()
    });
    savedNames.push(name); added++;
  });
  let knowledgeSaved = false;
  if (summary || keptConcepts.length) {
    DB.s.knowledge.push({
      id: uid(), createdAt: new Date().toISOString(), title: (f.get('title') || rec.title).trim(),
      category: keptConcepts[0] ? keptConcepts[0].category : 'general',
      summary, takeaways, concepts: keptConcepts, drillNames: savedNames,
      sourceUrl: rec.url, platform: rec.platform, confidence: a.confidence, videoId: rec.id, method: a.method
    });
    knowledgeSaved = true;
  }
  rec.status = 'saved';
  rec.title = (f.get('title') || rec.title).trim();
  DB.save();
  const parts = [knowledgeSaved ? 'knowledge item saved' : null, added ? `${added} drill${added > 1 ? 's' : ''} added` : null].filter(Boolean);
  toast(parts.length ? parts.join(', ') + '.' : 'Nothing selected to save.');
  if (skipped.length) setTimeout(() => toast(`Skipped: ${skipped.join(', ')}`), 2600);
  go(knowledgeSaved ? 'video/knowledge' : 'video');
};

FORM['kn-form'] = f => {
  const k = DB.s.knowledge.find(x => x.id === f.get('id'));
  if (!k) return;
  const title = (f.get('title') || '').trim();
  if (!title) return toast('Title is required.');
  Object.assign(k, { title, category: f.get('category'), summary: (f.get('summary') || '').trim(), takeaways: linesOf(f.get('takeaways')) });
  DB.save(); closeModal(); toast('Knowledge updated.'); render();
};

// Drill library
FORM['drill-form'] = f => {
  const name = (f.get('name') || '').trim();
  if (!name) return toast('Name is required.');
  const id = f.get('id') || '';
  if (E.allDrills().some(x => x.id !== id && x.name.toLowerCase() === name.toLowerCase())) return toast('A drill with that name already exists.');
  const data = {
    name, cat: f.get('cat'), diff: clamp(Number(f.get('diff')) || 3, 1, 5), mode: f.get('mode'),
    sets: clamp(Number(f.get('sets')) || 1, 1, 20), target: clamp(Number(f.get('target')) || 1, 1, 999),
    rest: clamp(Number(f.get('rest')) || 0, 0, 600), partner: f.get('partner'), solo: (f.get('solo') || '').trim(),
    shot: f.get('shot') || null, zone: f.get('zone') || null, equip: (f.get('equip') || '').trim(),
    instr: (f.get('instr') || '').trim(), purpose: (f.get('purpose') || '').trim(),
    cues: linesOf(f.get('cues')), prog: linesOf(f.get('prog')), transfer: (f.get('transfer') || '').trim()
  };
  const srcUrl = (f.get('sourceUrl') || '').trim();
  if (srcUrl) Object.assign(data, { sourceUrl: srcUrl, sourceTitle: (f.get('sourceTitle') || '').trim() });
  let targetId = id;
  if (!id) DB.s.drillDraft = null;
  if (id && E.getDrill(id) && E.getDrill(id).builtIn) DB.s.drillEdits[id] = data;
  else if (id) { const c = DB.s.customDrills.find(x => x.id === id); if (c) Object.assign(c, data); }
  else { targetId = uid(); DB.s.customDrills.push({ ...data, id: targetId, source: srcUrl ? 'video' : 'custom', createdAt: new Date().toISOString() }); }
  DB.save();
  toast('Drill saved.');
  go('library/drill/' + targetId);
};

// Active workout edit form
FORM['act-edit-form'] = f => {
  const a = DB.s.active, b = a && currentBlock(a);
  if (!b) return;
  b.sets = clamp(Number(f.get('sets')) || b.sets, Math.max(1, b.setsDone), 20);
  b.target = clamp(Number(f.get('target')) || b.target, 1, 999);
  b.rest = clamp(Number(f.get('rest')) || 0, 0, 600);
  if (b.setsDone >= b.sets) b.status = 'done';
  DB.save(); closeModal(); render();
};

// Completion
FORM['session-form'] = f => {
  const a = DB.s.active;
  if (!a) return;
  const easyIds = [], hardIds = [];
  const blocks = a.blocks.map((b, i) => {
    const setsDone = clamp(Number(f.get(`sets_${i}`)) || 0, 0, b.sets);
    let attempts = b.mode === 'makes' ? clamp(Number(f.get(`attempts_${i}`)) || 0, 0, 9999) : 0;
    let makes = b.mode === 'makes' ? clamp(Number(f.get(`makes_${i}`)) || 0, 0, attempts) : 0;
    const reps = b.mode === 'reps' ? clamp(Number(f.get(`reps_${i}`)) || 0, 0, 99999) : 0;
    const skipped = b.status === 'skipped';
    const easy = f.get(`easy_${i}`) === 'on', hard = f.get(`hard_${i}`) === 'on';
    if (easy) easyIds.push(b.drillId);
    if (hard) hardIds.push(b.drillId);
    return {
      drillId: b.drillId, name: b.name, cat: b.cat, shot: b.shot, zone: b.zone, mode: b.mode,
      sets: b.sets, target: b.target, rest: b.rest, level: b.level || 0,
      setsDone: skipped ? 0 : setsDone, makes, attempts, reps, skipped,
      minutes: skipped ? 0 : Math.round(setsDone * (E.setSec(b.mode, b.target) + b.rest)) / 60,
      easy, hard
    };
  });
  const minutes = Math.round(blocks.reduce((s, b) => s + b.minutes, 0) * 10) / 10;
  const sessionId = uid();
  DB.s.sessions.push({
    id: sessionId, date: new Date().toISOString(), name: a.name, startedAt: a.startedAt,
    elapsedMin: Math.round((Date.now() - a.startedAt) / 60000), minutes,
    blocks, difficulty: Number(f.get('difficulty')) || 3, rating: Number(f.get('rating')) || 3,
    notes: (f.get('notes') || '').trim(), easy: easyIds, hard: hardIds
  });
  blocks.forEach(b => {
    if (b.easy) E.adjustLevel(b.drillId, 1);
    if (b.hard) E.adjustLevel(b.drillId, -1);
  });
  DB.s.active = null;
  DB.s.todayPlan = null;
  DB.s.lastSessionId = sessionId;
  DB.save();
  toast('Session saved. Future sessions adapt to it.');
  go('train-summary');
};

// Profile, goals, milestones, schedule
FORM['profile-form'] = f => {
  const p = DB.s.profile;
  ['name', 'position', 'height', 'team', 'season', 'strengths', 'weaknesses'].forEach(k => { p[k] = (f.get(k) || '').trim(); });
  DB.s.todayPlan = null;
  DB.save(); toast('Profile saved.'); render();
};
FORM['goal-form'] = f => {
  const title = (f.get('title') || '').trim();
  const target = Number(f.get('target'));
  if (!title) return toast('Give the goal a title.');
  if (!Number.isFinite(target) || target <= 0) return toast('Enter a target above zero.');
  const metric = f.get('metric');
  DB.s.goals.push({
    id: uid(), title, cat: f.get('cat') || 'shooting', metric,
    shot: metric === 'shot_pct' ? (f.get('shot') || null) : null,
    target, current: metric === 'manual' ? (Number(f.get('current')) || 0) : null,
    unit: metric === 'shot_pct' ? '%' : (f.get('unit') || ''), done: false, createdAt: new Date().toISOString()
  });
  DB.save(); toast('Goal added.'); render();
};
ACT['goal-toggle'] = d => { const g = DB.s.goals.find(x => x.id === d.id); if (g) { g.done = !g.done; DB.save(); render(); } };
ACT['goal-del'] = d => confirmThen('Delete this goal?', () => { DB.s.goals = DB.s.goals.filter(x => x.id !== d.id); DB.save(); render(); });
FORM['ms-form'] = f => {
  const title = (f.get('title') || '').trim();
  if (!title) return;
  DB.s.milestones.push({ id: uid(), title, due: f.get('due') || '', done: false });
  DB.save(); render();
};
CHG['ms-toggle'] = d => { const m = DB.s.milestones.find(x => x.id === d.id); if (m) { m.done = !m.done; DB.save(); render(); } };
ACT['ms-del'] = d => { DB.s.milestones = DB.s.milestones.filter(x => x.id !== d.id); DB.save(); render(); };
FORM['sch-form'] = f => {
  if (!f.get('date')) return toast('Pick a date.');
  DB.s.schedule.push({ id: uid(), date: f.get('date'), type: f.get('type'), note: (f.get('note') || '').trim() });
  DB.s.todayPlan = null;
  DB.save(); toast('Added to schedule.'); render();
};
ACT['sch-del'] = d => { DB.s.schedule = DB.s.schedule.filter(x => x.id !== d.id); DB.s.todayPlan = null; DB.save(); render(); };
ACT['prio-move'] = d => {
  const arr = DB.s.profile.priorities, i = arr.indexOf(d.id), j = i + Number(d.dir);
  if (i < 0 || j < 0 || j >= arr.length) return;
  [arr[i], arr[j]] = [arr[j], arr[i]];
  DB.s.todayPlan = null;
  DB.save(); render();
};

// Data
ACT['export'] = () => {
  // Downloads are blocked in the artifact sandbox, so the backup is shown as text to copy.
  openModal(`<div class="row between"><h3>Backup</h3><button class="icon-btn" data-act="modal-close" aria-label="Close">${svg('x')}</button></div>
    <p class="muted small">Copy this text into a note or file. Import it later on any device.</p>
    <textarea id="backupText" class="input mono" rows="10" readonly>${esc(DB.exportJSON())}</textarea>
    <div class="btn-row"><button class="btn btn-gold" data-act="copy-backup">Copy backup</button></div>`);
};
ACT['copy-backup'] = () => {
  const t = document.getElementById('backupText');
  t.select();
  navigator.clipboard?.writeText(t.value).then(() => toast('Backup copied.'), () => toast('Select the text and copy it manually.'));
};
CHG['import-file'] = async (d, el) => {
  const file = el.files && el.files[0];
  if (!file) return;
  try {
    DB.importJSON(await file.text());
    toast('Backup imported.');
    render();
  } catch (e) { toast(e.message || 'Import failed.'); }
};
ACT['reset'] = () => confirmThen('Erase ALL BDC data on this device? Export a backup first if you want to keep it.', () => { DB.reset(); toast('All data erased.'); go('home'); });

/* ---------- Generic handlers ---------- */
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (!fn) return;
  e.preventDefault();
  fn(el.dataset, el, e);
});
document.addEventListener('change', e => {
  const el = e.target.closest('[data-chg]');
  if (!el) return;
  const fn = CHG[el.dataset.chg];
  if (fn) fn(el.dataset, el, e);
  else if (el.dataset.chg === 'draft-name') { draft().name = el.value; DB.save(); }
  else if (el.dataset.chg === 'draft-meta') {
    const dr = draft();
    if (el.dataset.f === 'minutes') dr.minutes = Number(el.value);
    if (el.dataset.f === 'focus') dr.focus = el.value;
    DB.save(); render();
  } else if (el.dataset.chg === 'draft-field') {
    const b = draft().blocks[Number(el.dataset.i)];
    if (!b) return;
    const v = Number(el.value);
    if (el.dataset.f === 'target') b.target = clamp(v || 1, 1, 999);
    if (el.dataset.f === 'rest') b.rest = clamp(v || 0, 0, 600);
    DB.save(); render();
  }
});
document.addEventListener('submit', e => {
  const form = e.target.closest('[data-form]');
  if (!form) return;
  e.preventDefault();
  const fn = FORM[form.dataset.form];
  if (fn) fn(new FormData(form), form);
});
document.addEventListener('input', e => {
  const el = e.target;
  if (!el.dataset || !el.dataset.filter) return;
  const q = el.value.trim().toLowerCase();
  document.querySelectorAll(`${el.dataset.scope} .filterable`).forEach(item => {
    item.classList.toggle('hidden', !!q && !(item.dataset.q || '').includes(q));
  });
});
// Clicking the dimmed backdrop closes the modal
document.addEventListener('click', e => {
  if (e.target.classList && e.target.classList.contains('modal-back')) closeModal();
});

// Live countdown for set and rest timers. Only the number is updated, so input focus is kept.
setInterval(() => {
  const el = document.getElementById('countdown');
  const a = DB.s.active;
  if (!el || !a || !a.timer) return;
  const left = Math.max(0, Math.ceil((a.timer.end - Date.now()) / 1000));
  el.textContent = fmtSec(left);
  if (left === 0) {
    const kind = a.timer.kind;
    a.timer = null; DB.save();
    toast(kind === 'rest' ? 'Rest over. Next spot.' : 'Spot time up.');
    render();
  }
}, 250);

window.addEventListener('hashchange', render);
window.addEventListener('DOMContentLoaded', render);
if (document.readyState !== 'loading') render();
