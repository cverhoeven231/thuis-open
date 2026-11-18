import type { SiteLocation } from '@thuis/shared';

/**
 * Sun position for the automatic theme: light by day, dark from sunset to
 * sunrise. Low-precision solar formulas (well within a minute for sunrise and
 * sunset), which is plenty for switching colours.
 */

const RAD = Math.PI / 180;
const DAY_MS = 86_400_000;
const J1970 = 2440588;
const J2000 = 2451545;
const OBLIQUITY = RAD * 23.4397;

/** Official sunrise/sunset: the sun's upper edge on the horizon, refraction included. */
const SUNSET_ALTITUDE = -0.833;

/** Used until Home Assistant has told us where home is: the middle of the Netherlands. */
export const DEFAULT_SITE: SiteLocation = { latitude: 52.13, longitude: 5.29 };

export interface SunPosition {
  /** Degrees above the horizon (negative below it). */
  altitude: number;
  /** Compass bearing in degrees: 0 north, 90 east, 180 south, 270 west. */
  azimuth: number;
}

/** Position of the sun's centre in the sky. */
export function sunPosition(date: Date, { latitude, longitude }: SiteLocation): SunPosition {
  const d = date.valueOf() / DAY_MS - 0.5 + J1970 - J2000;
  const meanAnomaly = RAD * (357.5291 + 0.98560028 * d);
  const center = RAD * (1.9148 * Math.sin(meanAnomaly) + 0.02 * Math.sin(2 * meanAnomaly) + 0.0003 * Math.sin(3 * meanAnomaly));
  const eclipticLongitude = meanAnomaly + center + RAD * 102.9372 + Math.PI;
  const declination = Math.asin(Math.sin(OBLIQUITY) * Math.sin(eclipticLongitude));
  const rightAscension = Math.atan2(Math.sin(eclipticLongitude) * Math.cos(OBLIQUITY), Math.cos(eclipticLongitude));
  const hourAngle = RAD * (280.16 + 360.9856235 * d) + RAD * longitude - rightAscension;
  const phi = RAD * latitude;
  const altitude = Math.asin(Math.sin(phi) * Math.sin(declination) + Math.cos(phi) * Math.cos(declination) * Math.cos(hourAngle));
  // Measured from south towards west, then turned into a compass bearing.
  const fromSouth = Math.atan2(Math.sin(hourAngle), Math.cos(hourAngle) * Math.sin(phi) - Math.tan(declination) * Math.cos(phi));
  return { altitude: altitude / RAD, azimuth: (((fromSouth / RAD + 180) % 360) + 360) % 360 };
}

/** Altitude of the sun's centre above the horizon, in degrees. */
export function sunAltitude(date: Date, site: SiteLocation): number {
  return sunPosition(date, site).altitude;
}

export function isDaytime(date: Date, site: SiteLocation): boolean {
  return sunAltitude(date, site) > SUNSET_ALTITUDE;
}

/** The next sunrise or sunset after `from` (to the minute), or null if there is none within 36 hours. */
export function nextSunChange(from: Date, site: SiteLocation): Date | null {
  const day = isDaytime(from, site);
  const step = 10 * 60_000;
  const start = from.valueOf();
  for (let t = start + step; t <= start + 36 * 3_600_000; t += step) {
    if (isDaytime(new Date(t), site) === day) continue;
    let lo = t - step;
    let hi = t;
    while (hi - lo > 60_000) {
      const mid = (lo + hi) / 2;
      if (isDaytime(new Date(mid), site) === day) lo = mid;
      else hi = mid;
    }
    return new Date(Math.ceil(hi / 60_000) * 60_000);
  }
  return null;
}
