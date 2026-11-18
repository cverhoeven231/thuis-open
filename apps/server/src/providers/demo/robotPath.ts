/**
 * Plausible robot paths on one floor of the home's plan (metres). The floor
 * is rasterised into 5 cm cells (plan/raster.ts: indoor rooms are floor, walls
 * block except at doors and openings). The robot drives on cells
 * where its body fits (so it passes rooms only through doorways or open-plan
 * gaps), covers a room in lanes, and finds a spot against a wall for its dock.
 * Nothing here knows the demo house: it works on any drawn plan.
 */
import { labelAnchor, roomAtPoint, type PlanFloor, type PlanRoom, type Point } from '@thuis/shared';
import { rasterizeFloor } from '../../plan/raster';

/** Grid cell size, metres. */
const CELL = 0.05;
/** Half the robot's width: how close its centre comes to a wall while it drives. */
export const ROBOT_RADIUS = 0.17;
/** Lanes keep a little more distance from walls than travel does. */
const WALL_MARGIN = 0.2;
export const LANE_SPACING = 0.45;
/** Clearance is only measured this far out; enough for everything above. */
const CLEARANCE_CAP = 0.4;

export interface RouteStep {
  to: Point;
  /** true while covering floor (counts towards the cleaned area) */
  clean: boolean;
}

export interface Dock {
  point: Point;
  /** Radians, counter-clockwise from +x: docked, the robot faces into the room. */
  heading: number;
}

const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Length of a path from `from` through every point. */
export function pathLength(from: Point, points: readonly Point[]): number {
  let total = 0;
  let previous = from;
  for (const p of points) {
    total += distance(previous, p);
    previous = p;
  }
  return total;
}

interface Lane {
  v: number;
  u0: number;
  u1: number;
}

/** A small binary heap of cell indices by priority, for A*. */
class Heap {
  private readonly items: number[] = [];
  private readonly keys: number[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: number, key: number): void {
    const { items, keys } = this;
    let i = items.length;
    items.push(item);
    keys.push(key);
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (keys[parent]! <= key) break;
      items[i] = items[parent]!;
      keys[i] = keys[parent]!;
      i = parent;
    }
    items[i] = item;
    keys[i] = key;
  }

  pop(): number {
    const { items, keys } = this;
    const top = items[0]!;
    const lastItem = items.pop()!;
    const lastKey = keys.pop()!;
    if (items.length) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        const r = l + 1;
        let smallest = i;
        let key = lastKey;
        if (l < items.length && keys[l]! < key) {
          smallest = l;
          key = keys[l]!;
        }
        if (r < items.length && keys[r]! < key) smallest = r;
        if (smallest === i) break;
        items[i] = items[smallest]!;
        keys[i] = keys[smallest]!;
        i = smallest;
      }
      items[i] = lastItem;
      keys[i] = lastKey;
    }
    return top;
  }
}

/** Where the robot can drive on one floor, and the routes it takes there. */
export class FloorNav {
  /** Indoor rooms with an outline: the only places the robot goes. */
  readonly rooms: PlanRoom[];
  /** Footprints of wall the robot cannot pass (solid stretches and windows). */
  readonly solidWalls: Point[][];
  /** Footprints of doors, openings and sliding doors. */
  readonly doorways: Point[][];
  private readonly minX: number;
  private readonly minY: number;
  private readonly width: number;
  private readonly height: number;
  /** On an indoor room's floor or in a doorway, and not inside a wall. */
  private readonly walkable: Uint8Array;
  /** Index into `rooms` per cell; -1 for none. */
  private readonly roomIndex: Int16Array;
  /** Metres from the cell's centre to the nearest blocked cell, up to CLEARANCE_CAP. */
  private readonly clearance: Float32Array;
  /** Connected areas the robot can drive in (0 = none). */
  private readonly component: Int32Array;

