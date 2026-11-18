import {
  pointAlong,
  pointInPolygon,
  polygonBounds,
  wallLength,
  wallNormal,
  wallOutline,
  type PlanFloor,
  type Point,
  type Rect,
} from '@thuis/shared';

/*
 * Which walls are outside walls, and which way they face. Only outside walls
 * can stay standing in the cutaway ("back walls": the ones on the far side of
 * the home as seen from the camera); everything else is cut to plan height.
 */

export interface WallFacing {
  wallId: string;
  /** Unit vector (plan coordinates) from the wall to the outside. */
  outward: Point;
  /** Middle of the centre line. */
  mid: Point;
}

/** How far from the wall face a side is probed for a room. */
const PROBE = 0.12;
/** Without drawn rooms, walls at least this thick count as outside walls. */
const THICK = 0.2;

/**
 * Outside walls of a floor: indoor rooms on one side only (probed at a few
 * points along the wall, the majority decides). Outdoor rooms (a garden, a
 * balcony) count as outside. Without any drawn indoor rooms, thick walls are
 * outside walls, facing away from the middle of the floor.
 */
export function exteriorWalls(floor: PlanFloor): WallFacing[] {
  const indoor = floor.rooms.filter((r) => r.kind === 'indoor' && r.polygon.length >= 3).map((r) => r.polygon);
  const out: WallFacing[] = [];
  const centre = floorCentre(floor);
  for (const wall of floor.walls) {
    const len = wallLength(wall);
    if (len < 1e-6) continue;
    const n = wallNormal(wall);
    const mid = pointAlong(wall, len / 2);
    if (!indoor.length) {
      if (wall.thickness < THICK) continue;
      const away = (mid[0] - centre[0]) * n[0] + (mid[1] - centre[1]) * n[1];
      out.push({ wallId: wall.id, outward: away >= 0 ? n : [-n[0], -n[1]], mid });
      continue;
    }
    let leftOut = 0;
    let rightOut = 0;
    for (const f of [0.2, 0.5, 0.8]) {
      const [x, y] = pointAlong(wall, len * f);
      const reach = wall.thickness / 2 + PROBE;
      const left = inside([x + n[0] * reach, y + n[1] * reach], indoor);
      const right = inside([x - n[0] * reach, y - n[1] * reach], indoor);
      if (right && !left) leftOut++;
      else if (left && !right) rightOut++;
    }
    if (leftOut >= 2 || (leftOut === 1 && rightOut === 0 && len < 1)) out.push({ wallId: wall.id, outward: n, mid });
    else if (rightOut >= 2 || (rightOut === 1 && leftOut === 0 && len < 1)) out.push({ wallId: wall.id, outward: [-n[0], -n[1]], mid });
  }
  return out;
}

function inside(p: Point, polygons: readonly Point[][]): boolean {
  return polygons.some((poly) => pointInPolygon(p, poly));
}

function floorCentre(floor: PlanFloor): Point {
  const pts = floor.walls.flatMap((w) => wallOutline(w));
  if (!pts.length) return [0, 0];
  const [x0, y0, x1, y1] = polygonBounds(pts);
  return [(x0 + x1) / 2, (y0 + y1) / 2];
}

/** The camera's horizontal direction in plan coordinates, from the home towards the camera. */
export function planViewDirection(azimuth: number): Point {
  // camera-controls: the camera sits at (sin az, ·, cos az) from its target in three.js space; plan y = −z.
  return [Math.sin(azimuth), -Math.cos(azimuth)];
}

/**
 * The outside walls that stay standing for a camera looking from `toCamera`
 * (unit vector in plan coordinates, from the home towards the camera): they
 * face away from the camera, and stand in the far part of the floor, so a
 * wall in the notch of an L-shaped home that happens to face away from the
 * camera doesn't block the rooms behind it.
 */
export function backWalls(walls: readonly WallFacing[], toCamera: Point, bounds: Rect): Set<string> {
  const [x0, y0, x1, y1] = bounds;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  // Half the floor's depth along the view direction.
  const reach = (Math.abs(toCamera[0]) * (x1 - x0) + Math.abs(toCamera[1]) * (y1 - y0)) / 2;
  const out = new Set<string>();
  for (const w of walls) {
    const facing = w.outward[0] * toCamera[0] + w.outward[1] * toCamera[1];
    const depth = (w.mid[0] - cx) * toCamera[0] + (w.mid[1] - cy) * toCamera[1];
    if (facing < -0.2 && depth <= reach * 0.35) out.add(w.wallId);
  }
  return out;
}
