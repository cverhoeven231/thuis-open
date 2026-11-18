import { readdir, utimes } from 'node:fs/promises';
import type { Server } from 'node:http';
import path from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { DEMO_PLAN, type HomePlan, type Mapping, type PlanFloor } from '@thuis/shared';
import { buildApp } from '../src/app';
import { closeServer, listenRemote } from '../src/ingress';
import { parsePlan } from '../src/plan/schema';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import { tempDir, testConfig, TestClient } from './helpers';

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const errors = (input: unknown) => {
  const result = parsePlan(input);
  return result.ok ? [] : result.errors;
};

describe('parsePlan', () => {
  it('accepts the demo plan as it is', () => {
    expect(parsePlan(DEMO_PLAN)).toEqual({ ok: true, plan: DEMO_PLAN });
    // And what it gives back again.
    const once = parsePlan(clone(DEMO_PLAN));
    expect(once.ok && parsePlan(once.plan)).toEqual(once);
  });

  it('tidies: millimetres, a bearing within a turn, door defaults, unknown keys dropped', () => {
    const plan = clone(DEMO_PLAN) as HomePlan & { extra?: unknown };
    plan.extra = 'x';
    plan.northBearing = -90;
    plan.floors[0]!.walls[0]!.a = [0.00049, 0.12345];
    delete plan.floors[0]!.openings[0]!.hinge;
    const result = parsePlan(plan);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect('extra' in result.plan).toBe(false);
    expect(result.plan.northBearing).toBe(270);
    expect(result.plan.floors[0]!.walls[0]!.a).toEqual([0, 0.123]);
    expect(result.plan.floors[0]!.openings[0]).toMatchObject({ type: 'door', hinge: 'start' });
  });

  it('rejects a room id used on two floors (devices are mapped to room ids)', () => {
    const plan = clone(DEMO_PLAN);
    plan.floors[1]!.rooms[0]!.id = 'living';
    expect(errors(plan)).toEqual([expect.stringContaining('room living appears twice')]);
  });

  it('rejects openings in walls that are not there, and twice-used ids', () => {
    const plan = clone(DEMO_PLAN);
    plan.floors[0]!.openings[0]!.wallId = 'nowhere';
    expect(errors(plan)).toEqual([expect.stringContaining('is in a wall that does not exist')]);
    const twice = clone(DEMO_PLAN);
    twice.floors[0]!.walls[1]!.id = twice.floors[0]!.walls[0]!.id;
    expect(errors(twice).some((e) => e.includes('appears twice'))).toBe(true);
    const floors = clone(DEMO_PLAN);
    floors.floors[1]!.id = 'ground';
    expect(errors(floors).some((e) => e.includes('floor ground appears twice'))).toBe(true);
  });

  it('rejects bad room outlines and coordinates', () => {
    const outline = (polygon: unknown) => {
      const plan = clone(DEMO_PLAN) as unknown as { floors: Array<{ rooms: Array<{ polygon: unknown }> }> };
      plan.floors[0]!.rooms[0]!.polygon = polygon;
      return errors(plan);
    };
    expect(outline([[0, 0], [1, 1]])).toEqual([expect.stringContaining('at least three corners')]);
    expect(outline([[0, 0], [1, 1], [Number.NaN, 2]])).not.toEqual([]);
    expect(outline([[0, 0], [1, 1], [5000, 2]])).not.toEqual([]);
    expect(outline([[0, 0], [1, 1], ['a', 2]])).not.toEqual([]);
    expect(outline(Array.from({ length: 300 }, (_, i) => [i / 10, (i % 7) / 10]))).not.toEqual([]);
    // Not drawn yet is fine.
    expect(outline([])).toEqual([]);
  });

  it('rejects other nonsense', () => {
    const plan = clone(DEMO_PLAN) as unknown as Record<string, never> & { floors: Array<Record<string, unknown>> };
    expect(errors({ ...DEMO_PLAN, version: 2 })).not.toEqual([]);
    expect(errors({ ...DEMO_PLAN, floors: [{ ...DEMO_PLAN.floors[0], id: 'Ground Floor' }] })).not.toEqual([]);
    const room = { ...DEMO_PLAN.floors[0]!.rooms[0]!, type: 'ballroom' };
    expect(errors({ ...DEMO_PLAN, floors: [{ ...DEMO_PLAN.floors[0], rooms: [room] }] })).not.toEqual([]);
    const window = { ...DEMO_PLAN.floors[0]!.openings[1]!, sill: 2.5, head: 2 };
    expect(errors({ ...DEMO_PLAN, floors: [{ ...DEMO_PLAN.floors[0], openings: [window] }] })).toEqual([
      expect.stringContaining('top of an opening must be above its bottom'),
    ]);
    expect(plan.floors).toHaveLength(2);
    expect(errors(null)).not.toEqual([]);
  });
});