  constructor(readonly floor: PlanFloor) {
    const raster = rasterizeFloor(floor, CELL);
    this.rooms = raster?.rooms ?? [];
    this.solidWalls = raster?.solidWalls ?? [];
    this.doorways = raster?.doorways ?? [];
    this.minX = raster?.minX ?? 0;
    this.minY = raster?.minY ?? 0;
    this.width = raster?.width ?? 1;
    this.height = raster?.height ?? 1;
    this.walkable = raster?.floor ?? new Uint8Array(1);
    this.roomIndex = raster?.roomIndex ?? new Int16Array(1).fill(-1);
    this.clearance = this.measureClearance();
    this.component = this.labelComponents();
  }

  // --- lookups -------------------------------------------------------------------

  /** The room a point lies in (indoor rooms win), or null. */
  roomAt(point: Point): string | null {
    return roomAtPoint(this.floor, point)?.id ?? null;
  }

  hasRoom(roomId: string): boolean {
    return this.rooms.some((r) => r.id === roomId);
  }

  /** Floor (a room or a doorway) and not inside a wall. */
  isWalkable(point: Point): boolean {
    const c = this.cellOf(point);
    return c >= 0 && this.walkable[c] === 1;
  }

  /** Where the robot's body fits. */
  isTravel(point: Point): boolean {
    const c = this.cellOf(point);
    return c >= 0 && this.travel(c);
  }

  /** Rooms the robot can reach from a point (and has room to clean in). */
  reachableRooms(from: Point): string[] {
    const start = this.snap(from);
    if (start < 0) return [];
    const comp = this.component[start]!;
    const found = new Set<number>();
    for (let c = 0; c < this.component.length; c++) {
      if (this.component[c] === comp && this.roomIndex[c]! >= 0 && this.clearance[c]! >= WALL_MARGIN) found.add(this.roomIndex[c]!);
    }
    return this.rooms.filter((_, i) => found.has(i)).map((r) => r.id);
  }

  // --- routes --------------------------------------------------------------------

  /**
   * Waypoints from one point to another (excluding the start), around walls
   * and through doorways; null when the target can't be reached.
   */
  route(from: Point, to: Point): Point[] | null {
    const start = this.snap(from);
    const goal = this.snap(to);
    if (start < 0 || goal < 0 || this.component[start] !== this.component[goal]) return null;
    const cells = this.astar(start, goal);
    if (!cells) return null;
    const fromInside = this.isTravel(from);
    const toInside = this.isTravel(to);
    const centres = cells.map((c) => this.centre(c));
    // Always at least two points, so a route within one cell still arrives.
    const chain: Point[] = [fromInside ? from : centres[0]!, ...centres.slice(1, -1), toInside ? to : centres[centres.length - 1]!];
    const out: Point[] = fromInside ? [] : [chain[0]!];
    // String pulling: from each point, straight on to the farthest point still in sight.
    for (let i = 0; i < chain.length - 1; ) {
      let j = chain.length - 1;
      while (j > i + 1 && !this.lineClear(chain[i]!, chain[j]!)) j--;
      out.push(chain[j]!);
      i = j;
    }
    if (!toInside) out.push(to);
    return out.filter((p, i) => distance(p, i === 0 ? from : out[i - 1]!) > 1e-6);
  }

