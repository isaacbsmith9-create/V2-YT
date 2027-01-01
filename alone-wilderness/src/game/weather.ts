import { mulberry } from './rng';

export type WeatherKind = 'clear' | 'cloudy' | 'fog' | 'rain' | 'heavyRain' | 'storm';

export interface WeatherParams {
  label: string;
  cloud: number;     // 0-1 cloud cover
  rain: number;      // 0-1 rain intensity
  wind: number;      // 0-1
  fog: number;       // 0-1 fog density
  temp: number;      // °C offset
  dark: number;      // 0-1 extra darkening
  lightning: boolean;
}

export const WEATHER: Record<WeatherKind, WeatherParams> = {
  clear: { label: 'Clear', cloud: 0.12, rain: 0, wind: 0.15, fog: 0, temp: 0, dark: 0, lightning: false },
  cloudy: { label: 'Overcast', cloud: 0.75, rain: 0, wind: 0.3, fog: 0.05, temp: -1, dark: 0.15, lightning: false },
  fog: { label: 'Valley Fog', cloud: 0.5, rain: 0, wind: 0.05, fog: 0.9, temp: -1.5, dark: 0.1, lightning: false },
  rain: { label: 'Rain', cloud: 0.9, rain: 0.45, wind: 0.4, fog: 0.2, temp: -3.5, dark: 0.3, lightning: false },
  heavyRain: { label: 'Heavy Rain', cloud: 1, rain: 0.85, wind: 0.6, fog: 0.35, temp: -5, dark: 0.45, lightning: false },
  storm: { label: 'Thunderstorm', cloud: 1, rain: 1, wind: 0.95, fog: 0.4, temp: -6.5, dark: 0.6, lightning: true },
};

const NEXT: Record<WeatherKind, [WeatherKind, number][]> = {
  clear: [['clear', 0.3], ['cloudy', 0.4], ['fog', 0.08], ['rain', 0.22]],
  cloudy: [['clear', 0.3], ['cloudy', 0.2], ['fog', 0.1], ['rain', 0.3], ['heavyRain', 0.1]],
  fog: [['clear', 0.4], ['cloudy', 0.4], ['rain', 0.2]],
  rain: [['cloudy', 0.3], ['rain', 0.2], ['heavyRain', 0.3], ['clear', 0.1], ['storm', 0.1]],
  heavyRain: [['rain', 0.45], ['storm', 0.25], ['cloudy', 0.3]],
  storm: [['heavyRain', 0.5], ['rain', 0.35], ['cloudy', 0.15]],
};

export function pickNextWeather(current: WeatherKind, seed: number): WeatherKind {
  const r = mulberry(seed)();
  let acc = 0;
  for (const [k, w] of NEXT[current]) {
    acc += w;
    if (r < acc) return k;
  }
  return current;
}

export function weatherDuration(seed: number): number {
  // real seconds before the next change (roughly 2.5–6 game hours)
  return 110 + mulberry(seed)() * 170;
}
