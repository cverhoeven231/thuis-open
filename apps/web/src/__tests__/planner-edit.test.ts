import { DEMO_PLAN, PLAN_DEFAULTS, emptyPlan, polygonArea, wallLength, type HomePlan, type PlanFloor, type PlanWall, type Point } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import * as edit from '../features/planner/model/edit';
import { shrinkSplitRooms } from '../features/planner/model/rooms';

const floor = (walls: PlanWall[] = [], extra: Partial<PlanFloor> = {}): PlanFloor => ({ id: 'f', name: 'F', elevation: 0, height: 2.6, walls, openings: [], rooms: [], ...extra });
const plan = (floors: PlanFloor[]): HomePlan => ({ ...emptyPlan(), floors });
const ids = () => edit.idMaker(plan([]));
const w = (id: string, a: Point, b: Point, thickness = 0.1): PlanWall => ({ id, a, b, thickness });
const ends = (f: PlanFloor) => f.walls.map((x) => [x.a, x.b]);

describe('adding walls', () => {
  it('adds a wall with a fresh id', () => {
    const r = edit.addWall(floor(), [0, 0], [3, 0], 0.3, ids());
    expect(r.floor.walls).toEqual([{ id: r.wallIds[0], a: [0, 0], b: [3, 0], thickness: 0.3 }]);
    expect(r.wallIds[0]).toMatch(/^wall-[a-z0-9]{5}$/);
  });

  it('ignores walls that are too short or already there', () => {
    const f = floor([w('a', [0, 0], [3, 0])]);
    expect(edit.addWall(f, [1, 1], [1.01, 1], 0.1, ids()).wallIds).toEqual([]);
    expect(edit.addWall(f, [3, 0], [0, 0], 0.1, ids()).floor).toBe(f);
    // Along an existing wall: only the part that sticks out is added.
    const r = edit.addWall(f, [2, 0], [5, 0], 0.1, ids());
    expect(ends(r.floor).slice(1)).toEqual([[[3, 0], [5, 0]]]);
  });

  it('joins corners within a centimetre', () => {
    const f = floor([w('a', [0, 0], [3, 0])]);
    const r = edit.addWall(f, [3.004, 0.003], [3, 2], 0.1, ids());
    expect(r.floor.walls[1]!.a).toEqual([3, 0]);
  });

  it('splits a wall where a new wall ends on its middle, moving openings to the right part', () => {
    const f = floor([w('a', [0, 0], [6, 0])], {
      openings: [
        { id: 'door-1', wallId: 'a', type: 'door', offset: 1, width: 0.9, sill: 0, head: 2.1, hinge: 'start', swing: 'left' },
        { id: 'win-1', wallId: 'a', type: 'window', offset: 4.5, width: 1.2, sill: 0.9, head: 2.2 },
      ],
    });
    const r = edit.addWall(f, [2, 3], [2, 0], 0.1, ids());
    expect(ends(r.floor)).toEqual([
      [[0, 0], [2, 0]],
      [[2, 0], [6, 0]],
      [[2, 3], [2, 0]],
    ]);
    expect(r.floor.walls[0]!.id).toBe('a');
    const second = r.floor.walls[1]!.id;
    expect(r.floor.openings).toEqual([
      expect.objectContaining({ id: 'door-1', wallId: 'a', offset: 1 }),
      expect.objectContaining({ id: 'win-1', wallId: second, offset: 2.5 }),
    ]);
  });

  it('draws a box of four walls and returns its outline', () => {
    const r = edit.addBox(floor(), [4, 3], [0, 0], 0.3, ids());
    expect(r.floor.walls).toHaveLength(4);
    expect(r.polygon).toEqual([
      [0, 0],
      [4, 0],
      [4, 3],
      [0, 3],
    ]);
    expect(edit.isCounterClockwise(r.polygon)).toBe(true);
  });

  it('shares the wall between two boxes side by side', () => {
    let f = edit.addBox(floor(), [0, 0], [4, 3], 0.3, ids()).floor;
    f = edit.addBox(f, [4, 0], [7, 2], 0.1, ids()).floor;
    // The shared x = 4 wall is split at y = 2; no wall is doubled.
    const onX4 = f.walls.filter((x) => x.a[0] === 4 && x.b[0] === 4);
    expect(onX4.map((x) => [x.a, x.b])).toEqual([
      [[4, 0], [4, 2]],
      [[4, 2], [4, 3]],
    ]);
    expect(f.walls).toHaveLength(8);
  });
});

