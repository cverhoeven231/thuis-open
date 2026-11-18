import { describe, expect, it, vi } from 'vitest';
import {
  DEMO_PLAN,
  emptyPlan,
  pointInPolygon,
  PLAN_VERSION,
  type HomePlan,
  type PlanFloor,
  type Point,
  type RobotPose,
} from '@thuis/shared';
import { FloorNav, type RouteStep } from '../src/providers/demo/robotPath';
import { DemoVacuum, VACUUM_ID } from '../src/providers/demo/vacuum';
import { DemoWorld } from '../src/providers/demo/world';

const GROUND = DEMO_PLAN.floors.find((f) => f.id === 'ground')!;
const FIRST = DEMO_PLAN.floors.find((f) => f.id === 'first')!;

/** Points every 2 cm along a route. */
function sample(from: Point, steps: readonly { to: Point }[]): Point[] {
  const points: Point[] = [from];
  let current = from;
  for (const { to } of steps) {
    const n = Math.max(1, Math.ceil(Math.hypot(to[0] - current[0], to[1] - current[1]) / 0.02));
    for (let i = 1; i <= n; i++) points.push([current[0] + ((to[0] - current[0]) * i) / n, current[1] + ((to[1] - current[1]) * i) / n]);
    current = to;
  }
  return points;
}

/** Points of a route that go through a wall, or leave the floor (rooms and doorways). */
function offTheFloor(nav: FloorNav, points: readonly Point[]): Point[] {
  const indoor = nav.floor.rooms.filter((r) => r.kind === 'indoor');
  return points.filter(
    (p) =>
      nav.solidWalls.some((q) => pointInPolygon(p, q)) ||
      !(indoor.some((r) => pointInPolygon(p, r.polygon)) || nav.doorways.some((q) => pointInPolygon(p, q))),
  );
}

const cleanedRooms = (nav: FloorNav, from: Point, steps: RouteStep[]) => {
  const rooms = new Set<string>();
  let current = from;
  for (const step of steps) {
    if (step.clean) for (const p of sample(current, [step])) rooms.add(nav.roomAt(p) ?? '?');
    current = step.to;
  }
  return rooms;
};

/** A small flat: an L-shaped living room with a door to a bedroom, and a closet without a door. */
const FLAT: PlanFloor = {
  id: 'flat',
  name: 'Flat',
  elevation: 0,
  height: 2.6,
  walls: [
    { id: 'w-s', a: [0, 0], b: [9, 0], thickness: 0.25 },
    { id: 'w-e', a: [9, 0], b: [9, 4], thickness: 0.25 },
    { id: 'w-n1', a: [9, 4], b: [4, 4], thickness: 0.25 },
    { id: 'w-step', a: [4, 4], b: [4, 7], thickness: 0.25 },
    { id: 'w-n2', a: [4, 7], b: [0, 7], thickness: 0.25 },
    { id: 'w-w', a: [0, 7], b: [0, 0], thickness: 0.25 },
    // Thin partition between the living room and the bedroom, with a door.
    { id: 'w-bed', a: [6, 0], b: [6, 4], thickness: 0.04 },
    // The closet in the corner, walled off.
    { id: 'w-closet-s', a: [0, 5.5], b: [1.5, 5.5], thickness: 0.1 },
    { id: 'w-closet-e', a: [1.5, 5.5], b: [1.5, 7], thickness: 0.1 },
  ],
  openings: [
    { id: 'd-bed', wallId: 'w-bed', type: 'door', offset: 2, width: 0.8, sill: 0, head: 2.1 },
    { id: 'win', wallId: 'w-s', type: 'window', offset: 3, width: 1.5, sill: 0.9, head: 2.2 },
  ],
  rooms: [
    { id: 'lounge', name: 'Lounge', type: 'living', kind: 'indoor', polygon: [[0, 0], [6, 0], [6, 4], [4, 4], [4, 7], [1.5, 7], [1.5, 5.5], [0, 5.5]] },
    { id: 'sleep', name: 'Sleep', type: 'bedroom', kind: 'indoor', polygon: [[6, 0], [9, 0], [9, 4], [6, 4]] },
    { id: 'closet', name: 'Closet', type: 'storage', kind: 'indoor', polygon: [[0, 5.5], [1.5, 5.5], [1.5, 7], [0, 7]] },
  ],
};

