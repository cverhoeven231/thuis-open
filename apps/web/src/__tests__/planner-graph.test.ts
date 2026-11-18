import { DEMO_PLAN, polygonArea, type PlanWall, type Point } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { buildGraph, detectRoom, enclosedFaces, exteriorWallIds } from '../features/planner/model/graph';

let n = 0;
const w = (a: Point, b: Point): PlanWall => ({ id: `w${n++}`, a, b, thickness: 0.1 });
const box = (x0: number, y0: number, x1: number, y1: number): PlanWall[] => [
  w([x0, y0], [x1, y0]),
  w([x1, y0], [x1, y1]),
  w([x1, y1], [x0, y1]),
  w([x0, y1], [x0, y0]),
];
const area = (r: ReturnType<typeof detectRoom>) => (r.ok ? r.area : NaN);
const corners = (r: ReturnType<typeof detectRoom>) => (r.ok ? r.polygon.length : 0);

describe('room detection', () => {
  it('finds a rectangle', () => {
    const r = detectRoom(box(0, 0, 4, 3), [1, 1]);
    expect(r.ok).toBe(true);
    expect(area(r)).toBeCloseTo(12);
    expect(corners(r)).toBe(4);
  });

  it('fails outside the walls and without walls', () => {
    expect(detectRoom(box(0, 0, 4, 3), [5, 1])).toEqual({ ok: false, reason: 'notEnclosed' });
    expect(detectRoom([], [0, 0])).toEqual({ ok: false, reason: 'noWalls' });
  });

  it('splits at a T-junction that was never split in the data', () => {
    // An inner wall from the middle of the bottom wall to the middle of the top wall.
    const walls = [...box(0, 0, 6, 4), w([2, 0], [2, 4])];
    expect(area(detectRoom(walls, [1, 1]))).toBeCloseTo(8);
    expect(area(detectRoom(walls, [4, 1]))).toBeCloseTo(16);
    const right = detectRoom(walls, [4, 1]);
    // The T-junction corners on a straight wall are dropped from the outline.
    expect(corners(right)).toBe(4);
  });

  it('splits walls that cross', () => {
    const walls = [...box(0, 0, 4, 4), w([2, -1], [2, 5]), w([-1, 2], [5, 2])];
    for (const p of [[1, 1], [3, 1], [1, 3], [3, 3]] as Point[]) expect(area(detectRoom(walls, p))).toBeCloseTo(4);
  });

  it('follows an L shape', () => {
    const walls = [w([0, 0], [4, 0]), w([4, 0], [4, 2]), w([4, 2], [2, 2]), w([2, 2], [2, 4]), w([2, 4], [0, 4]), w([0, 4], [0, 0])];
    const r = detectRoom(walls, [1, 3]);
    expect(area(r)).toBeCloseTo(12);
    expect(corners(r)).toBe(6);
  });

  it('picks the smallest room for nested rooms', () => {
    const walls = [...box(0, 0, 10, 10), ...box(4, 4, 6, 6)];
    expect(area(detectRoom(walls, [5, 5]))).toBeCloseTo(4);
    // Between the two: the outer outline (rooms have no holes).
    expect(area(detectRoom(walls, [1, 1]))).toBeCloseTo(100);
  });

  it('closes gaps below a centimetre and ignores stub walls', () => {
    const walls = [w([0, 0], [4, 0]), w([4, 0.004], [4, 3]), w([4, 3], [0, 3]), w([0, 3], [0, 0]), w([2, 3], [2, 2])];
    const r = detectRoom(walls, [1, 1]);
    expect(area(r)).toBeCloseTo(12, 1);
    expect(corners(r)).toBe(4);
  });

  it('fails gracefully in an open plan', () => {
    // A U shape: three walls, open at the top.
    const walls = [w([0, 0], [4, 0]), w([4, 0], [4, 3]), w([0, 3], [0, 0])];
    expect(detectRoom(walls, [2, 1])).toEqual({ ok: false, reason: 'notEnclosed' });
    // A gap of 5 cm is a real gap.
    const gappy = [w([0, 0], [4, 0]), w([4, 0.05], [4, 3]), w([4, 3], [0, 3]), w([0, 3], [0, 0])];
    expect(detectRoom(gappy, [2, 1]).ok).toBe(false);
  });

  it('merges overlapping walls into one edge', () => {
    const walls = [...box(0, 0, 4, 3), w([1, 0], [3, 0])];
    const g = buildGraph(walls);
    // The bottom wall is cut at x = 1 and x = 3; the overlap adds no extra edges.
    expect(g.edges.length).toBe(6);
    expect(area(detectRoom(walls, [2, 1]))).toBeCloseTo(12);
  });

  it('finds the rooms of the demo house', () => {
    const ground = DEMO_PLAN.floors[0]!;
    const hall = detectRoom(ground.walls, [2, 1]);
    expect(area(hall)).toBeCloseTo(polygonArea(ground.rooms.find((r) => r.id === 'hall')!.polygon));
    expect(area(detectRoom(ground.walls, [0.5, 3.5]))).toBeCloseTo(1.2 * 1.4);
    // The kitchen is open to the living room: one space.
    expect(area(detectRoom(ground.walls, [5, 2]))).toBeCloseTo(80 - 3 * 4.2);
    const first = DEMO_PLAN.floors[1]!;
    expect(enclosedFaces(first.walls).map((f) => Math.round(f.area * 10) / 10)).toEqual([8.4, 10.2, 11.4, 23, 27]);
  });

  it('knows which walls are on the outside', () => {
    const first = DEMO_PLAN.floors[1]!;
    expect([...exteriorWallIds(first.walls)].sort()).toEqual(['ff-ext-e', 'ff-ext-n', 'ff-ext-s', 'ff-ext-w']);
    // A free-standing box inside a room is not outside.
    const walls = [...box(0, 0, 10, 10), ...box(4, 4, 6, 6)];
    expect(exteriorWallIds(walls).size).toBe(4);
  });

  it('stays fast with many walls', () => {
    const walls: PlanWall[] = [];
    for (let i = 0; i <= 25; i++) {
      walls.push(w([i, 0], [i, 10]));
      walls.push(w([0, i * 0.4], [25, i * 0.4]));
    }
    for (let i = 0; i < 450; i++) walls.push(w([i * 0.05, 20], [i * 0.05 + 0.04, 20.5]));
    const t0 = performance.now();
    const r = detectRoom(walls, [3.5, 3.1]);
    expect(performance.now() - t0).toBeLessThan(1000);
    expect(area(r)).toBeCloseTo(0.4);
  });
});
