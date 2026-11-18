/**
 * Summaries over a period from the history: per room the temperature and
 * humidity (from the hourly table), and how long radiators heated, lamps were
 * on, music played and the vacuum cleaned (from the state changes).
 */
import type { HistorySummary } from '@thuis/shared';
import type { EventRow, HistoryStore, SeriesInfo } from './store';

const HOUR = 3600;

/** Seconds a series spent in matching states within [from, to); also how often it entered one. */
export function timeIn(events: EventRow[], from: number, to: number, match: (value: string) => boolean): { seconds: number; entries: number } {
  const sorted = [...events].sort((a, b) => a.ts - b.ts);
  let seconds = 0;
  let entries = 0;
  for (let i = 0; i < sorted.length; i++) {
    const e = sorted[i]!;
    if (!match(e.value)) continue;
    const start = Math.max(from, e.ts);
    const end = Math.min(to, i + 1 < sorted.length ? sorted[i + 1]!.ts : to);
    if (end > start) seconds += end - start;
    if (e.ts >= from && e.ts < to && (i === 0 || !match(sorted[i - 1]!.value))) entries++;
  }
  return { seconds, entries };
}

function mean(values: number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

const round1 = (v: number) => Math.round(v * 10) / 10;
const hours = (seconds: number) => Math.round((seconds / HOUR) * 10) / 10;

export function summarize(store: HistoryStore, days: number, nowSec: number): HistorySummary {
  const to = nowSec;
  const from = nowSec - days * 24 * HOUR;
  const series = store.allSeries();
  const of = (role: string, field: string) => series.filter((s) => s.role === role && s.field === field);

  const climate = (list: SeriesInfo[]) => {
    const rows = store.hourly(
      list.map((s) => s.id),
      Math.floor(from / HOUR) * HOUR,
      to,
    );
    if (!rows.length) return null;
    return {
      mean: round1(mean(rows.map((r) => r.mean))!),
      min: round1(Math.min(...rows.map((r) => r.min))),
      max: round1(Math.max(...rows.map((r) => r.max))),
    };
  };

  const rooms = new Map<string, HistorySummary['rooms'][number]>();
  const room = (id: string) => {
    let r = rooms.get(id);
    if (!r) rooms.set(id, (r = { room: id, temperature: null, humidity: null }));
    return r;
  };
  const sensorsByRoom = new Map<string, SeriesInfo[]>();
  for (const s of of('temperature', 'state')) if (s.room) sensorsByRoom.set(s.room, [...(sensorsByRoom.get(s.room) ?? []), s]);
  // Rooms with only a radiator: its own reading (runs warm near the radiator, but better than nothing).
  for (const s of of('thermostat', 'current_temperature')) if (s.room && !sensorsByRoom.has(s.room)) sensorsByRoom.set(s.room, [s]);
  for (const [id, list] of sensorsByRoom) room(id).temperature = climate(list);
  const humidityByRoom = new Map<string, SeriesInfo[]>();
  for (const s of of('humidity', 'state')) if (s.room) humidityByRoom.set(s.room, [...(humidityByRoom.get(s.room) ?? []), s]);
  for (const [id, list] of humidityByRoom) room(id).humidity = climate(list);

  const durations = (list: SeriesInfo[], match: (v: string) => boolean) => {
    const events = store.events(
      list.map((s) => s.id),
      from,
      to,
    );
    return list.map((s) => {
      const t = timeIn(
        events.filter((e) => e.series === s.id),
        from,
        to,
        match,
      );
      return { entityId: s.entityId, room: s.room, hours: hours(t.seconds), times: t.entries };
    });
  };

  const vacuum = durations(of('vacuum', 'state'), (v) => v === 'cleaning');
  const outdoor = climate(of('weather', 'temperature'));

  return {
    from: new Date(from * 1000).toISOString(),
    to: new Date(to * 1000).toISOString(),
    days,
    rooms: [...rooms.values()],
    heating: durations(of('thermostat', 'hvac_action'), (v) => v === 'heating' || v === 'preheating'),
    lights: durations(of('light', 'state'), (v) => v === 'on'),
    music: durations(of('media_player', 'state'), (v) => v === 'playing'),
    vacuum: vacuum.length ? { runs: vacuum.reduce((n, v) => n + v.times, 0), hours: round1(vacuum.reduce((n, v) => n + v.hours, 0)) } : null,
    outdoor,
  };
}