describe('robot routes on the demo plan', () => {
  const nav = new FloorNav(GROUND);
  const dock = nav.findDock([0.35, 5.2], ['living', 'kitchen', 'hall'])!;

  it('docks where the demo house has its dock, facing into the living room', () => {
    expect(dock).toEqual({ point: [0.35, 5.2], heading: 0 });
    expect(nav.roomAt(dock.point)).toBe('living');
  });

  it('cleans the rooms it is asked to, through doorways, and comes back to the dock', () => {
    const rooms = ['living', 'kitchen', 'hall'];
    const route = nav.planCleaning(dock.point, rooms);
    const end = route.at(-1)!.to;
    const back = nav.planReturn(end, dock.point);
    const points = [...sample(dock.point, route), ...sample(end, back)];
    expect(offTheFloor(nav, points)).toEqual([]);
    expect(points.at(-1)![0]).toBeCloseTo(dock.point[0], 6);
    expect(points.at(-1)![1]).toBeCloseTo(dock.point[1], 6);
    expect([...cleanedRooms(nav, dock.point, route)].sort()).toEqual([...rooms].sort());
  });

  it('reaches the toilet through its door, and the hall from the living room', () => {
    for (const target of [[0.6, 3.5], [1.5, 1]] as Point[]) {
      const way = nav.route(dock.point, target)!;
      expect(way.at(-1)).toEqual(target);
      expect(offTheFloor(nav, sample(dock.point, way.map((to) => ({ to }))))).toEqual([]);
    }
    expect(nav.reachableRooms(dock.point).sort()).toEqual(['hall', 'kitchen', 'living', 'toilet']);
  });

  it('cleans the first floor room by room from the landing', () => {
    const upstairs = new FloorNav(FIRST);
    const start: Point = [1.5, 4.8];
    const rooms = ['bathroom', 'office', 'bedroom', 'kids-room', 'landing'];
    const route = upstairs.planCleaning(start, rooms, 2);
    expect(offTheFloor(upstairs, sample(start, route))).toEqual([]);
    expect([...cleanedRooms(upstairs, start, route)].sort()).toEqual([...rooms].sort());
  });

  it('finds no way through a wall once its door is gone', () => {
    const closed: PlanFloor = { ...GROUND, openings: GROUND.openings.filter((o) => o.id !== 'gf-toilet-door') };
    const walled = new FloorNav(closed);
    expect(walled.route(dock.point, [0.6, 3.5])).toBeNull();
    expect(walled.reachableRooms(dock.point)).not.toContain('toilet');
    // A room it can't reach is left out of a run, not driven to through the wall.
    const route = walled.planCleaning(dock.point, ['toilet', 'kitchen']);
    expect([...cleanedRooms(walled, dock.point, route)]).toEqual(['kitchen']);
  });

  it('spot cleans around a point without leaving the floor', () => {
    const spot = nav.spotSpiral([4, 7]);
    expect(spot.length).toBeGreaterThan(10);
    expect(offTheFloor(nav, sample([4, 7], spot.map((to) => ({ to }))))).toEqual([]);
  });
});

describe('robot routes on another plan', () => {
  const nav = new FloorNav(FLAT);

  it('covers an L-shaped room and the room behind a thin wall, never through the wall or into the walled-off closet', () => {
    const dock = nav.findDock(null, ['lounge'])!;
    expect(nav.roomAt(dock.point)).toBe('lounge');
    // Against a wall, squared to it.
    expect(Math.abs(dock.heading / (Math.PI / 2) - Math.round(dock.heading / (Math.PI / 2)))).toBeLessThan(1e-9);
    expect(nav.reachableRooms(dock.point).sort()).toEqual(['lounge', 'sleep']);
    const route = nav.planCleaning(dock.point, ['lounge', 'sleep', 'closet']);
    const points = sample(dock.point, [...route, ...nav.planReturn(route.at(-1)!.to, dock.point)]);
    expect(offTheFloor(nav, points)).toEqual([]);
    expect(points.some((p) => nav.roomAt(p) === 'closet')).toBe(false);
    expect([...cleanedRooms(nav, dock.point, route)].sort()).toEqual(['lounge', 'sleep']);
    // Both legs of the L get lanes.
    const lounge = route.filter((s) => s.clean && nav.roomAt(s.to) === 'lounge').map((s) => s.to);
    expect(lounge.some(([x, y]) => x < 4 && y > 5)).toBe(true);
    expect(lounge.some(([x, y]) => x > 4.5 && y < 3.5)).toBe(true);
  });

  it('has nowhere to go on a floor without rooms', () => {
    const empty = new FloorNav({ ...FLAT, rooms: [] });
    expect(empty.findDock([1, 1], [])).toBeNull();
    expect(empty.route([1, 1], [2, 2])).toBeNull();
    expect(empty.planCleaning([1, 1], ['lounge'])).toEqual([]);
  });
});

