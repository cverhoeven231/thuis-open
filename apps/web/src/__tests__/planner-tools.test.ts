import { DEMO_PLAN, type PlanBackground, type PlanFloor, type PlanWall } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { formatArea, formatLength, parseLength, parseNumber } from '../features/planner/model/format';
import { hitTest } from '../features/planner/model/hit';
import { canRedo, canUndo, createHistory, push, record, redo, replace, undo } from '../features/planner/model/history';
import { backgroundCentre, calibrateBackground, initialBackground, rotateBackground } from '../features/planner/model/image';
import { openingSymbol, wallEndExtensions, wallsPath } from '../features/planner/model/render';
import { placeOpening, slideOpening, snapPoint } from '../features/planner/model/snap';
import { fitView, gridSteps, scaleBar, toPlan, toScreen, viewBox, zoomAt } from '../features/planner/model/view';
import { floorWarnings, polygonsOverlap } from '../features/planner/model/warnings';

const w = (id: string, a: [number, number], b: [number, number], thickness = 0.1): PlanWall => ({ id, a, b, thickness });
const walls = [w('s', [0, 0], [4, 0]), w('e', [4, 0], [4, 3]), w('n', [4, 3], [0, 3])];
const opts = { walls, tolerance: 0.2, grid: 0.1 };

describe('snapping', () => {
  it('prefers corners, then walls, then the grid', () => {
    expect(snapPoint([4.1, 3.1], opts)).toMatchObject({ point: [4, 3], kind: 'corner' });
    expect(snapPoint([2.04, 0.12], opts)).toMatchObject({ point: [2, 0], kind: 'wall', wallId: 's' });
    expect(snapPoint([1.23, 1.58], opts)).toMatchObject({ point: [1.2, 1.6], kind: 'grid' });
  });

  it('snaps to 0/45/90° from the previous point with lengths on the grid', () => {
    expect(snapPoint([2.53, 1.07], { ...opts, walls: [], from: [0, 1] })).toMatchObject({ point: [2.5, 1], kind: 'angle' });
    const diag = snapPoint([2.1, 2.0], { ...opts, walls: [], from: [0, 0] }).point;
    expect(diag[0]).toBeCloseTo(diag[1]);
    expect(Math.hypot(diag[0], diag[1])).toBeCloseTo(2.9);
  });

  it('draws freely with Shift or Alt, still joining corners and walls', () => {
    expect(snapPoint([2.53, 1.07], { ...opts, walls: [], from: [0, 1], free: true }).point).toEqual([2.53, 1.07]);
    expect(snapPoint([3.95, 3.05], { ...opts, free: true }).kind).toBe('corner');
    expect(snapPoint([2.5, 0.05], { ...opts, free: true })).toMatchObject({ kind: 'wall', point: [2.5, 0] });
  });

  it('runs along the drawing angle up to a wall (T-junction at a right angle)', () => {
    // From (2, 1.5) going down, the pointer a little to the side, near the bottom wall.
    expect(snapPoint([2.06, 0.1], { ...opts, from: [2, 1.5] })).toMatchObject({ kind: 'wall', point: [2, 0] });
  });

  it('lines up with corners and shows a guide', () => {
    const r = snapPoint([5.92, 2.93], { ...opts, walls: [w('x', [6, 0], [7, 0])], tolerance: 0.15 });
    expect(r.point).toEqual([6, 2.9]);
    expect(r.guides).toEqual([[[6, 0], [6, 2.9]]]);
  });

  it('places openings on the nearest wall, centred on 5 cm steps, inside the wall', () => {
    expect(placeOpening(walls, [1.03, 0.1], 0.2, 0.9)).toEqual({ wallId: 's', offset: 1.05, width: 0.9 });
    expect(placeOpening(walls, [0.1, -0.05], 0.2, 0.9)).toEqual({ wallId: 's', offset: 0.45, width: 0.9 });
    expect(placeOpening(walls, [2, 1.5], 0.2, 0.9)).toBeNull();
    expect(slideOpening(walls[0]!, { width: 1 }, [3.33, 0.4], 0.2)).toBeCloseTo(3.15);
    expect(slideOpening(walls[0]!, { width: 1 }, [9, 0])).toBe(3.5);
  });
});

