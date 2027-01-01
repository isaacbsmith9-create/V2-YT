// Numbers behind Low, Medium, High and Ultra, and the resolution the adaptive scaler has settled on.
export const renderScale = { value: 1 };
/** Terrain chunks loaded in each direction. */
export const VIEW_RADIUS = [3, 4, 5, 6];
/** Distances in metres where detailed trees give way to simpler ones, and those to cards. */
export const TREE_NEAR = [10, 18, 27, 38], TREE_MID = [26, 52, 78, 115];
/** Undergrowth density and reach. */
export const COVER_DENSITY = [0.35, 0.65, 1, 1.25], COVER_RANGE = [0.5, 0.75, 1, 1.35];
/** Work done for the last frame, read by the debug hook and the performance test. */
export const frameStats = { calls: 0, tris: 0, scene: null as unknown, gl: null as unknown, baked: {} as Record<string, unknown>, onFrame: null as ((c: HTMLCanvasElement) => void) | null };
