# Family Meal HQ

Plan. Cook. Enjoy.

A dinner-planning app for families: a weekly dinner calendar, a recipe library with import, an automatic grocery list that knows what's already in your pantry, pantry tracking, family preferences and allergies, and suggestions that avoid repeats.

## Open it

Open `index.html` in a browser. No build step, no install, no account. Data is saved in the browser's `localStorage` on that device.

## What works

| Area | What it does |
|---|---|
| Home | Tonight, this week's 7 nights, shopping progress, pantry alerts, suggested dinners, recipe spotlight, quick actions |
| Planner | Monday–Sunday. Add, replace, move (swaps if occupied), remove, leave nights open. Week navigation. Copy last week into open nights. Fill open nights with suggestions. Confirm plan. Workflow steps. Warns on allergens and on the same dinner twice in one week |
| Recipes | Searchable library, category and favourite filters. Add, edit, delete (confirmed), duplicate, favourite. Serving-size scaling. Food photos (resized on upload) |
| Import | Paste recipe text, paste an Instagram caption (the link is saved), upload a screenshot or photo, or enter manually. Every import goes through a review form before saving |
| Shopping | Built from the week's dinners, scaled to family size. Combines duplicates and compatible units (cups/tbsp/tsp, lb/oz/g, count units). Categories. Manual add, edit, remove. Tick off items. Regenerate keeps your manual items and ticked items. "Stock pantry" adds bought items to the pantry |
| Pantry | Add, edit, remove. Quantities, units, expiry dates, categories. "Running low" flag (also added to the list). Expired and expiring-soon alerts. Shows which upcoming dinners the pantry covers. Pantry is subtracted from the list automatically. "Use this week's dinners" shows the proposed changes and only applies them after you confirm |
| Family | Members with favourite meals, dislikes, allergies, diets, and ingredient likes and avoids. Allergies hard-block recipes from suggestions and are flagged in the planner. Dislikes lower the ranking |
| Settings | Household name, default family size for scaling, starter dinners, export and import of a JSON backup, reset (confirmed) |

## Suggestion logic

Ranking is a score per recipe, shown with its reasons:

- **Blocked:** any allergen match for any member.
- **Penalties:** dislikes, avoided ingredients, diet conflicts (vegetarian, vegan, gluten-free, dairy-free), made in the last four weeks, too many of one category this week, already planned this week.
- **Boosts:** family favourites (by exact name), your favourite flag, liked ingredients, ingredients you already have in the pantry, quick recipes (30 minutes or less).

## Known limits

- **No live sync between devices.** Data lives on each device. Use Settings → Export backup and Import backup to move it. A real shared household needs a server. The data is already organised as one household so that can be added later.
- **Instagram links can't be fetched** from the browser (Instagram content is often private, and cross-site requests are blocked). The link is saved, and you paste the caption to extract the recipe.
- **Screenshots aren't read automatically.** The photo is saved, and you paste or type the text from it to extract the recipe.
- **Recipe photos are yours.** Recipes without a photo show a gold initial until you add one.
- Recipe text parsing is heuristic. The review step exists so you can correct anything.
