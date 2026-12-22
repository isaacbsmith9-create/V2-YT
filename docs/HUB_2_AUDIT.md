# Hub 2.0 — Phase 1 Audit & Architecture

Scope: the repository at `claude/jolly-feynman-w1nkcp` as of this audit. Findings come from reading the code. Nothing here has been executed in a browser yet; items marked **(code-read)** are inferred from source and need a live check.

---

## 1. What the project is today

A collection of 9 standalone static HTML pages (about 14.5k lines total) with no build step, no package-managed UI, no tests, and no CI. Each page inlines its own CSS and JS. Shared behaviour is injected through two scripts, `topbar.js` and `sync.js`, which every page loads. Persistence is `localStorage`, mirrored to one Supabase table. The only server code is four Vercel serverless functions in `api/`, which handle WHOOP OAuth and proxying.

| Path | Lines | Role |
|---|---|---|
| `index.html` | 571 | "Dashboard" home: bento tiles linking to other pages, plus a goals/to-do view |
| `main.html` | 1329 | "Rowans Dashboard": a second home page with a goals list and day ring |
| `health.html` | 1472 | Daily Stack (supplements), WHOOP connection, health data |
| `gym.html` | 3698 | Progressive Overload Coach: exercises, split rotation, sessions |
| `finance.html` | 3398 | Net worth, subscriptions, wishlist, incoming orders, FX rates |
| `po-water.html` | 1137 | Water Coach |
| `caffeine.html` | 641 | Caffeine logging |
| `nova-lite.html` | 221 | Nova Lite: AI mentor chat using a user-pasted Anthropic key |
| `avatar-lab.html` | 295 | Avatar Lab (Nova-branded page) |
| `template.html` | 509 | Template for new "daily stack" style pages |
| `topbar.js` | 489 | Shared top bar: water pill with +1 button, pushes to Supabase |
| `sync.js` | 169 | Shared cloud-sync helper (`initCloudSync`) |
| `api/*.js` | ~190 | WHOOP callback, data proxy, token refresh, Supabase config |

Docs: `README.md`, `SETUP.md`, `BUILD_DASHBOARD.md` (a prompt that generated `index.html`).

---

## 2. Feature inventory and classification

Classification key: **KEEP** valuable and functional · **REBUILD** valuable, poorly built · **CONSOLIDATE** duplicate · **REMOVE** redundant · **FUTURE** not needed for initial release.

| Feature | Where | Class | Notes |
|---|---|---|---|
| Goals / To-Do with Day Ring, ticker, streak, rollover, tomorrow planning | `index.html`, `main.html` | **CONSOLIDATE → REBUILD** | Two near-duplicate implementations. The feature set is the best existing model for Today's "Today's Focus" and "Daily Execution". Keys: `goals:YYYY-MM-DD`, `goal_streak_v1`. |
| Daily Stack / supplements (taken state, low-stock flags, versioned items) | `health.html`, `template.html` | **KEEP → REBUILD** | Good habit-like model. `stack:*` keys. Should become a Habit/Routine entity. |
| Water tracker | `po-water.html`, `topbar.js`, `index.html`, `caffeine.html`, `gym.html` (reads profile) | **CONSOLIDATE** | Same key `po_water_v1` is read and written in five places. Keep one service; the others call it. |
| Caffeine log | `caffeine.html` | **KEEP** | Small, self-contained. Becomes a Physical/Nutrition input. |
| Progressive Overload Coach (exercises, split, sessions, settings) | `gym.html` | **KEEP as detailed Athlete tool / REBUILD data model** | Largest page. Maps to the spec's "Athlete OS" role, but Athlete OS is a separate app not in this repo (see §6). |
| Finance (net worth, subscriptions, wishlist, incoming orders, FX) | `finance.html` | **KEEP → FUTURE for Hub core** | Valuable, but the spec does not list finance. Keep as a More-section utility. Fetches `open.er-api.com` for FX. |
| WHOOP connection and recovery/sleep data | `health.html`, `api/whoop-*.js` | **KEEP** | The only real integration in the repo. Serverless proxy is correct. Tokens stored in `localStorage` (see risks). |
| Nova Lite AI mentor chat | `nova-lite.html` | **REBUILD** | Calls Anthropic directly from the browser with a user-pasted key. Works only if the user supplies a key. Not verified live. |
| Avatar Lab | `avatar-lab.html` | **REMOVE or FUTURE** | Not in the spec. Standalone and unclear purpose. |
| Nova "Polish" goal rewrite | `index.html`, `main.html` | **REBUILD** | Built into the goal input. Falls back to plain add when no key is set, so it is inert by default. |
| Top bar navigation | `topbar.js` | **REBUILD** | Injected into each page, so the nav model is per-page. Replace with the 5-destination shell. |
| Template page | `template.html` | **REMOVE** | Scaffolding only. |
| Second Brain, Directors, Command Inbox, Life Balance, Readiness/Recovery formulas, 365, Decision Studio, Weekly Review, Briefings, Schedule/Calendar, Projects, Routines | — | **Not present** | Net-new. Spec items with no existing code. |

