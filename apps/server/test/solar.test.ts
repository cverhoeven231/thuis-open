import path from 'node:path';
import type { HassEntity, Mapping } from '@thuis/shared';
import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { HistoryRecorder } from '../src/history/recorder';
import { solarProduction } from '../src/history/solar';
import { openHistoryStore } from '../src/history/store';
import { Zone } from '../src/history/zone';
import type { HomeService } from '../src/home';
import { silentLogger } from '../src/logger';
import { discover } from '../src/mapping/discovery';
import { demoSolar } from '../src/providers/demo/solar';
import type { DeviceRegistryEntry, EntityRegistryEntry } from '../src/providers/types';
import { tempDir } from './helpers';

const ID = 'sensor.envoy_lifetime';
const mapping: Mapping = { version: 1, entities: [{ entityId: ID, role: 'solar_energy', room: null }], updatedAt: '2026-06-01T00:00:00.000Z' };
const zone = new Zone('Europe/Amsterdam');
/** 10 June 2026, local time (UTC+2). */
const at = (day: number, hour: number) => Date.UTC(2026, 5, day, hour - 2) / 1000;

async function setup() {
  const { dir } = await tempDir();
  const store = await openHistoryStore(path.join(dir, 'history.sqlite'));
  const home = Object.assign(new EventEmitter(), { currentMapping: () => mapping });
  const recorder = new HistoryRecorder(store, home as unknown as HomeService, silentLogger, () => at(30, 0) * 1000);
  /** The counter in MWh, as Home Assistant shows the Envoy's. */
  const record = (ts: number, mwh: number | 'unavailable') => {
    const time = new Date(ts * 1000).toISOString();
    const entity = { entity_id: ID, state: String(mwh), attributes: { unit_of_measurement: 'MWh' }, last_changed: time, last_updated: time };
    recorder.record(ID, entity as HassEntity);
    recorder.flush();
  };
  const days = (now: number, kwh: number | null) => solarProduction(store, [{ entityId: ID, kwh }], zone, now).days;
  return { record, days };
}

describe('solar production per day', () => {
  it('works out each day from the lifetime counter, without losing the decimals of a counter in MWh', async () => {
    const { record, days } = await setup();
    record(at(8, 22), 8.0601);
    record(at(9, 12), 8.0623);
    record(at(9, 22), 8.06415);
    record(at(10, 10), 8.0645);
    const result = days(at(10, 11), 8064.8);
    expect(result).toHaveLength(7);
    expect(result.at(-2)).toMatchObject({ kwh: 4.05, partial: false, from: null });
    expect(result.at(-1)).toMatchObject({ start: '2026-06-09T22:00:00.000Z', kwh: 0.65, partial: false, from: null });
    expect(result[0]).toMatchObject({ kwh: null });
  });

  it('says since when it counted if the start of the day is missing', async () => {
    const { record, days } = await setup();
    record(at(10, 14), 8.064);
    expect(days(at(10, 16), 8064.5).at(-1)).toMatchObject({ kwh: 0.5, partial: true, from: new Date(at(10, 14) * 1000).toISOString() });
  });

  it('does not put a production from before an outage on today', async () => {
    const { record, days } = await setup();
    record(at(9, 9), 8.06);
    record(at(10, 9), 8.07);
    const result = days(at(10, 10), 8070.2);
    expect(result.at(-1)!.kwh).toBe(0.2);
    expect(result.at(-2)).toMatchObject({ partial: true });
  });

  it('ignores a counter that drops and jumps back', async () => {
    const { record, days } = await setup();
    record(at(9, 23), 8.06);
    record(at(10, 10), 8.061);
    record(at(10, 11), 6.861);
    record(at(10, 12), 8.0615);
    expect(days(at(10, 13), 8062).at(-1)!.kwh).toBe(1.5);
  });

  it('keeps to local days when the clocks change', async () => {
    const { days } = await setup();
    const starts = days(Date.UTC(2026, 2, 30, 10) / 1000, null).map((d) => d.start);
    expect(starts.slice(-3)).toEqual(['2026-03-27T23:00:00.000Z', '2026-03-28T23:00:00.000Z', '2026-03-29T22:00:00.000Z']);
  });

  it('has nothing without readings', async () => {
    const { days } = await setup();
    expect(days(at(10, 13), null).every((d) => d.kwh === null)).toBe(true);
  });
});

describe('demo solar panels', () => {
  it('never count back, and add up to the power', () => {
    let last = 0;
    for (let m = 0; m < 3 * 1440; m += 10) {
      const { kwh, watts } = demoSolar(new Date(2026, 5, 10, 0, m));
      expect(kwh).toBeGreaterThanOrEqual(last);
      if (last) expect(kwh - last).toBeCloseTo(watts / 6000, 1);
      last = kwh;
    }
  });
});

describe('discovery of an Envoy', () => {
  it('suggests the power now, the lifetime counter and each panel', () => {
    const sensor = (id: string, key: string | null, unit: string, device_class: string, state_class?: string) => ({
      state: { entity_id: id, state: '1', attributes: { unit_of_measurement: unit, device_class, state_class }, last_changed: '', last_updated: '' } as HassEntity,
      entry: { entity_id: id, platform: 'enphase_envoy', translation_key: key, device_id: id.startsWith('sensor.inverter') ? 'inverter' : null, area_id: null } as unknown as EntityRegistryEntry,
    });
    const all = [
      sensor('sensor.now', 'current_power_production', 'kW', 'power', 'measurement'),
      sensor('sensor.today', 'daily_production', 'kWh', 'energy', 'total_increasing'),
      sensor('sensor.week', 'seven_days_production', 'kWh', 'energy'),
      sensor('sensor.lifetime', 'lifetime_production', 'MWh', 'energy', 'total_increasing'),
      sensor('sensor.inverter_1', null, 'W', 'power', 'measurement'),
      sensor('sensor.inverter_1_max', 'max_reported', 'W', 'power', 'measurement'),
    ];
    const result = discover({
      states: new Map(all.map((s) => [s.state.entity_id, s.state])),
      registries: { entities: all.map((s) => s.entry), devices: [{ id: 'inverter', name: 'Inverter 1', model: 'Inverter' } as DeviceRegistryEntry], areas: [] },
    });
    expect(result.suggested.map((s) => [s.entityId, s.role, s.room]).sort()).toEqual([
      ['sensor.inverter_1', 'solar_panel', null],
      ['sensor.lifetime', 'solar_energy', null],
      ['sensor.now', 'solar_power', null],
    ]);
    const roles = (id: string) => result.entities.find((e) => e.entityId === id)!.allowedRoles;
    expect(roles('sensor.inverter_1')).toContain('solar_power');
    expect(roles('sensor.week')).not.toContain('solar_energy');
  });
});
