import { mkdir, writeFile } from 'node:fs/promises';
import type { Server } from 'node:http';
import path from 'node:path';
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { DEMO_PLAN, roomIds, type LibraryPage, type Mapping, type MediaQueue, type SessionInfo, type Snapshot } from '@thuis/shared';
import { buildApp } from '../src/app';
import { isIngressPeer } from '../src/auth/requestAuth';
import { closeServer, listenIngress, tagIngressRequest } from '../src/ingress';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import { WS_CLOSE_UNAUTHORIZED } from '../src/relay/hub';
import { sleep, tempDir, testConfig, TestClient, waitFor } from './helpers';

const PASSCODE = '246810';

describe('server end-to-end (demo provider)', () => {
  let app: FastifyInstance;
  let provider: DemoProvider;
  let cleanup: () => Promise<void>;
  let port: number;
  let cookie: string;
  let ingress: Server;
  let ingressPort: number;

  const wsUrl = (p = port) => `ws://127.0.0.1:${p}/api/ws`;
  const origin = () => `http://127.0.0.1:${port}`;
  const connect = (headers: Record<string, string> = { cookie }) => TestClient.connect(wsUrl(), { origin: origin(), ...headers });
  const fault = (value: string) =>
    app.inject({ method: 'POST', url: '/api/demo/fault', headers: { cookie }, payload: { fault: value } });

  async function login(ip: string, passcode = PASSCODE) {
    return app.inject({
      method: 'POST',
      url: '/api/login',
      remoteAddress: ip,
      headers: { 'user-agent': 'Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X)' },
      payload: { passcode },
    });
  }

  beforeAll(async () => {
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    provider = new DemoProvider({ tickMs: 0, commandDelayMs: [5, 15] });
    app = await buildApp({ config: testConfig(tmp.dir, { INGRESS_PORT: '18098' }), provider, logger: false });
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as { port: number }).port;
    ingress = await listenIngress(app, 0, '127.0.0.1');
    ingressPort = (ingress.address() as { port: number }).port;
    const res = await login('10.0.0.9');
    cookie = String(res.headers['set-cookie']).split(';')[0]!;
  });

  afterAll(async () => {
    await app.close();
    await closeServer(ingress);
    await cleanup();
  });

  describe('login', () => {
    it('rejects a wrong passcode and rate-limits the 6th failure', async () => {
      for (let i = 0; i < 5; i++) {
        const res = await login('10.0.0.5', 'wrong-code');
        expect(res.statusCode).toBe(401);
        expect(res.json()).toEqual({ error: 'Wrong passcode' });
      }
      const blocked = await login('10.0.0.5', 'wrong-code');
      expect(blocked.statusCode).toBe(429);
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);
      // Even the right passcode is refused while blocked.
      expect((await login('10.0.0.5')).statusCode).toBe(429);
      // Other addresses are unaffected.
      expect((await login('10.0.0.6')).statusCode).toBe(200);
    });

    it('sets a hardened session cookie on success', async () => {
      const res = await login('10.0.0.7');
      expect(res.statusCode).toBe(200);
      const info = res.json<SessionInfo>();
      expect(info).toMatchObject({ authenticated: true, authRequired: true, mode: 'demo', deviceName: 'iPad' });
      const setCookie = String(res.headers['set-cookie']);
      expect(setCookie).toMatch(/^thuis_session=[A-Za-z0-9_-]{43};/);
      expect(setCookie).toContain('HttpOnly');
      expect(setCookie).toContain('SameSite=Strict');
      expect(setCookie).toContain('Path=/');
      expect(setCookie).toContain('Max-Age=34560000');
      expect(setCookie).not.toContain('Secure'); // plain http, COOKIE_SECURE=auto
    });

    it('reports the session', async () => {
      expect((await app.inject({ url: '/api/session' })).json()).toEqual({ authenticated: false, authRequired: true, mode: 'demo' });
      expect((await app.inject({ url: '/api/session', headers: { cookie } })).json()).toMatchObject({ authenticated: true, deviceName: 'iPad' });
      expect((await app.inject({ url: '/api/health' })).json()).toMatchObject({ ok: true, mode: 'demo', ha: 'connected', version: expect.stringMatching(/^\d+\.\d+\.\d+$/) });
    });
  });

  describe('REST protection', () => {
    it('requires a session for the API', async () => {
      expect((await app.inject({ url: '/api/discovery' })).statusCode).toBe(401);
      expect((await app.inject({ url: '/api/mapping' })).statusCode).toBe(401);
      expect((await app.inject({ url: '/api/discovery', headers: { cookie } })).statusCode).toBe(200);
    });

    it('rejects cross-site mutations', async () => {
      const res = await app.inject({
        method: 'PUT',
        url: '/api/mapping',
        headers: { cookie, origin: 'https://evil.example', host: 'thuis.local:8099' },
        payload: {},
      });
      expect(res.statusCode).toBe(403);
    });

    it('serves insights of the simulated demo history, for signed-in sessions and valid periods only', async () => {
      const now = Math.floor(Date.now() / 1000);
      const url = (q: string) => `/api/history/insights?${q}`;
      expect((await app.inject({ url: url(`from=${now - 86_400}&to=${now}&bucket=day&resolution=hour`) })).statusCode).toBe(401);
      expect((await app.inject({ url: url(`from=${now}&to=${now - 1}&bucket=day&resolution=hour`), headers: { cookie } })).statusCode).toBe(400);
      expect((await app.inject({ url: url(`from=${now - 86_400}&to=${now}&bucket=minute&resolution=hour`), headers: { cookie } })).statusCode).toBe(400);
      // A year in hours is more than one request may ask for.
      expect((await app.inject({ url: url(`from=${now - 366 * 86_400}&to=${now}&bucket=day&resolution=hour`), headers: { cookie } })).statusCode).toBe(400);
      const res = await app.inject({ url: url(`from=${now - 7 * 86_400}&to=${now}&bucket=day&resolution=hour&tz=Europe/Amsterdam`), headers: { cookie } });
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body).toMatchObject({ simulated: true, timeZone: 'Europe/Amsterdam', bucket: 'day', resolution: 'hour' });
      expect(body.activity.length).toBeGreaterThan(0);
      expect(body.numbers.length).toBeGreaterThan(0);
    });

    it('sends security and cache headers', async () => {
      const res = await app.inject({ url: '/api/mapping', headers: { cookie } });
      expect(res.headers).toMatchObject({
        'x-content-type-options': 'nosniff',
        'referrer-policy': 'no-referrer',
        'x-frame-options': 'SAMEORIGIN',
        'cache-control': 'no-store',
      });
    });
  });

  describe('WebSocket relay', () => {
    it('rejects connections without a session', async () => {
      await expect(TestClient.connect(wsUrl(), { origin: origin() })).rejects.toThrow('HTTP 401');
    });

    it('rejects a foreign Origin even with a valid session', async () => {
      await expect(connect({ cookie, origin: 'https://evil.example' })).rejects.toThrow('HTTP 403');
    });

    it('sends a snapshot with only approved entities and sanitised attributes', async () => {
      const client = await connect();
      const { snapshot } = await client.next('snapshot');
      client.close();

      const ids = Object.keys(snapshot.states);
      expect(ids).toEqual(expect.arrayContaining(['light.hall_ceiling', 'media_player.living_room', 'image.roborock_qv_35a_map']));
      expect(ids).not.toContain('light.living_room'); // Hue group: not approved
      expect(ids).not.toContain('media_player.bedroom_tv');
      expect(ids.every((id) => snapshot.mapping.entities.some((e) => e.entityId === id))).toBe(true);
      // The demo house comes with the snapshot, and every mapped room is one of its rooms.
      expect(snapshot.plan).toEqual(DEMO_PLAN);
      const rooms = roomIds(DEMO_PLAN);
      expect(snapshot.mapping.entities.filter((e) => e.room !== null && !rooms.has(e.room))).toEqual([]);
      expect(new Set(snapshot.mapping.entities.flatMap((e) => (e.room ? [e.room] : [])))).toEqual(rooms);
      expect(snapshot.mapping.vacuumRooms?.map((t) => t.room).sort()).toEqual(['hall', 'kitchen', 'living']);

      const json = JSON.stringify(snapshot);
      expect(json).not.toContain('access_token');
      expect(json).not.toMatch(/token=/);
      expect(snapshot.states['media_player.living_room']!.attributes.entity_picture).toMatch(
        /^\/api\/media\/artwork\/media_player\.living_room\?v=[\w-]+$/,
      );
      expect(snapshot.states['image.roborock_qv_35a_map']!.attributes.entity_picture).toMatch(/^\/api\/image\/image\.roborock_qv_35a_map\?v=/);
      expect(snapshot.devices['demo_trv_living_room']).toEqual({ id: 'demo_trv_living_room', name: 'Living room radiator', manufacturer: 'SONOFF', model: 'TRVZB' });
      expect(snapshot.capabilities).toEqual({
        vacuumRooms: 'clean_area',
        vacuumPositionService: true,
        mediaFavorites: true,
        mediaQueue: true,
        energy: 'unconfigured',
      });
      expect(snapshot.status).toMatchObject({ mode: 'demo', ha: 'connected', haVersion: '2026.10.0 (demo)' });
    });

    it('answers pings and reports bad messages without dropping the connection', async () => {
      const client = await connect();
      client.send({ type: 'ping', t: 42 });
      expect(await client.next('pong')).toEqual({ type: 'pong', t: 42 });
      client.ws.send('{not json');
      client.send({ type: 'subscribe_everything' });
      await waitFor(() => client.of('error').length === 2);
      client.send({ type: 'command', id: 'x', command: { action: 'homeassistant.restart', entityIds: ['light.hall_ceiling'] } });
      expect(await client.next('command_result')).toMatchObject({ ok: false, error: { code: 'bad_request' } });
      client.close();
    });

    it('closes connections that send oversized messages', async () => {
      const client = await connect();
      client.ws.send('x'.repeat(20 * 1024));
      await waitFor(() => client.closeCode === 1009, 3000, 'close 1009');
    });

    it('executes a command: command_result ok, then the state update', async () => {
      const client = await connect();
      await client.next('snapshot');
      client.send({ type: 'command', id: 'c1', command: { action: 'light.turn_on', entityIds: ['light.hall_ceiling'], data: { brightness_pct: 60 } } });
      expect(await client.next('command_result')).toEqual({ type: 'command_result', id: 'c1', ok: true });
      const update = await client.next('states', (m) => 'light.hall_ceiling' in m.changed);
      expect(update.changed['light.hall_ceiling']).toMatchObject({ state: 'on', attributes: { brightness: 153 } });
      client.close();
    });

    it('reports Home Assistant failures and broadcasts no state change for them', async () => {
      expect((await fault('command_failures')).statusCode).toBe(200);
      const client = await connect();
      await client.next('snapshot');
      client.send({ type: 'command', id: 'f1', command: { action: 'light.turn_on', entityIds: ['light.kitchen_spots'] } });
      const result = await client.next('command_result');
      expect(result).toMatchObject({ id: 'f1', ok: false, error: { code: 'ha_error', message: expect.stringContaining('Hue Bridge') } });
      await sleep(150);
      expect(client.of('states').some((m) => 'light.kitchen_spots' in m.changed)).toBe(false);
      expect(provider.states().get('light.kitchen_spots')?.state).toBe('off');
      await fault('none');
      client.close();
    });

    it('rejects commands while disconnected and never runs them later', async () => {
      const client = await connect();
      await client.next('snapshot');
      await fault('disconnect');
      await client.next('status', (m) => m.status.ha === 'disconnected');
      client.send({ type: 'command', id: 'd1', command: { action: 'light.turn_on', entityIds: ['light.bedroom_ceiling'] } });
      expect(await client.next('command_result')).toMatchObject({ id: 'd1', ok: false, error: { code: 'not_connected' } });

      await fault('none');
      await client.next('status', (m) => m.status.ha === 'connected');
      await sleep(150);
      expect(provider.states().get('light.bedroom_ceiling')?.state).toBe('off');
      expect(client.of('states').some((m) => 'light.bedroom_ceiling' in m.changed)).toBe(false);
      client.close();
    });

    it('rate-limits command floods per connection', async () => {
      const client = await connect();
      await client.next('snapshot');
      for (let i = 0; i < 30; i++) client.send({ type: 'command', id: `r${i}`, command: { action: 'vacuum.locate', entityIds: ['vacuum.roborock_qv_35a'] } });
      await waitFor(() => client.of('command_result').length === 30);
      expect(client.of('command_result').filter((m) => !m.ok && m.error.code === 'rate_limited').length).toBeGreaterThan(0);
      client.close();
    });

    it('shows a rule from Home Assistant, with its description, and switches it off and on', async () => {
      const client = await connect();
      const { snapshot } = await client.next('snapshot');
      const rule = 'automation.heating_down_at_night';
      expect(snapshot.mapping.entities).toContainEqual(expect.objectContaining({ entityId: rule, role: 'automation', room: null }));
      expect(snapshot.states[rule]).toMatchObject({ state: 'on', attributes: { friendly_name: 'Heating down at night' } });
      client.send({ type: 'request', id: 'r1', request: { kind: 'automation_info', entityId: rule } });
      expect(await client.next('response', (m) => m.id === 'r1')).toMatchObject({ ok: true, data: { description: expect.stringContaining('23:00') } });
      client.send({ type: 'request', id: 'r2', request: { kind: 'automation_info', entityId: 'light.hall_ceiling' } });
      expect(await client.next('response', (m) => m.id === 'r2')).toMatchObject({ ok: false, error: { code: 'not_allowed' } });

      client.send({ type: 'command', id: 'r3', command: { action: 'automation.turn_off', entityIds: [rule] } });
      expect(await client.next('command_result', (m) => m.id === 'r3')).toEqual({ type: 'command_result', id: 'r3', ok: true });
      await client.next('states', (m) => m.changed[rule]?.state === 'off');
      client.send({ type: 'command', id: 'r4', command: { action: 'automation.turn_on', entityIds: [rule] } });
      await client.next('states', (m) => m.changed[rule]?.state === 'on');
      client.close();
    });

    it('serves favorites and room options on request', async () => {
      const client = await connect();
      client.send({ type: 'request', id: 'q1', request: { kind: 'media_favorites', entityId: 'media_player.living_room' } });
      const favorites = await client.next('response', (m) => m.id === 'q1');
      expect(favorites.ok && favorites.data).toEqual(expect.arrayContaining([expect.objectContaining({ title: 'Home Radio', media_content_id: 'FV:2/12' })]));
      // Thumbnails are proxied by key; unknown keys are not fetched.
      const thumbnail = (favorites as { data: { thumbnail: string }[] }).data[0]!.thumbnail;
      expect(thumbnail).toMatch(/^\/api\/media\/thumbnail\?entity=media_player\.living_room&key=[\w-]+$/);
      expect((await app.inject({ url: thumbnail, headers: { cookie } })).headers['content-type']).toContain('image/svg+xml');
      expect((await app.inject({ url: '/api/media/thumbnail?entity=media_player.living_room&key=nope', headers: { cookie } })).statusCode).toBe(404);
      client.send({ type: 'request', id: 'q2', request: { kind: 'media_favorites', entityId: 'media_player.bedroom_tv' } });
      expect(await client.next('response', (m) => m.id === 'q2')).toMatchObject({ ok: false, error: { code: 'not_allowed' } });
      client.send({ type: 'request', id: 'q3', request: { kind: 'vacuum_rooms', entityId: 'vacuum.roborock_qv_35a' } });
      const rooms = await client.next('response', (m) => m.id === 'q3');
      expect(rooms).toMatchObject({ ok: true, data: { method: 'clean_area' } });
      client.close();
    });

    it('browses the Spotify library and plays only what it listed', async () => {
      const client = await connect();
      await client.next('snapshot');
      const ask = async (id: string, request: unknown) => {
        client.send({ type: 'request', id, request });
        return client.next('response', (m) => m.id === id) as Promise<{ ok: boolean; data: LibraryPage; error?: { code: string } }>;
      };
      const root = await ask('l1', { kind: 'media_library', entityId: 'media_player.office' });
      expect(root.data.linked).toBe(true);
      // Translated and in Thuis' order.
      expect(root.data.items.map((i) => i.title).slice(0, 3)).toEqual(['Playlists', 'Recently played', 'Liked songs']);
      const playlists = await ask('l2', { kind: 'media_library', entityId: 'media_player.office', node: root.data.items[0]!.node });
      expect(playlists.data.title).toBe('Playlists');
      const party = playlists.data.items.find((i) => i.title === 'House Party')!;
      expect(party).toMatchObject({ kind: 'playlist', canPlay: true, canOpen: true });
      expect((await app.inject({ url: party.thumbnail!, headers: { cookie } })).headers['content-type']).toContain('image/svg+xml');

      // Folders the server never listed stay closed, even inside Spotify.
      expect(await ask('l3', { kind: 'media_library', entityId: 'media_player.office', node: { type: 'spotify://playlist', id: 'spotify://demo01/spotify:playlist:other' } })).toMatchObject({ ok: false, error: { code: 'not_allowed' } });
      expect(await ask('l4', { kind: 'media_library', entityId: 'media_player.office', node: { type: 'favorites', id: 'FV:2' } })).toMatchObject({ ok: false, error: { code: 'not_allowed' } });

      client.send({ type: 'command', id: 'p1', command: { action: 'media_player.play_media', entityIds: ['media_player.office'], data: { media_content_id: party.node.id, media_content_type: 'music' } } });
      expect(await client.next('command_result', (m) => m.id === 'p1')).toMatchObject({ ok: true });
      await waitFor(() => provider.states().get('media_player.office')?.attributes.media_playlist === 'House Party');
      expect(provider.states().get('media_player.office')?.state).toBe('playing');
      client.send({ type: 'command', id: 'p2', command: { action: 'media_player.play_media', entityIds: ['media_player.office'], data: { media_content_id: 'spotify://demo01/spotify:playlist:other', media_content_type: 'spotify://playlist' } } });
      expect(await client.next('command_result', (m) => m.id === 'p2')).toMatchObject({ ok: false, error: { code: 'not_allowed' } });

      // Search: the demo's own catalog stands in for Spotify's; what's found plays like the rest.
      expect(root.data.canSearch).toBe(true);
      const found = await ask('s1', { kind: 'media_search', entityId: 'media_player.office', query: 'seabright' });
      expect(found.data.items.map((i) => `${i.kind}: ${i.title} (${i.subtitle})`)).toEqual([
        'track: Long Shadows (Seabright)',
        'track: Morning Dew (Seabright)',
        'track: Tideline (Seabright)',
        'album: Coastlines (Seabright)',
        'playlist: Summer Evening in the Garden (Family)',
      ]);
      const tideline = found.data.items[2]!;
      client.send({ type: 'command', id: 'p3', command: { action: 'media_player.play_media', entityIds: ['media_player.office'], data: { media_content_id: tideline.node.id, media_content_type: 'music' } } });
      expect(await client.next('command_result', (m) => m.id === 'p3')).toMatchObject({ ok: true });
      await waitFor(() => provider.states().get('media_player.office')?.attributes.media_title === 'Tideline');
      expect(await ask('s2', { kind: 'media_search', entityId: 'media_player.office', query: ' ' })).toMatchObject({ ok: false, error: { code: 'bad_request' } });
      client.close();
    });

    it('plays a folder of tracks as one list, and adds to the queue', async () => {
      const speaker = 'media_player.bedroom';
      const client = await connect();
      await client.next('snapshot');
      const ask = async <T = LibraryPage>(id: string, request: unknown) => {
        client.send({ type: 'request', id, request });
        return client.next('response', (m) => m.id === id) as Promise<{ ok: boolean; data: T; error?: { code: string } }>;
      };
      const command = async (id: string, cmd: unknown) => {
        client.send({ type: 'command', id, command: cmd });
        return client.next('command_result', (m) => m.id === id);
      };
      const queue = () => ask<MediaQueue>(`q${Math.random()}`, { kind: 'media_queue', entityId: speaker });
      const state = () => provider.states().get(speaker)!;

      const root = await ask('t1', { kind: 'media_library', entityId: speaker });
      const top = root.data.items.find((i) => i.title === 'Your top tracks')!;
      const tracks = (await ask('t2', { kind: 'media_library', entityId: speaker, node: top.node })).data.items;
      expect(tracks).toHaveLength(8);
      // From the third track on; the ones before it come last.
      const order = [...tracks.slice(2), ...tracks.slice(0, 2)];
      expect(await command('t3', { action: 'media_player.play_tracks', entityIds: [speaker], data: { media_content_ids: order.map((t) => t.node.id) } })).toMatchObject({ ok: true });
      expect(state().attributes.media_title).toBe(tracks[2]!.title);
      expect(state().state).toBe('playing');
      // Another speaker joining in meanwhile doesn't cut the list short.
      expect(await command('t3b', { action: 'media_player.join', entityIds: [speaker], data: { group_members: ['media_player.office'] } })).toMatchObject({ ok: true });
      // The rest goes in after it, in the background.
      await waitFor(() => state().attributes.queue_size === 8, 3000, 'the whole list in the queue');
      const listed = (await queue()).data;
      expect(listed.items.map((i) => i.title)).toEqual(order.map((t) => t.title));
      expect(listed.current).toBe(0);
      // Tracks Thuis listed have their artwork.
      expect((await app.inject({ url: listed.items[1]!.thumbnail!, headers: { cookie } })).headers['content-type']).toContain('image/svg+xml');

      const [tideline] = (await ask('t4', { kind: 'media_search', entityId: speaker, query: 'tideline' })).data.items;
      expect(await command('t5', { action: 'media_player.play_media', entityIds: [speaker], data: { media_content_id: tideline!.node.id, media_content_type: 'music', enqueue: 'next' } })).toMatchObject({ ok: true });
      const album = (await ask('t6', { kind: 'media_search', entityId: speaker, query: 'coastlines' })).data.items.find((i) => i.kind === 'album')!;
      expect(await command('t7', { action: 'media_player.play_media', entityIds: [speaker], data: { media_content_id: album.node.id, media_content_type: 'music', enqueue: 'add' } })).toMatchObject({ ok: true });
      const grown = (await queue()).data;
      expect(grown.total).toBe(12);
      expect(grown.items[1]!.title).toBe('Tideline');
      expect(grown.items.slice(-3).map((i) => i.title)).toEqual(['Morning Dew', 'Long Shadows', 'Tideline']);
      // Still the first track: adding doesn't interrupt.
      expect(state().attributes.media_title).toBe(tracks[2]!.title);

      const at = (action: string, item: { position: number; key: string }) => ({ action, entityIds: [speaker], data: { queue_position: item.position, key: item.key } });
      expect(await command('t8', at('sonos.play_queue', grown.items[1]!))).toMatchObject({ ok: true });
      expect(state().attributes.media_title).toBe('Tideline');
      // The queue changed since: an item is only removed while it's still where the app saw it.
      expect(await command('t9', at('sonos.remove_from_queue', { position: 2, key: grown.items[3]!.key }))).toMatchObject({ ok: false, error: { code: 'invalid_params' } });
      expect(await command('t10', at('sonos.remove_from_queue', grown.items[3]!))).toMatchObject({ ok: true });
      const shorter = (await queue()).data;
      expect(shorter.total).toBe(11);
      expect(shorter.current).toBe(1);
      expect(shorter.items.map((i) => i.title)).not.toContain(grown.items[3]!.title);

      // Playing one track replaces the queue.
      expect(await command('t11', { action: 'media_player.play_media', entityIds: [speaker], data: { media_content_id: tideline!.node.id, media_content_type: 'music' } })).toMatchObject({ ok: true });
      expect((await queue()).data.total).toBe(1);
      // A list is only of tracks the server listed.
      expect(await command('t12', { action: 'media_player.play_tracks', entityIds: [speaker], data: { media_content_ids: [album.node.id] } })).toMatchObject({ ok: false, error: { code: 'not_allowed' } });
      expect(await ask('t13', { kind: 'media_queue', entityId: 'media_player.bedroom_tv' })).toMatchObject({ ok: false, error: { code: 'not_allowed' } });
      expect(await command('t14', { action: 'media_player.unjoin', entityIds: ['media_player.office'] })).toMatchObject({ ok: true });
      client.close();
    });
  });

  describe('images', () => {
    it('proxies artwork and maps of approved entities only', async () => {
      const art = await app.inject({ url: '/api/media/artwork/media_player.living_room?v=1', headers: { cookie } });
      expect(art.statusCode).toBe(200);
      expect(art.headers['content-type']).toContain('image/svg+xml');
      expect(art.headers['cache-control']).toBe('private, max-age=300');
      expect((await app.inject({ url: '/api/image/image.roborock_qv_35a_map', headers: { cookie } })).body).toContain('Demo map');
      expect((await app.inject({ url: '/api/media/artwork/media_player.bedroom_tv', headers: { cookie } })).statusCode).toBe(404);
      expect((await app.inject({ url: '/api/image/media_player.living_room', headers: { cookie } })).statusCode).toBe(404);
      expect((await app.inject({ url: '/api/media/artwork/media_player.living_room' })).statusCode).toBe(401);
    });
  });

  describe('mapping updates', () => {
    it('validates, saves and pushes a fresh snapshot', async () => {
      const client = await connect();
      await client.next('snapshot');
      const put = (payload: unknown) => app.inject({ method: 'PUT', url: '/api/mapping', headers: { cookie }, payload: payload as object });

      expect((await put({ version: 1, entities: [{ entityId: 'light.hall_ceiling', role: 'thermostat', room: 'hall' }] })).statusCode).toBe(400);
      const unknown = await put({ version: 1, entities: [{ entityId: 'light.attic', role: 'light', room: null }] });
      expect(unknown.statusCode).toBe(400);
      expect(unknown.json()).toMatchObject({ unknown: ['light.attic'] });

      const original = (await app.inject({ url: '/api/mapping', headers: { cookie } })).json<Mapping>();
      const res = await put({ version: 1, entities: [{ entityId: 'light.hall_ceiling', role: 'light', room: 'hall' }] });
      expect(res.statusCode).toBe(200);
      const snapshots = await waitFor(() => client.of('snapshot').length >= 2 && client.of('snapshot'));
      const latest: Snapshot = snapshots.at(-1)!.snapshot;
      expect(Object.keys(latest.states)).toEqual(['light.hall_ceiling']);
      expect(latest.capabilities.vacuumRooms).toBe('none');

      // Commands for entities that are no longer approved are refused.
      client.send({ type: 'command', id: 'm1', command: { action: 'light.turn_on', entityIds: ['light.office_desk_lamp'] } });
      expect(await client.next('command_result', (m) => m.id === 'm1')).toMatchObject({ ok: false, error: { code: 'not_allowed' } });

      expect((await put(original)).statusCode).toBe(200);
      client.close();
    });
  });

  describe('mapping with entities that have gone from Home Assistant', () => {
    it('keeps already mapped ones (so they never block saving), but refuses new unknown ones', async () => {
      const put = (payload: unknown) => app.inject({ method: 'PUT', url: '/api/mapping', headers: { cookie }, payload: payload as object });
      const original = (await app.inject({ url: '/api/mapping', headers: { cookie } })).json<Mapping>();
      const lamp = { entityId: 'light.hall_ceiling', role: 'light', room: 'hall' };
      expect((await put({ version: 1, entities: [lamp] })).statusCode).toBe(200);

      // The lamp is renamed in Home Assistant: its old id is gone.
      const without = new Map(provider.states());
      without.delete('light.hall_ceiling');
      const states = vi.spyOn(provider, 'states').mockReturnValue(without);
      try {
        const res = await put({ version: 1, entities: [lamp, { entityId: 'light.office_desk_lamp', role: 'light', room: 'office' }] });
        expect(res.statusCode).toBe(200);
        const unknown = await put({ version: 1, entities: [lamp, { entityId: 'light.attic', role: 'light', room: null }] });
        expect(unknown.json()).toMatchObject({ unknown: ['light.attic'] });
      } finally {
        states.mockRestore();
      }
      expect((await put(original)).statusCode).toBe(200);
    });
  });

  describe('ingress listener', () => {
    it('does not trust other addresses on the ingress port', async () => {
      const res = await fetch(`http://127.0.0.1:${ingressPort}/api/session`);
      expect(await res.json()).toEqual({ authenticated: false, authRequired: true, mode: 'demo' });
      expect((await fetch(`http://127.0.0.1:${ingressPort}/api/mapping`)).status).toBe(401);
      // The same app (and WebSocket) is served on the ingress port.
      const client = await TestClient.connect(wsUrl(ingressPort), { cookie });
      expect((await client.next('snapshot')).snapshot.status.mode).toBe('demo');
      client.close();
    });

    it('trusts only the Supervisor proxy, and only on the ingress listener', () => {
      const config = testConfig('/tmp', { INGRESS_PORT: '8098' });
      const request = (ip: string, tagged: boolean) => {
        const raw = { socket: { remoteAddress: ip } } as unknown as FastifyRequest['raw'];
        if (tagged) tagIngressRequest(raw);
        return { raw } as FastifyRequest;
      };
      expect(isIngressPeer(request('172.30.32.2', true), config)).toBe(true);
      expect(isIngressPeer(request('::ffff:172.30.32.2', true), config)).toBe(true);
      expect(isIngressPeer(request('172.30.32.2', false), config)).toBe(false);
      expect(isIngressPeer(request('192.168.1.20', true), config)).toBe(false);
      // Single-port setups use the INGRESS flag instead.
      expect(isIngressPeer(request('172.30.32.2', false), testConfig('/tmp', { INGRESS: 'true' }))).toBe(true);
      expect(isIngressPeer(request('172.30.32.2', false), testConfig('/tmp'))).toBe(false);
    });
  });

  describe('sessions', () => {
    it('lists sessions and logout invalidates the session and its sockets', async () => {
      const res = await login('10.0.0.8');
      const own = String(res.headers['set-cookie']).split(';')[0]!;
      const sessions = (await app.inject({ url: '/api/sessions', headers: { cookie: own } })).json<{ current: boolean }[]>();
      expect(sessions.filter((s) => s.current)).toHaveLength(1);

      const client = await connect({ cookie: own });
      await client.next('snapshot');
      const logout = await app.inject({ method: 'POST', url: '/api/logout', headers: { cookie: own } });
      expect(logout.json()).toMatchObject({ authenticated: false });
      expect(String(logout.headers['set-cookie'])).toContain('thuis_session=;');
      expect((await app.inject({ url: '/api/mapping', headers: { cookie: own } })).statusCode).toBe(401);
      await waitFor(() => client.closeCode === WS_CLOSE_UNAUTHORIZED);
      // Other sessions are unaffected.
      expect((await app.inject({ url: '/api/mapping', headers: { cookie } })).statusCode).toBe(200);
    });

    it('revokes another device', async () => {
      const other = String((await login('10.0.0.10')).headers['set-cookie']).split(';')[0]!;
      const { sessionId } = (await app.inject({ url: '/api/session', headers: { cookie: other } })).json<SessionInfo>();
      expect((await app.inject({ method: 'DELETE', url: `/api/sessions/${sessionId}`, headers: { cookie } })).statusCode).toBe(200);
      expect((await app.inject({ url: '/api/mapping', headers: { cookie: other } })).statusCode).toBe(401);
      expect((await app.inject({ method: 'DELETE', url: `/api/sessions/${sessionId}`, headers: { cookie } })).statusCode).toBe(404);
    });
  });
});

