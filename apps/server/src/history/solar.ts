/**
 * Solar production per local day, from the recorded lifetime counter.
 *
 * The inverter's own "today" counter isn't used: the Enphase Envoy's can stay
 * at zero or reset late. The lifetime counter has quirks too (it can drop, or
 * jump back to its full value), so a step down, or one no home installation
 * could produce, counts as nothing.
 */
import type { SolarDay, SolarProduction } from '@thuis/shared';
import { SOLAR_ENERGY_FIELD } from './recorder';
import type { HistoryStore } from './store';
import type { Zone } from './zone';

const HOUR = 3600;
const DAYS = 7;
/** The recorder repeats a quiet counter every three hours; a longer silence than this means it wasn't recording. */
const GAP = 6 * HOUR;
/** More than any home installation makes. */
const MAX_KW = 100;

export interface SolarMeter {
  entityId: string;
  /** The counter now, or null when the inverter can't be reached. */
  kwh: number | null;
}

interface Reading {
  ts: number;
  value: number;
}

function step(a: Reading, b: Reading): number {
  const delta = b.value - a.value;
  const hours = Math.max(1, (b.ts - a.ts) / HOUR);
  return delta > 0 && delta <= MAX_KW * hours ? delta : 0;
}

/** One meter's production in [start, end); `readings` are in time order and may start earlier. */
function dayOf(readings: Reading[], start: number, end: number, now: number): { kwh: number | null; partial: boolean; from: number | null } {
  const within = readings.filter((r) => r.ts >= start && r.ts < end);
  if (!within.length) return { kwh: null, partial: true, from: null };
  const before = readings.filter((r) => r.ts < start && start - r.ts <= GAP).at(-1);
  const list = before ? [before, ...within] : within;
  let kwh = 0;
  for (let i = 1; i < list.length; i++) kwh += step(list[i - 1]!, list[i]!);
  const missesEnd = end <= now && end - within.at(-1)!.ts > GAP;
  return { kwh, partial: !before || missesEnd, from: before ? null : within[0]!.ts };
}

export function solarProduction(store: HistoryStore, meters: SolarMeter[], zone: Zone, now: number): SolarProduction {
  const today = zone.parts(now);
  const starts = Array.from({ length: DAYS + 1 }, (_, i) => zone.at(today.year, today.month, today.day - DAYS + 1 + i));
  const all = store.allSeries();
  const perMeter = meters.map((meter) => {
    const series = all.find((s) => s.entityId === meter.entityId && s.field === SOLAR_ENERGY_FIELD);
    const readings: Reading[] = series ? store.samples([series.id], starts[0]! - GAP, now + 1) : [];
    // The counter as it is now, which may not have been written yet.
    if (meter.kwh !== null) readings.push({ ts: now, value: meter.kwh });
    return readings;
  });
  const days = starts.slice(0, DAYS).map((start, i): SolarDay => {
    const parts = perMeter.map((readings) => dayOf(readings, start, starts[i + 1]!, now));
    const known = parts.filter((p) => p.kwh !== null);
    const from = Math.max(0, ...known.map((p) => p.from ?? 0));
    return {
      start: new Date(start * 1000).toISOString(),
      kwh: known.length ? Math.round(known.reduce((sum, p) => sum + p.kwh!, 0) * 1000) / 1000 : null,
      partial: parts.some((p) => p.partial),
      from: from ? new Date(from * 1000).toISOString() : null,
    };
  });
  return { days };
}
