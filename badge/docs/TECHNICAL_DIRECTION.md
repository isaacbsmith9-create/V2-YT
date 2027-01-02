# BADGE: technical direction

## Where the project started

The repository held a personal dashboard made of static HTML pages deployed on Vercel. There was no game code, engine, or art. BADGE lives in its own folder, `badge/`, and nothing outside it was changed.

## The decision

Stage 1 is a browser build: three.js on WebGL 2, plain ES modules, no build step. It opens from a link on a laptop or phone, which makes it the fastest way to judge the look, the driving, and the district.

### What the browser cannot do

| Target in the brief | Browser build | What it takes |
|---|---|---|
| Ray-traced light and reflections | Approximated: baked sky visibility, baked streetlight map, planar wet-road mirror, ambient occlusion | Unreal Engine 5 Lumen |
| Film-level geometry | About 125,000 triangles in the cruiser, 2 to 6 million drawn per frame | Nanite |
| Photoreal faces, cloth, hair | Stylised-realistic avatars: 9,500 triangles for the officer, about 4,400 per civilian | MetaHuman and motion capture |
| A whole city, streamed | One district held in memory | World Partition |
| Photo-scanned surfaces | Procedural 1K materials | Megascans |

**Recommendation.** If the goal is a game that stands next to current console titles, production should move to Unreal Engine 5 on a PC with a strong graphics card (RTX 4070 class or better), before Phase 2 content is built in volume. A game of the full scope in the brief is normally years of work for a large team. One person can realistically build one polished district with a tight patrol loop.

If reach and instant play matter more, stay in the browser and keep the scope to a few dense districts.

### What carries over to Unreal

- Vehicle and character models (`assets/**/*.glb`, named materials, separate doors and wheels with correct pivots)
- Textures and the cruiser livery
- The district plan: street grid, lots, building programs (`src/city/layout.js`, `plan()` in `src/city/city.js`)
- Handling numbers, signal timing, traffic rules, camera tuning
- These visual standards

The renderer, shaders, and interface do not carry over.

## Visual standards

Everything added to the game has to pass these.

1. **Light first.** One physical sun, one sky, one exposure curve over 24 hours. No fill lights added to fix a dark corner.
2. **Controlled exposure.** No clipped sky, no crushed road. Golden hour and wet night are the two hero conditions; noon must still hold contrast.
3. **Natural colour.** Brick, limestone, asphalt, and foliage stay muted. Strong colour is reserved for signals, signs, emergency lights, and taxis.
4. **Real dimensions.** Everything is in metres: 3.3 m lanes, 15 cm kerbs, 4.5 m sidewalks.
5. **No repeated neighbours.** Each lot names its own building type, height, material, and ground floor.
6. **Wear everywhere.** Cracks, patches, grime, and gum are part of the material, not decoration.
7. **Nothing fake in the interface.** If a menu item is visible, it works.

## How the renderer works

- Half-float HDR, filmic tone curve, bloom, SMAA with multisampling
- Sun through three shadow cascades (17, 60, 235 m), refreshed at different rates
- Sky visibility baked at four heights, so streets between towers are darker than the square
- Streetlights baked into one light map; headlight pools from the six nearest cars are live
- Wet roads mirror the scene through a second camera, broken up by puddles and ripples
- Windows are flat glass with rooms computed behind them
- All cars share instanced batches with three levels of detail and simplified shadow shapes
- Resolution, then quality tier, drop automatically if the frame rate falls

## Roadmap

| Phase | Contents | Done when |
|---|---|---|
| **1. Visual foundation** (this build) | One district, officer, cruiser, light, weather, menu | You can explore it and like how it looks |
| **2. Player and vehicles** | Vehicle damage, working mirrors, interior of headquarters, more animation | A crash looks and feels right |
| **3. Living city** | Second district, daily routines, witnesses, pedestrians reacting to events | Ten minutes of watching shows no obvious loop |
| **4. Police gameplay** | Dispatch, traffic stops, foot and car pursuits, arrests, reports | One full shift is fun to repeat |
| **5. Career** | Ranks, statistics, saved career, specialisations | Progress changes what you are asked to do |
| **6. Advanced** | Detective cases, major incidents, aviation, scenarios | Each mode stands on its own |

Decide browser or Unreal at the end of Phase 1. After that, changing engine gets expensive.

## Known limits of Stage 1

- No dispatch, calls, arrests, or career yet. Dispatch lines in the game are guidance only.
- Cars do not dent. A hit car stops and puts its hazards on.
- Mirrors reflect the sky colour, not the traffic behind.
- The cruiser is the only car you can drive.
- Headquarters is exterior only.
- The Continue option needs browser storage. Where a viewer blocks storage, progress lasts only until the page closes.
- Frame rate has not been measured on a real graphics card; it was developed on a machine without one. Turn on the frame rate readout in Settings and note the number.
