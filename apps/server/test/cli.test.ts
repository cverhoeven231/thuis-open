/**
 * The `thuis` command line tool (scripts/thuis): its offline checks and
 * previews, the published JSON Schemas and examples, and the API client
 * against a real server.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { DEMO_PLAN, planRooms, type DiscoveryResult, type HomePlan, type Mapping } from '@thuis/shared';
import { buildApp } from '../src/app';
import { mappingJsonSchema } from '../src/mapping/schema';
import { planJsonSchema } from '../src/plan/schema';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import { withSession, ApiError } from '../../../scripts/thuis/api';
import { findRooms, looseEnds, previewSvg, reviewMapping, roomsLost, validatePlan } from '../../../scripts/thuis/lib';
import { tempDir, testConfig } from './helpers';

const root = path.resolve(__dirname, '../../..');
const readJson = <T>(file: string): T => JSON.parse(readFileSync(path.join(root, file), 'utf8')) as T;
const clone = <T>(v: T): T => structuredClone(v);

describe('published schemas and examples', () => {
  it('keeps docs/schema in step with the server (npm run thuis -- schema plan|mapping --out …)', () => {
    expect(readJson('docs/schema/plan.schema.json')).toEqual(planJsonSchema());
    expect(readJson('docs/schema/mapping.schema.json')).toEqual(mappingJsonSchema());
  });

  it('ships examples that are valid and need no fixing', () => {
    for (const file of ['examples/plans/studio.json', 'examples/plans/apartment.json', 'examples/plans/demo-house.json']) {
      const report = validatePlan(readJson(file));
      expect(report.errors, file).toEqual([]);
      expect(report.warnings, file).toEqual([]);
    }
    expect(readJson('examples/plans/demo-house.json')).toEqual(DEMO_PLAN);
  });
});

describe('plan validate', () => {
  it('reports what the server would refuse', () => {
    const bad = clone(DEMO_PLAN) as HomePlan;
    bad.floors[0]!.openings[0]!.wallId = 'missing';
    bad.floors[1]!.rooms[0]!.id = 'living';
    const report = validatePlan(bad);
    expect(report.plan).toBeNull();
    expect(report.errors.join('\n')).toMatch(/does not exist/);
    expect(report.errors.join('\n')).toMatch(/room living appears twice/);
  });

  it('points out corners that almost meet, spaces without a room and floors inside each other', () => {
    const plan = clone(DEMO_PLAN) as HomePlan;
    const ground = plan.floors[0]!;
    // Pull one corner 6 cm away from the wall it should meet.
    ground.walls.find((w) => w.id === 'gf-toilet-s')!.a = [0.06, 2.8];
    plan.floors[1]!.rooms = plan.floors[1]!.rooms.filter((r) => r.id !== 'office');
    plan.floors[1]!.elevation = 2;
    const report = validatePlan(plan);
    expect(report.errors).toEqual([]);
    const text = report.warnings.join('\n');
    expect(text).toMatch(/end a of wall gf-toilet-s stops 0\.06 m from wall gf-ext-w/);
    expect(text).toMatch(/floor first: an enclosed space of 23 m² .* has no room/);
    expect(text).toMatch(/floor first: elevation 2 m is inside ground/);
  });

  it('leaves free-standing wall ends alone', () => {
    // The demo kitchen's half wall ends in the middle of the room on purpose.
    expect(looseEnds(DEMO_PLAN.floors[0]!)).toEqual([]);
  });
});

describe('plan find-rooms', () => {
  it('finds every enclosed space without a room, with its outline', () => {
    const plan = clone(DEMO_PLAN) as HomePlan;
    plan.floors[1]!.rooms = [];
    const spaces = findRooms(plan);
    expect(spaces.filter((s) => s.floorId === 'first').map((s) => s.area).sort((a, b) => a - b)).toEqual([8.4, 10.2, 11.4, 23, 27]);
    expect(findRooms(DEMO_PLAN)).toEqual([]);
  });
});

describe('plan push guard', () => {
  it('lists devices whose room the new plan would drop', () => {
    const mapping: Mapping = {
      version: 1,
      entities: [
        { entityId: 'light.kitchen_spots', role: 'light', room: 'kitchen' },
        { entityId: 'light.office_lamp', role: 'light', room: 'office' },
        { entityId: 'weather.home', role: 'weather', room: null },
      ],
      vacuumRooms: [{ room: 'office', segmentId: 3 }],
      updatedAt: '',
    };
    const studio = readJson<HomePlan>('examples/plans/studio.json');
    expect(roomsLost(mapping, studio)).toEqual({
      entities: [
        { entityId: 'light.kitchen_spots', room: 'kitchen' },
        { entityId: 'light.office_lamp', room: 'office' },
      ],
      vacuumRooms: ['office'],
    });
    expect(roomsLost(mapping, DEMO_PLAN)).toEqual({ entities: [], vacuumRooms: [] });
  });
});

describe('plan preview', () => {
  it('draws every floor with its rooms, wall lengths and the north arrow', () => {
    const svg = previewSvg(DEMO_PLAN);
    expect(svg.startsWith('<svg')).toBe(true);
    for (const text of ['Ground floor', 'First floor', 'Living room', 'kids-room · 11.4 m²', 'up = 180°', '>8</text>']) expect(svg).toContain(text);
    expect(previewSvg(DEMO_PLAN, { dimensions: false })).not.toContain('class="dim"');
  });

  it('says so for an empty plan', () => {
    expect(previewSvg({ ...DEMO_PLAN, floors: [] })).toContain('nothing drawn yet');
  });
});

describe('API client', () => {
  let app: FastifyInstance;
  let url: string;
  let cleanup: () => Promise<void>;

  beforeAll(async () => {
    const tmp = await tempDir();
    cleanup = tmp.cleanup;
    app = await buildApp({
      config: testConfig(tmp.dir),
      provider: new DemoProvider({ tickMs: 0, commandDelayMs: [0, 0] }),
      logger: false,
      tailscale: null,
    });
    await app.listen({ port: 0, host: '127.0.0.1' });
    url = `http://127.0.0.1:${(app.server.address() as { port: number }).port}`;
  });

  afterAll(async () => {
    await app.close();
    await cleanup();
  });

  it('refuses without the passcode and with a wrong one', async () => {
    await expect(withSession({ url }, (call) => call('GET', '/api/plan'))).rejects.toThrow(/THUIS_PASSCODE/);
    await expect(withSession({ url, passcode: 'nope-nope' }, (call) => call('GET', '/api/plan'))).rejects.toMatchObject({ status: 401 });
  });

  it('pushes a plan and a mapping, then signs out again', async () => {
    const conn = { url, passcode: '246810' };
    const apartment = readJson<HomePlan>('examples/plans/apartment.json');
    const saved = await withSession(conn, (call) => call<HomePlan>('PUT', '/api/plan', apartment));
    expect(planRooms(saved).map((r) => r.id)).toContain('balcony');

    const suggestion = await withSession(conn, async (call) => (await call<DiscoveryResult>('GET', '/api/discovery')).suggestion);
    const rooms = new Set(planRooms(saved).map((r) => r.id));
    expect(suggestion.entities.every((e) => e.room === null || rooms.has(e.room))).toBe(true);
    const mapping = await withSession(conn, (call) => call<Mapping>('PUT', '/api/mapping', suggestion));
    expect(mapping.entities.length).toBe(suggestion.entities.length);

    // Every command signed out: no session is left behind.
    const sessions = await withSession(conn, (call) => call<Array<{ current: boolean }>>('GET', '/api/sessions'));
    expect(sessions.filter((s) => !s.current)).toEqual([]);
  });

  it('reviews a mapping against the plan and Home Assistant before it is pushed', async () => {
    const conn = { url, passcode: '246810' };
    const { discovery, plan } = await withSession(conn, async (call) => ({
      discovery: await call<DiscoveryResult>('GET', '/api/discovery'),
      plan: await call<HomePlan>('GET', '/api/plan'),
    }));
    const mapping = clone(discovery.suggestion);
    const light = mapping.entities.find((e) => e.role === 'light' && e.room)!;
    light.room = 'attic';
    mapping.entities.push({ entityId: 'light.not_there', role: 'light', room: null });
    mapping.entities.find((e) => e.role === 'thermostat')!.room = null;
    const review = reviewMapping(mapping, { plan, discovery });
    expect(review.errors.join('\n')).toMatch(/light\.not_there: not in Home Assistant/);
    expect(review.errors.join('\n')).toMatch(new RegExp(`${light.entityId}: room attic is not in the floor plan`));
    expect(review.warnings.join('\n')).toMatch(/\(thermostat\) has no room; its Home Assistant area is/);
    expect(reviewMapping(discovery.suggestion, { plan, discovery }).errors).toEqual([]);
  });

  it('explains a refused plan with the server’s details', async () => {
    const bad = { ...DEMO_PLAN, version: 2 };
    const error = await withSession({ url, passcode: '246810' }, (call) => call('PUT', '/api/plan', bad)).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(400);
    expect((error as ApiError).message).toMatch(/Invalid floor plan[\s\S]*version/);
  });

  it('says clearly when the server is not there', async () => {
    await expect(withSession({ url: 'http://127.0.0.1:9' }, (call) => call('GET', '/api/plan'))).rejects.toThrow(/Can't reach/);
  });
});
