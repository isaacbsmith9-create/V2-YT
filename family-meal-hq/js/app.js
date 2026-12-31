/* App shell: hash router, navigation, and delegated event dispatch for data-act / data-form / data-input / data-change. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const S = F.store;

  const NAV = [
    { id: 'home', label: 'Home', icon: 'home' },
    { id: 'planner', label: 'Planner', icon: 'calendar' },
    { id: 'recipes', label: 'Recipes', icon: 'book' },
    { id: 'shopping', label: 'Shopping', icon: 'cart' },
    { id: 'pantry', label: 'Pantry', icon: 'jar' },
    { id: 'family', label: 'Family', icon: 'users' },
    { id: 'settings', label: 'Settings', icon: 'gear' },
  ];
  const PRIMARY_MOBILE = NAV.slice(0, 5);
  const MORE_MOBILE = NAV.slice(5);

  // Hashes are plain names with dashes, e.g. #home, #planner-2026-12-28, #recipes-<id>, #recipes-<id>-edit.
  // No slashes, so the artifact viewer passes them through unchanged.
  function route() {
    const raw = decodeURIComponent(location.hash.replace(/^#/, ''));
    const name = (raw.split('-')[0] || 'home');
    if (!F.views[name]) return { name: 'home', args: [] };
    const rest = raw.slice(name.length).replace(/^-/, '');
    if (!rest) return { name, args: [] };
    if (name === 'recipes' && rest.endsWith('-edit')) return { name, args: [rest.slice(0, -5), 'edit'] };
    return { name, args: [rest] };
  }

  function buildNav() {
    document.getElementById('side-nav').innerHTML = NAV.map((n) =>
      `<a class="nav-link" href="#${n.id}" data-nav="${n.id}">${U.icon(n.icon)}<span>${n.label}</span></a>`).join('');
    document.getElementById('bottom-nav').innerHTML = PRIMARY_MOBILE.map((n) =>
      `<a href="#${n.id}" data-nav="${n.id}" aria-label="${n.label}">${U.icon(n.icon)}<span>${n.label}</span></a>`).join('') +
      `<button data-act="more:toggle" aria-label="More sections" aria-expanded="false" id="more-btn">${U.icon('more')}<span>More</span></button>`;
    document.getElementById('more-sheet').innerHTML = `
      <div class="sheet" role="dialog" aria-label="More sections" style="width:100%;max-width:520px;margin:0 auto;align-self:flex-end">
        <div class="grab"></div>
        ${MORE_MOBILE.map((n) => `<a href="#${n.id}" data-nav-more="${n.id}">${U.icon(n.icon)} ${n.label}</a>`).join('')}
      </div>`;
    document.getElementById('side-foot').textContent = 'Plan. Cook. Enjoy.';
  }

  function highlight(name) {
    document.querySelectorAll('[data-nav]').forEach((a) => {
      const on = a.dataset.nav === name;
      a.classList.toggle('active', on);
      if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
    });
  }

  let lastHash = null;
  F.render = function () {
    const r = route();
    const el = document.getElementById('view');
    try {
      el.innerHTML = F.views[r.name](r);
    } catch (err) {
      console.error(err);
      el.innerHTML = U.empty('alert', 'Something went wrong on this page', 'Your data is safe. Try going back to the home page.', '<a class="btn" href="#home">Home</a>');
    }
    if (lastHash !== location.hash) {
      window.scrollTo(0, 0);
      lastHash = location.hash;
    }
    highlight(r.name);
    const sf = document.getElementById('side-foot');
    if (sf) sf.textContent = `${S.get().household.name} · Plan. Cook. Enjoy.`;
  };

  // ---- Delegated events ------------------------------------------------
  F.register('click', {
    'more:toggle': () => {
      const sheet = document.getElementById('more-sheet');
      const open = sheet.hidden;
      sheet.hidden = !open;
      document.getElementById('more-btn').setAttribute('aria-expanded', String(open));
    },
  });

  document.addEventListener('click', (e) => {
    const more = document.getElementById('more-sheet');
    if (!more.hidden && (e.target === more || e.target.closest('[data-nav-more]'))) {
      more.hidden = true;
      document.getElementById('more-btn').setAttribute('aria-expanded', 'false');
    }
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const fn = F.handlers.click[el.dataset.act];
    if (!fn) return;
    if (el.disabled) return;
    e.preventDefault();
    try {
      const p = fn(el, e);
      if (p && typeof p.catch === 'function') p.catch((err) => { console.error(err); U.toast('Something went wrong. Please try again.', 'error'); });
    } catch (err) {
      console.error(err);
      U.toast('Something went wrong. Please try again.', 'error');
    }
  });

  document.addEventListener('submit', (e) => {
    const key = e.target.dataset && e.target.dataset.form;
    if (!key) return;
    e.preventDefault();
    const fn = F.handlers.submit[key];
    if (!fn) return;
    try { fn(e.target, e); } catch (err) { console.error(err); U.toast('Could not save. Please try again.', 'error'); }
  });

  document.addEventListener('input', (e) => {
    const name = e.target.dataset && e.target.dataset.input;
    if (!name || !F.handlers.input[name]) return;
    try { F.handlers.input[name](e.target, e); } catch (err) { console.error(err); }
  });

  document.addEventListener('change', (e) => {
    const name = e.target.dataset && e.target.dataset.change;
    if (!name || !F.handlers.change[name]) return;
    try { F.handlers.change[name](e.target, e); } catch (err) { console.error(err); }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      const more = document.getElementById('more-sheet');
      if (!more.hidden) { more.hidden = true; document.getElementById('more-btn').setAttribute('aria-expanded', 'false'); }
    }
  });

  // ---- Boot --------------------------------------------------------------
  buildNav();
  S.subscribe(() => F.render());
  window.addEventListener('hashchange', () => F.render());
  F.render();
})();
