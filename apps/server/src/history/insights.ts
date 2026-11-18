/**
 * The numbers behind the Insights screen, for one period: numbers (temperatures,
 * humidity, targets, batteries, weather) per point from the hourly table,
 * time spent heating / on / playing / cleaning per bucket and per weekday-hour
 * from the state changes, scene use, weather conditions, what music played,
 * and the vacuum's runs and errors.
 *
 * Buckets follow the household's local calendar (days, Monday weeks, months).
 * Everything is computed on request from the history; nothing is stored.
 */
import type {
  EntityRole,
  HistoryInsights,
  InsightActivity,
  InsightActivityKind,
  InsightNumber,
  InsightSeriesInfo,
  InsightStep,
  InsightVacuumRun,
  RoomId,
} from '@thuis/shared';
import type { EventRow, HistoryStore, HourlyRow, SeriesInfo } from './store';
import { stepIndex, type Zone } from './zone';

const HOUR = 3600;

export interface InsightsQuery {
  from: number;
  to: number;
  bucket: InsightStep;
  resolution: InsightStep;
  zone: Zone;
  now: number;
  simulated: boolean;
}

export type SeriesLabel = (entityId: string, field: string) => { name: string | null; unit: string | null };

/** Number series shown as lines (brightness and the like are left out). */
const NUMBER_FIELDS: Partial<Record<EntityRole, string[]>> = {
  temperature: ['state'],
  humidity: ['state'],
  battery: ['state'],
  thermostat: ['current_temperature', 'target_temperature'],
  weather: ['temperature', 'humidity', 'wind_speed', 'cloud_coverage'],
  vacuum: ['battery_level'],
  vacuum_detail: ['state'],
};

const ACTIVITY: Array<{ role: EntityRole; field: string; kind: InsightActivityKind; active: (v: string) => boolean }> = [
  { role: 'thermostat', field: 'hvac_action', kind: 'heating', active: (v) => v === 'heating' || v === 'preheating' },
  { role: 'light', field: 'state', kind: 'light', active: (v) => v === 'on' },
  { role: 'media_player', field: 'state', kind: 'music', active: (v) => v === 'playing' },
  { role: 'vacuum', field: 'state', kind: 'cleaning', active: (v) => v === 'cleaning' },
];

/** Vacuum states that are part of a run (it is still out). */
const RUN_STATES = new Set(['cleaning', 'paused', 'returning']);
const NO_ERROR = new Set(['', 'none', 'no_error', 'ok', '0', 'unknown', 'unavailable', 'geen', 'no error']);
const MISSING = new Set(['unknown', 'unavailable']);

const round = (v: number, digits = 2) => {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
};

/** Adds the seconds of [start, end) to the steps they fall in. */
function spread(edges: number[], into: number[], start: number, end: number): void {
  let i = stepIndex(edges, Math.max(start, edges[0]!));
  let s = Math.max(start, edges[0]!);
  while (i >= 0 && i < into.length && s < end) {
    const stop = Math.min(end, edges[i + 1]!);
    into[i]! += stop - s;
    s = stop;
    i++;
  }
}

/** The local weekday × hour cell (Monday 00:00 = 0 … Sunday 23:00 = 167) of each hour, looked up once per request. */
function weekCells(zone: Zone) {
  const cache = new Map<number, number>();
  return (hour: number) => {
    let cell = cache.get(hour);
    if (cell === undefined) {
      const p = zone.parts(hour);
      cache.set(hour, (cell = p.weekday * 24 + p.hour));
    }
    return cell;
  };
}

/** Adds the seconds of [start, end) to the local weekday × hour cells (7 × 24). */
function spreadWeek(zone: Zone, cellOf: (hour: number) => number, week: number[], start: number, end: number): void {
  let hour = zone.startOf('hour', start);
  while (hour < end) {
    const next = hour + HOUR;
    const overlap = Math.min(end, next) - Math.max(start, hour);
    if (overlap > 0) week[cellOf(hour)]! += overlap;
    hour = next;
  }
}

