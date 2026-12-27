(() => {
  'use strict';

  const TOKEN_KEY = 'schoolos.token';
  const state = { classes: [], categories: [], filters: { classId: '', status: '', q: '', sort: 'due', view: 'list' } };
  const $ = (sel, root = document) => root.querySelector(sel);
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const view = () => $('#view');

  // ---------- API ----------
  async function api(method, path, body, opts = {}) {
    const headers = {};
    const tok = localStorage.getItem(TOKEN_KEY);
    if (tok) headers.authorization = `Bearer ${tok}`;
    let payload;
    if (opts.raw) {
      headers['content-type'] = opts.contentType || 'application/octet-stream';
      payload = opts.raw;
    } else if (body !== undefined) {
      headers['content-type'] = 'application/json';
      payload = JSON.stringify(body);
    }
    const res = await fetch(path, { method, headers, body: payload });
    if (res.status === 401) {
      const t = window.prompt('School OS access token:');
      if (!t) throw new Error('An access token is required.');
      localStorage.setItem(TOKEN_KEY, t.trim());
      return api(method, path, body, opts);
    }
    const isJson = (res.headers.get('content-type') || '').includes('application/json');
    const data = isJson ? await res.json() : null;
    if (!res.ok) {
      const err = new Error((data && data.error) || `Request failed (${res.status})`);
      err.fields = data && data.fields;
      throw err;
    }
    return data;
  }

  // ---------- Formatting ----------
  const fmtDate = (ds) => (ds ? new Date(`${ds}T12:00:00`).toLocaleDateString(undefined, { weekday: 'short', month: 'short', day: 'numeric' }) : '—');
  const fmtDateTime = (iso) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'never');
  const pct = (n) => (n == null ? '—' : `${Number(n).toFixed(1)}%`);
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  const statusLabel = { notStarted: 'Not started', inProgress: 'In progress', completed: 'Completed', submitted: 'Submitted', overdue: 'Overdue' };
  const statusTone = { notStarted: '', inProgress: 'info', completed: 'good', submitted: 'good', overdue: 'bad' };

  function dueText(a) {
    if (a.dueDate == null) return 'No due date';
    const d = a.daysUntil;
    if (d < 0) return `Overdue ${plural(-d, 'day')}`;
    if (d === 0) return 'Due today';
    if (d === 1) return 'Due tomorrow';
    return `Due ${fmtDate(a.dueDate)}`;
  }

  function gradeBadge(g) {
    if (g.basis === 'no-data') return '<span class="chip">No data</span>';
    if (g.basis === 'unweighted') return '<span class="chip warn">Unweighted</span>';
    if (g.estimate) return `<span class="chip warn">Estimate · ${pct(g.weightCoverage)} of weight graded</span>`;
    return '<span class="chip good">Actual</span>';
  }

  function toast(msg, kind = 'ok') {
    const t = $('#toast');
    t.textContent = msg;
    t.className = `toast ${kind === 'error' ? 'error' : ''}`;
    t.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { t.hidden = true; }, 3800);
  }

  async function loadClasses() {
    state.classes = await api('GET', '/api/classes');
    state.categories = await api('GET', '/api/categories');
  }

  // ---------- Modal forms ----------
  function fieldHtml(f) {
    const req = f.required ? 'required' : '';
    if (f.type === 'select') {
      const opts = f.options.map((o) => `<option value="${esc(o.value)}" ${String(o.value) === String(f.value ?? '') ? 'selected' : ''}>${esc(o.label)}</option>`).join('');
      return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}<select name="${f.name}" ${req}>${opts}</select></label>`;
    }
    if (f.type === 'textarea') {
      return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}<textarea name="${f.name}">${esc(f.value ?? '')}</textarea></label>`;
    }
    return `<label class="${f.full ? 'full' : ''}">${esc(f.label)}<input name="${f.name}" type="${f.type || 'text'}" value="${esc(f.value ?? '')}" ${f.step ? `step="${f.step}"` : ''} ${f.min != null ? `min="${f.min}"` : ''} ${f.max != null ? `max="${f.max}"` : ''} ${req}></label>`;
  }

  // onSubmit returns an optional message to show inside the form.
  function openForm({ title, fields, submitLabel = 'Save', onSubmit, note }) {
    const dlg = $('#modal');
    dlg.innerHTML = `
      <form class="form" id="mform" novalidate>
        <h2>${esc(title)}</h2>
        ${note ? `<p class="muted small" style="margin:0">${esc(note)}</p>` : ''}
        <div class="formgrid">${fields.map(fieldHtml).join('')}</div>
        <p class="err" id="ferr"></p>
        <div class="row end">
          <button type="button" class="btn ghost" data-close>Close</button>
          <button class="btn" type="submit">${esc(submitLabel)}</button>
        </div>
      </form>`;
    dlg.showModal();
    $('#mform').addEventListener('submit', async (e) => {
      e.preventDefault();
      const data = {};
      for (const f of fields) {
        const el = dlg.querySelector(`[name="${f.name}"]`);
        data[f.name] = el ? el.value : '';
      }
      const err = $('#ferr');
      err.textContent = '';
      try {
        const msg = await onSubmit(data);
        if (msg) {
          err.style.color = 'var(--good)';
          err.textContent = msg;
        } else {
          dlg.close();
        }
      } catch (ex) {
        err.style.color = '';
        const fieldNames = ex.fields ? Object.keys(ex.fields) : [];
        err.textContent = ex.message + (fieldNames.length ? '' : '');
      }
    });
  }

  // ---------- Shared components ----------
  const stat = (label, value, tone = '') => `<div class="stat ${tone}"><div class="v">${value}</div><div class="l">${esc(label)}</div></div>`;
  const empty = (msg) => `<p class="muted" style="margin:6px 0">${esc(msg)}</p>`;

  function prioItem(p) {
    return `<div class="item">
      <div class="row" style="justify-content:space-between;align-items:flex-start">
        <div><div class="t">${esc(p.title)}</div><div class="meta">${esc(p.className)} · ${esc(dueText(p))}${p.estimatedMinutes ? ` · ~${p.estimatedMinutes} min` : ''}</div></div>
        <div class="score"><div><div class="n lvl-${p.level}">${p.score}</div><div class="faint small">${esc(p.level)} priority</div></div></div>
      </div>
      <div class="scorebar ${esc(p.level)}"><i style="width:${p.score}%"></i></div>
      <ul class="reasons">${p.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>
    </div>`;
  }

  function alertItem(a) {
    return `<div class="alert ${esc(a.severity)}"><span class="chip ${a.severity === 'critical' ? 'bad' : a.severity === 'warning' ? 'warn' : 'info'}">${esc(a.severity)}</span> ${esc(a.message)}</div>`;
  }

  function assignmentActions(a) {
    const btn = (status, label) => `<button class="btn ghost sm" data-action="status" data-id="${a.id}" data-status="${status}">${label}</button>`;
    let html = '';
    if (a.status === 'notStarted' || a.effectiveStatus === 'overdue') html += btn('inProgress', 'Start');
    if (a.status === 'notStarted' || a.status === 'inProgress' || a.effectiveStatus === 'overdue') html += btn('completed', 'Complete');
    if (a.status === 'completed' || a.status === 'submitted') html += btn('notStarted', 'Reopen');
    html += `<button class="btn ghost sm" data-action="edit-assignment" data-id="${a.id}">Edit</button>`;
    html += `<button class="btn danger sm" data-action="delete-assignment" data-id="${a.id}">Delete</button>`;
    return `<div class="acts">${html}</div>`;
  }

  function assignmentRow(a, prio) {
    const st = a.effectiveStatus;
    return `<tr>
      <td><div style="font-weight:600">${esc(a.title)}</div><div class="meta muted small">${esc(a.className)}${a.description ? ` · ${esc(a.description.slice(0, 80))}` : ''}</div></td>
      <td>${esc(dueText(a))}<div class="muted small">${a.dueDate ? esc(fmtDate(a.dueDate)) : ''}</div></td>
      <td><span class="chip ${statusTone[st] || ''}">${esc(statusLabel[st] || st)}</span></td>
      <td>${prio ? `<span class="lvl-${prio.level}">${esc(prio.level)} · ${prio.score}</span>` : '<span class="muted">—</span>'}</td>
      <td>${a.estimatedMinutes != null ? `${a.estimatedMinutes} min` : '<span class="muted">unset</span>'}</td>
      <td>${assignmentActions(a)}</td>
    </tr>`;
  }

  // ---------- Pages ----------
  async function renderCommand() {
    const d = await api('GET', '/api/dashboard');
    const classCards = d.classes.length
      ? d.classes
          .map((c) => `<div class="item"><div class="row" style="justify-content:space-between"><div><div class="t">${esc(c.name)}</div><div class="meta">${c.targetGrade != null ? `Target ${c.targetGrade}%` : 'No target set'}</div></div><div style="text-align:right"><div style="font-size:20px;font-weight:650">${pct(c.grade.current)}</div>${gradeBadge(c.grade)}</div></div></div>`)
          .join('')
      : empty('No classes yet. Add your classes on the Classes page.');
    view().innerHTML = `
      <header class="page-head">
        <div><h1>Academic Command Center</h1><p class="muted small" style="margin:4px 0 0">${esc(d.today)} · New York time · updated ${fmtDateTime(d.generatedAt)}</p></div>
        <div class="row"><button class="btn" data-action="new-assignment">+ Assignment</button><button class="btn ghost" data-action="new-grade">+ Grade</button><button class="btn ghost" data-action="new-assessment">+ Test / project</button></div>
      </header>
      <section class="stats">
        ${stat('Open assignments', d.counts.open)}
        ${stat('Overdue', d.counts.overdue, d.counts.overdue ? 'bad' : '')}
        ${stat('Due today', d.counts.dueToday, d.counts.dueToday ? 'warn' : '')}
        ${stat('Due in 7 days', d.counts.dueNext7)}
      </section>
      <section class="grid2">
        <div class="card"><h3>Today's priorities</h3>${d.priorities.length ? d.priorities.map(prioItem).join('') : empty('No open assignments. Add one to get priorities.')}</div>
        <div class="card"><h3>Alerts</h3>${d.alerts.length ? d.alerts.map(alertItem).join('') : empty('No academic alerts right now.')}</div>
      </section>
      <section class="grid3">
        <div class="card"><h3>Deadlines · 7 days</h3>${d.deadlines.length ? d.deadlines.map((x) => `<div class="item"><div class="t">${esc(x.title)}</div><div class="meta">${esc(x.className)} · ${esc(fmtDate(x.dueDate))}</div></div>`).join('') : empty('Nothing due in the next 7 days.')}</div>
        <div class="card"><h3>Tests &amp; projects · 14 days</h3>${d.upcomingAssessments.length ? d.upcomingAssessments.map((x) => `<div class="item"><div class="t">${esc(x.title)}</div><div class="meta">${esc(x.kind)} · ${esc(x.className)} · ${x.daysUntil === 0 ? 'today' : `in ${plural(x.daysUntil, 'day')}`}</div></div>`).join('') : empty('No tests or projects scheduled.')}</div>
        <div class="card"><h3>Class grades</h3>${classCards}</div>
      </section>
      <section class="card" style="margin-top:16px"><h3>Recent changes</h3>${d.recentChanges.length ? d.recentChanges.map((h) => `<div class="item"><div>${esc(h.summary)}</div><div class="meta">${fmtDateTime(h.at)}</div></div>`).join('') : empty('No changes recorded yet.')}</section>
      <p class="muted small" style="margin-top:14px">Latest successful Hub sync: ${d.latestSuccessfulSync ? fmtDateTime(d.latestSuccessfulSync) : 'never (see Hub &amp; status)'}</p>`;
  }

  async function renderAssignments() {
    await loadClasses();
    const f = state.filters;
    const qs = new URLSearchParams({ sort: f.sort === 'priority' ? 'priority' : 'due' });
    if (f.classId) qs.set('classId', f.classId);
    if (f.status) qs.set('status', f.status);
    if (f.q) qs.set('q', f.q);
    const [items, prios] = await Promise.all([api('GET', `/api/assignments?${qs}`), api('GET', '/api/priorities')]);
    const prioMap = new Map(prios.map((p) => [p.id, p]));
    const classOpts = `<option value="">All classes</option>${state.classes.map((c) => `<option value="${c.id}" ${f.classId === c.id ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}`;
    const statusOpts = [['', 'Any status'], ['notStarted', 'Not started'], ['inProgress', 'In progress'], ['overdue', 'Overdue'], ['completed', 'Completed'], ['submitted', 'Submitted']]
      .map(([v, l]) => `<option value="${v}" ${f.status === v ? 'selected' : ''}>${l}</option>`).join('');
    const sortOpts = [['due', 'Due date'], ['priority', 'Priority']].map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('');

    let body;
    if (f.view === 'agenda') {
      const groups = new Map();
      const add = (k, a) => { if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); };
      for (const a of items) {
        if (a.effectiveStatus === 'overdue') add('Overdue', a);
        else if (a.dueDate) add(a.dueDate, a);
        else add('No due date', a);
      }
      const keys = [...groups.keys()].sort((x, y) => (x === 'Overdue' ? -1 : y === 'Overdue' ? 1 : x === 'No due date' ? 1 : y === 'No due date' ? -1 : x.localeCompare(y)));
      body = keys.length
        ? keys.map((k) => `<div class="card" style="margin-bottom:12px"><h3>${k === 'Overdue' || k === 'No due date' ? esc(k) : esc(fmtDate(k))}</h3>${groups.get(k).map((a) => `<div class="item"><div class="row" style="justify-content:space-between"><div><div class="t">${esc(a.title)}</div><div class="meta">${esc(a.className)}${a.estimatedMinutes ? ` · ~${a.estimatedMinutes} min` : ''}</div></div><span class="chip ${statusTone[a.effectiveStatus] || ''}">${esc(statusLabel[a.effectiveStatus])}</span></div>${assignmentActions(a)}</div>`).join('')}</div>`).join('')
        : `<div class="banner">${empty('Nothing matches these filters.')}</div>`;
    } else {
      body = `<div class="card" style="padding:6px 14px"><table class="table">
        <thead><tr><th>Assignment</th><th>Due</th><th>Status</th><th>Priority</th><th>Effort</th><th></th></tr></thead>
        <tbody>${items.length ? items.map((a) => assignmentRow(a, prioMap.get(a.id))).join('') : `<tr><td colspan="6">${empty('Nothing matches these filters. Add an assignment to start.')}</td></tr>`}</tbody>
      </table></div>`;
    }

    view().innerHTML = `
      <header class="page-head">
        <div><h1>Assignments</h1><p class="muted small" style="margin:4px 0 0">Overdue is calculated from the due date. Completion is only recorded when you mark it.</p></div>
        <div class="row"><div class="seg" role="tablist"><button class="${f.view === 'list' ? 'on' : ''}" data-action="view" data-view="list">List</button><button class="${f.view === 'agenda' ? 'on' : ''}" data-action="view" data-view="agenda">Agenda</button></div><button class="btn" data-action="new-assignment">+ Assignment</button></div>
      </header>
      <div class="filters">
        <label>Search<input type="search" data-filter="q" value="${esc(f.q)}" placeholder="Title or description"></label>
        <label>Class<select data-filter="classId">${classOpts}</select></label>
        <label>Status<select data-filter="status">${statusOpts}</select></label>
        <label>Sort<select data-filter="sort">${sortOpts}</select></label>
        <button class="btn ghost" data-action="clear-filters">Clear</button>
      </div>
      ${body}`;
  }

  async function renderGrades() {
    await loadClasses();
    if (!state.classes.length) {
      view().innerHTML = `<h1>Grades</h1><div class="banner" style="margin-top:14px">${empty('Add a class first (Classes page). Grades are recorded against classes.')}</div>`;
      return;
    }
    const cards = await Promise.all(state.classes.map(async (c) => ({
      c,
      g: await api('GET', `/api/classes/${c.id}/grade`),
      recent: (await api('GET', `/api/grades?classId=${c.id}`)).slice(0, 8),
    })));
    const cardHtml = cards.map(({ c, g, recent }) => {
      const req = g.required;
      let reqText = '<span class="muted">Set a target on the Classes page to see the required average.</span>';
      if (req) {
        if (req.status === 'needed') reqText = `To reach ${req.target}% you need about <strong>${req.neededAverage}%</strong> on the remaining ${req.remainingWeight}% of weight.`;
        else if (req.status === 'secured') reqText = `Target ${req.target}% is already secured by graded work.`;
        else if (req.status === 'out-of-reach') reqText = `Target ${req.target}% would need ${req.neededAverage ?? '>100'}% on remaining work: out of reach.`;
        else if (req.status === 'met') reqText = `Target ${req.target}% is met.`;
        else reqText = `Target ${req.target}% is not met.`;
      }
      return `<section class="card" style="margin-bottom:16px">
        <div class="row" style="justify-content:space-between;align-items:flex-start">
          <div><h2 style="margin-bottom:4px">${esc(c.name)}</h2><div class="muted small">${esc(c.teacher || '')}${c.period ? ` · Period ${esc(c.period)}` : ''}</div></div>
          <div style="text-align:right"><div class="big">${g.current == null ? '—' : esc(g.current)}${g.current == null ? '' : '<small>%</small>'}</div><div style="margin-top:6px">${gradeBadge(g)}</div></div>
        </div>
        ${g.warnings.length ? `<ul class="reasons">${g.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}
        ${g.projected ? `<p class="small" style="margin:10px 0 0"><span class="chip warn">Projection</span> ${esc(g.projected.value)}% · ${esc(g.projected.assumption)}</p>` : ''}
        <p class="small" style="margin:10px 0">${reqText}</p>
        <div class="grid2" style="margin-top:12px;grid-template-columns:1fr 1fr">
          <div>
            <h3>Categories</h3>
            ${g.categories.length ? `<table class="table"><thead><tr><th>Category</th><th>Weight</th><th>Items</th><th>Average</th></tr></thead><tbody>${g.categories.map((k) => `<tr><td>${esc(k.name)}</td><td>${k.weight == null ? '<span class="chip warn">unset</span>' : `${esc(k.weight)}%`}</td><td>${k.count}</td><td>${pct(k.average)}</td></tr>`).join('')}</tbody></table>` : empty('No categories yet. Add weights on the Classes page.')}
            <div class="row" style="margin-top:10px"><button class="btn ghost sm" data-action="what-if" data-class="${c.id}">What-if</button></div>
          </div>
          <div>
            <h3>Recent grades</h3>
            ${recent.length ? recent.map((x) => `<div class="item row" style="justify-content:space-between"><div><div class="t">${esc(x.name)}</div><div class="meta">${esc(fmtDate(x.date))} · ${x.earned}/${x.possible} · ${pct((x.earned / x.possible) * 100)}</div></div><div class="acts"><button class="btn ghost sm" data-action="edit-grade" data-id="${x.id}">Edit</button><button class="btn danger sm" data-action="delete-grade" data-id="${x.id}">Delete</button></div></div>`).join('') : empty('No grades recorded for this class.')}
            <div class="row" style="margin-top:10px"><button class="btn sm" data-action="new-grade" data-class="${c.id}">+ Grade</button></div>
          </div>
        </div>
      </section>`;
    }).join('');
    view().innerHTML = `<header class="page-head"><div><h1>Grades</h1><p class="muted small" style="margin:4px 0 0">"Actual" uses only recorded grades. "Estimate" means some weight is not graded yet. Nothing is invented.</p></div></header>${cardHtml}`;
  }

  async function renderClasses() {
    await loadClasses();
    const all = await api('GET', '/api/classes?includeArchived=1');
    const rows = await Promise.all(all.map(async (c) => ({ c, g: await api('GET', `/api/classes/${c.id}/grade`) })));
    view().innerHTML = `
      <header class="page-head"><div><h1>Classes</h1><p class="muted small" style="margin:4px 0 0">Classes, category weights and targets. Weights must add up to 100% for a weighted grade.</p></div>
        <div class="row"><button class="btn" data-action="new-class">+ Class</button></div></header>
      ${rows.length ? rows.map(({ c, g }) => `<section class="card" style="margin-bottom:14px">
        <div class="row" style="justify-content:space-between"><div><h2 style="margin-bottom:2px">${esc(c.name)} ${c.archived ? '<span class="chip">archived</span>' : ''}</h2><div class="muted small">${esc(c.teacher || 'No teacher')} · ${c.period ? `Period ${esc(c.period)}` : 'No period'} · ${c.targetGrade != null ? `Target ${c.targetGrade}%` : 'No target'}</div></div>
          <div class="acts"><button class="btn ghost sm" data-action="edit-class" data-id="${c.id}">Edit</button><button class="btn ghost sm" data-action="new-category" data-class="${c.id}">+ Category</button></div></div>
        ${g.categories.length ? `<table class="table" style="margin-top:12px"><thead><tr><th>Category</th><th>Weight</th><th></th></tr></thead><tbody>${g.categories.map((k) => `<tr><td>${esc(k.name)}</td><td>${k.weight == null ? '<span class="chip warn">unset</span>' : `${esc(k.weight)}%`}</td><td class="acts"><button class="btn ghost sm" data-action="edit-category" data-id="${k.id}">Edit</button><button class="btn danger sm" data-action="delete-category" data-id="${k.id}">Delete</button></td></tr>`).join('')}</tbody></table>` : empty('No categories yet.')}
      </section>`).join('') : `<div class="banner">${empty('No classes yet. Add your first class to begin.')}</div>`}`;
  }

  async function renderPlanner() {
    const budget = Number(localStorage.getItem('schoolos.budget')) || 120;
    const prios = await api('GET', '/api/priorities');
    const plan = [];
    let used = 0;
    for (const p of prios) {
      const est = p.estimatedMinutes ?? 30;
      if (used + est > budget) continue;
      plan.push({ ...p, est, assumed: p.estimatedMinutes == null });
      used += est;
      if (budget - used < 15) break;
    }
    const remainingMinutes = prios.reduce((s, p) => s + (p.estimatedMinutes ?? 0), 0);
    view().innerHTML = `
      <header class="page-head"><div><h1>Planner</h1><p class="muted small" style="margin:4px 0 0">A proposed order for today. It is a suggestion, not a confirmed calendar commitment.</p></div>
        <div class="row"><label style="min-width:170px">Study budget (minutes)<input type="number" id="budget" min="15" max="600" step="15" value="${budget}"></label></div></header>
      <section class="stats">
        ${stat('Proposed today', plan.length)}
        ${stat('Planned minutes', used)}
        ${stat('Open work (estimated)', `${remainingMinutes} min`)}
        ${stat('Open items', prios.length)}
      </section>
      <section class="grid2">
        <div class="card"><h3>Proposed order</h3>${plan.length ? plan.map((p, i) => `<div class="item"><div class="row" style="justify-content:space-between"><div><div class="t">${i + 1}. ${esc(p.title)}</div><div class="meta">${esc(p.className)} · ${esc(dueText(p))} · ${p.est} min${p.assumed ? ' (assumed; no estimate set)' : ''}</div></div><span class="chip lvl-${p.level}">${esc(p.level)}</span></div><ul class="reasons">${p.reasons.slice(0, 3).map((r) => `<li>${esc(r)}</li>`).join('')}</ul></div>`).join('') : empty('Nothing to plan. Add assignments with estimates to see a proposed order.')}</div>
        <div class="card"><h3>How this is built</h3>
          <ul class="reasons" style="font-size:14px">
            <li>Items are ranked by the explainable priority score (deadline, importance, difficulty, effort, dependencies).</li>
            <li>Items without an estimate are assumed to take 30 minutes, and the plan says so.</li>
            <li>Items are added until the study budget is used.</li>
            <li>Approving a plan and storing it as a calendar commitment is not built yet (Phase 5).</li>
          </ul></div>
      </section>`;
    $('#budget').addEventListener('change', (e) => {
      const v = Math.max(15, Math.min(600, Number(e.target.value) || 120));
      localStorage.setItem('schoolos.budget', String(v));
      renderPlanner();
    });
  }

  function barChart(points, label) {
    const max = Math.max(1, ...points.map((p) => p.completed));
    return `<div class="bars">${points.map((p) => `<div title="${esc(p.weekOf)}: ${p.completed}"><div class="bar" style="height:${Math.round((p.completed / max) * 100)}%"></div><div class="lab">${p.completed}</div><div class="lab">${esc(fmtDate(p.weekOf).replace(/^\w+, /, ''))}</div></div>`).join('')}</div>${label ? `<p class="muted small">${esc(label)}</p>` : ''}`;
  }

  function lineChart(points) {
    if (points.length < 2) return empty('Needs at least two graded items to draw a trend.');
    const w = 560, h = 160, pad = 26;
    const xs = (i) => pad + (i * (w - pad * 2)) / (points.length - 1);
    const ys = (v) => h - pad - (Math.max(0, Math.min(100, v)) / 100) * (h - pad * 2);
    const path = points.map((p, i) => `${i ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(p.cumulativePercent).toFixed(1)}`).join(' ');
    const dots = points.map((p, i) => `<circle cx="${xs(i).toFixed(1)}" cy="${ys(p.itemPercent ?? p.cumulativePercent).toFixed(1)}" r="3" fill="#7aa7ff" opacity=".55"><title>${esc(p.name)} · ${p.itemPercent}%</title></circle>`).join('');
    return `<svg viewBox="0 0 ${w} ${h}" width="100%" role="img" aria-label="Grade trend">
      <line x1="${pad}" x2="${w - pad}" y1="${ys(70)}" y2="${ys(70)}" stroke="#22314f" stroke-dasharray="3 4"/>
      <line x1="${pad}" x2="${w - pad}" y1="${ys(90)}" y2="${ys(90)}" stroke="#22314f" stroke-dasharray="3 4"/>
      <text x="0" y="${ys(90) + 4}">90</text><text x="0" y="${ys(70) + 4}">70</text>
      <path d="${path}" fill="none" stroke="#7aa7ff" stroke-width="2.2"/>${dots}
      <text x="${pad}" y="${h - 4}">${esc(fmtDate(points[0].date))}</text>
      <text x="${w - pad}" y="${h - 4}" text-anchor="end">${esc(fmtDate(points[points.length - 1].date))}</text>
    </svg>`;
  }

  async function renderAnalytics() {
    const a = await api('GET', '/api/analytics');
    view().innerHTML = `
      <header class="page-head"><div><h1>Performance analytics</h1><p class="muted small" style="margin:4px 0 0">Calculated from recorded assignments and grades. Study time is not tracked yet.</p></div></header>
      <section class="stats">
        ${stat('Completion rate', pct(a.completionRate))}
        ${stat('On-time rate', pct(a.onTimeRate) + (a.onTimeSample ? '' : ''))}
        ${stat('Overdue now', a.totals.overdue, a.totals.overdue ? 'bad' : '')}
        ${stat('Open / completed', `${a.totals.open} / ${a.totals.completed}`)}
      </section>
      <section class="grid2">
        <div class="card"><h3>Completed per week · last 8 weeks</h3>${barChart(a.weekly)}</div>
        <div class="card"><h3>On-time sample</h3><p class="muted">${a.onTimeSample ? `${a.onTimeSample} completed assignment(s) with a due date were used.` : 'No completed assignments with due dates yet.'}</p><p class="small muted">Study time: ${esc(a.studyTime.note)}</p></div>
      </section>
      <section class="stack" style="margin-top:16px">
        ${a.gradeTrends.length ? a.gradeTrends.map((g) => `<div class="card"><h3>${esc(g.className)} · grade trend (points-weighted, cumulative)</h3>${lineChart(g.trend)}<p class="small muted" style="margin:6px 0 0">Latest cumulative: ${pct(g.trend[g.trend.length - 1].cumulativePercent)} across ${g.trend.length} graded item(s).</p></div>`).join('') : '<div class="card">' + empty('No grades yet, so there is no trend to show.') + '</div>'}
      </section>`;
  }

  async function renderFiles() {
    await loadClasses();
    const docs = await api('GET', '/api/documents');
    const assignments = await api('GET', '/api/assignments?includeDone=1');
    const classOpts = `<option value="">No class</option>${state.classes.map((c) => `<option value="${c.id}">${esc(c.name)}</option>`).join('')}`;
    const asgOpts = `<option value="">No assignment</option>${assignments.map((a) => `<option value="${a.id}">${esc(a.title)} (${esc(a.className)})</option>`).join('')}`;
    view().innerHTML = `
      <header class="page-head"><div><h1>Academic files</h1><p class="muted small" style="margin:4px 0 0">Screenshots, PDFs, Word files and notes. Identical files are detected and not stored twice.</p></div></header>
      <section class="grid2">
        <div class="card"><h3>Upload</h3>
          <form id="upload-form" class="form">
            <label>File<input type="file" name="file" required accept=".pdf,.png,.jpg,.jpeg,.webp,.gif,.txt,.md,.csv,.doc,.docx,.xlsx,.pptx"></label>
            <div class="formgrid">
              <label>Class<select name="classId">${classOpts}</select></label>
              <label>Assignment<select name="assignmentId">${asgOpts}</select></label>
              <label class="full">Category<input name="category" placeholder="e.g. Study guide, Rubric, Grade report"></label>
            </div>
            <div class="row end"><button class="btn" type="submit">Upload</button></div>
          </form>
          <p class="muted small">Automatic text extraction and screenshot parsing are not built yet (Phase 3). Files are stored and linked as entered.</p>
        </div>
        <div class="card"><h3>Stored files · ${docs.length}</h3>
          ${docs.length ? `<table class="table"><thead><tr><th>File</th><th>Category</th><th></th></tr></thead><tbody>${docs.map((d) => {
            const cls = state.classes.find((c) => c.id === d.classId);
            return `<tr><td><div style="font-weight:600">${esc(d.name)}</div><div class="muted small">${esc(cls ? cls.name : 'No class')} · ${esc(fmtDateTime(d.uploadedAt))} · ${(d.size / 1024).toFixed(0)} KB</div></td><td>${esc(d.category)}</td><td class="acts"><button class="btn ghost sm" data-action="download-doc" data-id="${d.id}">Open</button><button class="btn danger sm" data-action="delete-doc" data-id="${d.id}">Remove</button></td></tr>`;
          }).join('')}</tbody></table>` : empty('No files yet.')}
        </div>
      </section>`;
  }

  async function renderHub() {
    const [s, hist] = await Promise.all([api('GET', '/api/status'), api('GET', '/api/hub/history')]);
    const h = s.hub;
    const sched = h.schedule.map((n) => `<div class="item row" style="justify-content:space-between"><div class="t">${esc(n.label)}</div><div class="meta">next ${esc(fmtDateTime(n.at))}</div></div>`).join('');
    const today = Object.entries(h.todayRuns).map(([k, v]) => `<div class="item row" style="justify-content:space-between"><div class="t">${k}</div><div>${v ? `<span class="chip ${v.status === 'success' ? 'good' : v.status === 'missed' || v.status === 'failed' || v.status === 'rejected' ? 'bad' : 'info'}">${esc(v.status)}</span>` : '<span class="chip">pending</span>'}</div></div>`).join('');
    const histRows = hist.length ? hist.slice(0, 20).map((x) => `<tr><td>${esc(x.reportType)}${x.retryOf ? ' <span class="chip">retry</span>' : ''}</td><td><span class="chip ${x.status === 'success' ? 'good' : x.status === 'failed' || x.status === 'rejected' ? 'bad' : 'warn'}">${esc(x.status)}</span></td><td>${x.attempts}</td><td>${x.httpStatus ?? '—'}</td><td class="small">${esc(x.error || '')}</td><td>${esc(fmtDateTime(x.startedAt))}</td></tr>`).join('') : `<tr><td colspan="6">${empty('No Hub sync attempts yet.')}</td></tr>`;
    const phases = [
      ['Phase 1 · Foundation, classes, persistence, navigation', 'done'],
      ['Phase 2 · Assignments, grades, agenda view, file center', 'done (calendar grid not built; agenda view instead)'],
      ['Phase 3 · Screenshot / document parsing, grade report import', 'not built'],
      ['Phase 4 · Priority engine, alerts, projections, analytics', 'done (explainable, rule-based)'],
      ['Phase 5 · Adaptive planner approval, study intelligence, assistant', 'not built (planner shows proposals only)'],
      ['Phase 6 · Continuous operation, Hub sync, reporting', 'built; delivery depends on HUB_ENDPOINT being set'],
      ['Phase 7 · Optimization and full testing', 'in progress'],
    ];
    view().innerHTML = `
      <header class="page-head"><div><h1>Hub &amp; system status</h1><p class="muted small" style="margin:4px 0 0">Server time ${fmtDateTime(s.time)} · data file ${esc(s.database.file)}</p></div>
        <div class="row"><button class="btn ghost" data-action="backup-now">Back up now</button></div></header>
      <section class="stats">
        ${stat('Hub delivery', h.configured ? 'Configured' : 'Not configured', h.configured ? '' : 'warn')}
        ${stat('Last successful sync', h.lastSuccessAt ? fmtDateTime(h.lastSuccessAt) : 'Never', h.lastSuccessAt ? '' : 'warn')}
        ${stat('Backups kept', s.backups.count)}
        ${stat('Scheduler', s.scheduler.running ? 'Running' : 'Stopped', s.scheduler.running ? '' : 'bad')}
      </section>
      ${h.configured ? '' : `<div class="banner" style="margin-bottom:16px">Hub delivery is not configured. Set <span class="mono">HUB_ENDPOINT</span> (and <span class="mono">HUB_TOKEN</span> if needed) on the server. Reports are still built and recorded, but nothing is claimed as delivered until Hub answers.</div>`}
      <section class="grid2">
        <div class="card"><h3>Report schedule (America/New_York)</h3>${sched}<h3 style="margin-top:16px">Today</h3>${today}</div>
        <div class="card"><h3>Send a report now</h3>
          <div class="row">${['morning', 'midday', 'afternoon', 'closing'].map((t) => `<button class="btn ghost sm" data-action="sync-now" data-type="${t}" ${h.configured ? '' : 'title="Not configured; will be recorded only"'}>${t}</button>`).join('')}</div>
          <h3 style="margin-top:18px">Preview payload</h3>
          <div class="row" style="margin-bottom:8px"><select id="preview-type" style="width:auto">${['morning', 'midday', 'afternoon', 'closing'].map((t) => `<option>${t}</option>`).join('')}</select><button class="btn ghost sm" data-action="preview">Show</button></div>
          <pre class="json" id="preview">Choose a report type to preview the payload Hub would receive.</pre>
        </div>
      </section>
      <section class="card" style="margin-top:16px"><h3>Sync history</h3><table class="table"><thead><tr><th>Report</th><th>Status</th><th>Attempts</th><th>HTTP</th><th>Detail</th><th>Started</th></tr></thead><tbody>${histRows}</tbody></table></section>
      <section class="card" style="margin-top:16px"><h3>Build status</h3><table class="table"><tbody>${phases.map(([p, st]) => `<tr><td>${esc(p)}</td><td class="muted">${esc(st)}</td></tr>`).join('')}</tbody></table></section>`;
  }

  function renderPlaceholder(title, body) {
    view().innerHTML = `<header class="page-head"><div><h1>${esc(title)}</h1></div></header><div class="banner">${esc(body)}</div>`;
  }

  // ---------- Forms & actions ----------
  const classOptions = (includeBlank = false) => [
    ...(includeBlank ? [{ value: '', label: '—' }] : []),
    ...state.classes.map((c) => ({ value: c.id, label: c.name })),
  ];

  async function formAssignment(id, presetClass) {
    const cur = id ? await api('GET', `/api/assignments/${id}`) : null;
    const catOpts = [{ value: '', label: 'No category' }, ...state.categories.map((k) => {
      const cls = state.classes.find((c) => c.id === k.classId);
      return { value: k.id, label: `${cls ? cls.name : '?'} · ${k.name}` };
    })];
    openForm({
      title: cur ? 'Edit assignment' : 'New assignment',
      submitLabel: cur ? 'Save changes' : 'Add assignment',
      fields: [
        { name: 'classId', label: 'Class', type: 'select', options: classOptions(true), value: cur ? cur.classId : presetClass || '', required: true, full: true },
        { name: 'title', label: 'Title', value: cur ? cur.title : '', required: true, full: true },
        { name: 'dueDate', label: 'Due date', type: 'date', value: cur ? cur.dueDate || '' : '' },
        { name: 'assignedDate', label: 'Assigned', type: 'date', value: cur ? cur.assignedDate || '' : '' },
        { name: 'estimatedMinutes', label: 'Estimated minutes', type: 'number', min: 0, max: 2000, value: cur ? cur.estimatedMinutes ?? '' : '' },
        { name: 'pointsPossible', label: 'Points possible', type: 'number', min: 0, value: cur ? cur.pointsPossible ?? '' : '' },
        { name: 'importance', label: 'Importance (1–5)', type: 'select', options: [1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) })), value: cur ? cur.importance : 3 },
        { name: 'difficulty', label: 'Difficulty (1–5)', type: 'select', options: [1, 2, 3, 4, 5].map((n) => ({ value: n, label: String(n) })), value: cur ? cur.difficulty : 3 },
        { name: 'categoryId', label: 'Grade category', type: 'select', options: catOpts, value: cur ? cur.categoryId || '' : '', full: true },
        { name: 'description', label: 'Description', type: 'textarea', value: cur ? cur.description || '' : '', full: true },
        { name: 'teacherInstructions', label: 'Teacher instructions', type: 'textarea', value: cur ? cur.teacherInstructions || '' : '', full: true },
      ],
      onSubmit: async (data) => {
        if (cur) await api('PATCH', `/api/assignments/${id}`, data);
        else await api('POST', '/api/assignments', data);
        toast(cur ? 'Assignment saved' : 'Assignment added');
        render();
      },
    });
  }

  async function formGrade(presetClass, cur = null) {
    const classId = cur ? cur.classId : presetClass || (state.classes[0] && state.classes[0].id) || '';
    const catOpts = [{ value: '', label: 'No category' }, ...state.categories.filter((k) => k.classId === classId).map((k) => ({ value: k.id, label: k.name }))];
    openForm({
      title: cur ? 'Correct grade' : 'Record a grade',
      note: cur ? 'Corrections keep a before/after record in history.' : 'Record the actual points earned. Nothing is estimated here.',
      submitLabel: cur ? 'Save correction' : 'Record grade',
      fields: [
        { name: 'classId', label: 'Class', type: 'select', options: classOptions(true), value: classId, required: true, full: true },
        { name: 'name', label: 'Name', value: cur ? cur.name : '', required: true, full: true },
        { name: 'earned', label: 'Points earned', type: 'number', step: 'any', min: 0, value: cur ? cur.earned : '', required: true },
        { name: 'possible', label: 'Points possible', type: 'number', step: 'any', min: 0.01, value: cur ? cur.possible : '', required: true },
        { name: 'categoryId', label: 'Category', type: 'select', options: catOpts, value: cur ? cur.categoryId || '' : '', full: true },
        { name: 'date', label: 'Date', type: 'date', value: cur ? cur.date : '' },
      ],
      onSubmit: async (data) => {
        if (cur) await api('PATCH', `/api/grades/${cur.id}`, data);
        else await api('POST', '/api/grades', data);
        toast('Grade saved');
        render();
      },
    });
  }

  function formAssessment() {
    openForm({
      title: 'New test, quiz, exam or project',
      submitLabel: 'Add',
      fields: [
        { name: 'classId', label: 'Class', type: 'select', options: classOptions(true), required: true, full: true },
        { name: 'title', label: 'Title', required: true, full: true },
        { name: 'kind', label: 'Type', type: 'select', options: ['test', 'quiz', 'exam', 'project'].map((k) => ({ value: k, label: k })), value: 'test' },
        { name: 'date', label: 'Date', type: 'date', required: true },
        { name: 'notes', label: 'Notes', type: 'textarea', full: true },
      ],
      onSubmit: async (data) => {
        await api('POST', '/api/assessments', data);
        toast('Added');
        render();
      },
    });
  }

  function formClass(cur) {
    openForm({
      title: cur ? 'Edit class' : 'New class',
      submitLabel: cur ? 'Save' : 'Add class',
      fields: [
        { name: 'name', label: 'Name', value: cur ? cur.name : '', required: true, full: true },
        { name: 'teacher', label: 'Teacher', value: cur ? cur.teacher || '' : '' },
        { name: 'period', label: 'Period', value: cur ? cur.period || '' : '' },
        { name: 'targetGrade', label: 'Target grade (%)', type: 'number', step: 'any', min: 0, max: 100, value: cur ? cur.targetGrade ?? '' : '' },
        ...(cur ? [{ name: 'archived', label: 'Archived (true/false)', type: 'select', options: [{ value: 'false', label: 'No' }, { value: 'true', label: 'Yes' }], value: cur.archived ? 'true' : 'false' }] : []),
      ],
      onSubmit: async (data) => {
        if (data.archived !== undefined) data.archived = data.archived === 'true';
        if (cur) await api('PATCH', `/api/classes/${cur.id}`, data);
        else await api('POST', '/api/classes', data);
        await loadClasses();
        toast('Class saved');
        render();
      },
    });
  }

  function formCategory(classId, cur) {
    openForm({
      title: cur ? 'Edit category' : 'New grade category',
      note: 'Weights are percentages. A weighted class grade needs all weights to add up to 100.',
      submitLabel: cur ? 'Save' : 'Add category',
      fields: [
        { name: 'name', label: 'Name (e.g. Tests)', value: cur ? cur.name : '', required: true, full: true },
        { name: 'weight', label: 'Weight (%)', type: 'number', step: 'any', min: 0, max: 100, value: cur ? cur.weight ?? '' : '' },
      ],
      onSubmit: async (data) => {
        const res = cur ? await api('PATCH', `/api/categories/${cur.id}`, data) : await api('POST', '/api/categories', { ...data, classId });
        toast(res.warnings && res.warnings.length ? res.warnings[0] : 'Category saved', res.warnings && res.warnings.length ? 'error' : 'ok');
        render();
      },
    });
  }

  function formWhatIf(classId) {
    const cats = state.categories.filter((k) => k.classId === classId);
    openForm({
      title: 'What-if scenario',
      note: 'Nothing is saved. This shows how one hypothetical score would change the grade.',
      submitLabel: 'Simulate',
      fields: [
        { name: 'categoryId', label: 'Category', type: 'select', options: [{ value: '', label: 'No category' }, ...cats.map((k) => ({ value: k.id, label: k.name }))], full: true },
        { name: 'earned', label: 'Points earned', type: 'number', step: 'any', min: 0, required: true },
        { name: 'possible', label: 'Points possible', type: 'number', step: 'any', min: 0.01, required: true },
        { name: 'target', label: 'Target (optional %)', type: 'number', step: 'any', min: 0, max: 100 },
      ],
      onSubmit: async (data) => {
        const g = await api('POST', `/api/classes/${classId}/what-if`, {
          hypothetical: [{ categoryId: data.categoryId, earned: data.earned, possible: data.possible, name: 'What-if' }],
          target: data.target,
        });
        const cur = await api('GET', `/api/classes/${classId}/grade`);
        return `Current: ${cur.current ?? '—'}% → with this score: ${g.current ?? '—'}%${g.projected ? ` (projection ${g.projected.value}%)` : ''}${g.required ? ` · ${g.required.status}${g.required.neededAverage != null ? `, need ${g.required.neededAverage}%` : ''}` : ''}`;
      },
    });
  }

  const actions = {
    async status({ id, status }) {
      await api('POST', `/api/assignments/${id}/status`, { status });
      toast(status === 'completed' || status === 'submitted' ? 'Marked done' : 'Updated');
      render();
    },
    async 'delete-assignment'({ id }) {
      if (!window.confirm('Delete this assignment? Its details are kept in history.')) return;
      await api('DELETE', `/api/assignments/${id}`);
      toast('Deleted (kept in history)');
      render();
    },
    'edit-assignment'({ id }) { formAssignment(id); },
    'new-assignment'() { formAssignment(null, state.filters.classId); },
    'new-grade'({ class: cls }) { formGrade(cls, null); },
    async 'edit-grade'({ id }) {
      const cur = (await api('GET', '/api/grades')).find((g) => g.id === id);
      if (!cur) throw new Error('Grade not found');
      formGrade(cur.classId, cur);
    },
    async 'delete-grade'({ id }) {
      if (!window.confirm('Delete this grade? Its details are kept in history.')) return;
      await api('DELETE', `/api/grades/${id}`);
      toast('Deleted (kept in history)');
      render();
    },
    'new-assessment'() { formAssessment(); },
    'new-class'() { formClass(null); },
    async 'edit-class'({ id }) { formClass(await api('GET', '/api/classes?includeArchived=1').then((l) => l.find((c) => c.id === id))); },
    'new-category'({ class: cls }) { formCategory(cls, null); },
    async 'edit-category'({ id }) { formCategory(null, state.categories.find((k) => k.id === id) || (await api('GET', '/api/categories')).find((k) => k.id === id)); },
    async 'delete-category'({ id }) {
      if (!window.confirm('Delete this category?')) return;
      const res = await api('DELETE', `/api/categories/${id}`);
      toast(res.warnings && res.warnings.length ? res.warnings[0] : 'Category deleted', res.warnings && res.warnings.length ? 'error' : 'ok');
      render();
    },
    'what-if'({ class: cls }) { formWhatIf(cls); },
    view({ view: v }) { state.filters.view = v; render(); },
    'clear-filters'() { state.filters = { classId: '', status: '', q: '', sort: 'due', view: state.filters.view }; render(); },
    async 'download-doc'({ id }) {
      const tok = localStorage.getItem(TOKEN_KEY);
      const res = await fetch(`/api/documents/${id}/file`, { headers: tok ? { authorization: `Bearer ${tok}` } : {} });
      if (!res.ok) throw new Error('Could not open that file.');
      const url = URL.createObjectURL(await res.blob());
      window.open(url, '_blank', 'noopener');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
    },
    async 'delete-doc'({ id }) {
      if (!window.confirm('Remove this file from the file center? The file stays on disk.')) return;
      await api('DELETE', `/api/documents/${id}`);
      toast('Removed from file center');
      render();
    },
    async 'sync-now'({ type }) {
      const entry = await api('POST', '/api/hub/sync', { reportType: type });
      toast(`${type}: ${entry.status}${entry.error ? ` — ${entry.error}` : ''}`, entry.status === 'success' ? 'ok' : 'error');
      render();
    },
    async preview() {
      const type = $('#preview-type').value;
      const p = await api('GET', `/api/hub/payload?type=${encodeURIComponent(type)}`);
      $('#preview').textContent = JSON.stringify(p, null, 2);
    },
    async 'backup-now'() {
      const r = await api('POST', '/api/backup');
      toast(r.backup ? `Backup written: ${r.backup}` : 'No database to back up yet');
    },
  };

  document.addEventListener('click', async (e) => {
    if (e.target.matches('[data-close]')) { e.target.closest('dialog').close(); return; }
    const el = e.target.closest('[data-action]');
    if (!el) return;
    const fn = actions[el.dataset.action];
    if (!fn) return;
    e.preventDefault();
    try {
      await fn(el.dataset);
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  document.addEventListener('change', (e) => {
    const key = e.target.dataset && e.target.dataset.filter;
    if (!key) return;
    state.filters[key] = e.target.value;
    render();
  });

  document.addEventListener('submit', async (e) => {
    if (e.target.id !== 'upload-form') return;
    e.preventDefault();
    const f = e.target;
    const file = f.file.files[0];
    if (!file) return toast('Choose a file first', 'error');
    try {
      const qs = new URLSearchParams({ name: file.name, classId: f.classId.value, assignmentId: f.assignmentId.value, category: f.category.value });
      const out = await api('POST', `/api/documents?${qs}`, undefined, { raw: file, contentType: file.type });
      toast(out.duplicate ? `Same file already stored as "${out.record.name}"` : 'Uploaded');
      render();
    } catch (err) {
      toast(err.message, 'error');
    }
  });

  // ---------- Router ----------
  const pages = {
    command: renderCommand,
    assignments: renderAssignments,
    grades: renderGrades,
    planner: renderPlanner,
    study: () => renderPlaceholder('Study intelligence', 'Not built yet (Phase 5). It will hold test plans, study guides, flashcards and knowledge-gap tracking built from your uploaded materials. Nothing is shown here until it exists.'),
    files: renderFiles,
    analytics: renderAnalytics,
    assistant: () => renderPlaceholder('Academic assistant', 'Not built yet (Phase 5). The conversational assistant will read and update the academic database through the same API. It is not available yet.'),
    classes: renderClasses,
    hub: renderHub,
  };

  async function render() {
    const name = (location.hash.replace(/^#\//, '') || 'command').split('?')[0];
    const page = pages[name] || pages.command;
    document.querySelectorAll('[data-nav]').forEach((a) => a.classList.toggle('active', a.dataset.nav === name));
    try {
      await page();
    } catch (err) {
      view().innerHTML = `<div class="card"><h2>Something went wrong</h2><p class="muted">${esc(err.message)}</p></div>`;
    }
  }

  window.addEventListener('hashchange', render);
  if (!location.hash) location.hash = '#/command';
  render();
  setInterval(() => {
    if (document.visibilityState === 'visible' && !$('#modal').open && (location.hash === '#/command' || location.hash === '')) render();
  }, 60000);
})();