  /**
   * Lanes over a room, along its longer side, starting from the end nearest
   * to `entry`. Rooms that aren't rectangles (an L-shaped hall) are split into
   * parts that each get their own lanes. Every point is floor being cleaned.
   */
  coverage(roomId: string, entry: Point): Point[] {
    const index = this.rooms.findIndex((r) => r.id === roomId);
    const start = this.snap(entry);
    if (index < 0 || start < 0) return [];
    const comp = this.component[start]!;
    const ok = (c: number) => this.roomIndex[c] === index && this.component[c] === comp && this.clearance[c]! >= WALL_MARGIN;

    let gx0 = Infinity;
    let gy0 = Infinity;
    let gx1 = -Infinity;
    let gy1 = -Infinity;
    for (let c = 0; c < this.roomIndex.length; c++) {
      if (!ok(c)) continue;
      const gx = c % this.width;
      const gy = (c - gx) / this.width;
      gx0 = Math.min(gx0, gx);
      gx1 = Math.max(gx1, gx);
      gy0 = Math.min(gy0, gy);
      gy1 = Math.max(gy1, gy);
    }
    if (gx0 > gx1) return [];
    // Lanes along u, spaced along v.
    const alongX = gx1 - gx0 >= gy1 - gy0;
    const [u0, u1, v0, v1] = alongX ? [gx0, gx1, gy0, gy1] : [gy0, gy1, gx0, gx1];
    const cellAt = (u: number, v: number) => (alongX ? v * this.width + u : u * this.width + v);
    const point = (u: number, v: number): Point => this.centre(cellAt(u, v));

    const spacing = LANE_SPACING / CELL;
    const count = Math.max(1, Math.round((v1 - v0) / spacing) + 1);
    const rows: Lane[][] = [];
    for (let k = 0; k < count; k++) {
      const v = count === 1 ? Math.round((v0 + v1) / 2) : Math.round(v0 + (k * (v1 - v0)) / (count - 1));
      const lanes: Lane[] = [];
      let runStart = -1;
      for (let u = u0; u <= u1 + 1; u++) {
        const inside = u <= u1 && ok(cellAt(u, v));
        if (inside && runStart < 0) runStart = u;
        if (!inside && runStart >= 0) {
          if (u - 1 > runStart) lanes.push({ v, u0: runStart, u1: u - 1 });
          runStart = -1;
        }
      }
      rows.push(lanes);
    }

    const parts = splitIntoParts(rows);
    const points: Point[] = [];
    let position = entry;
    const remaining = [...parts];
    while (remaining.length) {
      // The nearest part, entered at whichever of its ends is nearest.
      let best = { index: 0, reversed: false, startLow: true, d: Infinity };
      remaining.forEach((part, index) => {
        for (const reversed of [false, true]) {
          const lane = reversed ? part[part.length - 1]! : part[0]!;
          for (const startLow of [true, false]) {
            const d = distance(position, point(startLow ? lane.u0 : lane.u1, lane.v));
            if (d < best.d) best = { index, reversed, startLow, d };
          }
        }
      });
      const part = remaining.splice(best.index, 1)[0]!;
      const lanes = best.reversed ? [...part].reverse() : part;
      const path = this.zigzag(lanes, best.startLow, point);
      if (points.length) points.push(...(this.route(position, path[0]!) ?? [path[0]!]));
      points.push(...path);
      position = points[points.length - 1]!;
    }
    return points.filter((p, i) => i === 0 || distance(p, points[i - 1]!) > 1e-6);
  }

  /** A small square spiral around a point, only where the robot fits and can drive straight on. */
  spotSpiral(center: Point): Point[] {
    const points: Point[] = [];
    let previous = center;
    for (const r of [0.2, 0.4, 0.6]) {
      for (const [dx, dy] of [[r, 0], [r, r], [-r, r], [-r, -r], [r, -r], [r, 0]] as const) {
        const p: Point = [center[0] + dx, center[1] + dy];
        if (this.isTravel(p) && this.lineClear(previous, p)) {
          points.push(p);
          previous = p;
        }
      }
    }
    if (this.lineClear(previous, center)) points.push(center);
    return points;
  }

  /**
   * A full cleaning run: the rooms nearest-first (by the way there), each
   * covered `passes` times. Rooms it can't reach are skipped. Does not include
   * the way back.
   */
  planCleaning(from: Point, rooms: readonly string[], passes = 1): RouteStep[] {
    const steps: RouteStep[] = [];
    const remaining = rooms.filter((r) => this.hasRoom(r));
    let position = from;
    while (remaining.length) {
      let best: { id: string; lanes: Point[]; way: Point[]; length: number } | null = null;
      for (const id of remaining) {
        const lanes = this.coverage(id, position);
        const way = lanes.length ? this.route(position, lanes[0]!) : null;
        if (!way) continue;
        const length = pathLength(position, way);
        if (!best || length < best.length) best = { id, lanes, way, length };
      }
      if (!best) break;
      remaining.splice(remaining.indexOf(best.id), 1);
      steps.push(...best.way.map((to) => ({ to, clean: false })));
      for (let pass = 0; pass < passes; pass++) {
        const path = pass % 2 === 0 ? best.lanes : [...best.lanes].reverse();
        steps.push(...path.map((to) => ({ to, clean: true })));
      }
      position = steps[steps.length - 1]?.to ?? position;
    }
    return steps;
  }

