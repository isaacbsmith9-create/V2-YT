/* Grocery engine: combine planned recipes, subtract the pantry, regenerate without losing work. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const X = F.units;
  const G = (F.grocery = {});

  const roundTo = (x, step) => Math.max(step, Math.round(x / step) * step);

  // Turn a base amount (ml, g or a count) into a friendly display amount.
  G.display = (kind, unit, base) => {
    if (kind === 'vol') {
      if (base >= 118) return { qty: roundTo(base / 236.588, 0.25), unit: 'cup' };
      if (base >= 7.4) return { qty: roundTo(base / 14.7868, 0.25), unit: 'tbsp' };
      return { qty: roundTo(base / 4.92892, 0.25), unit: 'tsp' };
    }
    if (kind === 'wt') {
      if (base >= 400) return { qty: roundTo(base / 453.592, 0.25), unit: 'lb' };
      if (base >= 28.35) return { qty: roundTo(base / 28.3495, 0.5), unit: 'oz' };
      return { qty: Math.round(base), unit: 'g' };
    }
    return { qty: Math.round(base * 100) / 100, unit: unit || '' };
  };

  // Combine every planned recipe for the week (scaled to the family size).
  G.needs = (state, week) => {
    const plan = state.plans[week];
    if (!plan) return [];
    const fam = state.household.familySize || 4;
    const map = new Map();
    plan.days.forEach((id) => {
      const r = state.recipes.find((x) => x.id === id);
      if (!r) return;
      const scale = fam / (r.servings || fam);
      r.ingredients.forEach((ing) => {
        if (!ing.name) return;
        const info = X.info(ing.unit);
        const key = X.groupKey(ing.name, ing.unit);
        let n = map.get(key);
        if (!n) {
          n = { key, name: ing.name.trim(), kind: info.kind, unit: info.unit, base: 0, unknown: false, sources: [] };
          map.set(key, n);
        }
        if (!n.sources.includes(r.name)) n.sources.push(r.name);
        if (ing.qty == null) n.unknown = true;
        else n.base += ing.qty * scale * info.factor;
      });
    });
    return [...map.values()].map((n) => {
      const d = G.display(n.kind, n.unit, n.base);
      return { ...n, qty: n.base === 0 && n.unknown ? null : d.qty, unitLabel: d.unit, category: X.categoryFor(n.name) };
    });
  };

  // What the pantry already holds for one need (only non-expired, compatible units).
  G.coverage = (state, key) => {
    let avail = 0, inStock = false, low = false;
    state.pantry.forEach((p) => {
      if (X.groupKey(p.name, p.unit) !== key || U.isExpired(p)) return;
      if (p.low) low = true;
      if (p.qty == null) { inStock = true; return; }
      avail += p.qty * X.info(p.unit).factor;
    });
    return { avail, inStock, low };
  };

  // Build the list. Keeps checked and manual items; stale checked items are kept (flagged) so nothing vanishes mid-shop.
  G.generate = (state, week) => {
    const prev = (state.groceries[week] && state.groceries[week].items) || [];
    const byKey = new Map(prev.filter((i) => !i.manual && i.key).map((i) => [i.key, i]));
    const items = [];
    const covered = [];

    G.needs(state, week).forEach((n) => {
      const old = byKey.get(n.key);
      byKey.delete(n.key);
      const cov = G.coverage(state, n.key);
      if (cov.inStock && (n.qty == null || n.base > 0)) { covered.push({ name: n.name, note: 'In stock' }); return; }
      let qty = n.qty;
      let unit = n.unitLabel;
      let note = '';
      if (n.qty != null) {
        const remaining = n.base - cov.avail;
        if (remaining <= 1e-9) { covered.push({ name: n.name, note: 'Pantry has enough' }); return; }
        if (cov.avail > 0) {
          const d = G.display(n.kind, n.unit, remaining);
          qty = d.qty; unit = d.unit;
          note = `Pantry has ${G.fmtBase(n.kind, n.unit, cov.avail)}`;
        }
      }
      if (cov.low) note = note ? `${note} · pantry running low` : 'Pantry running low';
      items.push({
        id: old ? old.id : U.uid(), key: n.key, name: n.name, qty, unit, category: n.category,
        checked: old ? !!old.checked : false, manual: false, sources: n.sources, note,
      });
    });
    // Previously generated items no longer needed: keep only the ones already ticked off.
    byKey.forEach((old) => { if (old.checked) items.push({ ...old, stale: true }); });
    prev.filter((i) => i.manual).forEach((i) => items.push(i));
    return { items, covered, generatedAt: Date.now() };
  };

  G.fmtBase = (kind, unit, base) => {
    const d = G.display(kind, unit, base);
    return `${U.fmtNum(d.qty)}${d.unit ? ' ' + d.unit : ''}`.trim();
  };

  // Pantry deductions for a week's dinners: list of proposed changes (not applied).
  G.deductPlan = (state, week) => {
    const changes = [];
    G.needs(state, week).forEach((n) => {
      if (n.base <= 0) return;
      let remaining = n.base;
      state.pantry.forEach((p) => {
        if (remaining <= 1e-9 || p.qty == null || U.isExpired(p)) return;
        if (X.groupKey(p.name, p.unit) !== n.key) return;
        const f = X.info(p.unit).factor;
        const have = p.qty * f;
        const use = Math.min(have, remaining);
        remaining -= use;
        const after = Math.max(0, Math.round(((have - use) / f) * 100) / 100);
        changes.push({ pantryId: p.id, name: p.name, unit: p.unit, before: p.qty, after, used: Math.round((p.qty - after) * 100) / 100 });
      });
    });
    return changes;
  };
  G.applyDeduction = (st, changes) => {
    changes.forEach((c) => {
      const p = st.pantry.find((x) => x.id === c.pantryId);
      if (!p) return;
      if (c.after <= 0) st.pantry = st.pantry.filter((x) => x.id !== p.id);
      else p.qty = c.after;
    });
  };
})();
