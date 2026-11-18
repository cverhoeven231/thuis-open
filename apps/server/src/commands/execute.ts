/** Translates a validated app command into a Home Assistant action call. */
import type { BackendCapabilities, Command, VacuumRoomTarget } from '@thuis/shared';

export interface ServiceCall {
  domain: string;
  service: string;
  data: Record<string, unknown>;
  target: { entity_id: string | string[] };
}

export interface ExecuteContext {
  vacuumRooms: readonly VacuumRoomTarget[];
  capabilities: BackendCapabilities;
}

/** Commands carried out as several actions rather than one (see media/queue.ts). */
export type SingleCallCommand = Exclude<Command, { action: 'media_player.play_tracks' }>;

function split(action: string): [string, string] {
  const [domain, service] = action.split('.', 2) as [string, string];
  return [domain, service];
}

/** Assumes the command passed validateCommand (rooms have targets, etc.). */
export function toServiceCall(command: SingleCallCommand, ctx: ExecuteContext): ServiceCall {
  const [entityId] = command.entityIds;
  const single = { entity_id: entityId! };

  switch (command.action) {
    case 'light.turn_on':
    case 'light.turn_off':
      return { domain: 'light', service: split(command.action)[1], data: { ...command.data }, target: { entity_id: command.entityIds } };
    case 'media_player.volume_set':
      return { domain: 'media_player', service: 'volume_set', data: { ...command.data }, target: { entity_id: command.entityIds } };
    case 'media_player.play_favorite':
      return {
        domain: 'media_player',
        service: 'play_media',
        data: { media_content_id: command.data.media_content_id, media_content_type: command.data.media_content_type },
        target: single,
      };
    case 'sonos.play_queue':
    case 'sonos.remove_from_queue':
      // The key only names the item for the check beforehand; Home Assistant doesn't know it.
      return { domain: 'sonos', service: split(command.action)[1], data: { queue_position: command.data.queue_position }, target: single };
    case 'vacuum.clean_rooms': {
      const targets = command.data.rooms.map((room) => ctx.vacuumRooms.find((t) => t.room === room)!);
      if (ctx.capabilities.vacuumRooms === 'clean_area') {
        return {
          domain: 'vacuum',
          service: 'clean_area',
          data: { cleaning_area_id: targets.map((t) => t.areaId!) },
          target: single,
        };
      }
      return {
        domain: 'vacuum',
        service: 'send_command',
        data: {
          command: 'app_segment_clean',
          params: [{ segments: targets.map((t) => t.segmentId!), repeat: command.data.repeat ?? 1 }],
        },
        target: single,
      };
    }
    default: {
      const [domain, service] = split(command.action);
      const data = 'data' in command && command.data ? { ...command.data } : {};
      return { domain, service, data, target: single };
    }
  }
}