  /** The way back to the dock; straight there when the plan leaves no way (it was redrawn under the robot). */
  planReturn(from: Point, dock: Point): RouteStep[] {
    return (this.route(from, dock) ?? [dock]).map((to) => ({ to, clean: false }));
  }

  /**
   * Where a dock stands: the hint when the robot fits there in one of the
   * rooms, otherwise the spot against a wall nearest to the hint (or to the
   * first room's middle) in the largest area it can drive in. The robot faces
   * away from the wall, squared to it.
   */
  findDock(hint: Point | null, roomIds: readonly string[]): Dock | null {
    const wanted = new Set(roomIds.map((id) => this.rooms.findIndex((r) => r.id === id)).filter((i) => i >= 0));
    const allowed = wanted.size ? wanted : new Set(this.rooms.map((_, i) => i));
    const inRooms = (c: number) => allowed.has(this.roomIndex[c]!) && this.travel(c);
    const hintCell = hint ? this.cellOf(hint) : -1;
    if (hint && hintCell >= 0 && inRooms(hintCell)) return { point: hint, heading: this.awayFromWall(hint) };

    // The largest drivable area within the rooms, so the dock can reach them.
    const sizes = new Map<number, number>();
    for (let c = 0; c < this.component.length; c++) if (inRooms(c)) sizes.set(this.component[c]!, (sizes.get(this.component[c]!) ?? 0) + 1);
    if (!sizes.size) return null;
    const main = [...sizes.entries()].sort((a, b) => b[1] - a[1])[0]![0];
    const firstRoom = this.rooms[[...allowed][0]!]!;
    const target = hint ?? labelAnchor(firstRoom.polygon);
    let best = -1;
    let bestD = Infinity;
    for (const againstWall of [true, false]) {
      for (let c = 0; c < this.component.length; c++) {
        if (this.component[c] !== main || !inRooms(c)) continue;
        if (againstWall && this.clearance[c]! > ROBOT_RADIUS + 0.06) continue;
        const d = distance(this.centre(c), target);
        if (d < bestD) {
          bestD = d;
          best = c;
        }
      }
      if (best >= 0) break;
    }
    const point = this.centre(best);
    return { point, heading: this.awayFromWall(point) };
  }

  // --- internals -----------------------------------------------------------------

  /** Away from the nearest wall (up the clearance), squared to a quarter turn when close to one. */
  private awayFromWall(point: Point): number {
    const at = (dx: number, dy: number) => {
      const c = this.cellOf([point[0] + dx, point[1] + dy]);
      return c >= 0 ? this.clearance[c]! : 0;
    };
    const d = 3 * CELL;
    const gx = at(d, 0) - at(-d, 0);
    const gy = at(0, d) - at(0, -d);
    let heading: number;
    if (Math.hypot(gx, gy) < 1e-6) {
      // In the open: towards the middle of the room.
      const room = this.rooms.find((r) => r.id === this.roomAt(point));
      const [ax, ay] = room ? labelAnchor(room.polygon) : [point[0] + 1, point[1]];
      heading = Math.atan2(ay - point[1], ax - point[0]);
    } else {
      heading = Math.atan2(gy, gx);
    }
    const quarter = Math.round(heading / (Math.PI / 2)) * (Math.PI / 2);
    const squared = Math.abs(heading - quarter) <= Math.PI / 6 ? quarter : heading;
    return Math.atan2(Math.sin(squared), Math.cos(squared)) || 0;
  }

  private travel(c: number): boolean {
    return this.walkable[c] === 1 && this.clearance[c]! >= ROBOT_RADIUS;
  }

