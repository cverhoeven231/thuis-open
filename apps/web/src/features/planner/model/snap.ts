/**
 * Where a pointer lands while drawing. In order of preference: an existing
 * corner, a wall (for T-junctions, along the drawing angle when possible),
 * then the angle from the previous point (0/45/90°) with a length on the grid,
 * lined up with nearby corners. Holding Shift or Alt ("free") skips the angle,
 * grid and lining up, but still joins corners and walls so rooms stay closed.
 *
 * Tolerances are in metres; the canvas converts its pixel tolerance with the
 * zoom, so snapping feels the same at every zoom level.
 */
import { wallLength, type PlanOpening, type PlanWall, type Point } from '@thuis/shared';
import { clampOffset } from './edit';
import { add, angleOf, directionFromDegrees, dist, dot, mul, projectOnLine, projectOnSegment, rayLineIntersection, roundPoint, roundTo, sub } from './geometry';

export type SnapKind = 'corner' | 'wall' | 'angle' | 'grid' | 'free';

export interface SnapResult {
  point: Point;
  kind: SnapKind;
  /** The wall a 'wall' snap landed on. */
  wallId?: string;
  /** Dashed helper lines to show (lining up with a corner). */
  guides: Array<[Point, Point]>;
}

export interface SnapOptions {
  walls: readonly Pick<PlanWall, 'id' | 'a' | 'b'>[];
  /** Extra corners to snap to (the chain being drawn, room corners). */
  points?: readonly Point[];
  /** Metres. */
  tolerance: number;
  /** Grid step, metres. */
  grid: number;
  /** The previous point of a chain: enables angle snapping and lengths on the grid. */
  from?: Point;
  /** Shift/Alt held: no angle, grid or lining up. */
  free?: boolean;
  /** Angle step for angle snapping, degrees. */
  angleStep?: number;
}

function corners(opts: SnapOptions): Point[] {
  const out: Point[] = [];
  for (const w of opts.walls) out.push(w.a, w.b);
  if (opts.points) out.push(...opts.points);
  return out;
}

function nearestCorner(raw: Point, opts: SnapOptions): Point | null {
  let best: Point | null = null;
  let bestD = opts.tolerance;
  for (const c of corners(opts)) {
    const d = dist(raw, c);
    if (d <= bestD) {
      best = c;
      bestD = d;
    }
  }
  return best;
}

function nearestWall(raw: Point, opts: SnapOptions): { wall: Pick<PlanWall, 'id' | 'a' | 'b'>; point: Point; distance: number } | null {
  let best: { wall: Pick<PlanWall, 'id' | 'a' | 'b'>; point: Point; distance: number } | null = null;
  for (const wall of opts.walls) {
    const pr = projectOnSegment(raw, wall.a, wall.b);
    if (pr.distance <= opts.tolerance && (!best || pr.distance < best.distance)) best = { wall, point: pr.point, distance: pr.distance };
  }
  return best;
}

/** Lines a point up with corners that share (almost) its x or y. */
function lineUp(p: Point, opts: SnapOptions, axes: { x: boolean; y: boolean }): { point: Point; guides: Array<[Point, Point]> } {
  let x = p[0];
  let y = p[1];
  let gx: Point | null = null;
  let gy: Point | null = null;
  let bestX = opts.tolerance;
  let bestY = opts.tolerance;
  for (const c of corners(opts)) {
    if (opts.from && c === opts.from) continue;
    const dx = Math.abs(c[0] - p[0]);
    const dy = Math.abs(c[1] - p[1]);
    // Only corners at some distance: lining up with a neighbour 5 cm away is noise.
    if (axes.x && dx <= bestX && dy > opts.tolerance) {
      bestX = dx;
      x = c[0];
      gx = c;
    }
    if (axes.y && dy <= bestY && dx > opts.tolerance) {
      bestY = dy;
      y = c[1];
      gy = c;
    }
  }
  const point: Point = [x, y];
  const guides: Array<[Point, Point]> = [];
  if (gx) guides.push([gx, point]);
  if (gy) guides.push([gy, point]);
  return { point, guides };
}

