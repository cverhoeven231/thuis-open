import { DEMO_PLAN, polygonArea, signedArea, type PlanFloor, type PlanOpening, type PlanWall, type Point } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { buildFloor } from '../features/scene/model/build';
import { backWalls, exteriorWalls, planViewDirection, type WallFacing } from '../features/scene/model/exterior';
import { floorRoles, robotFloor, slabThickness, PLINTH } from '../features/scene/model/floors';
import { floorOutline, outlineOf } from '../features/scene/model/footprint';
import { squareEnds, stretchQuad, wallEnds } from '../features/scene/model/joints';
import { clippedBand, wallClip, wallPieces, type Piece } from '../features/scene/model/pieces';
import { allocatePrisms, collapsePrism, PRISM_INDICES, PRISM_VERTICES, writePrism } from '../features/scene/model/prisms';
import { flatWallPieces } from '../features/scene/planGeometry';

const ground = DEMO_PLAN.floors.find((f) => f.id === 'ground')!;
const first = DEMO_PLAN.floors.find((f) => f.id === 'first')!;

const dist = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Length along the wall and thickness of a piece's footprint (from-left, to-left, to-right, from-right). */
const size = (p: Piece) => ({ length: dist(p.quad[0], p.quad[1]), thickness: dist(p.quad[1], p.quad[2]) });
const wall = (id: string, a: Point, b: Point, thickness = 0.2): PlanWall => ({ id, a, b, thickness });

describe('wall pieces', () => {
  const w = wall('w', [0, 0], [4, 0]);
  const window_: PlanOpening = { id: 'win', wallId: 'w', type: 'window', offset: 2, width: 1.2, sill: 0.9, head: 2.2 };

  it('splits a 4 m wall with a window into solid wall, wall below the sill and above the head', () => {
    const { solid, glass } = wallPieces(w, [window_], squareEnds(w), 2.6, false);
    const walls = solid.filter((p) => p.kind === 'wall');
    const full = walls.filter((p) => p.y0 === 0 && p.y1 === 2.6);
    expect(full).toHaveLength(2);
    for (const p of full) {
      expect(size(p).length).toBeCloseTo(1.4, 6);
      expect(size(p).thickness).toBeCloseTo(0.2, 6);
    }
    const below = walls.find((p) => p.y0 === 0 && p.y1 === 0.9)!;
    const above = walls.find((p) => p.y0 === 2.2 && p.y1 === 2.6)!;
    expect(size(below).length).toBeCloseTo(1.2, 6);
    expect(size(above).length).toBeCloseTo(1.2, 6);
    expect(walls).toHaveLength(4);
    // A pane in a frame: two jambs, a sill bar and a head bar; no bars in the middle of a 1.2 m window.
    expect(solid.filter((p) => p.kind === 'frame')).toHaveLength(4);
    expect(glass).toHaveLength(1);
    expect(glass[0]!.y0).toBeGreaterThan(0.9);
    expect(glass[0]!.y1).toBeLessThan(2.2);
  });

  it('leaves a door open: only wall above it, and a threshold', () => {
    const door: PlanOpening = { id: 'd', wallId: 'w', type: 'door', offset: 1, width: 0.9, sill: 0, head: 2.1, hinge: 'start', swing: 'left' };
    const { solid, glass } = wallPieces(w, [door], squareEnds(w), 2.6, false);
    expect(glass).toHaveLength(0);
    expect(solid.filter((p) => p.kind === 'wall' && p.y0 === 2.1)).toHaveLength(1);
    expect(solid.filter((p) => p.kind === 'wall' && p.y0 === 0)).toHaveLength(2);
    expect(solid.filter((p) => p.kind === 'threshold')).toHaveLength(1);
  });

  it('puts bars in wide windows and glass in sliding doors', () => {
    const wide: PlanOpening = { ...window_, width: 3.2 };
    expect(wallPieces(w, [wide], squareEnds(w), 2.6, true).solid.filter((p) => p.kind === 'frame').length).toBeGreaterThan(4);
    const sliding: PlanOpening = { id: 's', wallId: 'w', type: 'slidingDoor', offset: 2, width: 2.4, sill: 0, head: 2.3 };
    const pieces = wallPieces(w, [sliding], squareEnds(w), 2.6, true);
    expect(pieces.glass).toHaveLength(1);
    expect(pieces.solid.some((p) => p.kind === 'threshold')).toBe(true);
    expect(pieces.solid.every((p) => p.kind !== 'wall')).toBe(true);
  });

  it('cuts pieces at the cut height, and hides what lies above it', () => {
    expect(wallClip(2.6, 1.1, 0)).toBeCloseTo(1.1);
    expect(wallClip(2.6, 1.1, 1)).toBeCloseTo(2.6);
    expect(wallClip(0.8, 1.1, 0)).toBeCloseTo(0.8); // a low wall is never raised by the cut
    expect(clippedBand({ y0: 0, y1: 2.6 }, 1.1)).toEqual([0, 1.1]);
    expect(clippedBand({ y0: 0, y1: 0.9 }, 1.1)).toEqual([0, 0.9]);
    expect(clippedBand({ y0: 2.2, y1: 2.6 }, 1.1)).toBeNull();
  });
});

