import type { EnergyFlow, EnergyReport } from '@thuis/shared';
import { currentLocale } from '../../i18n';
import { numberFormat } from '../../lib/format';
import { formatEnergy } from '../solar/model';

export interface Usage {
  /** kWh per step, by where it came from. */
  solar: number[];
  battery: number[];
  grid: number[];
  total: number;
}

export const totalOf = (values: Array<number | null> | undefined): number | null => {
  const known = (values ?? []).filter((v): v is number => v !== null);
  return known.length ? known.reduce((a, b) => a + b, 0) : null;
};

/**
 * What the home used: everything that came in (grid, sun, battery) minus what
 * went out (grid, battery), unless a meter measures the whole home. Your own
 * power counts first, as in Home Assistant. Null without a meter for the grid
 * or the home: what the panels make says nothing about what was used.
 */
export function usageOf({ flows, edges }: EnergyReport): Usage | null {
  if (!flows.gridIn && !flows.home) return null;
  const usage: Usage = { solar: [], battery: [], grid: [], total: 0 };
  for (let i = 0; i < edges.length - 1; i++) {
    const at = (flow: EnergyFlow) => Math.max(0, flows[flow]?.[i] ?? 0);
    const used = flows.home ? at('home') : Math.max(0, at('gridIn') + at('solar') + at('batteryOut') - at('gridOut') - at('batteryIn'));
    const solar = Math.min(used, Math.max(0, at('solar') - at('gridOut') - at('batteryIn')));
    const battery = Math.min(used - solar, at('batteryOut'));
    usage.solar.push(solar);
    usage.battery.push(battery);
    usage.grid.push(used - solar - battery);
    usage.total += used;
  }
  return usage;
}

/** Everything paid minus what you got for power sent back; null when Home Assistant keeps no costs. */
export function netCosts({ costs }: EnergyReport): number | null {
  if (!Object.keys(costs).length) return null;
  return (costs.gridIn ?? 0) + (costs.gas ?? 0) + (costs.water ?? 0) - (costs.gridOut ?? 0);
}

/** 12.5 + EUR → "€ 12,50"; a plain number when the currency is unknown. */
export function formatMoney(amount: number, currency: string | null): string {
  const value = Math.abs(amount) < 0.005 ? 0 : amount;
  if (currency && /^[A-Z]{3}$/.test(currency)) return new Intl.NumberFormat(currentLocale(), { style: 'currency', currency }).format(value);
  return numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

/** Two decimals for small amounts: an hour in winter is a few hundredths of a kWh. */
export function formatKwh(kwh: number | null): string {
  if (kwh === null || kwh >= 10) return formatEnergy(kwh);
  return `${numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(kwh)} kWh`;
}

/** 3.42 → "3.42 m³"; small amounts of water in litres. */
export function formatVolume(m3: number | null, litres = false): string {
  if (m3 === null) return '–';
  if (litres && m3 < 1) return `${numberFormat({ maximumFractionDigits: 0 }).format(m3 * 1000)} L`;
  return `${numberFormat({ minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(m3)} m³`;
}

export const formatGas = (value: number | null, unit: EnergyReport['gasUnit']) => (unit === 'kWh' ? formatKwh(value) : formatVolume(value));
