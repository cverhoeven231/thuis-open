/**
 * What the canvas draws, as plain geometry: SVG path data for the walls and
 * the parts of each opening symbol. SVG y is plan y flipped.
 */
import { openingSpan, pointAlong, wallLength, wallNormal, wallStretches, type PlanFloor, type PlanOpening, type PlanWall, type Point } from '@thuis/shared';
import { add, cross, mul, sub } from './geometry';

const n = (v: number) => Math.round(v * 10000) / 10000;
/** A plan point as SVG coordinates. */
export const svgPoint = (p: Point) => `${n(p[0])} ${n(-p[1])}`;
export const polygonPath = (pts: readonly Point[]) => (pts.length ? `M${pts.map(svgPoint).join('L')}Z` : '');
export const linePath = (a: Point, b: Point) => `M${svgPoint(a)}L${svgPoint(b)}`;

const cornerKey = (p: Point) => `${Math.round(p[0] * 100)},${Math.round(p[1] * 100)}`;

/**
 * How far each wall end reaches past its corner: half the thickest other wall
 * there, so L-corners close without a notch. Free ends don't reach past.
 */
export function wallEndExtensions(walls: readonly PlanWall[]): Map<string, [number, number]> {
  const at = new Map<string, PlanWall[]>();
  for (const w of walls) {
    for (const p of [w.a, w.b]) {
      const k = cornerKey(p);
      const list = at.get(k);
      if (list) list.push(w);
      else at.set(k, [w]);
    }
  }
  const reach = (w: PlanWall, p: Point) => {
    let max = 0;
    for (const o of at.get(cornerKey(p)) ?? []) if (o !== w) max = Math.max(max, o.thickness / 2);
    return max;
  };
  return new Map(walls.map((w) => [w.id, [reach(w, w.a), reach(w, w.b)]]));
}

/** The footprint of a stretch of wall, its ends extended by `e0` and `e1`. */
export function stretchOutline(wall: PlanWall, from: number, to: number, e0 = 0, e1 = 0): Point[] {
  const dir = mul(sub(wall.b, wall.a), 1 / (wallLength(wall) || 1));
  const nrm = wallNormal(wall);
  const h = wall.thickness / 2;
  const p0 = add(pointAlong(wall, from), mul(dir, -e0));
  const p1 = add(pointAlong(wall, to), mul(dir, e1));
  return [add(p0, mul(nrm, h)), add(p1, mul(nrm, h)), add(p1, mul(nrm, -h)), add(p0, mul(nrm, -h))];
}

/**
 * All solid wall as one path: every stretch between openings. One path with
 * the same winding everywhere, so overlapping corners merge into one shape.
 */
export function wallsPath(floor: Pick<PlanFloor, 'walls' | 'openings'>): string {
  const ext = wallEndExtensions(floor.walls);
  const parts: string[] = [];
  for (const w of floor.walls) {
    const len = wallLength(w);
    if (len < 1e-6) continue;
    const [e0, e1] = ext.get(w.id) ?? [0, 0];
    for (const s of wallStretches(w, floor.openings)) {
      if (s.opening) continue;
      parts.push(polygonPath(stretchOutline(w, s.from, s.to, s.from <= 1e-6 ? e0 : 0, s.to >= len - 1e-6 ? e1 : 0)));
    }
  }
  return parts.join('');
}

/** Outline paths of walls only (no openings cut out), for the faint floor below. */
export function wallsGhostPath(walls: readonly PlanWall[]): string {
  const ext = wallEndExtensions(walls);
  return walls
    .filter((w) => wallLength(w) > 1e-6)
    .map((w) => {
      const [e0, e1] = ext.get(w.id) ?? [0, 0];
      return polygonPath(stretchOutline(w, 0, wallLength(w), e0, e1));
    })
    .join('');
}

export interface OpeningSymbol {
  id: string;
  type: PlanOpening['type'];
  /** The gap in the wall. */
  box: Point[];
  /** Thin lines: jambs, glass, door leaf. */
  lines: Array<[Point, Point]>;
  /** Door swing: an arc from `from` to `to` around `centre`. */
  arc?: { from: Point; to: Point; radius: number; sweep: 0 | 1 };
  /** Sliding door panes. */
  panes: Point[][];
}

/**
 * The plan symbol of an opening: a door's leaf and swing, a window's glass as
 * a double line, a sliding door's two panes, or just the jambs of an opening.
 */
export function openingSymbol(wall: PlanWall, opening: PlanOpening): OpeningSymbol {
  const [s0, s1] = openingSpan(wall, opening);
  const nrm = wallNormal(wall);
  const h = wall.thickness / 2;
  const at = (s: number, side: number) => add(pointAlong(wall, s), mul(nrm, side));
  const box = stretchOutline(wall, s0, s1);
  const jambs: Array<[Point, Point]> = [
    [at(s0, h), at(s0, -h)],
    [at(s1, h), at(s1, -h)],
  ];
  const symbol: OpeningSymbol = { id: opening.id, type: opening.type, box, lines: [...jambs], panes: [] };
  const width = s1 - s0;
  if (opening.type === 'window') {
    const g = Math.max(h * 0.28, 0.012);
    symbol.lines.push([at(s0, g), at(s1, g)], [at(s0, -g), at(s1, -g)], [at(s0, h), at(s1, h)], [at(s0, -h), at(s1, -h)]);
  } else if (opening.type === 'door') {
    const side = opening.swing === 'right' ? -1 : 1;
    const hingeAt = opening.hinge === 'end' ? s1 : s0;
    const freeAt = opening.hinge === 'end' ? s0 : s1;
    const hinge = at(hingeAt, side * h);
    const leafEnd = add(hinge, mul(nrm, side * width));
    const closed = at(freeAt, side * h);
    symbol.lines.push([hinge, leafEnd]);
    // Sweep direction in SVG coordinates (y flipped turns counter-clockwise into clockwise).
    const turn = cross(sub(leafEnd, hinge), sub(closed, hinge));
    symbol.arc = { from: leafEnd, to: closed, radius: width, sweep: turn > 0 ? 0 : 1 };
  } else if (opening.type === 'slidingDoor') {
    const pane = width * 0.55;
    const off = Math.max(h * 0.3, 0.015);
    const thick = Math.max(h * 0.32, 0.015);
    const rect = (from: number, to: number, side: number): Point[] => [at(from, side + thick / 2), at(to, side + thick / 2), at(to, side - thick / 2), at(from, side - thick / 2)];
    symbol.panes.push(rect(s0, s0 + pane, off), rect(s1 - pane, s1, -off));
  }
  return symbol;
}

/** SVG path for an opening symbol's thin lines and arc. */
export function openingLinesPath(symbol: OpeningSymbol): string {
  let d = symbol.lines.map(([a, b]) => linePath(a, b)).join('');
  if (symbol.arc) {
    const { from, to, radius, sweep } = symbol.arc;
    d += `M${svgPoint(from)}A${n(radius)} ${n(radius)} 0 0 ${sweep} ${svgPoint(to)}`;
  }
  return d;
}