describe('wall joints', () => {
  it('closes a square corner: both walls run on by half the other one', () => {
    const a = wall('a', [0, 0], [4, 0], 0.3);
    const b = wall('b', [4, 0], [4, 3], 0.3);
    const ends = wallEnds([a, b]);
    expect(ends.get('a')).toMatchObject({ startLeft: 0, startRight: 0 });
    expect(ends.get('a')!.endLeft).toBeCloseTo(4.15);
    expect(ends.get('a')!.endRight).toBeCloseTo(4.15);
    expect(ends.get('b')!.startLeft).toBeCloseTo(-0.15);
    expect(ends.get('b')!.startRight).toBeCloseTo(-0.15);
    // Each wall covers the whole corner square, so a standing wall closes it even when its neighbour is cut.
    const qa = stretchQuad(a, 0, 4, ends.get('a')!);
    const qb = stretchQuad(b, 0, 3, ends.get('b')!);
    expect(Math.max(...qa.map((p) => p[0]))).toBeCloseTo(4.15);
    expect(Math.min(...qb.map((p) => p[1]))).toBeCloseTo(-0.15);
  });

  it('runs a thin wall into a thick one at a corner by half the thick one', () => {
    const ext = wall('ext', [0, 0], [4, 0], 0.3);
    const int = wall('int', [4, 0], [4, 3], 0.1);
    const ends = wallEnds([ext, int]);
    expect(ends.get('ext')!.endLeft).toBeCloseTo(4.05);
    expect(ends.get('int')!.startLeft).toBeCloseTo(-0.15);
  });

  it('cuts a wall that runs into another (a T) along the other wall’s centre line', () => {
    const a = wall('a', [0, 0], [4, 0], 0.3);
    const c = wall('c', [2, 0], [2, 3], 0.1);
    const ends = wallEnds([a, c]);
    // The wall it runs into is untouched (its ends are free).
    expect(ends.get('a')).toEqual({ startLeft: 0, startRight: 0, endLeft: 4, endRight: 4, startJoined: false, endJoined: false });
    expect(ends.get('c')!.startJoined).toBe(true);
    expect(ends.get('c')!.endJoined).toBe(false);
    expect(ends.get('c')!.startLeft).toBeCloseTo(0);
    expect(ends.get('c')!.startRight).toBeCloseTo(0);
    // A slanted T: both corners end on the centre line of the wall it runs into.
    const s = wall('s', [2, 0], [3, 2], 0.1);
    const q = stretchQuad(s, 0, Math.hypot(1, 2), wallEnds([a, s]).get('s')!);
    expect(q[0][1]).toBeCloseTo(0);
    expect(q[3][1]).toBeCloseTo(0);
  });

  it('mitres walls that meet at another angle, without a gap', () => {
    const a = wall('a', [0, 0], [4, 0], 0.2);
    const d = wall('d', [4, 0], [6, 2], 0.2);
    const ends = wallEnds([a, d]);
    const qa = stretchQuad(a, 0, 4, ends.get('a')!);
    const qd = stretchQuad(d, 0, Math.hypot(2, 2), ends.get('d')!);
    // The end corners of one are the start corners of the other.
    const endA = [qa[1], qa[2]];
    const startD = [qd[0], qd[3]];
    for (const p of endA) expect(Math.min(...startD.map((q) => dist(p, q)))).toBeLessThan(1e-6);
    expect(ends.get('a')!.endLeft).not.toBeCloseTo(ends.get('a')!.endRight, 3);
  });

  it('leaves free ends square (the demo’s wall between hall and living room ends in the room)', () => {
    const ends = wallEnds(ground.walls);
    const front = ends.get('gf-living-front')!;
    expect(front.endLeft).toBeCloseTo(5);
    expect(front.endRight).toBeCloseTo(5);
    // Its other end meets the outside wall (a T).
    expect(front.startLeft).toBeCloseTo(0);
    // The outside walls close their corners.
    expect(ends.get('gf-ext-s')!.startLeft).toBeCloseTo(-0.15);
    expect(ends.get('gf-ext-s')!.endRight).toBeCloseTo(8.15);
  });
});