Redundancies to remove: `main.html` vs `index.html`, the three `po_water_v1` consumers, `template.html`, `avatar-lab.html`, and the duplicated Supabase config (see §4).

The deleted `ep-2/` folder (commit `561ad9e`) held an older `finance.html` and a standalone variant. Its history is still in git if anything needs recovering.

---

## 3. Data model and sources of truth (current)

No schema exists. Records are JSON blobs in `localStorage`, copied wholesale into Supabase.

| Local key(s) | Owner page | Cloud row (`app_state.key`) |
|---|---|---|
| `goals:YYYY-MM-DD`, `goal_streak_v1` | `main.html` | `goals` |
| `stack:items`, `stack:version`, `stack:low`, `stack:taken:*`, `po_water_v1` | `health.html` | `health` |
| `po_water_v1` | `po-water.html` | `health` ⚠ same row, see §4.1 |
| `caffeine` logs and custom items | `caffeine.html` | `caffeine` |
| `subs`, `wishlist`, `incoming_orders`, `nw_currency`, `nw:*` | `finance.html` | `finance` |
| `gym` data (exercises, sessions, settings) | `gym.html` | (via its own inline sync) |
| WHOOP access/refresh tokens | `health.html` | not synced; device-local |
| Anthropic API key | `nova-lite.html` | not synced; device-local |

Single Supabase table, `public.app_state (key text pk, data jsonb, updated_at)`, with RLS enabled and a policy `anon full access` (per `SETUP.md`). The browser uses the publishable key, so anyone who can load a page can read and overwrite every row.

Source-of-truth status: **none is defined.** `localStorage` is the working copy on each device. Supabase is a last-writer-wins mirror. There is no history, no per-record timestamps, and no merge.

---

## 4. Defects and risks (priority order)

### 4.1 Sync clobbers data across pages — **critical (code-read)**
`health.html` and `po-water.html` both use `appKey: 'health'`. `sync.js` `pushNow()` upserts the *whole row* with `data: collect()`, where `collect()` returns only the keys that page syncs. So:
- `po-water.html` pushes `{po_water_v1}` and overwrites the row, deleting `stack:*` from the cloud.
- On next load, `health.html`'s `applyRemote()` removes local `stack:*` keys that are absent from remote.

Result: opening the water page and then the health page can erase the Daily Stack on that device and in the cloud. This needs a live reproduction before fixing. The fix is a per-key merge or separate `appKey`s.

### 4.2 Missing `lock.js` — **high**
Eight pages load `<script src="lock.js">`, which was deleted in commit `e6e65d0`. The README and SETUP still describe a password screen (`PASSWORD = "qwer"`). Either the gate is gone by design or every page now throws a 404 and the gate is silently absent. Confirm which. If the gate was intended, the pages are currently unprotected.

