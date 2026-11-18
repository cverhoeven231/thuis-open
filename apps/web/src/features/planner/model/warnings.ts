/**
 * Things worth a second look, never blocking a save: openings that overlap in
 * one wall or don't fit it, and rooms that overlap each other.
 */
import { labelAnchor, openingSpan, pointInPolygon, polygonBounds, wallLength, type PlanFloor, type Point } from '@thuis/shared';
import { cross, sub } from './geometry';

export type PlanWarning =
  | { kind: 'openingsOverlap'; ids: [string, string] }
  | { kind: 'openingTooWide'; id: string }
  | { kind: 'roomsOverlap'; ids: [string, string] };

/** True when segments a–b and c–d cross at a point inside both (touching and running along each other don't count). */
function properCrossing(a: Point, b: Point, c: Point, d: Point): boolean {
  const eps = 1e-6;
  const d1 = cross(sub(b, a), sub(c, a));
  const d2 = cross(sub(b, a), sub(d, a));
  const d3 = cross(sub(d, c), sub(a, c));
  const d4 = cross(sub(d, c), sub(b, c));
  return ((d1 > eps && d2 < -eps) || (d1 < -eps && d2 > eps)) && ((d3 > eps && d4 < -eps) || (d3 < -eps && d4 > eps));
}

function boundsOverlap(p: readonly Point[], q: readonly Point[]): boolean {
  const [a0, a1, a2, a3] = polygonBounds(p);
  const [b0, b1, b2, b3] = polygonBounds(q);
  return a0 < b2 - 1e-6 && b0 < a2 - 1e-6 && a1 < b3 - 1e-6 && b1 < a3 - 1e-6;
}

/**
 * Whether two room outlines overlap: their edges cross, or one lies inside the
 * other. Rooms that only share walls (neighbours) don't count.
 */
export function polygonsOverlap(p: readonly Point[], q: readonly Point[]): boolean {
  if (p.length < 3 || q.length < 3 || !boundsOverlap(p, q)) return false;
  for (let i = 0; i < p.length; i++) {
    const a = p[i]!;
    const b = p[(i + 1) % p.length]!;
    for (let j = 0; j < q.length; j++) if (properCrossing(a, b, q[j]!, q[(j + 1) % q.length]!)) return true;
  }
  return pointInPolygon(labelAnchor(p), q) || pointInPolygon(labelAnchor(q), p);
}

export function floorWarnings(floor: PlanFloor): PlanWarning[] {
  const out: PlanWarning[] = [];
  const walls = new Map(floor.walls.map((w) => [w.id, w]));
  const byWall = new Map<string, typeof floor.openings>();
  for (const o of floor.openings) byWall.set(o.wallId, [...(byWall.get(o.wallId) ?? []), o]);
  for (const [wallId, openings] of byWall) {
    const wall = walls.get(wallId);
    if (!wall) continue;
    const length = wallLength(wall);
    for (const o of openings) if (o.width > length + 1e-6) out.push({ kind: 'openingTooWide', id: o.id });
    const spans = openings.map((o) => ({ id: o.id, span: openingSpan(wall, o) })).sort((p, q) => p.span[0] - q.span[0]);
    for (let i = 1; i < spans.length; i++) {
      const prev = spans[i - 1]!;
      const cur = spans[i]!;
      if (cur.span[0] < prev.span[1] - 0.01) out.push({ kind: 'openingsOverlap', ids: [prev.id, cur.id] });
    }
  }
  const rooms = floor.rooms.filter((r) => r.polygon.length >= 3);
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      if (polygonsOverlap(rooms[i]!.polygon, rooms[j]!.polygon)) out.push({ kind: 'roomsOverlap', ids: [rooms[i]!.id, rooms[j]!.id] });
    }
  }
  return out;
}
