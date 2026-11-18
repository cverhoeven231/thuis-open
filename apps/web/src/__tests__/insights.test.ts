import type { HistoryInsights, InsightActivity, InsightNumber } from '@thuis/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLangStore } from '../i18n';
import { byRoom, change, formatChange, hoursText, linearFit, observations, roomTemperatures, toCsv, weekPattern } from '../features/insights/analysis';
import { axisTicks, canShift, isoWeek, periodAt, periodTitle, previousRange, shiftPeriod } from '../features/insights/period';

// Sunday 11 October 2026, 14:30 local time.
const NOW = new Date(2026, 9, 11, 14, 30);

beforeEach(() => useLangStore.setState({ pref: 'nl' }));

describe('periods', () => {
  it('uses calendar periods in local time, with steps that suit them', () => {
    const week = periodAt('week', NOW, null, NOW);
    expect(week.from).toEqual(new Date(2026, 9, 5));
    expect(week.to).toEqual(new Date(2026, 9, 12));
    expect(week).toMatchObject({ bucket: 'day', resolution: 'hour', current: true });
    expect(periodAt('month', NOW, null, NOW)).toMatchObject({ from: new Date(2026, 9, 1), to: new Date(2026, 10, 1), bucket: 'day' });
    expect(periodAt('year', NOW, null, NOW)).toMatchObject({ from: new Date(2026, 0, 1), bucket: 'month', resolution: 'week' });
    // Everything since the first recording: days while that's short, months later.
    expect(periodAt('all', NOW, new Date(2026, 8, 20), NOW)).toMatchObject({ from: new Date(2026, 8, 20), bucket: 'day' });
    expect(periodAt('all', NOW, new Date(2025, 2, 3), NOW)).toMatchObject({ from: new Date(2025, 2, 1), bucket: 'month' });
  });

  it('steps back and forth, but not into the future or before the first recording', () => {
    const week = periodAt('week', NOW, null, NOW);
    const before = shiftPeriod(week, -1, null, NOW);
    expect(before.from).toEqual(new Date(2026, 8, 28));
    expect(before.current).toBe(false);
    expect(canShift(week, 1, null, NOW)).toBe(false);
    expect(canShift(before, 1, null, NOW)).toBe(true);
    expect(canShift(before, -1, new Date(2026, 8, 30), NOW)).toBe(false);
    expect(periodTitle(week, NOW)).toBe('Deze week');
    expect(periodTitle(before, NOW)).toBe('Vorige week');
    expect(periodTitle(shiftPeriod(before, -1, null, NOW), NOW)).toBe(`Week ${isoWeek(new Date(2026, 8, 21))}`);
    expect(periodTitle(periodAt('day', NOW, null, NOW), NOW)).toBe('Vandaag');
    useLangStore.setState({ pref: 'en' });
    expect(periodTitle(before, NOW)).toBe('Last week');
    expect(periodTitle(periodAt('month', NOW, null, NOW), NOW)).toBe('October 2026');
  });

  it('compares a running period with the same stretch of the one before', () => {
    const day = periodAt('day', NOW, null, NOW);
    expect(previousRange(day, NOW)).toEqual({ from: new Date(2026, 9, 10), to: new Date(2026, 9, 10, 14, 30) });
    const lastMonth = shiftPeriod(periodAt('month', NOW, null, NOW), -1, null, NOW);
    expect(previousRange(lastMonth, NOW)).toEqual({ from: new Date(2026, 7, 1), to: new Date(2026, 8, 1) });
    expect(previousRange(periodAt('all', NOW, null, NOW), NOW)).toBeNull();
  });

  it('labels the x-axis', () => {
    const day = periodAt('day', NOW, null, NOW);
    const edges = Array.from({ length: 25 }, (_, h) => new Date(2026, 9, 11, h).getTime() / 1000);
    expect(axisTicks(day, edges).map((t) => t.label)).toEqual(['00:00', '06:00', '12:00', '18:00', '00:00']);
    expect(isoWeek(new Date(2026, 9, 11))).toBe(41);
  });
});

const number = (over: Partial<InsightNumber>): InsightNumber => ({
  entityId: 'sensor.x',
  field: 'state',
  role: 'temperature',
  room: null,
  name: null,
  unit: '°C',
  mean: [],
  min: [],
  max: [],
  byHour: [],
  ...over,
});

const activity = (over: Partial<InsightActivity>): InsightActivity => ({
  entityId: 'light.x',
  field: 'state',
  role: 'light',
  room: null,
  name: null,
  unit: null,
  kind: 'light',
  hours: [],
  starts: [],
  totalHours: 0,
  totalStarts: 0,
  offlineHours: 0,
  week: new Array(168).fill(0),
  ...over,
});

