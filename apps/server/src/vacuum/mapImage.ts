/**
 * Reading the robot's map as Home Assistant's Roborock integration draws it
 * (vacuum-map-parser, 4 image pixels per 50 mm map cell): where the robot is,
 * which way it faces, the route it drove since the previous map, and how the
 * map lies on a floor of the home's plan.
 *
 * The robot icon is a white disc with a black outline and a grey "button"
 * drawn towards the front, so the heading is the direction from the disc's
 * centre to the button.
 */
import { mapToPlan, type PlanFloor, type Point, type VacuumMapCalibration } from '@thuis/shared';
import { rasterizeFloor } from '../plan/raster';
import type { RgbaImage } from './png';

/** Home Assistant renders Roborock maps at MAP_SCALE 4 on 50 mm cells: 80 px per metre. */
export const MAP_PX_PER_METRE = 80;

const WALL: Rgb = [93, 109, 126];
const PATH: Rgb = [147, 194, 238];
const ROBOT_FILL: Rgb = [255, 255, 255];
const ROBOT_OUTLINE: Rgb = [0, 0, 0];
const ROBOT_BUTTON: Rgb = [127, 127, 127];

type Rgb = [number, number, number];

function isColor(img: RgbaImage, i: number, [r, g, b]: Rgb, tolerance = 2): boolean {
  const d = img.data;
  const o = i * 4;
  return d[o + 3]! >= 250 && Math.abs(d[o]! - r) <= tolerance && Math.abs(d[o + 1]! - g) <= tolerance && Math.abs(d[o + 2]! - b) <= tolerance;
}

export interface RobotOnMap {
  /** Centre of the robot icon, image pixels. */
  x: number;
  y: number;
  /** Radians, counter-clockwise with y up (the robot map's own convention). */
  heading: number;
  /** Radius of the drawn icon, pixels. */
  radius: number;
}

/** Finds the robot icon; null when the map doesn't show it. */
export function findRobot(img: RgbaImage): RobotOnMap | null {
  const { width, height } = img;
  // 1. The grey button: the largest cluster of button-grey pixels.
  const grey = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i++) if (isColor(img, i, ROBOT_BUTTON)) grey[i] = 1;
  const buttons = components(grey, width, height);
  buttons.sort((a, b) => b.length - a.length);

  for (const button of buttons.slice(0, 3)) {
    if (button.length < 4) break;
    const [bx, by] = centroid(button, width);
    // 2. The icon: everything robot-coloured that connects to the button.
    const icon = flood(img, Math.round(by) * width + Math.round(bx), (i) =>
      isColor(img, i, ROBOT_FILL, 4) || isColor(img, i, ROBOT_OUTLINE, 30) || isColor(img, i, ROBOT_BUTTON, 2),
    80 * 80);
    if (icon.length < 60) continue;
    let minX = width;
    let maxX = 0;
    let minY = height;
    let maxY = 0;
    for (const i of icon) {
      const x = i % width;
      const y = (i - x) / width;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
    const w = maxX - minX + 1;
    const h = maxY - minY + 1;
    // A disc: about as wide as tall and filling most of its box.
    if (Math.abs(w - h) > Math.max(3, 0.2 * w) || icon.length < 0.6 * w * h) continue;
    const cx = (minX + maxX) / 2;
    const cy = (minY + maxY) / 2;
    const radius = (w + h) / 4;
    const dx = bx - cx;
    const dy = by - cy;
    // The button sits at 10/16 of the radius; anything else isn't the icon we know.
    const r = Math.hypot(dx, dy) / radius;
    if (r < 0.35 || r > 0.85) continue;
    return { x: cx, y: cy, heading: Math.atan2(-dy, dx), radius };
  }
  return null;
}

/** Pixels that are floor the robot has seen (not walls, not outside). */
function isFloor(img: RgbaImage, i: number): boolean {
  return img.data[i * 4 + 3]! >= 120 && !isColor(img, i, WALL, 3);
}

// --- placing the map on the plan ------------------------------------------------------

const GRID = 0.05;

interface PlanGrid {
  /** Floor of the plan: indoor rooms and doorways, not walls. */
  inside: Uint8Array;
  /** Inside and at least 15 cm from anything that isn't: where the robot's map shouldn't have walls. */
  deep: Uint8Array;
  width: number;
  height: number;
  minX: number;
  minY: number;
  /** Middle of the floor's rooms, where the search starts. */
  centre: Point;
}

