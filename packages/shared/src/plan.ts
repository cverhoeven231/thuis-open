/**
 * The home's floor plan, drawn in the plan editor (Settings → Floor plan) and
 * stored by the server in `<DATA_DIR>/<mode>/plan.json`.
 *
 * Plan coordinates are metres: x to the right, y up (away from the viewer) as
 * drawn in the editor. In three.js a plan point (x, y) at height h above a
 * floor at elevation e is (x, e + h, -y).
 *
 * Devices are mapped to room ids, never to geometry, so a plan can be redrawn
 * without touching the device mapping as long as its rooms keep their ids.
 */
import type { RoomType } from './rooms';

export type Point = [number, number];
/** x0, y0, x1, y1 */
export type Rect = [number, number, number, number];

export const PLAN_VERSION = 1;

/** Ids of floors, walls, openings and rooms. */
export const PLAN_ID_PATTERN = /^[a-z0-9][a-z0-9_-]{0,63}$/;

export const PLAN_LIMITS = {
  floors: 12,
  wallsPerFloor: 1500,
  openingsPerFloor: 800,
  roomsPerFloor: 120,
  polygonPoints: 256,
  /** Coordinates stay within ±extent metres. */
  extent: 1000,
  nameLength: 60,
  /** Tracing images (bytes). */
  imageBytes: 12 * 1024 * 1024,
} as const;

export const PLAN_DEFAULTS = {
  exteriorWall: 0.3,
  interiorWall: 0.1,
  ceilingHeight: 2.6,
  /** Floor slab between storeys, added to a new floor's elevation. */
  slab: 0.3,
  /** The cutaway: walls are cut at this height above their floor (like a floor plan section). */
  cutHeight: 1.1,
  door: { width: 0.9, sill: 0, head: 2.1 },
  window: { width: 1.2, sill: 0.9, head: 2.2 },
  opening: { width: 1.0, sill: 0, head: 2.1 },
  slidingDoor: { width: 2.4, sill: 0, head: 2.3 },
} as const;

export interface PlanWall {
  id: string;
  /** Centre line, start. */
  a: Point;
  /** Centre line, end. */
  b: Point;
  /** Metres. */
  thickness: number;
  /** Metres above the floor; absent = the floor's ceiling height. */
  height?: number;
}

export type OpeningType = 'door' | 'window' | 'opening' | 'slidingDoor';

export interface PlanOpening {
  id: string;
  wallId: string;
  type: OpeningType;
  /** Distance along the wall from `a` to the opening's centre, metres. */
  offset: number;
  width: number;
  /** Bottom of the opening above the floor (0 for doors). */
  sill: number;
  /** Top of the opening above the floor. */
  head: number;
  /** Doors: the end of the opening the hinge is at, seen along a → b. */
  hinge?: 'start' | 'end';
  /** Doors: the side of the wall the leaf opens to, seen along a → b. */
  swing?: 'left' | 'right';
}

export type RoomKind = 'indoor' | 'outdoor';
/** How the floor of a room looks in 3D. */
export type FloorStyle = 'dry' | 'wet' | 'utility' | 'outdoor';

export interface PlanRoom {
  /** Stable id; devices are mapped to it. */
  id: string;
  name: string;
  type: RoomType;
  kind: RoomKind;
  /** Outline in plan metres; [] while the room has not been drawn (it still works, just not in 3D). */
  polygon: Point[];
  /** Absent: follows the type (bathroom → wet, outdoor → outdoor, …). */
  floorStyle?: FloorStyle;
}

/** A tracing image under a floor in the editor. Never shown in the app itself. */
export interface PlanBackground {
  imageId: string;
  /** Image size in pixels. */
  width: number;
  height: number;
  /** Metres per image pixel. */
  scale: number;
  /** Plan position of the image's top-left corner. */
  origin: Point;
  /** Degrees, counter-clockwise. */
  rotation: number;
  /** 0–1 */
  opacity: number;
}

export interface PlanFloor {
  id: string;
  name: string;
  /** Height of the floor surface above ground level, metres. */
  elevation: number;
  /** Ceiling height, metres. */
  height: number;
  walls: PlanWall[];
  openings: PlanOpening[];
  rooms: PlanRoom[];
  background?: PlanBackground;
}

export interface HomePlan {
  version: typeof PLAN_VERSION;
  /** Compass bearing (degrees clockwise from true north) of the plan's +y direction. */
  northBearing: number;
  /** Lowest floor first. */
  floors: PlanFloor[];
  updatedAt: string;
}

export function emptyPlan(): HomePlan {
  return { version: PLAN_VERSION, northBearing: 0, floors: [], updatedAt: new Date(0).toISOString() };
}

/** A room together with the floor it is on. */
export interface PlacedRoom extends PlanRoom {
  floorId: string;
  /** Position in the home's room order (floors bottom-up, rooms as listed). */
  index: number;
}

// --- lookups --------------------------------------------------------------------

