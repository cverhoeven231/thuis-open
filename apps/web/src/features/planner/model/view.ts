/**
 * The canvas camera: which plan point is in the middle and how many screen
 * pixels a metre takes. The SVG shows plan coordinates with y flipped
 * (SVG y = -plan y), so the drawing itself never needs re-rendering to pan.
 */
import type { Point, Rect } from '@thuis/shared';

export interface View {
  /** Plan point at the centre of the canvas. */
  cx: number;
  cy: number;
  /** Pixels per metre. */
  scale: number;
}

export interface Size {
  width: number;
  height: number;
}

/** Room the floating panels take on each side, in pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export const MIN_SCALE = 6;
export const MAX_SCALE = 900;

export const clampScale = (s: number) => Math.min(MAX_SCALE, Math.max(MIN_SCALE, s));

export function toScreen(view: View, size: Size, p: Point): Point {
  return [(p[0] - view.cx) * view.scale + size.width / 2, (view.cy - p[1]) * view.scale + size.height / 2];
}

export function toPlan(view: View, size: Size, s: Point): Point {
  return [view.cx + (s[0] - size.width / 2) / view.scale, view.cy - (s[1] - size.height / 2) / view.scale];
}

/** SVG viewBox for the view (SVG y is plan y flipped). */
export function viewBox(view: View, size: Size): string {
  const w = size.width / view.scale;
  const h = size.height / view.scale;
  return `${view.cx - w / 2} ${-view.cy - h / 2} ${w} ${h}`;
}

/** Zooms by `factor` keeping the plan point under `screen` where it is. */
export function zoomAt(view: View, size: Size, screen: Point, factor: number): View {
  const scale = clampScale(view.scale * factor);
  const anchor = toPlan(view, size, screen);
  return {
    scale,
    cx: anchor[0] - (screen[0] - size.width / 2) / scale,
    cy: anchor[1] + (screen[1] - size.height / 2) / scale,
  };
}

/** Moves the view by a screen distance (the drawing follows the finger). */
export function panBy(view: View, dx: number, dy: number): View {
  return { ...view, cx: view.cx - dx / view.scale, cy: view.cy + dy / view.scale };
}

/** A view that shows `bounds` in the part of the canvas the panels leave free. */
export function fitView(bounds: Rect | null, size: Size, insets: Insets, padding = 48): View {
  const freeW = Math.max(120, size.width - insets.left - insets.right - padding * 2);
  const freeH = Math.max(120, size.height - insets.top - insets.bottom - padding * 2);
  const [x0, y0, x1, y1] = bounds ?? [-1, -1, 9, 7];
  const w = Math.max(x1 - x0, 2);
  const h = Math.max(y1 - y0, 2);
  const scale = clampScale(Math.min(freeW / w, freeH / h, 160));
  // Centre of the free area, in screen pixels, relative to the canvas centre.
  const offX = (insets.left - insets.right) / 2;
  const offY = (insets.top - insets.bottom) / 2;
  return { scale, cx: (x0 + x1) / 2 - offX / scale, cy: (y0 + y1) / 2 + offY / scale };
}

/** Grid steps for a zoom: minor lines at least ~8 px apart, major lines every metre while that's readable. */
export function gridSteps(scale: number): { minor: number; major: number } {
  if (scale >= 80) return { minor: 0.1, major: 1 };
  if (scale >= 16) return { minor: 0.5, major: 1 };
  if (scale >= 8) return { minor: 1, major: 5 };
  return { minor: 5, major: 10 };
}

/** Snapping step while drawing: finer when zoomed in. */
export function snapStep(scale: number): number {
  if (scale >= 300) return 0.05;
  if (scale >= 40) return 0.1;
  if (scale >= 15) return 0.5;
  return 1;
}

const NICE = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50, 100, 200, 500];

/** A scale bar of a round length that fits in `maxPx`. */
export function scaleBar(scale: number, maxPx = 120): { metres: number; px: number } {
  let metres = NICE[0]!;
  for (const n of NICE) if (n * scale <= maxPx) metres = n;
  return { metres, px: metres * scale };
}
