import { wallDirection, wallLength, wallNormal, type PlanWall, type Point } from '@thuis/shared';

/*
 * How wall ends meet. A wall's footprint is its centre line widened by half
 * its thickness to each side; where walls meet, the ends are moved so the
 * footprints close up without gaps or slivers:
 *
 * - square corners (and crossings): every wall runs on by half the thickness
 *   of the wall it meets, so each one covers the whole corner square on its
 *   own. A full-height back wall then still closes the corner when the wall
 *   next to it is cut down.
 * - other angles: a miter (the end runs from the inner to the outer crossing
 *   of the wall faces), which also works for walls of different thickness.
 * - a wall ending on another one (a T): the end is cut along the centre line
 *   of the wall it runs into, so it never pokes out the other side.
 * - free ends and straight continuations stay square.
 */

/**
 * Where a wall's footprint starts and ends, in metres along its centre line
 * from `a` (negative = before `a`), separately for the left face (the side of
 * wallNormal) and the right face; they differ for mitered ends.
 */
export interface WallEnds {
  startLeft: number;
  startRight: number;
  endLeft: number;
  endRight: number;
  /** Whether the end meets another wall (false: a free end, or one nothing touches). */
  startJoined: boolean;
  endJoined: boolean;
}

/** Endpoints closer than this (metres) are the same point. */
const SAME_POINT = 0.02;
/** |cos| below this counts as a square corner (about 80–100°). */
const SQUARE_COS = 0.17;
/** Walls closer than this to opposite (cos below −this) continue each other in a straight line. */
const STRAIGHT_COS = 0.985;
/** Walls meeting at less than about 25° get a square end: a miter would be a long spike. */
const SHARP_COS = 0.9;

const sub = (a: Point, b: Point): Point => [a[0] - b[0], a[1] - b[1]];
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const cross = (a: Point, b: Point) => a[0] * b[1] - a[1] * b[0];
const addScaled = (p: Point, d: Point, s: number): Point => [p[0] + d[0] * s, p[1] + d[1] * s];
const near = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]) <= SAME_POINT;

/** Where the lines p + t·r and q + s·v cross; null when they are (nearly) parallel. */
export function lineCrossing(p: Point, r: Point, q: Point, v: Point): Point | null {
  const den = cross(r, v);
  if (Math.abs(den) < 1e-9) return null;
  const t = cross(sub(q, p), v) / den;
  return addScaled(p, r, t);
}

interface Mate {
  wall: PlanWall;
  /** Unit direction from the shared point into the other wall. */
  away: Point;
}

/** Signed metres along a wall's centre line from `a` to the projection of a point. */
function along(wall: PlanWall, p: Point): number {
  return dot(sub(p, wall.a), wallDirection(wall));
}

/**
 * One end of a wall: the along-values of its left and right corner. `atStart`
 * picks end `a` (the wall's body lies in +direction) or `b`.
 */
function endOf(wall: PlanWall, atStart: boolean, others: readonly PlanWall[]): [left: number, right: number, joined: boolean] {
  const len = wallLength(wall);
  const square = atStart ? 0 : len;
  const p = atStart ? wall.a : wall.b;
  const d = wallDirection(wall);
  /** Direction from the end into the wall's own body. */
  const into: Point = atStart ? d : [-d[0], -d[1]];
  const n = wallNormal(wall);
  const h = wall.thickness / 2;

  const mates: Mate[] = [];
  const through: PlanWall[] = [];
  for (const other of others) {
    if (other === wall || wallLength(other) < 1e-6) continue;
    if (near(other.a, p)) mates.push({ wall: other, away: wallDirection(other) });
    else if (near(other.b, p)) {
      const od = wallDirection(other);
      mates.push({ wall: other, away: [-od[0], -od[1]] });
    } else {
      // Running into the other wall (a T): the end lies on, or within, its body between its ends.
      const t = along(other, p);
      const olen = wallLength(other);
      if (t <= SAME_POINT || t >= olen - SAME_POINT) continue;
      const on = addScaled(other.a, wallDirection(other), t);
      if (Math.hypot(p[0] - on[0], p[1] - on[1]) <= other.thickness / 2 + SAME_POINT) through.push(other);
    }
  }

  // Extend by `e` beyond the end (away from the wall's body), square.
  const extend = (e: number): [number, number, boolean] => {
    const v = atStart ? -e : len + e;
    return [v, v, true];
  };
  const flat: [number, number, boolean] = [square, square, true];

  if (!mates.length && !through.length) return [square, square, false];

  if (!mates.length && through.length) {
    // T: cut along the centre line of the wall it runs into (the nearest one, if several).
    const other = through.reduce((best, w) => (distanceToLine(p, w) < distanceToLine(p, best) ? w : best));
    const od = wallDirection(other);
    if (Math.abs(cross(d, od)) < 0.2) return flat;
    const left = lineCrossing(addScaled(wall.a, n, h), d, other.a, od);
    const right = lineCrossing(addScaled(wall.a, n, -h), d, other.a, od);
    if (!left || !right) return flat;
    const l = along(wall, left);
    const r = along(wall, right);
    const limit = other.thickness + wall.thickness;
    if (Math.abs(l - square) > limit || Math.abs(r - square) > limit) return flat;
    return [l, r, true];
  }

  if (mates.length === 1 && !through.length) {
    const mate = mates[0]!;
    const cos = dot(into, mate.away);
    if (cos < -STRAIGHT_COS || cos > SHARP_COS) return flat;
    const sin = Math.abs(cross(into, mate.away));
    if (Math.abs(cos) < SQUARE_COS) return extend(mate.wall.thickness / 2 / Math.max(sin, 0.5));
    const [l, r] = miter(wall, p, into, mate, square);
    return [l, r, true];
  }

  // Crossings and junctions of three or more walls: run on far enough to cover them all.
  const widest = Math.max(...mates.map((m) => m.wall.thickness), ...through.map((w) => w.thickness));
  return extend(widest / 2);
}

