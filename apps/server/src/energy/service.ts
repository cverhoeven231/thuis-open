/**
 * Home Assistant's Energy dashboard, for the Energy section: which meters it
 * uses comes from its own settings, the numbers from its long-term
 * statistics. The app only says which period; it can't ask for a statistic
 * by name, so nothing but the dashboard's own meters is passed on. Read-only.
 */
import type { EnergyFlow, EnergyPeriod, EnergyReport } from '@thuis/shared';
import { Zone, checkTimeZone } from '../history/zone';
import type { EnergySetup, HomeProvider, StatisticRow } from '../providers/types';

const CACHE_MS = 60_000;
const MAX_DEVICES = 50;
type CostKey = keyof EnergyReport['costs'];

export interface EnergyMeters {
  flows: Partial<Record<EnergyFlow, string[]>>;
  costs: Partial<Record<CostKey, string[]>>;
  devices: Array<{ id: string; name: string | null }>;
}

const records = (v: unknown): Record<string, unknown>[] => (Array.isArray(v) ? v.filter((x) => !!x && typeof x === 'object') : []);
const text = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/**
 * The statistics behind the dashboard. A grid source has its meters on itself
 * or, before Home Assistant 2026, in lists (flow_from, flow_to: day and night
 * rate); a battery has totals or meters per direction.
 */
export function energyMeters({ prefs, costSensors }: EnergySetup): EnergyMeters {
  const meters: EnergyMeters = { flows: {}, costs: {}, devices: [] };
  const push = <K extends string>(target: Partial<Record<K, string[]>>, key: K, id: string | null) => {
    if (!id) return;
    const list = (target[key] ??= []);
    if (!list.includes(id)) list.push(id);
  };
  const meter = (flow: EnergyFlow & CostKey, id: string | null, cost: unknown) => {
    push(meters.flows, flow, id);
    if (id) push(meters.costs, flow, text(cost) ?? text(costSensors[id]));
  };
  for (const s of records(prefs.energy_sources)) {
    switch (s.type) {
      case 'grid':
        for (const flow of [s, ...records(s.flow_from)]) meter('gridIn', text(flow.stat_energy_from), flow.stat_cost);
        for (const flow of [s, ...records(s.flow_to)]) meter('gridOut', text(flow.stat_energy_to), flow.stat_compensation);
        break;
      case 'solar':
        push(meters.flows, 'solar', text(s.stat_energy_from));
        break;
      case 'battery':
        for (const key of ['stat_energy_from', 'stat_energy_to_home', 'stat_energy_to_grid']) push(meters.flows, 'batteryOut', text(s[key]));
        for (const key of ['stat_energy_to', 'stat_energy_from_grid', 'stat_energy_from_solar']) push(meters.flows, 'batteryIn', text(s[key]));
        break;
      case 'home':
        push(meters.flows, 'home', text(s.stat_energy_to));
        break;
      case 'gas':
      case 'water':
        meter(s.type, text(s.stat_energy_from), s.stat_cost);
        break;
    }
  }
  for (const d of records(prefs.device_consumption).slice(0, MAX_DEVICES)) {
    const id = text(d.stat_consumption);
    if (id) meters.devices.push({ id, name: text(d.name) });
  }
  return meters;
}

const STEP = { day: 'hour', week: 'day', month: 'day', year: 'month' } as const;

/** The edges of the steps of the period that contains a local date. */
export function energyEdges(period: EnergyPeriod, [year, month, day]: [number, number, number], zone: Zone): number[] {
  const noon = zone.at(year, month - 1, day, 12);
  const from = period === 'year' ? zone.at(year, 0, 1) : zone.startOf(period, noon);
  const to = period === 'year' ? zone.at(year + 1, 0, 1) : zone.next(period, from);
  return zone.edges(STEP[period], from, to);
}

/** The counters together, per step; null where none of them has a value. */
export function sumPerStep(ids: string[], rows: Record<string, StatisticRow[]>, edges: number[]): Array<number | null> {
  const values = new Array<number | null>(edges.length - 1).fill(null);
  for (const id of ids) {
    for (const row of rows[id] ?? []) {
      if (typeof row.change !== 'number' || !Number.isFinite(row.change)) continue;
      const ts = row.start / 1000;
      const i = edges.findIndex((edge, k) => k < values.length && ts >= edge && ts < edges[k + 1]!);
      if (i >= 0) values[i] = (values[i] ?? 0) + row.change;
    }
  }
  return values.map((v) => (v === null ? null : Math.round(v * 1000) / 1000));
}

const total = (values: Array<number | null>): number | null => {
  const known = values.filter((v): v is number => v !== null);
  return known.length ? Math.round(known.reduce((a, b) => a + b, 0) * 1000) / 1000 : null;
};

export class EnergyService {
  private readonly cache = new Map<string, { at: number; data: Promise<EnergyReport> }>();

  constructor(private readonly provider: HomeProvider) {}

  /** `date` is a local day (YYYY-MM-DD, checked by the route) inside the period. */
  report(period: EnergyPeriod, date: string): Promise<EnergyReport> {
    const key = `${period}|${date}`;
    const hit = this.cache.get(key);
    if (hit && Date.now() - hit.at < CACHE_MS) return hit.data;
    const data = this.load(period, date.split('-').map(Number) as [number, number, number]);
    if (this.cache.size > 40) this.cache.clear();
    this.cache.set(key, { at: Date.now(), data });
    data.catch(() => this.cache.delete(key));
    return data;
  }

  private async load(period: EnergyPeriod, date: [number, number, number]): Promise<EnergyReport> {
    const setup = await this.provider.energySetup();
    const step = STEP[period];
    const empty: EnergyReport = { configured: false, step, edges: [], flows: {}, gasUnit: 'm³', costs: {}, currency: null, devices: [] };
    if (!setup) return empty;
    const meters = energyMeters(setup);
    const flows = Object.entries(meters.flows) as Array<[EnergyFlow, string[]]>;
    if (!flows.length && !meters.devices.length) return empty;

    // Home Assistant's days: its daily statistics start at midnight there.
    const name = checkTimeZone(await this.provider.timeZone?.()) ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    const edges = energyEdges(period, date, new Zone(name));
    const costs = Object.entries(meters.costs) as Array<[CostKey, string[]]>;
    const ids = new Set([...flows.flatMap(([, list]) => list), ...costs.flatMap(([, list]) => list), ...meters.devices.map((d) => d.id)]);
    const [rows, info] = await Promise.all([
      this.provider.statistics([...ids], step, new Date(edges[0]! * 1000), new Date(edges.at(-1)! * 1000)),
      this.provider.statisticInfo([...(meters.flows.gas ?? []), ...meters.devices.filter((d) => !d.name).map((d) => d.id)]),
    ]);

    const report: EnergyReport = { ...empty, configured: true, edges, currency: setup.currency };
    for (const [flow, list] of flows) report.flows[flow] = sumPerStep(list, rows, edges);
    if (meters.flows.gas?.some((id) => info[id]?.unitClass === 'energy')) report.gasUnit = 'kWh';
    for (const [key, list] of costs) {
      const amount = total(sumPerStep(list, rows, edges));
      if (amount !== null) report.costs[key] = amount;
    }
    const states = this.provider.states();
    report.devices = meters.devices
      .flatMap((d) => {
        const kwh = total(sumPerStep([d.id], rows, edges));
        const friendly = text(states.get(d.id)?.attributes.friendly_name);
        return kwh === null ? [] : [{ name: d.name ?? friendly ?? info[d.id]?.name ?? d.id, kwh }];
      })
      .sort((a, b) => b.kwh - a.kwh);
    return report;
  }
}
