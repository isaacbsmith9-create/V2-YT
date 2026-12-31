/* Dinner planner: weekly calendar, add/replace/move/remove dinners, suggestions, copy and fill, workflow steps. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const S = F.store;
  const SG = F.suggest;
  const P = (F.planner = {});

  let picker = { week: null, day: null, tab: 'suggest', q: '' };

  const isWeekKey = (s) => /^\d{4}-\d{2}-\d{2}$/.test(s || '');

  // ---- Core mutations -------------------------------------------------------
  P.setDay = (week, day, recipeId) => {
    S.update((st) => {
      const p = S.ensurePlan(st, week);
      p.days[day] = recipeId;
      p.confirmed = false;
    });
  };

  // Assign with an allergy check. Allergies are warned about, never silently allowed.
  P.assign = (week, day, recipeId) => {
    const st = S.get();
    const r = S.recipe(recipeId);
    if (!r) return;
    const warnings = SG.allergyWarnings(st, r);
    const plan = S.plan(week);
    const otherDay = plan.days.findIndex((id, i) => id === recipeId && i !== day);
    const doIt = () => {
      P.setDay(week, day, recipeId);
      U.toast(`${r.name} → ${U.DAYS[day]}`);
      U.closeModal();
    };
    const questions = [];
    if (warnings.length) {
      questions.push({
        text: `${warnings.map((w) => `${w.member} is allergic to ${w.allergy} (${w.hits.join(', ')}).`).join(' ')} Add it to the plan anyway?`,
        title: 'Allergy warning', ok: 'Add anyway', danger: true,
      });
    }
    if (otherDay !== -1) {
      questions.push({
        text: `${r.name} is already planned for ${U.DAYS[otherDay]}. Add it to ${U.DAYS[day]} as well?`,
        title: 'Already this week', ok: 'Add again', danger: false,
      });
    }
    const next = (i) => {
      if (i >= questions.length) return doIt();
      U.confirm(questions[i].text, questions[i]).then((ok) => { if (ok) next(i + 1); });
    };
    next(0);
  };

  P.addToNextOpen = (week, recipeId) => {
    const plan = S.plan(week);
    const day = plan.days.findIndex((d) => !d);
    if (day === -1) { U.toast('Every night is planned. Replace one first.', 'error'); return; }
    P.assign(week, day, recipeId);
  };

  // ---- Picker (choose a dinner for one night) ------------------------------
  function pickerList() {
    const st = S.get();
    const { week, day, tab, q } = picker;
    if (tab === 'suggest') {
      const items = SG.rank(st, week, { limit: 8 });
      if (!items.length) return U.empty('sparkle', 'No suggestions yet', 'Add more recipes to the library and suggestions will appear here.');
      return items.map((s) => pickRow(s.recipe, s.reasons.filter((x) => x.s > 0).slice(0, 2).map((x) => U.esc(x.t)).join(' · ') || 'Fits your week', week, day)).join('');
    }
    const needle = q.trim().toLowerCase();
    const list = st.recipes
      .filter((r) => !needle || r.name.toLowerCase().includes(needle) || r.ingredients.some((i) => i.name.toLowerCase().includes(needle)))
      .sort((a, b) => a.name.localeCompare(b.name));
    if (!st.recipes.length) return U.empty('book', 'Your library is empty', 'Add a recipe first, then come back to plan it.', `<a class="btn primary" href="#/recipes/new">Add a recipe</a>`);
    if (!list.length) return `<p class="muted small">No recipes match "${U.esc(q)}".</p>`;
    const planned = new Set(S.plan(week).days.filter(Boolean));
    return list.map((r) => pickRow(r, planned.has(r.id) ? 'Already this week' : (r.categories || []).slice(0, 2).join(' · ') || 'Library', week, day)).join('');
  }

  function pickRow(r, sub, week, day) {
    const warn = SG.allergyWarnings(S.get(), r);
    return `
      <button class="pick" data-act="plan:assign" data-week="${week}" data-day="${day}" data-recipe="${r.id}">
        ${U.thumb(r, 'sm')}
        <span class="body">
          <b>${U.esc(r.name)}</b>
          <span>${sub}${F.recipes.totalMin(r) ? ' · ' + F.recipes.totalMin(r) + ' min' : ''}</span>
          ${warn.length ? `<div class="warn-line">${U.icon('alert')} Contains ${warn.map((w) => U.esc(w.allergy)).join(', ')}</div>` : ''}
        </span>
        ${U.icon('right')}
      </button>`;
  }

  function openPicker(week, day) {
    picker = { week, day, tab: 'suggest', q: '' };
    const m = U.openModal(pickerShell(), { title: `${U.DAYS[day]} · ${U.fmtShort(U.addDays(week, day))}`, noFocus: true });
    m.el.setAttribute('data-picker', '1');
  }
  function pickerShell() {
    return `
      <div class="import-tabs" role="tablist" style="margin-bottom:14px">
        <button role="tab" class="${picker.tab === 'suggest' ? 'on' : ''}" data-act="plan:tab" data-tab="suggest">Suggested</button>
        <button role="tab" class="${picker.tab === 'library' ? 'on' : ''}" data-act="plan:tab" data-tab="library">Library</button>
      </div>
      ${picker.tab === 'library' ? `
        <div class="field" style="margin-bottom:10px">
          <input class="input" type="search" placeholder="Search recipes or ingredients" value="${U.esc(picker.q)}" data-input="plan:search" aria-label="Search library">
        </div>` : ''}
      <div class="list-pick" data-picker-list>${pickerList()}</div>`;
  }
  function refreshPicker() {
    const root = document.querySelector('[data-picker]');
    if (!root) return;
    root.innerHTML = pickerShell();
  }
  function refreshPickerList() {
    const list = document.querySelector('[data-picker-list]');
    if (list) list.innerHTML = pickerList();
  }

  // ---- Move / swap -------------------------------------------------------
  function openMove(week, from) {
    const st = S.get();
    const plan = S.plan(week);
    const rows = [0, 1, 2, 3, 4, 5, 6].filter((i) => i !== from).map((i) => {
      const r = st.recipes.find((x) => x.id === plan.days[i]);
      return `
        <button class="pick" data-act="plan:moveto" data-week="${week}" data-from="${from}" data-to="${i}">
          <span class="body"><b>${U.DAYS[i]}</b><span>${r ? U.esc(r.name) : 'Open night'}</span></span>
          ${U.icon(r ? 'arrows' : 'right')}
        </button>`;
    }).join('');
    U.openModal(`<p class="muted small" style="margin-bottom:12px">Pick a night to move <b>${U.esc((st.recipes.find((x) => x.id === plan.days[from]) || {}).name || 'this dinner')}</b> to. If that night already has a dinner, the two swap.</p><div class="list-pick">${rows}</div>`, { title: 'Move dinner' });
  }

  // ---- Copy & fill --------------------------------------------------------
  function copyLastWeek(week) {
    const prev = S.get().plans[U.addDays(week, -7)];
    if (!prev) { U.toast('Last week has no dinners to copy.', 'error'); return; }
    let copied = 0;
    S.update((st) => {
      const p = S.ensurePlan(st, week);
      prev.days.forEach((id, i) => {
        if (id && !p.days[i] && st.recipes.some((r) => r.id === id)) { p.days[i] = id; copied++; }
      });
      if (copied) p.confirmed = false;
    });
    U.toast(copied ? `Copied ${copied} dinner${copied === 1 ? '' : 's'} from last week` : 'Nothing to copy into open nights', copied ? 'ok' : 'error');
  }

  async function fillOpen(week) {
    const st = S.get();
    const plan = S.plan(week);
    const open = plan.days.map((d, i) => (d ? null : i)).filter((i) => i !== null);
    const picks = SG.rank(st, week, { limit: open.length });
    if (!picks.length) { U.toast('No suggestions available for open nights.', 'error'); return; }
    const ok = await U.confirm(`Fill ${picks.length} open night${picks.length === 1 ? '' : 's'} with the top suggestions? You can swap any of them afterwards.`, { title: 'Fill open nights', ok: 'Fill nights' });
    if (!ok) return;
    S.update((s) => {
      const p = S.ensurePlan(s, week);
      open.forEach((day, k) => { if (picks[k]) p.days[day] = picks[k].recipe.id; });
      p.confirmed = false;
    });
    U.toast('Open nights filled. Review and swap as needed.');
  }

  // ---- View -----------------------------------------------------------------
  F.views.planner = function (route) {
    const st = S.get();
    const ws = isWeekKey(route.args[0]) ? U.weekStartOf(route.args[0]) : U.weekStartOf();
    const plan = S.plan(ws);
    const planned = plan.days.filter(Boolean).length;
    const today = U.today();
    const prevPlan = st.plans[U.addDays(ws, -7)];
    const prevHas = !!(prevPlan && prevPlan.days.some((d) => d && st.recipes.some((r) => r.id === d)));
    const g = st.groceries[ws];
    const gItems = g ? g.items : [];
    const allChecked = gItems.length > 0 && gItems.every((i) => i.checked);

    const steps = [
      { label: 'Plan dinners', done: planned > 0 },
      { label: 'Review suggestions', done: planned === 7 },
      { label: 'Confirm plan', done: plan.confirmed },
      { label: 'Generate groceries', done: !!g },
      { label: 'Check pantry', done: !!g },
      { label: 'Shop', done: allChecked },
    ];
    const cur = steps.findIndex((s) => !s.done);

    const suggestions = SG.rank(st, ws, { limit: 2 });

    const dayCards = plan.days.map((id, i) => {
      const r = st.recipes.find((x) => x.id === id);
      const date = U.addDays(ws, i);
      const isToday = date === today;
      const warn = r ? SG.allergyWarnings(st, r) : [];
      const body = r ? `
        <div class="dinner">
          ${U.thumb(r, 'sm')}
          <div class="info">
            <b>${U.esc(r.name)}</b>
            <span>${F.recipes.totalMin(r) ? F.recipes.totalMin(r) + ' min · ' : ''}serves ${r.servings || st.household.familySize}</span>
            ${warn.length ? `<div class="warn-line" style="margin-top:4px">${U.icon('alert')} Contains ${warn.map((w) => U.esc(w.allergy)).join(', ')} — ${warn.map((w) => U.esc(w.member)).join(', ')} allergic</div>` : ''}
          </div>
        </div>
        <div class="day-actions">
          <a class="btn sm" href="#/recipes/${r.id}">${U.icon('book')} View</a>
          <button class="btn sm" data-act="plan:picker" data-week="${ws}" data-day="${i}">${U.icon('refresh')} Replace</button>
          <button class="btn sm" data-act="plan:move" data-week="${ws}" data-day="${i}">${U.icon('arrows')} Move</button>
          <button class="btn sm danger" data-act="plan:remove" data-week="${ws}" data-day="${i}">${U.icon('trash')} Remove</button>
        </div>` : `
        <div class="open-night">
          <span>Open night — leave it free or pick a dinner.</span>
          <button class="btn sm primary" data-act="plan:picker" data-week="${ws}" data-day="${i}">${U.icon('plus')} Add dinner</button>
        </div>
        ${suggestions.length ? `<div class="suggest-chips">${suggestions.map((s) => `
          <button class="chip" data-act="plan:assign" data-week="${ws}" data-day="${i}" data-recipe="${s.recipe.id}">${U.icon('sparkle')} ${U.esc(s.recipe.name)}</button>`).join('')}</div>` : ''}`;
      return `
        <article class="card day ${isToday ? 'today' : ''}" aria-label="${U.DAYS[i]}">
          <div class="day-head">
            <div><span class="name">${U.DAYS[i]}</span><span class="date">${U.fmtShort(date)}</span></div>
            ${isToday ? '<span class="badge gold">Today</span>' : r ? '<span class="badge ok">Planned</span>' : '<span class="badge">Open</span>'}
          </div>
          ${body}
        </article>`;
    }).join('');

    return `
      ${U.pageHead('Dinner planner', 'This week’s dinners', `${planned} of 7 nights planned · ${U.weekLabel(ws)}`,
        `<div class="week-nav">
           <a class="icon-btn" href="#/planner/${U.addDays(ws, -7)}" aria-label="Previous week">${U.icon('left')}</a>
           <span class="label">${U.weekLabel(ws)}</span>
           <a class="icon-btn" href="#/planner/${U.addDays(ws, 7)}" aria-label="Next week">${U.icon('right')}</a>
           ${ws !== U.weekStartOf() ? `<a class="btn sm" href="#/planner">This week</a>` : ''}
         </div>`)}

      <section class="card" style="margin-bottom:16px">
        <div class="steps" aria-label="Weekly planning workflow">
          ${steps.map((s, i) => `<div class="step ${s.done ? 'done' : i === cur ? 'current' : ''}"><span class="n">${s.done ? '✓' : i + 1}</span>${s.label}</div>`).join('')}
        </div>
        <div class="divider"></div>
        <div class="btn-row">
          ${planned < 7 && prevHas ? `<button class="btn sm" data-act="plan:copy" data-week="${ws}">${U.icon('copy')} Copy last week</button>` : ''}
          ${planned < 7 && suggestions.length ? `<button class="btn sm" data-act="plan:fill" data-week="${ws}">${U.icon('sparkle')} Fill open nights</button>` : ''}
          ${planned > 0 ? `<button class="btn sm ${plan.confirmed ? 'ghost' : ''}" data-act="plan:confirm" data-week="${ws}">${U.icon('check')} ${plan.confirmed ? 'Plan confirmed' : 'Confirm plan'}</button>` : ''}
          ${planned > 0 ? `<button class="btn sm primary" data-act="plan:groc" data-week="${ws}">${U.icon('cart')} Generate grocery list</button>` : ''}
          ${!planned ? `<span class="muted small">Start by adding a dinner to any night. Leaving nights empty is fine.</span>` : ''}
        </div>
      </section>

      <div class="days">${dayCards}</div>`;
  };

  // ---- Actions -----------------------------------------------------------
  F.register('click', {
    'plan:picker': (el) => openPicker(el.dataset.week, +el.dataset.day),
    'plan:tab': (el) => { picker.tab = el.dataset.tab; refreshPicker(); },
    'plan:assign': (el) => P.assign(el.dataset.week, +el.dataset.day, el.dataset.recipe),
    'plan:remove': async (el) => {
      const week = el.dataset.week, day = +el.dataset.day;
      const r = S.recipe(S.plan(week).days[day]);
      const ok = await U.confirm(`Remove ${r ? r.name : 'this dinner'} from ${U.DAYS[day]}? The night will be left open.`, { title: 'Remove dinner', ok: 'Remove', danger: true });
      if (ok) { P.setDay(week, day, null); U.toast('Night left open'); }
    },
    'plan:move': (el) => openMove(el.dataset.week, +el.dataset.day),
    'plan:moveto': (el) => {
      const week = el.dataset.week, from = +el.dataset.from, to = +el.dataset.to;
      S.update((st) => {
        const p = S.ensurePlan(st, week);
        [p.days[from], p.days[to]] = [p.days[to], p.days[from]];
        p.confirmed = false;
      });
      U.closeModal();
      U.toast(`Moved to ${U.DAYS[to]}`);
    },
    'plan:copy': (el) => copyLastWeek(el.dataset.week),
    'plan:fill': (el) => fillOpen(el.dataset.week),
    'plan:quick': (el) => P.addToNextOpen(el.dataset.week, el.dataset.recipe),
    'plan:confirm': (el) => {
      const week = el.dataset.week;
      S.update((st) => { const p = S.ensurePlan(st, week); p.confirmed = !p.confirmed; });
      U.toast(S.plan(week).confirmed ? 'Weekly plan confirmed' : 'Plan unlocked for changes');
    },
    'plan:groc': (el) => {
      const week = el.dataset.week;
      if (!S.plan(week).days.some(Boolean)) { U.toast('Plan at least one dinner first.', 'error'); return; }
      F.lists.build(week);
      location.hash = '#/shopping';
    },
  });
  F.register('input', {
    'plan:search': (el) => { picker.q = el.value; refreshPickerList(); },
  });
})();