/** Per floor object: a saved plan is a new object, so a redrawn floor gets a new grid. */
const planGrids = new WeakMap<PlanFloor, PlanGrid | null>();

/** The floor's indoor area as a 5 cm grid; null when it has no rooms drawn. */
function indoorGrid(floor: PlanFloor): PlanGrid | null {
  const cached = planGrids.get(floor);
  if (cached !== undefined) return cached;
  const raster = rasterizeFloor(floor, GRID, 0.2);
  let grid: PlanGrid | null = null;
  if (raster) {
    const { width, height, minX, minY } = raster;
    const inside = raster.floor;
    const deep = new Uint8Array(width * height);
    const r = 3;
    for (let gy = r; gy < height - r; gy++) {
      for (let gx = r; gx < width - r; gx++) {
        let all = 1;
        for (let oy = -r; oy <= r && all; oy++) for (let ox = -r; ox <= r && all; ox++) all = inside[(gy + oy) * width + gx + ox]!;
        deep[gy * width + gx] = all;
      }
    }
    grid = { inside, deep, width, height, minX, minY, centre: [minX + (width * GRID) / 2, minY + (height * GRID) / 2] };
  }
  planGrids.set(floor, grid);
  return grid;
}

interface MapSample {
  /** Floor and wall points of the robot's map, metres with y up, as x,y pairs. */
  floor: Float64Array;
  walls: Float64Array;
}

function mapSample(img: RgbaImage, step: number): MapSample {
  const floor: number[] = [];
  const walls: number[] = [];
  for (let y = 0; y < img.height; y += step) {
    for (let x = 0; x < img.width; x += step) {
      const i = y * img.width + x;
      if (isColor(img, i, WALL, 3)) walls.push(x / MAP_PX_PER_METRE, -y / MAP_PX_PER_METRE);
      else if (isFloor(img, i)) floor.push(x / MAP_PX_PER_METRE, -y / MAP_PX_PER_METRE);
    }
  }
  return { floor: Float64Array.from(floor), walls: Float64Array.from(walls) };
}

/** Share of points that land on cells of a mask. */
function share(points: Float64Array, angle: number, tx: number, ty: number, grid: PlanGrid, mask: Uint8Array): number {
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  let hits = 0;
  const n = points.length / 2;
  for (let k = 0; k < n; k++) {
    const x = points[2 * k]!;
    const y = points[2 * k + 1]!;
    const gx = Math.floor((c * x - s * y + tx - grid.minX) / GRID);
    const gy = Math.floor((s * x + c * y + ty - grid.minY) / GRID);
    if (gx >= 0 && gy >= 0 && gx < grid.width && gy < grid.height && mask[gy * grid.width + gx]) hits++;
  }
  return n ? hits / n : 0;
}

/**
 * How well the map lies on the plan: its floor inside the rooms, and its
 * walls on the plan's walls rather than in the middle of a room. Floor alone
 * can slide around inside a large room; the walls pin it down.
 */
function fitScore(sample: MapSample, angle: number, tx: number, ty: number, grid: PlanGrid): number {
  return share(sample.floor, angle, tx, ty, grid, grid.inside) + 0.5 * (1 - share(sample.walls, angle, tx, ty, grid, grid.deep));
}

export interface AutoFit {
  calibration: VacuumMapCalibration;
  /** Share of the robot's floor that lies inside the floor's rooms (0–1). */
  fit: number;
  /** How much better (in fitScore) than the best other quarter turn. */
  margin: number;
}

/** Fits at least this well, and clearly better than other turns, to be used without asking. */
export const AUTO_FIT_MIN = 0.85;
export const AUTO_MARGIN_MIN = 0.015;

/** Lets other work (WebSocket traffic) run between the heavier steps. */
const breathe = () => new Promise<void>((resolve) => setImmediate(resolve));

interface Candidate {
  score: number;
  deg: number;
  tx: number;
  ty: number;
}

