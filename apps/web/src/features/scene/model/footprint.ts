import { pointInPolygon, polygonBounds, signedArea, type PlanFloor, type Point, type Rect } from '@thuis/shared';
import { squareEnds, stretchQuad, wallEnds } from './joints';

/*
 * A floor's outline seen from above: everything drawn on it (rooms, indoor
 * and outdoor, and walls with their thickness) merged into one or more
 * outlines without holes. The slab under a floor and the building's base are
 * built along it.
 *
 * Plans drawn along the axes (nearly all homes) get their exact outline: the
 * shapes are cut into a grid at their own corner coordinates, the cells that
 * lie in a shape are kept, holes are filled, and the edge is traced. Plans
 * with slanted walls go through the same steps on a fine regular grid (a few
 * centimetres), and the traced staircase is simplified back to straight
 * edges: within a grid cell of the real outline, which is plenty for a slab
 * edge and the base below. Only very large plans fall back to the convex hull.
 */

const ROUND = 1000; // millimetres
/** Above this many grid cells the hull is used (a huge or very irregular plan). */
const MAX_CELLS = 60_000;
/** Slanted plans: the regular grid has about this many cells along the plan's longest side, and never finer than MIN_CELL metres. */
const RASTER_CELLS = 240;
const MIN_CELL = 0.04;

const key = (v: number) => Math.round(v * ROUND) / ROUND;

/** The shapes on a floor: room outlines and wall footprints (with their joints closed). */
export function floorShapes(floor: PlanFloor): Point[][] {
  const ends = wallEnds(floor.walls);
  const shapes: Point[][] = floor.rooms.filter((r) => r.polygon.length >= 3).map((r) => r.polygon);
  for (const wall of floor.walls) {
    const e = ends.get(wall.id) ?? squareEnds(wall);
    const len = Math.hypot(wall.b[0] - wall.a[0], wall.b[1] - wall.a[1]);
    if (len < 1e-6) continue;
    shapes.push(stretchQuad(wall, 0, len, e));
  }
  return shapes;
}

function axisAligned(shapes: readonly Point[][]): boolean {
  for (const shape of shapes) {
    for (let i = 0; i < shape.length; i++) {
      const [ax, ay] = shape[i]!;
      const [bx, by] = shape[(i + 1) % shape.length]!;
      if (Math.abs(key(ax) - key(bx)) > 1e-9 && Math.abs(key(ay) - key(by)) > 1e-9) return false;
    }
  }
  return true;
}

/** Outlines (counter-clockwise, plan metres) of a set of shapes; empty when there are none. */
export function outlineOf(shapes: readonly Point[][]): Point[][] {
  const usable = shapes.filter((s) => s.length >= 3 && Math.abs(signedArea(s)) > 1e-6);
  if (!usable.length) return [];
  if (axisAligned(usable)) {
    const xs = [...new Set(usable.flatMap((s) => s.map((p) => key(p[0]))))].sort((a, b) => a - b);
    const ys = [...new Set(usable.flatMap((s) => s.map((p) => key(p[1]))))].sort((a, b) => a - b);
    const loops = gridOutline(usable, xs, ys);
    if (loops) return loops;
  } else {
    const loops = rasterOutline(usable);
    if (loops) return loops;
  }
  const hull = convexHull(usable.flat());
  return hull.length >= 3 ? [hull] : [];
}

/** A floor's outline: rooms (indoor and outdoor) and walls merged. */
export function floorOutline(floor: PlanFloor): Point[][] {
  return outlineOf(floorShapes(floor));
}

/** Bounds of a set of outlines; null when empty. */
export function outlineBounds(loops: readonly Point[][]): Rect | null {
  const pts = loops.flat();
  return pts.length ? polygonBounds(pts) : null;
}

/** Slanted plans: the grid outline on a fine regular grid, its staircase simplified to straight edges. */
function rasterOutline(shapes: readonly Point[][]): Point[][] | null {
  const [x0, y0, x1, y1] = polygonBounds(shapes.flat());
  const cell = Math.max(MIN_CELL, Math.max(x1 - x0, y1 - y0) / RASTER_CELLS);
  const range = (from: number, to: number) => {
    const out: number[] = [];
    for (let v = from - cell; v <= to + cell * 1.5; v += cell) out.push(v);
    return out;
  };
  const loops = gridOutline(shapes, range(x0, x1), range(y0, y1));
  if (!loops) return null;
  const simple = loops.map((loop) => simplifyLoop(loop, cell * 0.9)).filter((l) => l.length >= 3 && signedArea(l) > 0);
  return simple.length ? simple : null;
}

/** Douglas–Peucker for a closed loop: split at the two points farthest apart, simplify both halves. */
export function simplifyLoop(loop: readonly Point[], tolerance: number): Point[] {
  if (loop.length <= 4) return [...loop];
  let a = 0;
  let b = 0;
  let best = -1;
  for (let i = 0; i < loop.length; i++) {
    const d = Math.hypot(loop[i]![0] - loop[0]![0], loop[i]![1] - loop[0]![1]);
    if (d > best) {
      best = d;
      b = i;
    }
  }
  best = -1;
  for (let i = 0; i < loop.length; i++) {
    const d = Math.hypot(loop[i]![0] - loop[b]![0], loop[i]![1] - loop[b]![1]);
    if (d > best) {
      best = d;
      a = i;
    }
  }
  const [i0, i1] = a < b ? [a, b] : [b, a];
  const first = simplifyLine(loop.slice(i0, i1 + 1), tolerance);
  const second = simplifyLine([...loop.slice(i1), ...loop.slice(0, i0 + 1)], tolerance);
  return [...first.slice(0, -1), ...second.slice(0, -1)];
}

