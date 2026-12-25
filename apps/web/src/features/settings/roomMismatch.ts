import type { DiscoveredEntity, MappedEntity, PlacedRoom } from '@thuis/shared';

/**
 * Linked devices that sit in a lookalike of the room Home Assistant has them
 * in: another room of the same type (two offices, two bedrooms). Suggestions
 * never touch devices that are already linked, so once the second room is
 * drawn these need moving. Any other difference is taken as a choice.
 */
export function lookalikeRooms(
  entities: readonly DiscoveredEntity[],
  draft: Readonly<Record<string, MappedEntity>>,
  rooms: ReadonlyArray<Pick<PlacedRoom, 'id' | 'type'>>,
): Array<{ entityId: string; room: string }> {
  const typeOf = new Map(rooms.map((r) => [r.id, r.type]));
  return entities.flatMap((e) => {
    const room = draft[e.entityId]?.room;
    const type = room ? typeOf.get(room) : undefined;
    if (!e.suggestedRoom || !type || type === 'other' || room === e.suggestedRoom || typeOf.get(e.suggestedRoom) !== type) return [];
    return [{ entityId: e.entityId, room: e.suggestedRoom }];
  });
}