/** Best position and rotation around a candidate, on a grid of steps. */
async function search(sample: MapSample, grid: PlanGrid, from: Candidate, degs: number[], range: number, step: number): Promise<Candidate> {
  let best = from;
  for (const dDeg of degs) {
    await breathe();
    const angle = ((from.deg + dDeg) * Math.PI) / 180;
    for (let dx = -range; dx <= range + 1e-9; dx += step) {
      for (let dy = -range; dy <= range + 1e-9; dy += step) {
        const score = fitScore(sample, angle, from.tx + dx, from.ty + dy, grid);
        if (score > best.score) best = { score, deg: from.deg + dDeg, tx: from.tx + dx, ty: from.ty + dy };
      }
    }
  }
  return best;
}

/**
 * Lays the robot's floor over the rooms of a floor of the plan: every quarter
 * turn, then a closer search over position and a few degrees of rotation. The
 * scale stays the robot's own (its lidar measures better than the plan was
 * drawn). Null when the map shows too little floor or the plan floor has no
 * rooms drawn.
 */
export async function autoCalibrate(img: RgbaImage, floor: PlanFloor, now = new Date()): Promise<AutoFit | null> {
  const grid = indoorGrid(floor);
  if (!grid) return null;
  const coarse = mapSample(img, 10);
  if (coarse.floor.length < 200) return null;
  const { centre } = grid;

  const turns: Candidate[] = [];
  for (const deg of [0, 90, 180, 270]) {
    const angle = (deg * Math.PI) / 180;
    // Start with the centres on top of each other, then search ±2.5 m.
    let mx = 0;
    let my = 0;
    const n = coarse.floor.length / 2;
    for (let k = 0; k < n; k++) {
      const x = coarse.floor[2 * k]!;
      const y = coarse.floor[2 * k + 1]!;
      mx += Math.cos(angle) * x - Math.sin(angle) * y;
      my += Math.sin(angle) * x + Math.cos(angle) * y;
    }
    const start = { score: -1, deg, tx: centre[0] - mx / n, ty: centre[1] - my / n };
    turns.push(await search(coarse, grid, start, [0], 2.5, 0.25));
  }
  turns.sort((a, b) => b.score - a.score);
  let best = await search(coarse, grid, turns[0]!, [-3, -2, -1, 0, 1, 2, 3], 0.35, 0.05);
  const fine = mapSample(img, 5);
  best = await search(fine, grid, { ...best, score: fitScore(fine, (best.deg * Math.PI) / 180, best.tx, best.ty, grid) }, [-0.75, -0.5, -0.25, 0, 0.25, 0.5, 0.75], 0.06, 0.02);
  const floorInside = share(fine.floor, (best.deg * Math.PI) / 180, best.tx, best.ty, grid, grid.inside);

  const round = (v: number, d: number) => Math.round(v * 10 ** d) / 10 ** d || 0;
  return {
    calibration: {
      image: [img.width, img.height],
      pxPerMetre: MAP_PX_PER_METRE,
      rotation: round(((best.deg % 360) + 360) % 360, 2),
      scale: 1,
      offset: [round(best.tx, 3), round(best.ty, 3)],
      auto: true,
      floorId: floor.id,
      updatedAt: now.toISOString(),
    },
    fit: round(floorInside, 3),
    margin: round(turns[0]!.score - (turns[1]?.score ?? 0), 3),
  };
}

// --- the route since the previous map ---------------------------------------------------

const CELL = 4;

/**
 * The route drawn on `next` but not yet on `prev`, from the robot's previous
 * position to its current one, as map pixels (oldest first, excluding both
 * ends). Null when it can't be followed.
 */
