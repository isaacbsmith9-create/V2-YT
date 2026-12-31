/* Application state: persisted to localStorage on every change. Views subscribe and re-render. */
(function () {
  const F = window.FMHQ;
  const KEY = 'family-meal-hq.v1';
  const listeners = [];

  const blank = () => ({
    version: 1,
    household: { name: 'Our Family', familySize: 4 },
    members: [],     // {id, name, favorites[], dislikes[], allergies[], diet[], likes[], avoids[]}
    recipes: [],     // {id, name, image, ingredients[{qty,unit,name,note}], instructions[], prepMin, cookMin, servings, categories[], tags[], notes, favorite, sourceUrl, createdAt, updatedAt}
    plans: {},       // weekStart -> {days: [recipeId|null x7], confirmed}
    groceries: {},   // weekStart -> {items[], covered[], generatedAt}
    pantry: [],      // {id, name, qty, unit, category, expires, low}
    updatedAt: 0,
  });

  function normalize(d) {
    const b = blank();
    const out = Object.assign(b, d || {});
    out.household = Object.assign(b.household, (d && d.household) || {});
    ['members', 'recipes', 'pantry'].forEach((k) => { if (!Array.isArray(out[k])) out[k] = []; });
    if (!out.plans || typeof out.plans !== 'object') out.plans = {};
    if (!out.groceries || typeof out.groceries !== 'object') out.groceries = {};
    return out;
  }

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      return raw ? normalize(JSON.parse(raw)) : blank();
    } catch (e) {
      console.error('Could not read saved data', e);
      F.util && F.util.toast && F.util.toast('Saved data could not be read. Starting fresh.', 'error');
      return blank();
    }
  }

  let state = load();

  function save() {
    try {
      state.updatedAt = Date.now();
      localStorage.setItem(KEY, JSON.stringify(state));
      return true;
    } catch (e) {
      F.util.toast('Storage is full. Remove a large recipe photo to keep saving.', 'error');
      return false;
    }
  }
  function emit() { listeners.forEach((fn) => fn(state)); }

  F.store = {
    get: () => state,
    update(fn) { fn(state); save(); emit(); },
    subscribe(fn) { listeners.push(fn); },
    recipe: (id) => state.recipes.find((r) => r.id === id) || null,
    // Plans are created lazily; read helper never mutates.
    plan(week) { return state.plans[week] || { days: Array(7).fill(null), confirmed: false }; },
    // Call inside update(): returns a mutable plan for the week.
    ensurePlan(st, week) {
      if (!st.plans[week]) st.plans[week] = { days: Array(7).fill(null), confirmed: false };
      return st.plans[week];
    },
    bytes: () => new Blob([JSON.stringify(state)]).size,
    exportText() {
      return JSON.stringify({ app: 'Family Meal HQ', version: 1, exportedAt: new Date().toISOString(), data: state }, null, 2);
    },
    importText(text) {
      const parsed = JSON.parse(text);
      const data = parsed && parsed.data ? parsed.data : parsed;
      if (!data || !Array.isArray(data.recipes) || !data.household) {
        throw new Error('This file is not a Family Meal HQ backup.');
      }
      state = normalize(data);
      save();
      emit();
    },
    reset() { state = blank(); save(); emit(); },
  };
})();
