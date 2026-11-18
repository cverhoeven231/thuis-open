import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { Mapping } from '@thuis/shared';
import { parseMapping } from '../src/mapping/schema';
import { MappingStore, mappingFile } from '../src/mapping/store';
import { tempDir } from './helpers';

const valid: Mapping = {
  version: 1,
  entities: [
    { entityId: 'light.living_room_ceiling_lamp', role: 'light', room: 'living', label: 'Ceiling' },
    { entityId: 'climate.office_radiator', role: 'thermostat', room: 'office', deviceId: 'dev1' },
    { entityId: 'sensor.office_radiator_battery', role: 'battery', room: 'office', deviceId: 'dev1' },
    { entityId: 'vacuum.robot', role: 'vacuum', room: null },
  ],
  vacuumRooms: [{ room: 'kitchen', areaId: 'kitchen', segmentId: 17, name: 'Kitchen' }],
  updatedAt: '2026-10-10T10:00:00.000Z',
};

function errors(input: unknown): string[] {
  const result = parseMapping(input);
  return result.ok ? [] : result.errors;
}

describe('mapping validation', () => {
  it('accepts a valid mapping', () => {
    expect(parseMapping(valid)).toEqual({ ok: true, mapping: valid });
  });

  it('keeps the weekdays of a train route, tidied; all or none means every day', () => {
    const train = (days: number[]) => ({ ...valid, entities: [{ entityId: 'sensor.utrecht_centraal_amsterdam_centraal_departure', role: 'train', room: null, days }] });
    const parsed = parseMapping(train([4, 1, 4]));
    expect(parsed.ok && parsed.mapping.entities[0]!.days).toEqual([1, 4]);
    const all = parseMapping(train([1, 2, 3, 4, 5, 6, 7]));
    expect(all.ok && all.mapping.entities[0]!.days).toBeUndefined();
    expect(errors(train([0]))).not.toEqual([]);
  });

  it('keeps a calendar left out of the home list, and only for calendars', () => {
    const entity = (role: string, hideOnHome: boolean) => ({ ...valid, entities: [{ entityId: 'calendar.work', role, room: null, hideOnHome }] });
    const hidden = parseMapping(entity('calendar', true));
    expect(hidden.ok && hidden.mapping.entities[0]!.hideOnHome).toBe(true);
    const shown = parseMapping(entity('calendar', false));
    expect(shown.ok && 'hideOnHome' in shown.mapping.entities[0]!).toBe(false);
    const other = parseMapping({ ...valid, entities: [{ entityId: 'sensor.temp', role: 'temperature', room: null, hideOnHome: true }] });
    expect(other.ok && 'hideOnHome' in other.mapping.entities[0]!).toBe(false);
  });

  it('still loads files with the lamp placements of an earlier version, without them', () => {
    const older = {
      ...valid,
      entities: valid.entities.map((e) => (e.role === 'light' ? { ...e, placement: { x: 1.85, y: 8.1, fixture: 'ceiling' } } : e)),
    };
    expect(parseMapping(older)).toEqual({ ok: true, mapping: valid });
  });

  it('rejects roles that do not fit the domain and unknown roles', () => {
    expect(errors({ ...valid, entities: [{ entityId: 'light.x', role: 'thermostat', room: null }] })[0]).toContain('does not fit');
    expect(errors({ ...valid, entities: [{ entityId: 'light.x', role: 'switch', room: null }] })).not.toHaveLength(0);
  });

  it('rejects malformed room and entity ids (whether a room is in the plan is checked against the plan)', () => {
    expect(errors({ ...valid, entities: [{ entityId: 'light.x', role: 'light', room: 'Attic!' }] })).not.toHaveLength(0);
    expect(errors({ ...valid, entities: [{ entityId: 'light.x', role: 'light', room: '' }] })).not.toHaveLength(0);
    expect(errors({ ...valid, entities: [{ entityId: 'light.x', role: 'light', room: 'attic' }] })).toEqual([]);
    expect(errors({ ...valid, entities: [{ entityId: 'Light.X', role: 'light', room: null }] })).not.toHaveLength(0);
    expect(errors({ ...valid, entities: [{ entityId: 'light', role: 'light', room: null }] })).not.toHaveLength(0);
  });

  it('rejects duplicates, long labels and invalid vacuum rooms', () => {
    const lamp = { entityId: 'light.x', role: 'light', room: null };
    expect(errors({ ...valid, entities: [lamp, lamp] })[0]).toContain('listed twice');
    expect(errors({ ...valid, entities: [{ ...lamp, label: 'x'.repeat(61) }] })).not.toHaveLength(0);
    expect(errors({ ...valid, vacuumRooms: [{ room: 'kitchen' }] })).not.toHaveLength(0);
    expect(errors({ ...valid, vacuumRooms: [{ room: 'kitchen', segmentId: 1.5 }] })).not.toHaveLength(0);
    expect(errors({ ...valid, vacuumRooms: [{ room: 'kitchen', areaId: 'a' }, { room: 'kitchen', areaId: 'b' }] })).not.toHaveLength(0);
    expect(errors({ ...valid, version: 2 })).not.toHaveLength(0);
  });

  it('treats an emptied label as no label', () => {
    const result = parseMapping({ ...valid, entities: [{ entityId: 'light.x', role: 'light', room: null, label: '  ' }] });
    expect(result.ok && result.mapping.entities[0]).toEqual({ entityId: 'light.x', role: 'light', room: null });
  });
});

describe('MappingStore', () => {
  let dir: string;
  let cleanup: () => Promise<void>;
  beforeEach(async () => ({ dir, cleanup } = await tempDir()));
  afterEach(() => cleanup());

  it('keeps demo and live mappings apart', () => {
    expect(mappingFile('/data', 'demo')).toBe(path.join('/data', 'demo', 'mapping.json'));
    expect(mappingFile('/data', 'live')).toBe(path.join('/data', 'live', 'mapping.json'));
  });

  it('returns null without a file', async () => {
    expect(await new MappingStore(mappingFile(dir, 'live')).load()).toBeNull();
  });

  it('saves atomically and reloads', async () => {
    const file = mappingFile(dir, 'live');
    const store = new MappingStore(file);
    const saved = await store.save(valid);
    expect(saved.updatedAt).not.toBe(valid.updatedAt);
    // No temporary files are left behind.
    expect(await readdir(path.dirname(file))).toEqual(['mapping.json']);
    expect(JSON.parse(await readFile(file, 'utf8'))).toEqual(saved);
    expect(await new MappingStore(file).load()).toEqual(saved);
  });

  it('serialises concurrent saves (last one wins)', async () => {
    const file = mappingFile(dir, 'demo');
    const store = new MappingStore(file);
    const second = { ...valid, entities: valid.entities.slice(0, 1) };
    await Promise.all([store.save(valid), store.save(second)]);
    expect((await store.load())?.entities).toEqual(second.entities);
  });

  it('ignores an invalid file instead of crashing', async () => {
    const file = mappingFile(dir, 'live');
    await new MappingStore(file).save(valid);
    await writeFile(file, '{"version":1,"entities":[{"entityId":"light.x","role":"bogus"}]}');
    expect(await new MappingStore(file).load()).toBeNull();
    await writeFile(file, 'not json');
    expect(await new MappingStore(file).load()).toBeNull();
  });
});
