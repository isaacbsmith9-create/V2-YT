/* Settings: household details, starter dinners, backup export/import, reset. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const S = F.store;

  F.views.settings = function () {
    const st = S.get();
    const kb = (S.bytes() / 1024).toFixed(1);
    const photos = st.recipes.filter((r) => r.image).length;
    return `
      ${U.pageHead('Settings', 'Household & data', 'Set your family details and keep a backup of everything.')}

      <div class="grid two even">
        <section class="card">
          <div class="card-head"><h2>${U.icon('users2')} Household</h2></div>
          <form data-form="household-form" novalidate>
            <div class="field" data-field="name"><label for="hh-name">Household name</label>
              <input id="hh-name" class="input" name="name" required maxlength="40" value="${U.esc(st.household.name)}"><span class="err">Enter a household name.</span></div>
            <div class="field" data-field="size"><label for="hh-size">Default servings for the grocery list</label>
              <input id="hh-size" class="input" name="size" inputmode="numeric" value="${st.household.familySize}">
              <span class="hint">Recipes are scaled from their serving size to this number, so the list matches how many people you cook for.</span>
              <span class="err">Enter a number from 1 to 50.</span></div>
            <div class="btn-row end"><button class="btn primary" type="submit">Save household</button></div>
          </form>
        </section>

        <section class="card">
          <div class="card-head"><h2>${U.icon('sparkle')} Starter dinners</h2></div>
          <p class="muted small">Adds four real, ordinary dinners (sheet-pan chicken, spaghetti bolognese, fajita tacos, beef and broccoli). Edit or delete them any time.</p>
          <div class="btn-row" style="margin-top:12px"><button class="btn" data-act="starters:load">${U.icon('plus')} Add starter dinners</button></div>
        </section>

        <section class="card">
          <div class="card-head"><h2>${U.icon('download')} Backup & sharing</h2></div>
          <p class="muted small">Everything is stored on this device. Export a backup file, then import it on another device to copy the household across.</p>
          <div class="btn-row" style="margin-top:12px">
            <button class="btn primary" data-act="set:export">${U.icon('download')} Export backup</button>
            <label class="btn" for="set-import" style="cursor:pointer">${U.icon('upload')} Import backup</label>
            <input id="set-import" type="file" accept="application/json,.json" hidden data-change="set:import">
          </div>
          <div class="alert info" style="margin-top:14px">${U.icon('alert')}<div>Changes don’t sync live between phones yet. Use export and import to move your data, and avoid editing on two devices at once.</div></div>
        </section>

        <section class="card">
          <div class="card-head"><h2>${U.icon('jar')} This device</h2></div>
          <table class="table-simple">
            <tbody>
              <tr><td>Recipes</td><td>${st.recipes.length}</td></tr>
              <tr><td>Recipe photos</td><td>${photos}</td></tr>
              <tr><td>Family members</td><td>${st.members.length}</td></tr>
              <tr><td>Pantry items</td><td>${st.pantry.length}</td></tr>
              <tr><td>Data stored</td><td>${kb} KB</td></tr>
              <tr><td>Last saved</td><td>${st.updatedAt ? new Date(st.updatedAt).toLocaleString() : '—'}</td></tr>
            </tbody>
          </table>
        </section>
      </div>

      <section class="card" style="margin-top:16px;border-color:rgba(224,122,95,.35)">
        <div class="card-head"><h2 style="color:#F2B8A8">${U.icon('trash')} Danger zone</h2></div>
        <p class="muted small">Erase every recipe, plan, list, pantry item and family profile on this device. Export a backup first if you might need it.</p>
        <div class="btn-row" style="margin-top:12px"><button class="btn danger" data-act="set:reset">Reset all data</button></div>
      </section>

      <p class="tiny muted" style="margin-top:22px;text-align:center">Family Meal HQ · Plan. Cook. Enjoy.</p>`;
  };

  F.register('click', {
    'set:export': () => {
      const blob = new Blob([S.exportText()], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `family-meal-hq-backup-${U.today()}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      U.toast('Backup downloaded');
    },
    'set:reset': async () => {
      const ok = await U.confirm('Erase all data on this device? This can’t be undone.', { title: 'Reset everything', ok: 'Erase everything', danger: true });
      if (!ok) return;
      S.reset();
      U.toast('All data erased');
      location.hash = '#/home';
    },
  });

  F.register('change', {
    'set:import': (el) => {
      const file = el.files && el.files[0];
      el.value = '';
      if (!file) return;
      const reader = new FileReader();
      reader.onload = async () => {
        let ok = false;
        try { JSON.parse(String(reader.result)); ok = true; } catch (e) { ok = false; }
        if (!ok) { U.toast('That file is not valid JSON.', 'error'); return; }
        const sure = await U.confirm('Replace everything on this device with the backup file? Current data will be overwritten.', { title: 'Import backup', ok: 'Replace data', danger: true });
        if (!sure) return;
        try {
          S.importText(String(reader.result));
          U.toast('Backup imported');
          location.hash = '#/home';
        } catch (err) {
          U.toast(err.message || 'Import failed.', 'error');
        }
      };
      reader.onerror = () => U.toast('Could not read that file.', 'error');
      reader.readAsText(file);
    },
  });

  F.register('submit', {
    'household-form': (form) => {
      const fd = new FormData(form);
      const name = String(fd.get('name') || '').trim();
      const size = Number(String(fd.get('size') || '').trim());
      const errs = {};
      if (!name) errs.name = 1;
      if (!Number.isInteger(size) || size < 1 || size > 50) errs.size = 1;
      form.querySelectorAll('.field').forEach((f) => f.classList.remove('error'));
      Object.keys(errs).forEach((k) => form.querySelector(`[data-field="${k}"]`).classList.add('error'));
      if (Object.keys(errs).length) return;
      S.update((st) => { st.household.name = name; st.household.familySize = size; });
      U.toast('Household saved');
    },
  });
})();
