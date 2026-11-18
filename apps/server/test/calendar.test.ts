import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { CalendarEvents } from '@thuis/shared';
import { buildApp } from '../src/app';
import { toEvent } from '../src/calendar/service';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import { tempDir, testConfig } from './helpers';

describe('calendar events', () => {
  let app: FastifyInstance;
  let cleanup: () => Promise<void>;
  let cookie: string;

  beforeAll(async () => {
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    app = await buildApp({ config: testConfig(tmp.dir), provider: new DemoProvider({ tickMs: 0, commandDelayMs: [0, 0] }), logger: false });
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { passcode: '246810' } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
  });
  afterAll(async () => {
    await app.close();
    await cleanup();
  });

  const get = (q: string) => app.inject({ url: `/api/calendar/events?${q}`, headers: { cookie } });

  it('reads the mapped calendars for a period, sorted, with names', async () => {
    // Monday 12 – Monday 19 October 2026.
    const res = await get('from=2026-10-12T00:00:00%2B02:00&to=2026-10-19T00:00:00%2B02:00');
    expect(res.statusCode).toBe(200);
    const data = res.json<CalendarEvents>();
    expect(data.simulated).toBe(true);
    expect(data.calendars.map((c) => c.name)).toEqual(['Family', 'Kids', 'Work']);
    expect(data.errors).toEqual([]);
    const standups = data.events.filter((e) => e.summary === 'Stand-up');
    expect(standups).toHaveLength(5);
    expect(standups[0]).toMatchObject({ calendar: 'calendar.work', allDay: false, location: 'Video call' });
    // Sorted by start.
    const starts = data.events.filter((e) => !e.allDay).map((e) => Date.parse(e.start));
    expect([...starts].sort((a, b) => a - b)).toEqual(starts);
    // The 18th is a birthday, all day.
    expect(data.events.find((e) => e.summary === "Grandma's birthday")).toMatchObject({ allDay: true, start: '2026-10-18', end: '2026-10-19' });
    // Working from home on Tuesdays and Thursdays (what the office rule looks for).
    expect(data.events.filter((e) => e.summary === 'Working from home')).toHaveLength(2);
  });

  it('asks for a sensible period, and only signed in', async () => {
    expect((await get('from=nope&to=2026-10-19T00:00:00Z')).statusCode).toBe(400);
    expect((await get('from=2026-10-19T00:00:00Z&to=2026-10-12T00:00:00Z')).statusCode).toBe(400);
    expect((await get('from=2026-01-01T00:00:00Z&to=2026-06-01T00:00:00Z')).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/calendar/events?from=2026-10-12T00:00:00Z&to=2026-10-13T00:00:00Z' })).statusCode).toBe(401);
  });

  it('reads Home Assistant events defensively', () => {
    expect(toEvent('calendar.a', { start: '2026-10-12', end: '2026-10-13', summary: ' Day off ' })).toEqual({
      calendar: 'calendar.a',
      start: '2026-10-12',
      end: '2026-10-13',
      allDay: true,
      summary: 'Day off',
      location: null,
    });
    expect(toEvent('calendar.a', { start: '2026-10-12T09:00:00+02:00', end: '2026-10-12T10:00:00+02:00' })?.summary).toBe('Event');
    expect(toEvent('calendar.a', { start: 'gisteren', end: 'x' })).toBeNull();
    expect(toEvent('calendar.a', null)).toBeNull();
  });
});
