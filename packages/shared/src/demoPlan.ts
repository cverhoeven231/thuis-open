/**
 * The demo's home: a two-storey family house of 8 × 10 m with a garden at the
 * back (the garden faces south). The demo devices are mapped to these room ids;
 * tests use it as a realistic plan.
 */
import { PLAN_VERSION, type HomePlan, type PlanOpening, type PlanWall, type Point } from './plan';

const EXT = 0.3;
const INT = 0.1;

const wall = (id: string, a: Point, b: Point, thickness = INT): PlanWall => ({ id, a, b, thickness });

const door = (id: string, wallId: string, offset: number, width: number, swing: 'left' | 'right', hinge: 'start' | 'end' = 'start'): PlanOpening => ({
  id,
  wallId,
  type: 'door',
  offset,
  width,
  sill: 0,
  head: 2.1,
  hinge,
  swing,
});

const window_ = (id: string, wallId: string, offset: number, width: number, sill = 0.9, head = 2.2): PlanOpening => ({
  id,
  wallId,
  type: 'window',
  offset,
  width,
  sill,
  head,
});

const outline = (prefix: string): PlanWall[] => [
  wall(`${prefix}-ext-s`, [0, 0], [8, 0], EXT),
  wall(`${prefix}-ext-e`, [8, 0], [8, 10], EXT),
  wall(`${prefix}-ext-n`, [8, 10], [0, 10], EXT),
  wall(`${prefix}-ext-w`, [0, 10], [0, 0], EXT),
];

export const DEMO_PLAN: HomePlan = {
  version: PLAN_VERSION,
  northBearing: 180,
  updatedAt: '2026-01-01T00:00:00.000Z',
  floors: [
    {
      id: 'ground',
      name: 'Ground floor',
      elevation: 0,
      height: 2.6,
      walls: [
        ...outline('gf'),
        wall('gf-hall-kitchen', [3, 0], [3, 4.2]),
        // The kitchen is open to the living room from x = 5.
        wall('gf-living-front', [0, 4.2], [5, 4.2]),
        wall('gf-toilet-s', [0, 2.8], [1.2, 2.8]),
        wall('gf-toilet-e', [1.2, 2.8], [1.2, 4.2]),
      ],
      openings: [
        { ...door('gf-front-door', 'gf-ext-s', 1.5, 1.0, 'left'), head: 2.2 },
        window_('gf-kitchen-window', 'gf-ext-s', 5.5, 2.4),
        window_('gf-kitchen-side', 'gf-ext-e', 2.0, 1.2, 1.0),
        door('gf-hall-kitchen-door', 'gf-hall-kitchen', 3.0, 0.9, 'right', 'end'),
        door('gf-hall-living-door', 'gf-living-front', 2.1, 0.9, 'left'),
        door('gf-toilet-door', 'gf-toilet-e', 0.7, 0.7, 'right'),
        { id: 'gf-garden-doors', wallId: 'gf-ext-n', type: 'slidingDoor', offset: 4.0, width: 3.2, sill: 0, head: 2.3 },
        window_('gf-living-east', 'gf-ext-e', 7.2, 1.6, 0.8),
        window_('gf-living-west', 'gf-ext-w', 3.0, 1.4, 0.8),
      ],
      rooms: [
        { id: 'living', name: 'Living room', type: 'living', kind: 'indoor', polygon: [[0, 4.2], [8, 4.2], [8, 10], [0, 10]] },
        { id: 'kitchen', name: 'Kitchen', type: 'kitchen', kind: 'indoor', polygon: [[3, 0], [8, 0], [8, 4.2], [3, 4.2]] },
        { id: 'hall', name: 'Hall', type: 'hall', kind: 'indoor', polygon: [[0, 0], [3, 0], [3, 4.2], [1.2, 4.2], [1.2, 2.8], [0, 2.8]] },
        { id: 'toilet', name: 'Toilet', type: 'toilet', kind: 'indoor', polygon: [[0, 2.8], [1.2, 2.8], [1.2, 4.2], [0, 4.2]] },
        { id: 'garden', name: 'Garden', type: 'outdoor', kind: 'outdoor', polygon: [[0, 10], [8, 10], [8, 14], [0, 14]] },
      ],
    },
    {
      id: 'first',
      name: 'First floor',
      elevation: 2.9,
      height: 2.5,
      walls: [
        ...outline('ff'),
        wall('ff-middle', [3, 0], [3, 10]),
        wall('ff-bath-landing', [0, 3.4], [3, 3.4]),
        wall('ff-landing-kids', [0, 6.2], [3, 6.2]),
        wall('ff-office-bedroom', [3, 4.6], [8, 4.6]),
      ],
      openings: [
        window_('ff-bath-window', 'ff-ext-s', 1.5, 1.0, 1.3, 2.1),
        window_('ff-office-window', 'ff-ext-s', 5.5, 2.2, 0.9, 2.1),
        window_('ff-office-side', 'ff-ext-e', 2.3, 1.0, 0.9, 2.1),
        window_('ff-bedroom-window', 'ff-ext-n', 2.5, 2.2, 0.9, 2.1),
        window_('ff-kids-window', 'ff-ext-n', 6.5, 1.4, 0.9, 2.1),
        door('ff-bath-door', 'ff-bath-landing', 2.0, 0.8, 'right'),
        door('ff-office-door', 'ff-middle', 4.0, 0.8, 'right'),
        door('ff-bedroom-door', 'ff-middle', 5.4, 0.8, 'right', 'end'),
        door('ff-kids-door', 'ff-landing-kids', 2.0, 0.8, 'left'),
      ],
      rooms: [
        { id: 'bathroom', name: 'Bathroom', type: 'bathroom', kind: 'indoor', polygon: [[0, 0], [3, 0], [3, 3.4], [0, 3.4]] },
        { id: 'landing', name: 'Landing', type: 'hall', kind: 'indoor', polygon: [[0, 3.4], [3, 3.4], [3, 6.2], [0, 6.2]] },
        { id: 'kids-room', name: 'Kids room', type: 'kids', kind: 'indoor', polygon: [[0, 6.2], [3, 6.2], [3, 10], [0, 10]] },
        { id: 'office', name: 'Office', type: 'office', kind: 'indoor', polygon: [[3, 0], [8, 0], [8, 4.6], [3, 4.6]] },
        { id: 'bedroom', name: 'Bedroom', type: 'bedroom', kind: 'indoor', polygon: [[3, 4.6], [8, 4.6], [8, 10], [3, 10]] },
      ],
    },
  ],
};
