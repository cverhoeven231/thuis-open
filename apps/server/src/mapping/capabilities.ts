import {
  mediaCaps,
  vacuumCaps,
  type BackendCapabilities,
  type HassEntity,
  type Mapping,
} from '@thuis/shared';
import type { ServiceCatalog } from '../providers/types';

function hasService(services: ServiceCatalog, domain: string, service: string): boolean {
  const entry = services[domain];
  return !!entry && Object.prototype.hasOwnProperty.call(entry, service);
}

/** Which route (if any) can clean individual rooms with this vacuum. */
export function vacuumRoomMethod(
  vacuum: HassEntity | undefined,
  services: ServiceCatalog,
): BackendCapabilities['vacuumRooms'] {
  if (!vacuum) return 'none';
  const caps = vacuumCaps(vacuum);
  if (caps.cleanArea && hasService(services, 'vacuum', 'clean_area')) return 'clean_area';
  if (caps.sendCommand && hasService(services, 'roborock', 'get_maps')) return 'segments';
  return 'none';
}

export function mappedVacuumId(mapping: Mapping): string | undefined {
  return mapping.entities.find((e) => e.role === 'vacuum')?.entityId;
}

export function computeCapabilities(
  mapping: Mapping,
  states: ReadonlyMap<string, HassEntity>,
  services: ServiceCatalog,
): BackendCapabilities {
  const vacuumId = mappedVacuumId(mapping);
  const mediaPlayers = mapping.entities.filter((e) => e.role === 'media_player');
  return {
    vacuumRooms: vacuumRoomMethod(vacuumId ? states.get(vacuumId) : undefined, services),
    // Informational only: positions are not shown without a calibrated map transform.
    vacuumPositionService: hasService(services, 'roborock', 'get_vacuum_current_position'),
    mediaFavorites: mediaPlayers.some((e) => {
      const caps = mediaCaps(states.get(e.entityId));
      return caps.browse && caps.playMedia;
    }),
    mediaQueue:
      hasService(services, 'sonos', 'get_queue') &&
      hasService(services, 'sonos', 'play_queue') &&
      hasService(services, 'sonos', 'remove_from_queue') &&
      mediaPlayers.some((e) => mediaCaps(states.get(e.entityId)).enqueue),
    energy: 'unconfigured',
  };
}