describe('moving corners and walls', () => {
  const square = () =>
    floor([w('s', [0, 0], [4, 0]), w('e', [4, 0], [4, 3]), w('n', [4, 3], [0, 3]), w('w', [0, 3], [0, 0]), w('mid', [2, 0], [2, 3])], {
      openings: [{ id: 'd', wallId: 's', type: 'door', offset: 1, width: 0.8, sill: 0, head: 2.1 }],
      rooms: [{ id: 'r', name: 'R', type: 'other', kind: 'indoor', polygon: [[0, 0], [4, 0], [4, 3], [0, 3]] }],
    });

  it('moves every wall end and room corner at a corner', () => {
    const f = edit.moveCorner(square(), [4, 3], [5, 4]);
    expect(f.walls.find((x) => x.id === 'e')!.b).toEqual([5, 4]);
    expect(f.walls.find((x) => x.id === 'n')!.a).toEqual([5, 4]);
    expect(f.rooms[0]!.polygon[2]).toEqual([5, 4]);
  });

  it('keeps an opening in place when the far end moves, and its distance to b when a moves', () => {
    expect(edit.moveCorner(square(), [4, 0], [6, 0]).openings[0]!.offset).toBe(1);
    // Moving a: the door keeps its distance from b (3 m), so it stays where it was in the room.
    expect(edit.moveCorner(square(), [0, 0], [-1, 0]).openings[0]!.offset).toBe(2);
  });

  it('keeps openings inside a wall that got shorter', () => {
    const f = edit.moveCorner(square(), [4, 0], [0.5, 0]);
    expect(f.openings[0]!.offset).toBeCloseTo(0.25);
  });

  it('moves a wall with whatever is attached to it (corners, T-junctions, room corners)', () => {
    const f = edit.moveWall(square(), 's', [0, -1]);
    expect(f.walls.find((x) => x.id === 's')).toMatchObject({ a: [0, -1], b: [4, -1] });
    expect(f.walls.find((x) => x.id === 'e')!.a).toEqual([4, -1]);
    expect(f.walls.find((x) => x.id === 'mid')!.a).toEqual([2, -1]);
    expect(polygonArea(f.rooms[0]!.polygon)).toBeCloseTo(16);
    // A wall moved parallel keeps its openings where they are along it.
    expect(f.openings[0]!.offset).toBe(1);
  });

  it('constrains a wall drag to across the wall', () => {
    expect(edit.acrossWall({ a: [0, 0], b: [4, 0] }, [3, 2])).toEqual([-0, 2]);
  });

  it('sets a wall length by moving its end b', () => {
    const f = edit.setWallLength(square(), 's', 5);
    expect(f.walls.find((x) => x.id === 's')!.b).toEqual([5, 0]);
    expect(f.walls.find((x) => x.id === 'e')!.a).toEqual([5, 0]);
    expect(edit.setWallLength(square(), 's', 0)).toEqual(square());
  });

  it('splits a wall where a dragged corner lands on it', () => {
    const f = floor([w('a', [0, 0], [4, 0]), w('b', [2, 2], [2, 1])]);
    const moved = edit.moveCorner(f, [2, 1], [2, 0]);
    const joined = edit.joinCorner(moved, [2, 0], ids());
    expect(joined.walls).toHaveLength(3);
    expect(joined.walls[0]!.b).toEqual([2, 0]);
  });

  it('tidies up: joins near corners, drops tiny and doubled walls, keeps openings', () => {
    const f = floor([w('a', [0, 0], [4, 0]), w('b', [4.005, 0], [4, 3]), w('tiny', [1, 1], [1.005, 1]), w('twin', [4, 0], [0, 0])], {
      openings: [
        { id: 'o', wallId: 'twin', type: 'window', offset: 1, width: 1, sill: 0.9, head: 2.2 },
        { id: 'gone', wallId: 'tiny', type: 'window', offset: 0, width: 1, sill: 0.9, head: 2.2 },
      ],
    });
    const n = edit.normalizeFloor(f);
    expect(n.walls.map((x) => x.id)).toEqual(['a', 'b']);
    expect(n.walls[1]!.a).toBe(n.walls[0]!.b);
    // The twin ran b → a, so its window's offset is measured from the other end.
    expect(n.openings).toEqual([expect.objectContaining({ id: 'o', wallId: 'a', offset: 3 })]);
    expect(edit.normalizeFloor(n)).toBe(n);
  });
});

