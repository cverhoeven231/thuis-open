import type { CalendarEvent, CalendarInfo } from '@thuis/shared';
import { currentLocale, t } from '../../i18n';

/*
 * Calendar events per day, in local time. All-day events run from their start
 * date up to (not including) their end date; timed events show on every day
 * they touch, with "from" / "until" when they cross midnight.
 */

const pad = (n: number) => String(n).padStart(2, '0');

/** Local date as YYYY-MM-DD. */
export const dayKey = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

export const dayStart = (key: string) => new Date(`${key}T00:00:00`);
export const addDays = (key: string, n: number) => {
  const d = dayStart(key);
  d.setDate(d.getDate() + n);
  return dayKey(d);
};

/** Start and (exclusive) end in milliseconds, in local time for all-day events. */
export function span(e: CalendarEvent): [number, number] {
  if (e.allDay) return [dayStart(e.start).getTime(), dayStart(e.end).getTime()];
  return [Date.parse(e.start), Date.parse(e.end)];
}

/** The events that touch a day, all-day ones first, then by start. */
export function eventsOn(events: CalendarEvent[], key: string): CalendarEvent[] {
  const from = dayStart(key).getTime();
  const to = dayStart(addDays(key, 1)).getTime();
  return events.filter((e) => {
    const [s, f] = span(e);
    // A zero-length event still belongs to the day it's on.
    return s < to && (f > from || (f === s && s >= from));
  });
}