  private cellOf([x, y]: Point): number {
    const gx = Math.floor((x - this.minX) / CELL);
    const gy = Math.floor((y - this.minY) / CELL);
    if (gx < 0 || gy < 0 || gx >= this.width || gy >= this.height) return -1;
    return gy * this.width + gx;
  }

  private centre(c: number): Point {
    const gx = c % this.width;
    const gy = (c - gx) / this.width;
    return [Math.round((this.minX + (gx + 0.5) * CELL) * 1e4) / 1e4, Math.round((this.minY + (gy + 0.5) * CELL) * 1e4) / 1e4];
  }

  /** Stamps a disc around every blocked cell next to floor. */
  private measureClearance(): Float32Array {
    const { width, height, walkable } = this;
    const clearance = new Float32Array(width * height).fill(CLEARANCE_CAP);
    const reach = Math.ceil(CLEARANCE_CAP / CELL);
    const offsets: Array<[number, number, number]> = [];
    for (let dy = -reach; dy <= reach; dy++) {
      for (let dx = -reach; dx <= reach; dx++) {
        const d = Math.hypot(dx, dy) * CELL - CELL / 2;
        if (d < CLEARANCE_CAP) offsets.push([dx, dy, Math.max(0, d)]);
      }
    }
    for (let gy = 0; gy < height; gy++) {
      for (let gx = 0; gx < width; gx++) {
        const c = gy * width + gx;
        if (walkable[c]) continue;
        clearance[c] = 0;
        const edge =
          (gx > 0 && walkable[c - 1]) || (gx < width - 1 && walkable[c + 1]) || (gy > 0 && walkable[c - width]) || (gy < height - 1 && walkable[c + width]);
        if (!edge) continue;
        for (const [dx, dy, d] of offsets) {
          const nx = gx + dx;
          const ny = gy + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const n = ny * width + nx;
          if (walkable[n] && d < clearance[n]!) clearance[n] = d;
        }
      }
    }
    return clearance;
  }

  private labelComponents(): Int32Array {
    const { width, height } = this;
    const labels = new Int32Array(width * height);
    let next = 0;
    for (let c = 0; c < labels.length; c++) {
      if (labels[c] || !this.travel(c)) continue;
      next++;
      labels[c] = next;
      const stack = [c];
      while (stack.length) {
        const cur = stack.pop()!;
        for (const n of this.neighbours(cur)) {
          if (!labels[n]) {
            labels[n] = next;
            stack.push(n);
          }
        }
      }
    }
    return labels;
  }

