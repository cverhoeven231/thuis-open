import {
  floorBounds,
  pointInPolygon,
  signedArea,
  sortedFloors,
  wallDirection,
  wallLength,
  wallNormal,
  wallStretches,
  type HomePlan,
  type PlanFloor,
  type PlanWall,
  type Point,
  type Rect,
} from '@thuis/shared';
import { exteriorWalls, type WallFacing } from './exterior';
import { slabThickness } from './floors';
import { floorOutline } from './footprint';
import { rectAcross, squareEnds, wallEnds, type WallEnds } from './joints';
import { wallPieces, type Piece } from './pieces';

/*
 * Everything the 3D view needs to know about one floor, as plain data: the
 * wall pieces (opaque and glass), which walls are outside walls, the outline
 * for the slab, and soft contact shadows along the foot of the walls. Built
 * once per plan; the scene turns it into a few merged meshes.
 */

export interface WallBuild {
  id: string;
  /** Full height above the floor. */
  top: number;
  /** Set for outside walls (they may stay standing in the cutaway). */
  facing: WallFacing | null;
  /** Indices into FloorBuild.solid / FloorBuild.glass. */
  solid: number[];
  glass: number[];
}

/**
 * A soft shadow strip on the floor along the foot of a wall, in three parts
 * along it: `near` lies against the wall (start, fade-in done, fade-out
 * starts, end), `far` is the same four points where the shade has faded out.
 * `alpha` is the darkness at the near points: 0 at an end that fades (a door,
 * a free end), 1 at an end that runs on into another wall.
 */
export interface ContactStrip {
  near: [Point, Point, Point, Point];
  far: [Point, Point, Point, Point];
  alpha: [number, number, number, number];
}

export interface FloorBuild {
  floor: PlanFloor;
  solid: Piece[];
  glass: Piece[];
  walls: WallBuild[];
  exterior: WallFacing[];
  /** The floor's outline (rooms and walls merged), counter-clockwise loops. */
  outline: Point[][];
  /** Thickness of the slab under the floor. */
  slab: number;
  contact: ContactStrip[];
  bounds: Rect | null;
}

/** How far contact shadows reach from a wall onto the floor (metres). */
export const CONTACT_REACH = 0.38;
/** Balconies and terraces above this height get a railing along their open edges. */
const RAILING_FROM = 0.3;
const RAILING_HEIGHT = 1.0;

export function buildFloor(plan: HomePlan, floor: PlanFloor): FloorBuild {
  const ends = wallEnds(floor.walls);
  const exterior = exteriorWalls(floor);
  const facingById = new Map(exterior.map((f) => [f.wallId, f]));
  const solid: Piece[] = [];
  const glass: Piece[] = [];
  const walls: WallBuild[] = [];
  const roomPolygons = floor.rooms.filter((r) => r.polygon.length >= 3).map((r) => r.polygon);
  const contact: ContactStrip[] = [];

  for (const wall of floor.walls) {
    if (wallLength(wall) < 1e-6) continue;
    const top = wall.height ?? floor.height;
    const facing = facingById.get(wall.id) ?? null;
    const wallEnd = ends.get(wall.id) ?? squareEnds(wall);
    const pieces = wallPieces(wall, floor.openings, wallEnd, top, facing !== null);
    const build: WallBuild = { id: wall.id, top, facing, solid: [], glass: [] };
    for (const p of pieces.solid) {
      build.solid.push(solid.length);
      solid.push(p);
    }
    contact.push(...contactStrips(wall, floor, wallEnd, roomPolygons));
    for (const p of pieces.glass) {
      build.glass.push(glass.length);
      glass.push(p);
    }
    walls.push(build);
  }

  if (floor.elevation > RAILING_FROM) railings(floor, solid, glass);

  return {
    floor,
    solid,
    glass,
    walls,
    exterior,
    outline: floorOutline(floor),
    slab: slabThickness(plan, floor),
    contact,
    bounds: floorBounds(floor),
  };
}

