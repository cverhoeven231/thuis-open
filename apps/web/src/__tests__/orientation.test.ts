import { DEMO_PLAN } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { sceneDirection } from '../features/scene/orientation';

const close = (v: [number, number, number], expected: [number, number, number]) =>
  v.forEach((c, i) => expect(c).toBeCloseTo(expected[i]!, 2));

describe('home orientation', () => {
  it('puts a body in the direction the plan faces', () => {
    const bearing = 194.8;
    // Sun right in front of the plan's +y side (horizontal): light comes from scene −z.
    close(sceneDirection(bearing, 0, bearing), [0, 0, -1]);
    // A quarter turn to the left of +y on the compass: the plan's −x side.
    close(sceneDirection(bearing - 90, 0, bearing), [-1, 0, 0]);
    // A quarter turn to the right: the plan's +x side.
    close(sceneDirection(bearing + 90, 0, bearing), [1, 0, 0]);
    // Straight up stays straight up.
    close(sceneDirection(123, 90, bearing), [0, 1, 0]);
  });

  it('follows the plan: the demo house has its garden (plan +y) to the south', () => {
    expect(DEMO_PLAN.northBearing).toBe(180);
    // The noon sun (south) shines from the garden side, plan +y = scene −z.
    close(sceneDirection(180, 0, DEMO_PLAN.northBearing), [0, 0, -1]);
    // Morning sun from the east: plan +y faces south, so east is plan −x.
    close(sceneDirection(90, 0, DEMO_PLAN.northBearing), [-1, 0, 0]);
  });

  it('treats a plan without a bearing as drawn with north up', () => {
    close(sceneDirection(0, 0, 0), [0, 0, -1]);
    close(sceneDirection(90, 0, 0), [1, 0, 0]);
  });
});
