/**
 * Robot maps the way Home Assistant's Roborock integration draws them
 * (80 px per metre, walls in slate, floor in a room colour, transparent
 * outside, the robot as a white disc with a black rim and a grey button
 * towards its front), drawn from a floor of a plan. Tests use them instead of
 * a picture of somebody's real home.
 */
import { crc32, deflateSync } from 'node:zlib';
import { mapToPlan, planToMap, type PlanFloor, type Point, type VacuumMapCalibration } from '@thuis/shared';
import { fillPolygon, rasterizeFloor } from '../src/plan/raster';
import type { RgbaImage } from '../src/vacuum/png';

const WALL = [93, 109, 126, 255];
const FLOOR = [35, 99, 173, 255];
const ROBOT_FILL = [255, 255, 255, 255];
const ROBOT_OUTLINE = [0, 0, 0, 255];
const ROBOT_BUTTON = [127, 127, 127, 255];

export interface DrawnRobot {
  /** Plan metres. */
  at: Point;
  /** Radians on the plan. */
  heading: number;
}

/** The floor seen through a calibration: map pixels whose plan point is floor or wall. */
export function drawRobotMap(floor: PlanFloor, calibration: VacuumMapCalibration, robot: DrawnRobot | null): RgbaImage {
  const [width, height] = calibration.image;
  const data = new Uint8Array(width * height * 4);
  const raster = rasterizeFloor(floor, 0.025, 0.4)!;
  const walls = new Uint8Array(raster.width * raster.height);
  for (const quad of raster.solidWalls) fillPolygon(raster, quad, (c) => (walls[c] = 1));
  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const [x, y] = mapToPlan(calibration, [px + 0.5, py + 0.5]);
      const gx = Math.floor((x - raster.minX) / raster.cell);
      const gy = Math.floor((y - raster.minY) / raster.cell);
      if (gx < 0 || gy < 0 || gx >= raster.width || gy >= raster.height) continue;
      const c = gy * raster.width + gx;
      const color = raster.floor[c] ? FLOOR : walls[c] ? WALL : null;
      if (color) data.set(color, (py * width + px) * 4);
    }
  }
  if (robot) drawRobot(data, width, height, calibration, robot);
  return { width, height, data };
}

function drawRobot(data: Uint8Array, width: number, height: number, c: VacuumMapCalibration, robot: DrawnRobot): void {
  const [cx, cy] = planToMap(c, robot.at);
  const radius = 22;
  // On the map, y is down and the map is turned against the plan.
  const heading = robot.heading - (c.rotation * Math.PI) / 180;
  const bx = cx + Math.cos(heading) * radius * 0.625;
  const by = cy - Math.sin(heading) * radius * 0.625;
  for (let py = Math.floor(cy - radius - 1); py <= cy + radius + 1; py++) {
    for (let px = Math.floor(cx - radius - 1); px <= cx + radius + 1; px++) {
      if (px < 0 || py < 0 || px >= width || py >= height) continue;
      const d = Math.hypot(px + 0.5 - cx, py + 0.5 - cy);
      if (d > radius) continue;
      const color = Math.hypot(px + 0.5 - bx, py + 0.5 - by) <= 4.5 ? ROBOT_BUTTON : d > radius - 2 ? ROBOT_OUTLINE : ROBOT_FILL;
      data.set(color, (py * width + px) * 4);
    }
  }
}

/** A minimal RGBA PNG encoder (filter 0 on every row). */
export function encodePng({ width, height, data }: RgbaImage): Buffer {
  const chunk = (type: string, body: Buffer) => {
    const head = Buffer.alloc(8);
    head.writeUInt32BE(body.length, 0);
    head.write(type, 4, 'latin1');
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
    return Buffer.concat([head, body, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr.set([8, 6, 0, 0, 0], 8);
  const raw = Buffer.alloc((width * 4 + 1) * height);
  for (let y = 0; y < height; y++) raw.set(data.subarray(y * width * 4, (y + 1) * width * 4), y * (width * 4 + 1) + 1);
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}
