/**
 * Pure edits on the plan. Every function returns a new plan or floor and
 * leaves its input alone, so the editor can keep old versions for undo.
 *
 * Corners are shared by position, not by reference: walls that meet have an
 * end at the same point (within MERGE_TOLERANCE). Moving a corner moves every
 * wall end and room corner at that point, which keeps drawings connected
 * without a separate topology to maintain.
 */
import {
  DEMO_PLAN,
  PLAN_DEFAULTS,
  newPlanId,
  roomIdFromName,
  sortedFloors,
  wallLength,
  type HomePlan,
  type OpeningType,
  type PlanFloor,
  type PlanOpening,
  type PlanRoom,
  type PlanWall,
  type Point,
  type RoomType,
} from '@thuis/shared';
import { exteriorWallIds } from './graph';
import { MERGE_TOLERANCE, add, clamp, dist, dot, normalize, projectOnLine, projectOnSegment, samePoint, sub, tidy } from './geometry';

/** Walls shorter than this are dropped: 2 cm. */
export const MIN_WALL = 0.02;

/** Makes ids that are unique in the plan, also across one edit that adds several things. */
export type IdMaker = (prefix: string) => string;

export function allIds(plan: HomePlan): Set<string> {
  const ids = new Set<string>();
  for (const f of plan.floors) {
    ids.add(f.id);
    for (const w of f.walls) ids.add(w.id);
    for (const o of f.openings) ids.add(o.id);
    for (const r of f.rooms) ids.add(r.id);
  }
  return ids;
}

export function idMaker(plan: HomePlan): IdMaker {
  const taken = allIds(plan);
  return (prefix) => {
    const id = newPlanId(prefix, taken);
    taken.add(id);
    return id;
  };
}

export function roomIdsOf(plan: HomePlan): Set<string> {
  return new Set(plan.floors.flatMap((f) => f.rooms.map((r) => r.id)));
}

// --- plan and floors --------------------------------------------------------------

/** Applies `fn` to one floor; returns the same plan when nothing changed. */
export function updateFloor(plan: HomePlan, floorId: string, fn: (floor: PlanFloor) => PlanFloor): HomePlan {
  let changed = false;
  const floors = plan.floors.map((f) => {
    if (f.id !== floorId) return f;
    const next = fn(f);
    if (next !== f) changed = true;
    return next;
  });
  return changed ? { ...plan, floors } : plan;
}

export function emptyFloor(id: string, name: string, elevation = 0, height: number = PLAN_DEFAULTS.ceilingHeight): PlanFloor {
  return { id, name, elevation, height, walls: [], openings: [], rooms: [] };
}

/** A plan to edit: the saved plan, or one empty floor when there is none yet. */
export function initialDraft(plan: HomePlan, groundFloorName: string): HomePlan {
  if (plan.floors.length) return plan;
  return { ...plan, floors: [emptyFloor('ground', groundFloorName)] };
}

/** Elevation and height for a floor on top of the current top floor. */
export function nextFloorLevel(plan: HomePlan): { elevation: number; height: number } {
  const top = sortedFloors(plan).at(-1);
  if (!top) return { elevation: 0, height: PLAN_DEFAULTS.ceilingHeight };
  return { elevation: Math.round((top.elevation + top.height + PLAN_DEFAULTS.slab) * 1000) / 1000, height: top.height };
}

/** Adds a floor above the top one, optionally with copies of the top floor's outside walls. */
export function addFloorAbove(plan: HomePlan, name: string, copyOutline: boolean, ids: IdMaker): { plan: HomePlan; floorId: string } {
  const top = sortedFloors(plan).at(-1);
  const { elevation, height } = nextFloorLevel(plan);
  const floor = emptyFloor(ids('floor'), name, elevation, height);
  if (copyOutline && top) {
    const outside = exteriorWallIds(top.walls);
    floor.walls = top.walls.filter((w) => outside.has(w.id)).map((w) => ({ id: ids('wall'), a: w.a, b: w.b, thickness: w.thickness }));
  }
  return { plan: { ...plan, floors: [...plan.floors, floor] }, floorId: floor.id };
}

