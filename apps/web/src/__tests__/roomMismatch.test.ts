import type { DiscoveredEntity, MappedEntity } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { lookalikeRooms } from '../features/settings/roomMismatch';

const ROOMS = [
  { id: 'sam', type: 'office' as const },
  { id: 'kim', type: 'office' as const },
  { id: 'living', type: 'living' as const },
];
const found = (suggestedRoom: string | null) => [{ entityId: 'light.a', suggestedRoom } as DiscoveredEntity];
const draft = (room: string | null): Record<string, MappedEntity> => ({ 'light.a': { entityId: 'light.a', role: 'light', room } });

describe('devices in a lookalike room', () => {
  it('lists a device in the wrong one of two offices', () => {
    expect(lookalikeRooms(found('kim'), draft('sam'), ROOMS)).toEqual([{ entityId: 'light.a', room: 'kim' }]);
  });

  it('leaves other choices alone', () => {
    expect(lookalikeRooms(found('kim'), draft('kim'), ROOMS)).toEqual([]);
    expect(lookalikeRooms(found('kim'), draft('living'), ROOMS)).toEqual([]);
    expect(lookalikeRooms(found('kim'), draft(null), ROOMS)).toEqual([]);
    expect(lookalikeRooms(found(null), draft('sam'), ROOMS)).toEqual([]);
    expect(lookalikeRooms(found('kim'), {}, ROOMS)).toEqual([]);
  });
});