### 4.3 Overly broad database policy — **high**
`SETUP.md` tells users to create `anon full access` on `app_state`. Any visitor holding the public key can read or overwrite health, finance, and goal data. The publishable key is in `sync.js`, `topbar.js`, and `gym.html`, and is public by design, so the policy is the real exposure. Health and finance data must not sit behind a policy like this.

### 4.4 Secrets and tokens in browser storage — **medium**
WHOOP tokens and the Anthropic key live in `localStorage`. Any XSS or a shared device exposes them. Acceptable for a personal tool, but it should be a stated risk, not an accident.

### 4.5 Duplicated infrastructure — **medium**
- Supabase URL/key defaults are hardcoded in three places.
- `storeGet`/`storeSet`, date-boundary logic, and the Day Ring are re-implemented in `index.html`, `main.html`, and `template.html`.
- The sync helper is duplicated inside `gym.html`.

### 4.6 Non-existent or unverifiable AI — **medium**
The only live AI path is Nova Lite with a user-supplied key. `index.html`/`main.html` Polish is an empty-key placeholder. There is no Director, memory, or data-access layer.

### 4.7 Other
- `BUILD_DASHBOARD.md` and `SETUP.md` describe the old lock/password flow and an older page set.
- No tests, no lint, no CI, so no calculation is testable as-is.
- `finance.html` makes a cross-origin call to `open.er-api.com`; handle failure explicitly.

---

## 5. Analytics and formulas (current)

There is almost no analytics engine.
- Day Ring: time-based percent over an 8 AM–midnight window. Not a performance metric.
- Goal completion: done / total per day, and a consecutive-day streak.
- Water: intake vs. target, `po_water_v1`.
- Gym: progressive-overload logic inside `gym.html` (not audited line by line).
- WHOOP: displays recovery/sleep as returned by the API. No derived scores.

None of the spec's Readiness, Recovery, Sleep Consistency, Training Load, Fatigue, Life Balance, Daily Execution, or Habit Consistency formulas exist. These are new and will be built in the formula engine (§7.4).

---

## 6. Out-of-repo dependencies

The spec names **Athlete OS**, **Macro Lens**, **Recovery Lens**, and **Student Lens** as connected apps, and **Decision Studio** as a utility. None of them is in this repository. I cannot audit their data models, APIs, or whether they are live. The Hub can only integrate with them if they expose an API, a file export, or a shared store. Their status must be confirmed before Phase 5.

---

## 7. Proposed architecture for Hub 2.0

### 7.1 Stack (recommendation: changes the current no-build model)
- **Vite + React + TypeScript** single-page app, output as static files, so the existing Vercel project and `api/` functions still deploy unchanged.
- Layouts split by device: iPhone-first shell with bottom tab bar, and a desktop shell with a sidebar and multi-column grid. Both render the same view-models.
- Charts: a small SVG chart layer. No heavy chart dependency unless a specific chart needs one.
- Tests: Vitest for the formula engine, which is the piece that most needs to be correct.

Why not stay no-build: five destinations, shared state across modules, and a formula engine with test coverage do not fit in standalone files. Keeping it no-build would reproduce the "disconnected widgets" the spec warns against.

### 7.2 Layers (per spec §12)
```
presentation/   screens, components, design tokens, responsive shells
application/   use-cases: complete task, log sleep, schedule block, run briefing
intelligence/  formula engine, recommendations, schedule optimizer, Director routing
data/          repositories, schema, migrations, history log
integrations/  WHOOP (via api/), Athlete OS, Macro Lens, Recovery Lens, Student Lens, Anthropic
```
Presentation never reads storage directly. Each metric carries its own provenance.