export function removeFloor(plan: HomePlan, floorId: string): HomePlan {
  return { ...plan, floors: plan.floors.filter((f) => f.id !== floorId) };
}

export function patchFloor(plan: HomePlan, floorId: string, patch: Partial<Pick<PlanFloor, 'name' | 'elevation' | 'height' | 'background'>>): HomePlan {
  return updateFloor(plan, floorId, (f) => {
    const next: PlanFloor = { ...f, ...patch };
    if ('background' in patch && patch.background === undefined) delete next.background;
    return next;
  });
}

/** A copy of the demo house, with names in the editor's language. */
export function examplePlan(names: { floors: Record<string, string>; rooms: Record<string, string> }): HomePlan {
  const copy = structuredClone(DEMO_PLAN) as HomePlan;
  for (const f of copy.floors) {
    f.name = names.floors[f.id] ?? f.name;
    for (const r of f.rooms) r.name = names.rooms[r.id] ?? r.name;
  }
  return copy;
}

// --- walls ------------------------------------------------------------------------

/**
 * Splits a wall in two at `point`. The first part keeps the id; openings past
 * the cut move to the second part with their offset measured from its start.
 */
export function splitWall(floor: PlanFloor, wallId: string, point: Point, newId: string): PlanFloor {
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return floor;
  const at = dist(wall.a, point);
  if (at < MIN_WALL || wallLength(wall) - at < MIN_WALL) return floor;
  const p = tidy(point);
  const first: PlanWall = { ...wall, b: p };
  const second: PlanWall = { ...wall, id: newId, a: p };
  return {
    ...floor,
    walls: floor.walls.flatMap((w) => (w.id === wallId ? [first, second] : [w])),
    openings: floor.openings.map((o) => (o.wallId === wallId && o.offset > at ? { ...o, wallId: newId, offset: o.offset - at } : o)),
  };
}

/**
 * Prepares a point where a new wall starts or ends: an existing corner nearby
 * is used as is; a point on the middle of a wall splits that wall there.
 */
function attachPoint(floor: PlanFloor, p: Point, ids: IdMaker, tolerance: number, skip?: ReadonlySet<string>): { floor: PlanFloor; point: Point } {
  for (const w of floor.walls) {
    if (skip?.has(w.id)) continue;
    if (samePoint(w.a, p, tolerance)) return { floor, point: w.a };
    if (samePoint(w.b, p, tolerance)) return { floor, point: w.b };
  }
  let best: { wall: PlanWall; point: Point; d: number } | null = null;
  for (const w of floor.walls) {
    if (skip?.has(w.id)) continue;
    const pr = projectOnSegment(p, w.a, w.b);
    if (pr.distance > tolerance || dist(pr.point, w.a) < MIN_WALL || dist(pr.point, w.b) < MIN_WALL) continue;
    if (!best || pr.distance < best.d) best = { wall: w, point: pr.point, d: pr.distance };
  }
  if (!best) return { floor, point: p };
  const point = tidy(best.point);
  return { floor: splitWall(floor, best.wall.id, point, ids('wall')), point };
}

/** Parts of a → b that are not already covered by a wall on the same line (drawing along a wall adds nothing twice). */
export function uncoveredParts(walls: readonly PlanWall[], a: Point, b: Point, tolerance = MERGE_TOLERANCE): Array<[Point, Point]> {
  const length = dist(a, b);
  if (length < MIN_WALL) return [];
  const dir = normalize(sub(b, a));
  const covered: Array<[number, number]> = [];
  for (const w of walls) {
    const pa = projectOnLine(w.a, a, b);
    const pb = projectOnLine(w.b, a, b);
    if (dist(pa.point, w.a) > tolerance || dist(pb.point, w.b) > tolerance) continue;
    const s0 = clamp(Math.min(pa.t, pb.t) * length, 0, length);
    const s1 = clamp(Math.max(pa.t, pb.t) * length, 0, length);
    if (s1 - s0 > tolerance) covered.push([s0, s1]);
  }
  covered.sort((p, q) => p[0] - q[0]);
  const parts: Array<[Point, Point]> = [];
  let cursor = 0;
  const at = (s: number): Point => tidy(s >= length ? b : s <= 0 ? a : add(a, [dir[0] * s, dir[1] * s]));
  for (const [s0, s1] of covered) {
    if (s0 - cursor >= MIN_WALL) parts.push([at(cursor), at(s0)]);
    cursor = Math.max(cursor, s1);
  }
  if (length - cursor >= MIN_WALL) parts.push([at(cursor), at(length)]);
  return parts;
}

