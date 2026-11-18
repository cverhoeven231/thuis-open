/**
 * A floor of the plan as a grid of small cells: which cells are floor (an
 * indoor room, or a doorway) and which room each belongs to. Walls block,
 * except where a door, opening or sliding door is; windows are wall at floor
 * level. Used to move the demo robot and to lay a real robot's map on the plan.
 */
import { pointInPolygon, polygonBounds, wallOutline, wallStretches, type OpeningType, type PlanFloor, type PlanRoom, type Point } from '@thuis/shared';

/** Walls thinner than this could slip between cell centres; they are drawn at least this thick. */
const MIN_WALL = 0.08;

export interface FloorRaster {
  /** Cell size, metres. */
  cell: number;
  minX: number;
  minY: number;
  width: number;
  height: number;
  /** Indoor rooms with an outline, in the floor's order. */
  rooms: PlanRoom[];
  /** 1 where there is floor: in an indoor room or a doorway, and not inside a wall. */
  floor: Uint8Array;
  /** Index into `rooms` per cell; -1 for none. */
  roomIndex: Int16Array;
  /** Footprints of wall nothing passes (solid stretches and windows). */
  solidWalls: Point[][];
  /** Footprints of doors, openings and sliding doors. */
  doorways: Point[][];
}

/** Openings a robot (or a person) can pass through. */
export function isPassable(type: OpeningType): boolean {
  return type === 'door' || type === 'opening' || type === 'slidingDoor';
}

/**
 * Rasterises a floor's indoor rooms, `pad` metres around them. Null when the
 * floor has no indoor room drawn.
 */
export function rasterizeFloor(floor: PlanFloor, cell = 0.05, pad = 0.5): FloorRaster | null {
  const rooms = floor.rooms.filter((r) => r.kind === 'indoor' && r.polygon.length >= 3);
  if (!rooms.length) return null;
  const solidWalls: Point[][] = [];
  const doorways: Point[][] = [];
  for (const wall of floor.walls) {
    for (const stretch of wallStretches(wall, floor.openings)) {
      if (stretch.opening && isPassable(stretch.opening.type)) doorways.push(wallOutline(wall, stretch.from, stretch.to));
      else solidWalls.push(wallOutline({ ...wall, thickness: Math.max(wall.thickness, MIN_WALL) }, stretch.from, stretch.to));
    }
  }
  const [x0, y0, x1, y1] = polygonBounds(rooms.flatMap((r) => r.polygon));
  const raster: FloorRaster = {
    cell,
    minX: x0 - pad,
    minY: y0 - pad,
    width: Math.ceil((x1 - x0 + 2 * pad) / cell),
    height: Math.ceil((y1 - y0 + 2 * pad) / cell),
    rooms,
    floor: new Uint8Array(0),
    roomIndex: new Int16Array(0),
    solidWalls,
    doorways,
  };
  const cells = raster.width * raster.height;
  raster.floor = new Uint8Array(cells);
  raster.roomIndex = new Int16Array(cells).fill(-1);
  // The first room listed wins where outlines overlap, as roomAtPoint does.
  rooms.forEach((room, i) =>
    fillPolygon(raster, room.polygon, (c) => {
      if (raster.roomIndex[c]! < 0) raster.roomIndex[c] = i;
    }),
  );
  for (let c = 0; c < cells; c++) if (raster.roomIndex[c]! >= 0) raster.floor[c] = 1;
  // Doorways are floor even where rooms were drawn to the inside faces of the walls.
  for (const quad of doorways) fillPolygon(raster, quad, (c) => (raster.floor[c] = 1));
  for (const quad of solidWalls) fillPolygon(raster, quad, (c) => (raster.floor[c] = 0));
  return raster;
}

/** Calls `fn` for every cell whose centre lies in the polygon. */
export function fillPolygon(raster: Pick<FloorRaster, 'cell' | 'minX' | 'minY' | 'width' | 'height'>, polygon: readonly Point[], fn: (c: number) => void): void {
  const { cell, minX, minY, width, height } = raster;
  const [x0, y0, x1, y1] = polygonBounds(polygon);
  const gx0 = Math.max(0, Math.floor((x0 - minX) / cell));
  const gy0 = Math.max(0, Math.floor((y0 - minY) / cell));
  const gx1 = Math.min(width - 1, Math.floor((x1 - minX) / cell));
  const gy1 = Math.min(height - 1, Math.floor((y1 - minY) / cell));
  for (let gy = gy0; gy <= gy1; gy++) {
    for (let gx = gx0; gx <= gx1; gx++) {
      if (pointInPolygon([minX + (gx + 0.5) * cell, minY + (gy + 0.5) * cell], polygon)) fn(gy * width + gx);
    }
  }
}
