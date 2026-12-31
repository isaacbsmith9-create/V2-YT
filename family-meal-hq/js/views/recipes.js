/* Recipe library: grid, detail (serving scaling), add/edit form, and import workflow with review. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const X = F.units;
  const S = F.store;
  const R = F.recipes;
  const SG = F.suggest;

  const UNIT_OPTIONS = ['', 'tsp', 'tbsp', 'cup', 'fl oz', 'oz', 'lb', 'g', 'kg', 'ml', 'l', 'clove', 'can', 'slice', 'piece', 'bunch', 'head', 'package', 'pinch'];

  let lib = { q: '', cat: '', favOnly: false };
  const scale = {};          // recipe id -> servings currently shown
  let formCtx = { key: '', id: null, image: '', sourceUrl: '', createdAt: null, favorite: false };
  let imp = { key: '', tab: 'text', stage: 'pick', prefill: null, image: '' };

  // ---- Helpers -----------------------------------------------------------
  const esc = U.esc;
  const minsLabel = (m) => (m ? `${m} min` : '—');
  const categoryChips = (cats) => (cats || []).map((c) => `<span class="chip static">${esc(c)}</span>`).join('');

  function unitSelect(sel, value) {
    const opts = UNIT_OPTIONS.map((u) => `<option value="${esc(u)}" ${u === (value || '') ? 'selected' : ''}>${u || 'whole'}</option>`).join('');
    return `<select class="select" data-f="unit" aria-label="Unit">${opts}</select>`;
  }
  function ingRow(i = {}) {
    return `
      <div class="ing-edit">
        <input class="input" data-f="qty" inputmode="decimal" placeholder="Qty" value="${i.qty == null ? '' : U.fmtNum(i.qty)}" aria-label="Quantity">
        ${unitSelect(null, i.unit)}
        <input class="input" data-f="name" placeholder="Ingredient${i.note ? '' : ''}" value="${esc(i.name || '')}" aria-label="Ingredient name">
        <button type="button" class="icon-btn danger" data-act="rf:delIng" aria-label="Remove ingredient">${U.icon('x')}</button>
        <input class="input" data-f="note" placeholder="Note (optional, e.g. diced)" value="${esc(i.note || '')}" aria-label="Ingredient note" style="grid-column: 3 / 4;margin-top:-2px;min-height:36px;padding:7px 10px;font-size:.85rem">
      </div>`;
  }

  // ---- Recipe form -------------------------------------------------------
  function recipeForm(model, banner) {
    const cats = R.CATEGORIES;
    const selCats = new Set(model.categories || []);
    const tags = (model.tags || []).join(', ');
    return `
      ${banner || ''}
      <form data-form="recipe-form" novalidate>
        <div class="grid-form">
          <div class="field full" data-field="name">
            <label for="rf-name">Recipe name</label>
            <input id="rf-name" name="name" class="input" required maxlength="90" placeholder="e.g. Sheet-pan fajitas" value="${esc(model.name || '')}">
            <span class="err">Give the recipe a name.</span>
          </div>

          <div class="field full">
            <span class="label">Food photo</span>
            <div id="rf-photo-area">${photoArea(formCtx.image)}</div>
            <input id="rf-photo" type="file" accept="image/*" hidden data-change="rf:photo">
          </div>

          <div class="field" data-field="prepMin">
            <label for="rf-prep">Prep time (min)</label>
            <input id="rf-prep" name="prepMin" class="input" inputmode="numeric" value="${model.prepMin ?? ''}" placeholder="15">
            <span class="err">Enter a whole number of minutes.</span>
          </div>
          <div class="field" data-field="cookMin">
            <label for="rf-cook">Cook time (min)</label>
            <input id="rf-cook" name="cookMin" class="input" inputmode="numeric" value="${model.cookMin ?? ''}" placeholder="30">
            <span class="err">Enter a whole number of minutes.</span>
          </div>
          <div class="field" data-field="servings">
            <label for="rf-serv">Serves</label>
            <input id="rf-serv" name="servings" class="input" inputmode="numeric" value="${model.servings ?? ''}" placeholder="4">
            <span class="err">Serving size must be between 1 and 50.</span>
          </div>
          <div class="field" style="justify-content:flex-end">
            <label class="check"><input type="checkbox" name="favorite" ${model.favorite ? 'checked' : ''}> Mark as a family favourite</label>
          </div>

          <div class="field full">
            <span class="label">Categories</span>
            <div class="check-grid">
              ${cats.map((c) => `<label class="check tile"><input type="checkbox" name="categories" value="${esc(c)}" ${selCats.has(c) ? 'checked' : ''}> ${esc(c)}</label>`).join('')}
            </div>
          </div>

          <div class="field full" data-field="ingredients">
            <span class="label">Ingredients</span>
            <div id="rf-ings">${(model.ingredients && model.ingredients.length ? model.ingredients : [{}, {}, {}]).map(ingRow).join('')}</div>
            <div class="btn-row" style="margin-top:4px"><button type="button" class="btn sm" data-act="rf:addIng">${U.icon('plus')} Add ingredient</button>
              <span class="hint tiny muted">Quantity and unit are optional for “to taste” items.</span></div>
            <span class="err">Add at least one ingredient, and a name for every row that has a quantity.</span>
          </div>

          <div class="field full">
            <label for="rf-steps">Cooking instructions</label>
            <textarea id="rf-steps" name="instructions" class="textarea" rows="6" placeholder="One step per line">${esc((model.instructions || []).join('\n'))}</textarea>
            <span class="hint">One step per line. Numbers are added automatically.</span>
          </div>

          <div class="field">
            <label for="rf-tags">Tags</label>
            <input id="rf-tags" name="tags" class="input" placeholder="kid-friendly, make-ahead" value="${esc(tags)}">
          </div>
          <div class="field">
            <label for="rf-src">Source link</label>
            <input id="rf-src" name="sourceUrl" class="input" type="url" placeholder="https://" value="${esc(formCtx.sourceUrl || model.sourceUrl || '')}">
            <span class="err">Enter a full link starting with https://</span>
          </div>

          <div class="field full">
            <label for="rf-notes">Personal notes</label>
            <textarea id="rf-notes" name="notes" class="textarea" rows="3" placeholder="Swap ideas, what the kids thought, oven quirks…">${esc(model.notes || '')}</textarea>
          </div>
        </div>
        <div class="btn-row end" style="margin-top:8px">
          <a class="btn ghost" href="${formCtx.id ? '#/recipes/' + formCtx.id : '#/recipes'}">Cancel</a>
          <button class="btn primary" type="submit">${formCtx.id ? 'Save changes' : 'Save recipe'}</button>
        </div>
      </form>`;
  }

  function photoArea(img) {
    return img
      ? `<div class="drop" style="padding:10px"><img src="${img}" alt="Recipe photo preview"><div class="btn-row center"><label class="btn sm" for="rf-photo" style="cursor:pointer">${U.icon('image')} Change photo</label><button type="button" class="btn sm danger" data-act="rf:noPhoto">${U.icon('trash')} Remove</button></div></div>`
      : `<label class="drop" for="rf-photo">${U.icon('image')}<span><b style="color:var(--white)">Add a food photo</b><br><span class="tiny">JPG or PNG · resized automatically</span></span></label>`;
  }

  function readForm(form) {
    const errs = {};
    const fd = new FormData(form);
    const name = String(fd.get('name') || '').trim();
    if (!name) errs.name = true;
    const intOrNull = (v, min, max) => {
      const s = String(v || '').trim();
      if (!s) return { v: null };
      const n = Number(s);
      if (!Number.isInteger(n) || n < min || n > max) return { err: true };
      return { v: n };
    };
    const prep = intOrNull(fd.get('prepMin'), 0, 600); if (prep.err) errs.prepMin = true;
    const cook = intOrNull(fd.get('cookMin'), 0, 1440); if (cook.err) errs.cookMin = true;
    const serv = intOrNull(fd.get('servings'), 1, 50); if (serv.err) errs.servings = true;
    const src = String(fd.get('sourceUrl') || '').trim();
    if (src && !/^https?:\/\/\S+$/i.test(src)) errs.sourceUrl = true;

    const ingredients = [];
    let badIng = false;
    form.querySelectorAll('#rf-ings .ing-edit').forEach((row) => {
      const qtyRaw = row.querySelector('[data-f="qty"]').value.trim();
      const nm = row.querySelector('[data-f="name"]').value.trim();
      const unit = X.canon(row.querySelector('[data-f="unit"]').value);
      const note = row.querySelector('[data-f="note"]').value.trim();
      if (!qtyRaw && !nm) return;
      const qty = qtyRaw ? U.parseQty(qtyRaw) : null;
      if (!nm || (qtyRaw && qty == null)) badIng = true;
      else ingredients.push({ qty, unit, name: nm, note });
    });
    if (badIng || !ingredients.length) errs.ingredients = true;

    const cats = [...form.querySelectorAll('input[name="categories"]:checked')].map((i) => i.value);
    const tags = String(fd.get('tags') || '').split(',').map((t) => t.trim()).filter(Boolean);
    const instructions = String(fd.get('instructions') || '').split('\n').map((s) => s.replace(/^(step\s*)?\d+[.):-]?\s+/i, '').trim()).filter(Boolean);

    return {
      errs,
      recipe: {
        name, image: formCtx.image || '', ingredients, instructions,
        prepMin: prep.v, cookMin: cook.v, servings: serv.v,
        categories: cats, tags, notes: String(fd.get('notes') || '').trim(),
        favorite: !!fd.get('favorite'), sourceUrl: src,
      },
    };
  }

  function showErrors(form, errs) {
    form.querySelectorAll('.field').forEach((f) => f.classList.remove('error'));
    Object.keys(errs).forEach((k) => {
      const f = form.querySelector(`[data-field="${k}"]`) || form.querySelector(`input[name="${k}"]`)?.closest('.field');
      if (f) f.classList.add('error');
    });
    const first = form.querySelector('.field.error input, .field.error textarea, .field.error select');
    if (first) first.focus();
  }

  // ---- Views -------------------------------------------------------------
  function libraryView() {
    const st = S.get();
    const actions = `
      <a class="btn" href="#/recipes/import">${U.icon('upload')} Import</a>
      <a class="btn primary" href="#/recipes/new">${U.icon('plus')} New recipe</a>`;
    if (!st.recipes.length) {
      return `${U.pageHead('Recipe library', 'Your family cookbook', 'Every dinner your family makes, in one place.', actions)}
        ${U.empty('book', 'No recipes yet', 'Add one by hand, paste a caption or recipe text, or upload a screenshot. You can also load a few starter dinners to explore.',
          `<a class="btn primary" href="#/recipes/new">${U.icon('plus')} Add a recipe</a><a class="btn" href="#/recipes/import">Import</a><button class="btn ghost" data-act="starters:load">Load starter dinners</button>`)}`;
    }
    const cats = [...new Set(st.recipes.flatMap((r) => r.categories || []))].sort();
    return `
      ${U.pageHead('Recipe library', 'Your family cookbook', `${st.recipes.length} recipe${st.recipes.length === 1 ? '' : 's'}`, actions)}
      <div class="row" style="margin-bottom:12px">
        <div class="input-wrap grow" style="position:relative">
          <span style="position:absolute;left:12px;top:50%;transform:translateY(-50%);color:var(--muted)">${U.icon('search')}</span>
          <input class="input" type="search" style="padding-left:40px" placeholder="Search by name, ingredient or tag" value="${esc(lib.q)}" data-input="rec:search" aria-label="Search recipes">
        </div>
      </div>
      <div class="chips scroll" style="margin-bottom:16px" role="group" aria-label="Filter">
        <button class="chip ${lib.favOnly ? 'on' : ''}" data-act="rec:favOnly">${U.icon('star')} Favourites</button>
        <button class="chip ${!lib.cat ? 'on' : ''}" data-act="rec:cat" data-cat="">All</button>
        ${cats.map((c) => `<button class="chip ${lib.cat === c ? 'on' : ''}" data-act="rec:cat" data-cat="${esc(c)}">${esc(c)}</button>`).join('')}
      </div>
      <div id="rec-grid" class="grid cards">${gridHtml()}</div>`;
  }

  function gridHtml() {
    const st = S.get();
    const q = lib.q.trim().toLowerCase();
    const list = st.recipes.filter((r) => {
      if (lib.favOnly && !r.favorite) return false;
      if (lib.cat && !(r.categories || []).includes(lib.cat)) return false;
      if (!q) return true;
      return r.name.toLowerCase().includes(q) || (r.tags || []).some((t) => t.toLowerCase().includes(q)) ||
        r.ingredients.some((i) => i.name.toLowerCase().includes(q));
    }).sort((a, b) => a.name.localeCompare(b.name));
    if (!list.length) return `<div class="card" style="grid-column:1/-1"><p class="muted">No recipes match these filters.</p></div>`;
    return list.map((r) => `
      <a class="card recipe-card" href="#/recipes/${r.id}" aria-label="${esc(r.name)}">
        <div style="position:relative">
          ${U.thumb(r)}
          ${r.favorite ? `<span class="fav-dot" aria-label="Favourite">${U.icon('star', 'filled')}</span>` : ''}
        </div>
        <div>
          <h3>${esc(r.name)}</h3>
          <div class="meta">
            <span>${U.icon('clock')} ${minsLabel(R.totalMin(r))}</span>
            <span>Serves ${r.servings || '—'}</span>
          </div>
        </div>
      </a>`).join('');
  }

  function detailView(id) {
    const st = S.get();
    const r = S.recipe(id);
    if (!r) return U.empty('alert', 'Recipe not found', 'It may have been deleted.', `<a class="btn" href="#/recipes">Back to library</a>`);
    const base = r.servings || st.household.familySize || 4;
    const target = scale[r.id] || base;
    const factor = target / base;
    const allergy = SG.allergyWarnings(st, r);

    return `
      <div class="row between" style="margin-bottom:14px">
        <a class="btn ghost sm" href="#/recipes">${U.icon('left')} Library</a>
        <div class="btn-row">
          <button class="icon-btn ${r.favorite ? 'on' : ''}" data-act="rec:fav" data-id="${r.id}" aria-pressed="${r.favorite}" aria-label="${r.favorite ? 'Remove favourite' : 'Add to favourites'}">${U.icon('star', r.favorite ? 'filled' : '')}</button>
          <a class="btn sm" href="#/recipes/${r.id}/edit">${U.icon('edit')} Edit</a>
          <button class="btn sm" data-act="rec:dup" data-id="${r.id}">${U.icon('copy')} Duplicate</button>
          <button class="btn sm danger" data-act="rec:del" data-id="${r.id}">${U.icon('trash')} Delete</button>
        </div>
      </div>

      <div class="detail-hero">
        <div class="stack" style="display:grid;gap:14px">
          ${r.image ? `<div class="thumb lg"><img src="${r.image}" alt="${esc(r.name)}"></div>` : U.thumb(r, 'lg')}
          ${r.sourceUrl ? `<div class="card" style="padding:12px 14px"><div class="row between"><span class="small muted">Original post</span><a class="small" href="${esc(r.sourceUrl)}" target="_blank" rel="noopener noreferrer">Open source ${U.icon('link')}</a></div></div>` : ''}
        </div>

        <div>
          <div class="eyebrow">${(r.categories || []).slice(0, 3).map(esc).join(' · ') || 'Recipe'}</div>
          <h1 style="margin:6px 0 4px">${esc(r.name)}</h1>
          ${allergy.length ? `<div class="alert" style="margin-top:12px">${U.icon('shield')}<div>${allergy.map((a) => `<b>${esc(a.member)}</b> is allergic to ${esc(a.allergy)} — contains ${esc(a.hits.join(', '))}.`).join('<br>')}</div></div>` : ''}

          <div class="meta-strip">
            <div><b>${minsLabel(r.prepMin)}</b><span>Prep</span></div>
            <div><b>${minsLabel(r.cookMin)}</b><span>Cook</span></div>
            <div><b>${minsLabel(R.totalMin(r) || null)}</b><span>Total</span></div>
            <div><b>${target}</b><span>Serves</span></div>
          </div>

          <div class="row" style="justify-content:space-between;margin-bottom:12px">
            <span class="small muted">Scale servings</span>
            <div class="stepper" role="group" aria-label="Servings">
              <button class="icon-btn" data-act="rec:scale" data-id="${r.id}" data-delta="-1" aria-label="Fewer servings">−</button>
              <b>${target} serving${target === 1 ? '' : 's'}</b>
              <button class="icon-btn" data-act="rec:scale" data-id="${r.id}" data-delta="1" aria-label="More servings">+</button>
            </div>
          </div>

          <div class="btn-row">
            <button class="btn primary" data-act="rec:plan" data-id="${r.id}">${U.icon('calendar')} Add to this week</button>
          </div>

          ${(r.tags || []).length ? `<div class="chips" style="margin-top:14px">${r.tags.map((t) => `<span class="chip static">#${esc(t)}</span>`).join('')}</div>` : ''}
        </div>
      </div>

      <div class="grid two" style="margin-top:22px">
        <section class="card">
          <div class="card-head"><h2>${U.icon('list')} Ingredients</h2><span class="small muted">${r.ingredients.length} items</span></div>
          <ul class="ing-list">
            ${r.ingredients.map((i) => `
              <li>
                <span class="q">${i.qty == null ? '—' : U.fmtNum(i.qty * factor)} ${esc(i.unit || '')}</span>
                <span class="n">${esc(i.name)}${i.note ? ` <span>· ${esc(i.note)}</span>` : ''}</span>
              </li>`).join('')}
          </ul>
        </section>
        <section class="card">
          <div class="card-head"><h2>${U.icon('cook')} Method</h2></div>
          ${r.instructions.length
            ? `<ol class="steps-list">${r.instructions.map((s) => `<li><span>${esc(s)}</span></li>`).join('')}</ol>`
            : `<p class="muted small">No steps yet. <a href="#/recipes/${r.id}/edit">Add cooking instructions</a>.</p>`}
        </section>
      </div>

      ${r.notes ? `<section class="card" style="margin-top:16px"><div class="card-head"><h2>${U.icon('edit')} Personal notes</h2></div><div class="note-box">${esc(r.notes)}</div></section>` : ''}`;
  }

  function formView(route) {
    const key = route.args[0] === 'new' ? 'new' : 'edit:' + route.args[0];
    const st = S.get();
    if (formCtx.key !== key) {
      const r = key === 'new' ? null : S.recipe(route.args[0]);
      formCtx = { key, id: r ? r.id : null, image: r ? r.image : '', sourceUrl: r ? r.sourceUrl : '', createdAt: r ? r.createdAt : null, favorite: r ? r.favorite : false };
      if (key !== 'new' && !r) return U.empty('alert', 'Recipe not found', 'It may have been deleted.', `<a class="btn" href="#/recipes">Back to library</a>`);
    }
    const r = formCtx.id ? S.recipe(formCtx.id) : null;
    const model = r ? { ...r } : { ingredients: [], instructions: [], categories: [], tags: [] };
    return `
      <div class="row" style="margin-bottom:12px"><a class="btn ghost sm" href="${formCtx.id ? '#/recipes/' + formCtx.id : '#/recipes'}">${U.icon('left')} Back</a></div>
      ${U.pageHead('Recipe', formCtx.id ? 'Edit recipe' : 'New recipe', 'Everything is optional except the name and at least one ingredient.')}
      <section class="card" style="padding:22px">${recipeForm(model)}</section>`;
  }

  function importView() {
    const tabs = [['text', 'Paste text'], ['link', 'Instagram link'], ['photo', 'Screenshot'], ['manual', 'Manual']];
    if (imp.stage === 'review' && imp.prefill) {
      const p = imp.prefill;
      const banner = `
        <div class="alert info" style="margin-bottom:16px">${U.icon('sparkle')}
          <div><b>Review before saving.</b> Found ${p.ingredients.length} ingredient${p.ingredients.length === 1 ? '' : 's'} and ${p.instructions.length} step${p.instructions.length === 1 ? '' : 's'}.
          ${!p.ingredients.length && !p.instructions.length ? 'Nothing could be read automatically, so fill these in by hand. ' : ''}
          Check every quantity and the recipe name — extraction is a best guess.</div></div>`;
      formCtx.key = 'import';
      return `
        <div class="row" style="margin-bottom:12px"><button class="btn ghost sm" data-act="imp:back">${U.icon('left')} Back to import</button></div>
        ${U.pageHead('Import', 'Review extracted recipe', 'Confirm the details, then save.')}
        <section class="card" style="padding:22px">${recipeForm(p, banner)}</section>`;
    }
    const body = {
      text: `
        <div class="field"><label for="imp-text">Recipe text</label>
          <textarea id="imp-text" class="textarea" rows="12" placeholder="Paste a recipe from a website, a caption or a message. Ingredients and steps are detected from headings like “Ingredients” and “Instructions”, or from the shape of each line."></textarea>
        </div>
        <button class="btn primary" data-act="imp:extract" data-src="text">${U.icon('sparkle')} Extract recipe</button>`,
      link: `
        <div class="alert info" style="margin-bottom:14px">${U.icon('alert')}<div>Instagram posts are often private and can’t be opened by this app. Your link is always saved. To fill in the recipe, paste the caption below, or use the screenshot tab.</div></div>
        <div class="field"><label for="imp-url">Instagram or recipe link</label>
          <input id="imp-url" class="input" type="url" placeholder="https://www.instagram.com/reel/…" inputmode="url"></div>
        <div class="field"><label for="imp-caption">Caption or recipe text (optional)</label>
          <textarea id="imp-caption" class="textarea" rows="8" placeholder="Paste the caption from the post"></textarea></div>
        <div class="btn-row"><button class="btn primary" data-act="imp:extract" data-src="link">${U.icon('sparkle')} Continue</button></div>`,
      photo: `
        <div class="field"><span class="label">Screenshot or photo of the recipe</span>
          <div id="imp-photo-area">${imp.image ? `<div class="drop" style="padding:10px"><img src="${imp.image}" alt="Screenshot preview"></div>` : ''}</div>
          <label class="drop" for="imp-photo" style="margin-top:8px">${U.icon('upload')}<span><b style="color:var(--white)">Choose an image</b><br><span class="tiny">Saved as the recipe photo</span></span></label>
          <input id="imp-photo" type="file" accept="image/*" hidden data-change="imp:photo">
        </div>
        <div class="field"><label for="imp-photo-text">Text from the screenshot</label>
          <textarea id="imp-photo-text" class="textarea" rows="8" placeholder="Type or paste the ingredients and steps you can read in the screenshot"></textarea>
          <span class="hint">Screenshots are not read automatically. Type or paste the text once, and the photo is kept.</span></div>
        <div class="btn-row"><button class="btn primary" data-act="imp:extract" data-src="photo">${U.icon('sparkle')} Extract recipe</button></div>`,
      manual: `
        <p class="muted" style="margin-bottom:14px">Enter the recipe yourself with the full form.</p>
        <a class="btn primary" href="#/recipes/new">${U.icon('plus')} Open the recipe form</a>`,
    }[imp.tab];
    return `
      ${U.pageHead('Import', 'Import a recipe', 'Turn a caption, screenshot or text into a structured recipe. You review everything before it is saved.')}
      <section class="card" style="padding:20px">
        <div class="import-tabs" role="tablist" style="margin-bottom:20px">
          ${tabs.map(([k, l]) => `<button role="tab" class="${imp.tab === k ? 'on' : ''}" data-act="imp:tab" data-tab="${k}">${l}</button>`).join('')}
        </div>
        ${body}
      </section>`;
  }

  // Routes: #/recipes, #/recipes/new, #/recipes/import, #/recipes/:id, #/recipes/:id/edit
  F.views.recipes = function (route) {
    const sub = route.args[0];
    if (route.args[1] === 'edit') return formView({ args: [sub] });
    if (sub === 'import') {
      if (imp.key !== 'import') imp = { key: 'import', tab: 'text', stage: 'pick', prefill: null, image: '' };
      return importView();
    }
    if (sub === 'new') return formView({ args: ['new'] });
    if (sub) return detailView(sub);
    return libraryView();
  };

  // ---- Actions ------------------------------------------------------------
  function extract(src) {
    let text = '', sourceUrl = '';
    if (src === 'text') text = document.getElementById('imp-text').value;
    if (src === 'link') {
      const url = document.getElementById('imp-url').value.trim();
      if (!/^https?:\/\/\S+$/i.test(url)) { U.toast('Paste a full link starting with https://', 'error'); return; }
      sourceUrl = url;
      text = document.getElementById('imp-caption').value;
    }
    if (src === 'photo') text = document.getElementById('imp-photo-text').value;
    const parsed = R.parseText(text);
    if (!text.trim()) parsed.name = '';
    if (src === 'link' && !text.trim()) {
      U.toast('Link saved. Paste the caption to fill in the recipe.');
    }
    imp.prefill = {
      name: parsed.name, ingredients: parsed.ingredients, instructions: parsed.instructions,
      prepMin: parsed.prepMin, cookMin: parsed.cookMin, servings: parsed.servings,
      categories: [], tags: [], notes: '', favorite: false, sourceUrl,
    };
    formCtx = { key: 'import', id: null, image: imp.image || '', sourceUrl, createdAt: null, favorite: false };
    imp.stage = 'review';
    F.render();
  }

  F.register('click', {
    'imp:tab': (el) => { imp.tab = el.dataset.tab; F.render(); },
    'imp:extract': (el) => extract(el.dataset.src),
    'imp:back': () => { imp.stage = 'pick'; F.render(); },
    'rf:addIng': () => {
      const box = document.getElementById('rf-ings');
      if (box) box.insertAdjacentHTML('beforeend', ingRow({}));
      const last = box && box.lastElementChild && box.lastElementChild.querySelector('[data-f="name"]');
      if (last) last.focus();
    },
    'rf:delIng': (el) => {
      const row = el.closest('.ing-edit');
      const box = document.getElementById('rf-ings');
      if (row) row.remove();
      if (box && !box.children.length) box.insertAdjacentHTML('beforeend', ingRow({}));
    },
    'rf:noPhoto': () => { formCtx.image = ''; document.getElementById('rf-photo-area').innerHTML = photoArea(''); },
    'rec:cat': (el) => { lib.cat = el.dataset.cat; F.render(); },
    'rec:favOnly': () => { lib.favOnly = !lib.favOnly; F.render(); },
    'rec:fav': (el) => {
      const id = el.dataset.id;
      S.update((st) => { const r = st.recipes.find((x) => x.id === id); if (r) { r.favorite = !r.favorite; r.updatedAt = Date.now(); } });
      const r = S.recipe(id);
      U.toast(r.favorite ? 'Added to favourites' : 'Removed from favourites');
    },
    'rec:scale': (el) => {
      const r = S.recipe(el.dataset.id);
      const base = r.servings || S.get().household.familySize || 4;
      const cur = scale[r.id] || base;
      scale[r.id] = Math.min(50, Math.max(1, cur + +el.dataset.delta));
      F.render();
    },
    'rec:dup': (el) => {
      const src = S.recipe(el.dataset.id);
      if (!src) return;
      const copy = JSON.parse(JSON.stringify(src));
      copy.id = U.uid();
      copy.name = `${src.name} (copy)`;
      copy.createdAt = copy.updatedAt = Date.now();
      S.update((st) => st.recipes.push(copy));
      U.toast('Recipe duplicated');
      location.hash = `#/recipes/${copy.id}/edit`;
    },
    'rec:del': async (el) => {
      const r = S.recipe(el.dataset.id);
      if (!r) return;
      const ok = await U.confirm(`Delete “${r.name}”? It will also be removed from any planned nights. This can’t be undone.`, { title: 'Delete recipe', ok: 'Delete recipe', danger: true });
      if (!ok) return;
      S.update((st) => {
        st.recipes = st.recipes.filter((x) => x.id !== r.id);
        Object.values(st.plans).forEach((p) => p.days.forEach((d, i) => { if (d === r.id) p.days[i] = null; }));
      });
      U.toast('Recipe deleted');
      location.hash = '#/recipes';
    },
    'rec:plan': (el) => openDayChooser(el.dataset.id),
    'rec:planday': (el) => F.planner.assign(el.dataset.week, +el.dataset.day, el.dataset.recipe),
    'starters:load': () => {
      const have = new Set(S.get().recipes.map((r) => r.name));
      const add = R.starterRecipes().filter((r) => !have.has(r.name));
      if (!add.length) { U.toast('Starter dinners are already in your library.'); return; }
      S.update((st) => st.recipes.push(...add));
      U.toast(`Added ${add.length} starter dinner${add.length === 1 ? '' : 's'}`);
    },
  });

  function openDayChooser(recipeId) {
    const week = U.weekStartOf();
    const plan = S.plan(week);
    const st = S.get();
    const rows = plan.days.map((id, i) => {
      const cur = st.recipes.find((x) => x.id === id);
      return `<button class="pick" data-act="rec:planday" data-week="${week}" data-day="${i}" data-recipe="${recipeId}">
        <span class="body"><b>${U.DAYS[i]} · ${U.fmtShort(U.addDays(week, i))}</b><span>${cur ? 'Replaces ' + esc(cur.name) : 'Open night'}</span></span>
        ${U.icon(cur ? 'refresh' : 'plus')}</button>`;
    }).join('');
    U.openModal(`<p class="muted small" style="margin-bottom:12px">Choose a night in the week of ${U.weekLabel(week)}.</p><div class="list-pick">${rows}</div>`, { title: 'Add to planner' });
  }

  // ---- Form submit & file inputs ------------------------------------------
  F.register('submit', {
    'recipe-form': (form) => {
      const { errs, recipe } = readForm(form);
      if (Object.keys(errs).length) {
        showErrors(form, errs);
        U.toast('Check the highlighted fields.', 'error');
        return;
      }
      const now = Date.now();
      let id = formCtx.id;
      S.update((st) => {
        if (id) {
          const idx = st.recipes.findIndex((x) => x.id === id);
          if (idx >= 0) st.recipes[idx] = { ...st.recipes[idx], ...recipe, updatedAt: now };
          else id = null;
        }
        if (!id) {
          id = U.uid();
          st.recipes.push({ id, ...recipe, createdAt: now, updatedAt: now });
        }
      });
      if (!S.recipe(id)) return;
      imp = { key: '', tab: 'text', stage: 'pick', prefill: null, image: '' };
      formCtx = { key: '', id: null, image: '', sourceUrl: '', createdAt: null, favorite: false };
      U.toast('Recipe saved');
      location.hash = `#/recipes/${id}`;
    },
  });

  function handlePhoto(file, target) {
    U.readImage(file, 1000).then((data) => {
      if (target === 'rf') {
        formCtx.image = data;
        const area = document.getElementById('rf-photo-area');
        if (area) area.innerHTML = photoArea(data);
      } else {
        imp.image = data;
        const area = document.getElementById('imp-photo-area');
        if (area) area.innerHTML = `<div class="drop" style="padding:10px"><img src="${data}" alt="Screenshot preview"></div>`;
        if (formCtx) formCtx.image = data;
      }
    }).catch((err) => U.toast(err.message, 'error'));
  }
  F.register('change', {
    'rf:photo': (el) => { if (el.files[0]) handlePhoto(el.files[0], 'rf'); },
    'imp:photo': (el) => { if (el.files[0]) handlePhoto(el.files[0], 'imp'); },
  });
  F.register('input', {
    'rec:search': (el) => {
      lib.q = el.value;
      const grid = document.getElementById('rec-grid');
      if (grid) grid.innerHTML = gridHtml();
    },
  });
})();