export interface AddWallResult {
  floor: PlanFloor;
  /** Ids of the walls added (none when the wall was already there). */
  wallIds: string[];
}

/**
 * Adds a wall from a to b. Ends on an existing corner join it; ends on the
 * middle of a wall split that wall (a T-junction); stretches that run along an
 * existing wall are left out.
 */
export function addWall(floor: PlanFloor, a: Point, b: Point, thickness: number, ids: IdMaker, tolerance = MERGE_TOLERANCE): AddWallResult {
  let current = floor;
  const added: string[] = [];
  for (const [p, q] of uncoveredParts(floor.walls, a, b, tolerance)) {
    const start = attachPoint(current, p, ids, tolerance);
    const end = attachPoint(start.floor, q, ids, tolerance);
    current = end.floor;
    if (dist(start.point, end.point) < MIN_WALL) continue;
    const duplicate = current.walls.some(
      (w) => (samePoint(w.a, start.point, tolerance) && samePoint(w.b, end.point, tolerance)) || (samePoint(w.a, end.point, tolerance) && samePoint(w.b, start.point, tolerance)),
    );
    if (duplicate) continue;
    const wall: PlanWall = { id: ids('wall'), a: tidy(start.point), b: tidy(end.point), thickness };
    current = { ...current, walls: [...current.walls, wall] };
    added.push(wall.id);
  }
  return { floor: current, wallIds: added };
}

/** The four corners of a box, counter-clockwise from the lowest-left. */
export function boxCorners(p: Point, q: Point): Point[] {
  const x0 = Math.min(p[0], q[0]);
  const x1 = Math.max(p[0], q[0]);
  const y0 = Math.min(p[1], q[1]);
  const y1 = Math.max(p[1], q[1]);
  return [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
  ];
}

/** Four walls around a box; returns the box outline for the room inside. */
export function addBox(floor: PlanFloor, p: Point, q: Point, thickness: number, ids: IdMaker): { floor: PlanFloor; polygon: Point[]; wallIds: string[] } {
  const polygon = boxCorners(p, q).map(tidy);
  let current = floor;
  const wallIds: string[] = [];
  for (let i = 0; i < 4; i++) {
    const r = addWall(current, polygon[i]!, polygon[(i + 1) % 4]!, thickness, ids);
    current = r.floor;
    wallIds.push(...r.wallIds);
  }
  return { floor: current, polygon, wallIds };
}

export function removeWall(floor: PlanFloor, wallId: string): PlanFloor {
  return { ...floor, walls: floor.walls.filter((w) => w.id !== wallId), openings: floor.openings.filter((o) => o.wallId !== wallId) };
}

export function patchWall(floor: PlanFloor, wallId: string, patch: { thickness?: number; height?: number | null }): PlanFloor {
  return {
    ...floor,
    walls: floor.walls.map((w) => {
      if (w.id !== wallId) return w;
      const next: PlanWall = { ...w };
      if (patch.thickness !== undefined) next.thickness = clamp(patch.thickness, 0.02, 2);
      if (patch.height === null) delete next.height;
      else if (patch.height !== undefined) next.height = clamp(patch.height, 0.3, 20);
      return next;
    }),
  };
}

