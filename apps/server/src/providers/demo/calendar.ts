/**
 * Simulated calendars for the demo: a work calendar (as an ICS link would
 * give), a family one and the kids' (as a CalDAV account would), with
 * made-up recurring events. `calendar.get_events` answers in Home Assistant's
 * shape: start/end as a date-time, or as a date for all-day events.
 */
import type { DemoWorld } from './world';

interface DemoCalendarDef {
  entityId: string;
  name: string;
  platform: string;
}

export const DEMO_CALENDARS: DemoCalendarDef[] = [
  { entityId: 'calendar.work', name: 'Work', platform: 'remote_calendar' },
  { entityId: 'calendar.family', name: 'Family', platform: 'caldav' },
  { entityId: 'calendar.kids', name: 'Kids', platform: 'caldav' },
];

interface RawEvent {
  start: string;
  end: string;
  summary: string;
  location?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const day = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
/** Local wall-clock time on a day, as an ISO string with its offset. */
function at(d: Date, hh: number, mm: number): string {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hh, mm);
  const offset = -t.getTimezoneOffset();
  const sign = offset >= 0 ? '+' : '-';
  return `${day(t)}T${pad(hh)}:${pad(mm)}:00${sign}${pad(Math.floor(Math.abs(offset) / 60))}:${pad(Math.abs(offset) % 60)}`;
}
const timed = (d: Date, from: [number, number], to: [number, number], summary: string, location?: string): RawEvent => ({
  start: at(d, ...from),
  end: at(d, ...to),
  summary,
  ...(location ? { location } : {}),
});

/** ISO week number, for things that happen every few weeks. */
function isoWeek(d: Date): number {
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
}

const allDay = (d: Date, days: number, summary: string): RawEvent => ({
  start: day(d),
  end: day(new Date(d.getFullYear(), d.getMonth(), d.getDate() + days)),
  summary,
});

function eventsOn(entityId: string, d: Date): RawEvent[] {
  const wd = (d.getDay() + 6) % 7; // 0 = Monday
  const out: RawEvent[] = [];
  if (entityId === 'calendar.work' && wd < 5) {
    out.push(timed(d, [9, 30], [9, 45], 'Stand-up', 'Video call'));
    // The office rule warms the office on these days.
    if (wd === 1 || wd === 3) out.push(allDay(d, 1, 'Working from home'));
    if (wd === 0) out.push(timed(d, [13, 0], [14, 0], 'Weekly planning'));
    if (wd === 2) out.push(timed(d, [14, 0], [15, 0], 'Sprint review', 'Room 3'));
    if (wd === 3) out.push(timed(d, [11, 0], [11, 30], 'One-on-one'));
  }
  if (entityId === 'calendar.family') {
    if (wd === 1 || wd === 3) out.push(timed(d, [19, 0], [20, 0], 'Gym', 'Sports centre'));
    if (wd === 4) out.push(timed(d, [19, 30], [22, 0], 'Dinner with friends'));
    if (wd === 5) out.push(timed(d, [9, 30], [10, 30], 'Farmers market'));
    if (d.getDate() === 18) out.push(allDay(d, 1, "Grandma's birthday"));
    // Every fourth weekend away: one all-day event from Friday to Sunday.
    if (wd === 4 && isoWeek(d) % 4 === 2) out.push(allDay(d, 3, 'Weekend away'));
  }
  if (entityId === 'calendar.kids') {
    if (wd === 0) out.push(timed(d, [16, 0], [16, 45], 'Piano lesson'));
    if (wd === 2) out.push(timed(d, [15, 30], [17, 0], 'Football practice', 'Sports park'));
    if (wd === 5) out.push(timed(d, [10, 0], [11, 0], 'Swimming lesson', 'Swimming pool'));
  }
  return out;
}

export class DemoCalendar {
  constructor(private readonly world: DemoWorld) {
    for (const c of DEMO_CALENDARS) {
      this.world.set(c.entityId, 'off', {
        friendly_name: c.name,
        message: null,
        all_day: false,
        attribution: 'Simulated calendar (demo)',
      });
    }
  }

  /** Like `calendar.get_events`: the events overlapping [start, end) per calendar. */
  events(entityIds: string[], data: Record<string, unknown>): Record<string, { events: RawEvent[] }> {
    const start = new Date(String(data.start_date_time ?? ''));
    const end = new Date(String(data.end_date_time ?? ''));
    const out: Record<string, { events: RawEvent[] }> = {};
    for (const id of entityIds) {
      if (!DEMO_CALENDARS.some((c) => c.entityId === id)) continue;
      const list: RawEvent[] = [];
      if (!Number.isNaN(start.getTime()) && !Number.isNaN(end.getTime())) {
        // From a few days back, so multi-day events that started earlier are included.
        for (
          let d = new Date(start.getFullYear(), start.getMonth(), start.getDate() - 3);
          d < end;
          d = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1)
        ) {
          for (const e of eventsOn(id, d)) {
            const s = Date.parse(e.start.length === 10 ? `${e.start}T00:00:00` : e.start);
            const f = Date.parse(e.end.length === 10 ? `${e.end}T00:00:00` : e.end);
            if (f > start.getTime() && s < end.getTime()) list.push(e);
          }
        }
      }
      out[id] = { events: list };
    }
    return out;
  }
}
