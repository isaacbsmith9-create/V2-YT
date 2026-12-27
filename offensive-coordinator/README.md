# Offensive Coordinator

A standalone basketball offensive intelligence app for college and professional offense: play creation, a 3D tactical lab, counters, personnel, scouting, game planning, play calling, and analytics. It has no build step and no external services.

## Run

```bash
cd offensive-coordinator
python3 -m http.server 8080   # any static server works
# open http://localhost:8080
```

ES modules need to be served over HTTP, so opening `index.html` directly from disk won't work. Three.js is vendored under `vendor/` (r160, MIT). `OrbitControls` comes from the same release.

Data lives in the browser's `localStorage` under the key `boc.v1`. Use **Export** and **Import** in the top bar for backups.

## Department status

Labels are honest. **Live** means implemented and usable. **Rule-based** means deterministic logic, not a language model. **Partial** means part of the scope is implemented and the rest is planned. **Planned** means architecture only.

| # | Department | Status | What works now |
|---|---|---|---|
| 1 | Offensive Headquarters | Live | Identity, systems, recent and favorite plays, game plans, priorities, personnel summary, scouting, performance (from entered data), status panel, coordinator prompt |
| 2 | Offensive Identity | Live | Create and edit multiple identities; set philosophy, pace, spacing, movement, screening, transition, shot priorities, formations, actions, late clock; compare two identities side by side |
| 3 | Offensive Systems Library | Live | 12 systems and 22 actions with all required fields; search; add to the active identity; compose custom systems |
| 4 | Playbook Management | Live | Search and filter; favorites; edit name, objective, tags, situations, notes; duplicate; delete with confirmation |
| 5 | AI Play Creator | Rule-based | Natural-language objective is classified into one of 7 tactical templates. Output has all 18 requested fields. Regenerate only entry, side, late-clock, or counters. No language model is connected |
| 6 | 3D Play Laboratory | Live | Three.js half court with markings, basket, backboard, paint, FT line, 3-point line; 10 players labeled; ball with pass arcs; path lines; screen markers; play, pause, replay, rewind, step, speed; perspective, overhead, and sideline cameras; drag to set starting positions; step editor with court-picked destinations; save or discard |
| 7 | Defensive Intelligence | Partial | Scheme reference for 15 coverages. Six rule-based reactions (switch, drop, blitz, hedge, ice, show-and-recover) computed from the play's geometry. Coverage recognition from film or tracking data is **planned** |
| 8 | Counter Generator | Rule-based | Each play gets one counter per reaction, with explanation and why it works. Decision tree view. Each branch visualizes in the 3D lab |
| 9 | Personnel and Lineups | Partial | Roster with 10 ratings and written observations. Lineup selector (up to five) with rule-based recommendations. Compatibility is based on the ratings you entered. Measured lineup data is **planned** |
| 10 | Opponent Scouting | Live | Notes by team, subject, category; evidence labeled as observed, statistical, or hypothesis; grouped report |
| 11 | Game Planning | Live | Opponent plans with priorities, opening plays linked to the playbook, first-quarter, matchup, counter, personnel, adjustment, and situational sections |
| 12 | Offensive Play Calling | Rule-based | Score, time, shot clock, and defense produce a recommended play, primary and secondary options, alternative, and a counter to prepare. The coach makes the call; no live game feed |
| 13 | Offensive Analytics | Partial | Record runs by play, system, and lineup. Computes PPP, eFG%, turnover rate, and 3-point rate from entered data only. Film or tracking import is **planned** |
| 14 | Situational Offense | Live | All 13 situations with linked plays; create a play for any situation with one click |
| 15 | Coordinator Chat | Rule-based | Answers from saved data and the library: creates plays, compares systems, explains actions, reports scouting, identity, roster, and play calls. No language model |

## Architecture

```
js/
  core/      geometry.js  court coordinates and shot zones (feet)
             store.js     persistence, collections, export/import
             analytics.js metrics from entered runs only
  intel/     knowledge.js systems, actions, situations (reference)
             defense.js   coverage reference; reaction logic
  sim/       engine.js    pure simulation: step list → timeline → sampled state
             lab3d.js     Three.js renderer, camera, drag, playback
  ai/        generator.js play templates, counters, regeneration
             coordinator.js play calling, lineups, scouting report, chat router
  ui/        dom.js       element and modal helpers
             views-core.js  HQ, identity, systems, playbook, creator
             views-lab.js   3D lab, counter generator
             views-ops.js   personnel, scouting, game plan, calling, situational, analytics, defense, chat
  main.js    router, navigation, data tools
```

The simulation engine knows nothing about rendering. The lab only draws what `sampleAt()` returns. Counters and defensive reactions are generated from the same step format the lab plays back, so a counter can be visualized directly.

### Play data model

```
play = {
  name, objective, system, formation, tags[], situations[], favorite, notes,
  setup:  { off: {'1': [x,y], …}, def: {'X1': [x,y], …}, assign: {'X1': '1'}, ball: '1' },
  steps:  [ { id, ms, note, moves: [{id, to}], pass?: {from,to}, dribble?: id,
              shot?: {by,type}, screen?: {by,at} } ],
  branches: [ { id, reaction, name, explanation, why, triggerIndex,
                reactionSteps[], counterSteps[], warnings[] } ],
  reads[], endings[], personnel, defenseScheme, source, generatorVersion
}
```

Offense is labeled `1`–`5`, defense `X1`–`X5`. Coordinates are feet on a half court: baseline at y=0, hoop at y=5.25, half-court at y=47.

Editing a saved play updates the same record by `id`, so nothing is duplicated.

## Not built yet

- Language-model play generation. The current generator is template-based and will produce the same family of plays for similar objectives.
- Film or tracking-data import, and recognition of a team's actual coverages.
- Full-court and press-break diagrams in the 3D lab.
- Multi-device sync. Data is local to one browser.
- Measured lineup statistics. Only entered runs count.

## Principles

- Simulated results are never presented as statistics. Analytics only count runs the user entered.
- Observed, statistical, and hypothesis notes are kept separate.
- Every control performs its stated action. Anything not built is labeled above.
