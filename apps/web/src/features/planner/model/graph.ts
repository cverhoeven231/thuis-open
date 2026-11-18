/**
 * Room detection: the wall centre lines as a planar graph, and its faces.
 *
 * Walls are drawn freely (a wall may end on the middle of another, or cross
 * it), so the centre lines are first split wherever they meet. Then every
 * directed edge is followed with the face on its left: at each corner the walk
 * takes the next edge clockwise from the way back, which traces the smallest
 * face. Bounded faces come out counter-clockwise (positive area); the outside
 * of each group of walls comes out clockwise.
 *
 * Loose ends (a stub wall in a room) are pruned first, so a room's outline
 * doesn't get a spike along them.
 */
import { pointInPolygon, polygonArea, signedArea, type PlanWall, type Point } from '@thuis/shared';
import { MERGE_TOLERANCE, dist, projectOnSegment, segmentIntersection, simplifyPolygon } from './geometry';

type WallLine = Pick<PlanWall, 'id' | 'a' | 'b'>;

export interface GraphEdge {
  a: number;
  b: number;
  /** Walls this edge lies on (overlapping walls give one edge). */
  wallIds: string[];
}

export interface PlanarGraph {
  vertices: Point[];
  edges: GraphEdge[];
}

export interface Face {
  /** Corner indices into the graph's vertices, in walking order. */
  vertices: number[];
  polygon: Point[];
  /** Signed: > 0 for bounded faces (counter-clockwise). */
  area: number;
  /** Walls along this face. */
  wallIds: string[];
}

/** Merges points closer than `tolerance` through a hash grid (cells of the tolerance). */
class VertexIndex {
  readonly points: Point[] = [];
  private readonly cells = new Map<string, number[]>();
  constructor(private readonly tolerance: number) {}

  private key(ix: number, iy: number) {
    return `${ix},${iy}`;
  }

  find(p: Point): number {
    const ix = Math.floor(p[0] / this.tolerance);
    const iy = Math.floor(p[1] / this.tolerance);
    let best = -1;
    let bestD = Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        for (const i of this.cells.get(this.key(ix + dx, iy + dy)) ?? []) {
          const d = dist(this.points[i]!, p);
          if (d <= this.tolerance && d < bestD) {
            best = i;
            bestD = d;
          }
        }
      }
    }
    if (best >= 0) return best;
    const index = this.points.push(p) - 1;
    const k = this.key(ix, iy);
    const cell = this.cells.get(k);
    if (cell) cell.push(index);
    else this.cells.set(k, [index]);
    return index;
  }
}

/** Splits the wall centre lines where they meet or cross and joins corners within `tolerance`. */
export function buildGraph(walls: readonly WallLine[], tolerance = MERGE_TOLERANCE): PlanarGraph {
  const segs = walls
    .filter((w) => dist(w.a, w.b) > tolerance)
    .map((w) => ({
      id: w.id,
      a: w.a,
      b: w.b,
      minX: Math.min(w.a[0], w.b[0]) - tolerance,
      maxX: Math.max(w.a[0], w.b[0]) + tolerance,
      minY: Math.min(w.a[1], w.b[1]) - tolerance,
      maxY: Math.max(w.a[1], w.b[1]) + tolerance,
      cuts: [0, 1] as number[],
    }))
    .sort((p, q) => p.minX - q.minX);

  // Sweep along x: only segments whose x-ranges overlap can meet.
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!;
    for (let j = i + 1; j < segs.length; j++) {
      const o = segs[j]!;
      if (o.minX > s.maxX) break;
      if (o.minY > s.maxY || o.maxY < s.minY) continue;
      const hit = segmentIntersection(s.a, s.b, o.a, o.b);
      if (hit) {
        s.cuts.push(hit.t);
        o.cuts.push(hit.u);
      }
      // T-junctions and near misses: an end lying on the other line.
      for (const [line, other] of [
        [s, o],
        [o, s],
      ] as const) {
        for (const end of [other.a, other.b]) {
          const pr = projectOnSegment(end, line.a, line.b);
          if (pr.distance <= tolerance) line.cuts.push(pr.t);
        }
      }
    }
  }

  const index = new VertexIndex(tolerance);
  const edgeMap = new Map<string, GraphEdge>();
  for (const s of segs) {
    const cuts = [...new Set(s.cuts.map((t) => Math.min(1, Math.max(0, t))))].sort((p, q) => p - q);
    let prev = -1;
    for (const t of cuts) {
      const v = index.find([s.a[0] + (s.b[0] - s.a[0]) * t, s.a[1] + (s.b[1] - s.a[1]) * t]);
      if (prev >= 0 && v !== prev) {
        const key = prev < v ? `${prev}-${v}` : `${v}-${prev}`;
        const existing = edgeMap.get(key);
        if (existing) {
          if (!existing.wallIds.includes(s.id)) existing.wallIds.push(s.id);
        } else edgeMap.set(key, { a: prev, b: v, wallIds: [s.id] });
      }
      prev = v;
    }
  }
  return { vertices: index.points, edges: [...edgeMap.values()] };
}

