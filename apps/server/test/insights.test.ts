import { EventEmitter } from 'node:events';
import path from 'node:path';
import type { HassEntity, Mapping, MappedEntity } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import type { HomeService } from '../src/home';
import { seedDemoHistory } from '../src/history/demoSeed';
import { buildInsights } from '../src/history/insights';
import { HEARTBEAT, HistoryRecorder } from '../src/history/recorder';
import { openHistoryStore } from '../src/history/store';
import { checkTimeZone, stepIndex, Zone } from '../src/history/zone';
import { silentLogger } from '../src/logger';
import { tempDir } from './helpers';

const AMS = new Zone('Europe/Amsterdam');
const at = (iso: string) => Date.parse(iso) / 1000;

describe('zone', () => {
  it('finds local days, weeks and months, also across daylight saving time', () => {
    // 29 March 2026: clocks go from 02:00 to 03:00 in Amsterdam, so the day has 23 hours.
    const day = AMS.startOf('day', at('2026-03-29T12:00:00Z'));
    expect(day).toBe(at('2026-03-28T23:00:00Z'));
    expect(AMS.next('day', day) - day).toBe(23 * 3600);
    // 25 October 2026: back to winter time, 25 hours.
    const autumn = AMS.startOf('day', at('2026-10-25T12:00:00Z'));
    expect(AMS.next('day', autumn) - autumn).toBe(25 * 3600);
    // Weeks start on Monday at local midnight; months on the 1st.
    expect(AMS.startOf('week', at('2026-10-11T10:00:00Z'))).toBe(at('2026-10-04T22:00:00Z'));
    expect(AMS.startOf('month', at('2026-11-15T10:00:00Z'))).toBe(at('2026-10-31T23:00:00Z'));
    expect(AMS.parts(at('2026-10-11T10:00:00Z'))).toMatchObject({ hour: 12, weekday: 6 });
  });

  it('lists the edges covering a period and finds the step of a moment', () => {
    const edges = AMS.edges('day', at('2026-10-04T22:00:00Z'), at('2026-10-11T22:00:00Z'));
    expect(edges).toHaveLength(8);
    expect(stepIndex(edges, at('2026-10-06T08:00:00Z'))).toBe(1);
    expect(stepIndex(edges, at('2026-10-20T08:00:00Z'))).toBe(-1);
    expect(() => AMS.edges('hour', 0, 10_000 * 3600)).toThrow(RangeError);
  });

  it('accepts only real time zone names', () => {
    expect(checkTimeZone('Europe/Amsterdam')).toBe('Europe/Amsterdam');
    expect(checkTimeZone('Mars/Olympus')).toBeNull();
    expect(checkTimeZone(undefined)).toBeNull();
  });
});

const mapped: MappedEntity[] = [
  { entityId: 'light.living_room_dining_table', role: 'light', room: 'living' },
  { entityId: 'sensor.living_room_sensor_temperature', role: 'temperature', room: 'living' },
  { entityId: 'climate.office_radiator', role: 'thermostat', room: 'office' },
];
const mapping: Mapping = { version: 1, entities: mapped, vacuumRooms: [], updatedAt: '2026-10-01T00:00:00.000Z' };

class FakeHome extends EventEmitter {
  readonly states = new Map<string, HassEntity>();
  currentMapping() {
    return mapping;
  }
  currentState(entityId: string) {
    return this.states.get(entityId) ?? null;
  }
}

const entity = (entity_id: string, state: string, attributes: Record<string, unknown>, ts: number): HassEntity =>
  ({ entity_id, state, attributes, last_changed: new Date(ts * 1000).toISOString(), last_updated: new Date(ts * 1000).toISOString(), context: { id: 'x' } }) as unknown as HassEntity;

async function setup(nowIso: string) {
  const { dir } = await tempDir();
  const store = await openHistoryStore(path.join(dir, 'history.sqlite'));
  let now = Date.parse(nowIso);
  const home = new FakeHome();
  const recorder = new HistoryRecorder(store, home as unknown as HomeService, silentLogger, () => now);
  const record = (e: HassEntity) => {
    recorder.record(e.entity_id, e);
    recorder.flush();
  };
  return { store, recorder, home, record, setNow: (iso: string) => (now = Date.parse(iso)) };
}

