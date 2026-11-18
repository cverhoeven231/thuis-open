import { describe, expect, it } from 'vitest';
import type { HassEntity } from '@thuis/shared';
import { applyEntitiesEvent } from '../src/ha/compressedStates';

const T0 = 1_791_000_000; // unix seconds
const iso = (s: number) => new Date(s * 1000).toISOString();

function initial(states = new Map<string, HassEntity>()) {
  const changes = applyEntitiesEvent(
    states,
    {
      a: {
        'light.lamp': { s: 'on', a: { brightness: 200, friendly_name: 'Lamp' }, c: 'ctx1', lc: T0 },
        'sensor.temp': { s: '20.5', a: { unit_of_measurement: '°C' }, c: 'ctx2', lc: T0, lu: T0 + 30.5 },
      },
    },
    true,
  );
  return { states, changes };
}

describe('applyEntitiesEvent', () => {
  it('expands the initial payload, with lu defaulting to lc', () => {
    const { states, changes } = initial();
    expect(states.get('light.lamp')).toEqual({
      entity_id: 'light.lamp',
      state: 'on',
      attributes: { brightness: 200, friendly_name: 'Lamp' },
      last_changed: iso(T0),
      last_updated: iso(T0),
    });
    expect(states.get('sensor.temp')?.last_updated).toBe(iso(T0 + 30.5));
    expect([...changes.changed.keys()].sort()).toEqual(['light.lamp', 'sensor.temp']);
    expect(changes.removed).toEqual([]);
  });

  it('merges + attributes and deletes - attributes', () => {
    const { states } = initial();
    const { changed } = applyEntitiesEvent(states, {
      c: { 'light.lamp': { '+': { a: { brightness: 50, color_mode: 'xy' } }, '-': { a: ['friendly_name'] } } },
    });
    expect(changed.get('light.lamp')?.attributes).toEqual({ brightness: 50, color_mode: 'xy' });
    expect(states.get('light.lamp')?.state).toBe('on');
  });

  it('lc in a diff sets both timestamps; lu alone only last_updated', () => {
    const { states } = initial();
    applyEntitiesEvent(states, { c: { 'light.lamp': { '+': { s: 'off', lc: T0 + 60 } } } });
    expect(states.get('light.lamp')).toMatchObject({ state: 'off', last_changed: iso(T0 + 60), last_updated: iso(T0 + 60) });

    applyEntitiesEvent(states, { c: { 'light.lamp': { '+': { a: { brightness: 10 }, lu: T0 + 90 } } } });
    expect(states.get('light.lamp')).toMatchObject({ last_changed: iso(T0 + 60), last_updated: iso(T0 + 90) });
  });

  it('does not mutate previously emitted objects', () => {
    const { states } = initial();
    const before = states.get('light.lamp')!;
    applyEntitiesEvent(states, { c: { 'light.lamp': { '+': { a: { brightness: 1 } } } } });
    expect(before.attributes.brightness).toBe(200);
  });

  it('removes entities listed in r', () => {
    const { states } = initial();
    const { removed, changed } = applyEntitiesEvent(states, { r: ['sensor.temp'] });
    expect(removed).toEqual(['sensor.temp']);
    expect(changed.size).toBe(0);
    expect(states.has('sensor.temp')).toBe(false);
  });

  it('ignores diffs for unknown entities', () => {
    const { states } = initial();
    const { changed } = applyEntitiesEvent(states, { c: { 'light.ghost': { '+': { s: 'on' } } } });
    expect(changed.size).toBe(0);
    expect(states.has('light.ghost')).toBe(false);
  });

  it('a fresh initial payload replaces the map: missing entities are removed, unchanged ones not re-emitted', () => {
    const { states } = initial();
    const { changed, removed } = applyEntitiesEvent(
      states,
      { a: { 'light.lamp': { s: 'on', a: { brightness: 200, friendly_name: 'Lamp' }, lc: T0 } } },
      true,
    );
    expect(removed).toEqual(['sensor.temp']);
    expect(changed.size).toBe(0);
    expect([...states.keys()]).toEqual(['light.lamp']);
  });
});
