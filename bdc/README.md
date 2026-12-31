# Basketball Development Center (BDC) — v1.0

*Your Development. Your Advantage.*

A standalone personal basketball development app. It recommends today's workout from your priorities, records what you actually do, adapts difficulty from your feedback, and keeps the basketball knowledge you approve. Plain HTML, CSS and JavaScript with no build step and no external services. Data stays in the browser.

## Run it

Any static host works. Locally:

```bash
cd bdc
python3 -m http.server 8080
# open http://localhost:8080
```

On iPhone: open the hosted URL in Safari, then Share → **Add to Home Screen**. It runs full-screen and works offline after the first load.

## The six destinations

| Screen | What it does |
|---|---|
| **Home** (Command Center) | Today's recommended workout with a preview and reasons, START TRAINING, readiness (fatigue/soreness), weekly consistency, 14-day development breakdown, shooting goals, next development areas, recent sessions and recent knowledge. |
| **Train** | **Workout Builder**: generate by time and focus, reorder, change sets/targets/rest, regenerate or substitute any drill, add drills, save and duplicate workouts. **Active Workout**: current drill, set counter, MAKE/MISS logging with undo, rep counter, set and rest timers, skip, substitute, edit, next-drill preview, completion %. **Log results**: makes, attempts, sets and reps per drill, felt easy/hard per drill, session difficulty, overall rating, notes. |
| **Library** | Searchable drill library with categories. Every drill has instructions, purpose, cues, progressions, game transfer, equipment, partner status and a solo alternative. Custom drills, edits to built-ins (with restore), duplicate-name protection. |
| **Video Lab** | Submit a source (URL, transcript or captions, subtitle file, notes). Review the analysis, approve what you keep, and save knowledge and drills. Import a Claude analysis as JSON. **Knowledge Library**: searchable, categorized, editable. |
| **Performance** | Shooting by shot type and location, shooting % trend and session-to-session consistency, weekly sessions, skill distribution, development trend (last 14 vs prior 14 days). Only recorded data is shown. |
| **My Development** | Profile, priority order (changes tomorrow's recommendations), strengths and areas to improve derived from your records, measurable goals, milestones and roadmap, practice/game schedule, data export, import and reset. |

## How the recommendations work

- **Shooting first**: shooting is always included in a full session.
- **Priority order**: other categories are chosen by how underserved they are, weighted by your priority list.
- **Rotation**: drills used recently or in the last session are deprioritized.
- **Feedback**: "felt easy" moves a drill up one progression level (more reps or time, harder constraint). "Felt hard" moves it down one. Levels range from −2 to +3.
- **Constraints**: a game or practice today or tomorrow, or fatigue of 4/5 or higher, caps the session at 25 minutes.
- **Explained**: each drill shows why it was chosen, including when saved knowledge in that category informed it.

## Video Lab: what it can and cannot do

- BDC runs entirely in your browser. **It cannot open YouTube, Instagram or TikTok, or fetch captions or video.** No external APIs are used.
- For a source, paste its transcript or captions, or upload a `.srt`, `.vtt` or `.txt` file. The app shows this limitation whenever a social link has no supplied text, and never invents content for it.
- **Local analysis is keyword-based.** It finds sentences with sets, reps, times and drill words, matches known library drills, and picks out key sentences as concepts. Every item is labelled *Stated in source*. Missing fields are flagged and never filled with invented values.
- For deeper analysis, **Copy analysis prompt**, run it in a Claude conversation, and paste the JSON result into **Import a Claude analysis**. Imported items are labelled *AI interpretation*.
- Nothing is saved until you review it and approve.

## Data, privacy and backup

- All data lives in this browser's localStorage. Clearing site data erases it.
- **My Development → Data → Export backup** downloads a JSON file. Import restores it on any device.
- Keep backups before switching browsers or clearing data.

## File layout

```
bdc/
├── index.html          App shell
├── css/styles.css      Design tokens (Black + Gold + Ivory) and components
└── js/
    ├── data.js         Categories, shot types, zones, knowledge categories, built-in drills
    ├── store.js        Persistence (DB), backup, import, reset
    ├── engine.js       Recommendations, progression, analytics, transcript analyzer
    └── app.js          Routing, views, actions, forms, timers
```

Built-in drills are in `js/data.js`. Edits made in the app are stored separately, so the original file stays intact.

## Design

Palette: background `#111214`, gold `#D6AD55` (primary actions, selected states, key metrics), ivory `#F3EBDD` (headings), surfaces `#1C1D20` and `#252629`, borders `#343438`, secondary text `#A5A5A5`, muted `#777777`. Status: success `#55B88A`, warning `#E8AE55`, error `#E36B6B`. Mobile-first with a bottom tab bar. A sidebar appears at 900px and wider.