function simplifyLine(points: readonly Point[], tolerance: number): Point[] {
  if (points.length <= 2) return [...points];
  const a = points[0]!;
  const b = points[points.length - 1]!;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const len = Math.hypot(dx, dy) || 1;
  let worst = 0;
  let at = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const p = points[i]!;
    const d = Math.abs((p[0] - a[0]) * dy - (p[1] - a[1]) * dx) / len;
    if (d > worst) {
      worst = d;
      at = i;
    }
  }
  if (worst <= tolerance) return [a, b];
  const left = simplifyLine(points.slice(0, at + 1), tolerance);
  const right = simplifyLine(points.slice(at), tolerance);
  return [...left.slice(0, -1), ...right];
}

function gridOutline(shapes: readonly Point[][], xs: readonly number[], ys: readonly number[]): Point[][] | null {
  const nx = xs.length - 1;
  const ny = ys.length - 1;
  if (nx < 1 || ny < 1 || nx * ny > MAX_CELLS) return null;
  // Cells with a ring of empty cells around them (index +1), so the outside is connected.
  const W = nx + 2;
  const H = ny + 2;
  const filled = new Uint8Array(W * H);
  const boxes = shapes.map((s) => polygonBounds(s));
  for (let j = 0; j < ny; j++) {
    const cy = (ys[j]! + ys[j + 1]!) / 2;
    for (let i = 0; i < nx; i++) {
      const cx = (xs[i]! + xs[i + 1]!) / 2;
      for (let k = 0; k < shapes.length; k++) {
        const [bx0, by0, bx1, by1] = boxes[k]!;
        if (cx < bx0 || cx > bx1 || cy < by0 || cy > by1) continue;
        if (pointInPolygon([cx, cy], shapes[k]!)) {
          filled[(j + 1) * W + (i + 1)] = 1;
          break;
        }
      }
    }
  }
  // Flood the outside from the border ring; whatever it doesn't reach is inside (holes filled).
  const outside = new Uint8Array(W * H);
  const stack = [0];
  outside[0] = 1;
  while (stack.length) {
    const c = stack.pop()!;
    const ci = c % W;
    const cj = (c - ci) / W;
    for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const ni = ci + di;
      const nj = cj + dj;
      if (ni < 0 || nj < 0 || ni >= W || nj >= H) continue;
      const n = nj * W + ni;
      if (outside[n] || filled[n]) continue;
      outside[n] = 1;
      stack.push(n);
    }
  }
  const isIn = (i: number, j: number) => !outside[(j + 1) * W + (i + 1)];
  const X = (i: number) => xs[i]!;
  const Y = (j: number) => ys[j]!;
  // Directed boundary edges with the inside on the left (so the loops run counter-clockwise).
  const edges = new Map<string, Array<[Point, Point]>>();
  const add = (a: Point, b: Point) => {
    const k = `${a[0]},${a[1]}`;
    const list = edges.get(k);
    if (list) list.push([a, b]);
    else edges.set(k, [[a, b]]);
  };
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      if (!isIn(i, j)) continue;
      if (j === 0 || !isIn(i, j - 1)) add([X(i), Y(j)], [X(i + 1), Y(j)]);
      if (i === nx - 1 || !isIn(i + 1, j)) add([X(i + 1), Y(j)], [X(i + 1), Y(j + 1)]);
      if (j === ny - 1 || !isIn(i, j + 1)) add([X(i + 1), Y(j + 1)], [X(i), Y(j + 1)]);
      if (i === 0 || !isIn(i - 1, j)) add([X(i), Y(j + 1)], [X(i), Y(j)]);
    }
  }
  const loops: Point[][] = [];
  for (;;) {
    const startKey = edges.keys().next().value as string | undefined;
    if (startKey === undefined) break;
    const loop: Point[] = [];
    let k: string = startKey;
    for (let guard = 0; guard < 1_000_000; guard++) {
      const list = edges.get(k);
      if (!list?.length) break;
      const [a, b] = list.pop()!;
      if (!list.length) edges.delete(k);
      loop.push(a);
      k = `${b[0]},${b[1]}`;
      if (k === startKey && !edges.get(k)?.length) break;
    }
    const simple = dropCollinear(loop);
    if (simple.length >= 3 && signedArea(simple) > 0) loops.push(simple);
  }
  return loops.length ? loops : null;
}

/** Removes points in the middle of straight runs. */
function dropCollinear(loop: Point[]): Point[] {
  const out: Point[] = [];
  const n = loop.length;
  for (let i = 0; i < n; i++) {
    const prev = loop[(i - 1 + n) % n]!;
    const cur = loop[i]!;
    const next = loop[(i + 1) % n]!;
    const cross = (cur[0] - prev[0]) * (next[1] - cur[1]) - (cur[1] - prev[1]) * (next[0] - cur[0]);
    if (Math.abs(cross) > 1e-9) out.push(cur);
  }
  return out;
}

/** Counter-clockwise convex hull (Andrew's monotone chain). */
export function convexHull(points: readonly Point[]): Point[] {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  if (pts.length < 3) return pts;
  const cross = (o: Point, a: Point, b: Point) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const lower: Point[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0) lower.pop();
    lower.push(p);
  }
  const upper: Point[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0) upper.pop();
    upper.push(p);
  }
  upper.pop();
  lower.pop();
  return [...lower, ...upper];
}
