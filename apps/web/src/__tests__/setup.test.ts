import { DEMO_PLAN, emptyPlan } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { setupSteps } from '../features/setup/SetupCard';

describe('first-run setup', () => {
  const done = (steps: ReturnType<typeof setupSteps>) => steps.filter((s) => s.done).map((s) => s.id);

  it('starts with nothing done', () => {
    expect(done(setupSteps({ connected: false, plan: emptyPlan(), mapped: 0 }))).toEqual([]);
  });

  it('counts a plan only once it has rooms drawn', () => {
    const wallsOnly = { ...DEMO_PLAN, floors: DEMO_PLAN.floors.map((f) => ({ ...f, rooms: [] })) };
    expect(done(setupSteps({ connected: true, plan: wallsOnly, mapped: 0 }))).toEqual(['connect']);
    expect(done(setupSteps({ connected: true, plan: DEMO_PLAN, mapped: 0 }))).toEqual(['connect', 'plan']);
  });

  it('is complete with Home Assistant, a plan and devices', () => {
    expect(setupSteps({ connected: true, plan: DEMO_PLAN, mapped: 12 }).every((s) => s.done)).toBe(true);
  });
});