describe('hit testing', () => {
  const ground = DEMO_PLAN.floors[0]!;
  it('finds openings, corners, walls and rooms in that order', () => {
    expect(hitTest(ground, [1.5, 0], { tolerance: 0.2 })).toEqual({ kind: 'opening', id: 'gf-front-door' });
    expect(hitTest(ground, [8.05, 9.95], { tolerance: 0.2 })).toEqual({ kind: 'corner', point: [8, 10] });
    expect(hitTest(ground, [3.02, 1.2], { tolerance: 0.2 })).toEqual({ kind: 'wall', id: 'gf-hall-kitchen' });
    expect(hitTest(ground, [0.6, 3.5], { tolerance: 0.2 })).toEqual({ kind: 'room', id: 'toilet' });
    expect(hitTest(ground, [20, 20], { tolerance: 0.2 })).toBeNull();
  });

  it('gives the selected room its corners as handles', () => {
    expect(hitTest(ground, [3.05, 0.05], { tolerance: 0.2, selectedRoomId: 'kitchen' })).toEqual({ kind: 'roomCorner', roomId: 'kitchen', index: 0 });
  });
});

describe('undo history', () => {
  it('pushes, undoes, redoes and caps', () => {
    let h = createHistory(0);
    for (let i = 1; i <= 5; i++) h = push(h, i, 3);
    expect(h).toEqual({ past: [2, 3, 4], present: 5, future: [] });
    h = undo(undo(h));
    expect(h.present).toBe(3);
    expect(canRedo(h)).toBe(true);
    h = redo(h);
    expect(h.present).toBe(4);
    h = push(h, 9);
    expect(h.future).toEqual([]);
    expect(push(h, 9)).toBe(h);
  });

  it('records a drag as one step', () => {
    const a = { n: 1 };
    let h = createHistory(a);
    h = replace(h, { n: 2 });
    h = replace(h, { n: 3 });
    h = record(h, a);
    expect(h.present).toEqual({ n: 3 });
    expect(undo(h).present).toBe(a);
    expect(canUndo(createHistory(1))).toBe(false);
  });
});

describe('warnings', () => {
  it('finds overlapping openings, openings wider than their wall and overlapping rooms', () => {
    const floor: PlanFloor = {
      id: 'f',
      name: 'F',
      elevation: 0,
      height: 2.6,
      walls: [w('a', [0, 0], [4, 0]), w('short', [0, 1], [0.5, 1])],
      openings: [
        { id: 'o1', wallId: 'a', type: 'window', offset: 1, width: 1.2, sill: 0.9, head: 2.2 },
        { id: 'o2', wallId: 'a', type: 'door', offset: 1.8, width: 0.9, sill: 0, head: 2.1 },
        { id: 'o3', wallId: 'short', type: 'door', offset: 0.25, width: 0.9, sill: 0, head: 2.1 },
      ],
      rooms: [
        { id: 'a', name: 'A', type: 'other', kind: 'indoor', polygon: [[0, 0], [4, 0], [4, 3], [0, 3]] },
        { id: 'b', name: 'B', type: 'other', kind: 'indoor', polygon: [[4, 0], [6, 0], [6, 3], [4, 3]] },
        { id: 'c', name: 'C', type: 'other', kind: 'indoor', polygon: [[3, 1], [5, 1], [5, 2], [3, 2]] },
      ],
    };
    expect(floorWarnings(floor)).toEqual([
      { kind: 'openingsOverlap', ids: ['o1', 'o2'] },
      { kind: 'openingTooWide', id: 'o3' },
      { kind: 'roomsOverlap', ids: ['a', 'c'] },
      { kind: 'roomsOverlap', ids: ['b', 'c'] },
    ]);
  });

  it('does not count neighbours and finds rooms inside rooms', () => {
    expect(polygonsOverlap([[0, 0], [2, 0], [2, 2], [0, 2]], [[2, 0], [4, 0], [4, 2], [2, 2]])).toBe(false);
    expect(polygonsOverlap([[0, 0], [10, 0], [10, 10], [0, 10]], [[4, 4], [6, 4], [6, 6], [4, 6]])).toBe(true);
    for (const f of DEMO_PLAN.floors) expect(floorWarnings(f)).toEqual([]);
  });
});

