// Camera and sky used behind the main menu: first light over the lake, mist on the water.
import { groundHeight } from '../game/world';

export const view = {
  hour: 6.75,
  weather: { cloud: 0.28, rain: 0, wind: 0.12, fog: 0.16, gust: 0 },
  x: 55.5, y: groundHeight(55.5, -48.5) + 1.5, z: -48.5,
  yaw: -1.5, pitch: 0.0,
  groundY: groundHeight,
};
