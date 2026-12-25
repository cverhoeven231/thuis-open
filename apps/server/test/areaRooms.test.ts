import { describe, expect, it } from 'vitest';
import type { HassEntity, RoomCandidate } from '@thuis/shared';
import { discover, suggestVacuumRooms, type PlanFloorName } from '../src/mapping/discovery';
import type { AreaEntry, EntityRegistryEntry, FloorEntry } from '../src/providers/types';

const PLAN: PlanFloorName[] = [
  { id: 'p0', name: 'Beneden', elevation: 0 },
  { id: 'p1', name: 'Boven', elevation: 2.8 },
  { id: 'p2', name: 'Zolder', elevation: 5.6 },
];
const FLOORS: FloorEntry[] = [
  { floor_id: 'second', name: '2e verdieping', level: 2 },
  { floor_id: 'ground', name: 'Begane grond', level: 0 },
  { floor_id: 'first', name: '1e verdieping', level: 1 },
];
const AREAS: AreaEntry[] = [
  { area_id: 'werkkamer', name: 'Werkkamer Sam', floor_id: 'second' },
  { area_id: 'werkkamer_2', name: 'Werkkamer Kim', floor_id: 'first' },
];
const office = (id: string, name: string, floorId: string): RoomCandidate => ({ id, name, type: 'office', floorId });

/** The rooms suggested for a lamp in each of the two offices (the lamps' own names don't help). */
function lamps(rooms: RoomCandidate[], { areas = AREAS, floors = FLOORS, names = ['Bureaulamp', 'Plafondlamp'] } = {}) {
  const states = new Map<string, HassEntity>();
  const entities = areas.map((a, i) => {
    const entity_id = `light.lamp_${i}`;
    states.set(entity_id, { entity_id, state: 'on', attributes: { friendly_name: names[i] }, last_changed: '', last_updated: '' } as HassEntity);
    return { entity_id, device_id: null, area_id: a.area_id, platform: 'hue', disabled_by: null, hidden_by: null, entity_category: null, name: null, original_name: null } satisfies EntityRegistryEntry;
  });
  return discover({ states, registries: { entities, devices: [], areas, floors }, rooms, floors: PLAN }).suggested.map((e) => e.room);
}

const noFloors = { areas: AREAS.map((a) => ({ ...a, floor_id: null })), floors: [] };

describe('two rooms of the same type', () => {
  it('keeps them apart by their full names, with or without floors', () => {
    const rooms = [office('a', 'Werkkamer Kim', 'p1'), office('b', 'Werkkamer Sam', 'p2')];
    expect(lamps(rooms)).toEqual(['b', 'a']);
    expect(lamps(rooms, noFloors)).toEqual(['b', 'a']);
    // Another word for the same type, or another order.
    expect(lamps([office('a', 'Kantoor Kim', 'p1'), office('b', 'Sam werkkamer', 'p2')], noFloors)).toEqual(['b', 'a']);
  });

  it('uses the floor when both have the same name in the plan', () => {
    const rooms = [office('a', 'Werkkamer', 'p1'), office('b', 'Werkkamer', 'p2')];
    expect(lamps(rooms)).toEqual(['b', 'a']);
    expect(lamps(rooms, noFloors)).toEqual([null, null]);
  });

  it('does not put one in the other when only one is drawn', () => {
    expect(lamps([office('b', 'Werkkamer Sam', 'p2')], noFloors)).toEqual(['b', null]);
    expect(lamps([office('b', 'Werkkamer', 'p2')])).toEqual(['b', null]);
    // Not through the lamp's name either.
    expect(lamps([office('b', 'Werkkamer Sam', 'p2')], { ...noFloors, names: ['Lamp', 'Werkkamer lamp'] })).toEqual(['b', null]);
  });

  it('trusts a full name over a floor that differs, and ignores levels that do not line up', () => {
    expect(lamps([office('a', 'Werkkamer Kim', 'p2'), office('b', 'Werkkamer Sam', 'p1')])).toEqual(['b', 'a']);
    // Two of three floors, counted from 1: nothing to line them up with.
    const floors = FLOORS.filter((f) => f.level !== 0);
    expect(lamps([office('a', 'Werkkamer', 'p1'), office('b', 'Werkkamer', 'p2')], { floors })).toEqual([null, null]);
  });

  it('gives the vacuum the right area for each', () => {
    const rooms = [office('a', 'Werkkamer', 'p1'), office('b', 'Werkkamer', 'p2')];
    expect(suggestVacuumRooms('clean_area', AREAS, [], rooms, FLOORS, PLAN).map((t) => [t.room, t.areaId])).toEqual([['a', 'werkkamer_2'], ['b', 'werkkamer']]);
  });

  it('still lets a single room take differently named areas', () => {
    const rooms: RoomCandidate[] = [{ id: 'l', name: 'Woonkamer', type: 'living' }];
    const areas = [{ area_id: 'v', name: 'Woonkamer voor' }, { area_id: 'l', name: 'Lounge' }];
    expect(lamps(rooms, { areas: [areas[0]!], floors: [] })).toEqual(['l']);
    expect(lamps(rooms, { areas: [areas[1]!], floors: [] })).toEqual(['l']);
  });
});
