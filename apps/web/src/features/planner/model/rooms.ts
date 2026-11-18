/**
 * Keeping rooms in step with the walls. A room drawn as one box and later
 * split by an inner wall still has its old outline; when the new part becomes
 * a room of its own, the old room shrinks to the space it still has.
 */
import { labelAnchor, pointInPolygon, polygonArea, type PlanFloor, type Point } from '@thuis/shared';
import { samePolygon } from './edit';
import { enclosedFaces } from './graph';
import { simplifyPolygon } from './geometry';

/**
 * New outlines for rooms that cover `taken` (the outline of a room being
 * added) and more: each becomes the largest enclosed space inside it that is
 * not `taken`. Rooms that aren't split are left out.
 */
export function shrinkSplitRooms(floor: PlanFloor, taken: readonly Point[], ignoreRoomId?: string): Map<string, Point[]> {
  const out = new Map<string, Point[]>();
  if (taken.length < 3) return out;
  const inside = labelAnchor(taken);
  const takenArea = polygonArea(taken);
  const candidates = floor.rooms.filter(
    (r) => r.id !== ignoreRoomId && r.polygon.length >= 3 && pointInPolygon(inside, r.polygon) && polygonArea(r.polygon) > takenArea + 0.05,
  );
  if (!candidates.length) return out;
  const faces = enclosedFaces(floor.walls).map((f) => simplifyPolygon(f.polygon));
  for (const room of candidates) {
    let best: Point[] | null = null;
    let bestArea = 0;
    for (const face of faces) {
      if (samePolygon(face, taken)) continue;
      const area = polygonArea(face);
      // A part of this room: its middle lies in the room and it is not larger than the room.
      if (area > polygonArea(room.polygon) + 0.05 || area <= bestArea || !pointInPolygon(labelAnchor(face), room.polygon) || pointInPolygon(labelAnchor(face), taken)) continue;
      best = face;
      bestArea = area;
    }
    if (best && !samePolygon(best, room.polygon)) out.set(room.id, best);
  }
  return out;
}
