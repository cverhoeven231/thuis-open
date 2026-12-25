/**
 * A simulated Energy dashboard: a smart meter, the demo's solar panels, gas
 * and a few appliances. A pure function of time, like the panels themselves,
 * so any period can be asked for and always gives the same answer.
 */
import type { EnergySetup, StatisticInfo, StatisticRow } from '../types';
import { demoSolar, SOLAR_ENERGY_ID } from './solar';

const HOUR_MS = 3_600_000;
const GRID_IN = 'sensor.demo_meter_energy_import';
const GRID_OUT = 'sensor.demo_meter_energy_export';
const GAS = 'sensor.demo_meter_gas';
const DEVICES: ReadonlyArray<{ id: string; name: string; peak: number; hours: readonly number[] | null }> = [
  { id: 'sensor.demo_washing_machine_energy', name: 'Washing machine', peak: 0.55, hours: [10, 11] },
  { id: 'sensor.demo_dishwasher_energy', name: 'Dishwasher', peak: 0.6, hours: [20, 21] },
  { id: 'sensor.demo_fridge_energy', name: 'Fridge', peak: 0.035, hours: null },
];

const noise = (n: number) => Math.abs(Math.sin(n * 12.9898) * 43758.5453) % 1;
const season = (d: Date) => (1 + Math.cos((2 * Math.PI * (d.getMonth() * 30.4 + d.getDate() - 15)) / 365)) / 2;

/** One hour's amounts, from its start. */
function hour(start: number): Record<string, number> {
  const d = new Date(start);
  const h = d.getHours();
  const n = Math.floor(start / HOUR_MS);
  const day = Math.floor((n + 1) / 24);
  const devices = DEVICES.map((dev, i) => (!dev.hours ? dev.peak : dev.hours.includes(h) && noise(day * 7 + i) > 0.45 ? dev.peak : 0));
  const base = 0.12 + (h >= 7 && h < 9 ? 0.2 : 0) + (h >= 17 && h < 23 ? 0.32 : 0) + 0.12 * noise(n);
  const used = base + devices.reduce((a, b) => a + b, 0);
  const solar = demoSolar(new Date(start + HOUR_MS)).kwh - demoSolar(d).kwh;
  const gas = (h >= 6 && h < 23 ? 0.35 : 0.05) * season(d) * (0.6 + 0.8 * noise(n + 3)) + (h === 7 ? 0.12 : 0);
  const gridIn = Math.max(0, used - solar) + 0.02;
  const gridOut = Math.max(0, solar - used) + 0.02;
  return {
    [SOLAR_ENERGY_ID]: solar,
    [GRID_IN]: gridIn,
    [GRID_OUT]: gridOut,
    [GAS]: gas,
    [`${GRID_IN}_cost`]: gridIn * 0.27,
    [`${GRID_OUT}_compensation`]: gridOut * 0.08,
    [`${GAS}_cost`]: gas * 1.35,
    ...Object.fromEntries(DEVICES.map((dev, i) => [dev.id, devices[i]!])),
  };
}

export const DEMO_ENERGY: EnergySetup = {
  prefs: {
    energy_sources: [
      { type: 'grid', stat_energy_from: GRID_IN, stat_energy_to: GRID_OUT, stat_cost: null, stat_compensation: null },
      { type: 'solar', stat_energy_from: SOLAR_ENERGY_ID },
      { type: 'gas', stat_energy_from: GAS, stat_cost: null },
    ],
    device_consumption: DEVICES.map((d) => ({ stat_consumption: d.id, name: d.name })),
  },
  costSensors: { [GRID_IN]: `${GRID_IN}_cost`, [GRID_OUT]: `${GRID_OUT}_compensation`, [GAS]: `${GAS}_cost` },
  currency: 'EUR',
};

/** Finished hours only, as Home Assistant's long-term statistics. */
export function demoStatistics(ids: string[], step: 'hour' | 'day' | 'month', from: Date, to: Date, now = Date.now()): Record<string, StatisticRow[]> {
  const rows: Record<string, StatisticRow[]> = Object.fromEntries(ids.map((id) => [id, []]));
  for (let ts = from.getTime(); ts < to.getTime() && ts + HOUR_MS <= now; ts += HOUR_MS) {
    const amounts = hour(ts);
    const d = new Date(ts);
    const start = step === 'hour' ? ts : step === 'day' ? new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime() : new Date(d.getFullYear(), d.getMonth(), 1).getTime();
    for (const id of ids) {
      const list = rows[id]!;
      const last = list.at(-1);
      if (last?.start === start) last.change = last.change! + (amounts[id] ?? 0);
      else list.push({ start, change: amounts[id] ?? 0 });
    }
  }
  return rows;
}

export const demoStatisticInfo = (ids: string[]): Record<string, StatisticInfo> =>
  Object.fromEntries(ids.map((id) => [id, { name: null, unitClass: id === GAS ? 'volume' : 'energy' }]));
