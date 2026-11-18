/**
 * Local calendar arithmetic in a named time zone (days, weeks and months in
 * the household's time, also across daylight saving changes), without a
 * date library. Offsets are looked up once per day and cached.
 */
import type { InsightStep } from '@thuis/shared';

const DAY = 86_400;

export interface LocalParts {
  year: number;
  /** 0–11 */
  month: number;
  day: number;
  hour: number;
  /** Monday 0 … Sunday 6 */
  weekday: number;
}

/** A valid IANA time zone name, or null. */
export function checkTimeZone(name: string | undefined | null): string | null {
  if (!name || name.length > 64) return null;
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: name }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
}

export class Zone {
  private readonly fmt: Intl.DateTimeFormat;
  private readonly days = new Map<number, { before: number; after: number; change: number | null }>();

  constructor(readonly name: string) {
    this.fmt = new Intl.DateTimeFormat('en-US', {
      timeZone: name,
      hourCycle: 'h23',
      year: 'numeric',
      month: 'numeric',
      day: 'numeric',
      hour: 'numeric',
      minute: 'numeric',
      second: 'numeric',
    });
  }

  private rawOffset(ts: number): number {
    const p: Record<string, number> = {};
    for (const part of this.fmt.formatToParts(new Date(ts * 1000))) if (part.type !== 'literal') p[part.type] = Number(part.value);
    return Date.UTC(p.year!, p.month! - 1, p.day!, p.hour! % 24, p.minute!, p.second!) / 1000 - ts;
  }

  /** Seconds to add to UTC for local wall-clock time at `ts`. */
  offset(ts: number): number {
    const day = Math.floor(ts / DAY);
    let entry = this.days.get(day);
    if (!entry) {
      const start = day * DAY;
      const before = this.rawOffset(start);
      const after = this.rawOffset(start + DAY - 1);
      let change: number | null = null;
      if (before !== after) {
        // At most one change a day: find the second it happens.
        let lo = start;
        let hi = start + DAY - 1;
        while (hi - lo > 1) {
          const mid = Math.floor((lo + hi) / 2);
          if (this.rawOffset(mid) === before) lo = mid;
          else hi = mid;
        }
        change = hi;
      }
      entry = { before, after, change };
      this.days.set(day, entry);
    }
    return entry.change !== null && ts >= entry.change ? entry.after : entry.before;
  }

  parts(ts: number): LocalParts {
    const d = new Date((ts + this.offset(ts)) * 1000);
    return { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate(), hour: d.getUTCHours(), weekday: (d.getUTCDay() + 6) % 7 };
  }

  /** The moment a local wall-clock time happens (month and day may overflow, like Date.UTC). */
  at(year: number, month: number, day: number, hour = 0): number {
    const wall = Date.UTC(year, month, day, hour) / 1000;
    let ts = wall - this.offset(wall);
    const again = wall - this.offset(ts);
    if (again !== ts) ts = again;
    return ts;
  }

  /** Start of the local hour, day, week (Monday) or month containing `ts`. */
  startOf(step: InsightStep, ts: number): number {
    if (step === 'hour') return ts - ((((ts + this.offset(ts)) % 3600) + 3600) % 3600);
    const p = this.parts(ts);
    if (step === 'day') return this.at(p.year, p.month, p.day);
    if (step === 'week') return this.at(p.year, p.month, p.day - p.weekday);
    return this.at(p.year, p.month, 1);
  }

  /** Start of the next step after `start` (which is itself a step start). */
  next(step: InsightStep, start: number): number {
    if (step === 'hour') return start + 3600;
    const p = this.parts(start);
    if (step === 'day') return this.at(p.year, p.month, p.day + 1);
    if (step === 'week') return this.at(p.year, p.month, p.day + 7);
    return this.at(p.year, p.month + 1, 1);
  }

  /** Edges of the steps covering [from, to): the first is at or before `from`, the last at or after `to`. */
  edges(step: InsightStep, from: number, to: number, limit = 5000): number[] {
    const edges = [this.startOf(step, from)];
    while (edges.at(-1)! < to) {
      edges.push(this.next(step, edges.at(-1)!));
      if (edges.length > limit) throw new RangeError('too many steps');
    }
    return edges;
  }
}

/** Index of the step [edges[i], edges[i + 1]) containing ts, or -1. */
export function stepIndex(edges: number[], ts: number): number {
  if (ts < edges[0]! || ts >= edges.at(-1)!) return -1;
  let lo = 0;
  let hi = edges.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (edges[mid]! <= ts) lo = mid;
    else hi = mid;
  }
  return lo;
}