describe('back walls', () => {
  it('finds the outside walls and which way they face', () => {
    const facing = new Map(exteriorWalls(ground).map((f) => [f.wallId, f.outward]));
    expect([...facing.keys()].sort()).toEqual(['gf-ext-e', 'gf-ext-n', 'gf-ext-s', 'gf-ext-w']);
    expect(facing.get('gf-ext-n')).toEqual([0, 1]);
    expect(facing.get('gf-ext-s')![1]).toBeCloseTo(-1);
    expect(facing.get('gf-ext-e')![0]).toBeCloseTo(1);
    expect(facing.get('gf-ext-w')![0]).toBeCloseTo(-1);
  });

  it('keeps the walls on the far side standing, for any camera direction', () => {
    const exterior = exteriorWalls(ground);
    const bounds: [number, number, number, number] = [-0.15, -0.15, 8.15, 14];
    // The default view, from the west-south-west: the east and north walls stay standing.
    expect([...backWalls(exterior, planViewDirection((-70 * Math.PI) / 180), bounds)].sort()).toEqual(['gf-ext-e', 'gf-ext-n']);
    // From the north-east: the south and west walls.
    const ne: Point = [Math.SQRT1_2, Math.SQRT1_2];
    expect([...backWalls(exterior, ne, bounds)].sort()).toEqual(['gf-ext-s', 'gf-ext-w']);
    // Straight from the south: only the north wall (the side walls are edge-on).
    expect([...backWalls(exterior, [0, -1], bounds)]).toEqual(['gf-ext-n']);
  });

  it('works for walls at any angle', () => {
    // A wall facing north-west on the far side of a camera in the south-east.
    const walls: WallFacing[] = [
      { wallId: 'nw', outward: [-Math.SQRT1_2, Math.SQRT1_2], mid: [0, 10] },
      { wallId: 'se', outward: [Math.SQRT1_2, -Math.SQRT1_2], mid: [10, 0] },
    ];
    expect([...backWalls(walls, [Math.SQRT1_2, -Math.SQRT1_2], [0, 0, 10, 10])]).toEqual(['nw']);
  });

  it('cuts a wall that faces away but stands at the front (a notch near the camera)', () => {
    const walls: WallFacing[] = [{ wallId: 'notch', outward: [0, 1], mid: [5, 1] }];
    // Camera in the south: the wall faces away, but it stands in the near part of the floor.
    expect(backWalls(walls, [0, -1], [0, 0, 10, 10]).size).toBe(0);
  });

  it('never counts inside walls', () => {
    const ids = exteriorWalls(first).map((f) => f.wallId);
    expect(ids).not.toContain('ff-middle');
    expect(ids).not.toContain('ff-office-bedroom');
  });
});