describe('static frontend and open demo', () => {
  let app: FastifyInstance;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    const web = path.join(tmp.dir, 'web');
    await mkdir(path.join(web, 'assets'), { recursive: true });
    await writeFile(path.join(web, 'index.html'), '<!doctype html><title>Thuis</title>');
    await writeFile(path.join(web, 'assets', 'app-abc123.js'), 'console.log(1)');
    await writeFile(path.join(web, 'sw.js'), '//sw');
    await writeFile(path.join(web, 'icon.png'), 'png');
    const config = testConfig(tmp.dir, { APP_PASSCODE: '', WEB_DIST: web });
    app = await buildApp({ config, provider: new DemoProvider({ tickMs: 0 }), logger: false });
  });

  afterAll(async () => {
    await app.close();
    await cleanup();
  });

  it('serves the app shell with CSP and revalidation, and SPA routes fall back to it', async () => {
    for (const url of ['/', '/settings']) {
      const res = await app.inject({ url });
      expect(res.statusCode).toBe(200);
      expect(res.body).toContain('<title>Thuis</title>');
      expect(res.headers['cache-control']).toBe('no-cache');
      expect(res.headers['content-security-policy']).toContain("script-src 'self'");
      expect(res.headers['content-security-policy']).toContain("frame-ancestors 'self'");
      // The GLB's embedded AO texture is read through a blob: URL (fetch in Chrome, <img> in Safari).
      expect(res.headers['content-security-policy']).toMatch(/connect-src [^;]*blob:/);
      expect(res.headers['content-security-policy']).toMatch(/img-src [^;]*blob:/);
    }
  });

  it('caches hashed assets forever and other files for a day', async () => {
    expect((await app.inject({ url: '/assets/app-abc123.js' })).headers['cache-control']).toBe('public, max-age=31536000, immutable');
    expect((await app.inject({ url: '/sw.js' })).headers['cache-control']).toBe('no-cache');
    expect((await app.inject({ url: '/icon.png' })).headers['cache-control']).toBe('public, max-age=86400');
    expect((await app.inject({ url: '/missing.png' })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/nope' })).statusCode).toBe(404);
  });

  it('runs without authentication in demo mode without a passcode', async () => {
    expect((await app.inject({ url: '/api/session' })).json()).toEqual({ authenticated: true, authRequired: false, mode: 'demo' });
    expect((await app.inject({ url: '/api/discovery' })).statusCode).toBe(200);
  });
});
