import { wallLength, wallStretches, type PlanOpening, type PlanWall, type Point } from '@thuis/shared';
import { rectAcross, stretchQuad, type WallEnds } from './joints';

/*
 * A wall as upright boxes ("pieces"): solid stretches from the floor to the
 * top; at a window the wall below the sill and above the head, with a glass
 * pane in a thin frame between; at a door or opening only the wall above the
 * head (and a threshold strip at a door). Heights are metres above the floor.
 */

export type PieceKind = 'wall' | 'wallExterior' | 'frame' | 'glass' | 'threshold' | 'railing';

export interface Piece {
  kind: PieceKind;
  /** The wall it belongs to (pieces sink and rise with their wall); null for parts that never move. */
  wallId: string | null;
  /** Footprint corners in plan metres. */
  quad: [Point, Point, Point, Point];
  /** Bottom and top above the floor. */
  y0: number;
  y1: number;
}

export const FRAME_WIDTH = 0.05;
const FRAME_DEPTH = 0.07;
const GLASS_DEPTH = 0.016;
const MULLION_WIDTH = 0.04;
/** Windows wider than this get vertical bars, one per this many metres or so. */
const MULLION_SPACING = 1.3;
export const THRESHOLD_HEIGHT = 0.014;

export interface WallPieces {
  solid: Piece[];
  glass: Piece[];
}

/**
 * The pieces of one wall. `ends` closes the joints with other walls;
 * `exterior` picks the outside-wall colour; `top` is the wall's height.
 */
export function wallPieces(wall: PlanWall, openings: readonly PlanOpening[], ends: WallEnds, top: number, exterior: boolean): WallPieces {
  const kind: PieceKind = exterior ? 'wallExterior' : 'wall';
  const solid: Piece[] = [];
  const glass: Piece[] = [];
  const len = wallLength(wall);
  if (len < 1e-6 || top <= 0) return { solid, glass };
  const box = (from: number, to: number, y0: number, y1: number, k: PieceKind = kind) => {
    if (to - from < 1e-4 || y1 - y0 < 1e-4) return;
    solid.push({ kind: k, wallId: wall.id, quad: stretchQuad(wall, from, to, ends), y0, y1 });
  };

  const stretches = wallStretches(wall, openings);
  // An end that starts or stops with an opening still owns its share of the joint.
  const first = stretches[0];
  if (first?.opening) {
    const before = Math.min(ends.startLeft, ends.startRight);
    if (before < -1e-4) solid.push({ kind, wallId: wall.id, quad: stretchQuad(wall, before, 0, ends), y0: 0, y1: top });
  }
  const last = stretches[stretches.length - 1];
  if (last?.opening) {
    const after = Math.max(ends.endLeft, ends.endRight);
    if (after > len + 1e-4) solid.push({ kind, wallId: wall.id, quad: stretchQuad(wall, len, after, ends), y0: 0, y1: top });
  }

  for (const stretch of stretches) {
    const { from, to, opening } = stretch;
    if (!opening) {
      box(from, to, 0, top);
      continue;
    }
    const sill = Math.max(0, Math.min(opening.sill, top));
    const head = Math.max(sill, Math.min(opening.head, top));
    if (opening.type === 'window') box(from, to, 0, sill);
    box(from, to, head, top);
    if (opening.type === 'door' || opening.type === 'slidingDoor') {
      solid.push({ kind: 'threshold', wallId: wall.id, quad: rectAcross(wall, from, to, wall.thickness + 0.02), y0: 0, y1: THRESHOLD_HEIGHT });
    }
    if ((opening.type === 'window' || opening.type === 'slidingDoor') && head - sill > FRAME_WIDTH * 3) {
      glazing(wall, from, to, opening.type === 'slidingDoor' ? THRESHOLD_HEIGHT : sill, head, solid, glass);
    }
  }
  return { solid, glass };
}

/** A glass pane in a thin frame (jambs, sill and head bars), with vertical bars in wide openings. */
function glazing(wall: PlanWall, from: number, to: number, sill: number, head: number, solid: Piece[], glass: Piece[]) {
  const depth = Math.min(FRAME_DEPTH, wall.thickness);
  const w = Math.min(FRAME_WIDTH, (to - from) / 4);
  const frame = (a: number, b: number, y0: number, y1: number, d = depth) =>
    solid.push({ kind: 'frame', wallId: wall.id, quad: rectAcross(wall, a, b, d), y0, y1 });
  frame(from, from + w, sill, head);
  frame(to - w, to, sill, head);
  frame(from + w, to - w, sill, sill + w);
  frame(from + w, to - w, head - w, head);
  const width = to - from;
  const bars = width > MULLION_SPACING * 1.15 ? Math.max(1, Math.round(width / MULLION_SPACING) - 1) : 0;
  for (let i = 1; i <= bars; i++) {
    const c = from + (width * i) / (bars + 1);
    frame(c - MULLION_WIDTH / 2, c + MULLION_WIDTH / 2, sill + w, head - w, depth * 0.85);
  }
  glass.push({ kind: 'glass', wallId: wall.id, quad: rectAcross(wall, from + w, to - w, GLASS_DEPTH), y0: sill + w, y1: head - w });
}

/** The height a piece shows at when its wall is cut at `clip`: null when the whole piece is above the cut. */
export function clippedBand(piece: Pick<Piece, 'y0' | 'y1'>, clip: number): [number, number] | null {
  if (clip <= piece.y0 + 1e-4) return null;
  return [piece.y0, Math.min(piece.y1, clip)];
}

/** Where a wall stands at `lift` (0 = cut to plan height, 1 = full height). */
export function wallClip(top: number, cutHeight: number, lift: number): number {
  const cut = Math.min(cutHeight, top);
  return cut + (top - cut) * Math.max(0, Math.min(1, lift));
}
