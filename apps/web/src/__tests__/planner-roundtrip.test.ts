/**
 * Plans made with the editor's edits must pass the server's validation
 * (parsePlan) unchanged apart from its rounding to millimetres.
 */
import { DEMO_PLAN, emptyPlan, sortedFloors, type HomePlan } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { parsePlan } from '../../../server/src/plan/schema';
import * as edit from '../features/planner/model/edit';
import { detectRoom } from '../features/planner/model/graph';
import { calibrateBackground, initialBackground, rotateBackground } from '../features/planner/model/image';

function drawHouse(): HomePlan {
  let plan = edit.initialDraft(emptyPlan(), 'Ground floor');
  const ids = edit.idMaker(plan);
  const fid = plan.floors[0]!.id;
  let floor = plan.floors[0]!;
  floor = edit.addBox(floor, [0, 0], [7.25, 5.1], 0.3, ids).floor;
  floor = edit.addWall(floor, [3.1, 0], [3.1, 5.1], 0.1, ids).floor;
  floor = edit.addWall(floor, [0, 2.4], [3.1, 2.4], 0.1, ids).floor;
  const wallOf = (x: number, y: number) => floor.walls.find((w) => Math.abs(w.a[0] - x) < 1e-6 && Math.abs(w.a[1] - y) < 1e-6)!;
  floor = edit.addOpening(floor, wallOf(0, 0).id, 'door', 1.4, ids).floor;
  floor = edit.addOpening(floor, wallOf(3.1, 0).id, 'window', 2, ids).floor;
  floor = edit.addOpening(floor, wallOf(3.1, 0).id, 'slidingDoor', 3, ids).floor;
  floor = edit.addOpening(floor, wallOf(3.1, 0).id, 'opening', 1, ids).floor;
  floor = edit.moveCorner(floor, [7.25, 5.1], [7.5, 5.3]);
  floor = edit.normalizeFloor(floor);
  plan = edit.updateFloor(plan, fid, () => floor);
  for (const [name, p] of [
    ['Living room', [5, 3]],
    ['Kitchen', [1, 1]],
    ['Hall', [1, 4]],
  ] as const) {
    const found = detectRoom(floor.walls, [p[0], p[1]]);
    if (!found.ok) throw new Error(`no room at ${p}`);
    plan = edit.addRoom(plan, fid, { name, type: 'other', polygon: found.polygon }).plan;
  }
  plan = edit.patchFloor(plan, fid, {
    background: rotateBackground(calibrateBackground(initialBackground('0123456789abcdef', 1600, 1200, [0, 0, 7.5, 5.3], [3.7, 2.6]), [0, 0], [1, 0], 1.25), 12.5),
  });
  const up = edit.addFloorAbove(plan, 'First floor', true, edit.idMaker(plan));
  plan = edit.addRoom(up.plan, up.floorId, { name: 'Bedroom without outline', type: 'bedroom', polygon: [] }).plan;
  return { ...plan, northBearing: 194.8 };
}

describe('plans from the editor', () => {
  it('pass the server validation', () => {
    const plan = drawHouse();
    const result = parsePlan(plan);
    if (!result.ok) throw new Error(result.errors.join('\n'));
    expect(result.plan.floors).toHaveLength(2);
    expect(sortedFloors(result.plan)[1]!.walls.length).toBeGreaterThan(0);
    // Same structure after the server's millimetre rounding (doors get their hinge defaults anyway).
    expect(result.plan.floors.map((f) => [f.walls.length, f.openings.length, f.rooms.length])).toEqual(plan.floors.map((f) => [f.walls.length, f.openings.length, f.rooms.length]));
    expect(result.plan.floors[0]!.rooms.map((r) => r.id)).toEqual(['living-room', 'kitchen', 'hall']);
  });

  it('keep passing after edits on the example house', () => {
    let plan = edit.examplePlan({ floors: {}, rooms: {} });
    const ids = edit.idMaker(plan);
    plan = edit.updateFloor(plan, 'ground', (f) => edit.moveWall(f, 'gf-hall-kitchen', [0.4, 0]));
    plan = edit.updateFloor(plan, 'ground', (f) => edit.patchOpening(f, 'gf-front-door', { type: 'slidingDoor' }));
    plan = edit.updateFloor(plan, 'first', (f) => edit.splitWall(f, 'ff-ext-n', [4, 10], ids('wall')));
    plan = edit.removeRoom(plan, 'garden');
    const result = parsePlan(plan);
    if (!result.ok) throw new Error(result.errors.join('\n'));
    expect(parsePlan(DEMO_PLAN).ok).toBe(true);
  });

  it('are refused by the server when broken (and the editor shows why)', () => {
    const plan = drawHouse();
    const broken = { ...plan, floors: [{ ...plan.floors[0]!, rooms: [{ ...plan.floors[0]!.rooms[0]!, polygon: [[0, 0], [1, 1]] }] }] };
    const result = parsePlan(broken);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors[0]).toMatch(/three corners/);
  });
});