export function buildPlan(plan: HomePlan): FloorBuild[] {
  return sortedFloors(plan).map((f) => buildFloor(plan, f));
}

/**
 * Contact shadows along both faces of a wall, where that face looks into a
 * room (never into thin air outside). One strip per run of wall standing on
 * the floor (solid wall and the wall under windows); where a run stops at a
 * door or a free end the strip fades out along the wall, and where it meets
 * another wall it runs on into that one.
 */
function contactStrips(wall: PlanWall, floor: PlanFloor, ends: WallEnds, rooms: readonly Point[][]): ContactStrip[] {
  const len = wallLength(wall);
  // Runs of wall that stand on the floor, merged.
  const runs: Array<[number, number]> = [];
  for (const { from, to, opening } of wallStretches(wall, floor.openings)) {
    const standing = !opening || (opening.type === 'window' && opening.sill > 1e-3);
    if (!standing) continue;
    const last = runs[runs.length - 1];
    if (last && Math.abs(last[1] - from) < 1e-6) last[1] = to;
    else runs.push([from, to]);
  }
  const d = wallDirection(wall);
  const n = wallNormal(wall);
  const h = wall.thickness / 2;
  const out: ContactStrip[] = [];
  for (const [from, to] of runs) {
    const atStart = from < 1e-6;
    const atEnd = to > len - 1e-6;
    const fadeStart = !(atStart && ends.startJoined);
    const fadeEnd = !(atEnd && ends.endJoined);
    for (const side of [1, -1]) {
      const a = atStart ? (side > 0 ? ends.startLeft : ends.startRight) : from;
      const b = atEnd ? (side > 0 ? ends.endLeft : ends.endRight) : to;
      if (b - a < 1e-3) continue;
      const nx = n[0] * side;
      const ny = n[1] * side;
      const at = (t: number, off: number): Point => [wall.a[0] + d[0] * t + nx * off, wall.a[1] + d[1] * t + ny * off];
      const probe = at((a + b) / 2, h + 0.15);
      if (!rooms.some((poly) => pointInPolygon(probe, poly))) continue;
      // Fade over the reach at fading ends (over half the run when it is short).
      const fade = Math.min(CONTACT_REACH, (b - a) / 2);
      const stops = [a, fadeStart ? a + fade : a, fadeEnd ? b - fade : b, b];
      out.push({
        near: stops.map((t) => at(t, h)) as ContactStrip['near'],
        far: stops.map((t) => at(t, h + CONTACT_REACH)) as ContactStrip['far'],
        alpha: [fadeStart ? 0 : 1, 1, 1, fadeEnd ? 0 : 1],
      });
    }
  }
  return out;
}

/** A glass balustrade with a top rail along the edges of balconies and terraces that no wall closes. */
function railings(floor: PlanFloor, solid: Piece[], glass: Piece[]) {
  for (const room of floor.rooms) {
    if (room.kind !== 'outdoor' || room.polygon.length < 3) continue;
    const inward = signedArea(room.polygon) > 0 ? 1 : -1;
    const poly = room.polygon;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.2) continue;
      const mid: Point = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (floor.walls.some((w) => distanceToSegment(mid, w.a, w.b) < w.thickness / 2 + 0.05)) continue;
      const edge: PlanWall = { id: `${room.id}-rail-${i}`, a, b, thickness: 0.05 };
      solid.push({ kind: 'railing', wallId: null, quad: rectAcross(edge, 0, len, 0.05, inward * 0.05), y0: RAILING_HEIGHT - 0.04, y1: RAILING_HEIGHT });
      glass.push({ kind: 'glass', wallId: null, quad: rectAcross(edge, 0.02, len - 0.02, 0.014, inward * 0.05), y0: 0.04, y1: RAILING_HEIGHT - 0.04 });
    }
  }
}

function distanceToSegment([px, py]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const len2 = dx * dx + dy * dy;
  const t = len2 ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / len2)) : 0;
  return Math.hypot(px - (ax + t * dx), py - (ay + t * dy));
}