/**
 * Where an opening goes when its wall changes: it keeps its distance from the
 * end that stayed put (from a when only b moved, from b when only a moved),
 * its share of the length when both moved, and always stays inside the wall.
 */
export function reattachOffset(opening: Pick<PlanOpening, 'offset' | 'width'>, before: Pick<PlanWall, 'a' | 'b'>, after: Pick<PlanWall, 'a' | 'b'>): number {
  const l0 = wallLength(before);
  const l1 = wallLength(after);
  const aMoved = !samePoint(before.a, after.a, 1e-9);
  const bMoved = !samePoint(before.b, after.b, 1e-9);
  let offset = opening.offset;
  if (aMoved && !bMoved) offset = l1 - (l0 - opening.offset);
  else if (aMoved && bMoved) offset = l0 > 1e-9 ? opening.offset * (l1 / l0) : l1 / 2;
  return clampOffset(offset, opening.width, l1);
}

/** An opening's centre kept so the opening stays within its wall. */
export function clampOffset(offset: number, width: number, wallLen: number): number {
  if (wallLen <= width) return wallLen / 2;
  return clamp(offset, width / 2, wallLen - width / 2);
}

export interface PointMove {
  from: Point;
  to: Point;
}

/**
 * Moves every wall end and room corner at each `from` to its `to` in one
 * pass, then puts the openings of changed walls back in place.
 */
export function movePoints(floor: PlanFloor, moves: readonly PointMove[], tolerance = MERGE_TOLERANCE): PlanFloor {
  if (!moves.length) return floor;
  const target = (p: Point): Point | null => {
    for (const m of moves) if (samePoint(p, m.from, tolerance)) return m.to;
    return null;
  };
  const changed = new Map<string, PlanWall>();
  const walls = floor.walls.map((w) => {
    const a = target(w.a);
    const b = target(w.b);
    if (!a && !b) return w;
    const next = { ...w, a: tidy(a ?? w.a), b: tidy(b ?? w.b) };
    changed.set(w.id, w);
    return next;
  });
  const byId = new Map(walls.map((w) => [w.id, w]));
  const openings = floor.openings.map((o) => {
    const before = changed.get(o.wallId);
    if (!before) return o;
    return { ...o, offset: reattachOffset(o, before, byId.get(o.wallId)!) };
  });
  let roomsChanged = false;
  const rooms = floor.rooms.map((r) => {
    let touched = false;
    const polygon = r.polygon.map((p) => {
      const t = target(p);
      if (!t) return p;
      touched = true;
      return tidy(t);
    });
    if (!touched) return r;
    roomsChanged = true;
    return { ...r, polygon };
  });
  return { ...floor, walls, openings, rooms: roomsChanged ? rooms : floor.rooms };
}

export function moveCorner(floor: PlanFloor, from: Point, to: Point): PlanFloor {
  return movePoints(floor, [{ from, to }]);
}

/**
 * Everything that hangs on a wall: its own ends and whatever ends on it
 * (walls meeting it in a T, room corners along it). Moving the wall moves all
 * of it, so connected walls stretch along instead of coming loose.
 */
export function pointsOnWall(floor: PlanFloor, wallId: string, tolerance = MERGE_TOLERANCE): Point[] {
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return [];
  const out: Point[] = [wall.a, wall.b];
  const consider = (p: Point) => {
    if (projectOnSegment(p, wall.a, wall.b).distance <= tolerance && !out.some((q) => samePoint(q, p, tolerance))) out.push(p);
  };
  for (const w of floor.walls) {
    consider(w.a);
    consider(w.b);
  }
  for (const r of floor.rooms) for (const p of r.polygon) consider(p);
  return out;
}

export function moveWall(floor: PlanFloor, wallId: string, delta: Point): PlanFloor {
  return movePoints(
    floor,
    pointsOnWall(floor, wallId).map((p) => ({ from: p, to: add(p, delta) })),
  );
}