const query = (from: string, to: string, now: string) => ({
  from: at(from),
  to: at(to),
  bucket: 'day' as const,
  resolution: 'hour' as const,
  zone: AMS,
  now: at(now),
  simulated: false,
});
const label = () => ({ name: null, unit: null });

describe('insights', () => {
  it('adds up time on per local day and weekday-hour, and counts how often it started', async () => {
    const { store, record } = await setup('2026-10-08T12:00:00Z');
    // Monday 5 Oct (local): on 19:00–21:30; Tuesday 6 Oct: on 20:00–21:00, briefly unreachable after.
    record(entity('light.living_room_dining_table', 'on', {}, at('2026-10-05T17:00:00Z')));
    record(entity('light.living_room_dining_table', 'off', {}, at('2026-10-05T19:30:00Z')));
    record(entity('light.living_room_dining_table', 'on', {}, at('2026-10-06T18:00:00Z')));
    record(entity('light.living_room_dining_table', 'off', {}, at('2026-10-06T19:00:00Z')));
    record(entity('light.living_room_dining_table', 'unavailable', {}, at('2026-10-06T19:30:00Z')));
    record(entity('light.living_room_dining_table', 'off', {}, at('2026-10-06T20:00:00Z')));
    const result = buildInsights(store, query('2026-10-04T22:00:00Z', '2026-10-11T22:00:00Z', '2026-10-08T12:00:00Z'), label);
    const light = result.activity.find((a) => a.entityId === 'light.living_room_dining_table')!;
    expect(light.hours.slice(0, 3)).toEqual([2.5, 1, 0]);
    expect(light.starts.slice(0, 3)).toEqual([1, 1, 0]);
    expect(light).toMatchObject({ kind: 'light', room: 'living', totalHours: 3.5, totalStarts: 2, offlineHours: 0.5 });
    // Monday 19:00–20:00 local is cell 19, fully on; Tuesday 20:00 is cell 24 + 20.
    expect(light.week[19]).toBe(1);
    expect(light.week[21]).toBe(0.5);
    expect(light.week[44]).toBe(1);
    // The period so far covers each Monday hour once.
    expect(result.weekHours[19]).toBe(1);
    expect(result.weekHours[24 * 5]).toBe(0);
  });

  it('gives numbers per point, including the hour still running', async () => {
    const { store, record, recorder, setNow } = await setup('2026-10-08T09:00:00Z');
    record(entity('sensor.living_room_sensor_temperature', '19', {}, at('2026-10-08T06:00:00Z')));
    record(entity('sensor.living_room_sensor_temperature', '21', {}, at('2026-10-08T07:00:00Z')));
    recorder.rollup();
    setNow('2026-10-08T09:30:00Z');
    record(entity('sensor.living_room_sensor_temperature', '22', {}, at('2026-10-08T09:15:00Z')));
    const result = buildInsights(store, query('2026-10-07T22:00:00Z', '2026-10-08T22:00:00Z', '2026-10-08T09:30:00Z'), label);
    const temp = result.numbers.find((n) => n.entityId === 'sensor.living_room_sensor_temperature')!;
    // Local 08:00 = 06:00Z, 09:00 = 07:00Z; the running hour 11:00 local is 21 for 15 min, then 22 for 15 min.
    expect(temp.mean[8]).toBe(19);
    expect(temp.mean[9]).toBe(21);
    expect(temp.mean[11]).toBe(21.5);
    expect(temp.max[11]).toBe(22);
    expect(temp.mean[12]).toBeNull();
    expect(temp.byHour[8]).toBe(19);
  });

  it('only counts the period asked for, up to now', async () => {
    const { store, record } = await setup('2026-10-08T12:00:00Z');
    record(entity('light.living_room_dining_table', 'on', {}, at('2026-10-05T10:00:00Z')));
    // Monday from 12:00 local, but only until 14:00 local asked (to the same moment last week, say).
    const result = buildInsights(store, { ...query('2026-10-04T22:00:00Z', '2026-10-05T12:00:00Z', '2026-10-08T12:00:00Z') }, label);
    expect(result.activity[0]!.totalHours).toBe(2);
  });
});

