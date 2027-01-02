# BADGE

An open-world police game set in Westbridge. Stage 1: the Civic Center district, playable on foot and in the patrol SUV.

## Run it

Any static web server works; opening the file directly does not, because browsers block module loading from disk.

    cd badge
    python3 -m http.server 8000

Then open http://localhost:8000. It needs WebGL 2.

## Controls

| | |
|---|---|
| WASD, Shift, mouse | Move, sprint, look |
| F | Get in or out of the cruiser |
| W S A D, Space | Drive, handbrake |
| Q, E, H, L | Lightbar, siren, horn, headlights |
| C | Chase or driver's seat camera |
| M, O, Esc | Map, photo mode, pause |

Gamepad and touch also work.

## Layout

| Path | What it is |
|---|---|
| `src/main.js` | Boot, game state, frame loop |
| `src/engine.js` | Renderer, sky, time of day, quality tiers |
| `src/materials.js` | Ground, wall, glass, foliage shaders |
| `src/city/` | Street grid, buildings, landmarks, props, light baking |
| `src/vehicles.js`, `src/physics.js` | Car rendering, handling, collisions |
| `src/player.js`, `src/characters.js` | Officer, camera, animation |
| `src/traffic.js` | Traffic, parked cars, pedestrians |
| `src/ui.js`, `src/input.js`, `src/audio.js` | Interface, controls, synthesised sound |
| `src/models.js` | Model loading |
| `tools/` | Blender and Python scripts that built the assets, and `shot.mjs`, the headless test harness |
| `docs/TECHNICAL_DIRECTION.md` | Engine decision, visual standards, roadmap |

Some hosts refuse to serve `.glb` files. `node tools/pack_web.mjs <folder>` writes a copy of the game that stores the models as JSON instead.

In the browser console, `BADGE` exposes the running game for testing.