export function newRoute(prev: RgbaImage, next: RgbaImage, from: Point, to: Point): Point[] | null {
  if (prev.width !== next.width || prev.height !== next.height) return null;
  const cw = Math.ceil(next.width / CELL);
  const ch = Math.ceil(next.height / CELL);
  const cells = new Uint8Array(cw * ch);
  let count = 0;
  for (let y = 0; y < next.height; y++) {
    for (let x = 0; x < next.width; x++) {
      const i = y * next.width + x;
      if (isColor(next, i, PATH, 3) && !isColor(prev, i, PATH, 3)) {
        const c = Math.floor(y / CELL) * cw + Math.floor(x / CELL);
        if (!cells[c]) count++;
        cells[c] = 1;
      }
    }
  }
  if (count < 2) return null;
  // The icon hides the route near both ends; start and finish within this distance of them.
  const near = 34 / CELL;
  const fromCell: Point = [from[0] / CELL, from[1] / CELL];
  const toCell: Point = [to[0] / CELL, to[1] / CELL];
  const dist = (c: number, [px, py]: Point) => Math.hypot((c % cw) + 0.5 - px, Math.floor(c / cw) + 0.5 - py);

  const parent = new Int32Array(cw * ch).fill(-2);
  const queue: number[] = [];
  for (let c = 0; c < cells.length; c++) {
    if (cells[c] && dist(c, fromCell) <= near) {
      parent[c] = -1;
      queue.push(c);
    }
  }
  let end = -1;
  for (let head = 0; head < queue.length && end < 0; head++) {
    const c = queue[head]!;
    if (dist(c, toCell) <= near && dist(c, fromCell) > near) {
      end = c;
      break;
    }
    const x = c % cw;
    const y = (c - x) / cw;
    for (let oy = -1; oy <= 1; oy++) {
      for (let ox = -1; ox <= 1; ox++) {
        const nx = x + ox;
        const ny = y + oy;
        if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const n = ny * cw + nx;
        if (cells[n] && parent[n] === -2) {
          parent[n] = c;
          queue.push(n);
        }
      }
    }
  }
  if (end < 0) return null;
  const route: Point[] = [];
  for (let c = end; c >= 0; c = parent[c]!) route.push([(c % cw) * CELL + CELL / 2, Math.floor(c / cw) * CELL + CELL / 2]);
  route.reverse();
  return simplify(route, 2.5).slice(0, 400);
}

/** Ramer–Douglas–Peucker. */
function simplify(points: Point[], epsilon: number): Point[] {
  if (points.length < 3) return points;
  const keep = new Uint8Array(points.length);
  keep[0] = keep[points.length - 1] = 1;
  const stack: Array<[number, number]> = [[0, points.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const [ax, ay] = points[a]!;
    const [bx, by] = points[b]!;
    const len = Math.hypot(bx - ax, by - ay) || 1;
    let worst = -1;
    let worstD = epsilon;
    for (let i = a + 1; i < b; i++) {
      const [px, py] = points[i]!;
      const d = Math.abs((bx - ax) * (ay - py) - (ax - px) * (by - ay)) / len;
      if (d > worstD) {
        worst = i;
        worstD = d;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  return points.filter((_, i) => keep[i]);
}

/** The robot's pose on the plan. */
export function robotOnPlan(c: VacuumMapCalibration, robot: RobotOnMap): { x: number; y: number; heading: number } {
  const [x, y] = mapToPlan(c, [robot.x, robot.y]);
  const heading = robot.heading + (c.rotation * Math.PI) / 180;
  return { x, y, heading: Math.atan2(Math.sin(heading), Math.cos(heading)) };
}

// --- pixel helpers ---------------------------------------------------------------------

function components(mask: Uint8Array, width: number, height: number): number[][] {
  const seen = new Uint8Array(mask.length);
  const out: number[][] = [];
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i] || seen[i]) continue;
    const group: number[] = [];
    const stack = [i];
    seen[i] = 1;
    while (stack.length) {
      const c = stack.pop()!;
      group.push(c);
      const x = c % width;
      const y = (c - x) / width;
      for (let oy = -1; oy <= 1; oy++) {
        for (let ox = -1; ox <= 1; ox++) {
          const nx = x + ox;
          const ny = y + oy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
          const n = ny * width + nx;
          if (mask[n] && !seen[n]) {
            seen[n] = 1;
            stack.push(n);
          }
        }
      }
    }
    out.push(group);
  }
  return out;
}

function flood(img: RgbaImage, start: number, accept: (i: number) => boolean, limit: number): number[] {
  const { width, height } = img;
  if (start < 0 || start >= width * height || !accept(start)) return [];
  const seen = new Set<number>([start]);
  const stack = [start];
  const out: number[] = [];
  while (stack.length && out.length < limit) {
    const c = stack.pop()!;
    out.push(c);
    const x = c % width;
    const y = (c - x) / width;
    for (const [ox, oy] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const nx = x + ox;
      const ny = y + oy;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
      const n = ny * width + nx;
      if (!seen.has(n) && accept(n)) {
        seen.add(n);
        stack.push(n);
      }
    }
  }
  return out;
}

function centroid(pixels: number[], width: number): Point {
  let sx = 0;
  let sy = 0;
  for (const i of pixels) {
    const x = i % width;
    sx += x;
    sy += (i - x) / width;
  }
  return [sx / pixels.length, sy / pixels.length];
}
