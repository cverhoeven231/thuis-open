/**
 * The tracing image under a floor: where it starts, how its scale is set from
 * two points with a known distance, and turning it around its centre. The
 * image's top-left corner sits at `origin`; it extends right (+x) and down
 * (-y), turned counter-clockwise by `rotation` around that corner.
 */
import type { PlanBackground, Point, Rect } from '@thuis/shared';
import { add, dist, rotateAround, sub, tidy } from './geometry';

/** A first placement: about as wide as the drawing (or 12 m), centred on `centre`. */
export function initialBackground(imageId: string, width: number, height: number, frame: Rect | null, centre: Point): PlanBackground {
  const span = frame ? Math.max(frame[2] - frame[0], frame[3] - frame[1], 4) * 1.15 : 12;
  const scale = Math.min(10, span / Math.max(width, height));
  return {
    imageId,
    width,
    height,
    scale,
    origin: tidy([centre[0] - (width * scale) / 2, centre[1] + (height * scale) / 2]),
    rotation: 0,
    opacity: 0.5,
  };
}

/** The image's centre in plan coordinates. */
export function backgroundCentre(bg: PlanBackground): Point {
  return rotateAround(add(bg.origin, [(bg.width * bg.scale) / 2, (-bg.height * bg.scale) / 2]), bg.origin, bg.rotation);
}

/**
 * Sets the scale so the two tapped points are `metres` apart, keeping the
 * first point where it is (the image grows or shrinks around it).
 */
export function calibrateBackground(bg: PlanBackground, p: Point, q: Point, metres: number): PlanBackground {
  const measured = dist(p, q);
  if (measured < 1e-6 || !(metres > 0)) return bg;
  const k = metres / measured;
  const scale = Math.min(10, bg.scale * k);
  const applied = scale / bg.scale;
  const origin = add(p, [(bg.origin[0] - p[0]) * applied, (bg.origin[1] - p[1]) * applied]);
  return { ...bg, scale, origin: tidy(origin) };
}

/** Turns the image to `rotation` degrees around its centre. */
export function rotateBackground(bg: PlanBackground, rotation: number): PlanBackground {
  const centre = backgroundCentre(bg);
  const half: Point = [(bg.width * bg.scale) / 2, (-bg.height * bg.scale) / 2];
  // origin + R(rotation)·half = centre  →  origin = centre − R(rotation)·half
  const turned = rotateAround(half, [0, 0], rotation);
  return { ...bg, rotation: Math.max(-360, Math.min(360, rotation)), origin: tidy(sub(centre, turned)) };
}
