import { EventEmitter } from 'node:events';
import { readFile } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import type { HassEntity } from '@thuis/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app';
import { PresenceService, presenceFile } from '../src/presence/service';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import type { HomeProvider } from '../src/providers/types';
import { HOME_ONLY } from '../src/security';
import { tempDir, testConfig, TestClient } from './helpers';

const PHONE = 'person.sam';

describe('who is home', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  let states: Map<string, HassEntity>;
  let provider: EventEmitter & { mode: 'live'; states: () => Map<string, HassEntity> };
  let service: PresenceService;
  let clock: number;

  const report = (state: string, at = '2026-12-28T10:00:00.000Z') => {
    const entity = { entity_id: PHONE, state, attributes: { friendly_name: 'Sam', latitude: 52.1 }, last_changed: at, last_updated: at } as HassEntity;
    states.set(PHONE, entity);
    provider.emit('state', PHONE, entity);
  };
  const open = async () => {
    provider = Object.assign(new EventEmitter(), { mode: 'live' as const, states: () => states });
    service = new PresenceService(provider as unknown as HomeProvider, presenceFile(dir, 'live'), undefined, () => clock);
    await service.start();
  };
  const person = (name: string) => service.people().find((p) => p.name === name)!;

  beforeEach(async () => {
    ({ dir, cleanup } = await tempDir());
    states = new Map();
    clock = Date.parse('2026-12-28T12:00:00.000Z');
    await open();
    report('home');
    await service.updateSetup({ people: [{ id: '', name: 'Sam', entityId: PHONE }, { id: '', name: 'Kim', entityId: null }] });
  });
  afterEach(async () => {
    await service.stop();
    await cleanup();
  });

  it('follows Home Assistant, where another zone is away and unavailable is no news', () => {
    expect(person('Sam')).toMatchObject({ home: true, source: 'auto', since: '2026-12-28T10:00:00.000Z' });
    report('Work', '2026-12-28T11:00:00.000Z');
    expect(person('Sam')).toMatchObject({ home: false, since: '2026-12-28T11:00:00.000Z' });
    report('not_home', '2026-12-28T11:30:00.000Z');
    report('unavailable');
    expect(person('Sam')).toMatchObject({ home: false, source: 'auto', since: '2026-12-28T11:00:00.000Z' });
  });

  it('lets a tap go first until Home Assistant reports a change', async () => {
    const { id } = person('Sam');
    await service.set(id, false);
    expect(person('Sam')).toMatchObject({ home: false, source: 'manual', since: '2026-12-28T12:00:00.000Z' });
    report('unavailable');
    report('home');
    expect(person('Sam')).toMatchObject({ home: false, source: 'manual' });
    report('not_home', '2026-12-28T12:05:00.000Z');
    // Left at the moment of the tap, not when the phone noticed.
    expect(person('Sam')).toMatchObject({ home: false, source: 'auto', since: '2026-12-28T12:00:00.000Z' });
    report('home', '2026-12-28T17:00:00.000Z');
    expect(person('Sam')).toMatchObject({ home: true, source: 'auto', since: '2026-12-28T17:00:00.000Z' });
  });

  it('goes back to automatic when set to what Home Assistant says', async () => {
    const { id } = person('Sam');
    await service.set(id, false);
    await service.set(id, true);
    expect(person('Sam')).toMatchObject({ home: true, source: 'auto' });
  });

  it('sets people without a phone by hand, and everyone away at once', async () => {
    expect(person('Kim')).toMatchObject({ home: null, source: 'manual', since: null });
    await service.set(person('Kim').id, true);
    expect(person('Kim')).toMatchObject({ home: true, source: 'manual' });
    await service.everyoneAway();
    expect(service.people().map((p) => p.home)).toEqual([false, false]);
    expect(await service.set('nobody', true)).toBe(false);
  });

  it('remembers everything over a restart, also what was set by hand', async () => {
    await service.set(person('Sam').id, false);
    await service.set(person('Kim').id, true);
    await service.stop();
    states = new Map();
    await open();
    expect(person('Sam')).toMatchObject({ home: false, source: 'manual' });
    report('home');
    expect(person('Sam')).toMatchObject({ home: false, source: 'manual' });
    expect(person('Kim')).toMatchObject({ home: true });
    // No whereabouts in the file.
    expect(await readFile(presenceFile(dir, 'live'), 'utf8')).not.toContain('52.1');
  });

  it('keeps the status of who stays when the list changes', async () => {
    await service.set(person('Kim').id, true);
    const { people } = service.setup();
    const saved = await service.updateSetup({ people: [{ ...people[1]!, name: 'Kim B' }] });
    expect(saved?.people).toHaveLength(1);
    expect(person('Kim B')).toMatchObject({ home: true });
  });

  it('refuses invalid lists', async () => {
    expect(await service.updateSetup({ people: [{ id: '', name: ' ', entityId: null }] })).toBeNull();
    expect(await service.updateSetup({ people: [{ id: '', name: 'Lamp', entityId: 'light.kitchen' }] })).toBeNull();
    const one = service.setup().people[0]!;
    expect(await service.updateSetup({ people: [one, one] })).toBeNull();
    expect(service.people()).toHaveLength(2);
  });
});

describe('presence API', () => {
  let app: FastifyInstance;
  let cleanup: () => Promise<void>;
  let cookie: string;

  beforeAll(async () => {
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    app = await buildApp({ config: testConfig(tmp.dir), provider: new DemoProvider({ tickMs: 0, commandDelayMs: [0, 0] }), logger: false });
    await app.listen({ port: 0, host: '127.0.0.1' });
    const res = await app.inject({ method: 'POST', url: '/api/login', payload: { passcode: '246810', deviceName: 'Hall' } });
    cookie = String(res.headers['set-cookie']).split(';')[0]!;
  });
  afterAll(async () => {
    await app.close();
    await cleanup();
  });

  it('needs a session, and can only be set up at home', async () => {
    expect((await app.inject({ url: '/api/presence' })).statusCode).toBe(401);
    expect((await app.inject({ method: 'POST', url: '/api/presence/away', payload: {} })).statusCode).toBe(401);
    expect(HOME_ONLY.has('PUT /api/presence')).toBe(true);
  });

  it('tells every app about a change', async () => {
    const { port } = app.server.address() as { port: number };
    const client = await TestClient.connect(`ws://127.0.0.1:${port}/api/ws`, { cookie });
    const first = await client.next('presence');
    expect(first.people).toMatchObject([
      { id: 'sam', home: true, source: 'auto' },
      { id: 'kim', home: null, source: 'manual' },
    ]);
    const res = await app.inject({ method: 'POST', url: '/api/presence/kim', headers: { cookie }, payload: { home: true } });
    expect(res.json()).toMatchObject([{ id: 'sam' }, { id: 'kim', home: true }]);
    await client.next('presence', (m) => m.people[1]?.home === true);
    client.close();
  });

  it('checks what it is sent', async () => {
    const post = (url: string, payload: object) => app.inject({ method: 'POST', url, headers: { cookie }, payload });
    expect((await post('/api/presence/kim', { home: 'yes' })).statusCode).toBe(400);
    expect((await post('/api/presence/nobody', { home: true })).statusCode).toBe(404);
    expect((await app.inject({ method: 'PUT', url: '/api/presence', headers: { cookie }, payload: { people: 'x' } })).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/presence', headers: { cookie } })).json()).toMatchObject({ available: [{ entityId: 'person.sam', name: 'Sam' }] });
  });
});