describe('floors', () => {
  it('shows the active floor, the floors below it, and hides the ones above', () => {
    const fromFirst = floorRoles(DEMO_PLAN, 'first');
    expect(fromFirst.get('first')).toBe('active');
    expect(fromFirst.get('ground')).toBe('below');
    const fromGround = floorRoles(DEMO_PLAN, 'ground');
    expect(fromGround.get('ground')).toBe('active');
    expect(fromGround.get('first')).toBe('hidden');
  });

  it('fills the gap between storeys with the slab', () => {
    expect(slabThickness(DEMO_PLAN, first)).toBeCloseTo(0.3);
    expect(slabThickness(DEMO_PLAN, ground)).toBe(PLINTH);
  });

  it('puts the robot on the floor of the rooms it cleans', () => {
    expect(robotFloor(DEMO_PLAN, {})?.id).toBe('ground');
    expect(robotFloor(DEMO_PLAN, { poseRoom: 'office' })?.id).toBe('first');
    expect(robotFloor(DEMO_PLAN, { vacuumRooms: [{ room: 'bedroom' }] })?.id).toBe('first');
    expect(robotFloor(DEMO_PLAN, { calibrationFloorId: 'ground', poseRoom: 'office' })?.id).toBe('ground');
  });
});

describe('footprint', () => {
  it('traces the outline of the house with its garden', () => {
    const loops = floorOutline(ground);
    expect(loops).toHaveLength(1);
    const loop = loops[0]!;
    expect(signedArea(loop)).toBeGreaterThan(0); // counter-clockwise
    // The house to the outer faces of its walls, plus the garden behind it.
    expect(polygonArea(loop)).toBeCloseTo(8.3 * 10.3 + 8 * 3.85, 3);
    expect(loop).toHaveLength(8);
  });

  it('fills courtyards and handles L-shapes', () => {
    const ring: PlanFloor = {
      id: 'r',
      name: 'Ring',
      elevation: 0,
      height: 2.6,
      openings: [],
      rooms: [],
      walls: [wall('s', [0, 0], [6, 0], 0.2), wall('e', [6, 0], [6, 6], 0.2), wall('n', [6, 6], [0, 6], 0.2), wall('w', [0, 6], [0, 0], 0.2)],
    };
    const loops = floorOutline(ring);
    expect(loops).toHaveLength(1);
    expect(polygonArea(loops[0]!)).toBeCloseTo(6.2 * 6.2, 3);
    const l = outlineOf([
      [[0, 0], [6, 0], [6, 3], [0, 3]],
      [[0, 3], [3, 3], [3, 6], [0, 6]],
    ]);
    expect(l).toHaveLength(1);
    expect(l[0]).toHaveLength(6);
    expect(polygonArea(l[0]!)).toBeCloseTo(27, 6);
  });

  it('follows slanted plans closely, with straight edges', () => {
    const diamond: Point[] = [[0, -2], [2, 0], [0, 2], [-2, 0]];
    const loops = outlineOf([diamond]);
    expect(loops).toHaveLength(1);
    expect(Math.abs(polygonArea(loops[0]!) - 8)).toBeLessThan(0.3);
    expect(loops[0]!.length).toBeLessThanOrEqual(8);
    // A house with a bay on one side: no apron out to the convex hull around the bay.
    const house: Point[] = [[0, 0], [6, 0], [6, 6], [0, 6], [0, 4], [-1, 3.5], [-1, 2.5], [0, 2]];
    const outline = outlineOf([house]);
    expect(outline).toHaveLength(1);
    expect(Math.abs(polygonArea(outline[0]!) - polygonArea(house))).toBeLessThan(0.4);
  });
});