### 7.3 Data and source of truth
- **Local-first.** IndexedDB is the device's working store, accessed only through repositories.
- **Records, not blobs.** Typed entities: `Task`, `Event`, `Project`, `Goal`, `Habit`, `HabitLog`, `Routine`, `DailyMetric`, `Workout`, `Meal`, `Note`, `AiAction`. Every record has `id`, `createdAt`, `updatedAt`, `source` (`measured` | `manual` | `calculated` | `estimated`), and `deletedAt` (soft delete).
- **History.** Daily values are stored per day, not overwritten. Changes to goals and schedules write to an append-only `history` table. This is what lets weekly reviews and trends be computed honestly.
- **Ownership.** One owner per category: WHOOP owns measured sleep and recovery. Manual logs own hydration, nutrition, and subjective readiness. Athlete OS, Macro Lens, Recovery Lens, and Student Lens own their detail. Hub stores summaries and links, not copies.
- **Migration.** One importer reads the existing keys: `goals:*`, `stack:*`, `po_water_v1`, `caffeine`, `subs`/`wishlist`/`incoming_orders`, `nw:*`, and gym data. The importer is idempotent and keeps the raw blobs until verified.

### 7.4 Formula engine
- Each metric is a pure function: `inputs → value, confidence, completeness`.
- Each definition declares its formula, input variables, scale, data source, and missing-data rule. Missing inputs reduce confidence and reweight, never silently score as zero.
- Labels: Measured · Manually logged · Calculated · Estimated. Estimated metrics show completeness.
- Every calculation is tested with fixture data.

### 7.5 Sync
- Keep Supabase as the optional cloud mirror (existing data lives there), but:
  - Replace the `anon full access` policy with per-user auth and row ownership before any health or finance data moves.
  - Sync per record with `updatedAt` merge, not whole-row upserts. This fixes §4.1 by design.
  - Show sync status and surface conflicts instead of overwriting.

### 7.6 AI and Directors
- Each Director is a scoped context: a named set of data categories it may read, its own goals, and a decision log. Permissions are explicit per category. Directors send findings to a central Hub intelligence layer, not to each other directly.
- Autonomy follows the spec's table. Every AI action is written to `AiAction` with an undo where practical.
- The Anthropic key stays user-supplied unless a server route is added.

---

## 8. Phased plan (from the spec, adjusted)

| Phase | Scope | Exit criteria |
|---|---|---|
| 1 — Audit & architecture | This document | Approved decisions in §9 |
| 0 — Urgent fixes to the live app | §4.1 sync clobbering, §4.2 missing `lock.js`, §4.3 database policy | Reproduced, fixed, verified on the existing pages |
| 2 — Design system | Tokens, components, iPhone and desktop shells | Components render on iPhone-sized and desktop viewports |
| 3 — Core | Today, Plan, Track, Insights, More shells with real data | Every control performs its action |
| 4 — Data & analytics | Repositories, formula engine, history, importer | Formula tests pass; importer verified against current data |
| 5 — Intelligence | Directors, recommendations, schedule engine, briefings | Recommendations cite the data they use |
| 6 — Advanced | Second Brain, 365, Decision Studio, utilities | — |
| 7 — Testing & polish | Responsive, persistence, performance | — |

Phase 0 is not optional. It fixes live data risks in the current app, and the new app should not inherit them.

---

## 9. Decisions needed before Phase 2

1. **Stack.** Approve Vite + React + TypeScript (recommended) or keep no-build vanilla JS.
2. **Supabase.** Keep as the optional sync backend with auth and per-user policies (recommended), or move to device-only storage until a backend is chosen. The spec says "do not introduce Supabase". It is already in use, so I read that as "do not add new providers" and not as a reason to abandon existing data. Confirm.
3. **Companion apps.** Are Athlete OS, Macro Lens, Recovery Lens, and Student Lens in repos or exports I can access? Without them, their Track sections will show manual-entry fallbacks, not live data.
4. **Legacy pages.** Keep the current pages reachable under `/legacy/` during the rebuild (recommended), so nothing valuable is lost while the new app is built.
5. **Phase 0 now?** Approve fixing §4.1–4.3 on the current pages before the rebuild starts. §4.1 is causing data loss today if the reproduction holds.
