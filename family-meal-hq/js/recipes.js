/* Recipe processing: text import parsing, allergen and diet checks, starter recipes. */
(function () {
  const F = window.FMHQ;
  const U = F.util;
  const X = F.units;
  const R = (F.recipes = {});

  R.CATEGORIES = ['Chicken', 'Beef', 'Pork', 'Seafood', 'Vegetarian', 'Pasta', 'Soups & Stews', 'Sheet Pan', 'One Pot', 'Slow Cooker', 'Quick', 'Tacos & Mexican', 'Asian', 'Comfort'];
  R.DIETS = ['Vegetarian', 'Vegan', 'Gluten-free', 'Dairy-free'];

  // Allergen / diet vocabulary. An allergy term expands to these ingredient words.
  const EXPAND = {
    dairy: ['milk', 'cheese', 'cheddar', 'mozzarella', 'parmesan', 'butter', 'cream', 'yogurt', 'feta', 'ricotta'],
    egg: ['egg', 'eggs', 'mayonnaise', 'mayo'],
    gluten: ['flour', 'bread', 'pasta', 'spaghetti', 'noodle', 'noodles', 'tortilla', 'tortillas', 'wheat', 'breadcrumbs', 'soy sauce'],
    nut: ['almond', 'walnut', 'cashew', 'pecan', 'pistachio', 'hazelnut', 'macadamia', 'peanut'],
    peanut: ['peanut', 'peanuts', 'peanut butter'],
    shellfish: ['shrimp', 'crab', 'lobster', 'prawn', 'scallop', 'clam', 'mussel', 'oyster'],
    fish: ['fish', 'salmon', 'tuna', 'cod', 'tilapia', 'anchovy'],
    soy: ['soy', 'soy sauce', 'tofu', 'edamame', 'miso'],
    sesame: ['sesame', 'tahini'],
  };
  R.MEAT = /\b(chicken|beef|pork|bacon|ham|sausages?|turkey|steak|lamb|fish|salmon|shrimp|tuna|cod|meat|prosciutto|pepperoni|chorizo|meatballs?|flank|brisket|tilapia)\b/i;
  R.DAIRY = /\b(milk|cheese|cheddar|mozzarella|parmesan|butter|cream|yogurt|feta|ricotta)\b/i;
  R.EGG = /\beggs?\b/i;

  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const wordRe = (term) => new RegExp('\\b' + esc(term.toLowerCase().trim()) + '(e?s)?\\b', 'i');
  R.termsFor = (allergyOrDislike) => {
    const t = allergyOrDislike.toLowerCase().trim();
    return [t, ...(EXPAND[t] || []), ...(EXPAND[t.replace(/s$/, '')] || [])];
  };
  // Does any ingredient match the term (or the term's expansion)? Returns the matched ingredient names.
  R.matchIngredients = (recipe, term) => {
    const terms = R.termsFor(term);
    const hits = [];
    recipe.ingredients.forEach((i) => {
      if (terms.some((t) => wordRe(t).test(i.name))) hits.push(i.name);
    });
    return hits;
  };
  R.ingredientText = (recipe) => recipe.ingredients.map((i) => i.name).join(' | ');

  // Scale a quantity for display (count, not unit-converted).
  R.scaleQty = (qty, factor) => (qty == null ? null : qty * factor);

  R.totalMin = (r) => (r.prepMin || 0) + (r.cookMin || 0);

  // ---- Text import -----------------------------------------------------------
  const HDR_ING = /^(ingredients?)\s*:?\s*$/i;
  const HDR_INS = /^(instructions?|directions?|method|steps?|preparation|procedure|how to make( it)?)\s*:?\s*$/i;
  // A metadata line is "Serves 4", "Prep: 10 min", "Cook time 25 min"; a step like "Cook pasta" is not.
  const META = /^(serves?|servings?|yield|makes|prep(aration)?(\s+time)?|cook(ing)?(\s+time)?|total(\s+time)?)\s*:?\s*\d/i;
  const VERB = /^(preheat|heat|mix|add|bake|cook|stir|combine|whisk|season|place|pour|serve|toss|simmer|roast|let|chop|slice|brown|drain|remove|transfer|set|cut|spread|sprinkle|marinate|divide|return|top|garnish|bring|reduce|turn|flip|cover|fold|blend|saute|sauté|fry|grill|boil|melt|wrap|layer|assemble|store)\b/i;

  const toMin = (n, unit) => {
    const u = String(unit || 'min').toLowerCase();
    return u.startsWith('h') ? n * 60 : n;
  };

  R.parseText = (text) => {
    const lines = String(text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const out = { name: '', ingredients: [], instructions: [], prepMin: null, cookMin: null, servings: null, notes: '' };
    const head = [];
    let mode = 'head';
    let headerFound = false;
    for (const l of lines) {
      if (HDR_ING.test(l)) { mode = 'ing'; headerFound = true; continue; }
      if (HDR_INS.test(l)) { mode = 'ins'; headerFound = true; continue; }
      if (mode === 'head') { head.push(l); continue; }
      if (mode === 'ing') { const p = X.parseLine(l); if (p) out.ingredients.push(p); continue; }
      out.instructions.push(l.replace(/^(step\s*)?\d+[.):-]?\s+/i, '').trim());
    }

    if (!headerFound) {
      // No headers: first line is the title, then short quantity-led lines are ingredients until the method starts.
      const rest = head.slice(1);
      let ingMode = true;
      rest.forEach((l) => {
        if (META.test(l)) return;
        const looksIng = !VERB.test(l) && (/^\s*(\d|[¼½¾⅓⅔⅛])/.test(l) || (l.length <= 60 && !/[.!]$/.test(l)));
        if (ingMode && looksIng) { const p = X.parseLine(l); if (p) out.ingredients.push(p); return; }
        ingMode = false;
        out.instructions.push(l.replace(/^(step\s*)?\d+[.):-]?\s+/i, '').trim());
      });
      if (head[0] && !META.test(head[0])) out.name = head[0];
    } else {
      const titleLine = head.find((l) => !META.test(l) && !/^(by|from)\b/i.test(l));
      out.name = titleLine || '';
    }
    out.name = out.name.replace(/[#*_]/g, '').slice(0, 80).trim();

    const meta = lines.join('\n');
    const sv = meta.match(/(?:serves|servings?|makes|yield)\s*:?\s*(\d+)/i) || meta.match(/(\d+)\s+servings?/i);
    if (sv) out.servings = parseInt(sv[1], 10);
    const prep = meta.match(/prep(?:aration)?(?:\s+time)?\s*:?\s*(\d+)\s*(min(?:ute)?s?|hours?|hrs?|h)?\b/i);
    if (prep) out.prepMin = toMin(parseInt(prep[1], 10), prep[2]);
    const cook = meta.match(/(?:cook(?:ing)?|bake|roast|total)(?:\s+time)?\s*:?\s*(\d+)\s*(min(?:ute)?s?|hours?|hrs?|h)?\b/i);
    if (cook) out.cookMin = toMin(parseInt(cook[1], 10), cook[2]);
    if (out.cookMin == null) {
      const any = out.instructions.join(' ').match(/(\d+)\s*(minutes?|mins?|hours?|hrs?)\b/i);
      if (any) out.cookMin = toMin(parseInt(any[1], 10), any[2]);
    }
    return out;
  };

  // ---- Starter recipes (real, ordinary dinners; the family can edit or delete them) ----
  R.STARTERS = [
    {
      name: 'Sheet-Pan Lemon Garlic Chicken & Potatoes', servings: 4, prepMin: 15, cookMin: 40, categories: ['Chicken', 'Sheet Pan'], favorite: true,
      ingredients: '2 lb boneless chicken thighs\n2 lb baby potatoes, halved\n3 tbsp olive oil\n4 cloves garlic, minced\n1 lemon, sliced\n1 tsp salt\n1 tsp dried oregano\n1/2 tsp black pepper',
      steps: 'Heat oven to 425°F.\nToss potatoes with 1 tbsp oil, half the salt and pepper. Spread on a sheet pan and roast 15 minutes.\nRub chicken with remaining oil, garlic, oregano and salt. Nestle onto the pan with lemon slices.\nRoast 25 minutes more, until chicken reaches 165°F.',
      notes: 'Double the potatoes if you have teens.',
    },
    {
      name: 'Spaghetti Bolognese', servings: 4, prepMin: 10, cookMin: 45, categories: ['Pasta', 'Comfort'], favorite: false,
      ingredients: '1 lb ground beef\n1 yellow onion, diced\n3 cloves garlic, minced\n1 carrot, grated\n2 tbsp tomato paste\n28 oz crushed tomatoes\n1 tsp dried basil\n1 lb spaghetti\n2 tbsp olive oil\nsalt and pepper to taste',
      steps: 'Bring a large pot of salted water to a boil.\nHeat oil in a wide pan. Cook onion and carrot 5 minutes until soft.\nAdd beef and garlic; brown for 6-8 minutes. Stir in tomato paste for 1 minute.\nAdd crushed tomatoes and basil. Simmer 30 minutes.\nCook spaghetti until al dente, drain, and toss with the sauce.',
      notes: '',
    },
    {
      name: 'Chicken Fajita Tacos', servings: 4, prepMin: 15, cookMin: 15, categories: ['Chicken', 'Tacos & Mexican', 'Quick'], favorite: true,
      ingredients: '1 1/2 lb chicken breast, sliced thin\n1 red bell pepper, sliced\n1 green bell pepper, sliced\n1 yellow onion, sliced\n2 tbsp olive oil\n1 tbsp chili powder\n1 tsp cumin\n1 lime\n8 flour tortillas\n1 cup shredded cheddar cheese\n1/2 cup sour cream',
      steps: 'Toss chicken with chili powder, cumin, half the lime juice and a pinch of salt.\nHeat oil in a large skillet over high heat. Cook chicken 5-6 minutes until cooked through; set aside.\nSaute peppers and onion 6-7 minutes until charred at the edges.\nWarm tortillas, fill with chicken and vegetables, top with cheese, sour cream and the rest of the lime.',
      notes: '',
    },
    {
      name: 'Beef & Broccoli Stir-Fry', servings: 4, prepMin: 15, cookMin: 12, categories: ['Beef', 'Asian', 'Quick'], favorite: false,
      ingredients: '1 lb flank steak, thinly sliced\n3 tbsp soy sauce\n1 tbsp cornstarch\n4 cups broccoli florets\n2 cloves garlic, minced\n1 tbsp fresh ginger, grated\n1 tbsp vegetable oil\n1/2 cup beef broth\n1 tbsp brown sugar',
      steps: 'Marinate beef in 2 tbsp soy sauce and the cornstarch for 10 minutes.\nHeat oil in a wok over high heat. Sear beef in batches, about 2 minutes each; set aside.\nAdd broccoli and 2 tbsp water; cover 2 minutes until bright green.\nAdd garlic and ginger for 30 seconds. Return beef and add broth, remaining soy sauce and brown sugar. Toss until glossy.',
      notes: '',
    },
  ];
  R.starterRecipes = () => R.STARTERS.map((s) => {
    const ingredients = s.ingredients.split('\n').map((l) => X.parseLine(l)).filter(Boolean);
    return {
      id: U.uid(), name: s.name, image: '', ingredients,
      instructions: s.steps.split('\n').map((x) => x.trim()).filter(Boolean),
      prepMin: s.prepMin, cookMin: s.cookMin, servings: s.servings, categories: s.categories, tags: [],
      notes: s.notes, favorite: s.favorite, sourceUrl: '', createdAt: Date.now(), updatedAt: Date.now(),
    };
  });
})();
