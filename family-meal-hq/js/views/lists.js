/* Shopping list and pantry: generate and maintain the grocery list; manage household inventory. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const X = F.units;
  const S = F.store;
  const G = F.grocery;
  const SG = F.suggest;

  const UNITS = ['', 'tsp', 'tbsp', 'cup', 'fl oz', 'oz', 'lb', 'g', 'kg', 'ml', 'l', 'clove', 'can', 'slice', 'piece', 'bunch', 'head', 'package', 'pinch', 'bag', 'stick', 'jar', 'bottle'];
  const unitSelect = (val) => `<select class="select" name="unit" aria-label="Unit">${UNITS.map((u) => `<option value="${U.esc(u)}" ${u === (val || '') ? 'selected' : ''}>${u || 'whole / none'}</option>`).join('')}</select>`;
  const catSelect = (val) => `<select class="select" name="category" aria-label="Category">${X.CATEGORIES.map((c) => `<option ${c === (val || 'Other') ? 'selected' : ''}>${U.esc(c)}</option>`).join('')}</select>`;
  const qtyText = (it) => (it.qty == null ? '' : `${U.fmtNum(it.qty)}${it.unit ? ' ' + it.unit : ''}`);

  let pan = { q: '', cat: '' };

  // ---- Shopping list ---------------------------------------------------
  F.lists = {
    build(week) {
      let res = null;
      S.update((st) => { res = G.generate(st, week); st.groceries[week] = res; });
      const n = res.items.filter((i) => !i.manual).length;
      U.toast(`List ready · ${n} item${n === 1 ? '' : 's'}${res.covered.length ? ` · ${res.covered.length} covered by pantry` : ''}`);
      return res;
    },
  };

  function itemRow(it) {
    return `
      <div class="item ${it.checked ? 'checked' : ''}" data-id="${it.id}">
        <button class="tick" data-act="sh:toggle" data-id="${it.id}" aria-pressed="${it.checked}" aria-label="${it.checked ? 'Unmark' : 'Mark'} ${U.esc(it.name)} as bought">${U.icon('check')}</button>
        <div class="body">
          <div class="nm">${U.esc(it.name)} ${it.stale ? '<span class="badge">No longer in plan</span>' : ''} ${it.manual ? '<span class="badge gold">Added</span>' : ''}</div>
          <div class="sub">${[it.sources && it.sources.length ? 'for ' + it.sources.join(', ') : '', it.note].filter(Boolean).map(U.esc).join(' · ')}</div>
        </div>
        <span class="qty">${U.esc(qtyText(it))}</span>
        <div class="acts">
          <button class="icon-btn" data-act="sh:edit" data-id="${it.id}" aria-label="Edit ${U.esc(it.name)}">${U.icon('edit')}</button>
          <button class="icon-btn danger" data-act="sh:remove" data-id="${it.id}" aria-label="Remove ${U.esc(it.name)}">${U.icon('x')}</button>
        </div>
      </div>`;
  }

  F.views.shopping = function () {
    const st = S.get();
    const ws = U.weekStartOf();
    const g = st.groceries[ws];
    const planned = S.plan(ws).days.filter(Boolean).length;
    const actions = `
      ${g ? `<button class="btn sm" data-act="groc:build" data-week="${ws}">${U.icon('refresh')} Regenerate</button>` : ''}
      <button class="btn sm" data-act="sh:add">${U.icon('plus')} Add item</button>`;
    if (!g) {
      return `${U.pageHead('Shopping list', 'Grocery list', U.weekLabel(ws), actions)}
        ${U.empty('cart', 'No list for this week yet',
          planned ? `Build it from the ${planned} planned dinner${planned === 1 ? '' : 's'}. Anything already in your pantry is left off.`
            : 'Plan at least one dinner first. The list is built from the planner.',
          planned
            ? `<button class="btn primary" data-act="groc:build" data-week="${ws}">${U.icon('refresh')} Build from this week</button>`
            : `<a class="btn primary" href="#/planner/${ws}">${U.icon('calendar')} Open planner</a>`)}`;
    }
    const items = g.items;
    const total = items.length;
    const done = items.filter((i) => i.checked).length;
    const pct = total ? Math.round((done / total) * 100) : 0;
    const anyChecked = done > 0;

    const groups = X.CATEGORIES.map((cat) => {
      const rows = items.filter((i) => (i.category || 'Other') === cat);
      if (!rows.length) return '';
      return `<div class="cat-title"><span>${U.esc(cat)}</span><span>${rows.filter((r) => r.checked).length}/${rows.length}</span></div>
        <div class="card flush">${rows.map(itemRow).join('')}</div>`;
    }).join('');

    return `
      ${U.pageHead('Shopping list', 'Grocery list', `${U.weekLabel(ws)} · generated ${new Date(g.generatedAt).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })}`,
        actions)}
      <section class="card progress-card" style="margin-bottom:18px">
        <div class="ring" style="--p:${pct}"><div class="ring-inner">${pct}%</div></div>
        <div class="txt">
          <b style="font-size:1.05rem">${done} of ${total} bought</b>
          <div class="muted small">${total - done ? `${total - done} to go` : 'Everything’s in the cart'}</div>
          <div class="progress" style="margin-top:10px"><i style="width:${pct}%"></i></div>
        </div>
        ${anyChecked ? `<div class="btn-row" style="flex-direction:column;align-items:stretch">
            <button class="btn sm primary" data-act="sh:stock">${U.icon('jar')} Stock pantry</button>
            <button class="btn sm ghost" data-act="sh:clear">Clear bought</button></div>` : ''}
      </section>
      ${total ? groups : `<div class="card empty"><p class="muted">Nothing needs buying — your pantry covers this week.</p></div>`}
      ${g.covered && g.covered.length ? `
        <div class="cat-title" style="margin-top:26px"><span>Covered by your pantry</span><span>${g.covered.length}</span></div>
        <div class="card flush">${g.covered.map((c) => `<div class="item"><div class="body"><div class="nm" style="color:var(--muted)">${U.esc(c.name)}</div><div class="sub">${U.esc(c.note)}</div></div>${U.icon('check')}</div>`).join('')}</div>` : ''}
      <p class="tiny muted" style="margin-top:18px">Regenerating keeps items you added, and items you ticked off, so nothing disappears mid-shop.</p>`;
  };

  function itemForm(it) {
    return `
      <form data-form="sh-item" novalidate>
        <input type="hidden" name="id" value="${it ? it.id : ''}">
        <div class="field" data-field="name"><label>Item</label>
          <input class="input" name="name" required placeholder="e.g. Paper towels" value="${U.esc(it ? it.name : '')}"><span class="err">Enter an item name.</span></div>
        <div class="grid-form">
          <div class="field" data-field="qty"><label>Quantity</label>
            <input class="input" name="qty" inputmode="decimal" placeholder="Optional" value="${it && it.qty != null ? U.fmtNum(it.qty) : ''}"><span class="err">Enter a number, or leave blank.</span></div>
          <div class="field"><label>Unit</label>${unitSelect(it ? it.unit : '')}</div>
          <div class="field full"><label>Category</label>${catSelect(it ? it.category : 'Other')}</div>
        </div>
        <div class="btn-row end"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">${it ? 'Save item' : 'Add to list'}</button></div>
      </form>`;
  }

  function editItem(id) {
    const ws = U.weekStartOf();
    const it = (S.get().groceries[ws]?.items || []).find((i) => i.id === id);
    if (!it) return;
    U.openModal(itemForm(it), { title: 'Edit item' });
  }

  // ---- Pantry ----------------------------------------------------------
  function pantryRow(p) {
    const badges = [
      U.isExpired(p) ? '<span class="badge warn">Expired</span>' : U.expiringSoon(p) ? '<span class="badge gold">Expires soon</span>' : '',
      p.low ? '<span class="badge warn">Running low</span>' : '',
    ].join('');
    return `
      <div class="item">
        <div class="body">
          <div class="nm">${U.esc(p.name)} ${badges}</div>
          <div class="sub">${p.expires ? 'Use by ' + U.fmtShort(p.expires) : 'No expiry set'}</div>
        </div>
        <span class="qty">${p.qty == null ? 'In stock' : U.esc(qtyText(p))}</span>
        <div class="acts">
          <button class="icon-btn ${p.low ? 'on' : ''}" data-act="pan:low" data-id="${p.id}" aria-pressed="${!!p.low}" aria-label="${p.low ? 'Clear running low' : 'Mark running low'}">${U.icon('flag')}</button>
          <button class="icon-btn" data-act="pan:edit" data-id="${p.id}" aria-label="Edit ${U.esc(p.name)}">${U.icon('edit')}</button>
          <button class="icon-btn danger" data-act="pan:remove" data-id="${p.id}" aria-label="Remove ${U.esc(p.name)}">${U.icon('x')}</button>
        </div>
      </div>`;
  }

  function usageSection(st) {
    const ws = U.weekStartOf();
    const weeks = [ws, U.addDays(ws, 7)];
    const upcoming = [];
    weeks.forEach((w) => S.plan(w).days.forEach((id) => {
      const r = st.recipes.find((x) => x.id === id);
      if (r) upcoming.push(r);
    }));
    if (!upcoming.length) return `<div class="card"><p class="muted small">Plan dinners this week or next and this panel shows what your pantry already covers.</p></div>`;
    const have = new Set(st.pantry.filter((p) => !U.isExpired(p)).map((p) => X.normName(p.name)));
    return `<div class="list">${upcoming.map((r) => {
      const names = r.ingredients.map((i) => i.name);
      const used = names.filter((n) => have.has(X.normName(n)));
      const pct = names.length ? Math.round((used.length / names.length) * 100) : 0;
      return `<a class="item" href="#/recipes/${r.id}" style="color:inherit">
        <div class="body"><div class="nm">${U.esc(r.name)}</div>
          <div class="sub">${used.length ? 'Uses pantry: ' + used.map(U.esc).join(', ') : 'Nothing from the pantry yet'}</div></div>
        <span class="badge ${pct === 100 ? 'ok' : pct ? 'gold' : ''}">${pct}%</span></a>`;
    }).join('')}</div>`;
  }

  F.views.pantry = function () {
    const st = S.get();
    const list = st.pantry;
    const low = list.filter((p) => p.low).length;
    const soon = list.filter((p) => U.expiringSoon(p)).length;
    const expired = list.filter((p) => U.isExpired(p)).length;
    const needle = pan.q.trim().toLowerCase();
    const shown = list.filter((p) => (!pan.cat || (p.category || 'Other') === pan.cat) && (!needle || p.name.toLowerCase().includes(needle)));
    const cats = [...new Set(list.map((p) => p.category || 'Other'))].sort();
    const groups = X.CATEGORIES.map((cat) => {
      const rows = shown.filter((p) => (p.category || 'Other') === cat).sort((a, b) => a.name.localeCompare(b.name));
      return rows.length ? `<div class="cat-title"><span>${U.esc(cat)}</span><span>${rows.length}</span></div><div class="card flush">${rows.map(pantryRow).join('')}</div>` : '';
    }).join('');

    return `
      ${U.pageHead('Pantry', 'Household pantry', 'Track what you have, what’s running low and what expires soon.',
        `<button class="btn sm" data-act="pan:deduct">${U.icon('arrows')} Use this week’s dinners</button>
         <button class="btn sm primary" data-act="pan:add">${U.icon('plus')} Add item</button>`)}
      <div class="stats" style="margin-bottom:16px">
        <div class="stat"><b>${list.length}</b><span>Items</span></div>
        <div class="stat ${low ? 'warn' : ''}"><b>${low}</b><span>Running low</span></div>
        <div class="stat ${soon ? 'warn' : ''}"><b>${soon}</b><span>Expiring in 3 days</span></div>
        <div class="stat ${expired ? 'warn' : ''}"><b>${expired}</b><span>Expired</span></div>
      </div>

      ${list.length ? `
        <div class="row" style="margin-bottom:12px">
          <div class="grow" style="position:relative">
            <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--muted)">${U.icon('search')}</span>
            <input class="input" type="search" style="padding-left:40px" placeholder="Search pantry" value="${U.esc(pan.q)}" data-input="pan:search" aria-label="Search pantry">
          </div>
        </div>
        <div class="chips scroll" style="margin-bottom:12px">
          <button class="chip ${!pan.cat ? 'on' : ''}" data-act="pan:cat" data-cat="">All</button>
          ${cats.map((c) => `<button class="chip ${pan.cat === c ? 'on' : ''}" data-act="pan:cat" data-cat="${U.esc(c)}">${U.esc(c)}</button>`).join('')}
        </div>
        ${shown.length ? groups : `<div class="card empty"><p class="muted">No pantry items match.</p></div>`}`
        : U.empty('jar', 'Your pantry is empty', 'Add what you already have, like flour, rice, canned tomatoes or chicken in the freezer. Suggestions and the grocery list will skip what you have.',
          `<button class="btn primary" data-act="pan:add">${U.icon('plus')} Add first item</button>`)}

      <div style="margin-top:26px">
        <div class="card-head"><h2>${U.icon('calendar')} Upcoming dinners</h2></div>
        ${usageSection(st)}
      </div>`;
  };

  function pantryForm(p) {
    return `
      <form data-form="pan-item" novalidate>
        <input type="hidden" name="id" value="${p ? p.id : ''}">
        <div class="field" data-field="name"><label>Ingredient</label>
          <input class="input" name="name" required placeholder="e.g. Basmati rice" value="${U.esc(p ? p.name : '')}"><span class="err">Enter an ingredient name.</span></div>
        <div class="grid-form">
          <div class="field" data-field="qty"><label>Quantity on hand</label>
            <input class="input" name="qty" inputmode="decimal" placeholder="Blank = plenty" value="${p && p.qty != null ? U.fmtNum(p.qty) : ''}"><span class="err">Enter a number, or leave blank.</span></div>
          <div class="field"><label>Unit</label>${unitSelect(p ? p.unit : '')}</div>
          <div class="field"><label>Category</label>${catSelect(p ? p.category : '')}</div>
          <div class="field" data-field="expires"><label>Expires</label>
            <input class="input" type="date" name="expires" value="${p && p.expires ? p.expires : ''}"><span class="err">Enter a valid date.</span></div>
          <div class="field full"><label class="check"><input type="checkbox" name="low" ${p && p.low ? 'checked' : ''}> Running low — include in the grocery list</label></div>
        </div>
        <div class="btn-row end"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">${p ? 'Save' : 'Add to pantry'}</button></div>
      </form>`;
  }

  function showFieldErrors(form, errs) {
    form.querySelectorAll('.field').forEach((f) => f.classList.remove('error'));
    Object.keys(errs).forEach((k) => { const f = form.querySelector(`[data-field="${k}"]`); if (f) f.classList.add('error'); });
    const first = form.querySelector('.field.error input');
    if (first) first.focus();
  }

  // ---- Deduction --------------------------------------------------------
  function openDeduct() {
    const ws = U.weekStartOf();
    const st = S.get();
    const changes = G.deductPlan(st, ws);
    if (!changes.length) { U.toast('No pantry items match this week’s dinners.', 'error'); return; }
    const rows = changes.map((c) => `<tr><td>${U.esc(c.name)}</td><td>${U.fmtNum(c.before)} → ${c.after <= 0 ? 'out' : U.fmtNum(c.after)} ${U.esc(c.unit)}</td></tr>`).join('');
    U.openModal(`
      <p class="muted small" style="margin-bottom:12px">These amounts will be taken out of your pantry for this week’s dinners. Nothing changes until you confirm.</p>
      <table class="table-simple" style="margin-bottom:16px"><tbody>${rows}</tbody></table>
      <div class="btn-row end"><button class="btn ghost" data-close>Cancel</button><button class="btn primary" data-act="pan:applyDeduct">Apply to pantry</button></div>`,
      { title: 'Use this week’s dinners' });
  }

  // ---- Actions ---------------------------------------------------------
  F.register('click', {
    'groc:build': (el) => { F.lists.build(el.dataset.week); },
    'sh:toggle': (el) => {
      const ws = U.weekStartOf();
      S.update((st) => { const it = st.groceries[ws].items.find((i) => i.id === el.dataset.id); if (it) it.checked = !it.checked; });
    },
    'sh:remove': async (el) => {
      const ws = U.weekStartOf();
      const it = (S.get().groceries[ws]?.items || []).find((i) => i.id === el.dataset.id);
      if (!it) return;
      const ok = await U.confirm(`Remove “${it.name}” from the list?`, { title: 'Remove item', ok: 'Remove', danger: true });
      if (ok) S.update((st) => { st.groceries[ws].items = st.groceries[ws].items.filter((i) => i.id !== it.id); });
    },
    'sh:edit': (el) => editItem(el.dataset.id),
    'sh:add': () => U.openModal(itemForm(null), { title: 'Add to list' }),
    'sh:clear': async () => {
      const ws = U.weekStartOf();
      const n = (S.get().groceries[ws]?.items || []).filter((i) => i.checked).length;
      if (!n) return;
      const ok = await U.confirm(`Remove ${n} bought item${n === 1 ? '' : 's'} from the list?`, { title: 'Clear bought items', ok: 'Clear', danger: true });
      if (ok) S.update((st) => { st.groceries[ws].items = st.groceries[ws].items.filter((i) => !i.checked); });
    },
    'sh:stock': async () => {
      const ws = U.weekStartOf();
      const bought = (S.get().groceries[ws]?.items || []).filter((i) => i.checked && i.qty != null);
      const ok = await U.confirm(`Add ${bought.length || 'the'} bought item${bought.length === 1 ? '' : 's'} to your pantry? Quantities are added to anything already there.`, { title: 'Stock pantry', ok: 'Add to pantry' });
      if (!ok) return;
      let added = 0;
      S.update((st) => {
        const items = (st.groceries[ws]?.items || []).filter((i) => i.checked);
        items.forEach((it) => {
          const key = X.groupKey(it.name, it.unit);
          const f = X.info(it.unit).factor;
          const existing = st.pantry.find((p) => X.groupKey(p.name, p.unit) === key);
          if (existing && existing.qty != null) {
            existing.qty = Math.round((existing.qty + (it.qty * f) / X.info(existing.unit).factor) * 100) / 100;
            existing.low = false;
          } else if (!existing) {
            st.pantry.push({ id: U.uid(), name: it.name, qty: it.qty, unit: it.unit, category: it.category || 'Other', expires: '', low: false });
          }
          added++;
        });
      });
      U.toast(`Pantry updated with ${added} item${added === 1 ? '' : 's'}`);
    },

    'pan:add': () => U.openModal(pantryForm(null), { title: 'Add pantry item' }),
    'pan:edit': (el) => {
      const p = S.get().pantry.find((x) => x.id === el.dataset.id);
      if (p) U.openModal(pantryForm(p), { title: 'Edit pantry item' });
    },
    'pan:low': (el) => {
      S.update((st) => { const p = st.pantry.find((x) => x.id === el.dataset.id); if (p) p.low = !p.low; });
      U.toast('Pantry updated');
    },
    'pan:remove': async (el) => {
      const p = S.get().pantry.find((x) => x.id === el.dataset.id);
      if (!p) return;
      const ok = await U.confirm(`Remove “${p.name}” from the pantry?`, { title: 'Remove pantry item', ok: 'Remove', danger: true });
      if (ok) S.update((st) => { st.pantry = st.pantry.filter((x) => x.id !== p.id); });
    },
    'pan:cat': (el) => { pan.cat = el.dataset.cat; F.render(); },
    'pan:deduct': () => openDeduct(),
    'pan:applyDeduct': () => {
      const ws = U.weekStartOf();
      let n = 0;
      S.update((st) => { const ch = G.deductPlan(st, ws); n = ch.length; G.applyDeduction(st, ch); });
      U.closeModal();
      U.toast(`Pantry updated · ${n} item${n === 1 ? '' : 's'} adjusted`);
    },
  });

  F.register('input', {
    'pan:search': (el) => {
      pan.q = el.value;
      // Keep focus: re-render the view but restore the caret.
      const pos = el.selectionStart;
      F.render();
      const again = document.querySelector('[data-input="pan:search"]');
      if (again) { again.focus(); try { again.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } }
    },
  });

  F.register('submit', {
    'sh-item': (form) => {
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      const qtyRaw = String(fd.get('qty') || '').trim();
      const qty = qtyRaw ? U.parseQty(qtyRaw) : null;
      const errs = {};
      if (!name) errs.name = 1;
      if (qtyRaw && qty == null) errs.qty = 1;
      if (Object.keys(errs).length) { showFieldErrors(form, errs); return; }
      const id = String(fd.get('id') || '');
      const unit = X.canon(fd.get('unit') || '');
      const category = String(fd.get('category') || 'Other');
      const ws = U.weekStartOf();
      S.update((st) => {
        if (!st.groceries[ws]) st.groceries[ws] = { items: [], covered: [], generatedAt: Date.now() };
        const items = st.groceries[ws].items;
        if (id) {
          const it = items.find((i) => i.id === id);
          if (it) Object.assign(it, { name, qty, unit, category });
        } else {
          items.push({ id: U.uid(), key: '', name, qty, unit, category, checked: false, manual: true, sources: [], note: '' });
        }
      });
      U.closeModal();
      U.toast(id ? 'Item updated' : 'Added to list');
    },
    'pan-item': (form) => {
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      const qtyRaw = String(fd.get('qty') || '').trim();
      const qty = qtyRaw ? U.parseQty(qtyRaw) : null;
      const expires = String(fd.get('expires') || '');
      const errs = {};
      if (!name) errs.name = 1;
      if (qtyRaw && (qty == null || qty < 0)) errs.qty = 1;
      if (expires && !/^\d{4}-\d{2}-\d{2}$/.test(expires)) errs.expires = 1;
      if (Object.keys(errs).length) { showFieldErrors(form, errs); return; }
      const id = String(fd.get('id') || '');
      const data = {
        name, qty, unit: X.canon(fd.get('unit') || ''), category: String(fd.get('category') || 'Other'),
        expires, low: !!fd.get('low'),
      };
      S.update((st) => {
        if (id) {
          const p = st.pantry.find((x) => x.id === id);
          if (p) Object.assign(p, data);
        } else {
          st.pantry.push({ id: U.uid(), ...data });
        }
      });
      U.closeModal();
      U.toast(id ? 'Pantry item updated' : 'Added to pantry');
    },
  });
  // Shared helper for other views that need the week's list.
  F.lists.itemsFor = (week) => (S.get().groceries[week] || {}).items || [];
  F.lists.SG = SG;
})();