describe('openings', () => {
  const f = floor([w('a', [0, 0], [4, 0])]);

  it('places openings with default sizes, inside the wall', () => {
    const door = edit.addOpening(f, 'a', 'door', 0.1, ids());
    expect(door.floor.openings[0]).toMatchObject({ type: 'door', width: PLAN_DEFAULTS.door.width, offset: 0.45, sill: 0, head: 2.1, hinge: 'start', swing: 'left' });
    const sliding = edit.addOpening(f, 'a', 'slidingDoor', 2, ids()).floor.openings[0]!;
    expect(sliding).toMatchObject({ width: 2.4, sill: 0, head: 2.3 });
    expect(sliding.id).toMatch(/^sliding-door-/);
    expect('hinge' in sliding).toBe(false);
    // A short wall gets a narrower opening; a tiny one none.
    expect(edit.addOpening(floor([w('s', [0, 0], [0.6, 0])]), 's', 'window', 0.3, ids()).floor.openings[0]!.width).toBe(0.5);
    expect(edit.addOpening(floor([w('s', [0, 0], [0.2, 0])]), 's', 'window', 0.1, ids()).openingId).toBeNull();
  });

  it('keeps an opening valid when changed', () => {
    const placed = edit.addOpening(f, 'a', 'window', 2, ids());
    const id = placed.openingId!;
    const o = (x: PlanFloor) => x.openings[0]!;
    expect(o(edit.patchOpening(placed.floor, id, { width: 9 })).width).toBe(4);
    expect(o(edit.patchOpening(placed.floor, id, { head: 0.5 })).head).toBeCloseTo(1.0);
    const door = o(edit.patchOpening(placed.floor, id, { type: 'door' }));
    expect(door).toMatchObject({ type: 'door', sill: 0, head: 2.1, hinge: 'start', swing: 'left' });
    const back = o(edit.patchOpening(edit.patchOpening(placed.floor, id, { type: 'door' }), id, { type: 'window' }));
    expect(back.hinge).toBeUndefined();
  });

  it('flips a door through its four ways of hanging', () => {
    let d = { hinge: 'start' as const, swing: 'left' as const } as { hinge?: 'start' | 'end'; swing?: 'left' | 'right' };
    const seen = new Set<string>();
    for (let i = 0; i < 4; i++) {
      d = edit.flippedDoor(d);
      seen.add(`${d.hinge}-${d.swing}`);
    }
    expect(seen.size).toBe(4);
    expect(d).toEqual({ hinge: 'start', swing: 'left' });
  });
});

