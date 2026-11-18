import { attr, hasValue, type HassEntity } from '@thuis/shared';
import type { IconName } from '../components/Icon';
import { t } from '../i18n';

/** Home Assistant's weather conditions (the state of a weather.* entity). */
export const WEATHER_CONDITIONS = [
  'clear-night',
  'sunny',
  'partlycloudy',
  'cloudy',
  'fog',
  'rainy',
  'pouring',
  'lightning',
  'lightning-rainy',
  'snowy',
  'snowy-rainy',
  'hail',
  'windy',
  'windy-variant',
  'exceptional',
] as const;
export type WeatherCondition = (typeof WEATHER_CONDITIONS)[number];

export function isWeatherCondition(value: unknown): value is WeatherCondition {
  return typeof value === 'string' && (WEATHER_CONDITIONS as readonly string[]).includes(value);
}

/** Current conditions as reported by Home Assistant; nothing is filled in when it's missing. */
export interface Weather {
  condition: WeatherCondition | null;
  temperature: number | null;
  temperatureUnit: string;
  humidity: number | null;
  /** 0–100, when the integration reports it (Met.no does). */
  cloudCoverage: number | null;
  windSpeed: number | null;
  windSpeedUnit: string | null;
  /** Degrees the wind comes from. */
  windBearing: number | null;
  updated: string;
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function readWeather(entity: HassEntity | undefined): Weather | null {
  if (!entity || !hasValue(entity)) return null;
  return {
    condition: isWeatherCondition(entity.state) ? entity.state : null,
    temperature: num(attr(entity, 'temperature')),
    temperatureUnit: attr<string>(entity, 'temperature_unit') ?? '°C',
    humidity: num(attr(entity, 'humidity')),
    cloudCoverage: num(attr(entity, 'cloud_coverage')),
    windSpeed: num(attr(entity, 'wind_speed')),
    windSpeedUnit: attr<string>(entity, 'wind_speed_unit') ?? null,
    windBearing: num(attr(entity, 'wind_bearing')),
    updated: entity.last_updated,
  };
}

export function conditionLabel(condition: WeatherCondition, cloudCoverage: number | null = null): string {
  // Met.no calls anything between a few and most clouds "partlycloudy"; the coverage tells them apart.
  if (condition === 'partlycloudy' && cloudCoverage !== null && cloudCoverage < 30) return t('weather.fewClouds');
  return t(`weather.conditions.${condition}`);
}

export function conditionIcon(condition: WeatherCondition, daytime: boolean): IconName {
  switch (condition) {
    case 'sunny':
      return daytime ? 'sun' : 'moon';
    case 'clear-night':
      return 'moon';
    case 'partlycloudy':
      return daytime ? 'cloudSun' : 'cloudMoon';
    case 'cloudy':
    case 'windy-variant':
    case 'exceptional':
      return 'cloud';
    case 'fog':
      return 'fog';
    case 'rainy':
    case 'pouring':
    case 'hail':
      return 'cloudRain';
    case 'lightning':
    case 'lightning-rainy':
      return 'cloudLightning';
    case 'snowy':
    case 'snowy-rainy':
      return 'cloudSnow';
    case 'windy':
      return 'wind';
  }
}

const WIND = ['n', 'ne', 'e', 'se', 's', 'sw', 'w', 'nw'] as const;

/** Where the wind comes from, in compass points of the current language (N, NE, … NW; Dutch N, NO, … NW). */
export function windFrom(bearing: number): string {
  return t(`weather.compass.${WIND[Math.round((((bearing % 360) + 360) % 360) / 45) % 8]!}`);
}

/** Buienradar's own bands: light below 1 mm/h, heavy from 5 mm/h. */
export function rainIntensity(mmPerHour: number): 'light' | 'moderate' | 'heavy' {
  return mmPerHour < 1 ? 'light' : mmPerHour < 5 ? 'moderate' : 'heavy';
}

const WET = 0.05;
const capitalize = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** One sentence about the coming two hours, from Buienradar's 5-minute steps. */
export function rainSummary(steps: Array<{ time: string; mmPerHour: number }>): string {
  if (!steps.length) return '';
  const first = steps.findIndex((s) => s.mmPerHour >= WET);
  if (first === -1) return t('weather.rain.dryUntil', { time: steps.at(-1)!.time });
  const after = steps.findIndex((s, i) => i > first && s.mmPerHour < WET);
  const peak = Math.max(...steps.slice(first, after === -1 ? undefined : after).map((s) => s.mmPerHour));
  const kind = t(`weather.rain.kind.${rainIntensity(peak)}`);
  if (first === 0)
    return after === -1 ? t('weather.rain.nowAllAlong', { kind }) : t('weather.rain.nowUntil', { kind, time: steps[after]!.time });
  const time = steps[first]!.time;
  return capitalize(
    after === -1 ? t('weather.rain.from', { kind, time }) : t('weather.rain.fromUntil', { kind, time, until: steps[after]!.time }),
  );
}

/**
 * Buienradar's rain radar and forecast, and the Kadaster map under the radar,
 * cover the Netherlands and Belgium (roughly this box) and nothing else.
 */
export const RAIN_RADAR_AREA = { south: 49.4, north: 53.8, west: 2.3, east: 7.3 } as const;

/**
 * Whether the rain radar and the rain in the next two hours make sense for a
 * home here. With no location known, they're shown (as before there was a check).
 */
export function hasRainRadar(site: { latitude: number; longitude: number } | null | undefined): boolean {
  if (!site || !Number.isFinite(site.latitude) || !Number.isFinite(site.longitude)) return true;
  const a = RAIN_RADAR_AREA;
  return site.latitude >= a.south && site.latitude <= a.north && site.longitude >= a.west && site.longitude <= a.east;
}
