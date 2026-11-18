import type { RoomId } from '@thuis/shared';
import { useApp } from '../../../state/store';
import { useUi } from '../../../state/ui';

/**
 * In Stofzuiger, tapping a room picks it for cleaning (as on the robot's map
 * in Roborock's app) instead of opening it, while the robot can start.
 * Returns true when the tap was used for that.
 */
export function pickVacuumRoom(room: RoomId): boolean {
  const ui = useUi.getState();
  if (ui.section !== 'vacuum') return false;
  const app = useApp.getState();
  const method = app.capabilities?.vacuumRooms ?? 'none';
  const target = app.mapping.vacuumRooms?.find((t) => t.room === room);
  const usable = method === 'clean_area' ? !!target?.areaId : method === 'segments' ? target?.segmentId !== undefined : false;
  const vacuum = app.mapping.entities.find((e) => e.role === 'vacuum');
  const state = vacuum ? app.states[vacuum.entityId]?.state : undefined;
  if (!usable || state === 'cleaning' || state === 'returning' || state === 'paused') return false;
  ui.toggleVacuumRoom(room);
  return true;
}