const time = (ms: number) => {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * An event's time on a day, in two parts: what to show when there's little
 * room, and the rest. "09:30" + "–09:45", "All day" + " (2 of 3)",
 * "from 22:00", "until 01:00", "All day".
 */
export function eventTimeParts(e: CalendarEvent, key: string): { main: string; rest: string } {
  const [s, f] = span(e);
  const from = dayStart(key).getTime();
  const to = dayStart(addDays(key, 1)).getTime();
  const whole = { main: t('calendar.allDay'), rest: '' };
  if (e.allDay) {
    const days = Math.round((f - s) / 86_400_000);
    if (days <= 1) return whole;
    return { ...whole, rest: ` ${t('calendar.dayOf', { day: Math.round((from - s) / 86_400_000) + 1, days })}` };
  }
  const startsToday = s >= from;
  const endsToday = f <= to;
  if (startsToday && endsToday) return { main: time(s), rest: s === f ? '' : `–${time(f)}` };
  if (startsToday) return { main: t('calendar.from', { time: time(s) }), rest: '' };
  if (endsToday) return { main: t('calendar.until', { time: time(f) }), rest: '' };
  return whole;
}

/** "09:30–09:45", "All day", "from 22:00", "until 01:00", "All day (2 of 3)". */
export function eventTime(e: CalendarEvent, key: string): string {
  const { main, rest } = eventTimeParts(e, key);
  return main + rest;
}

/** Light-theme slots of the categorical chart palette, in order; also the choices in the mapping. */
export const CALENDAR_SWATCHES = ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#6250d6', '#008300', '#e34948'];

/** Each calendar's colour: its own, or the palette slot of its position (fixed per mapping, not per day). */
export function calendarColors(calendars: CalendarInfo[]): Map<string, string> {
  return new Map(calendars.map((c, i) => [c.entityId, c.color ?? `var(--viz-${(i % 8) + 1})`]));
}

/** Timed events that have already ended today drop off "Today". */
export function stillToCome(events: CalendarEvent[], now: Date): CalendarEvent[] {
  return events.filter((e) => e.allDay || span(e)[1] > now.getTime());
}

/** The Monday of the week a day is in. */
export function weekStart(key: string): string {
  return addDays(key, -((dayStart(key).getDay() + 6) % 7));
}

/** The seven days from a Monday. */
export const weekDays = (monday: string) => Array.from({ length: 7 }, (_, i) => addDays(monday, i));

/** ISO week number (Monday-first weeks, as most European calendars number them). */
export function isoWeek(key: string): number {
  const d = dayStart(key);
  const t = new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
  t.setUTCDate(t.getUTCDate() + 4 - (t.getUTCDay() || 7));
  return Math.ceil(((t.getTime() - Date.UTC(t.getUTCFullYear(), 0, 1)) / 86_400_000 + 1) / 7);
}

const DAY_MS = 86_400_000;

/** All-day events, and timed ones of a day or longer, go in the strip above the hours. */
export const inAllDayStrip = (e: CalendarEvent) => e.allDay || span(e)[1] - span(e)[0] >= DAY_MS;

export interface AllDayBar {
  event: CalendarEvent;
  /** First and (exclusive) last column, 0 = Monday. */
  from: number;
  to: number;
  /** Row in the strip, 0 = top. */
  lane: number;
}

/**
 * The all-day strip of a week: each event one bar across its days (cut at
 * the week's edges), stacked in as few rows as fit. Longer bars go first so
 * they stay on top.
 */
export function allDayBars(events: CalendarEvent[], monday: string): AllDayBar[] {
  const days = weekDays(monday);
  const edges = [...days, addDays(monday, 7)].map((k) => dayStart(k).getTime());
  const column = (ms: number) => {
    let i = 0;
    while (i < 7 && edges[i + 1]! <= ms) i++;
    return i;
  };
  const bars = events
    .filter(inAllDayStrip)
    .map((event) => {
      const [s, f] = span(event);
      return { event, s, f };
    })
    .filter(({ s, f }) => s < edges[7]! && f > edges[0]!)
    .map(({ event, s, f }) => ({ event, from: s <= edges[0]! ? 0 : column(s), to: f >= edges[7]! ? 7 : column(f - 1) + 1 }))
    .sort((a, b) => a.from - b.from || b.to - b.from - (a.to - a.from) || a.event.summary.localeCompare(b.event.summary, currentLocale()));
  const laneEnds: number[] = [];
  return bars.map((bar) => {
    let lane = laneEnds.findIndex((end) => end <= bar.from);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = bar.to;
    return { ...bar, lane };
  });
}

/** Shorter events are drawn this long (minutes), so their title stays readable. */
export const MIN_BLOCK_MINUTES = 24;

export interface TimedBlock {
  event: CalendarEvent;
  /** Start and end within the day, in minutes after midnight (cut at the day's edges). */
  start: number;
  end: number;
  /** Side-by-side position among the events it overlaps: column `col` of `cols`. */
  col: number;
  cols: number;
}

/**
 * The timed events of one day for the hour grid. Events that overlap share
 * the width: a group of overlapping events is split into as many columns as
 * it needs at its busiest, each event in the first column free at its start.
 */
export function timedBlocks(events: CalendarEvent[], key: string): TimedBlock[] {
  const from = dayStart(key).getTime();
  const to = dayStart(addDays(key, 1)).getTime();
  const items = eventsOn(events, key)
    .filter((e) => !inAllDayStrip(e))
    .map((event) => {
      const [s, f] = span(event);
      return { event, start: (Math.max(s, from) - from) / 60_000, end: (Math.min(f, to) - from) / 60_000 };
    })
    .sort((a, b) => a.start - b.start || b.end - a.end);

  const out: TimedBlock[] = [];
  let group: TimedBlock[] = [];
  let colEnds: number[] = [];
  let groupEnd = -1;
  const close = () => {
    for (const b of group) b.cols = colEnds.length;
    group = [];
    colEnds = [];
  };
  for (const item of items) {
    // Very short events are drawn taller; they overlap whatever that height reaches.
    const end = Math.max(item.end, item.start + MIN_BLOCK_MINUTES);
    if (item.start >= groupEnd) close();
    let col = colEnds.findIndex((e) => e <= item.start);
    if (col === -1) col = colEnds.length;
    colEnds[col] = end;
    groupEnd = Math.max(groupEnd, end);
    const block = { ...item, col, cols: 1 };
    group.push(block);
    out.push(block);
  }
  close();
  return out;
}

/** The hours the grid shows: 8:00–20:00, widened to whatever is planned earlier or later. */
export function hourRange(blocks: TimedBlock[]): [number, number] {
  let first = 8;
  let last = 20;
  for (const b of blocks) {
    first = Math.min(first, Math.floor(b.start / 60));
    last = Math.max(last, Math.ceil(b.end / 60));
  }
  return [Math.max(0, first), Math.min(24, last)];
}
