import { describe, expect, it } from 'vitest';
import { isDaytime, nextSunChange, sunAltitude } from '../lib/sun';

const AMSTERDAM = { latitude: 52.37, longitude: 4.9 };
const minutesBetween = (a: Date, b: Date) => Math.abs(a.valueOf() - b.valueOf()) / 60_000;

describe('sun (automatic theme)', () => {
  it('finds Amsterdam sunrise and sunset within a few minutes', () => {
    // Midsummer: sunrise 05:18 CEST, sunset 22:06 CEST.
    const sunset = nextSunChange(new Date('2026-06-21T12:00:00Z'), AMSTERDAM)!;
    expect(minutesBetween(sunset, new Date('2026-06-21T20:06:00Z'))).toBeLessThan(4);
    const sunrise = nextSunChange(sunset, AMSTERDAM)!;
    expect(minutesBetween(sunrise, new Date('2026-06-22T03:18:00Z'))).toBeLessThan(4);

    // Midwinter: sunset 16:29 CET, sunrise 08:48 CET.
    const winterSunset = nextSunChange(new Date('2026-12-21T12:00:00Z'), AMSTERDAM)!;
    expect(minutesBetween(winterSunset, new Date('2026-12-21T15:29:00Z'))).toBeLessThan(4);
    const winterSunrise = nextSunChange(winterSunset, AMSTERDAM)!;
    expect(minutesBetween(winterSunrise, new Date('2026-12-22T07:48:00Z'))).toBeLessThan(4);
  });

  it('is day at noon and night at midnight', () => {
    expect(isDaytime(new Date('2026-10-11T11:00:00Z'), AMSTERDAM)).toBe(true);
    expect(isDaytime(new Date('2026-10-11T22:00:00Z'), AMSTERDAM)).toBe(false);
    expect(sunAltitude(new Date('2026-06-21T11:40:00Z'), AMSTERDAM)).toBeGreaterThan(60);
  });
});
