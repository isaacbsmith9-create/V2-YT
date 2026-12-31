/* Home dashboard: tonight, this week, shopping progress, quick actions, pantry, suggestions, spotlight. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const S = F.store;
  const SG = F.suggest;

  const greeting = () => {
    const h = new Date().getHours();
    return h < 12 ? 'Good morning' : h < 17 ? 'Good afternoon' : 'Good evening';
  };

  function welcome(st) {
    return `
      ${U.pageHead('Family Meal HQ', `${greeting()}, ${U.esc(st.household.name)}`, 'Plan. Cook. Enjoy.')}
      <section class="card hero-card" style="padding:28px">
        <div class="eyebrow">Get started</div>
        <h2 style="margin:8px 0 6px;font-size:1.35rem">Start with your family's favourite dinners</h2>
        <p class="muted" style="max-width:560px">Add recipes by hand, paste a caption or recipe text, or load a few starter dinners to see how the weekly planner, grocery list and pantry fit together.</p>
        <div class="btn-row" style="margin-top:18px">
          <a class="btn primary" href="#/recipes/new">${U.icon('plus')} Add a recipe</a>
          <a class="btn" href="#/recipes/import">${U.icon('upload')} Import a recipe</a>
          <button class="btn ghost" data-act="starters:load">${U.icon('sparkle')} Load starter dinners</button>
        </div>
      </section>`;
  }

  F.views.home = function () {
    const st = S.get();
    if (!st.recipes.length) return welcome(st);

    const ws = U.weekStartOf();
    const today = U.today();
    const plan = S.plan(ws);
    const todayIdx = (U.parseYmd(today).getDay() + 6) % 7;
    const tonight = st.recipes.find((r) => r.id === plan.days[todayIdx]);
    const planned = plan.days.filter(Boolean).length;

    // Shopping progress
    const g = st.groceries[ws];
    const items = g ? g.items : [];
    const checked = items.filter((i) => i.checked).length;
    const pct = items.length ? Math.round((checked / items.length) * 100) : 0;

    // Pantry attention
    const low = st.pantry.filter((p) => p.low);
    const soon = st.pantry.filter((p) => U.expiringSoon(p));
    const expired = st.pantry.filter((p) => U.isExpired(p));
    const attention = [...expired, ...soon, ...low].filter((v, i, a) => a.indexOf(v) === i).slice(0, 4);

    // Suggestions and spotlight
    const suggestions = SG.rank(st, ws, { limit: 3 });
    const favs = st.recipes.filter((r) => r.favorite);
    const pool = favs.length ? favs : st.recipes;
    const wk = Math.floor(U.parseYmd(ws).getTime() / 604800000);
    const spot = pool[wk % pool.length];

    const weekRows = plan.days.map((id, i) => {
      const r = st.recipes.find((x) => x.id === id);
      const date = U.addDays(ws, i);
      const isToday = date === today;
      return `
        <li class="${isToday ? 'is-today' : ''}" style="display:flex;align-items:center;gap:12px;padding:10px 0;border-bottom:1px solid var(--border)">
          <div style="width:88px;flex:none">
            <div style="font-weight:600;font-size:.9rem">${U.DAYS[i].slice(0, 3)}${isToday ? ' <span class="gold tiny">· today</span>' : ''}</div>
            <div class="muted tiny">${U.fmtShort(date)}</div>
          </div>
          ${r
            ? `<a href="#/recipes/${r.id}" class="grow" style="font-weight:550;color:var(--white);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${U.esc(r.name)}</a>`
            : `<a href="#/planner/${ws}" class="grow muted" style="font-style:italic">Open night · plan it</a>`}
        </li>`;
    }).join('');

    return `
      ${U.pageHead('Home', `${greeting()}, ${U.esc(st.household.name)}`, `${planned} of 7 dinners planned this week · ${U.weekLabel(ws)}`,
        `<a class="btn" href="#/recipes/new">${U.icon('plus')} Add recipe</a><a class="btn primary" href="#/planner/${ws}">${U.icon('calendar')} Plan the week</a>`)}

      <div class="grid two">
        <div class="stack" style="display:grid;gap:16px">
          <section class="card hero-card">
            <div class="kicker-row">
              <div class="eyebrow">Tonight · ${U.DAYS[todayIdx]}</div>
              <a class="small muted" href="#/planner/${ws}">Planner →</a>
            </div>
            ${tonight ? `
              <div class="row" style="margin-top:14px;align-items:center;gap:16px;flex-wrap:nowrap">
                ${U.thumb(tonight, 'sm')}
                <div class="grow">
                  <h2 style="font-size:1.2rem">${U.esc(tonight.name)}</h2>
                  <div class="muted small">${R_time(tonight)} · serves ${tonight.servings || st.household.familySize}</div>
                  <div class="btn-row" style="margin-top:10px">
                    <a class="btn sm" href="#/recipes/${tonight.id}">View recipe</a>
                    <a class="btn sm ghost" href="#/shopping">Shopping</a>
                  </div>
                </div>
              </div>` : `
              <div style="margin-top:14px" class="row between">
                <div>
                  <h2 style="font-size:1.2rem">Nothing planned for tonight</h2>
                  <p class="muted small">Pick a dinner from your library or a suggestion.</p>
                </div>
                <a class="btn primary sm" href="#/planner/${ws}">${U.icon('plus')} Plan tonight</a>
              </div>`}
          </section>

          <section class="card">
            <div class="card-head"><h2>${U.icon('calendar')} This week</h2><a class="small muted" href="#/planner/${ws}">Edit plan →</a></div>
            <ul class="list-unstyled" style="list-style:none;margin:0;padding:0">${weekRows}</ul>
          </section>
        </div>

        <div class="stack" style="display:grid;gap:16px">
          <section class="card">
            <div class="card-head"><h2>${U.icon('cart')} Shopping</h2><a class="small muted" href="#/shopping">Open list →</a></div>
            ${g ? `
              <div class="row progress-card" style="flex-wrap:nowrap">
                <div class="ring" style="--p:${pct}">
                  <div class="ring-inner">${pct}%</div>
                </div>
                <div class="txt">
                  <b>${checked} of ${items.length} items</b>
                  <div class="muted small">${items.length - checked} left to buy</div>
                  <div class="progress" style="margin-top:10px"><i style="width:${pct}%"></i></div>
                </div>
              </div>` : `
              <p class="muted small">No list yet for this week.</p>
              <div class="btn-row" style="margin-top:10px">
                <button class="btn primary sm" data-act="groc:build" data-week="${ws}" ${planned ? '' : 'disabled'}>${U.icon('refresh')} Build from this week</button>
              </div>
              ${planned ? '' : '<p class="tiny muted" style="margin-top:8px">Plan at least one dinner first.</p>'}`}
          </section>

          <section class="card">
            <div class="card-head"><h2>${U.icon('jar')} Pantry</h2><a class="small muted" href="#/pantry">Manage →</a></div>
            <div class="stats" style="grid-template-columns:repeat(3,1fr)">
              <div class="stat"><b>${st.pantry.length}</b><span>Items</span></div>
              <div class="stat ${low.length ? 'warn' : ''}"><b>${low.length}</b><span>Running low</span></div>
              <div class="stat ${soon.length + expired.length ? 'warn' : ''}"><b>${soon.length + expired.length}</b><span>Expiring</span></div>
            </div>
            ${attention.length ? `<ul class="recent-list" style="list-style:none;margin:12px 0 0;padding:0">${attention.map((p) =>
              `<li><span>${U.esc(p.name)}</span><span class="badge ${U.isExpired(p) ? 'warn' : U.expiringSoon(p) ? 'gold' : ''}">${U.isExpired(p) ? 'Expired' : U.expiringSoon(p) ? 'Expires soon' : 'Low'}</span></li>`).join('')}</ul>`
              : `<p class="muted small" style="margin-top:10px">${st.pantry.length ? 'Nothing needs attention.' : 'Add what you have on hand to get smarter suggestions.'}</p>`}
          </section>

          <section class="card">
            <div class="card-head"><h2>${U.icon('sparkle')} Suggested dinners</h2><a class="small muted" href="#/planner/${ws}">More →</a></div>
            ${suggestions.length ? `<div class="list">${suggestions.map((s) => `
              <div class="item" style="padding:10px 0">
                ${U.thumb(s.recipe, 'sm')}
                <div class="body">
                  <div class="nm">${U.esc(s.recipe.name)}</div>
                  <div class="sub">${s.reasons.filter((x) => x.s > 0).slice(0, 2).map((x) => U.esc(x.t)).join(' · ') || 'Fits your week'}</div>
                </div>
                <button class="btn sm" data-act="plan:quick" data-week="${ws}" data-recipe="${s.recipe.id}" aria-label="Add ${U.esc(s.recipe.name)} to next open night">Add</button>
              </div>`).join('')}</div>`
              : `<p class="muted small">Add more recipes to see suggestions.</p>`}
          </section>

          <section class="card">
            <div class="card-head"><h2>${U.icon('star')} Recipe spotlight</h2><a class="small muted" href="#/recipes">Library →</a></div>
            <a href="#/recipes/${spot.id}" style="color:inherit;display:block">
              ${U.thumb(spot, 'lg')}
              <h3 style="margin-top:12px">${U.esc(spot.name)}</h3>
              <div class="muted small" style="margin-top:4px">${R_time(spot)}${spot.categories && spot.categories[0] ? ' · ' + U.esc(spot.categories[0]) : ''}</div>
            </a>
          </section>
        </div>
      </div>`;
  };

  function R_time(r) {
    const t = F.recipes.totalMin(r);
    return t ? `${t} min` : 'Time not set';
  }
})();
