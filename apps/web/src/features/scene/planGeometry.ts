import {
  PLAN_DEFAULTS,
  floorBounds,
  pointAlong,
  wallLength,
  wallNormal,
  wallStretches,
  type PlanFloor,
  type PlanOpening,
  type PlanWall,
  type Point,
  type Rect,
} from '@thuis/shared';
import { exteriorWalls } from './model/exterior';
import { rectAcross, squareEnds, stretchQuad, wallEnds } from './model/joints';

/*
 * The flat plan: a floor cut at plan height, as polygons for SVG. Used by the
 * fallback plan (no WebGL) and by the robot map alignment in Settings.
 */

export interface FlatWallPiece {
  points: Point[];
  kind: 'solid' | 'glass';
  exterior: boolean;
}

/**
 * Each wall split into solid stretches and glazing, leaving gaps for doors
 * and openings: what a floor plan shows at `cutHeight`. Windows whose sill is
 * above the cut show as wall.
 */
export function flatWallPieces(floor: PlanFloor, cutHeight: number = PLAN_DEFAULTS.cutHeight): FlatWallPiece[] {
  const ends = wallEnds(floor.walls);
  const outside = new Set(exteriorWalls(floor).map((w) => w.wallId));
  const out: FlatWallPiece[] = [];
  for (const wall of floor.walls) {
    const len = wallLength(wall);
    if (len < 1e-6) continue;
    const e = ends.get(wall.id) ?? squareEnds(wall);
    const exterior = outside.has(wall.id);
    for (const { from, to, opening } of wallStretches(wall, floor.openings)) {
      const glazed = opening && ((opening.type === 'window' && opening.sill < cutHeight) || opening.type === 'slidingDoor');
      if (!opening || (opening.type === 'window' && !glazed)) {
        out.push({ points: stretchQuad(wall, from, to, e), kind: 'solid', exterior });
      } else if (glazed) {
        out.push({ points: rectAcross(wall, from, to, Math.max(0.05, wall.thickness * 0.45)), kind: 'glass', exterior });
      }
    }
  }
  return out;
}

/** A door's leaf and swing for the plan: the leaf standing open at 90° and the arc it sweeps. */
export interface DoorSwing {
  hinge: Point;
  /** End of the open leaf. */
  open: Point;
  /** Where the closed leaf would end (the other side of the opening). */
  closed: Point;
  /** Length of the leaf (the opening's width), the arc's radius. */
  radius: number;
}

export function doorSwings(floor: PlanFloor): DoorSwing[] {
  const walls = new Map(floor.walls.map((w) => [w.id, w]));
  const out: DoorSwing[] = [];
  for (const o of floor.openings) {
    if (o.type !== 'door') continue;
    const wall = walls.get(o.wallId);
    if (!wall) continue;
    const swing = doorSwing(wall, o);
    if (swing) out.push(swing);
  }
  return out;
}

function doorSwing(wall: PlanWall, o: PlanOpening): DoorSwing | null {
  const stretch = wallStretches(wall, [o]).find((s) => s.opening);
  if (!stretch) return null;
  const n = wallNormal(wall);
  const side = o.swing === 'right' ? -1 : 1;
  const face = (wall.thickness / 2) * side;
  const atHinge = o.hinge === 'end' ? stretch.to : stretch.from;
  const atOther = o.hinge === 'end' ? stretch.from : stretch.to;
  const width = stretch.to - stretch.from;
  const h = pointAlong(wall, atHinge);
  const c = pointAlong(wall, atOther);
  const hinge: Point = [h[0] + n[0] * face, h[1] + n[1] * face];
  const closed: Point = [c[0] + n[0] * face, c[1] + n[1] * face];
  const open: Point = [hinge[0] + n[0] * side * width, hinge[1] + n[1] * side * width];
  return { hinge, open, closed, radius: width };
}

export type Orientation = 'upright' | 'rotated';

/** Map plan metres to drawing units within `bounds`. 'rotated' turns the plan 90° clockwise for wide frames. */
export function projector(bounds: Rect, orientation: Orientation) {
  const [minX, minY, maxX, maxY] = bounds;
  const width = orientation === 'upright' ? maxX - minX : maxY - minY;
  const height = orientation === 'upright' ? maxY - minY : maxX - minX;
  const project = ([x, y]: Point): Point => (orientation === 'upright' ? [x - minX, maxY - y] : [y - minY, x - minX]);
  const points = (pts: readonly Point[]) => pts.map((p) => project(p).join(',')).join(' ');
  return { width, height, project, points };
}

/** Whether a plan is better drawn turned (its long side across a wide frame). */
export function orientationFor(bounds: Rect, frameAspect: number): Orientation {
  const [x0, y0, x1, y1] = bounds;
  const planAspect = (x1 - x0) / Math.max(0.01, y1 - y0);
  // Turn when that makes the plan's shape match the frame's better.
  const upright = Math.abs(Math.log(planAspect / frameAspect));
  const rotated = Math.abs(Math.log(1 / planAspect / frameAspect));
  return rotated + 0.15 < upright ? 'rotated' : 'upright';
}

/** A floor's bounds with a margin, or a small default area for an empty floor. */
export function paddedBounds(floor: PlanFloor | undefined, pad = 0): Rect {
  const b = (floor && floorBounds(floor)) ?? [0, 0, 4, 4];
  return [b[0] - pad, b[1] - pad, b[2] + pad, b[3] + pad];
}
