import type { RobotPose } from '@thuis/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { RobotMotion } from '../features/scene/three/robotMotion';
import { useLangStore } from '../i18n';
import { label, ROBOROCK_ERROR, ROBOROCK_STATUS } from '../features/vacuum/labels';
import { formatHours, headline, subline, type VacuumModel } from '../features/vacuum/model';

const pose = (x: number, y: number, extra: Partial<RobotPose> = {}): RobotPose => ({
  x,
  y,
  heading: 0,
  room: null,
  docked: false,
  dock: null,
  simulated: false,
  updatedAt: '',
  ...extra,
});

function run(m: RobotMotion, seconds: number) {
  for (let t = 0; t < seconds; t += 0.1) m.step(0.1);
}

describe('robot motion in 3D', () => {
  it('starts where the robot is', () => {
    const m = new RobotMotion();
    m.update(pose(1, 2, { heading: 1 }), 0);
    expect([m.x, m.y, m.heading]).toEqual([1, 2, 1]);
  });

  it('drives the reported route, arriving about when the next report is due', () => {
    const m = new RobotMotion();
    m.update(pose(0, 0), 0);
    m.update(pose(1, 0), 30);
    // Next report 30 s later, along an L: it must pass the corner, not cut across.
    m.update(pose(1, 1, { trail: [[2, 0], [2, 1]] }), 60);
    run(m, 10);
    expect(m.y).toBeLessThan(0.05);
    run(m, 25);
    expect(m.x).toBeCloseTo(1, 1);
    expect(m.y).toBeCloseTo(1, 1);
    expect(m.moving).toBe(false);
  });

  it('jumps instead of gliding through walls when it was far away without a route', () => {
    const m = new RobotMotion();
    m.update(pose(0, 0), 0);
    m.update(pose(6, 0), 30);
    expect(m.x).toBe(6);
  });
});

describe('vacuum texts', () => {
  const base: VacuumModel = {
    mapped: { entityId: 'vacuum.robbie', role: 'vacuum', room: null },
    entity: undefined,
    name: 'Robbie',
    state: 'docked',
    battery: 100,
    charging: false,
    activity: 'Volledig opgeladen',
    activityKey: 'charging_complete',
    error: null,
    dockError: null,
    progress: null,
    area: null,
    minutes: null,
    room: null,
    mopDryingHours: null,
    consumables: [],
    parts: [],
    totals: { runs: null, hours: null, area: null, lastEnd: null },
    mode: null,
    mopIntensity: null,
    mopMode: null,
    details: [],
    map: undefined,
  };

  beforeEach(() => useLangStore.setState({ pref: 'nl' }));

  it('speaks Dutch about what Roborock reports in keys', () => {
    expect(label(ROBOROCK_STATUS, 'charging')).toBe('Laadt op');
    expect(label(ROBOROCK_STATUS, 'segment_clean_mop_cleaning')).toBe('Zuigt en dweilt kamers');
    expect(label(ROBOROCK_ERROR, 'main_brush_jammed')).toBe('Hoofdborstel zit vast');
    expect(label(ROBOROCK_ERROR, 'none')).toBeNull();
    // Unknown keys stay readable rather than disappear.
    expect(label(ROBOROCK_STATUS, 'some_new_state')).toBe('Some new state');
  });

  it('says what it does in one short line', () => {
    expect(headline(base)).toBe('In het dock');
    expect(subline(base)).toBe('Volledig opgeladen');
    expect(subline({ ...base, battery: 64, activity: 'Laadt op', activityKey: 'charging' })).toBe('Laadt op · 64%');
    expect(headline({ ...base, state: 'docked', activity: 'Wast de dweil', activityKey: 'washing_the_mop' })).toBe('Wast de dweil');
    const cleaning = { ...base, state: 'cleaning', activity: 'Zuigt en dweilt kamers', activityKey: 'segment_clean_mop_cleaning', room: 'Woonkamer', progress: 42 };
    expect(headline(cleaning)).toBe('Zuigt en dweilt kamers');
    expect(subline(cleaning)).toBe('Woonkamer · 42% klaar');
    expect(headline({ ...base, state: 'cleaning', activity: 'Laadt op', activityKey: 'charging' })).toBe('Maakt schoon');
    expect(headline({ ...base, error: 'Hoofdborstel zit vast' })).toBe('Storing');
    expect(formatHours(0.5)).toBe('30 min');
    expect(formatHours(1.5)).toBe('1,5 uur');
  });

  it('speaks English too', () => {
    useLangStore.setState({ pref: 'en' });
    expect(label(ROBOROCK_STATUS, 'charging')).toBe('Charging');
    expect(label(ROBOROCK_ERROR, 'main_brush_jammed')).toBe('Main brush jammed');
    expect(headline(base)).toBe('Docked');
    expect(subline({ ...base, battery: 64, activityKey: 'charging' })).toBe('Charging · 64%');
    const cleaning = { ...base, state: 'cleaning', activity: 'Cleaning rooms', activityKey: 'segment_cleaning', room: 'Living room', progress: 42 };
    expect(subline(cleaning)).toBe('Living room · 42% done');
    expect(formatHours(1)).toBe('1 hour');
    expect(formatHours(2.5)).toBe('2.5 hours');
  });
});