describe('floor build', () => {
  const build = buildFloor(DEMO_PLAN, ground);

  it('builds every wall, with contact shadows only where they fall into a room', () => {
    expect(build.walls).toHaveLength(ground.walls.length);
    // The south wall's outer face looks out of the house: its shadow strips lie only inside.
    const south = ground.walls.find((w) => w.id === 'gf-ext-s')!;
    const outside = build.contact.filter((s) => s.far.every(([, y]) => y < south.a[1] - 0.1));
    expect(outside).toHaveLength(0);
    // The north wall faces the garden, a room too: strips on both sides.
    expect(build.contact.some((s) => s.far.some(([, y]) => y > 10.3))).toBe(true);
    // The wall between hall and living room ends free in the room: its strips fade out there, and at the door.
    const front = ground.walls.find((w) => w.id === 'gf-living-front')!;
    const along = build.contact.filter((s) => s.near.every(([, y]) => Math.abs(y - front.a[1]) < 0.1));
    expect(along.length).toBeGreaterThan(0);
    expect(along.some((s) => s.alpha[3] === 0 && Math.abs(s.near[3][0] - 5) < 1e-6)).toBe(true);
    expect(build.slab).toBe(PLINTH);
  });

  it('draws the flat plan cut at plan height: high windows as wall', () => {
    const pieces = flatWallPieces(first);
    // The bathroom window starts at 1.3 m, above the cut: no glass there.
    const glass = pieces.filter((p) => p.kind === 'glass');
    const bathWindowX = 1.5;
    expect(glass.some((p) => p.points.every(([x, y]) => Math.abs(x - bathWindowX) < 0.6 && Math.abs(y) < 0.2))).toBe(false);
    expect(glass.length).toBe(4);
  });
});

describe('prism buffers', () => {
  it('writes boxes with outward normals and front faces that agree with them', () => {
    const buf = allocatePrisms(1);
    // Clockwise in plan on purpose: the writer turns it round.
    writePrism(buf, 0, [[0, 1], [2, 1], [2, 0], [0, 0]], 0, 2.6, { top: [1, 1, 1], side: [1, 1, 1], foot: 0.8 });
    for (let t = 0; t < PRISM_INDICES / 3; t++) {
      const [i0, i1, i2] = [buf.index[t * 3]!, buf.index[t * 3 + 1]!, buf.index[t * 3 + 2]!];
      const v = (i: number) => [buf.position[i * 3]!, buf.position[i * 3 + 1]!, buf.position[i * 3 + 2]!];
      const [a, b, c] = [v(i0), v(i1), v(i2)];
      const e1 = [b[0]! - a[0]!, b[1]! - a[1]!, b[2]! - a[2]!];
      const e2 = [c[0]! - a[0]!, c[1]! - a[1]!, c[2]! - a[2]!];
      const n = [e1[1]! * e2[2]! - e1[2]! * e2[1]!, e1[2]! * e2[0]! - e1[0]! * e2[2]!, e1[0]! * e2[1]! - e1[1]! * e2[0]!];
      const area = Math.hypot(n[0]!, n[1]!, n[2]!);
      if (area < 1e-9) continue;
      const normal = [buf.normal[i0 * 3]!, buf.normal[i0 * 3 + 1]!, buf.normal[i0 * 3 + 2]!];
      expect(n[0]! * normal[0]! + n[1]! * normal[1]! + n[2]! * normal[2]!).toBeGreaterThan(0);
    }
    // The foot of the sides is darker than the rest.
    expect(Math.min(...Array.from(buf.color))).toBeCloseTo(0.8);
    expect(buf.position.length).toBe(PRISM_VERTICES * 3);
  });

  it('collapses a piece to nothing', () => {
    const buf = allocatePrisms(2);
    writePrism(buf, 1, [[0, 0], [1, 0], [1, 1], [0, 1]], 0, 1, { top: [1, 1, 1], side: [1, 1, 1], foot: 1 });
    collapsePrism(buf, 1, [0, 0], 0);
    const pts = new Set<string>();
    for (let v = PRISM_VERTICES; v < 2 * PRISM_VERTICES; v++) pts.add(Array.from(buf.position.slice(v * 3, v * 3 + 3)).join(','));
    expect(pts.size).toBe(1);
  });
});
