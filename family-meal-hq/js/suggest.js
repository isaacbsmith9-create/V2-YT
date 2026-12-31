/* Dinner suggestions. Allergies are hard exclusions; dislikes and diets are penalties; history avoids repeats. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const X = F.units;
  const R = F.recipes;
  const S = (F.suggest = {});

  const RECENT_DAYS = 28;

  // Returns every recipe with a score, reasons, and blocked flag.
  S.score = (state, week) => {
    const members = state.members;
    const thisWeek = new Set((state.plans[week] ? state.plans[week].days : []).filter(Boolean));
    const pantryKeys = new Set(state.pantry.filter((p) => !U.isExpired(p)).map((p) => X.normName(p.name)));
    const weekStartMs = U.parseYmd(week).getTime();

    // Categories already planned this week.
    const weekCats = new Map();
    (state.plans[week] ? state.plans[week].days : []).forEach((id) => {
      const pr = id && state.recipes.find((x) => x.id === id);
      if (pr) (pr.categories || []).forEach((c) => weekCats.set(c, (weekCats.get(c) || 0) + 1));
    });

    // Recent history: recipe id -> count of times planned in the last RECENT_DAYS days (before this week).
    const recent = new Map();
    Object.entries(state.plans).forEach(([ws, plan]) => {
      if (ws === week) return;
      const gap = (weekStartMs - U.parseYmd(ws).getTime()) / 86400000;
      if (gap <= 0 || gap > RECENT_DAYS + 6) return;
      plan.days.forEach((id) => { if (id) recent.set(id, (recent.get(id) || 0) + 1); });
    });

    return state.recipes.map((r) => {
      const reasons = [];
      let score = 0;
      let blocked = false;
      const blockers = [];

      // Allergies: hard exclusion, never treated as a dislike.
      members.forEach((m) => (m.allergies || []).forEach((a) => {
        const hits = R.matchIngredients(r, a);
        if (hits.length) { blocked = true; blockers.push(`${m.name} is allergic to ${a}`); }
      }));

      // Dislikes and ingredient avoidances: penalties.
      members.forEach((m) => {
        (m.dislikes || []).forEach((d) => {
          if (R.matchIngredients(r, d).length) { score -= 6; reasons.push({ t: `${m.name} dislikes ${d}`, s: -1 }); }
        });
        (m.avoids || []).forEach((d) => {
          if (R.matchIngredients(r, d).length) { score -= 4; reasons.push({ t: `Avoids ${d}`, s: -1 }); }
        });
        (m.likes || []).forEach((l) => {
          if (R.matchIngredients(r, l).length) { score += 2; reasons.push({ t: `${m.name} likes ${l}`, s: 1 }); }
        });
      });

      // Diets: a conflict is a strong penalty.
      members.forEach((m) => (m.diet || []).forEach((d) => {
        const conflict =
          (d === 'Vegetarian' && (R.MEAT.test(R.ingredientText(r)))) ||
          (d === 'Vegan' && (R.MEAT.test(R.ingredientText(r)) || R.DAIRY.test(R.ingredientText(r)) || R.EGG.test(R.ingredientText(r)))) ||
          (d === 'Gluten-free' && R.matchIngredients(r, 'gluten').length > 0) ||
          (d === 'Dairy-free' && R.matchIngredients(r, 'dairy').length > 0);
        if (conflict) { score -= 15; reasons.push({ t: `Not ${d.toLowerCase()}`, s: -1 }); }
      }));

      // Favourites.
      const fav = members.filter((m) => (m.favorites || []).some((f) => f.trim().toLowerCase() === r.name.trim().toLowerCase()));
      if (fav.length) { score += 5 * fav.length; reasons.push({ t: `${fav.map((m) => m.name).join(' & ')}'s favourite`, s: 1 }); }
      if (r.favorite) { score += 3; reasons.push({ t: 'Family favourite', s: 1 }); }

      // Variety: recent repeats are penalised; already planned this week is excluded by callers.
      const rc = recent.get(r.id) || 0;
      if (rc) { score -= 3 * rc; reasons.push({ t: rc === 1 ? 'Made recently' : `Made ${rc} times lately`, s: -1 }); }
      if (thisWeek.has(r.id)) { score -= 50; reasons.push({ t: 'Already this week', s: -1 }); }

      // Category balance: avoid stacking the same category (e.g. three chicken nights).
      const cats = r.categories || [];
      const heavy = cats.filter((c) => (weekCats.get(c) || 0) >= 2);
      if (heavy.length) { score -= 4; reasons.push({ t: `Lots of ${heavy[0]} this week`, s: -1 }); }

      // Pantry: reward recipes you can make with what's on hand.
      const names = r.ingredients.map((i) => X.normName(i.name)).filter(Boolean);
      const have = names.filter((n) => pantryKeys.has(n)).length;
      if (names.length && have) {
        score += Math.round((have / names.length) * 6);
        reasons.push({ t: `${have} of ${names.length} in pantry`, s: 1 });
      }

      // Time.
      const total = R.totalMin(r);
      if (total && total <= 30) { score += 2; reasons.push({ t: `Quick · ${total} min`, s: 1 }); }
      else if (total > 75) { score -= 2; reasons.push({ t: `Long · ${total} min`, s: -1 }); }

      return { recipe: r, score, reasons, blocked, blockers, planned: thisWeek.has(r.id) };
    });
  };

  // Ranked suggestions. Excludes allergens and (by default) anything already planned this week.
  S.rank = (state, week, opts = {}) => {
    const { limit = 6, includePlanned = false } = opts;
    return S.score(state, week)
      .filter((x) => !x.blocked && (includePlanned || !x.planned))
      .sort((a, b) => b.score - a.score || a.recipe.name.localeCompare(b.recipe.name))
      .slice(0, limit);
  };

  // Recipes that would conflict with a member's allergy, for warnings in the planner.
  S.allergyWarnings = (state, recipe) => {
    const out = [];
    state.members.forEach((m) => (m.allergies || []).forEach((a) => {
      const hits = R.matchIngredients(recipe, a);
      if (hits.length) out.push({ member: m.name, allergy: a, hits });
    }));
    return out;
  };
})();