/** Sets a wall's length by moving its end b (walls connected there follow). */
export function setWallLength(floor: PlanFloor, wallId: string, length: number): PlanFloor {
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall || !(length >= MIN_WALL)) return floor;
  const dir = normalize(sub(wall.b, wall.a));
  if (dir[0] === 0 && dir[1] === 0) return floor;
  return moveCorner(floor, wall.b, [wall.a[0] + dir[0] * length, wall.a[1] + dir[1] * length]);
}

/** After a corner was dropped: if it landed on the middle of another wall, split that wall there. */
export function joinCorner(floor: PlanFloor, point: Point, ids: IdMaker, tolerance = MERGE_TOLERANCE): PlanFloor {
  const own = new Set(floor.walls.filter((w) => samePoint(w.a, point, tolerance) || samePoint(w.b, point, tolerance)).map((w) => w.id));
  for (const w of floor.walls) {
    if (own.has(w.id)) continue;
    const pr = projectOnSegment(point, w.a, w.b);
    if (pr.distance <= tolerance && dist(pr.point, w.a) >= MIN_WALL && dist(pr.point, w.b) >= MIN_WALL) {
      return splitWall(floor, w.id, point, ids('wall'));
    }
  }
  return floor;
}

/**
 * Tidies a floor after edits: joins wall ends within the tolerance, drops
 * walls that became too short or doubled, and openings without a wall.
 */
export function normalizeFloor(floor: PlanFloor, tolerance = MERGE_TOLERANCE): PlanFloor {
  // Corners through a hash grid, so large floors stay fast.
  const corners: Point[] = [];
  const cells = new Map<string, number[]>();
  const corner = (p: Point): number => {
    const ix = Math.floor(p[0] / tolerance);
    const iy = Math.floor(p[1] / tolerance);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const i of cells.get(`${ix + dx},${iy + dy}`) ?? []) if (samePoint(corners[i]!, p, tolerance)) return i;
      }
    }
    const i = corners.push(p) - 1;
    const key = `${ix},${iy}`;
    cells.set(key, [...(cells.get(key) ?? []), i]);
    return i;
  };
  let changed = false;
  const kept: PlanWall[] = [];
  const byEnds = new Map<string, PlanWall>();
  const movedOpenings = new Map<string, { wallId: string; reversed: boolean }>();
  for (const w of floor.walls) {
    const ia = corner(w.a);
    const ib = corner(w.b);
    const a = corners[ia]!;
    const b = corners[ib]!;
    if (a !== w.a || b !== w.b) changed = true;
    if (ia === ib || dist(a, b) < MIN_WALL) {
      changed = true;
      continue;
    }
    const key = ia < ib ? `${ia}-${ib}` : `${ib}-${ia}`;
    const twin = byEnds.get(key);
    if (twin) {
      changed = true;
      movedOpenings.set(w.id, { wallId: twin.id, reversed: twin.a !== a });
      continue;
    }
    const next = a === w.a && b === w.b ? w : { ...w, a, b };
    byEnds.set(key, next);
    kept.push(next);
  }
  const byId = new Map(kept.map((w) => [w.id, w]));
  const openings: PlanOpening[] = [];
  for (const o of floor.openings) {
    const move = movedOpenings.get(o.wallId);
    const wallId = move?.wallId ?? o.wallId;
    const wall = byId.get(wallId);
    if (!wall) {
      changed = true;
      continue;
    }
    const length = wallLength(wall);
    const offset = clampOffset(move?.reversed ? length - o.offset : o.offset, o.width, length);
    if (move || Math.abs(offset - o.offset) > 1e-9) {
      changed = true;
      openings.push({ ...o, wallId, offset });
    } else openings.push(o);
  }
  return changed ? { ...floor, walls: kept, openings } : floor;
}

// --- openings ---------------------------------------------------------------------

const OPENING_PREFIX: Record<OpeningType, string> = { door: 'door', window: 'window', opening: 'opening', slidingDoor: 'sliding-door' };

