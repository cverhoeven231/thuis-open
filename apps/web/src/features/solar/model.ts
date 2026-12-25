import { energyKwh, powerWatts, type HassEntity, type SolarDay } from '@thuis/shared';
import { numberFormat } from '../../lib/format';

/** The sum of what the sensors report; null when none of them does. */
function total(entities: Array<HassEntity | undefined>, read: (e: HassEntity | undefined) => number | null): number | null {
  const values = entities.map(read).filter((v): v is number => v !== null);
  return values.length ? values.reduce((a, b) => a + b, 0) : null;
}

export const totalWatts = (entities: Array<HassEntity | undefined>) => total(entities, powerWatts);
export const totalKwh = (entities: Array<HassEntity | undefined>) => total(entities, energyKwh);

/** The days together; partial when any of them misses something. */
export function totalOfDays(days: SolarDay[]): { kwh: number | null; partial: boolean } {
  const known = days.map((d) => d.kwh).filter((v): v is number => v !== null);
  return { kwh: known.length ? known.reduce((a, b) => a + b, 0) : null, partial: days.some((d) => d.partial) };
}

const decimals = (value: number, digits: number) =>
  numberFormat({ minimumFractionDigits: digits, maximumFractionDigits: digits }).format(value);

/** 78 → "78 W", 1240 → "1.24 kW" */
export function formatPower(watts: number | null): string {
  if (watts === null) return '–';
  return Math.round(watts) < 1000 ? `${decimals(Math.max(0, watts), 0)} W` : `${decimals(watts / 1000, 2)} kW`;
}

/** 3.42 → "3.4 kWh", 8064 → "8.06 MWh" */
export function formatEnergy(kwh: number | null): string {
  if (kwh === null) return '–';
  return kwh < 1000 ? `${decimals(kwh, 1)} kWh` : `${decimals(kwh / 1000, 2)} MWh`;
}
