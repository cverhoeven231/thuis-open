import { describe, expect, it } from 'vitest';
import {
  DEMO_PLAN,
  emptyPlan,
  mapToPlan,
  planToMap,
  type HassEntity,
  type HomePlan,
  type PlanFloor,
  type RobotPose,
  type VacuumMapCalibration,
} from '@thuis/shared';
import { silentLogger } from '../src/logger';
import { autoCalibrate, findRobot, newRoute, robotOnPlan } from '../src/vacuum/mapImage';
import { decodePng, type RgbaImage } from '../src/vacuum/png';
import { calibrationSchema, VacuumMapStore, vacuumMapFile } from '../src/vacuum/store';
import { PROBLEMS, RobotTracker } from '../src/vacuum/tracker';
import { tempDir, waitFor } from './helpers';
import { drawRobotMap, encodePng } from './mapFixture';

const GROUND = DEMO_PLAN.floors.find((f) => f.id === 'ground')!;
const FIRST = DEMO_PLAN.floors.find((f) => f.id === 'first')!;

/** How the robot's own map lies on the demo plan: a quarter turn, the house half a metre in from the corner. */
const TRUE: VacuumMapCalibration = {
  image: [904, 744],
  pxPerMetre: 80,
  rotation: 90,
  scale: 1,
  offset: [-0.65, -0.65],
  auto: false,
  updatedAt: '',
};
/** Docked against the living room's west wall, facing into the room. */
const DOCKED = { at: [0.35, 5.2] as [number, number], heading: 0 };

const MAP_PNG = encodePng(drawRobotMap(GROUND, TRUE, DOCKED));

describe('robot map image', () => {
  const image = decodePng(MAP_PNG);

  it('decodes the PNG it is given', () => {
    expect([image.width, image.height]).toEqual([904, 744]);
    // Outside the map is transparent.
    expect(image.data[3]).toBe(0);
  });

  it('finds the robot and which way it faces', () => {
    const robot = findRobot(image)!;
    const [x, y] = planToMap(TRUE, DOCKED.at);
    expect(robot.x).toBeCloseTo(x, -1);
    expect(robot.y).toBeCloseTo(y, -1);
    expect(robot.radius).toBeGreaterThan(20);
    expect(robot.radius).toBeLessThan(30);
    // Facing +x on the plan is facing down the map (−90°, y up) after the quarter turn.
    expect(Math.abs(robot.heading + Math.PI / 2)).toBeLessThan(0.25);
  });

  it('places the map on the plan by itself: a quarter turn, at the robot’s own scale, on the floor it is given', async () => {
    const t = performance.now();
    const fit = (await autoCalibrate(image, GROUND))!;
    expect(performance.now() - t).toBeLessThan(2000);
    expect(fit.fit).toBeGreaterThan(0.9);
    expect(fit.margin).toBeGreaterThan(0.015);
    expect(fit.calibration).toMatchObject({ image: [904, 744], pxPerMetre: 80, scale: 1, auto: true, floorId: 'ground' });
    expect(Math.abs(fit.calibration.rotation - 90)).toBeLessThanOrEqual(1);
    expect(fit.calibration.offset[0]).toBeCloseTo(-0.65, 1);
    expect(fit.calibration.offset[1]).toBeCloseTo(-0.65, 1);

    const pose = robotOnPlan(fit.calibration, findRobot(image)!);
    expect(pose.x).toBeCloseTo(DOCKED.at[0], 1);
    expect(pose.y).toBeCloseTo(DOCKED.at[1], 1);
    expect(Math.abs(pose.heading)).toBeLessThan(0.1);
  });

  it('finds nothing to match on a floor without rooms', async () => {
    const bare: PlanFloor = { ...GROUND, rooms: [] };
    expect(await autoCalibrate(image, bare)).toBeNull();
  });

  it('turns map pixels into plan metres and back', () => {
    const c: VacuumMapCalibration = {
      image: [100, 100],
      pxPerMetre: 80,
      rotation: 90,
      scale: 1,
      offset: [-1, -2],
      auto: false,
      updatedAt: '',
    };
    // 80 px right is one metre along +x of the map, which a quarter turn makes +y on the plan.
    const [x, y] = mapToPlan(c, [80, 0]);
    expect(x).toBeCloseTo(-1);
    expect(y).toBeCloseTo(-1);
    const back = planToMap({ ...c, rotation: 37, scale: 1.04 }, mapToPlan({ ...c, rotation: 37, scale: 1.04 }, [123, 456]));
    expect(back[0]).toBeCloseTo(123);
    expect(back[1]).toBeCloseTo(456);
  });
});