describe('analysis', () => {
  it('takes a room sensor for a room, and the radiator’s own reading only where there is none', () => {
    const rooms = roomTemperatures([
      number({ entityId: 'climate.radiator_kantoor', role: 'thermostat', field: 'current_temperature', room: 'kantoor' }),
      number({ entityId: 'climate.radiator_woonkamer', role: 'thermostat', field: 'current_temperature', room: 'woonkamer' }),
      number({ entityId: 'sensor.woonkamer_temperature', room: 'woonkamer' }),
    ]);
    expect(rooms.map((r) => [r.room, r.source])).toEqual([
      ['woonkamer', 'sensor'],
      ['kantoor', 'thermostat'],
    ]);
  });

  it('fits a trend line and says how much it explains', () => {
    const fit = linearFit([0, 5, 10, 15].map((x) => ({ x, y: 10 - 0.5 * x })))!;
    expect(fit.slope).toBeCloseTo(-0.5);
    expect(fit.intercept).toBeCloseTo(10);
    expect(fit.r2).toBeCloseTo(1);
    expect(linearFit([{ x: 1, y: 1 }])).toBeNull();
    expect(linearFit([1, 1, 1, 1].map((x, y) => ({ x, y })))).toBeNull();
  });

  it('adds up devices per room and per weekday-hour', () => {
    const week = new Array(168).fill(0);
    week[19] = 2;
    const list = [
      activity({ entityId: 'light.a', room: 'woonkamer', hours: [1, 2], totalHours: 3, week }),
      activity({ entityId: 'light.b', room: 'woonkamer', hours: [0.5, 0], totalHours: 0.5, week }),
      activity({ entityId: 'light.c', room: 'keuken', hours: [1, 1], totalHours: 2 }),
    ];
    expect(byRoom(list, 2).map((g) => [g.room, g.hours, g.total])).toEqual([
      ['woonkamer', [1.5, 2], 3.5],
      ['keuken', [1, 1], 2],
    ]);
    const weekHours = new Array(168).fill(2);
    expect(weekPattern(list, weekHours)[19]).toBe(2);
  });

  it('formats changes and durations', () => {
    expect(formatChange(change(110, 100)!, 'relative')).toBe('+10%');
    expect(formatChange(change(19.6, 20)!, 'absolute', '°')).toBe('−0,4°');
    expect(change(5, null)).toBeNull();
    expect(hoursText(0)).toBe('0 uur');
    expect(hoursText(0.5)).toBe('30 min');
    expect(hoursText(12.34)).toBe('12 uur');
    useLangStore.setState({ pref: 'en' });
    expect(formatChange(change(19.6, 20)!, 'absolute', '°')).toBe('−0.4°');
    expect(formatChange(change(20, 20)!, 'relative')).toBe('same');
    expect(hoursText(1)).toBe('1.0 hour');
    expect(hoursText(2.5)).toBe('2.5 hours');
  });

  it('makes observations only from what was recorded', () => {
    const base: HistoryInsights = {
      from: '',
      to: '',
      timeZone: 'Europe/Amsterdam',
      bucket: 'day',
      resolution: 'hour',
      buckets: [0, 86_400],
      points: [0, 86_400],
      numbers: [
        number({ entityId: 'sensor.a', room: 'woonkamer', mean: [20.4] }),
        number({ entityId: 'sensor.b', room: 'slaapkamer', mean: [17.2] }),
      ],
      activity: [],
      weekHours: new Array(168).fill(0),
      scenes: [],
      conditions: [],
      music: { artists: [], titles: [] },
      vacuum: null,
      since: null,
      simulated: false,
    };
    const notes = observations(base, null, periodAt('week', NOW, null, NOW));
    expect(notes).toHaveLength(1);
    expect(notes[0]!.text).toBe('Warmste kamer: woonkamer, gemiddeld 20,4°. Koelste: slaapkamer, 17,2°.');
    useLangStore.setState({ pref: 'en' });
    expect(observations(base, null, periodAt('week', NOW, null, NOW))[0]!.text).toBe(
      'Warmest room: woonkamer, 20.4° on average. Coolest: slaapkamer, 17.2°.',
    );
  });

  it('writes CSV the way spreadsheets in the language read it', () => {
    expect(toCsv([{ label: 'Dag' }, { label: 'Uren' }], [['ma; avond', 2.5], ['di', null]])).toBe('Dag;Uren\n"ma; avond";2,5\ndi;');
    useLangStore.setState({ pref: 'en' });
    expect(toCsv([{ label: 'Day' }, { label: 'Hours' }], [['Mon, evening', 2.5], ['Tue', null]])).toBe('Day,Hours\n"Mon, evening",2.5\nTue,');
  });
});