function distanceToLine(p: Point, wall: PlanWall): number {
  return Math.abs(cross(sub(p, wall.a), wallDirection(wall)));
}

/**
 * A miter between two walls sharing an end point: the end runs from where
 * the inner faces cross to where the outer faces cross.
 */
function miter(wall: PlanWall, p: Point, into: Point, mate: Mate, square: number): [number, number] {
  const d = wallDirection(wall);
  const nLeft = wallNormal(wall);
  const h = wall.thickness / 2;
  const u = mate.away;
  const nu: Point = [-u[1], u[0]];
  const hu = mate.wall.thickness / 2;
  // Inner faces: this wall's face on the side of the other wall, and the other wall's face on the side of this one.
  const leftIsInner = dot(nLeft, u) > 0;
  const innerSign = dot(nu, into) > 0 ? 1 : -1;
  const innerOther = addScaled(p, nu, innerSign * hu);
  const outerOther = addScaled(p, nu, -innerSign * hu);
  const leftLine = addScaled(wall.a, nLeft, h);
  const rightLine = addScaled(wall.a, nLeft, -h);
  const left = lineCrossing(leftLine, d, leftIsInner ? innerOther : outerOther, u);
  const right = lineCrossing(rightLine, d, leftIsInner ? outerOther : innerOther, u);
  if (!left || !right) return [square, square];
  const l = along(wall, left);
  const r = along(wall, right);
  const limit = 3 * Math.max(h, hu);
  if (Math.abs(l - square) > limit || Math.abs(r - square) > limit) return [square, square];
  return [l, r];
}

/** The ends of every wall of a floor, by wall id. */
export function wallEnds(walls: readonly PlanWall[]): Map<string, WallEnds> {
  const out = new Map<string, WallEnds>();
  for (const wall of walls) {
    if (wallLength(wall) < 1e-6) continue;
    const [startLeft, startRight, startJoined] = endOf(wall, true, walls);
    const [endLeft, endRight, endJoined] = endOf(wall, false, walls);
    out.set(wall.id, { startLeft, startRight, endLeft, endRight, startJoined, endJoined });
  }
  return out;
}

/** Square ends exactly at a and b (a wall nothing touches). */
export function squareEnds(wall: PlanWall): WallEnds {
  const len = wallLength(wall);
  return { startLeft: 0, startRight: 0, endLeft: len, endRight: len, startJoined: false, endJoined: false };
}

/**
 * The footprint of a stretch of wall between two along-values: four corners
 * (from-left, to-left, to-right, from-right). At the wall's ends the corners
 * follow `ends`, so the first and last stretch close the joints.
 */
export function stretchQuad(wall: PlanWall, from: number, to: number, ends: WallEnds, inset = 0): [Point, Point, Point, Point] {
  const len = wallLength(wall);
  const d = wallDirection(wall);
  const n = wallNormal(wall);
  const h = wall.thickness / 2 - inset;
  const fromL = from <= 1e-6 ? ends.startLeft : from;
  const fromR = from <= 1e-6 ? ends.startRight : from;
  const toL = to >= len - 1e-6 ? ends.endLeft : to;
  const toR = to >= len - 1e-6 ? ends.endRight : to;
  const at = (t: number, side: number): Point => [wall.a[0] + d[0] * t + n[0] * h * side, wall.a[1] + d[1] * t + n[1] * h * side];
  return [at(fromL, 1), at(toL, 1), at(toR, -1), at(fromR, -1)];
}

/** A rectangle across part of a wall (ignoring the joints), `depth` thick and centred on the centre line. */
export function rectAcross(wall: PlanWall, from: number, to: number, depth: number, offset = 0): [Point, Point, Point, Point] {
  const d = wallDirection(wall);
  const n = wallNormal(wall);
  const at = (t: number, side: number): Point => [
    wall.a[0] + d[0] * t + n[0] * (offset + (depth / 2) * side),
    wall.a[1] + d[1] * t + n[1] * (offset + (depth / 2) * side),
  ];
  return [at(from, 1), at(to, 1), at(to, -1), at(from, -1)];
}