function blank(width: number, height: number): RgbaImage {
  return { width, height, data: new Uint8Array(width * height * 4) };
}

function drawPath(img: RgbaImage, points: Array<[number, number]>) {
  for (let i = 1; i < points.length; i++) {
    const [ax, ay] = points[i - 1]!;
    const [bx, by] = points[i]!;
    const n = Math.max(Math.abs(bx - ax), Math.abs(by - ay));
    for (let k = 0; k <= n; k++) {
      const x = Math.round(ax + ((bx - ax) * k) / n);
      const y = Math.round(ay + ((by - ay) * k) / n);
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) img.data.set([147, 194, 238, 255], ((y + oy) * img.width + x + ox) * 4);
      }
    }
  }
}

describe('the route between two maps', () => {
  it('follows the newly drawn path from the old position to the new one', () => {
    const prev = blank(300, 300);
    const next = blank(300, 300);
    drawPath(prev, [[20, 20], [60, 20]]);
    drawPath(next, [[20, 20], [60, 20], [250, 20], [250, 250]]);
    const route = newRoute(prev, next, [60, 20], [250, 250])!;
    expect(route).not.toBeNull();
    // Along the top, then down the right side: it passes the corner.
    expect(route.some(([x, y]) => x > 235 && y < 35)).toBe(true);
    expect(route[0]![0]).toBeLessThan(100);
    expect(route.at(-1)![1]).toBeGreaterThan(200);
  });

  it('gives up when nothing new connects the two positions', () => {
    const prev = blank(200, 200);
    const next = blank(200, 200);
    drawPath(next, [[150, 150], [190, 150]]);
    expect(newRoute(prev, next, [10, 10], [180, 150])).toBeNull();
  });
});

