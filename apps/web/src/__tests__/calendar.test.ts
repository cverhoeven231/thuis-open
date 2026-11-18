import type { CalendarEvent } from '@thuis/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLangStore } from '../i18n';
import { allDayBars, calendarColors, dayKey, eventsOn, eventTime, eventTimeParts, hourRange, isoWeek, stillToCome, timedBlocks, weekDays, weekStart } from '../features/calendar/model';

const timed = (start: string, end: string, summary = 'x'): CalendarEvent => ({ calendar: 'calendar.a', start, end, allDay: false, summary, location: null });
const allDay = (start: string, end: string, summary = 'x'): CalendarEvent => ({ calendar: 'calendar.b', start, end, allDay: true, summary, location: null });
// Local wall-clock times (the tests run in the machine's zone).
const local = (d: string, t: string) => new Date(`${d}T${t}:00`).toISOString();

describe('calendar days', () => {
  beforeEach(() => useLangStore.setState({ pref: 'nl' }));

  it('puts all-day events on each of their days, end exclusive', () => {
    const weekend = allDay('2026-10-16', '2026-10-19', 'Weekendje weg');
    expect(eventsOn([weekend], '2026-10-15')).toEqual([]);
    expect(eventsOn([weekend], '2026-10-16')).toHaveLength(1);
    expect(eventsOn([weekend], '2026-10-18')).toHaveLength(1);
    expect(eventsOn([weekend], '2026-10-19')).toEqual([]);
    expect(eventTime(weekend, '2026-10-17')).toBe('Hele dag (2 van 3)');
    expect(eventTime(allDay('2026-10-18', '2026-10-19'), '2026-10-18')).toBe('Hele dag');
    useLangStore.setState({ pref: 'en' });
    expect(eventTime(weekend, '2026-10-17')).toBe('All day (2 of 3)');
    expect(eventTimeParts(weekend, '2026-10-17')).toEqual({ main: 'All day', rest: ' (2 of 3)' });
  });

  it('shows timed events on every day they touch', () => {
    const night = timed(local('2026-10-17', '22:00'), local('2026-10-18', '01:00'));
    expect(eventsOn([night], '2026-10-17')).toHaveLength(1);
    expect(eventsOn([night], '2026-10-18')).toHaveLength(1);
    expect(eventTime(night, '2026-10-17')).toBe('vanaf 22:00');
    expect(eventTime(night, '2026-10-18')).toBe('tot 01:00');
    expect(eventTime(timed(local('2026-10-12', '09:30'), local('2026-10-12', '09:45')), '2026-10-12')).toBe('09:30–09:45');
    expect(eventTimeParts(timed(local('2026-10-12', '09:30'), local('2026-10-12', '09:45')), '2026-10-12')).toEqual({ main: '09:30', rest: '–09:45' });
    useLangStore.setState({ pref: 'en' });
    expect(eventTime(night, '2026-10-17')).toBe('from 22:00');
    expect(eventTime(night, '2026-10-18')).toBe('until 01:00');
    // An event ending exactly at midnight doesn't spill into the next day.
    expect(eventsOn([timed(local('2026-10-12', '23:00'), local('2026-10-13', '00:00'))], '2026-10-13')).toEqual([]);
  });

  it('drops what has ended today, keeps all-day and what is still to come', () => {
    const now = new Date(`2026-10-12T12:00:00`);
    const events = [timed(local('2026-10-12', '09:30'), local('2026-10-12', '09:45'), 'voorbij'), timed(local('2026-10-12', '14:00'), local('2026-10-12', '15:00'), 'straks'), allDay('2026-10-12', '2026-10-13', 'vrij')];
    expect(stillToCome(events, now).map((e) => e.summary)).toEqual(['straks', 'vrij']);
    expect(dayKey(now)).toBe('2026-10-12');
  });

  it('colours calendars by their own colour, else by position', () => {
    const colors = calendarColors([
      { entityId: 'calendar.a', name: 'A', color: null },
      { entityId: 'calendar.b', name: 'B', color: '#eb6834' },
    ]);
    expect(colors.get('calendar.a')).toBe('var(--viz-1)');
    expect(colors.get('calendar.b')).toBe('#eb6834');
  });
});

describe('the big agenda week', () => {
  it('starts weeks on Monday and numbers them as in the Netherlands', () => {
    expect(weekStart('2026-10-11')).toBe('2026-10-05'); // a Sunday
    expect(weekStart('2026-10-12')).toBe('2026-10-12');
    expect(weekDays('2026-10-12').at(-1)).toBe('2026-10-18');
    expect(isoWeek('2026-10-12')).toBe(42);
    expect(isoWeek('2027-01-01')).toBe(53);
  });

  it('lays all-day events across their days in as few rows as fit, cut at the week', () => {
    const bars = allDayBars(
      [
        allDay('2026-10-09', '2026-10-14', 'van vorige week'),
        allDay('2026-10-14', '2026-10-15', 'woensdag'),
        allDay('2026-10-16', '2026-10-19', 'weekend'),
        allDay('2026-10-13', '2026-10-17', 'di-vr'),
        timed(local('2026-10-15', '09:00'), local('2026-10-15', '10:00'), 'gewoon'),
        timed(local('2026-10-14', '12:00'), local('2026-10-16', '12:00'), 'congres'),
      ],
      '2026-10-12',
    );
    const by = (s: string) => bars.find((b) => b.event.summary === s)!;
    expect(bars.map((b) => b.event.summary)).not.toContain('gewoon');
    expect(by('van vorige week')).toMatchObject({ from: 0, to: 2, lane: 0 });
    expect(by('di-vr')).toMatchObject({ from: 1, to: 5, lane: 1 });
    // Timed events of a day or longer go in the strip too, on the days they touch; longer bars first.
    expect(by('congres')).toMatchObject({ from: 2, to: 5, lane: 0 });
    expect(by('woensdag')).toMatchObject({ from: 2, to: 3, lane: 2 });
    expect(by('weekend')).toMatchObject({ from: 4, to: 7, lane: 2 });
  });

  it('puts overlapping events side by side and the rest full width', () => {
    const blocks = timedBlocks(
      [
        timed(local('2026-10-12', '09:00'), local('2026-10-12', '10:00'), 'a'),
        timed(local('2026-10-12', '09:30'), local('2026-10-12', '11:00'), 'b'),
        timed(local('2026-10-12', '10:00'), local('2026-10-12', '10:30'), 'c'),
        timed(local('2026-10-12', '14:00'), local('2026-10-12', '15:00'), 'd'),
        timed(local('2026-10-12', '23:00'), local('2026-10-13', '01:00'), 'nacht'),
      ],
      '2026-10-12',
    );
    const by = (s: string) => blocks.find((b) => b.event.summary === s)!;
    expect(by('a')).toMatchObject({ start: 540, end: 600, col: 0, cols: 2 });
    expect(by('b')).toMatchObject({ col: 1, cols: 2 });
    expect(by('c')).toMatchObject({ col: 0, cols: 2 }); // a has ended, its column is free again
    expect(by('d')).toMatchObject({ col: 0, cols: 1 });
    expect(by('nacht')).toMatchObject({ start: 23 * 60, end: 24 * 60 });
    expect(hourRange(blocks)).toEqual([8, 24]);
    expect(hourRange([])).toEqual([8, 20]);
  });
});
