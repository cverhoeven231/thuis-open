import { signedArea, type Point } from '@thuis/shared';

/*
 * Pieces as triangles in merged buffers. Every piece takes the same number
 * of vertices (a top and four sides, each side in two bands), so a piece can
 * be rewritten in place when its wall sinks or rises, without reallocating.
 * A piece that is entirely above the cut collapses to a point (its triangles
 * have no area and draw nothing).
 *
 * Positions are three.js space relative to the floor: plan (x, y) at height
 * h is (x, h, −y). The lower band of each side (AO_BAND high) carries a
 * slightly darker colour at the floor: soft occlusion where walls meet the
 * floor, instead of a baked AO map.
 */

export const PRISM_VERTICES = 36;
export const PRISM_INDICES = 54;
/** Height of the darkened band at the foot of a wall (metres). */
export const AO_BAND = 0.45;

export interface PrismBuffers {
  position: Float32Array;
  normal: Float32Array;
  color: Float32Array;
  index: Uint32Array;
  count: number;
}

/** Linear RGB, 0–1. */
export type Rgb = [number, number, number];

export interface PrismColors {
  top: Rgb;
  side: Rgb;
  /** Multiplies the side colour at the very foot of the piece (1 = no occlusion). */
  foot: number;
}

export function allocatePrisms(count: number): PrismBuffers {
  const index = new Uint32Array(count * PRISM_INDICES);
  for (let p = 0; p < count; p++) {
    const v = p * PRISM_VERTICES;
    const i = p * PRISM_INDICES;
    for (let q = 0; q < 9; q++) {
      const k = v + q * 4;
      index.set([k, k + 1, k + 2, k, k + 2, k + 3], i + q * 6);
    }
  }
  return {
    position: new Float32Array(count * PRISM_VERTICES * 3),
    normal: new Float32Array(count * PRISM_VERTICES * 3),
    color: new Float32Array(count * PRISM_VERTICES * 3),
    index,
    count,
  };
}

/** Writes piece `slot` as a box over `quad` from y0 to y1. */
export function writePrism(buf: PrismBuffers, slot: number, quad: readonly Point[], y0: number, y1: number, colors: PrismColors): void {
  // Counter-clockwise in plan coordinates gives upward-facing tops and outward-facing sides with the fixed index order.
  const q = signedArea(quad) < 0 ? [quad[3]!, quad[2]!, quad[1]!, quad[0]!] : quad;
  let v = slot * PRISM_VERTICES;
  const put = (x: number, y: number, planY: number, nx: number, ny: number, nz: number, c: Rgb, k = 1) => {
    buf.position.set([x, y, -planY], v * 3);
    buf.normal.set([nx, ny, nz], v * 3);
    buf.color.set([c[0] * k, c[1] * k, c[2] * k], v * 3);
    v++;
  };
  for (const p of q) put(p[0], y1, p[1], 0, 1, 0, colors.top);
  const mid = colors.foot < 1 ? Math.min(y1, y0 + AO_BAND) : y0;
  for (let i = 0; i < 4; i++) {
    const a = q[i]!;
    const b = q[(i + 1) % 4]!;
    const dx = b[0] - a[0];
    const dy = b[1] - a[1];
    const len = Math.hypot(dx, dy) || 1;
    // Outward normal in plan (right of a → b for a counter-clockwise outline), then to three.js (z = −y).
    const nx = dy / len;
    const nz = dx / len;
    const footShade = mid > y0 ? colors.foot : 1;
    put(a[0], y0, a[1], nx, 0, nz, colors.side, footShade);
    put(b[0], y0, b[1], nx, 0, nz, colors.side, footShade);
    put(b[0], mid, b[1], nx, 0, nz, colors.side);
    put(a[0], mid, a[1], nx, 0, nz, colors.side);
    put(a[0], mid, a[1], nx, 0, nz, colors.side);
    put(b[0], mid, b[1], nx, 0, nz, colors.side);
    put(b[0], y1, b[1], nx, 0, nz, colors.side);
    put(a[0], y1, a[1], nx, 0, nz, colors.side);
  }
}

/** Collapses piece `slot` to a single point: it draws nothing until written again. */
export function collapsePrism(buf: PrismBuffers, slot: number, at: Point, y: number): void {
  const v0 = slot * PRISM_VERTICES;
  for (let v = v0; v < v0 + PRISM_VERTICES; v++) buf.position.set([at[0], y, -at[1]], v * 3);
}