/** Drops loose ends, repeatedly, so stubs don't become spikes in room outlines. */
export function pruneLooseEnds(graph: PlanarGraph): PlanarGraph {
  let edges = graph.edges;
  for (;;) {
    const degree = new Map<number, number>();
    for (const e of edges) {
      degree.set(e.a, (degree.get(e.a) ?? 0) + 1);
      degree.set(e.b, (degree.get(e.b) ?? 0) + 1);
    }
    const kept = edges.filter((e) => degree.get(e.a)! > 1 && degree.get(e.b)! > 1);
    if (kept.length === edges.length) return { vertices: graph.vertices, edges: kept };
    edges = kept;
  }
}

/** Every face of the graph: bounded faces with positive area, outsides with negative area. */
export function traceFaces(graph: PlanarGraph): Face[] {
  const { vertices, edges } = graph;
  // Half-edge h: 2e goes a → b, 2e + 1 goes b → a.
  const from = (h: number) => (h % 2 === 0 ? edges[h >> 1]!.a : edges[h >> 1]!.b);
  const to = (h: number) => (h % 2 === 0 ? edges[h >> 1]!.b : edges[h >> 1]!.a);
  const outgoing = new Map<number, number[]>();
  for (let h = 0; h < edges.length * 2; h++) {
    const list = outgoing.get(from(h));
    if (list) list.push(h);
    else outgoing.set(from(h), [h]);
  }
  const angle = (h: number) => {
    const p = vertices[from(h)]!;
    const q = vertices[to(h)]!;
    return Math.atan2(q[1] - p[1], q[0] - p[0]);
  };
  // Counter-clockwise order around each corner; remember each half-edge's place.
  const place = new Map<number, number>();
  for (const list of outgoing.values()) {
    list.sort((p, q) => angle(p) - angle(q));
    list.forEach((h, i) => place.set(h, i));
  }
  const next = (h: number) => {
    const twin = h ^ 1;
    const around = outgoing.get(to(h))!;
    const i = place.get(twin)!;
    return around[(i - 1 + around.length) % around.length]!;
  };

  const seen = new Uint8Array(edges.length * 2);
  const faces: Face[] = [];
  for (let start = 0; start < edges.length * 2; start++) {
    if (seen[start]) continue;
    const corners: number[] = [];
    const wallIds = new Set<string>();
    let h = start;
    let guard = 0;
    while (!seen[h] && guard++ < edges.length * 2 + 2) {
      seen[h] = 1;
      corners.push(from(h));
      for (const id of edges[h >> 1]!.wallIds) wallIds.add(id);
      h = next(h);
    }
    const polygon = corners.map((v) => vertices[v]!);
    faces.push({ vertices: corners, polygon, area: signedArea(polygon), wallIds: [...wallIds] });
  }
  return faces;
}

/** Bounded faces (rooms enclosed by walls) of a set of walls, smallest first. */
export function enclosedFaces(walls: readonly WallLine[], tolerance = MERGE_TOLERANCE): Face[] {
  const faces = traceFaces(pruneLooseEnds(buildGraph(walls, tolerance)));
  return faces.filter((f) => f.area > 0.01).sort((p, q) => p.area - q.area);
}

export type RoomDetection =
  | { ok: true; polygon: Point[]; area: number }
  | { ok: false; reason: 'noWalls' | 'notEnclosed' };

/**
 * The outline of the space around `point`: the smallest bounded face that
 * contains it. Fails gracefully for open plans, so the editor can suggest
 * drawing the outline corner by corner instead.
 */
export function detectRoom(walls: readonly WallLine[], point: Point, tolerance = MERGE_TOLERANCE): RoomDetection {
  if (!walls.length) return { ok: false, reason: 'noWalls' };
  const face = enclosedFaces(walls, tolerance).find((f) => pointInPolygon(point, f.polygon));
  if (!face) return { ok: false, reason: 'notEnclosed' };
  const polygon = simplifyPolygon(face.polygon);
  return { ok: true, polygon, area: polygonArea(polygon) };
}

/**
 * Walls on the outside of the drawing (they border the unbounded face of
 * their group of walls): what a new floor copies so its outline lines up.
 */
export function exteriorWallIds(walls: readonly WallLine[], tolerance = MERGE_TOLERANCE): Set<string> {
  const faces = traceFaces(pruneLooseEnds(buildGraph(walls, tolerance)));
  const bounded = faces.filter((f) => f.area > 0);
  const out = new Set<string>();
  for (const f of faces) {
    if (f.area >= 0) continue;
    // A free-standing group inside a room (a column, a closet) is not the outside.
    const corner = f.vertices[0]!;
    const island = bounded.some((b) => !b.vertices.includes(corner) && pointInPolygon(f.polygon[0]!, b.polygon));
    if (!island) for (const id of f.wallIds) out.add(id);
  }
  return out;
}
