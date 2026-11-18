import { afterEach, describe, expect, it } from 'vitest';
import type { HassEntity } from '@thuis/shared';
import { ServiceError } from '../src/errors';
import { HaClient, type HaStatus } from '../src/ha/haClient';
import { sleep, waitFor } from './helpers';
import { HA_TOKEN as TOKEN, MockHa } from './mockHa';

let mock: MockHa;
let client: HaClient | null = null;

async function connected(options: Partial<ConstructorParameters<typeof HaClient>[0]> = {}) {
  mock = await MockHa.start();
  const statuses: HaStatus[] = [];
  const events: [string, HassEntity | null][] = [];
  client = new HaClient({ url: mock.url, token: TOKEN, backoff: { initialMs: 20, maxMs: 50 }, ...options });
  client.on('status', (s) => statuses.push(s));
  client.on('state', (id, e) => events.push([id, e]));
  client.start();
  await waitFor(() => client!.status().ha === 'connected' || client!.status().ha === 'auth_failed', 3000, 'auth');
  return { client: client!, statuses, events };
}

afterEach(async () => {
  client?.stop();
  client = null;
  await mock?.close();
});

describe('HaClient', () => {
  it('authenticates and loads the initial states via subscribe_entities', async () => {
    const { client, events } = await connected();
    expect(mock.of('auth')[0]).toEqual({ type: 'auth', access_token: TOKEN });
    expect(mock.of('subscribe_entities')).toHaveLength(1);
    expect(client.status()).toMatchObject({ ha: 'connected', haVersion: '2026.10.0' });
    expect(client.states().get('light.lamp')?.state).toBe('on');
    expect(events.map(([id]) => id).sort()).toEqual(['light.lamp', 'sensor.temp']);
  });

  it('applies state changes from the subscription', async () => {
    const { client, events } = await connected();
    mock.push({ c: { 'light.lamp': { '+': { s: 'off', lc: 1_791_000_100 } } } });
    await waitFor(() => client.states().get('light.lamp')?.state === 'off');
    expect(events.at(-1)?.[1]?.state).toBe('off');
  });

  it('auth_invalid: reports auth_failed and never retries on its own', async () => {
    const { client, statuses } = await connected({ token: 'wrong' });
    expect(client.status().ha).toBe('auth_failed');
    expect(client.status().message).toContain('access token');
    await sleep(300); // many backoff periods
    expect(mock.connections).toBe(1);
    expect(statuses.filter((s) => s.ha === 'connecting')).toHaveLength(1);
  });

  it('reconnect() retries manually after auth_failed', async () => {
    const { client } = await connected({ token: 'wrong' });
    client.reconnect();
    await waitFor(() => mock.connections === 2);
    await waitFor(() => client.status().ha === 'auth_failed');
  });

  it('reconnects with backoff after a dropped connection and re-subscribes', async () => {
    const { client, statuses, events } = await connected();
    delete mock.states['sensor.temp'];
    mock.dropAll();
    await waitFor(() => statuses.some((s) => s.ha === 'disconnected'));
    const disconnected = statuses.find((s) => s.ha === 'disconnected')!;
    expect(disconnected.nextRetryAt).toBeDefined();
    await waitFor(() => mock.connections === 2 && client.status().ha === 'connected', 3000, 'reconnect');
    expect(mock.of('subscribe_entities')).toHaveLength(2);
    // The fresh initial payload is authoritative: sensor.temp disappeared meanwhile.
    expect(client.states().has('sensor.temp')).toBe(false);
    expect(events).toContainEqual(['sensor.temp', null]);
  });

  it('keeps other subscriptions (to-do lists) going across reconnects, until they are ended', async () => {
    const { client } = await connected();
    mock.todoLists['todo.shopping_list'] = [{ uid: 'a', summary: 'Milk', status: 'needs_action' }];
    const events: unknown[] = [];
    const errors: Error[] = [];
    const stop = client.subscribe({ type: 'todo/item/subscribe', entity_id: 'todo.shopping_list' }, (e) => events.push(e));
    client.subscribe({ type: 'todo/item/subscribe', entity_id: 'todo.missing' }, () => undefined, (e) => errors.push(e));
    await waitFor(() => events.length === 1 && errors.length === 1);
    expect(events[0]).toEqual({ items: [{ uid: 'a', summary: 'Milk', status: 'needs_action' }] });
    expect(errors[0]).toBeInstanceOf(ServiceError);

    mock.todoLists['todo.shopping_list'].push({ uid: 'b', summary: 'Cheese', status: 'needs_action' });
    mock.pushTodo('todo.shopping_list');
    await waitFor(() => events.length === 2);

    mock.dropAll();
    await waitFor(() => mock.connections === 2 && client.status().ha === 'connected', 3000, 'reconnect');
    await waitFor(() => events.length === 3, 3000, 'resubscribed');
    expect(mock.of('todo/item/subscribe').filter((m) => m.entity_id === 'todo.shopping_list')).toHaveLength(2);

    stop();
    const subscription = mock.of('todo/item/subscribe').filter((m) => m.entity_id === 'todo.shopping_list').at(-1)!.id;
    await waitFor(() => mock.of('unsubscribe_events').length === 1);
    expect(mock.of('unsubscribe_events')[0]).toMatchObject({ subscription });
    mock.pushTodo('todo.shopping_list');
    await sleep(50);
    expect(events).toHaveLength(3);
  });

  it('streams the events of a command until the connection drops, with binary messages on that connection only', async () => {
    const { client } = await connected();
    const events: unknown[] = [];
    const lost: Error[] = [];
    const stream = client.stream({ type: 'assist_pipeline/run', start_stage: 'stt' }, (e) => events.push(e), (e) => lost.push(e));
    await stream.result;
    await waitFor(() => events.length === 2);
    expect(events.map((e) => (e as { type: string }).type)).toEqual(['run-start', 'stt-start']);
    stream.sendBinary(Buffer.alloc(0)); // never: Home Assistant would drop the connection
    stream.sendBinary(Buffer.of(1, 7, 7));
    await waitFor(() => mock.binary.length === 1);

    mock.dropAll();
    await waitFor(() => lost.length === 1);
    expect(lost[0]).toBeInstanceOf(ServiceError);
    await waitFor(() => mock.connections === 2 && client.status().ha === 'connected', 3000, 'reconnect');
    stream.sendBinary(Buffer.of(1, 7));
    await sleep(30);
    expect(mock.binary).toEqual([Buffer.of(1, 7, 7)]);
    // Not started again on the new connection.
    expect(mock.of('assist_pipeline/run')).toHaveLength(1);
  });

  it('calls services and resolves with the result', async () => {
    const { client } = await connected();
    mock.onService = () => ({ success: true, result: { context: { id: 'x' }, response: { maps: [] } } });
    await expect(client.callService('light', 'turn_on', { brightness_pct: 50 }, { entity_id: ['light.lamp'] })).resolves.toEqual({
      context: { id: 'x' },
      response: { maps: [] },
    });
    expect(mock.of('call_service')[0]).toMatchObject({
      type: 'call_service',
      domain: 'light',
      service: 'turn_on',
      service_data: { brightness_pct: 50 },
      target: { entity_id: ['light.lamp'] },
      return_response: false,
    });
    await expect(client.callService('roborock', 'get_maps', {}, { entity_id: 'vacuum.x' }, true)).resolves.toEqual({ maps: [] });
  });

  it('maps Home Assistant errors to ha_error with HA’s message', async () => {
    const { client } = await connected();
    mock.onService = () => ({ success: false, error: { code: 'service_validation_error', message: 'Temperature out of range' } });
    const error = await client.callService('climate', 'set_temperature', { temperature: 99 }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ServiceError);
    expect(error).toMatchObject({ code: 'ha_error', message: 'Temperature out of range', haCode: 'service_validation_error' });
  });

  it('rejects pending requests with not_connected when the connection drops', async () => {
    const { client } = await connected();
    mock.onService = () => 'ignore';
    const pending = client.callService('light', 'turn_on').catch((e: unknown) => e);
    await waitFor(() => mock.of('call_service').length === 1);
    mock.dropAll();
    expect(await pending).toMatchObject({ code: 'not_connected' });
  });

  it('rejects requests immediately while not connected, without queueing them', async () => {
    const { client } = await connected();
    mock.dropAll();
    await waitFor(() => client.status().ha !== 'connected');
    await expect(client.callService('light', 'turn_on')).rejects.toMatchObject({ code: 'not_connected' });
    await waitFor(() => client.status().ha === 'connected', 3000, 'reconnect');
    await sleep(50);
    expect(mock.of('call_service')).toHaveLength(0);
  });

  it('times out requests HA never answers', async () => {
    const { client } = await connected({ requestTimeoutMs: 50 });
    mock.onService = () => 'ignore';
    await expect(client.callService('light', 'turn_on')).rejects.toMatchObject({ code: 'timeout' });
  });

  it('reconnects when pings go unanswered', async () => {
    const { client } = await connected({ heartbeatIntervalMs: 30, pongTimeoutMs: 30 });
    mock.answerPings = false;
    await waitFor(() => mock.connections >= 2, 3000, 'heartbeat reconnect');
    mock.answerPings = true;
    await waitFor(() => client.status().ha === 'connected');
  });
});
