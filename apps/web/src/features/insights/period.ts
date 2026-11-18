/**
 * Periods for the Insights screen: a calendar day, week (Monday first), month,
 * year, or everything, in local time; which step the bars and lines use;
 * the period before it (for comparisons); and labels and axis ticks in the
 * current language.
 */
import type { InsightStep } from '@thuis/shared';
import { t, type TKey } from '../../i18n';
import { clockOptions, dateFormat } from '../../lib/format';

export type PeriodKind = 'day' | 'week' | 'month' | 'year' | 'all';

export interface Period {
  kind: PeriodKind;
  from: Date;
  /** Exclusive. */
  to: Date;
  bucket: InsightStep;
  resolution: InsightStep;
  /** Contains the current moment (so it is still running). */
  current: boolean;
}

export const PERIOD_OPTIONS: Array<{ value: PeriodKind; labelKey: TKey }> = [
  { value: 'day', labelKey: 'insights.period.day' },
  { value: 'week', labelKey: 'insights.period.week' },
  { value: 'month', labelKey: 'insights.period.month' },
  { value: 'year', labelKey: 'insights.period.year' },
  { value: 'all', labelKey: 'insights.period.all' },
];

const DAY_MS = 86_400_000;

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const startOfWeek = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate() - ((d.getDay() + 6) % 7));

export function periodAt(kind: PeriodKind, anchor: Date, since: Date | null, now = new Date()): Period {
  let from: Date;
  let to: Date;
  let bucket: InsightStep;
  let resolution: InsightStep;
  switch (kind) {
    case 'day':
      from = startOfDay(anchor);
      to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 1);
      bucket = 'hour';
      resolution = 'hour';
      break;
    case 'week':
      from = startOfWeek(anchor);
      to = new Date(from.getFullYear(), from.getMonth(), from.getDate() + 7);
      bucket = 'day';
      resolution = 'hour';
      break;
    case 'month':
      from = new Date(anchor.getFullYear(), anchor.getMonth(), 1);
      to = new Date(anchor.getFullYear(), anchor.getMonth() + 1, 1);
      bucket = 'day';
      resolution = 'day';
      break;
    case 'year':
      from = new Date(anchor.getFullYear(), 0, 1);
      to = new Date(anchor.getFullYear() + 1, 0, 1);
      bucket = 'month';
      resolution = 'week';
      break;
    case 'all': {
      const start = since ?? new Date(now.getFullYear(), now.getMonth() - 11, 1);
      to = new Date(now.getFullYear(), now.getMonth() + 1, 1);
      const days = (to.getTime() - start.getTime()) / DAY_MS;
      if (days <= 62) {
        from = startOfDay(start);
        bucket = 'day';
        resolution = 'day';
      } else {
        from = new Date(start.getFullYear(), start.getMonth(), 1);
        bucket = 'month';
        resolution = days <= 3 * 366 ? 'week' : 'month';
      }
      break;
    }
  }
  return { kind, from, to, bucket, resolution, current: from <= now && now < to };
}

/** The same kind of period, one step earlier or later. */
export function shiftPeriod(p: Period, by: -1 | 1, since: Date | null, now = new Date()): Period {
  const f = p.from;
  const anchor =
    p.kind === 'day'
      ? new Date(f.getFullYear(), f.getMonth(), f.getDate() + by)
      : p.kind === 'week'
        ? new Date(f.getFullYear(), f.getMonth(), f.getDate() + 7 * by)
        : p.kind === 'month'
          ? new Date(f.getFullYear(), f.getMonth() + by, 1)
          : p.kind === 'year'
            ? new Date(f.getFullYear() + by, 0, 1)
            : now;
  return periodAt(p.kind, anchor, since, now);
}

export function canShift(p: Period, by: -1 | 1, since: Date | null, now = new Date()): boolean {
  if (p.kind === 'all') return false;
  if (by === 1) return p.to <= now;
  return since === null || p.from > since;
}

/**
 * The period to compare with: the one before, and while this one is still
 * running only the same stretch of it (Monday to now last week, not all of it).
 */
export function previousRange(p: Period, now = new Date()): { from: Date; to: Date } | null {
  if (p.kind === 'all') return null;
  const prev = shiftPeriod(p, -1, null, now);
  if (!p.current) return { from: prev.from, to: prev.to };
  const elapsed = now.getTime() - p.from.getTime();
  return { from: prev.from, to: new Date(Math.min(prev.to.getTime(), prev.from.getTime() + elapsed)) };
}

/** Date formatters in the current language (looked up per call; lib/format caches them). */
const fmt = (options: Intl.DateTimeFormatOptions) => ({ format: (d: Date) => dateFormat(options).format(d) });
const weekdayDayMonth = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const dayMonth = fmt({ day: 'numeric', month: 'short' });
const dayMonthYear = fmt({ day: 'numeric', month: 'short', year: 'numeric' });
const monthYear = fmt({ month: 'long', year: 'numeric' });
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** ISO week number. */
export function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const yearStart = new Date(Date.UTC(t.getUTCFullYear(), 0, 1));
  return Math.ceil(((t.getTime() - yearStart.getTime()) / DAY_MS + 1) / 7);
}

