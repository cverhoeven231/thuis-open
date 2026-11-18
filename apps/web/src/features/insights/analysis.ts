/**
 * Analysis on top of the server's insights: which series stands for a room,
 * totals and per-room sums, comparisons with the previous period, a trend
 * line, weekly patterns, and plain-language observations. Everything comes
 * from what was recorded; nothing is estimated that wasn't measured.
 */
import { findRoom, planRooms, type HistoryInsights, type InsightActivity, type InsightActivityKind, type InsightNumber, type RoomId } from '@thuis/shared';
import { t, type TKey } from '../../i18n';
import { decimalSeparator, formatHours, formatNumber, weekdayNames } from '../../lib/format';
import { getState } from '../../state/store';
import { comparedWith, type Period } from './period';

/** A room's place in the home (plan order), for listing; unknown rooms go last. */
const roomIndex = (room: RoomId | null) => (room ? (findRoom(getState().plan, room)?.index ?? 999) : 1000);

/** Roles whose readings the charts show per room: these rooms get the eight colours first. */
const CHARTED_ROLES = new Set(['thermostat', 'temperature', 'humidity']);

/**
 * Colour slot per room, the same on every chart: rooms with climate devices
 * first (they appear on most charts), then the others, each in plan order.
 * Past eight rooms they share the context gray.
 */
function colourRank(room: RoomId): number {
  const { plan, mapping } = getState();
  const charted = new Set(mapping.entities.filter((e) => e.room && CHARTED_ROLES.has(e.role)).map((e) => e.room));
  const ordered = planRooms(plan)
    .map((r) => r.id)
    .sort((a, b) => Number(charted.has(b)) - Number(charted.has(a)));
  const i = ordered.indexOf(room);
  return i < 0 ? 999 : i;
}

export const roomColor = (room: RoomId | null) => {
  const i = room ? colourRank(room) : 999;
  return i < 8 ? `var(--viz-${i + 1})` : 'var(--viz-context)';
};
/** Colour for the i-th entity of a list in a fixed (sorted) order; past eight they share the context gray. */
export const slotColor = (i: number) => (i < 8 ? `var(--viz-${i + 1})` : 'var(--viz-context)');
export const OUTDOOR_COLOR = 'var(--viz-context)';

export const roomName = (room: RoomId | null) => (room ? (findRoom(getState().plan, room)?.name ?? room) : t('common.noRoom'));
const roomOrder = roomIndex;

/** A readable name for a device: Home Assistant's name, or the entity ID tidied up. */
export function deviceName(s: { name: string | null; entityId: string }): string {
  if (s.name) return s.name;
  const id = s.entityId.split('.')[1] ?? s.entityId;
  return id.charAt(0).toUpperCase() + id.slice(1).replace(/_/g, ' ');
}

export function meanOf(values: Array<number | null | undefined>): number | null {
  let sum = 0;
  let n = 0;
  for (const v of values) {
    if (v === null || v === undefined || !Number.isFinite(v)) continue;
    sum += v;
    n++;
  }
  return n ? sum / n : null;
}

export function extremes(values: Array<number | null>): { min: number; max: number; minAt: number; maxAt: number } | null {
  let out: { min: number; max: number; minAt: number; maxAt: number } | null = null;
  values.forEach((v, i) => {
    if (v === null) return;
    if (!out) out = { min: v, max: v, minAt: i, maxAt: i };
    else {
      if (v < out.min) Object.assign(out, { min: v, minAt: i });
      if (v > out.max) Object.assign(out, { max: v, maxAt: i });
    }
  });
  return out;
}

const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

/** Per room the series that best stands for its temperature: a room sensor, else the radiator's own reading. */
export function roomTemperatures(numbers: InsightNumber[]): Array<{ room: RoomId; series: InsightNumber; source: 'sensor' | 'thermostat' }> {
  const out = new Map<RoomId, { room: RoomId; series: InsightNumber; source: 'sensor' | 'thermostat' }>();
  const sorted = [...numbers].sort((a, b) => a.entityId.localeCompare(b.entityId));
  for (const n of sorted) if (n.room && n.role === 'temperature' && n.field === 'state' && !out.has(n.room)) out.set(n.room, { room: n.room, series: n, source: 'sensor' });
  for (const n of sorted)
    if (n.room && n.role === 'thermostat' && n.field === 'current_temperature' && !out.has(n.room)) out.set(n.room, { room: n.room, series: n, source: 'thermostat' });
  return [...out.values()].sort((a, b) => roomOrder(a.room) - roomOrder(b.room));
}

