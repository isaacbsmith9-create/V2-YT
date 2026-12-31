/* Family preferences: members, favourites, dislikes, allergies (hard blocks), diets, ingredient likes/avoids. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const S = F.store;
  const R = F.recipes;

  const splitList = (s) => String(s || '').split(',').map((x) => x.trim()).filter(Boolean)
    .filter((x, i, a) => a.findIndex((y) => y.toLowerCase() === x.toLowerCase()) === i);
  const initials = (n) => (n || '?').trim().split(/\s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase();

  function memberForm(m) {
    const diets = new Set((m && m.diet) || []);
    return `
      <form data-form="member-form" novalidate>
        <input type="hidden" name="id" value="${m ? m.id : ''}">
        <div class="field" data-field="name"><label>Name</label>
          <input class="input" name="name" required maxlength="40" placeholder="e.g. Maya" value="${U.esc(m ? m.name : '')}"><span class="err">Enter a name.</span></div>
        <div class="field"><label>Favourite meals</label>
          <input class="input" name="favorites" placeholder="Comma-separated, e.g. Spaghetti Bolognese, Chicken Fajita Tacos" value="${U.esc((m && m.favorites || []).join(', '))}">
          <span class="hint">Use the exact recipe name to get the ranking boost.</span></div>
        <div class="field"><label>Dislikes</label>
          <input class="input" name="dislikes" placeholder="e.g. mushrooms, cilantro" value="${U.esc((m && m.dislikes || []).join(', '))}">
          <span class="hint">Lowers a recipe’s ranking. Recipes still appear.</span></div>
        <div class="field callout-allergy"><label style="color:#F2B8A8">Allergies — always blocked</label>
          <input class="input" name="allergies" placeholder="e.g. peanut, shellfish, dairy" value="${U.esc((m && m.allergies || []).join(', '))}">
          <span class="hint">Recipes containing an allergen are removed from suggestions and flagged in the planner. Allergies are never treated as dislikes.</span></div>
        <div class="field"><span class="label">Diet</span>
          <div class="check-grid">${R.DIETS.map((d) => `<label class="check tile"><input type="checkbox" name="diet" value="${d}" ${diets.has(d) ? 'checked' : ''}> ${d}</label>`).join('')}</div></div>
        <div class="grid-form">
          <div class="field"><label>Ingredients they like</label>
            <input class="input" name="likes" placeholder="e.g. garlic, lemon" value="${U.esc((m && m.likes || []).join(', '))}"></div>
          <div class="field"><label>Ingredients to avoid</label>
            <input class="input" name="avoids" placeholder="e.g. olives" value="${U.esc((m && m.avoids || []).join(', '))}"></div>
        </div>
        <div class="btn-row end"><button type="button" class="btn ghost" data-close>Cancel</button><button class="btn primary" type="submit">${m ? 'Save' : 'Add member'}</button></div>
      </form>`;
  }

  function chips(list, cls = '') {
    return list && list.length ? list.map((x) => `<span class="chip static ${cls}">${U.esc(x)}</span>`).join('') : '<span class="tiny muted">None</span>';
  }

  F.views.family = function () {
    const st = S.get();
    const actions = `<button class="btn primary" data-act="fam:add">${U.icon('plus')} Add family member</button>`;
    if (!st.members.length) {
      return `${U.pageHead('Family preferences', 'Who’s eating?', 'Add each person’s favourites, dislikes and allergies. Suggestions and the planner use them.', actions)}
        ${U.empty('users', 'No family members yet', 'Add everyone who eats dinner at home. Allergies you add here are checked against every recipe.',
          `<button class="btn primary" data-act="fam:add">${U.icon('plus')} Add a family member</button>`)}`;
    }
    const allergies = {};
    st.members.forEach((m) => (m.allergies || []).forEach((a) => { (allergies[a.toLowerCase()] = allergies[a.toLowerCase()] || []).push(m.name); }));
    const allergyKeys = Object.keys(allergies);
    return `
      ${U.pageHead('Family preferences', 'Who’s eating?', `${st.members.length} member${st.members.length === 1 ? '' : 's'} · shared across the household`, actions)}
      ${allergyKeys.length ? `<div class="alert" style="margin-bottom:16px">${U.icon('shield')}<div><b>Household allergies:</b> ${allergyKeys.map((a) => `${U.esc(a)} (${allergies[a].map(U.esc).join(', ')})`).join(' · ')}. Matching recipes are blocked from suggestions.</div></div>` : ''}
      <div class="grid cards" style="grid-template-columns:repeat(auto-fill,minmax(290px,1fr))">
        ${st.members.map((m) => `
          <article class="card member">
            <div class="member-head">
              <div class="avatar" aria-hidden="true">${U.esc(initials(m.name))}</div>
              <div class="grow"><h2>${U.esc(m.name)}</h2>
                <div class="small muted">${(m.diet || []).length ? (m.diet || []).map(U.esc).join(' · ') : 'No diet set'}</div></div>
              <button class="icon-btn" data-act="fam:edit" data-id="${m.id}" aria-label="Edit ${U.esc(m.name)}">${U.icon('edit')}</button>
              <button class="icon-btn danger" data-act="fam:remove" data-id="${m.id}" aria-label="Remove ${U.esc(m.name)}">${U.icon('trash')}</button>
            </div>
            <div class="kv">
              <div><span class="k">Allergies</span><div class="chips">${(m.allergies || []).length ? m.allergies.map((x) => `<span class="chip allergy static">${U.icon('shield')} ${U.esc(x)}</span>`).join('') : '<span class="tiny muted">None</span>'}</div></div>
              <div><span class="k">Favourite meals</span><div class="chips">${chips(m.favorites)}</div></div>
              <div><span class="k">Dislikes</span><div class="chips">${chips(m.dislikes)}</div></div>
              ${(m.likes || []).length || (m.avoids || []).length ? `<div><span class="k">Ingredients</span><div class="chips">${(m.likes || []).map((x) => `<span class="chip static">+ ${U.esc(x)}</span>`).join('')}${(m.avoids || []).map((x) => `<span class="chip static">− ${U.esc(x)}</span>`).join('')}</div></div>` : ''}
            </div>
          </article>`).join('')}
      </div>`;
  };

  F.register('click', {
    'fam:add': () => U.openModal(memberForm(null), { title: 'Add family member' }),
    'fam:edit': (el) => {
      const m = S.get().members.find((x) => x.id === el.dataset.id);
      if (m) U.openModal(memberForm(m), { title: `Edit ${m.name}` });
    },
    'fam:remove': async (el) => {
      const m = S.get().members.find((x) => x.id === el.dataset.id);
      if (!m) return;
      const ok = await U.confirm(`Remove ${m.name} from family preferences? Their allergies and dislikes will no longer be checked.`, { title: 'Remove family member', ok: 'Remove', danger: true });
      if (ok) S.update((st) => { st.members = st.members.filter((x) => x.id !== m.id); });
    },
  });

  F.register('submit', {
    'member-form': (form) => {
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      if (!name) {
        form.querySelector('[data-field="name"]').classList.add('error');
        form.querySelector('input[name="name"]').focus();
        return;
      }
      const id = String(fd.get('id') || '');
      const data = {
        name,
        favorites: splitList(fd.get('favorites')),
        dislikes: splitList(fd.get('dislikes')),
        allergies: splitList(fd.get('allergies')),
        diet: [...form.querySelectorAll('input[name="diet"]:checked')].map((i) => i.value),
        likes: splitList(fd.get('likes')),
        avoids: splitList(fd.get('avoids')),
      };
      S.update((st) => {
        if (id) {
          const m = st.members.find((x) => x.id === id);
          if (m) Object.assign(m, data);
        } else {
          st.members.push({ id: U.uid(), ...data });
        }
      });
      U.closeModal();
      U.toast(id ? 'Preferences saved' : `${name} added`);
    },
  });
})();