/** "Today", "Last week", "October 2026", … */
export function periodTitle(p: Period, now = new Date()): string {
  const before = shiftPeriod(periodAt(p.kind, now, null, now), -1, null, now);
  const isPrevious = p.from.getTime() === before.from.getTime();
  switch (p.kind) {
    case 'day':
      if (p.current) return t('insights.period.today');
      if (isPrevious) return t('insights.period.yesterday');
      return capital(weekdayDayMonth.format(p.from)) + (p.from.getFullYear() !== now.getFullYear() ? ` ${p.from.getFullYear()}` : '');
    case 'week':
      if (p.current) return t('insights.period.thisWeek');
      if (isPrevious) return t('insights.period.lastWeek');
      return t('insights.period.weekNumber', { week: isoWeek(p.from) });
    case 'month':
      return capital(monthYear.format(p.from));
    case 'year':
      return String(p.from.getFullYear());
    case 'all':
      return t('insights.period.all');
  }
}

/** The dates the title stands for: "6 – 12 Oct", "since 3 Sep 2025". */
export function periodRange(p: Period, since: Date | null): string {
  const last = new Date(p.to.getTime() - 1);
  switch (p.kind) {
    case 'day':
      return dayMonthYear.format(p.from);
    case 'week':
      return `${dayMonth.format(p.from)} – ${dayMonthYear.format(last)}`;
    case 'month':
    case 'year':
      return `${dayMonth.format(p.from)} – ${dayMonthYear.format(last)}`;
    case 'all':
      return since ? t('insights.period.since', { date: dayMonthYear.format(since) }) : t('insights.period.everything');
  }
}

/** What a change is measured against: "yesterday", "last week", … ("" for everything). */
export function comparedWith(p: Period): string {
  if (p.kind === 'all') return '';
  return t(`insights.against.${p.kind}.${p.current ? 'current' : 'past'}` as TKey);
}

const hourFmt = { format: (d: Date) => dateFormat(clockOptions()).format(d) };
const weekdayShort = fmt({ weekday: 'short' });
const weekdayLong = fmt({ weekday: 'long', day: 'numeric', month: 'long' });
const monthShort = fmt({ month: 'short' });
const monthShortYear = fmt({ month: 'short', year: '2-digit' });
const monthLong = fmt({ month: 'long', year: 'numeric' });
const date = (ts: number) => new Date(ts * 1000);

/** Short label under a bar or point of this step. */
export function stepLabel(step: InsightStep, ts: number, kind: PeriodKind): string {
  const d = date(ts);
  switch (step) {
    case 'hour':
      return String(d.getHours());
    case 'day':
      return kind === 'week' ? weekdayShort.format(d) : String(d.getDate());
    case 'week':
      return dayMonth.format(d);
    case 'month':
      return kind === 'all' ? monthShortYear.format(d) : monthShort.format(d);
  }
}

/** Heading of a tooltip for the step [start, end). */
export function stepTitle(step: InsightStep, start: number, end: number): string {
  const d = date(start);
  switch (step) {
    case 'hour':
      return `${capital(weekdayLong.format(d))}, ${hourFmt.format(d)}–${hourFmt.format(date(end))}`;
    case 'day':
      return capital(weekdayLong.format(d));
    case 'week':
      return t('insights.period.weekRange', { week: isoWeek(d), from: dayMonth.format(d), to: dayMonth.format(date(end - 1)) });
    case 'month':
      return capital(monthLong.format(d));
  }
}

/** A handful of labelled moments for the x-axis of a line chart. */
export function axisTicks(p: Period, edges: number[]): Array<{ at: number; label: string }> {
  if (edges.length < 2) return [];
  const from = edges[0]!;
  const to = edges.at(-1)!;
  const ticks: Array<{ at: number; label: string }> = [];
  const push = (d: Date, label: string) => {
    const at = d.getTime() / 1000;
    if (at >= from && at <= to) ticks.push({ at, label });
  };
  const start = date(from);
  switch (p.kind) {
    case 'day':
      for (let h = 0; h <= 24; h += 6) push(new Date(start.getFullYear(), start.getMonth(), start.getDate(), h), `${String(h % 24).padStart(2, '0')}:00`);
      break;
    case 'week':
      for (let i = 0; i < 7; i++) {
        const d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
        push(d, `${weekdayShort.format(d)} ${d.getDate()}`);
      }
      break;
    case 'month':
      for (const day of [1, 8, 15, 22, 29]) {
        const d = new Date(start.getFullYear(), start.getMonth(), day);
        if (d.getMonth() === start.getMonth()) push(d, dayMonth.format(d));
      }
      break;
    case 'year':
      for (let m = 0; m < 12; m += 2) push(new Date(start.getFullYear(), m, 1), monthShort.format(new Date(start.getFullYear(), m, 1)));
      break;
    case 'all': {
      const months = Math.round((to - from) / (30.4 * 86_400));
      const every = Math.max(1, Math.ceil(months / 7));
      for (let m = 0; m <= months; m += every) {
        const d = new Date(start.getFullYear(), start.getMonth() + m, 1);
        push(d, months > 14 ? monthShortYear.format(d) : monthShort.format(d));
      }
      break;
    }
  }
  return ticks;
}