export function snapPoint(raw: Point, opts: SnapOptions): SnapResult {
  const corner = nearestCorner(raw, opts);
  if (corner) return { point: corner, kind: 'corner', guides: [] };

  const wall = nearestWall(raw, opts);
  if (opts.free) {
    if (wall) return { point: wall.point, kind: 'wall', wallId: wall.wall.id, guides: [] };
    return { point: raw, kind: 'free', guides: [] };
  }

  if (opts.from && dist(opts.from, raw) > 1e-6) {
    const step = opts.angleStep ?? 45;
    const angle = Math.round(angleOf(opts.from, raw) / step) * step;
    const dir = directionFromDegrees(angle);
    if (wall) {
      // Along the drawing angle up to the wall, when that lands near the pointer.
      const hit = rayLineIntersection(opts.from, dir, wall.wall.a, wall.wall.b);
      if (hit && hit.s > 0 && hit.t >= 0 && hit.t <= 1 && dist(hit.point, raw) <= opts.tolerance * 2) {
        return { point: hit.point, kind: 'wall', wallId: wall.wall.id, guides: [] };
      }
      return { point: wall.point, kind: 'wall', wallId: wall.wall.id, guides: [] };
    }
    const length = Math.max(roundTo(dot(sub(raw, opts.from), dir), opts.grid), 0);
    const onRay = add(opts.from, mul(dir, length));
    const horizontal = Math.abs(dir[1]) < 1e-9;
    const vertical = Math.abs(dir[0]) < 1e-9;
    if (horizontal || vertical) {
      // Slide along the ray to line up with a corner (the other axis is fixed by the angle).
      const lined = lineUp(onRay, opts, { x: horizontal, y: vertical });
      if (lined.guides.length) return { point: lined.point, kind: 'angle', guides: lined.guides };
    }
    return { point: onRay, kind: 'angle', guides: [] };
  }

  if (wall) {
    // Grid position projected onto the wall keeps T-junctions on round numbers for straight walls.
    const pr = projectOnSegment(roundPoint(raw, opts.grid), wall.wall.a, wall.wall.b);
    const point = dist(pr.point, raw) <= opts.tolerance * 1.5 ? pr.point : wall.point;
    return { point, kind: 'wall', wallId: wall.wall.id, guides: [] };
  }
  const lined = lineUp(roundPoint(raw, opts.grid), opts, { x: true, y: true });
  return { point: lined.point, kind: 'grid', guides: lined.guides };
}

export interface OpeningPlacement {
  wallId: string;
  offset: number;
  width: number;
}

/**
 * Where an opening goes for a pointer: the nearest wall within reach (its
 * thickness counts), centred on the pointer on 5 cm steps, kept inside the wall.
 */
export function placeOpening(walls: readonly PlanWall[], raw: Point, tolerance: number, width: number): OpeningPlacement | null {
  let best: { wall: PlanWall; t: number; d: number } | null = null;
  for (const wall of walls) {
    const pr = projectOnSegment(raw, wall.a, wall.b);
    const reach = wall.thickness / 2 + tolerance;
    if (pr.distance <= reach && (!best || pr.distance < best.d)) best = { wall, t: pr.t, d: pr.distance };
  }
  if (!best) return null;
  const length = wallLength(best.wall);
  if (length < 0.3) return null;
  const w = Math.min(width, length - 0.1);
  return { wallId: best.wall.id, width: w, offset: clampOffset(roundTo(best.t * length, 0.05), w, length) };
}

/**
 * An opening's new centre while it's dragged along its wall (5 cm steps unless
 * free). `grab` is where along the opening it was picked up, so it doesn't jump.
 */
export function slideOpening(wall: Pick<PlanWall, 'a' | 'b'>, opening: Pick<PlanOpening, 'width'>, raw: Point, grab = 0, free = false): number {
  const length = wallLength(wall);
  const t = projectOnLine(raw, wall.a, wall.b).t * length - grab;
  return clampOffset(free ? t : roundTo(t, 0.05), opening.width, length);
}