describe('rooms and floors', () => {
  it('names rooms after their type, numbering repeats', () => {
    expect(edit.defaultRoomName('Bedroom', [])).toBe('Bedroom');
    expect(edit.defaultRoomName('Bedroom', ['bedroom', 'Bedroom 2'])).toBe('Bedroom 3');
  });

  it('gives rooms ids from their name, unique across floors, kept when renamed', () => {
    const p = plan([floor([], { id: 'g', rooms: [{ id: 'kitchen', name: 'Kitchen', type: 'kitchen', kind: 'indoor', polygon: [] }] }), floor([], { id: 'u' })]);
    const r = edit.addRoom(p, 'u', { name: 'Kitchen', type: 'kitchen', polygon: [[0, 0], [1, 0], [1, 1]] });
    expect(r.roomId).toBe('kitchen-2');
    const renamed = edit.patchRoom(r.plan, 'kitchen-2', { name: 'Pantry', floorStyle: 'utility' });
    expect(renamed.floors[1]!.rooms[0]).toMatchObject({ id: 'kitchen-2', name: 'Pantry', floorStyle: 'utility' });
    expect(edit.patchRoom(renamed, 'kitchen-2', { floorStyle: null }).floors[1]!.rooms[0]!.floorStyle).toBeUndefined();
    expect(edit.addRoom(p, 'u', { name: 'Tuin', type: 'outdoor', polygon: [] }).plan.floors[1]!.rooms[0]!.kind).toBe('outdoor');
  });

  it('moves a room to another floor with its id', () => {
    const p = plan([floor([], { id: 'g', rooms: [{ id: 'r', name: 'R', type: 'other', kind: 'indoor', polygon: [] }] }), floor([], { id: 'u' })]);
    const moved = edit.moveRoomToFloor(p, 'r', 'u');
    expect(moved.floors[0]!.rooms).toEqual([]);
    expect(moved.floors[1]!.rooms[0]!.id).toBe('r');
    expect(edit.moveRoomToFloor(p, 'r', 'nope')).toBe(p);
  });

  it('starts an empty plan with one floor', () => {
    const d = edit.initialDraft(emptyPlan(), 'Begane grond');
    expect(d.floors).toEqual([{ id: 'ground', name: 'Begane grond', elevation: 0, height: PLAN_DEFAULTS.ceilingHeight, walls: [], openings: [], rooms: [] }]);
    expect(edit.initialDraft(DEMO_PLAN, 'x')).toBe(DEMO_PLAN);
  });

  it('adds a floor on top, with the outside walls of the one below', () => {
    const r = edit.addFloorAbove(DEMO_PLAN, 'Attic', true, edit.idMaker(DEMO_PLAN));
    const top = r.plan.floors.at(-1)!;
    expect(top).toMatchObject({ id: r.floorId, name: 'Attic', elevation: 2.9 + 2.5 + PLAN_DEFAULTS.slab, height: 2.5 });
    expect(top.walls).toHaveLength(4);
    expect(top.walls.every((x) => x.thickness === 0.3)).toBe(true);
    expect(new Set(top.walls.map((x) => x.id)).size).toBe(4);
    expect(edit.addFloorAbove(DEMO_PLAN, 'Attic', false, edit.idMaker(DEMO_PLAN)).plan.floors.at(-1)!.walls).toEqual([]);
    expect(edit.removeFloor(r.plan, r.floorId).floors).toHaveLength(2);
  });

  it('translates the example house', () => {
    const p = edit.examplePlan({ floors: { ground: 'Begane grond' }, rooms: { living: 'Woonkamer' } });
    expect(p.floors[0]!.name).toBe('Begane grond');
    expect(p.floors[0]!.rooms[0]!.name).toBe('Woonkamer');
    expect(DEMO_PLAN.floors[0]!.name).toBe('Ground floor');
  });

  it('shrinks a room drawn as one box once part of it becomes a room of its own', () => {
    const box = edit.addBox(floor(), [0, 0], [6, 4], 0.3, ids());
    let f: PlanFloor = { ...box.floor, rooms: [{ id: 'big', name: 'Big', type: 'other', kind: 'indoor', polygon: box.polygon }] };
    f = edit.addWall(f, [2, 0], [2, 4], 0.1, ids()).floor;
    const right: Point[] = [[2, 0], [6, 0], [6, 4], [2, 4]];
    const shrunk = shrinkSplitRooms(f, right);
    expect(polygonArea(shrunk.get('big')!)).toBeCloseTo(8);
    // Nothing to shrink when the room is not split.
    expect(shrinkSplitRooms({ ...f, rooms: [{ id: 'big', name: 'Big', type: 'other', kind: 'indoor', polygon: [[0, 0], [2, 0], [2, 4], [0, 4]] }] }, right).size).toBe(0);
  });

  it('measures walls after edits without drift', () => {
    let f = floor([w('a', [0, 0], [3, 0])]);
    for (let i = 0; i < 50; i++) f = edit.moveCorner(f, f.walls[0]!.b, [3 + (i % 2) * 0.1, 0]);
    expect(wallLength(f.walls[0]!)).toBeCloseTo(3.1, 9);
  });
});
