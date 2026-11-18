import { EventEmitter } from 'node:events';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import type { HassEntity, Mapping } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import type { HomeService } from '../src/home';
import { HistoryRecorder } from '../src/history/recorder';
import { haBackupStatus, HistoryService } from '../src/history/service';
import { openHistoryStore } from '../src/history/store';
import { summarize, timeIn } from '../src/history/summary';
import { silentLogger } from '../src/logger';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import { tempDir } from './helpers';

const mapping: Mapping = {
  version: 1,
  entities: [
    { entityId: 'light.living_room_dining_table', role: 'light', room: 'living' },
    { entityId: 'sensor.living_room_sensor_temperature', role: 'temperature', room: 'living' },
    { entityId: 'climate.office_radiator', role: 'thermostat', room: 'office' },
  ],
  vacuumRooms: [],
  updatedAt: '2026-10-11T10:00:00.000Z',
};

class FakeHome extends EventEmitter {
  currentMapping() {
    return mapping;
  }
}

const T0 = Date.parse('2026-10-11T10:00:00Z');
const iso = (offsetSec: number) => new Date(T0 + offsetSec * 1000).toISOString();
const entity = (entity_id: string, state: string, attributes: Record<string, unknown>, at: number): HassEntity =>
  ({ entity_id, state, attributes, last_changed: iso(at), last_updated: iso(at), context: { id: 'x' } }) as unknown as HassEntity;

async function setup() {
  const { dir } = await tempDir();
  const store = await openHistoryStore(path.join(dir, 'history.sqlite'));
  // The recorder never stores a time later than now: the clock starts well after the test's states.
  let now = T0 + 10 * 3600 * 1000;
  const home = new FakeHome();
  const recorder = new HistoryRecorder(store, home as unknown as HomeService, silentLogger, () => now);
  return { dir, store, recorder, home, setNow: (sec: number) => (now = T0 + sec * 1000) };
}

describe('history recorder', () => {
  it('keeps state changes once and ignores what is not mapped', async () => {
    const { store, recorder } = await setup();
    recorder.record('light.living_room_dining_table', entity('light.living_room_dining_table', 'on', { brightness: 200 }, 0));
    recorder.record('light.living_room_dining_table', entity('light.living_room_dining_table', 'on', { brightness: 200 }, 5));
    recorder.record('light.living_room_dining_table', entity('light.living_room_dining_table', 'off', {}, 60));
    recorder.record('light.somewhere_else', entity('light.somewhere_else', 'on', {}, 70));
    recorder.flush();
    const series = store.allSeries();
    expect(series.map((s) => `${s.entityId}|${s.field}`).sort()).toEqual(['light.living_room_dining_table|brightness', 'light.living_room_dining_table|state']);
    const state = series.find((s) => s.field === 'state')!;
    expect(store.events([state.id], 0, Number.MAX_SAFE_INTEGER).map((e) => e.value)).toEqual(['on', 'off']);
  });

  it('writes at most the latest number per minute, and nothing when it did not change', async () => {
    const { store, recorder } = await setup();
    const t = (v: string, at: number) => recorder.record('sensor.living_room_sensor_temperature', entity('sensor.living_room_sensor_temperature', v, {}, at));
    t('19.5', 0);
    t('19.6', 10);
    t('19.7', 20);
    recorder.flush();
    t('19.7', 70);
    recorder.flush();
    t('unavailable', 130);
    recorder.flush();
    expect(store.counts().samples).toBe(1);
    expect(store.last(store.allSeries()[0]!)).toEqual({ ts: T0 / 1000 + 20, value: 19.7 });
  });

  it('does not write the same state again after a restart', async () => {
    const { dir, store, recorder, home } = await setup();
    recorder.record('light.living_room_dining_table', entity('light.living_room_dining_table', 'on', {}, 0));
    recorder.flush();
    store.close();
    const reopened = await openHistoryStore(path.join(dir, 'history.sqlite'));
    const again = new HistoryRecorder(reopened, home as unknown as HomeService, silentLogger, () => T0 + 600_000);
    again.record('light.living_room_dining_table', entity('light.living_room_dining_table', 'on', {}, 0));
    again.flush();
    expect(reopened.counts().events).toBe(1);
  });

  it('summarises hours with a time-weighted mean (a value counts until the next one)', async () => {
    const { store, recorder, setNow } = await setup();
    const t = (v: string, at: number) => {
      recorder.record('sensor.living_room_sensor_temperature', entity('sensor.living_room_sensor_temperature', v, {}, at));
      recorder.flush();
    };
    t('18', 0);
    t('20', 1800); // half the hour at 18, half at 20
    t('21', 3600 + 900);
    setNow(2 * 3600 + 600);
    recorder.rollup();
    const id = store.allSeries()[0]!.id;
    const [first, second] = store.hourly([id], 0, Number.MAX_SAFE_INTEGER);
    expect(first).toMatchObject({ hour: T0 / 1000, mean: 19, min: 18, max: 20, n: 2 });
    // The second hour starts at 20 (carried over) for 15 minutes, then 21.
    expect(second!.mean).toBeCloseTo(20.75, 5);
  });

  it('adds up how long radiators heated', async () => {
    const { store, recorder, setNow } = await setup();
    const r = (action: string, at: number) =>
      recorder.record('climate.office_radiator', entity('climate.office_radiator', 'heat', { hvac_action: action, current_temperature: 19, temperature: 21 }, at));
    r('idle', 0);
    r('heating', 600);
    r('idle', 600 + 2 * 3600);
    r('heating', 600 + 3 * 3600);
    recorder.flush();
    setNow(600 + 4 * 3600);
    const summary = summarize(store, 1, (T0 + (600 + 4 * 3600) * 1000) / 1000);
    expect(summary.heating).toEqual([{ entityId: 'climate.office_radiator', room: 'office', hours: 3, times: 2 }]);
  });

  it('counts time in state within a window', () => {
    const events = [
      { series: 1, ts: 0, value: 'on' },
      { series: 1, ts: 100, value: 'off' },
      { series: 1, ts: 200, value: 'on' },
    ];
    expect(timeIn(events, 50, 300, (v) => v === 'on')).toEqual({ seconds: 150, entries: 1 });
  });
});

