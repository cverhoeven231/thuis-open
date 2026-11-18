import type { DiscoveredEntity, MappedEntity } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { filterDevices, groupOf } from '../features/settings/deviceSearch';

const entity = (over: Partial<DiscoveredEntity> & { entityId: string }): DiscoveredEntity => ({
  domain: over.entityId.split('.')[0]!,
  name: over.entityId,
  state: 'on',
  notes: [],
  suggestedRole: null,
  suggestedRoom: null,
  allowedRoles: [],
  ...over,
});

const ENTITIES = [
  entity({ entityId: 'calendar.werk', name: 'Werk', platform: 'remote_calendar', suggestedRole: 'calendar' }),
  entity({ entityId: 'calendar.prive', name: 'Privé', platform: 'caldav', suggestedRole: 'calendar' }),
  entity({ entityId: 'calendar.feestdagen', name: 'Feestdagen', platform: 'holiday' }),
  entity({ entityId: 'light.plafond', name: 'Plafond', platform: 'hue', manufacturer: 'Signify', areaName: 'Living', suggestedRole: 'light', suggestedRoom: 'woonkamer' }),
  entity({ entityId: 'sensor.vertrek', name: 'Dordrecht – Rotterdam', platform: 'nederlandse_spoorwegen', suggestedRole: 'train' }),
  entity({ entityId: 'sensor.radiator_batterij', name: 'Radiator', deviceClass: 'battery', suggestedRole: 'battery' }),
  entity({ entityId: 'todo.herinneringen', name: 'Herinneringen', platform: 'caldav' }),
];

const ids = (r: { shown: DiscoveredEntity[] }) => r.shown.map((e) => e.entityId);

describe('searching devices', () => {
  it('finds entities by what they are, not only by their name', () => {
    expect(ids(filterDevices(ENTITIES, {}, 'suggested', 'Agenda'))).toEqual(['calendar.werk', 'calendar.prive']);
    expect(ids(filterDevices(ENTITIES, {}, 'all', 'lamp'))).toEqual(['light.plafond']);
    expect(ids(filterDevices(ENTITIES, {}, 'all', 'trein'))).toEqual(['sensor.vertrek']);
    expect(ids(filterDevices(ENTITIES, {}, 'all', 'batterij'))).toEqual(['sensor.radiator_batterij']);
    expect(ids(filterDevices(ENTITIES, {}, 'all', 'signify'))).toEqual(['light.plafond']);
  });

  it('ignores case and accents, and wants every word somewhere', () => {
    expect(ids(filterDevices(ENTITIES, {}, 'all', 'PRIVE'))).toEqual(['calendar.prive']);
    expect(ids(filterDevices(ENTITIES, {}, 'all', 'woonkamer lamp'))).toEqual(['light.plafond']);
    expect(ids(filterDevices(ENTITIES, {}, 'all', 'agenda lamp'))).toEqual([]);
  });

  it('finds the name given in Thuis and the room it was put in', () => {
    const draft: Record<string, MappedEntity> = {
      'calendar.feestdagen': { entityId: 'calendar.feestdagen', role: 'calendar', room: null, label: 'Vrije dagen' },
      'light.plafond': { entityId: 'light.plafond', role: 'light', room: 'keuken' },
    };
    expect(ids(filterDevices(ENTITIES, draft, 'mapped', 'vrije'))).toEqual(['calendar.feestdagen']);
    expect(ids(filterDevices(ENTITIES, draft, 'all', 'keuken'))).toEqual(['light.plafond']);
    expect(ids(filterDevices(ENTITIES, draft, 'all', 'woonkamer'))).toEqual([]);
  });

  it('says how many matches the filter leaves out', () => {
    expect(filterDevices(ENTITIES, {}, 'suggested', 'agenda').outside).toBe(1);
    expect(filterDevices(ENTITIES, {}, 'suggested', 'herinneringen')).toEqual({ shown: [], outside: 1 });
    expect(filterDevices(ENTITIES, {}, 'suggested', '').outside).toBe(0);
    expect(ids(filterDevices(ENTITIES, {}, 'suggested', ''))).toHaveLength(5);
  });

  it('lists NS routes under Treinen and other sensors under Sensoren', () => {
    expect(groupOf(ENTITIES[4]!)?.id).toBe('train');
    expect(groupOf(ENTITIES[5]!)?.id).toBe('sensor');
    expect(groupOf(ENTITIES[6]!)?.id).toBe('todo');
  });
});