describe('sync', () => {
  it('takes in devices that never changed since Thuis started, and nothing twice', async () => {
    const { store, recorder, home } = await setup('2026-10-08T12:00:00Z');
    // Home Assistant's first states came before the mapping was loaded: nothing recorded yet.
    home.states.set('sensor.living_room_sensor_temperature', entity('sensor.living_room_sensor_temperature', '20.5', {}, at('2026-10-07T23:00:00Z')));
    home.states.set('light.living_room_dining_table', entity('light.living_room_dining_table', 'on', { brightness: 120 }, at('2026-10-08T11:00:00Z')));
    recorder.sync();
    recorder.flush();
    expect(store.counts()).toMatchObject({ samples: 2, events: 1 });
    // The temperature last changed 13 hours ago: the next round confirms it once (the heartbeat), then nothing.
    recorder.sync();
    recorder.flush();
    recorder.sync();
    recorder.flush();
    expect(store.counts()).toMatchObject({ samples: 3, events: 1 });
  });
});

describe('heartbeat', () => {
  it('writes an unchanged number again after a few hours while the device still reports it', async () => {
    const { store, record, recorder, home, setNow } = await setup('2026-10-08T06:00:00Z');
    const reading = entity('sensor.living_room_sensor_temperature', '19.5', {}, at('2026-10-08T06:00:00Z'));
    home.states.set(reading.entity_id, reading);
    record(reading);
    setNow('2026-10-08T07:00:00Z');
    expect(recorder.heartbeat()).toBe(0);
    setNow(new Date((at('2026-10-08T06:00:00Z') + HEARTBEAT + 60) * 1000).toISOString());
    expect(recorder.heartbeat()).toBe(1);
    recorder.flush();
    expect(store.counts().samples).toBe(2);
    // Unreachable: nothing is written, so the hourly summary stops carrying the old value.
    home.states.set(reading.entity_id, entity('sensor.living_room_sensor_temperature', 'unavailable', {}, at('2026-10-08T09:00:00Z')));
    setNow('2026-10-08T14:00:00Z');
    expect(recorder.heartbeat()).toBe(0);
  });
});

describe('demo history', () => {
  it('makes up a past for the mapped devices, only before the given end', async () => {
    const { dir } = await tempDir();
    const store = await openHistoryStore(path.join(dir, 'history.sqlite'));
    const entities: MappedEntity[] = [
      ...mapped,
      { entityId: 'weather.forecast_home', role: 'weather', room: null },
      { entityId: 'media_player.living_room', role: 'media_player', room: 'living' },
      { entityId: 'vacuum.robot', role: 'vacuum', room: null },
      { entityId: 'sensor.office_radiator_battery', role: 'battery', room: 'office' },
    ];
    const from = at('2026-09-01T00:00:00Z');
    const to = at('2026-10-01T00:00:00Z');
    const written = seedDemoHistory(store, entities, from, to, AMS);
    expect(written.samples).toBeGreaterThan(1000);
    expect(store.latest()).toBeLessThan(to);
    store.rollup(from, to);
    const result = buildInsights(store, { ...query('2026-09-01T00:00:00Z', '2026-10-01T00:00:00Z', '2026-10-01T00:00:00Z'), simulated: true }, label);
    expect(result.activity.map((a) => a.kind).sort()).toEqual(['cleaning', 'heating', 'light', 'music']);
    expect(result.vacuum!.runs.length).toBeGreaterThan(5);
    expect(result.music.artists.length).toBeGreaterThan(0);
    expect(result.conditions.length).toBeGreaterThan(1);
    // Targets and batteries rarely change; the heartbeat keeps them in every hour.
    const battery = result.numbers.find((n) => n.entityId === 'sensor.office_radiator_battery')!;
    expect(battery.mean.filter((v) => v === null).length).toBeLessThan(12);
  });
});
