import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_PLAN, MediaFeature, type DiscoveryResult, type Mapping } from '@thuis/shared';
import { buildApp } from '../src/app';
import { sleep, tempDir, testConfig, TestClient, waitFor } from './helpers';
import { HA_TOKEN, IMAGE_BYTES, MockHa } from './mockHa';

const LC = 1_791_000_000;
const SONOS = MediaFeature.PLAY | MediaFeature.PAUSE | MediaFeature.VOLUME_SET | MediaFeature.GROUPING;

describe('live mode against a mock Home Assistant', () => {
  let mock: MockHa;
  let app: FastifyInstance;
  let cleanup: () => Promise<void>;
  let cookie: string;
  let port: number;

  const connect = () => TestClient.connect(`ws://127.0.0.1:${port}/api/ws`, { cookie });
  const health = async () => (await app.inject({ url: '/api/health' })).json<{ ha: string }>().ha;

  beforeAll(async () => {
    mock = await MockHa.start();
    mock.states = {
      'light.living_room_lamp': { s: 'off', a: { supported_color_modes: ['brightness'], friendly_name: 'Lamp' }, lc: LC },
      'media_player.living_room': {
        s: 'playing',
        a: {
          supported_features: SONOS,
          friendly_name: 'Living room',
          entity_picture: `/api/media_player_proxy/media_player.living_room?token=secret123&cache=abc`,
        },
        lc: LC,
      },
      'sensor.private_thing': { s: '42', a: {}, lc: LC },
    };
    mock.commands = {
      'config/entity_registry/list': [
        { entity_id: 'light.living_room_lamp', device_id: 'd1', area_id: null, platform: 'hue', disabled_by: null, hidden_by: null, entity_category: null, name: null, original_name: null, translation_key: 'lamp', unique_id: 'hue-1' },
        { entity_id: 'media_player.living_room', device_id: 'd2', area_id: null, platform: 'sonos', disabled_by: null, hidden_by: null, entity_category: null, name: null, original_name: null },
      ],
      'config/device_registry/list': [
        { id: 'd1', name: 'Lamp', name_by_user: null, manufacturer: 'Signify Netherlands B.V.', model: 'LCA001', area_id: 'living' },
        { id: 'd2', name: 'Beam', name_by_user: 'Living room', manufacturer: 'Sonos', model: 'Beam', area_id: 'living' },
      ],
      'config/area_registry/list': [{ area_id: 'living', name: 'Living room', floor_id: 'ground' }],
      get_services: { light: { turn_on: {}, turn_off: {} }, media_player: { media_pause: {} } },
      get_config: { latitude: 52.123456, longitude: 5.987654, elevation: 3, location_name: 'Thuis', time_zone: 'Europe/Amsterdam' },
    };
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    app = await buildApp({
      config: testConfig(tmp.dir, { THUIS_MODE: 'live', HA_URL: mock.httpUrl, HA_TOKEN }),
      logger: false,
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as { port: number }).port;
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { passcode: '246810' } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
  });

  afterAll(async () => {
    await app.close();
    await mock.close();
    await cleanup();
  });

  it('connects but relays nothing until entities are approved', async () => {
    for (let i = 0; i < 100 && (await health()) !== 'connected'; i++) await sleep(20);
    expect(await health()).toBe('connected');
    const client = await connect();
    const { snapshot } = await client.next('snapshot');
    expect(snapshot.states).toEqual({});
    expect(snapshot.mapping.entities).toEqual([]);
    client.close();
  });

  it('shares only a rounded home location, for the automatic theme', async () => {
    const client = await connect();
    const { snapshot } = await client.next('snapshot', (m) => m.snapshot.site !== null);
    expect(snapshot.site).toEqual({ latitude: 52.12, longitude: 5.99 });
    expect(JSON.stringify(snapshot)).not.toContain('Europe/Amsterdam');
    client.close();
  });

  it('suggests a mapping from the registries and applies the approved one', async () => {
    // A live home starts without a floor plan; rooms are suggested once one is drawn.
    const plan = await app.inject({ method: 'PUT', url: '/api/plan', headers: { cookie }, payload: DEMO_PLAN });
    expect(plan.statusCode).toBe(200);
    const discovery = (await app.inject({ url: '/api/discovery', headers: { cookie } })).json<DiscoveryResult>();
    expect(discovery.suggestion.entities).toEqual([
      { entityId: 'light.living_room_lamp', role: 'light', room: 'living', deviceId: 'd1' },
      { entityId: 'media_player.living_room', role: 'media_player', room: 'living', deviceId: 'd2' },
    ]);
    expect(discovery.entities.find((e) => e.entityId === 'media_player.living_room')).toMatchObject({ deviceName: 'Living room', areaName: 'Living room' });

    const client = await connect();
    await client.next('snapshot');
    const res = await app.inject({ method: 'PUT', url: '/api/mapping', headers: { cookie }, payload: discovery.suggestion });
    expect(res.statusCode).toBe(200);
    expect(res.json<Mapping>().entities).toHaveLength(2);
    const { snapshot } = await waitFor(() => client.of('snapshot')[1]);
    expect(Object.keys(snapshot.states).sort()).toEqual(['light.living_room_lamp', 'media_player.living_room']);
    expect(snapshot.devices.d2).toEqual({ id: 'd2', name: 'Living room', manufacturer: 'Sonos', model: 'Beam' });
    expect(JSON.stringify(snapshot)).not.toContain('secret123');
    client.close();
  });

  it('turns a command into a Home Assistant action and relays the resulting state', async () => {
    const client = await connect();
    await client.next('snapshot');
    client.send({ type: 'command', id: 'l1', command: { action: 'light.turn_on', entityIds: ['light.living_room_lamp'], data: { brightness_pct: 30 } } });
    expect(await client.next('command_result')).toEqual({ type: 'command_result', id: 'l1', ok: true });
    expect(mock.of('call_service').at(-1)).toMatchObject({
      domain: 'light',
      service: 'turn_on',
      service_data: { brightness_pct: 30 },
      target: { entity_id: ['light.living_room_lamp'] },
    });
    mock.push({ c: { 'light.living_room_lamp': { '+': { s: 'on', a: { brightness: 77 }, lc: LC + 5 } } } });
    mock.push({ c: { 'sensor.private_thing': { '+': { s: '43', lu: LC + 5 } } } });
    const update = await client.next('states');
    expect(update.changed['light.living_room_lamp']).toMatchObject({ state: 'on', attributes: { brightness: 77 } });
    await sleep(100);
    expect(client.of('states').some((m) => 'sensor.private_thing' in m.changed)).toBe(false);
    client.close();
  });

  it('follows a mapped shopping list live and ticks items off by uid', async () => {
    mock.todoLists['todo.shopping_list'] = [
      { uid: 'u1', summary: 'Milk', status: 'needs_action' },
      { uid: 'u2', summary: 'Cheese', status: 'completed', description: 'jong belegen' },
    ];
    mock.push({ a: { 'todo.shopping_list': { s: '1', a: { friendly_name: 'Shopping list', supported_features: 15 }, lc: LC } } });
    const client = await connect();
    await client.next('snapshot');
    const current = (await app.inject({ url: '/api/mapping', headers: { cookie } })).json<Mapping>();
    const entities = [...current.entities, { entityId: 'todo.shopping_list', role: 'shopping_list', room: null }];
    const res = await app.inject({ method: 'PUT', url: '/api/mapping', headers: { cookie }, payload: { ...current, entities } });
    expect(res.statusCode).toBe(200);
    const { items } = await client.next('todo_items');
    expect(items).toEqual([
      { uid: 'u1', summary: 'Milk', status: 'needs_action' },
      { uid: 'u2', summary: 'Cheese', status: 'completed' },
    ]);

    client.send({ type: 'command', id: 't1', command: { action: 'todo.update_item', entityIds: ['todo.shopping_list'], data: { item: 'u1', status: 'completed' } } });
    expect(await client.next('command_result', (m) => m.id === 't1')).toMatchObject({ ok: true });
    expect(mock.of('call_service').at(-1)).toMatchObject({
      domain: 'todo',
      service: 'update_item',
      service_data: { item: 'u1', status: 'completed' },
      target: { entity_id: 'todo.shopping_list' },
    });
    client.send({ type: 'command', id: 't2', command: { action: 'todo.update_item', entityIds: ['todo.shopping_list'], data: { item: 'u9', status: 'completed' } } });
    expect(await client.next('command_result', (m) => m.id === 't2')).toMatchObject({ ok: false, error: { code: 'invalid_params' } });

    // Changes made elsewhere (Home Assistant's app, Assist) arrive too, and new clients get the list in their snapshot.
    mock.todoLists['todo.shopping_list'].push({ uid: 'u3', summary: 'Bread', status: 'needs_action' });
    mock.pushTodo('todo.shopping_list');
    await client.next('todo_items', (m) => m.items?.length === 3);
    const other = await connect();
    const { snapshot } = await other.next('snapshot');
    expect(snapshot.todo['todo.shopping_list']?.map((i) => i.summary)).toEqual(['Milk', 'Cheese', 'Bread']);
    other.close();
    client.close();
  });

  it('passes Home Assistant errors through as ha_error', async () => {
    mock.onService = () => ({ success: false, error: { code: 'home_assistant_error', message: 'Bridge offline' } });
    const client = await connect();
    client.send({ type: 'command', id: 'e1', command: { action: 'media_player.media_pause', entityIds: ['media_player.living_room'] } });
    expect(await client.next('command_result')).toMatchObject({ ok: false, error: { code: 'ha_error', message: 'Bridge offline' } });
    mock.onService = () => ({ success: true, result: { context: { id: 'c' } } });
    client.close();
  });

  it('proxies artwork with the token kept server-side', async () => {
    const res = await app.inject({ url: '/api/media/artwork/media_player.living_room?v=x', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.rawPayload).toEqual(IMAGE_BYTES);
    expect(mock.imageRequests.at(-1)?.authorization).toBe(`Bearer ${HA_TOKEN}`);
  });

  it('tells clients when Home Assistant drops and refuses commands until it is back', async () => {
    const client = await connect();
    await client.next('snapshot');
    mock.dropAll();
    await client.next('status', (m) => m.status.ha === 'disconnected');
    client.send({ type: 'command', id: 'n1', command: { action: 'light.turn_off', entityIds: ['light.living_room_lamp'] } });
    expect(await client.next('command_result', (m) => m.id === 'n1')).toMatchObject({ ok: false, error: { code: 'not_connected' } });
    const calls = mock.of('call_service').length;
    await client.next('status', (m) => m.status.ha === 'connected', 5000);
    await sleep(100);
    expect(mock.of('call_service')).toHaveLength(calls);
    client.close();
  });
});