describe('the demo robot', () => {
  function robot() {
    const world = new DemoWorld(vi.fn(), () => 0.5);
    const poses: Array<RobotPose | null> = [];
    const vacuum = new DemoVacuum(world, (pose) => poses.push(pose));
    return { world, vacuum, poses };
  }

  /** Ticks until docked again; the robot's poses on the way. */
  function run(vacuum: DemoVacuum, world: DemoWorld, poses: Array<RobotPose | null>): RobotPose[] {
    const from = poses.length;
    for (let i = 0; i < 4000 && (i === 0 || world.get(VACUUM_ID)?.state !== 'docked'); i++) vacuum.tick(1);
    return poses.slice(from).filter((p): p is RobotPose => p !== null);
  }

  it('cleans its rooms on the demo ground floor and docks again', () => {
    const { world, vacuum, poses } = robot();
    expect(vacuum.pose()).toMatchObject({ x: 0.35, y: 5.2, heading: 0, room: 'living', floorId: 'ground', docked: true, simulated: true });
    vacuum.handle('start', {});
    expect(world.get(VACUUM_ID)?.state).toBe('cleaning');
    const trip = run(vacuum, world, poses);
    expect(world.get(VACUUM_ID)?.state).toBe('docked');
    expect(new Set(trip.map((p) => p.room))).toEqual(new Set(['living', 'kitchen', 'hall']));
    expect(trip.every((p) => p.floorId === 'ground')).toBe(true);
    const nav = new FloorNav(GROUND);
    expect(offTheFloor(nav, trip.map((p) => [p.x, p.y] as Point))).toEqual([]);
    expect(Number(world.get('sensor.roborock_qv_35a_cleaning_area')?.state)).toBeGreaterThan(20);
    expect(vacuum.mapSvg()).toContain('Demo map · Ground floor');
  });

  it('cleans one area, and refuses areas it does not know', () => {
    const { world, vacuum, poses } = robot();
    vacuum.handle('clean_area', { cleaning_area_id: ['kitchen'] });
    expect(world.get('sensor.roborock_qv_35a_status')?.state).toBe('segment_cleaning');
    const trip = run(vacuum, world, poses);
    expect(trip.some((p) => p.room === 'kitchen')).toBe(true);
    // Only the kitchen is cleaned (it may drive through the hall to get there): the map fills in one room.
    expect(vacuum.mapSvg().match(/#a8dccf/g)).toHaveLength(1);
    expect(() => vacuum.handle('clean_area', { cleaning_area_id: ['attic'] })).toThrow('Area attic is not linked to the vacuum');
  });

  it('moves to a redrawn plan, and has no position without one', () => {
    const { world, vacuum, poses } = robot();
    // A plan of just the small flat: none of the robot's rooms, so it docks in the first room it finds and cleans what it can reach.
    const flat: HomePlan = { version: PLAN_VERSION, northBearing: 0, floors: [FLAT], updatedAt: '' };
    vacuum.setPlan(flat);
    expect(vacuum.pose()).toMatchObject({ floorId: 'flat', room: 'lounge', docked: true });
    vacuum.handle('start', {});
    const trip = run(vacuum, world, poses);
    expect(new Set(trip.map((p) => p.room))).toEqual(new Set(['lounge', 'sleep']));
    expect(offTheFloor(new FloorNav(FLAT), trip.map((p) => [p.x, p.y] as Point))).toEqual([]);

    vacuum.setPlan(emptyPlan());
    expect(vacuum.pose()).toBeNull();
    expect(() => vacuum.handle('start', {})).toThrow('draw the floor plan first');
    expect(vacuum.mapSvg()).toContain('No floor plan yet');

    vacuum.setPlan(DEMO_PLAN);
    expect(vacuum.pose()).toMatchObject({ x: 0.35, y: 5.2, room: 'living', floorId: 'ground', docked: true });
  });

  it('heads home when its floor is redrawn mid-run, and carries on when another floor is', () => {
    const { world, vacuum } = robot();
    vacuum.handle('start', {});
    for (let i = 0; i < 20; i++) vacuum.tick(1);
    const upstairs = DEMO_PLAN.floors.map((f) => (f.id === 'first' ? { ...f, name: 'Upstairs' } : f));
    vacuum.setPlan({ ...DEMO_PLAN, floors: upstairs, updatedAt: 'x' });
    expect(world.get(VACUUM_ID)?.state).toBe('cleaning');
    const ground = DEMO_PLAN.floors.map((f) => (f.id === 'ground' ? { ...f, openings: f.openings.filter((o) => o.id !== 'gf-toilet-door') } : f));
    vacuum.setPlan({ ...DEMO_PLAN, floors: ground, updatedAt: 'y' });
    expect(world.get(VACUUM_ID)?.state).toBe('returning');
  });
});