export function roomHumidity(numbers: InsightNumber[]): Array<{ room: RoomId; series: InsightNumber }> {
  const out = new Map<RoomId, InsightNumber>();
  for (const n of [...numbers].sort((a, b) => a.entityId.localeCompare(b.entityId))) if (n.room && n.role === 'humidity' && !out.has(n.room)) out.set(n.room, n);
  return [...out].map(([room, series]) => ({ room, series })).sort((a, b) => roomOrder(a.room) - roomOrder(b.room));
}

export const weatherSeries = (numbers: InsightNumber[], field: string) => numbers.find((n) => n.role === 'weather' && n.field === field);

/** Mean indoor temperature per point over all rooms. */
export function indoorMean(numbers: InsightNumber[]): Array<number | null> {
  const rooms = roomTemperatures(numbers);
  if (!rooms.length) return [];
  return rooms[0]!.series.mean.map((_, i) => meanOf(rooms.map((r) => r.series.mean[i])));
}

export const activityOf = (insights: HistoryInsights, kind: InsightActivityKind) =>
  insights.activity.filter((a) => a.kind === kind).sort((a, b) => roomOrder(a.room) - roomOrder(b.room) || a.entityId.localeCompare(b.entityId));

/** Hours per bucket summed over devices, with the total and how often something started. */
export function totals(list: InsightActivity[], buckets: number): { perBucket: number[]; hours: number; starts: number } {
  const perBucket = new Array<number>(buckets).fill(0);
  for (const a of list) a.hours.forEach((h, i) => (perBucket[i]! += h));
  return { perBucket, hours: sum(list.map((a) => a.totalHours)), starts: sum(list.map((a) => a.totalStarts)) };
}

export interface RoomGroup {
  room: RoomId | null;
  hours: number[];
  total: number;
  starts: number;
  devices: InsightActivity[];
}

/** Devices added up per room, rooms in the usual order. */
export function byRoom(list: InsightActivity[], buckets: number): RoomGroup[] {
  const groups = new Map<RoomId | null, RoomGroup>();
  for (const a of list) {
    let g = groups.get(a.room);
    if (!g) groups.set(a.room, (g = { room: a.room, hours: new Array<number>(buckets).fill(0), total: 0, starts: 0, devices: [] }));
    a.hours.forEach((h, i) => (g!.hours[i]! += h));
    g.total += a.totalHours;
    g.starts += a.totalStarts;
    g.devices.push(a);
  }
  return [...groups.values()].sort((a, b) => roomOrder(a.room) - roomOrder(b.room));
}

/** Average number of devices active per weekday-hour (or the share of time, for one device). */
export function weekPattern(list: InsightActivity[], weekHours: number[]): number[] {
  return weekHours.map((covered, i) => (covered > 0 ? sum(list.map((a) => a.week[i] ?? 0)) / covered : 0));
}

/** The busiest weekday-hour and hour of the day in a 7 × 24 pattern. */
export function peaks(pattern: number[]): { cell: { weekday: number; hour: number; value: number } | null; hour: number | null } {
  let best: { weekday: number; hour: number; value: number } | null = null;
  pattern.forEach((v, i) => {
    if (v > 0 && (!best || v > best.value)) best = { weekday: Math.floor(i / 24), hour: i % 24, value: v };
  });
  const byHour = Array.from({ length: 24 }, (_, h) => sum([0, 1, 2, 3, 4, 5, 6].map((d) => pattern[d * 24 + h] ?? 0)));
  const max = Math.max(...byHour);
  return { cell: best, hour: max > 0 ? byHour.indexOf(max) : null };
}

export interface LinearFit {
  slope: number;
  intercept: number;
  /** Share of the variation the line explains (0–1). */
  r2: number;
  n: number;
}

/** Least-squares line through the points (needs at least four, and some spread). */
export function linearFit(points: Array<{ x: number; y: number }>): LinearFit | null {
  const n = points.length;
  if (n < 4) return null;
  const mx = sum(points.map((p) => p.x)) / n;
  const my = sum(points.map((p) => p.y)) / n;
  let sxx = 0;
  let sxy = 0;
  let syy = 0;
  for (const p of points) {
    sxx += (p.x - mx) ** 2;
    sxy += (p.x - mx) * (p.y - my);
    syy += (p.y - my) ** 2;
  }
  if (sxx < 1e-9) return null;
  const slope = sxy / sxx;
  return { slope, intercept: my - slope * mx, r2: syy < 1e-9 ? 0 : (sxy * sxy) / (sxx * syy), n };
}