describe('history service', () => {
  it('reads Home Assistant’s backup sensors', () => {
    const states = new Map([
      ['sensor.backup_last_successful_automatic_backup', { state: 'unknown' }],
      ['sensor.backup_next_scheduled_automatic_backup', { state: 'unknown' }],
      ['sensor.backup_backup_manager_state', { state: 'idle' }],
    ]);
    expect(haBackupStatus(states)).toEqual({
      available: true,
      scheduled: false,
      lastSuccessful: null,
      lastAttempted: null,
      next: null,
      state: 'idle',
    });
    states.set('sensor.backup_next_scheduled_automatic_backup', { state: '2026-10-12T02:45:00+00:00' });
    expect(haBackupStatus(states).scheduled).toBe(true);
    expect(haBackupStatus(new Map()).available).toBe(false);
  });

  it('exports everything as gzipped NDJSON', async () => {
    const { dir } = await tempDir();
    const home = new FakeHome();
    const service = await HistoryService.open(path.join(dir, 'h.sqlite'), new DemoProvider({ tickMs: 0 }), home as unknown as HomeService, silentLogger);
    home.emit('state', 'light.living_room_dining_table', entity('light.living_room_dining_table', 'on', {}, 0));
    service.close(); // flushes
    const reopened = await HistoryService.open(path.join(dir, 'h.sqlite'), new DemoProvider({ tickMs: 0 }), home as unknown as HomeService, silentLogger);
    const chunks: Buffer[] = [];
    for await (const chunk of reopened.export()!) chunks.push(chunk as Buffer);
    const lines = gunzipSync(Buffer.concat(chunks)).toString().trim().split('\n').map((l) => JSON.parse(l));
    expect(lines[0]).toMatchObject({ type: 'thuis-history', version: 1 });
    expect(lines.some((l) => l.type === 'event' && l.value === 'on')).toBe(true);
    expect(reopened.status()).toMatchObject({ enabled: true, events: 1 });
    reopened.close();
  });
});