  /** Travel cells next to a cell; diagonals only when both sides are free (no squeezing past corners). */
  private neighbours(c: number): number[] {
    const { width, height } = this;
    const gx = c % width;
    const gy = (c - gx) / width;
    const out: number[] = [];
    const free = (x: number, y: number) => x >= 0 && y >= 0 && x < width && y < height && this.travel(y * width + x);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]] as const) {
      if (!free(gx + dx, gy + dy)) continue;
      if (dx && dy && (!free(gx + dx, gy) || !free(gx, gy + dy))) continue;
      out.push((gy + dy) * width + gx + dx);
    }
    return out;
  }

  /** The nearest travel cell to a point (breadth-first over the grid), or -1. */
  private snap(point: Point): number {
    const gx = Math.min(this.width - 1, Math.max(0, Math.floor((point[0] - this.minX) / CELL)));
    const gy = Math.min(this.height - 1, Math.max(0, Math.floor((point[1] - this.minY) / CELL)));
    const start = gy * this.width + gx;
    if (this.travel(start)) return start;
    const seen = new Uint8Array(this.width * this.height);
    seen[start] = 1;
    const queue = [start];
    for (let head = 0; head < queue.length; head++) {
      const c = queue[head]!;
      if (this.travel(c)) return c;
      const x = c % this.width;
      const y = (c - x) / this.width;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
        const nx = x + dx;
        const ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= this.width || ny >= this.height) continue;
        const n = ny * this.width + nx;
        if (!seen[n]) {
          seen[n] = 1;
          queue.push(n);
        }
      }
    }
    return -1;
  }

  private astar(start: number, goal: number): number[] | null {
    const { width } = this;
    const gx = goal % width;
    const gy = (goal - gx) / width;
    const h = (c: number) => {
      const x = c % width;
      const dx = Math.abs(x - gx);
      const dy = Math.abs((c - x) / width - gy);
      return Math.max(dx, dy) + (Math.SQRT2 - 1) * Math.min(dx, dy);
    };
    const cost = new Float32Array(this.walkable.length).fill(Infinity);
    const parent = new Int32Array(this.walkable.length).fill(-1);
    const closed = new Uint8Array(this.walkable.length);
    const open = new Heap();
    cost[start] = 0;
    open.push(start, h(start));
    while (open.size) {
      const c = open.pop();
      if (c === goal) break;
      if (closed[c]) continue;
      closed[c] = 1;
      const cx = c % width;
      for (const n of this.neighbours(c)) {
        if (closed[n]) continue;
        const step = n % width !== cx && Math.floor(n / width) !== Math.floor(c / width) ? Math.SQRT2 : 1;
        // A slight preference for the middle of corridors and doorways.
        const g = cost[c]! + step * (1 + 0.3 * Math.max(0, 0.3 - this.clearance[n]!));
        if (g < cost[n]!) {
          cost[n] = g;
          parent[n] = c;
          open.push(n, g + h(n));
        }
      }
    }
    if (start !== goal && parent[goal]! < 0) return null;
    const cells: number[] = [];
    for (let c = goal; c >= 0; c = parent[c]!) {
      cells.push(c);
      if (c === start) break;
    }
    return cells.reverse();
  }

  /** Whether the robot can drive straight from a to b (sampled every 2.5 cm). */
  private lineClear(a: Point, b: Point): boolean {
    const steps = Math.max(1, Math.ceil(distance(a, b) / (CELL / 2)));
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      if (!this.isTravel([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t])) return false;
    }
    return true;
  }

  /** Lanes of one part, alternating direction, with turns where both lanes overlap. */
  private zigzag(lanes: Lane[], startLow: boolean, point: (u: number, v: number) => Point): Point[] {
    const points: Point[] = [];
    let previous: { v: number; end: number; high: boolean } | null = null;
    lanes.forEach((lane, k) => {
      const lowToHigh = k % 2 === 0 ? startLow : !startLow;
      const [start, end] = lowToHigh ? [lane.u0, lane.u1] : [lane.u1, lane.u0];
      if (previous) {
        const turn = previous.high ? Math.min(previous.end, start) : Math.max(previous.end, start);
        const corner = [point(turn, previous.v), point(turn, lane.v)];
        const from = points[points.length - 1]!;
        if (this.lineClear(from, corner[0]!) && this.lineClear(corner[0]!, corner[1]!)) points.push(...corner);
        else points.push(...(this.route(from, point(start, lane.v)) ?? []));
      }
      points.push(point(start, lane.v), point(end, lane.v));
      previous = { v: lane.v, end, high: lowToHigh };
    });
    return points;
  }
}

/**
 * Boustrophedon decomposition: consecutive lanes that overlap one to one
 * belong to the same part; where a room splits or joins (around a corner or
 * a notch) a new part begins.
 */
function splitIntoParts(rows: Lane[][]): Lane[][] {
  const parts: Lane[][] = [];
  let open: number[] = [];
  const overlaps = (a: Lane, b: Lane) => a.u0 <= b.u1 && b.u0 <= a.u1;
  for (const row of rows) {
    const touched: number[] = [];
    for (const lane of row) {
      const candidates = open.filter((p) => overlaps(parts[p]![parts[p]!.length - 1]!, lane));
      const only = candidates.length === 1 ? candidates[0]! : -1;
      const exclusive = only >= 0 && row.filter((other) => overlaps(parts[only]![parts[only]!.length - 1]!, other)).length === 1;
      if (exclusive && !touched.includes(only)) {
        parts[only]!.push(lane);
        touched.push(only);
      } else {
        parts.push([lane]);
        touched.push(parts.length - 1);
      }
    }
    open = touched;
  }
  return parts;
}