/** Every room of the plan, floors bottom-up, rooms in their listed order. */
export function planRooms(plan: HomePlan): PlacedRoom[] {
  const out: PlacedRoom[] = [];
  for (const floor of sortedFloors(plan)) {
    for (const room of floor.rooms) out.push({ ...room, floorId: floor.id, index: out.length });
  }
  return out;
}

export function sortedFloors(plan: HomePlan): PlanFloor[] {
  return [...plan.floors].sort((a, b) => a.elevation - b.elevation);
}

export function findRoom(plan: HomePlan, roomId: string | null | undefined): PlacedRoom | undefined {
  if (!roomId) return undefined;
  return planRooms(plan).find((r) => r.id === roomId);
}

export function floorOfRoom(plan: HomePlan, roomId: string | null | undefined): PlanFloor | undefined {
  if (!roomId) return undefined;
  return plan.floors.find((f) => f.rooms.some((r) => r.id === roomId));
}

export function findFloor(plan: HomePlan, floorId: string | null | undefined): PlanFloor | undefined {
  if (!floorId) return undefined;
  return plan.floors.find((f) => f.id === floorId);
}

/** The floor people live on: the lowest one with indoor rooms, else the lowest one. */
export function mainFloor(plan: HomePlan): PlanFloor | undefined {
  const floors = sortedFloors(plan);
  return floors.find((f) => f.rooms.some((r) => r.kind === 'indoor' && r.polygon.length >= 3)) ?? floors[0];
}

export function roomIds(plan: HomePlan): Set<string> {
  return new Set(plan.floors.flatMap((f) => f.rooms.map((r) => r.id)));
}

/** The room of a floor a plan point lies in, if any. Indoor rooms win over outdoor ones. */
export function roomAtPoint(floor: PlanFloor, point: Point): PlanRoom | undefined {
  const hits = floor.rooms.filter((r) => r.polygon.length >= 3 && pointInPolygon(point, r.polygon));
  return hits.find((r) => r.kind === 'indoor') ?? hits[0];
}

export function floorStyleOf(room: Pick<PlanRoom, 'floorStyle' | 'type' | 'kind'>): FloorStyle {
  if (room.floorStyle) return room.floorStyle;
  if (room.kind === 'outdoor') return 'outdoor';
  if (room.type === 'bathroom' || room.type === 'toilet' || room.type === 'laundry') return 'wet';
  if (room.type === 'hall' || room.type === 'storage' || room.type === 'garage' || room.type === 'stairs') return 'utility';
  return 'dry';
}

// --- geometry -------------------------------------------------------------------

export function pointInPolygon([x, y]: Point, polygon: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xi, yi] = polygon[i]!;
    const [xj, yj] = polygon[j]!;
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Signed area: positive when counter-clockwise. */
export function signedArea(polygon: readonly Point[]): number {
  let sum = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    sum += polygon[j]![0] * polygon[i]![1] - polygon[i]![0] * polygon[j]![1];
  }
  return sum / 2;
}

export function polygonArea(polygon: readonly Point[]): number {
  return Math.abs(signedArea(polygon));
}

export function polygonBounds(points: readonly Point[]): Rect {
  if (!points.length) return [0, 0, 0, 0];
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const [x, y] of points) {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  }
  return [x0, y0, x1, y1];
}

export function polygonCentroid(polygon: readonly Point[]): Point {
  const a = signedArea(polygon);
  if (Math.abs(a) < 1e-9) {
    const [x0, y0, x1, y1] = polygonBounds(polygon);
    return [(x0 + x1) / 2, (y0 + y1) / 2];
  }
  let cx = 0;
  let cy = 0;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const [xj, yj] = polygon[j]!;
    const [xi, yi] = polygon[i]!;
    const f = xj * yi - xi * yj;
    cx += (xj + xi) * f;
    cy += (yj + yi) * f;
  }
  return [cx / (6 * a), cy / (6 * a)];
}

function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}

function distanceToOutline(point: Point, polygon: readonly Point[]): number {
  let best = Infinity;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    best = Math.min(best, distanceToSegment(point, polygon[j]!, polygon[i]!));
  }
  return best;
}

/**
 * Where a room's label goes: the centroid when it lies well inside, otherwise
 * the point farthest from the outline on a grid (L-shaped halls, notches).
 */
export function labelAnchor(polygon: readonly Point[]): Point {
  if (polygon.length < 3) return [0, 0];
  const centroid = polygonCentroid(polygon);
  const [x0, y0, x1, y1] = polygonBounds(polygon);
  const size = Math.min(x1 - x0, y1 - y0);
  if (pointInPolygon(centroid, polygon) && distanceToOutline(centroid, polygon) > size * 0.3) return centroid;
  let best: Point = centroid;
  let bestD = pointInPolygon(centroid, polygon) ? distanceToOutline(centroid, polygon) : -1;
  const steps = 24;
  for (let i = 1; i < steps; i++) {
    for (let j = 1; j < steps; j++) {
      const p: Point = [x0 + ((x1 - x0) * i) / steps, y0 + ((y1 - y0) * j) / steps];
      if (!pointInPolygon(p, polygon)) continue;
      const d = distanceToOutline(p, polygon);
      if (d > bestD) {
        bestD = d;
        best = p;
      }
    }
  }
  return best;
}