/** Heating hours against the outdoor temperature, one point per bucket with both. */
export function heatingVsOutdoor(insights: HistoryInsights): Array<{ x: number; y: number; i: number }> {
  const heating = totals(activityOf(insights, 'heating'), insights.buckets.length - 1).perBucket;
  const outdoor = weatherSeries(insights.numbers, 'temperature');
  if (!outdoor || !activityOf(insights, 'heating').length) return [];
  const points: Array<{ x: number; y: number; i: number }> = [];
  for (let i = 0; i < insights.buckets.length - 1; i++) {
    // Outdoor means for the bucket, from the points inside it.
    const from = insights.buckets[i]!;
    const to = insights.buckets[i + 1]!;
    const inside = outdoor.mean.filter((_, k) => insights.points[k]! >= from && insights.points[k]! < to);
    const x = meanOf(inside);
    if (x === null) continue;
    // A bucket that is still running would pull the line down.
    if (to * 1000 > Date.now()) continue;
    points.push({ x, y: heating[i]!, i });
  }
  return points;
}

export interface Change {
  /** current − previous */
  abs: number;
  /** relative change, when the previous value isn't (near) zero */
  rel: number | null;
}

export function change(current: number | null, previous: number | null | undefined): Change | null {
  if (current === null || previous === null || previous === undefined) return null;
  return { abs: current - previous, rel: Math.abs(previous) > 1e-6 ? (current - previous) / Math.abs(previous) : null };
}

/** "+12%", "−0.4°", "same" */
export function formatChange(c: Change, mode: 'relative' | 'absolute', unit = ''): string {
  if (mode === 'relative' && c.rel !== null) {
    const pct = Math.round(c.rel * 100);
    return pct === 0 ? t('insights.same') : `${pct > 0 ? '+' : '−'}${Math.abs(pct)}%`;
  }
  const v = Math.round(c.abs * 10) / 10;
  return v === 0 ? t('insights.same') : `${v > 0 ? '+' : '−'}${formatNumber(Math.abs(v), Math.abs(v) < 10 ? 1 : 0)}${unit}`;
}

/** What kind of device an activity belongs to ("Thermostat", "Light", …). */
export const kindNoun = (kind: InsightActivityKind) => t(`insights.kind.${kind}` as TKey);

/** "0 hours", "30 min", "2.5 hours" */
export const hoursText = formatHours;
/** "a day", "a week", … : the step a heating trend is counted in. */
export const perStep = (step: HistoryInsights['bucket']) => t(`insights.per.${step}` as TKey);

const hourRange = (h: number) => `${String(h).padStart(2, '0')}:00–${String((h + 1) % 24).padStart(2, '0')}:00`;

export interface Observation {
  icon: 'thermo' | 'flame' | 'bulb' | 'music' | 'vacuum' | 'drop' | 'trendUp' | 'trendDown' | 'warning' | 'battery';
  text: string;
}

/**
 * Plain-language observations for the period, from what was recorded: the
 * warmest and coldest room, heating against the outdoor temperature, when
 * lamps and music are on most, the vacuum's runs and errors.
 */
