/**
 * What is under the pointer. Geometry instead of DOM targets, so touch can
 * have a generous reach and the order of preference is explicit:
 * handles of the selection, openings, wall corners, walls, then rooms.
 */
import { openingSpan, pointAlong, pointInPolygon, polygonArea, type PlanFloor, type Point } from '@thuis/shared';
import { dist, projectOnSegment } from './geometry';

export type Hit =
  | { kind: 'roomCorner'; roomId: string; index: number }
  | { kind: 'opening'; id: string }
  | { kind: 'corner'; point: Point }
  | { kind: 'wall'; id: string }
  | { kind: 'room'; id: string };

export interface HitOptions {
  /** Metres. */
  tolerance: number;
  /** The selected room shows its corners as handles. */
  selectedRoomId?: string | null;
  /** Leave out corners (e.g. for the delete tool). */
  corners?: boolean;
}

export function hitTest(floor: PlanFloor, p: Point, opts: HitOptions): Hit | null {
  const tol = opts.tolerance;
  if (opts.selectedRoomId) {
    const room = floor.rooms.find((r) => r.id === opts.selectedRoomId);
    if (room) {
      let best = -1;
      let bestD = tol;
      room.polygon.forEach((c, i) => {
        const d = dist(c, p);
        if (d <= bestD) {
          best = i;
          bestD = d;
        }
      });
      if (best >= 0) return { kind: 'roomCorner', roomId: room.id, index: best };
    }
  }

  const walls = new Map(floor.walls.map((w) => [w.id, w]));
  let opening: { id: string; d: number } | null = null;
  for (const o of floor.openings) {
    const wall = walls.get(o.wallId);
    if (!wall) continue;
    const [s0, s1] = openingSpan(wall, o);
    const pr = projectOnSegment(p, pointAlong(wall, s0), pointAlong(wall, s1));
    const reach = Math.max(tol, wall.thickness / 2 + tol / 2);
    // Door leaves swing out into the room: their arc counts too.
    const leafReach = o.type === 'door' ? Math.max(reach, Math.min(o.width, 1.2) * 0.6) : reach;
    if (pr.distance <= leafReach && (!opening || pr.distance < opening.d)) opening = { id: o.id, d: pr.distance };
  }
  if (opening && opening.d <= tol * 1.5) return { kind: 'opening', id: opening.id };

  if (opts.corners !== false) {
    let corner: Point | null = null;
    let bestD = tol;
    for (const w of floor.walls) {
      for (const c of [w.a, w.b]) {
        const d = dist(c, p);
        if (d <= bestD) {
          corner = c;
          bestD = d;
        }
      }
    }
    if (corner) return { kind: 'corner', point: corner };
  }

  let wall: { id: string; d: number } | null = null;
  for (const w of floor.walls) {
    const d = projectOnSegment(p, w.a, w.b).distance;
    if (d <= w.thickness / 2 + tol / 2 && (!wall || d < wall.d)) wall = { id: w.id, d };
  }
  if (wall) return { kind: 'wall', id: wall.id };
  if (opening) return { kind: 'opening', id: opening.id };

  // Nested rooms: the smallest one under the pointer.
  let room: { id: string; area: number } | null = null;
  for (const r of floor.rooms) {
    if (r.polygon.length < 3 || !pointInPolygon(p, r.polygon)) continue;
    const area = polygonArea(r.polygon);
    if (!room || area < room.area) room = { id: r.id, area };
  }
  return room ? { kind: 'room', id: room.id } : null;
}