export function addOpening(floor: PlanFloor, wallId: string, type: OpeningType, offset: number, ids: IdMaker): { floor: PlanFloor; openingId: string | null } {
  const wall = floor.walls.find((w) => w.id === wallId);
  if (!wall) return { floor, openingId: null };
  const length = wallLength(wall);
  if (length < 0.3) return { floor, openingId: null };
  const d = PLAN_DEFAULTS[type];
  const width = Math.round(Math.min(d.width, length - 0.1) * 1000) / 1000;
  const opening: PlanOpening = {
    id: ids(OPENING_PREFIX[type]),
    wallId,
    type,
    offset: clampOffset(offset, width, length),
    width,
    sill: d.sill,
    head: d.head,
    ...(type === 'door' ? { hinge: 'start' as const, swing: 'left' as const } : {}),
  };
  return { floor: { ...floor, openings: [...floor.openings, opening] }, openingId: opening.id };
}

export function removeOpening(floor: PlanFloor, openingId: string): PlanFloor {
  return { ...floor, openings: floor.openings.filter((o) => o.id !== openingId) };
}

export type OpeningPatch = Partial<Pick<PlanOpening, 'offset' | 'width' | 'sill' | 'head' | 'hinge' | 'swing' | 'type'>>;

/**
 * Changes an opening and keeps it valid: inside its wall, at least 10 cm wide,
 * its top above its bottom. A new type brings that type's heights.
 */
export function patchOpening(floor: PlanFloor, openingId: string, patch: OpeningPatch): PlanFloor {
  return {
    ...floor,
    openings: floor.openings.map((o) => {
      if (o.id !== openingId) return o;
      const wall = floor.walls.find((w) => w.id === o.wallId);
      let next: PlanOpening = { ...o, ...patch };
      if (patch.type && patch.type !== o.type) {
        const d = PLAN_DEFAULTS[patch.type];
        next = { ...next, sill: patch.sill ?? d.sill, head: patch.head ?? d.head };
        if (patch.type === 'door') next = { ...next, hinge: next.hinge ?? 'start', swing: next.swing ?? 'left' };
        else {
          delete next.hinge;
          delete next.swing;
        }
      }
      const length = wall ? wallLength(wall) : Infinity;
      next.width = clamp(next.width, 0.1, Math.max(0.1, Math.min(30, length)));
      next.sill = clamp(next.sill, 0, 19.8);
      next.head = clamp(next.head, next.sill + 0.1, 20);
      next.offset = wall ? clampOffset(next.offset, next.width, length) : next.offset;
      return next;
    }),
  };
}

/** The four ways a door can hang, in the order F steps through them. */
const DOOR_STATES: Array<Pick<PlanOpening, 'hinge' | 'swing'>> = [
  { hinge: 'start', swing: 'left' },
  { hinge: 'start', swing: 'right' },
  { hinge: 'end', swing: 'right' },
  { hinge: 'end', swing: 'left' },
];

/** The next way for a door to hang: swing side first, then the hinge. */
export function flippedDoor(opening: Pick<PlanOpening, 'hinge' | 'swing'>): Pick<PlanOpening, 'hinge' | 'swing'> {
  const i = DOOR_STATES.findIndex((s) => s.hinge === (opening.hinge ?? 'start') && s.swing === (opening.swing ?? 'left'));
  return DOOR_STATES[(i + 1) % DOOR_STATES.length]!;
}

// --- rooms ------------------------------------------------------------------------

/** "Bedroom", or "Bedroom 2" when the floor already has one. */
export function defaultRoomName(label: string, existing: readonly string[]): string {
  const names = new Set(existing.map((n) => n.trim().toLowerCase()));
  if (!names.has(label.toLowerCase())) return label;
  for (let i = 2; ; i++) if (!names.has(`${label} ${i}`.toLowerCase())) return `${label} ${i}`;
}

export interface NewRoom {
  name: string;
  type: RoomType;
  kind?: PlanRoom['kind'];
  polygon: Point[];
}