describe('the view', () => {
  const size = { width: 800, height: 600 };
  it('maps plan points to the screen and back (y up)', () => {
    const v = { cx: 2, cy: 3, scale: 50 };
    expect(toScreen(v, size, [2, 3])).toEqual([400, 300]);
    expect(toScreen(v, size, [3, 4])).toEqual([450, 250]);
    expect(toPlan(v, size, [450, 250])).toEqual([3, 4]);
    expect(viewBox(v, size)).toBe('-6 -9 16 12');
  });

  it('zooms around the pointer and fits a drawing into the free area', () => {
    const v = { cx: 0, cy: 0, scale: 50 };
    const z = zoomAt(v, size, [600, 200], 2);
    expect(toPlan(z, size, [600, 200])).toEqual(toPlan(v, size, [600, 200]));
    expect(z.scale).toBe(100);
    const fit = fitView([0, 0, 8, 10], size, { top: 0, right: 200, bottom: 0, left: 0 }, 0);
    expect(fit.scale).toBe(60);
    expect(toScreen(fit, size, [4, 5])).toEqual([300, 300]);
  });

  it('thins out the grid and picks a round scale bar', () => {
    expect(gridSteps(100)).toEqual({ minor: 0.1, major: 1 });
    expect(gridSteps(30)).toEqual({ minor: 0.5, major: 1 });
    expect(gridSteps(5)).toEqual({ minor: 5, major: 10 });
    expect(scaleBar(60, 120)).toEqual({ metres: 2, px: 120 });
  });
});

describe('lengths and areas', () => {
  it('reads "3,5", "3.5", centimetres and millimetres', () => {
    expect(parseLength('3,5')).toBe(3.5);
    expect(parseLength(' 3.5 m ')).toBe(3.5);
    expect(parseLength('350 cm')).toBe(3.5);
    expect(parseLength('900mm')).toBe(0.9);
    expect(parseLength(',5')).toBe(0.5);
    expect(parseLength('0')).toBeNull();
    expect(parseLength('-2')).toBeNull();
    expect(parseLength('abc')).toBeNull();
    expect(parseNumber('-1,25')).toBe(-1.25);
    expect(parseNumber('180°')).toBe(180);
  });

  it('writes them in the language', () => {
    expect(formatLength(3.456, 'nl-NL')).toBe('3,46 m');
    expect(formatLength(3, 'en-GB')).toBe('3 m');
    expect(formatArea(12.44, 'nl-NL')).toBe('12,4 m²');
    expect(formatLength(1234.5, 'en-GB')).toBe('1234.5 m');
  });
});

describe('tracing image', () => {
  const bg = (): PlanBackground => ({ imageId: 'a'.repeat(16), width: 1000, height: 500, scale: 0.01, origin: [0, 5], rotation: 0, opacity: 0.5 });

  it('starts centred and about as wide as the drawing', () => {
    const b = initialBackground('ab'.repeat(8), 1000, 500, [0, 0, 10, 8], [5, 4]);
    expect(b.width * b.scale).toBeCloseTo(11.5);
    expect(backgroundCentre(b)[0]).toBeCloseTo(5);
    expect(backgroundCentre(b)[1]).toBeCloseTo(4);
  });

  it('sets the scale from two points, keeping the first one in place', () => {
    const b = calibrateBackground(bg(), [1, 4], [3, 4], 4);
    expect(b.scale).toBeCloseTo(0.02);
    // The image pixel under (1, 4) stays there: (100, 100) px.
    expect(b.origin[0] + 100 * b.scale).toBeCloseTo(1);
    expect(b.origin[1] - 100 * b.scale).toBeCloseTo(4);
    expect(calibrateBackground(bg(), [1, 1], [1, 1], 4)).toEqual(bg());
  });

  it('turns around its centre', () => {
    const b = rotateBackground(bg(), 90);
    expect(b.rotation).toBe(90);
    expect(backgroundCentre(b)[0]).toBeCloseTo(5);
    expect(backgroundCentre(b)[1]).toBeCloseTo(2.5);
  });
});

describe('drawing', () => {
  it('extends wall ends into their corners, not at free ends', () => {
    const ext = wallEndExtensions([w('a', [0, 0], [4, 0], 0.3), w('b', [4, 0], [4, 3], 0.1)]);
    expect(ext.get('a')).toEqual([0, 0.05]);
    expect(ext.get('b')).toEqual([0.15, 0]);
  });

  it('leaves gaps for openings and draws door swings', () => {
    const ground = DEMO_PLAN.floors[0]!;
    expect(wallsPath(ground).split('M').length - 1).toBeGreaterThan(ground.walls.length);
    const door = ground.openings.find((o) => o.id === 'gf-front-door')!;
    const s = openingSymbol(ground.walls[0]!, door);
    expect(s.arc?.radius).toBe(1);
    expect(s.lines).toHaveLength(3);
    const sliding = ground.openings.find((o) => o.type === 'slidingDoor')!;
    expect(openingSymbol(ground.walls.find((x) => x.id === sliding.wallId)!, sliding).panes).toHaveLength(2);
  });
});