export function wallLength(wall: Pick<PlanWall, 'a' | 'b'>): number {
  return Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]);
}

/** Unit vector along a → b. */
export function wallDirection(wall: Pick<PlanWall, 'a' | 'b'>): Point {
  const len = wallLength(wall) || 1;
  return [(wall.b[0] - wall.a[0]) / len, (wall.b[1] - wall.a[1]) / len];
}

/** Unit normal to the left of a → b. */
export function wallNormal(wall: Pick<PlanWall, 'a' | 'b'>): Point {
  const [dx, dy] = wallDirection(wall);
  return [-dy, dx];
}

/** The point at distance `t` along the wall from a. */
export function pointAlong(wall: Pick<PlanWall, 'a' | 'b'>, t: number): Point {
  const [dx, dy] = wallDirection(wall);
  return [wall.a[0] + dx * t, wall.a[1] + dy * t];
}

/** Where an opening starts and ends along its wall (metres from a), kept within the wall. */
export function openingSpan(wall: Pick<PlanWall, 'a' | 'b'>, opening: Pick<PlanOpening, 'offset' | 'width'>): [number, number] {
  const len = wallLength(wall);
  const width = Math.min(opening.width, len);
  const centre = Math.max(width / 2, Math.min(len - width / 2, opening.offset));
  return [centre - width / 2, centre + width / 2];
}

/** The four corners of a wall's footprint (a-left, b-left, b-right, a-right). */
export function wallOutline(wall: PlanWall, from = 0, to = wallLength(wall)): Point[] {
  const [nx, ny] = wallNormal(wall);
  const h = wall.thickness / 2;
  const p0 = pointAlong(wall, from);
  const p1 = pointAlong(wall, to);
  return [
    [p0[0] + nx * h, p0[1] + ny * h],
    [p1[0] + nx * h, p1[1] + ny * h],
    [p1[0] - nx * h, p1[1] - ny * h],
    [p0[0] - nx * h, p0[1] - ny * h],
  ];
}

/**
 * A wall split along its length into what stands at each stretch: solid wall
 * from the floor to the top, or an opening with wall below its sill (windows)
 * and above its head. Used for 3D boxes and for the flat plan.
 */
export interface WallStretch {
  from: number;
  to: number;
  /** Absent for solid wall. */
  opening?: PlanOpening;
}

export function wallStretches(wall: PlanWall, openings: readonly PlanOpening[]): WallStretch[] {
  const len = wallLength(wall);
  const spans = openings
    .filter((o) => o.wallId === wall.id)
    .map((o) => ({ o, span: openingSpan(wall, o) }))
    .sort((a, b) => a.span[0] - b.span[0]);
  const out: WallStretch[] = [];
  let cursor = 0;
  for (const { o, span } of spans) {
    const from = Math.max(cursor, span[0]);
    const to = Math.min(len, span[1]);
    if (to <= from + 1e-6) continue; // overlapping openings: the first one wins
    if (from > cursor + 1e-6) out.push({ from: cursor, to: from });
    out.push({ from, to, opening: o });
    cursor = to;
  }
  if (len > cursor + 1e-6) out.push({ from: cursor, to: len });
  return out;
}

/** Bounds of everything drawn on a floor (walls with their thickness, rooms). */
export function floorBounds(floor: PlanFloor): Rect | null {
  const points: Point[] = [];
  for (const w of floor.walls) points.push(...wallOutline(w));
  for (const r of floor.rooms) points.push(...r.polygon);
  return points.length ? polygonBounds(points) : null;
}

/** Bounds of every floor together; null for an empty plan. */
export function planBounds(plan: HomePlan): Rect | null {
  const rects = plan.floors.map(floorBounds).filter((r): r is Rect => r !== null);
  if (!rects.length) return null;
  return [
    Math.min(...rects.map((r) => r[0])),
    Math.min(...rects.map((r) => r[1])),
    Math.max(...rects.map((r) => r[2])),
    Math.max(...rects.map((r) => r[3])),
  ];
}

/** Whether a plan has anything to show in 3D. */
export function hasDrawing(plan: HomePlan): boolean {
  return plan.floors.some((f) => f.walls.length > 0 || f.rooms.some((r) => r.polygon.length >= 3));
}

/** A fresh id for something in the plan: a readable prefix and a random suffix. */
export function newPlanId(prefix: string, taken?: ReadonlySet<string>): string {
  const base = prefix.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'id';
  for (;;) {
    const id = `${base}-${Math.random().toString(36).slice(2, 7)}`;
    if (!taken?.has(id)) return id;
  }
}

/** A room id from its name ("Living room" → "living-room"), unique within `taken`. */
export function roomIdFromName(name: string, taken: ReadonlySet<string>): string {
  const base =
    name
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48) || 'room';
  if (!taken.has(base)) return base;
  for (let i = 2; ; i++) if (!taken.has(`${base}-${i}`)) return `${base}-${i}`;
}