/** Splits events per series, in time order. */
function bySeries(events: EventRow[]): Map<number, EventRow[]> {
  const map = new Map<number, EventRow[]>();
  for (const e of events) {
    let list = map.get(e.series);
    if (!list) map.set(e.series, (list = []));
    list.push(e);
  }
  for (const list of map.values()) list.sort((a, b) => a.ts - b.ts);
  return map;
}

/** Segments [start, end, value) of a state series within [from, to). */
function* segments(events: EventRow[], from: number, to: number): Generator<{ start: number; end: number; value: string; entered: number }> {
  for (let i = 0; i < events.length; i++) {
    const e = events[i]!;
    const start = Math.max(from, e.ts);
    const end = Math.min(to, i + 1 < events.length ? events[i + 1]!.ts : to);
    if (end > start) yield { start, end, value: e.value, entered: e.ts };
  }
}

export function buildInsights(store: HistoryStore, q: InsightsQuery, label: SeriesLabel): HistoryInsights {
  const { zone } = q;
  const buckets = zone.edges(q.bucket, q.from, q.to);
  const points = zone.edges(q.resolution, q.from, q.to);
  const all = store.allSeries();
  const info = (s: SeriesInfo): InsightSeriesInfo => ({
    entityId: s.entityId,
    field: s.field,
    role: (s.role as EntityRole | null) ?? null,
    room: (s.room as RoomId | null) ?? null,
    ...label(s.entityId, s.field),
  });
  // Only the period asked for, and only time that has passed.
  const until = Math.min(q.now, q.to);
  const iso = (ts: number) => new Date(ts * 1000).toISOString();

  // --- numbers -------------------------------------------------------------
  const numberSeries = all.filter((s) => s.kind === 'number' && s.role && NUMBER_FIELDS[s.role as EntityRole]?.includes(s.field));
  const p0 = points[0]!;
  const pEnd = points.at(-1)!;
  const rolledUpTo = Number(store.meta('rolledUpTo') ?? 0);
  const ids = numberSeries.map((s) => s.id);
  const numbersTo = Math.min(pEnd, Math.ceil(q.to / HOUR) * HOUR);
  const hourly: HourlyRow[] = store.hourly(ids, p0, Math.min(numbersTo, rolledUpTo));
  // Hours not summarised yet (the last quarter of an hour or so, and the hour running now).
  const tailFrom = Math.max(p0, rolledUpTo, Math.floor(p0 / HOUR) * HOUR);
  const tailTo = Math.min(numbersTo, Math.ceil(q.now / HOUR) * HOUR);
  if (tailTo > tailFrom) hourly.push(...store.computeHourly(numberSeries, Math.floor(tailFrom / HOUR) * HOUR, tailTo, q.now));

  const numbers: InsightNumber[] = numberSeries.map((s) => {
    const n = points.length - 1;
    const sum = new Array<number>(n).fill(0);
    const count = new Array<number>(n).fill(0);
    const min = new Array<number | null>(n).fill(null);
    const max = new Array<number | null>(n).fill(null);
    const hourSum = new Array<number>(24).fill(0);
    const hourCount = new Array<number>(24).fill(0);
    for (const r of hourly) {
      if (r.series !== s.id) continue;
      const i = stepIndex(points, r.hour);
      if (i < 0) continue;
      sum[i]! += r.mean;
      count[i]!++;
      min[i] = min[i] === null ? r.min : Math.min(min[i]!, r.min);
      max[i] = max[i] === null ? r.max : Math.max(max[i]!, r.max);
      const h = zone.parts(r.hour).hour;
      hourSum[h]! += r.mean;
      hourCount[h]!++;
    }
    return {
      ...info(s),
      mean: sum.map((v, i) => (count[i] ? round(v / count[i]!) : null)),
      min: min.map((v) => (v === null ? null : round(v))),
      max: max.map((v) => (v === null ? null : round(v))),
      byHour: hourSum.map((v, h) => (hourCount[h] ? round(v / hourCount[h]!) : null)),
    };
  });

  // --- activity ------------------------------------------------------------
  const b0 = buckets[0]!;
  const cellOf = weekCells(zone);
  const activitySeries = all.filter((s) => ACTIVITY.some((a) => a.role === s.role && a.field === s.field));
  const activityEvents = bySeries(
    store.events(
      activitySeries.map((s) => s.id),
      b0,
      until,
    ),
  );
  const activity: InsightActivity[] = [];
  for (const s of activitySeries) {
    const spec = ACTIVITY.find((a) => a.role === s.role && a.field === s.field)!;
    const events = activityEvents.get(s.id) ?? [];
    if (!events.length) continue;
    const seconds = new Array<number>(buckets.length - 1).fill(0);
    const starts = new Array<number>(buckets.length - 1).fill(0);
    const week = new Array<number>(168).fill(0);
    let offline = 0;
    let previous: string | null = null;
    for (const seg of segments(events, b0, until)) {
      if (spec.active(seg.value)) {
        spread(buckets, seconds, seg.start, seg.end);
        spreadWeek(zone, cellOf, week, seg.start, seg.end);
        if (seg.entered >= b0 && (previous === null || !spec.active(previous))) {
          const i = stepIndex(buckets, seg.entered);
          if (i >= 0) starts[i]!++;
        }
      } else if (seg.value === 'unavailable') {
        offline += seg.end - seg.start;
      }
      previous = seg.value;
    }
    const total = seconds.reduce((a, b) => a + b, 0);
    activity.push({
      ...info(s),
      kind: spec.kind,
      hours: seconds.map((v) => round(v / HOUR)),
      starts,
      totalHours: round(total / HOUR),
      totalStarts: starts.reduce((a, b) => a + b, 0),
      offlineHours: round(offline / HOUR),
      week: week.map((v) => round(v / HOUR, 3)),
    });
  }
  const weekHours = new Array<number>(168).fill(0);
  if (until > b0) spreadWeek(zone, cellOf, weekHours, b0, until);

  // --- scenes, weather conditions, music -------------------------------------
  const of = (role: EntityRole, field: string) => all.filter((s) => s.role === role && s.field === field);
  const inRange = (e: EventRow) => e.ts >= b0 && e.ts < until;

  const sceneSeries = of('scene', 'activated');
  const sceneEvents = bySeries(
    store.events(
      sceneSeries.map((s) => s.id),
      b0,
      until,
    ).filter(inRange),
  );
  const scenes = sceneSeries
    .map((s) => {
      const list = (sceneEvents.get(s.id) ?? []).filter((e) => !MISSING.has(e.value));
      return { ...info(s), count: list.length, last: list.length ? iso(list.at(-1)!.ts) : null };
    })
    .filter((s) => s.count > 0)
    .sort((a, b) => b.count - a.count);

  const conditionSeconds = new Map<string, number>();
  const conditionSeries = of('weather', 'condition');
  const conditionEvents = bySeries(
    store.events(
      conditionSeries.map((s) => s.id),
      b0,
      until,
    ),
  );
  for (const list of conditionEvents.values()) {
    for (const seg of segments(list, b0, until)) {
      if (MISSING.has(seg.value)) continue;
      conditionSeconds.set(seg.value, (conditionSeconds.get(seg.value) ?? 0) + seg.end - seg.start);
    }
  }
  const conditions = [...conditionSeconds]
    .map(([condition, seconds]) => ({ condition, hours: round(seconds / HOUR) }))
    .sort((a, b) => b.hours - a.hours);

  const titleSeries = of('media_player', 'media_title');
  const artistSeries = of('media_player', 'media_artist');
  const mediaEvents = bySeries(
    store.events(
      [...titleSeries, ...artistSeries].map((s) => s.id),
      b0,
      until,
    ),
  );
  const artistCount = new Map<string, number>();
  const titleCount = new Map<string, { title: string; artist: string | null; plays: number }>();
  for (const t of titleSeries) {
    const artists = artistSeries.filter((a) => a.entityId === t.entityId).flatMap((a) => mediaEvents.get(a.id) ?? []);
    for (const e of (mediaEvents.get(t.id) ?? []).filter(inRange)) {
      // Title and artist change together; take the artist as it was at that moment.
      let artist: string | null = null;
      for (const a of artists) if (a.ts <= e.ts + 2) artist = a.value;
      const key = `${e.value}\u0000${artist ?? ''}`;
      const entry = titleCount.get(key) ?? { title: e.value, artist, plays: 0 };
      entry.plays++;
      titleCount.set(key, entry);
      if (artist) artistCount.set(artist, (artistCount.get(artist) ?? 0) + 1);
    }
  }
  const music = {
    artists: [...artistCount]
      .map(([name, tracks]) => ({ name, tracks }))
      .sort((a, b) => b.tracks - a.tracks)
      .slice(0, 10),
    titles: [...titleCount.values()].sort((a, b) => b.plays - a.plays).slice(0, 10),
  };

  // --- vacuum ----------------------------------------------------------------
  const vacuumSeries = of('vacuum', 'state');
  let vacuum: HistoryInsights['vacuum'] = null;
  if (vacuumSeries.length) {
    const details = all.filter((s) => s.role === 'vacuum_detail');
    // The area of the run, not the robot's lifetime total ("total_cleaning_area", "totaal_schoonmaakgebied").
    const areaSeries = details.filter(
      (s) => s.kind === 'number' && /^m(²|2)$/.test(label(s.entityId, s.field).unit ?? '') && !/total|totaal/i.test(s.entityId),
    );
    const areaSamples = store.samples(
      areaSeries.map((s) => s.id),
      b0,
      until + 2 * HOUR,
    );
    const runs: InsightVacuumRun[] = [];
    const errors: Array<{ at: string; value: string; entityId: string; ts: number }> = [];
    const stateEvents = bySeries(
      store.events(
        vacuumSeries.map((s) => s.id),
        b0,
        until,
      ),
    );
    for (const s of vacuumSeries) {
      const list = stateEvents.get(s.id) ?? [];
      let run: { start: number; cleaning: number; lastActive: number } | null = null;
      const finish = (end: number, ended: string | null) => {
        if (!run) return;
        const r = run;
        const area = areaSamples.filter((a) => a.ts >= r.start && a.ts <= end + 30 * 60).at(-1)?.value ?? null;
        if (r.start >= b0) runs.push({ start: iso(r.start), minutes: Math.round(r.cleaning / 60), area: area === null ? null : round(area, 1), ended });
        run = null;
      };
      for (const seg of segments(list, b0, until)) {
        if (seg.value === 'cleaning') {
          if (!run) run = { start: seg.entered < b0 ? seg.start : seg.entered, cleaning: 0, lastActive: seg.end };
          run.cleaning += seg.end - seg.start;
          run.lastActive = seg.end;
        } else if (RUN_STATES.has(seg.value)) {
          if (run) run.lastActive = seg.end;
        } else {
          finish(seg.start, seg.value);
        }
        if (seg.value === 'error' && seg.entered >= b0) errors.push({ at: iso(seg.entered), value: 'error', entityId: s.entityId, ts: seg.entered });
      }
      finish(until, null);
    }
    const errorSeries = details.filter((s) => s.kind === 'text' && /error|fout/i.test(s.entityId));
    const errorEvents = store.events(
      errorSeries.map((s) => s.id),
      b0,
      until,
    );
    for (const e of errorEvents) {
      if (!inRange(e) || NO_ERROR.has(e.value.trim().toLowerCase())) continue;
      errors.push({ at: iso(e.ts), value: e.value, entityId: errorSeries.find((s) => s.id === e.series)!.entityId, ts: e.ts });
    }
    vacuum = {
      runs: runs.sort((a, b) => b.start.localeCompare(a.start)).slice(0, 100),
      errors: errors
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 30)
        .map(({ ts: _ts, ...e }) => e),
    };
  }

  const since = store.counts().since;
  return {
    from: iso(q.from),
    to: iso(q.to),
    timeZone: zone.name,
    bucket: q.bucket,
    resolution: q.resolution,
    buckets,
    points,
    numbers: numbers.filter((n) => n.mean.some((v) => v !== null)),
    activity,
    weekHours: weekHours.map((v) => round(v / HOUR, 3)),
    scenes,
    conditions,
    music,
    vacuum,
    since: since === null ? null : iso(since),
    simulated: q.simulated,
  };
}
