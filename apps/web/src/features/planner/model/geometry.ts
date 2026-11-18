/**
 * Small 2D vector helpers for the plan editor. Plan coordinates are metres
 * with y up (see @thuis/shared plan.ts); nothing here knows about the screen.
 */
import type { Point } from '@thuis/shared';

export type { Point };

/** Two points closer than this (metres) are the same corner: 1 cm. */
export const MERGE_TOLERANCE = 0.01;

export const add = (a: Point, b: Point): Point => [a[0] + b[0], a[1] + b[1]];
export const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
export const mul = (a: Point, k: number): Point => [a[0] * k, a[1] * k];
export const dot = (a: Point, b: Point): number => a[0] * b[0] + a[1] * b[1];
/** z of the 3D cross product: > 0 when b turns counter-clockwise from a. */
export const cross = (a: Point, b: Point): number => a[0] * b[1] - a[1] * b[0];
export const len = (v: Point): number => Math.hypot(v[0], v[1]);
export const dist = (a: Point, b: Point): number => Math.hypot(b[0] - a[0], b[1] - a[1]);
export const lerp = (a: Point, b: Point, t: number): Point => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
export const midpoint = (a: Point, b: Point): Point => lerp(a, b, 0.5);

export function normalize(v: Point): Point {
  const l = len(v);
  return l > 1e-12 ? [v[0] / l, v[1] / l] : [0, 0];
}

/** Left-hand perpendicular (counter-clockwise by 90°). */
export const perp = (v: Point): Point => [-v[1], v[0]];

export function samePoint(a: Point, b: Point, tolerance = MERGE_TOLERANCE): boolean {
  return Math.abs(a[0] - b[0]) <= tolerance && Math.abs(a[1] - b[1]) <= tolerance && dist(a, b) <= tolerance;
}

export function roundTo(value: number, step: number): number {
  if (step <= 0) return value;
  // Rounding twice keeps 0.1-steps free of floating noise (0.30000000000000004).
  return Math.round(Math.round(value / step) * step * 1e6) / 1e6;
}

export function roundPoint(p: Point, step: number): Point {
  return [roundTo(p[0], step), roundTo(p[1], step)];
}

/** Clean coordinates (micrometre noise removed) so ids, equality and the stored JSON stay tidy. */
export function tidy(p: Point): Point {
  return [Math.round(p[0] * 1e6) / 1e6, Math.round(p[1] * 1e6) / 1e6];
}

export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export interface Projection {
  /** 0 at a, 1 at b (clamped to the segment). */
  t: number;
  point: Point;
  distance: number;
}

/** The closest point of segment a–b to p. */
export function projectOnSegment(p: Point, a: Point, b: Point): Projection {
  const d = sub(b, a);
  const l2 = dot(d, d);
  const t = l2 > 1e-18 ? clamp(dot(sub(p, a), d) / l2, 0, 1) : 0;
  const point = lerp(a, b, t);
  return { t, point, distance: dist(p, point) };
}

/** Projection onto the infinite line through a and b (t unclamped). */
export function projectOnLine(p: Point, a: Point, b: Point): { t: number; point: Point } {
  const d = sub(b, a);
  const l2 = dot(d, d);
  const t = l2 > 1e-18 ? dot(sub(p, a), d) / l2 : 0;
  return { t, point: lerp(a, b, t) };
}

export interface Intersection {
  /** Along a–b. */
  t: number;
  /** Along c–d. */
  u: number;
  point: Point;
}

/** Where segments a–b and c–d cross (end points included); null when they don't or are parallel. */
export function segmentIntersection(a: Point, b: Point, c: Point, d: Point, slack = 1e-9): Intersection | null {
  const r = sub(b, a);
  const s = sub(d, c);
  const denom = cross(r, s);
  if (Math.abs(denom) < 1e-12) return null;
  const qp = sub(c, a);
  const t = cross(qp, s) / denom;
  const u = cross(qp, r) / denom;
  if (t < -slack || t > 1 + slack || u < -slack || u > 1 + slack) return null;
  return { t, u, point: lerp(a, b, t) };
}

/** Where the ray from `origin` along `dir` meets the line through a and b; null when parallel. */
export function rayLineIntersection(origin: Point, dir: Point, a: Point, b: Point): { s: number; t: number; point: Point } | null {
  const e = sub(b, a);
  const denom = cross(dir, e);
  if (Math.abs(denom) < 1e-12) return null;
  const qp = sub(a, origin);
  const s = cross(qp, e) / denom;
  const t = cross(qp, dir) / denom;
  return { s, t, point: add(origin, mul(dir, s)) };
}

export function distanceToSegment(p: Point, a: Point, b: Point): number {
  return projectOnSegment(p, a, b).distance;
}

/** Degrees in [0, 360). */
export function normalizeDegrees(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Direction of a → b in degrees, counter-clockwise from +x. */
export function angleOf(a: Point, b: Point): number {
  return normalizeDegrees((Math.atan2(b[1] - a[1], b[0] - a[0]) * 180) / Math.PI);
}

export function directionFromDegrees(deg: number): Point {
  const r = (deg * Math.PI) / 180;
  // Exact zeros for the right angles, so axis-aligned walls stay axis-aligned.
  const c = Math.abs(Math.cos(r)) < 1e-12 ? 0 : Math.cos(r);
  const s = Math.abs(Math.sin(r)) < 1e-12 ? 0 : Math.sin(r);
  return [c, s];
}

/** Rotates p around `centre` by `deg` counter-clockwise. */
export function rotateAround(p: Point, centre: Point, deg: number): Point {
  const r = (deg * Math.PI) / 180;
  const c = Math.cos(r);
  const s = Math.sin(r);
  const x = p[0] - centre[0];
  const y = p[1] - centre[1];
  return [centre[0] + x * c - y * s, centre[1] + x * s + y * c];
}

/**
 * Removes repeated corners and corners on a straight line (left by T-junctions
 * in room detection), so stored outlines stay as small as the shape.
 */
export function simplifyPolygon(polygon: readonly Point[], tolerance = 1e-6): Point[] {
  let pts = polygon.filter((p, i) => !samePoint(p, polygon[(i + polygon.length - 1) % polygon.length]!, tolerance));
  let changed = true;
  while (changed && pts.length > 3) {
    changed = false;
    for (let i = 0; i < pts.length; i++) {
      const prev = pts[(i + pts.length - 1) % pts.length]!;
      const cur = pts[i]!;
      const next = pts[(i + 1) % pts.length]!;
      const a = sub(cur, prev);
      const b = sub(next, cur);
      const scale = Math.max(len(a) * len(b), 1e-12);
      if (Math.abs(cross(a, b)) / scale < 1e-7 && dot(a, b) > 0) {
        pts = pts.filter((_, j) => j !== i);
        changed = true;
        break;
      }
    }
  }
  return pts;
}