const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4b30000000049454e44ae426082', 'hex');
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(32, 1)]);
const WEBP = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0x20, 0, 0, 0]), Buffer.from('WEBPVP8 '), Buffer.alloc(24, 2)]);
const GIF = Buffer.from('GIF89a' + 'x'.repeat(30));

describe('the floor plan over the API', () => {
  let app: FastifyInstance;
  let remote: Server;
  let cleanup: () => Promise<void>;
  let dataDir: string;
  let cookie: string;
  let port: number;
  let remotePort: number;

  const put = (url: string, payload: unknown) => app.inject({ method: 'PUT', url, headers: { cookie }, payload: payload as object });
  const upload = (body: Buffer, type = 'image/png') => app.inject({ method: 'POST', url: '/api/plan/images', headers: { cookie, 'content-type': type }, payload: body });
  const connect = () => TestClient.connect(`ws://127.0.0.1:${port}/api/ws`, { cookie, origin: `http://127.0.0.1:${port}` });

  beforeAll(async () => {
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    dataDir = tmp.dir;
    app = await buildApp({
      config: testConfig(tmp.dir, { REMOTE_PORT: '18096' }),
      provider: new DemoProvider({ tickMs: 0, commandDelayMs: [0, 0] }),
      logger: false,
      tailscale: null,
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    port = (app.server.address() as { port: number }).port;
    remote = await listenRemote(app, 0);
    remotePort = (remote.address() as { port: number }).port;
    const login = await app.inject({ method: 'POST', url: '/api/login', payload: { passcode: '246810' } });
    cookie = String(login.headers['set-cookie']).split(';')[0]!;
  });

  afterAll(async () => {
    await app.close();
    await closeServer(remote);
    await cleanup();
  });

  it('serves the demo house to signed-in devices', async () => {
    expect((await app.inject({ url: '/api/plan' })).statusCode).toBe(401);
    const res = await app.inject({ url: '/api/plan', headers: { cookie } });
    expect(res.statusCode).toBe(200);
    expect(res.json<HomePlan>()).toEqual(DEMO_PLAN);
  });

  it('refuses an invalid plan and keeps the old one', async () => {
    const bad = clone(DEMO_PLAN);
    bad.floors[0]!.openings[0]!.wallId = 'nowhere';
    const res = await put('/api/plan', bad);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ error: 'Invalid floor plan', details: [expect.stringContaining('in a wall that does not exist')] });
    expect((await put('/api/plan', { version: 1, floors: 'not floors' })).statusCode).toBe(400);
    expect((await app.inject({ url: '/api/plan', headers: { cookie } })).json()).toEqual(DEMO_PLAN);
  });

  it('refuses a mapping with rooms that are not in the plan', async () => {
    const res = await put('/api/mapping', { version: 1, entities: [{ entityId: 'light.hall_ceiling', role: 'light', room: 'attic' }] });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toMatchObject({ details: ['room attic is not in the floor plan'] });
    const vacuum = await put('/api/mapping', { version: 1, entities: [], vacuumRooms: [{ room: 'attic', areaId: 'attic' }] });
    expect(vacuum.statusCode).toBe(400);
  });

  it('saving a plan without a room takes it out of the mapping and the vacuum rooms, and tells every device', async () => {
    const before = (await app.inject({ url: '/api/mapping', headers: { cookie } })).json<Mapping>();
    expect(before.entities.some((e) => e.room === 'kitchen')).toBe(true);
    expect(before.vacuumRooms?.some((t) => t.room === 'kitchen')).toBe(true);
    const client = await connect();
    await client.next('snapshot');

    // The kitchen becomes part of a bigger living room.
    const plan = clone(DEMO_PLAN);
    const ground = plan.floors[0]!;
    ground.rooms = ground.rooms.filter((r) => r.id !== 'kitchen');
    const res = await put('/api/plan', plan);
    expect(res.statusCode).toBe(200);
    const saved = res.json<HomePlan>();
    expect(saved.updatedAt).not.toBe(DEMO_PLAN.updatedAt);

    const message = await client.next('plan');
    expect(message.plan).toEqual(saved);
    const snapshot = (await client.next('snapshot', (m) => !m.snapshot.mapping.entities.some((e) => e.room === 'kitchen'))).snapshot;
    expect(snapshot.plan).toEqual(saved);
    // Kept, without a room.
    expect(snapshot.mapping.entities.find((e) => e.entityId === 'light.kitchen_spots')).toMatchObject({ room: null });
    expect(snapshot.mapping.vacuumRooms?.map((t) => t.room).sort()).toEqual(['hall', 'living']);
    expect((await app.inject({ url: '/api/mapping', headers: { cookie } })).json<Mapping>().entities.length).toBe(before.entities.length);
    client.close();

    // The robot drives on the new plan too.
    expect((await put('/api/plan', DEMO_PLAN)).statusCode).toBe(200);
  });

  it('takes tracing images by their bytes (PNG, JPEG, WebP), not by what the browser says', async () => {
    const png = await upload(PNG);
    expect(png.statusCode).toBe(200);
    const { imageId } = png.json<{ imageId: string }>();
    expect(imageId).toMatch(/^[a-f0-9]{32}$/);
    expect((await upload(JPEG, 'image/jpeg')).statusCode).toBe(200);
    expect((await upload(WEBP, 'image/webp')).statusCode).toBe(200);
    // A JPEG labelled as PNG is still a JPEG.
    expect((await upload(JPEG, 'image/png')).statusCode).toBe(200);
    expect((await upload(GIF, 'image/png')).statusCode).toBe(415);
    expect((await upload(Buffer.alloc(0), 'image/png')).statusCode).toBe(415);
    expect((await upload(GIF, 'image/gif')).statusCode).toBe(415);
    // Larger than the API's usual body limit is fine for an image.
    expect((await upload(Buffer.concat([PNG, Buffer.alloc(2 * 1024 * 1024)]))).statusCode).toBe(200);

    const back = await app.inject({ url: `/api/plan/images/${imageId}`, headers: { cookie } });
    expect(back.statusCode).toBe(200);
    expect(back.headers['content-type']).toBe('image/png');
    expect(back.headers['cache-control']).toContain('immutable');
    expect(back.rawPayload.equals(PNG)).toBe(true);
    expect((await app.inject({ url: `/api/plan/images/${imageId}` })).statusCode).toBe(401);
    expect((await app.inject({ url: '/api/plan/images/../../plan.json', headers: { cookie } })).statusCode).toBe(404);
    expect((await app.inject({ url: `/api/plan/images/${'0'.repeat(32)}`, headers: { cookie } })).statusCode).toBe(404);
  });

  it('keeps the images a floor uses (and fresh uploads), and removes the rest when the plan is saved', async () => {
    const dir = path.join(dataDir, 'demo', 'plan-images');
    const used = (await upload(PNG)).json<{ imageId: string }>().imageId;
    const unused = (await upload(JPEG, 'image/jpeg')).json<{ imageId: string }>().imageId;
    const plan = clone(DEMO_PLAN);
    const background: PlanFloor['background'] = { imageId: used, width: 1, height: 1, scale: 0.01, origin: [0, 10], rotation: 0, opacity: 0.5 };
    plan.floors[0]!.background = background;

    // Just uploaded: kept even though no floor uses it yet.
    expect((await put('/api/plan', plan)).statusCode).toBe(200);
    expect((await readdir(dir)).some((f) => f.startsWith(unused))).toBe(true);

    // Older ones that nothing uses go.
    const anHourAgo = new Date(Date.now() - 3600_000);
    for (const file of await readdir(dir)) await utimes(path.join(dir, file), anHourAgo, anHourAgo);
    expect((await put('/api/plan', plan)).statusCode).toBe(200);
    await expect.poll(async () => (await readdir(dir)).map((f) => f.slice(0, 32))).toEqual([used]);
    expect((await app.inject({ url: `/api/plan/images/${unused}`, headers: { cookie } })).statusCode).toBe(404);
    expect((await app.inject({ url: '/api/plan', headers: { cookie } })).json<HomePlan>().floors[0]!.background).toEqual(background);
    expect((await put('/api/plan', DEMO_PLAN)).statusCode).toBe(200);
  });

  it('changes the plan only at home, not remotely', async () => {
    const away = (url: string, init: RequestInit = {}) =>
      fetch(`http://127.0.0.1:${remotePort}${url}`, {
        ...init,
        headers: { 'x-forwarded-for': '100.101.102.103', 'x-forwarded-host': 'thuis.tail1234.ts.net', ...(init.headers as Record<string, string>) },
      });
    const login = await away('/api/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ passcode: '246810' }) });
    const remoteCookie = login.headers.get('set-cookie')!.split(';')[0]!;
    // Reading it is fine (the app needs it to show the home).
    expect((await away('/api/plan', { headers: { cookie: remoteCookie } })).status).toBe(200);
    const putAway = await away('/api/plan', { method: 'PUT', headers: { cookie: remoteCookie, 'content-type': 'application/json' }, body: JSON.stringify(DEMO_PLAN) });
    expect(putAway.status).toBe(403);
    const uploadAway = await away('/api/plan/images', { method: 'POST', headers: { cookie: remoteCookie, 'content-type': 'image/png' }, body: PNG });
    expect(uploadAway.status).toBe(403);
  });
});
