import { describe, expect, it } from 'vitest';
import { atMinutes, phaseOf, skyFor } from '../lib/sky';
import { sunPosition } from '../lib/sun';
import type { Weather } from '../lib/weather';

const AMSTERDAM = { latitude: 52.37, longitude: 4.9 };

const weather = (condition: Weather['condition'], extra: Partial<Weather> = {}): Weather => ({
  condition,
  temperature: 12,
  temperatureUnit: '°C',
  humidity: 80,
  cloudCoverage: null,
  windSpeed: null,
  windSpeedUnit: null,
  windBearing: null,
  updated: '',
  ...extra,
});

describe('sun direction', () => {
  it('is south at solar noon, east in the morning and west in the evening', () => {
    // Solar noon in Amsterdam at midsummer is around 11:40 UTC.
    expect(Math.abs(sunPosition(new Date('2026-06-21T11:40:00Z'), AMSTERDAM).azimuth - 180)).toBeLessThan(4);
    expect(sunPosition(new Date('2026-06-21T05:00:00Z'), AMSTERDAM).azimuth).toBeLessThan(100);
    expect(sunPosition(new Date('2026-06-21T18:00:00Z'), AMSTERDAM).azimuth).toBeGreaterThan(260);
  });
});

describe('sky', () => {
  it('names the time of day from the sun', () => {
    expect(phaseOf({ altitude: 30, azimuth: 180 })).toBe('day');
    expect(phaseOf({ altitude: -12, azimuth: 0 })).toBe('night');
    expect(phaseOf({ altitude: 2, azimuth: 100 })).toBe('dawn');
    expect(phaseOf({ altitude: 2, azimuth: 260 })).toBe('dusk');
  });

  it('glows warm only around sunrise and sunset', () => {
    const at = (time: string) => skyFor(new Date(time), AMSTERDAM, null);
    expect(at('2026-06-21T11:40:00Z').golden).toBe(0);
    expect(at('2026-06-21T11:40:00Z').daylight).toBe(1);
    // Golden hour just before sunset (sun about 2° up); at sunset itself the two overlap.
    expect(at('2026-06-21T19:40:00Z')).toMatchObject({ golden: 1, blue: 0 });
    expect(at('2026-06-21T20:05:00Z').golden).toBeGreaterThan(0.5);
    expect(at('2026-06-21T20:05:00Z').blue).toBeGreaterThan(0.2);
    // Blue hour after sunset (sun a few degrees under the horizon), then night.
    expect(at('2026-06-21T20:45:00Z').blue).toBeGreaterThan(0.5);
    expect(at('2026-06-21T20:45:00Z').golden).toBe(0);
    expect(at('2026-06-21T23:30:00Z')).toMatchObject({ daylight: 0, golden: 0, blue: 0 });
  });

  it('follows the reported weather, and only hints when nothing is reported', () => {
    const now = new Date('2026-10-11T10:00:00Z');
    expect(skyFor(now, AMSTERDAM, weather('rainy'))).toMatchObject({ rain: 0.5, snow: 0, cloud: 0.85 });
    expect(skyFor(now, AMSTERDAM, weather('lightning-rainy')).storm).toBe(true);
    expect(skyFor(now, AMSTERDAM, weather('fog')).fog).toBeGreaterThan(0.5);
    // Met.no's coverage refines "partly cloudy".
    expect(skyFor(now, AMSTERDAM, weather('partlycloudy', { cloudCoverage: 13 })).cloud).toBe(0.15);
    expect(skyFor(now, AMSTERDAM, null)).toMatchObject({ rain: 0, snow: 0, fog: 0, storm: false });
  });

  it('lets a preview replace the time (today, at that minute) and the weather', () => {
    const now = new Date('2026-10-11T10:00:00Z');
    const sky = skyFor(now, AMSTERDAM, weather('sunny'), { minutes: 23 * 60, condition: 'snowy' });
    expect(sky.sun).toEqual(sunPosition(atMinutes(now, 23 * 60), AMSTERDAM));
    expect(sky.snow).toBeGreaterThan(0);
    // Only the time: the reported weather stays.
    expect(skyFor(now, AMSTERDAM, weather('rainy'), { minutes: 12 * 60, condition: null }).rain).toBe(0.5);
    expect(atMinutes(now, 90).getHours()).toBe(1);
    expect(atMinutes(now, 90).getMinutes()).toBe(30);
  });
});
