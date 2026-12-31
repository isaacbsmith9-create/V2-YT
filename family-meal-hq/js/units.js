/* Units, ingredient-name normalisation, ingredient line parsing and grocery categories. */
(function () {
  const F = window.FMHQ;
  const X = (F.units = {});

  // Volume factors -> millilitres, weight factors -> grams.
  const VOL = { tsp: 4.92892, tbsp: 14.7868, cup: 236.588, 'fl oz': 29.5735, ml: 1, l: 1000 };
  const WT = { oz: 28.3495, lb: 453.592, g: 1, kg: 1000 };

  // Count-style units keep their own identity (you can't add "cloves" to "cans").
  const COUNT_PAIRS = [
    ['clove', 'cloves'], ['can', 'cans'], ['slice', 'slices'], ['piece', 'pieces'], ['bunch', 'bunches'],
    ['head', 'heads'], ['stalk', 'stalks'], ['sprig', 'sprigs'], ['package', 'packages'], ['jar', 'jars'],
    ['bottle', 'bottles'], ['pinch', 'pinches'], ['bag', 'bags'], ['stick', 'sticks'], ['fillet', 'fillets'],
  ];
  const ALIAS = {
    teaspoon: 'tsp', teaspoons: 'tsp', tsp: 'tsp', tsps: 'tsp',
    tablespoon: 'tbsp', tablespoons: 'tbsp', tbsp: 'tbsp', tbsps: 'tbsp', tbl: 'tbsp', tbs: 'tbsp',
    cup: 'cup', cups: 'cup', c: 'cup',
    'fl oz': 'fl oz', 'fluid ounce': 'fl oz', 'fluid ounces': 'fl oz',
    ounce: 'oz', ounces: 'oz', oz: 'oz',
    pound: 'lb', pounds: 'lb', lb: 'lb', lbs: 'lb',
    gram: 'g', grams: 'g', g: 'g', kilogram: 'kg', kilograms: 'kg', kg: 'kg',
    milliliter: 'ml', milliliters: 'ml', ml: 'ml', liter: 'l', liters: 'l', litre: 'l', litres: 'l', l: 'l',
    pkg: 'package',
  };
  COUNT_PAIRS.forEach(([s, p]) => { ALIAS[s] = s; ALIAS[p] = s; });
  const COUNT_WORDS = new Set(COUNT_PAIRS.map((p) => p[0]).concat(['pkg']));

  // Canonical unit string: '' for "whole" items, otherwise a known unit key.
  X.canon = (u) => {
    const w = String(u || '').toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ').trim();
    return ALIAS[w] || w;
  };
  X.info = (unit) => {
    const c = X.canon(unit);
    if (c in VOL) return { kind: 'vol', factor: VOL[c], unit: c };
    if (c in WT) return { kind: 'wt', factor: WT[c], unit: c };
    return { kind: 'u:' + c, factor: 1, unit: c };
  };
  X.isVolume = (u) => X.info(u).kind === 'vol';
  X.KNOWN_UNITS = ['tsp', 'tbsp', 'cup', 'fl oz', 'ml', 'l', 'oz', 'lb', 'g', 'kg', 'clove', 'can', 'slice', 'piece', 'bunch', 'head', 'stalk', 'sprig', 'package', 'jar', 'bottle', 'pinch', 'bag', 'stick', 'fillet'];

  // Normalised name used as the matching key ("Yellow Onions" ~ "yellow onion").
  X.normName = (name) => {
    let s = String(name || '').toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/[^a-z0-9\s'-]/g, ' ').replace(/\s+/g, ' ').trim();
    const parts = s.split(' ');
    const last = parts.pop() || '';
    let sing = last;
    if (last.length > 3 && /ies$/.test(last)) sing = last.slice(0, -3) + 'y';
    else if (last.length > 3 && /(ches|shes|oes|xes)$/.test(last)) sing = last.slice(0, -2);
    else if (last.length > 3 && /s$/.test(last) && !/ss$/.test(last)) sing = last.slice(0, -1);
    parts.push(sing);
    return parts.join(' ');
  };
  // Matching key: same ingredient + compatible measurement family.
  X.groupKey = (name, unit) => X.normName(name) + '|' + X.info(unit).kind;

  // ---- Grocery categories ----
  X.CATEGORIES = ['Produce', 'Meat and Seafood', 'Dairy and Eggs', 'Bakery', 'Pantry', 'Frozen', 'Condiments and Sauces', 'Other'];
  const RULES = [
    ['Meat and Seafood', /\b(chicken|beef|pork|bacon|sausages?|turkey|steak|ground (beef|pork|turkey|chicken)|shrimp|salmon|fish|tuna|cod|ham|lamb|meatballs?|tilapia|flank|prosciutto|pepperoni|chorizo|breasts?|thighs?|drumsticks?)\b/],
    ['Dairy and Eggs', /\b(milk|butter|cheese|cheddar|mozzarella|parmesan|yogurt|cream|eggs?|feta|ricotta|sour cream)\b/],
    ['Bakery', /\b(bread|tortillas?|buns?|rolls?|pita|baguettes?|bagels?|naan|wraps?|croutons|breadcrumbs)\b/],
    ['Frozen', /\b(frozen|ice cream|popsicles?)\b/],
    ['Condiments and Sauces', /\b(sauces?|ketchup|mustard|mayo|mayonnaise|vinegar|hot sauce|salsa|dressing|sriracha|worcestershire|soy sauce)\b/],
    ['Pantry', /\b(crushed tomatoes|diced tomatoes|tomato paste|tomato sauce|broth|stock|canned|beans|chickpeas|lentils)\b/],
    ['Produce', /\b(onions?|garlic|tomato(es)?|bell peppers?|red peppers?|green peppers?|jalape(n)?os?|chil(i|e)s?|lettuce|spinach|carrots?|celery|potato(es)?|lemons?|limes?|apples?|bananas?|broccoli|cilantro|parsley|ginger|avocados?|cucumbers?|zucchini|mushrooms?|scallions?|green onions?|kale|cabbage|berr(y|ies)|corn|squash|herbs?|fruit|basil leaves|mint)\b/],
    ['Pantry', /\b(flour|sugar|rice|pasta|spaghetti|penne|noodles?|oil|olive oil|salt|black pepper|pepper|oregano|basil|thyme|cumin|paprika|chili powder|cinnamon|spices?|vanilla|baking (soda|powder)|cornstarch|honey|oats|stock cubes?)\b/],
  ];
  X.categoryFor = (name) => {
    const s = String(name || '').toLowerCase();
    for (const [cat, re] of RULES) if (re.test(s)) return cat;
    return 'Other';
  };

  // ---- Ingredient line parsing: "2 lb chicken thighs, boneless" -> {qty, unit, name, note} ----
  X.parseLine = (raw) => {
    let s = String(raw || '').replace(/^\s*(?:[-*•–]|\d+[.)])\s+/, '').trim();
    if (!s || /:$/.test(s)) return null; // blank or a sub-heading like "For the sauce:"
    let qty = null;
    const qm = s.match(/^(\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+\s*[¼½¾⅓⅔⅛]?|[¼½¾⅓⅔⅛])\s*(?:-\s*\d+(?:\.\d+)?\s*)?/);
    if (qm) { qty = F.util.parseQty(qm[1]); s = s.slice(qm[0].length).trim(); }
    let note = '';
    const pm = s.match(/^\(([^)]*)\)\s*/);
    if (pm) { note = pm[1].trim(); s = s.slice(pm[0].length); }
    let unit = '';
    const um = s.match(/^(fl\.?\s*oz|[a-zA-Z#]+\.?)(?=\s|$)/i);
    if (um) {
      const w = um[1].toLowerCase().replace(/\./g, '').replace(/\s+/g, ' ');
      if (ALIAS[w] || COUNT_WORDS.has(w)) { unit = X.canon(w); s = s.slice(um[0].length).trim(); }
    }
    s = s.replace(/^of\s+/i, '');
    const parts = s.split(',');
    const name = parts.shift().trim();
    const rest = parts.join(',').trim();
    if (rest) note = note ? `${note}, ${rest}` : rest;
    if (!name) return null;
    return { qty, unit, name, note };
  };
})();
