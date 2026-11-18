import type { SiteLocation } from '@thuis/shared';
import { sunPosition, type SunPosition } from './sun';
import type { Weather, WeatherCondition } from './weather';

/**
 * What the sky around the 3D home looks like: time of day from the sun
 * at home, conditions from Home Assistant's weather entity. Every value is a
 * soft 0–1 amount so the scene can only ever hint at it.
 */
export type DayPhase = 'night' | 'dawn' | 'day' | 'dusk';

export interface Sky {
  phase: DayPhase;
  sun: SunPosition;
  /** 0 at night, 1 in full daylight; smooth through twilight. */
  daylight: number;
  /** Golden hour, 0–1: warm, low light with the sun between about 0° and 6° (fading out by 14° and −3°). */
  golden: number;
  /** Blue hour, 0–1: the sun between about −2° and −7° (fading out by 0.5° and −11°); indigo sky, not yet night. */
  blue: number;
  cloud: number;
  rain: number;
  snow: number;
  fog: number;
  storm: boolean;
  /** 0 calm … 1 stormy; tilts falling rain. */
  wind: number;
}

/** A preview: another time today (minutes after midnight) and/or other weather. */
export interface SkyPreviewInput {
  minutes: number | null;
  condition: WeatherCondition | null;
}

/** Today at `minutes` after midnight, local time. */
export function atMinutes(now: Date, minutes: number): Date {
  const d = new Date(now);
  d.setHours(0, minutes, 0, 0);
  return d;
}

interface Conditions {
  cloud: number;
  rain?: number;
  snow?: number;
  fog?: number;
  storm?: boolean;
}

const CONDITIONS: Record<WeatherCondition, Conditions> = {
  'clear-night': { cloud: 0.05 },
  sunny: { cloud: 0.05 },
  partlycloudy: { cloud: 0.4 },
  cloudy: { cloud: 0.85 },
  fog: { cloud: 0.6, fog: 0.8 },
  rainy: { cloud: 0.85, rain: 0.5 },
  pouring: { cloud: 1, rain: 1 },
  lightning: { cloud: 0.9, storm: true },
  'lightning-rainy': { cloud: 0.95, rain: 0.8, storm: true },
  snowy: { cloud: 0.85, snow: 0.6 },
  'snowy-rainy': { cloud: 0.9, rain: 0.35, snow: 0.35 },
  hail: { cloud: 0.95, rain: 0.7 },
  windy: { cloud: 0.3 },
  'windy-variant': { cloud: 0.6 },
  exceptional: { cloud: 0.5 },
};

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
/** 0 below `a0`, rising to 1 at `a1`, 1 until `b1`, falling to 0 at `b0`. */
const band = (v: number, a0: number, a1: number, b1: number, b0: number) => smoothstep(a0, a1, v) * (1 - smoothstep(b1, b0, v));

export function phaseOf({ altitude, azimuth }: SunPosition): DayPhase {
  if (altitude > 6) return 'day';
  if (altitude < -6) return 'night';
  return azimuth < 180 ? 'dawn' : 'dusk';
}

/** Wind speed in km/h (or m/s, converted) mapped to 0–1. */
function windAmount(weather: Weather | null): number {
  if (!weather?.windSpeed) return 0;
  const kmh = weather.windSpeedUnit === 'm/s' ? weather.windSpeed * 3.6 : weather.windSpeed;
  return clamp01((kmh - 10) / 50);
}

export function skyFor(
  now: Date,
  site: SiteLocation,
  weather: Weather | null,
  preview: SkyPreviewInput | null = null,
): Sky {
  const sun = sunPosition(preview?.minutes != null ? atMinutes(now, preview.minutes) : now, site);
  const condition = preview?.condition ?? weather?.condition ?? null;
  const c: Conditions = condition ? CONDITIONS[condition] : { cloud: 0.3 };
  // Met.no's coverage is more precise than the condition's broad category (not in a preview).
  const coverage = !preview?.condition && weather?.cloudCoverage != null ? weather.cloudCoverage / 100 : null;
  const cloud = condition === 'partlycloudy' && coverage !== null ? Math.min(0.7, Math.max(0.15, coverage)) : c.cloud;
  return {
    phase: phaseOf(sun),
    sun,
    daylight: smoothstep(-6, 8, sun.altitude),
    golden: band(sun.altitude, -3, 0.5, 6, 14),
    blue: band(sun.altitude, -11, -7, -2, 0.5),
    cloud,
    rain: c.rain ?? 0,
    snow: c.snow ?? 0,
    fog: c.fog ?? 0,
    storm: c.storm ?? false,
    wind: preview?.condition ? (condition === 'windy' || condition === 'windy-variant' ? 0.7 : 0.2) : windAmount(weather),
  };
}