describe('RobotTracker', () => {
  const entity = (entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntity => ({
    entity_id,
    state,
    attributes,
    last_changed: '',
    last_updated: '',
  });
  const map = (state = '2026-10-10T13:28:40Z') => entity('image.robot_map', state, { entity_picture: `/api/image_proxy/image.robot_map?token=x&s=${state}` });

  function tracker(options: { plan: () => HomePlan; png?: () => Buffer; vacuumRooms?: () => string[] }) {
    const poses: Array<RobotPose | null> = [];
    const store = new VacuumMapStore(null);
    const robot = new RobotTracker({
      store,
      fetchImage: async () => ({ contentType: 'image/png', body: (options.png ?? (() => MAP_PNG))() }),
      logger: silentLogger,
      onPose: (pose) => poses.push(pose),
      plan: options.plan,
      vacuumRooms: options.vacuumRooms,
    });
    return { robot, poses };
  }

  it('places the docked robot on the plan from its map and remembers its dock', async () => {
    const { robot, poses } = tracker({ plan: () => DEMO_PLAN });
    robot.update(entity('vacuum.robot', 'docked'), map());
    const status = await robot.status();
    expect(status.calibration).toMatchObject({ auto: true, floorId: 'ground' });
    expect(status.problem).toBeNull();
    expect(status.image).toMatchObject({ width: 904, height: 744 });
    expect(status.image?.url).toMatch(/^\/api\/image\/image\.robot_map\?v=/);
    const pose = poses.at(-1)!;
    expect(pose).toMatchObject({ docked: true, simulated: false, room: 'living', floorId: 'ground' });
    expect(pose.x).toBeCloseTo(0.35, 1);
    expect(pose.y).toBeCloseTo(5.2, 1);
    // Docked against a wall: the heading snaps to a quarter turn.
    expect(pose.heading).toBe(0);
    expect(pose.dock).toEqual({ x: pose.x, y: pose.y, heading: 0 });

    // It leaves the dock: same map, not docked any more.
    robot.update(entity('vacuum.robot', 'cleaning'), map());
    expect(poses.at(-1)).toMatchObject({ docked: false, dock: pose.dock });
  });

  it('follows the robot into another room on the next map', async () => {
    const { robot, poses } = tracker({ plan: () => DEMO_PLAN, png: () => (cleaning ? KITCHEN_PNG : MAP_PNG) });
    let cleaning = false;
    const KITCHEN_PNG = encodePng(drawRobotMap(GROUND, TRUE, { at: [5.5, 2], heading: Math.PI / 2 }));
    robot.update(entity('vacuum.robot', 'docked'), map());
    await robot.status();
    cleaning = true;
    robot.update(entity('vacuum.robot', 'cleaning'), map('2026-10-10T13:29:10Z'));
    const pose = await waitFor(() => poses.at(-1)?.docked === false && poses.at(-1)?.x !== poses[0]?.x && poses.at(-1));
    expect(pose).toMatchObject({ docked: false, room: 'kitchen', floorId: 'ground' });
    expect(pose.x).toBeCloseTo(5.5, 1);
    expect(pose.y).toBeCloseTo(2, 1);
  });

  it('places the map again when the plan is redrawn, but leaves one aligned by hand', async () => {
    let plan: HomePlan = DEMO_PLAN;
    const { robot, poses } = tracker({ plan: () => plan });
    robot.update(entity('vacuum.robot', 'docked'), map());
    await robot.status();
    // The whole house drawn two metres further to the right.
    const shift = (floor: PlanFloor): PlanFloor => ({
      ...floor,
      walls: floor.walls.map((w) => ({ ...w, a: [w.a[0] + 2, w.a[1]], b: [w.b[0] + 2, w.b[1]] })),
      rooms: floor.rooms.map((r) => ({ ...r, polygon: r.polygon.map(([x, y]) => [x + 2, y] as [number, number]) })),
    });
    plan = { ...DEMO_PLAN, floors: DEMO_PLAN.floors.map(shift) };
    await robot.planChanged();
    expect(poses.at(-1)!.x).toBeCloseTo(2.35, 1);
    expect(poses.at(-1)!.room).toBe('living');

    // By hand: it stays where it was put, wherever the plan moves.
    const manual = { ...TRUE, offset: [1.35, -0.65] as [number, number], floorId: 'ground', updatedAt: '2026-10-10T14:00:00Z' };
    await robot.setCalibration(manual);
    plan = DEMO_PLAN;
    await robot.planChanged();
    expect((await robot.status()).calibration).toEqual(manual);
    expect(poses.at(-1)!.x).toBeCloseTo(2.35, 1);
  });

  it('uses the floor of the vacuum’s rooms', async () => {
    // A map of the first floor, with the vacuum set up for the bedroom and office up there.
    const firstMap = encodePng(drawRobotMap(FIRST, TRUE, { at: [5.5, 7], heading: 0 }));
    const { robot, poses } = tracker({ plan: () => DEMO_PLAN, png: () => firstMap, vacuumRooms: () => ['bedroom', 'office'] });
    robot.update(entity('vacuum.robot', 'cleaning'), map());
    expect((await robot.status()).calibration).toMatchObject({ floorId: 'first' });
    expect(poses.at(-1)).toMatchObject({ room: 'bedroom', floorId: 'first' });
  });

  it('shows no position without a floor plan, and says why', async () => {
    const { robot, poses } = tracker({ plan: () => emptyPlan() });
    robot.update(entity('vacuum.robot', 'docked'), map());
    const status = await robot.status();
    expect(status.problem).toBe(PROBLEMS.noPlan);
    expect(status.calibration).toBeNull();
    expect(status.suggestion).toBeNull();
    expect(status.image).toMatchObject({ width: 904, height: 744 });
    expect(robot.pose()).toBeNull();
    expect(poses.every((p) => p === null)).toBe(true);
  });

  it('stores the floor a calibration is for', async () => {
    const { dir, cleanup } = await tempDir();
    try {
      const calibration = { ...TRUE, floorId: 'first', updatedAt: '2026-10-10T14:00:00Z' };
      expect(calibrationSchema.safeParse(calibration).success).toBe(true);
      expect(calibrationSchema.safeParse({ ...calibration, floorId: 'Not An Id' }).success).toBe(false);
      const store = new VacuumMapStore(vacuumMapFile(dir, 'live'));
      await store.save({ calibration, dock: null });
      expect((await new VacuumMapStore(vacuumMapFile(dir, 'live')).load()).calibration).toEqual(calibration);
    } finally {
      await cleanup();
    }
  });

  it('has nothing to show without a map', () => {
    const poses: Array<RobotPose | null> = [];
    const robot = new RobotTracker({
      store: new VacuumMapStore(null),
      fetchImage: async () => {
        throw new Error('not called');
      },
      logger: silentLogger,
      onPose: (pose) => poses.push(pose),
      plan: () => DEMO_PLAN,
    });
    robot.update(entity('vacuum.robot', 'docked'), undefined);
    expect(robot.pose()).toBeNull();
  });
});