/** Adds a room; its id comes from its name, unique across all floors (devices are mapped to it). */
export function addRoom(plan: HomePlan, floorId: string, room: NewRoom): { plan: HomePlan; roomId: string } {
  const id = roomIdFromName(room.name, roomIdsOf(plan));
  const placed: PlanRoom = {
    id,
    name: room.name.trim().slice(0, 60) || id,
    type: room.type,
    kind: room.kind ?? (room.type === 'outdoor' ? 'outdoor' : 'indoor'),
    polygon: room.polygon.map(tidy),
  };
  return { plan: updateFloor(plan, floorId, (f) => ({ ...f, rooms: [...f.rooms, placed] })), roomId: id };
}

export type RoomPatch = Partial<Pick<PlanRoom, 'name' | 'type' | 'kind' | 'polygon'>> & { floorStyle?: PlanRoom['floorStyle'] | null };

/** Changes a room wherever it is. Renaming keeps the id, so devices stay mapped. */
export function patchRoom(plan: HomePlan, roomId: string, patch: RoomPatch): HomePlan {
  const floor = plan.floors.find((f) => f.rooms.some((r) => r.id === roomId));
  if (!floor) return plan;
  return updateFloor(plan, floor.id, (f) => ({
    ...f,
    rooms: f.rooms.map((r) => {
      if (r.id !== roomId) return r;
      const { floorStyle, ...rest } = patch;
      const next: PlanRoom = { ...r, ...rest };
      if (rest.polygon) next.polygon = rest.polygon.map(tidy);
      if (floorStyle === null) delete next.floorStyle;
      else if (floorStyle !== undefined) next.floorStyle = floorStyle;
      return next;
    }),
  }));
}

export function removeRoom(plan: HomePlan, roomId: string): HomePlan {
  const floor = plan.floors.find((f) => f.rooms.some((r) => r.id === roomId));
  if (!floor) return plan;
  return updateFloor(plan, floor.id, (f) => ({ ...f, rooms: f.rooms.filter((r) => r.id !== roomId) }));
}

/** Moves a room (with its id) to another floor. */
export function moveRoomToFloor(plan: HomePlan, roomId: string, floorId: string): HomePlan {
  const from = plan.floors.find((f) => f.rooms.some((r) => r.id === roomId));
  if (!from || from.id === floorId || !plan.floors.some((f) => f.id === floorId)) return plan;
  const room = from.rooms.find((r) => r.id === roomId)!;
  return {
    ...plan,
    floors: plan.floors.map((f) =>
      f.id === from.id ? { ...f, rooms: f.rooms.filter((r) => r.id !== roomId) } : f.id === floorId ? { ...f, rooms: [...f.rooms, room] } : f,
    ),
  };
}

export function moveRoomCorner(plan: HomePlan, roomId: string, index: number, point: Point): HomePlan {
  const floor = plan.floors.find((f) => f.rooms.some((r) => r.id === roomId));
  const room = floor?.rooms.find((r) => r.id === roomId);
  if (!room || index < 0 || index >= room.polygon.length) return plan;
  return patchRoom(plan, roomId, { polygon: room.polygon.map((p, i) => (i === index ? point : p)) });
}

/** Whether two outlines are the same shape (same corners, any start and direction). */
export function samePolygon(p: readonly Point[], q: readonly Point[], tolerance = 0.02): boolean {
  if (p.length !== q.length || !p.length) return false;
  return p.every((a) => q.some((b) => samePoint(a, b, tolerance)));
}

/** Area-weighted direction check, used to keep box outlines counter-clockwise. */
export function isCounterClockwise(polygon: readonly Point[]): boolean {
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) sum += polygon[j]![0] * polygon[i]![1] - polygon[i]![0] * polygon[j]![1];
  return sum > 0;
}

/** The part of a drag that goes across a wall (along its normal): walls are dragged sideways only. */
export function acrossWall(wall: Pick<PlanWall, 'a' | 'b'>, delta: Point): Point {
  const dir = normalize(sub(wall.b, wall.a));
  const normal: Point = [-dir[1], dir[0]];
  const k = dot(delta, normal);
  return [normal[0] * k, normal[1] * k];
}
