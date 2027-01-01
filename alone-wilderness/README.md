# ALONE — THE WILDERNESS

A first-person wilderness survival game for desktop browsers. You are separated from your group in a fictional Pacific Northwest valley with a cut arm, a bottle of water and a couple of days of food. Everything (terrain, trees, animals, sound) is generated in code; there are no downloaded assets.

## Run it

Needs Node 18 or newer.

```bash
cd alone-wilderness
npm install
npm run dev        # http://localhost:5173
```

Production build: `npm run build`, then `npm run preview` (http://localhost:4173). The `dist/` folder is static and can go on any web host.

## Controls

| Key | Action | Key | Action |
| --- | --- | --- | --- |
| W A S D | Walk | I or Tab | Backpack |
| Shift / Ctrl / Space | Sprint / crouch / jump | C | Crafting and building |
| Mouse | Look | M | Map (click for a marker, scroll to zoom) |
| E | Interact, cook, reel in | J | Journal |
| Left click | Use tool, draw bow (hold), build | H | Condition |
| Right click | Throw spear, cancel building | G / T / B | Eat / drink / treat wounds |
| Q | Change held tool | R | Rest or sleep |
| F | Flashlight | N | Drop a map marker |
| Esc | Pause | | |

## First day

1. Press B to bandage your arm.
2. Gather sticks, stones, dry grass and pinecones.
3. Build a fire ring, light it, and boil the water you drink.
4. Get a lean-to up before dark. Wolves keep clear of fire.

The long goal is the radio at the ranger station: it needs a battery and a fuse.

## Structure

```
src/game/         Rules with no rendering: world, survival, weather, wildlife, actions, saves, audio
  sim.ts          One fixed-order step that drives everything
  world.ts        Seeded terrain, regions, trails, landmarks, collision
src/components/   Three.js scene: sky, terrain, water, vegetation, creatures, props, hands
src/ui/           HUD, panels, menus, styles
tests/unit/       Rule tests (Vitest)
tests/playthrough.mjs   Plays the built game in Chromium
```

## Tests

```bash
npm test                          # rules
npm run build && npm run test:e2e # full playthrough in a real browser
```

The playthrough needs Playwright: `npm i -D playwright && npx playwright install chromium`. Add `SHOTS=some/folder` to keep screenshots. It opens the game with `?debug`, which exposes the game state to the test; normal play does not.

## Saves

Three slots and an autosave, stored in this browser's IndexedDB. Each save has a checksum, so a damaged one is reported and not loaded. Clearing site data deletes them.

## Performance

Settings has three graphics levels. "Lower resolution automatically" is on by default and trades sharpness for frame rate. Turn on the FPS counter to see what your machine does.