export function observations(cur: HistoryInsights, prev: HistoryInsights | null, period: Period): Observation[] {
  const out: Observation[] = [];
  const against = comparedWith(period);
  const nBuckets = cur.buckets.length - 1;

  const rooms = roomTemperatures(cur.numbers)
    .map((r) => ({ room: r.room, mean: meanOf(r.series.mean) }))
    .filter((r): r is { room: RoomId; mean: number } => r.mean !== null);
  if (rooms.length >= 2) {
    const warm = rooms.reduce((a, b) => (b.mean > a.mean ? b : a));
    const cold = rooms.reduce((a, b) => (b.mean < a.mean ? b : a));
    out.push({
      icon: 'thermo',
      text: t('insights.obs.warmest', {
        warm: roomName(warm.room),
        warmTemp: `${formatNumber(warm.mean)}°`,
        cold: roomName(cold.room),
        coldTemp: `${formatNumber(cold.mean)}°`,
      }),
    });
  }

  const heating = totals(activityOf(cur, 'heating'), nBuckets);
  const outdoor = meanOf(weatherSeries(cur.numbers, 'temperature')?.mean ?? []);
  if (prev && activityOf(cur, 'heating').length) {
    const before = totals(activityOf(prev, 'heating'), prev.buckets.length - 1);
    const c = change(heating.hours, before.hours);
    const outdoorBefore = meanOf(weatherSeries(prev.numbers, 'temperature')?.mean ?? []);
    if (c && c.rel !== null && Math.abs(c.rel) >= 0.1 && before.hours >= 1) {
      const weather =
        outdoor !== null && outdoorBefore !== null && Math.abs(outdoor - outdoorBefore) >= 0.5
          ? t(outdoor < outdoorBefore ? 'insights.obs.whileColder' : 'insights.obs.whileWarmer', { diff: `${formatNumber(Math.abs(outdoor - outdoorBefore))}°` })
          : '';
      out.push({
        icon: c.rel > 0 ? 'trendUp' : 'trendDown',
        text: t(c.rel > 0 ? 'insights.obs.heatingLonger' : 'insights.obs.heatingShorter', {
          pct: Math.abs(Math.round(c.rel * 100)),
          against,
          weather,
        }),
      });
    }
  }

  const fit = linearFit(heatingVsOutdoor(cur));
  if (fit && fit.n >= 7 && fit.r2 >= 0.3 && fit.slope < 0) {
    out.push({
      icon: 'flame',
      text: t('insights.obs.perDegree', {
        hours: hoursText(Math.abs(fit.slope)),
        per: perStep(cur.bucket),
        strength: fit.r2 >= 0.6 ? t('insights.obs.strong') : t('insights.obs.moderate'),
        sample: t(cur.bucket === 'day' ? 'insights.obs.days' : 'insights.obs.periods', { count: fit.n }),
      }),
    });
  }

  const lights = activityOf(cur, 'light');
  if (lights.length) {
    const { hour } = peaks(weekPattern(lights, cur.weekHours));
    const total = totals(lights, nBuckets);
    if (hour !== null && total.hours > 0) {
      out.push({ icon: 'bulb', text: t('insights.obs.lights', { range: hourRange(hour), hours: hoursText(total.hours), count: total.starts }) });
    }
  }

  const music = activityOf(cur, 'music');
  const musicTotal = totals(music, nBuckets);
  if (musicTotal.hours > 0) {
    const { cell } = peaks(weekPattern(music, cur.weekHours));
    const top = cur.music.artists[0];
    out.push({
      icon: 'music',
      text:
        t('insights.obs.music', { hours: hoursText(musicTotal.hours), count: musicTotal.starts }) +
        (cell && period.kind !== 'day'
          ? t('insights.obs.musicPeak', { weekday: weekdayNames('long')[cell.weekday]!, time: `${String(cell.hour).padStart(2, '0')}:00` })
          : '') +
        (top ? t('insights.obs.musicTop', { artist: top.name }) : '.'),
    });
  }

  if (cur.vacuum) {
    const runs = cur.vacuum.runs;
    const errors = cur.vacuum.errors.length;
    if (runs.length) {
      const avg = meanOf(runs.map((r) => r.minutes))!;
      const areas = runs.map((r) => r.area).filter((a): a is number => a !== null);
      const vacuum = activityOf(cur, 'cleaning')[0];
      out.push({
        icon: 'vacuum',
        text:
          t('insights.obs.vacuumRuns', { name: vacuum ? deviceName(vacuum) : t('insights.obs.theVacuum'), count: runs.length, minutes: Math.round(avg) }) +
          (areas.length ? t('insights.obs.vacuumArea', { area: formatNumber(meanOf(areas)!, 0) }) : '') +
          (errors ? t('insights.obs.vacuumErrors', { count: errors }) : t('insights.obs.vacuumNoErrors')),
      });
    } else if (errors) {
      out.push({ icon: 'warning', text: t('insights.obs.vacuumOnlyErrors', { count: errors }) });
    }
  }

  for (const h of roomHumidity(cur.numbers)) {
    const values = h.series.mean.filter((v): v is number => v !== null);
    if (values.length < 6) continue;
    const share = values.filter((v) => v > 60).length / values.length;
    if (share >= 0.15) out.push({ icon: 'drop', text: t('insights.obs.humid', { room: roomName(h.room), pct: Math.round(share * 100) }) });
  }

  const offline = cur.activity.filter((a) => a.offlineHours >= 1).sort((a, b) => b.offlineHours - a.offlineHours)[0];
  if (offline) {
    out.push({ icon: 'warning', text: t('insights.obs.offline', { kind: kindNoun(offline.kind), name: deviceName(offline), hours: hoursText(offline.offlineHours) }) });
  }

  return out;
}

/**
 * Values with a header row, for a table's download, the way spreadsheet apps
 * in the current language read them: with a decimal comma (Dutch) the values
 * are separated by semicolons, otherwise by commas.
 */
export function toCsv(columns: Array<{ label: string }>, rows: Array<Array<string | number | null>>): string {
  const decimal = decimalSeparator();
  const sep = decimal === ',' ? ';' : ',';
  const cell = (v: string | number | null) => {
    if (v === null) return '';
    const s = typeof v === 'number' ? String(v).replace('.', decimal) : v;
    return s.includes('"') || s.includes(sep) || s.includes('\n') ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return [columns.map((c) => cell(c.label)).join(sep), ...rows.map((r) => r.map(cell).join(sep))].join('\n');
}
