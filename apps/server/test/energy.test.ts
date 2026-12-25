import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EnergyReport } from '@thuis/shared';
import { buildApp } from '../src/app';
import { energyEdges, energyMeters, sumPerStep } from '../src/energy/service';
import { Zone } from '../src/history/zone';
import { sleep, tempDir, testConfig } from './helpers';
import { HA_TOKEN, MockHa } from './mockHa';

describe('energy dashboard settings', () => {
  const read = (energy_sources: unknown[], costSensors = {}) => energyMeters({ prefs: { energy_sources }, costSensors, currency: 'EUR' });

  it('reads a grid source in the old and the new form', () => {
    const old = read([{ type: 'grid', flow_from: [{ stat_energy_from: 'a', stat_cost: null }, { stat_energy_from: 'b', stat_cost: 'b_cost' }], flow_to: [{ stat_energy_to: 'c' }] }], { a: 'a_cost' });
    expect(old.flows).toEqual({ gridIn: ['a', 'b'], gridOut: ['c'] });
    expect(old.costs).toEqual({ gridIn: ['a_cost', 'b_cost'] });
    expect(read([{ type: 'grid', stat_energy_from: 'a', stat_energy_to: null, stat_cost: 'x' }])).toMatchObject({ flows: { gridIn: ['a'] }, costs: { gridIn: ['x'] } });
  });

  it('ignores what it does not know', () => {
    expect(read([null, { type: 'heat', stat_energy_from: 'h' }, { type: 'solar' }]).flows).toEqual({});
    expect(energyMeters({ prefs: {}, costSensors: {}, currency: null })).toEqual({ flows: {}, costs: {}, devices: [] });
  });

  it('counts the hours of a day the clock changes, and a year in months', () => {
    const zone = new Zone('Europe/Amsterdam');
    expect(energyEdges('day', [2026, 10, 25], zone)).toHaveLength(26);
    expect(energyEdges('week', [2026, 12, 25], zone)[0]).toBe(Date.parse('2026-12-21T00:00:00+01:00') / 1000);
    expect(energyEdges('year', [2026, 5, 5], zone)).toHaveLength(13);
  });

  it('adds counters up per step and keeps gaps', () => {
    const rows = { a: [{ start: 0, change: 1 }], b: [{ start: 0, change: 0.5 }, { start: 3_600_000, change: null }] };
    expect(sumPerStep(['a', 'b', 'gone'], rows, [0, 3600, 7200])).toEqual([1.5, null]);
  });
});

describe('GET /api/energy against a mock Home Assistant', () => {
  let mock: MockHa;
  let app: FastifyInstance;
  let cleanup: () => Promise<void>;
  let cookie: string;
  const get = (query: string, headers: Record<string, string> = { cookie }) => app.inject({ url: `/api/energy?${query}`, headers });

  beforeAll(async () => {
    mock = await MockHa.start();
    mock.states = { 'sensor.washer': { s: '1', a: { friendly_name: 'Washer' }, lc: 1_791_000_000 } };
    mock.commands = { get_config: { time_zone: 'Europe/Amsterdam', currency: 'EUR' } };
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    app = await buildApp({ config: testConfig(tmp.dir, { THUIS_MODE: 'live', HA_URL: mock.httpUrl, HA_TOKEN }), logger: false });
    await app.ready();
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { passcode: '246810' } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
    for (let i = 0; i < 100 && (await app.inject({ url: '/api/health' })).json<{ ha: string }>().ha !== 'connected'; i++) await sleep(20);
  });
  afterAll(async () => {
    await app.close();
    await mock.close();
    await cleanup();
  });

  it('says so when the dashboard is not set up', async () => {
    expect((await get('period=day&date=2026-12-24')).json<EnergyReport>()).toMatchObject({ configured: false, flows: {} });
  });

  it('asks for the dashboard’s own meters only', async () => {
    mock.commands['energy/get_prefs'] = {
      energy_sources: [{ type: 'solar', stat_energy_from: 'sensor.sun' }, { type: 'gas', stat_energy_from: 'sensor.gas', stat_cost: null }],
      device_consumption: [{ stat_consumption: 'sensor.washer' }],
    };
    mock.commands['energy/info'] = { cost_sensors: { 'sensor.gas': 'sensor.gas_cost' } };
    mock.commands['recorder/get_statistics_metadata'] = [{ statistic_id: 'sensor.gas', name: null, unit_class: 'energy' }];
    const start = Date.parse('2026-12-23T00:00:00+01:00');
    mock.commands['recorder/statistics_during_period'] = Object.fromEntries(
      ['sensor.sun', 'sensor.gas', 'sensor.gas_cost', 'sensor.washer'].map((id, i) => [id, [{ start, end: start, change: i + 1 }]]),
    );
    const report = (await get('period=week&date=2026-12-25')).json<EnergyReport>();
    expect(report).toMatchObject({ configured: true, step: 'day', gasUnit: 'kWh', costs: { gas: 3 }, currency: 'EUR', devices: [{ name: 'Washer', kwh: 4 }] });
    expect(report.flows.solar).toEqual([null, null, 1, null, null, null, null]);
    expect(mock.of('recorder/statistics_during_period').at(-1)).toMatchObject({
      statistic_ids: ['sensor.sun', 'sensor.gas', 'sensor.gas_cost', 'sensor.washer'],
      period: 'day',
      start_time: '2026-12-20T23:00:00.000Z',
    });
  });

  it('needs a session and a sensible period', async () => {
    expect((await get('period=day&date=2026-12-24', {})).statusCode).toBe(401);
    expect((await get('period=decade&date=2026-12-24')).statusCode).toBe(400);
    expect((await get('period=day&date=2026-02-31')).statusCode).toBe(400);
  });
});
