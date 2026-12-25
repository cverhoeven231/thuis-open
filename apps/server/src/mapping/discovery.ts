/**
 * Lists Home Assistant entities that could be approved for the app and
 * suggests a mapping. Suggestions are only a starting point: in live mode
 * nothing is relayed until the user saves a mapping in Settings.
 */
import {
  domainOf,
  ENTITY_ROLES,
  friendlyName,
  matchPlaces,
  matchRoom,
  ROLE_DOMAINS,
  suggestRoomType,
  type BackendCapabilities,
  type DiscoveredEntity,
  type EntityRole,
  type HassEntity,
  type MappedEntity,
  type PlanFloor,
  type RoomCandidate,
  type RoomId,
  type VacuumRoomTarget,
} from '@thuis/shared';
import type { AreaEntry, DeviceRegistryEntry, EntityRegistryEntry, FloorEntry, Registries, VacuumSegment } from '../providers/types';

const DOMAIN_ORDER = ['climate', 'sensor', 'binary_sensor', 'light', 'scene', 'media_player', 'vacuum', 'image', 'select', 'weather', 'calendar', 'todo', 'automation'];

/**
 * Extra vacuum sensors worth showing in the app, by the integration's
 * translation key (the same whatever language Home Assistant speaks; entity
 * ids follow HA's language). Roborock's keys.
 */
const VACUUM_DETAIL_KEYS = new Set([
  'status',
  'vacuum_error',
  'dock_error',
  'clean_percent',
  'cleaning_area',
  'cleaning_time',
  'current_room',
  'main_brush_time_left',
  'side_brush_time_left',
  'filter_time_left',
  'sensor_time_left',
  'strainer_time_left',
  'cleaning_brush_time_left',
  'mop_drying_remaining_time',
  'last_clean_start',
  'last_clean_end',
  'total_cleaning_time',
  'total_cleaning_area',
  'total_cleaning_count',
  'water_shortage',
  'dirty_box_full',
  'clean_box_empty',
  'mop_attached',
  'water_box_attached',
]);
/** Without a translation key (other integrations, older HA): matched on the entity id. */
const VACUUM_DETAIL = /status|error|cleaning_(area|time|progress)|dock|charging|water_shortage|mop/;
/** Vacuum settings the app can change: what it does (vacuum/mop) and how wet. */
const VACUUM_SETTING_KEYS = new Set(['cleaning_mode', 'mop_intensity', 'mop_mode']);

/**
 * The departure sensor of a route in Home Assistant's NS integration: the one
 * with the trip as attributes (planned/actual time, delay, platform, status).
 * The integration's other sensors per route (platforms, arrival, …) repeat it.
 */
function isTrainDeparture(info: EntityInfo): boolean {
  if (info.domain !== 'sensor' || info.entry?.platform !== 'nederlandse_spoorwegen') return false;
  return (
    info.entry.translation_key === 'departure' ||
    !!info.entry.unique_id?.endsWith('-actual_departure') ||
    (info.state !== undefined && 'departure_time_planned' in info.state.attributes)
  );
}

const SOLAR_ROLES: ReadonlySet<EntityRole> = new Set(['solar_power', 'solar_energy', 'solar_panel']);

/** The Enphase Envoy's sensors for the whole system, by translation key. Its "today" and "last seven days" counters are unreliable. */
const ENVOY_ROLES: Record<string, EntityRole> = { current_power_production: 'solar_power', lifetime_production: 'solar_energy' };

/**
 * One panel behind an Envoy: each micro-inverter is its own device, and its
 * power is the sensor without a translation key (it carries the device's name).
 */
function isEnvoyPanel(info: EntityInfo): boolean {
  return info.entry?.platform === 'enphase_envoy' && !info.entry.translation_key && info.device?.model === 'Inverter';
}

/** Whether a sensor measures what a solar role needs: power, or an energy counter that only goes up. */
function fitsSolar(info: EntityInfo, role: EntityRole): boolean {
  const { device_class, state_class } = info.state?.attributes ?? {};
  if (role === 'solar_power' || role === 'solar_panel') return device_class === 'power';
  return device_class === 'energy' && (state_class === 'total_increasing' || state_class === 'total');
}

function isShoppingList(info: EntityInfo): boolean {
  return info.domain === 'todo' && (info.entry?.platform === 'shopping_list' || /boodschap|shopping|grocer/i.test(info.name));
}

export interface DiscoveryInput {
  states: ReadonlyMap<string, HassEntity>;
  registries: Registries;
  /** The plan's rooms, to suggest one per entity. */
  rooms?: readonly RoomCandidate[];
  /** The plan's floors, to match with Home Assistant's. */
  floors?: readonly PlanFloorName[];
}

export type PlanFloorName = Pick<PlanFloor, 'id' | 'name' | 'elevation'>;

interface EntityInfo {
  entityId: string;
  domain: string;
  state: HassEntity | undefined;
  entry: EntityRegistryEntry | undefined;
  device: DeviceRegistryEntry | undefined;
  areaName: string | undefined;
  areaId: string | undefined;
  name: string;
}

function deviceName(device: DeviceRegistryEntry | undefined): string | undefined {
  return device?.name_by_user ?? device?.name ?? undefined;
}

function collectEntities({ states, registries }: DiscoveryInput): EntityInfo[] {
  const entries = new Map(registries.entities.map((e) => [e.entity_id, e]));
  const devices = new Map(registries.devices.map((d) => [d.id, d]));
  const areas = new Map(registries.areas.map((a) => [a.area_id, a.name]));
  const ids = new Set([...states.keys(), ...entries.keys()]);

  const infos: EntityInfo[] = [];
  for (const entityId of ids) {
    const domain = domainOf(entityId);
    if (!DOMAIN_ORDER.includes(domain)) continue;
    const state = states.get(entityId);
    const entry = entries.get(entityId);
    const device = entry?.device_id ? devices.get(entry.device_id) : undefined;
    // The entity's own area overrides its device's area (as in HA).
    const areaId = entry?.area_id ?? device?.area_id ?? undefined;
    infos.push({
      entityId,
      domain,
      state,
      entry,
      device,
      areaId,
      areaName: areaId ? areas.get(areaId) : undefined,
      name: friendlyName(state, entry?.name ?? entry?.original_name ?? entityId),
    });
  }
  return infos.sort(
    (a, b) =>
      DOMAIN_ORDER.indexOf(a.domain) - DOMAIN_ORDER.indexOf(b.domain) ||
      a.name.localeCompare(b.name, 'en') ||
      a.entityId.localeCompare(b.entityId),
  );
}

function isLightGroup(state: HassEntity | undefined): boolean {
  return Array.isArray(state?.attributes.entity_id);
}

function isHueGroup(state: HassEntity | undefined): boolean {
  return state?.attributes.is_hue_group === true;
}

function notes(info: EntityInfo): string[] {
  const list: string[] = [];
  if (isHueGroup(info.state)) list.push('Hue group');
  else if (info.domain === 'light' && isLightGroup(info.state)) list.push('light group');
  if (info.entry?.entity_category === 'diagnostic') list.push('diagnostic');
  if (info.entry?.entity_category === 'config') list.push('configuration');
  if (info.entry?.disabled_by) list.push('disabled');
  if (info.entry?.hidden_by) list.push('hidden');
  if (!info.entry?.disabled_by && (!info.state || info.state.state === 'unavailable')) list.push('unavailable');
  return list;
}

/**
 * The plan floor of each Home Assistant floor: by name, else by level. Levels
 * are only trusted when they line up: as many floors on both sides, or a
 * level 0 to match with the plan's ground floor. Others are left out.
 */
function planFloors(floors: readonly FloorEntry[], plan: readonly PlanFloorName[]): Map<string, string> {
  const out = new Map<string, string>();
  const fold = (name: string) => name.trim().toLowerCase();
  const sorted = [...plan].sort((a, b) => a.elevation - b.elevation);
  const levels = floors.filter((f) => f.level !== null).sort((a, b) => a.level! - b.level!);
  const distinct = new Set(levels.map((f) => f.level)).size === levels.length;
  const ground = sorted.reduce((best, f, i) => (Math.abs(f.elevation) < Math.abs(sorted[best]!.elevation) ? i : best), 0);
  for (const floor of floors) {
    const named = plan.filter((p) => fold(p.name) === fold(floor.name));
    let match = named.length === 1 ? named[0] : undefined;
    if (!match && floor.level !== null) {
      if (distinct && levels.length === floors.length && levels.length === sorted.length) match = sorted[levels.indexOf(floor)];
      else if (levels.some((f) => f.level === 0)) match = sorted[ground + floor.level];
    }
    if (match) out.set(floor.floor_id, match.id);
  }
  return out;
}

/** Home Assistant's areas next to the plan: the room each one is, and the plan floor it is on. */
interface AreaRooms {
  rooms: readonly RoomCandidate[];
  roomOf: Map<string, RoomId>;
  floorOf: Map<string, string>;
}

function areaRooms(areas: readonly AreaEntry[], floors: readonly FloorEntry[], rooms: readonly RoomCandidate[], plan: readonly PlanFloorName[]): AreaRooms {
  const planFloor = planFloors(floors, plan);
  const floorOf = new Map<string, string>();
  for (const a of areas) {
    const floorId = a.floor_id ? planFloor.get(a.floor_id) : undefined;
    if (floorId) floorOf.set(a.area_id, floorId);
  }
  const roomOf = matchPlaces(rooms, areas.map((a) => ({ key: a.area_id, name: a.name, floorId: floorOf.get(a.area_id) })));
  return { rooms, roomOf, floorOf };
}

/** The area wins over names, so a "Living room lamp" placed in the bedroom stays in the bedroom. */
function roomFor({ rooms, roomOf, floorOf }: AreaRooms, info: EntityInfo, ...extra: Array<string | undefined>): RoomId | null {
  const area = info.areaId ? roomOf.get(info.areaId) : undefined;
  if (area) return area;
  const floorId = info.areaId ? floorOf.get(info.areaId) : undefined;
  // An area that is a kind of room we have, but none in particular ("Office Kim" with only "Office Sam" drawn):
  // a name may still tell which, but not the kind alone, and not a room that is another area.
  const areaType = suggestRoomType(info.areaName);
  const unclear = areaType !== null && rooms.some((r) => r.type === areaType);
  const taken = new Set(roomOf.values());
  const candidates = unclear ? rooms.filter((r) => !taken.has(r.id)) : rooms;
  const find = (...texts: Array<string | undefined>) => {
    const match = matchRoom(candidates, texts, floorId);
    return match && !(unclear && match.by === 'type') ? match.room : null;
  };
  return find(...extra) ?? find(deviceName(info.device), info.state ? friendlyName(info.state) : info.name, info.entityId);
}

function suggest(infos: EntityInfo[], rooms: AreaRooms): Map<string, MappedEntity> {
  const suggestions = new Map<string, MappedEntity>();
  // Disabled entities have no state; hidden ones were hidden on purpose.
  const usable = infos.filter((i) => i.state && !i.entry?.disabled_by && !i.entry?.hidden_by);
  const add = (info: EntityInfo, role: EntityRole, room: RoomId | null) =>
    suggestions.set(info.entityId, {
      entityId: info.entityId,
      role,
      room,
      ...(info.device ? { deviceId: info.device.id } : {}),
    });

  const devicesWith = (domain: string) =>
    new Set(usable.filter((i) => i.domain === domain && i.device).map((i) => i.device!.id));
  const climateDevices = devicesWith('climate');
  const vacuumDevices = devicesWith('vacuum');
  // A dock is its own device, connected through the robot.
  for (const info of infos) if (info.device?.via_device_id && vacuumDevices.has(info.device.via_device_id)) vacuumDevices.add(info.device.id);
  // One weather entity is enough; Met.no's home forecast (set up with Home Assistant) comes first.
  const weather = usable
    .filter((i) => i.domain === 'weather')
    .sort((a, b) => Number(b.entry?.platform === 'met') - Number(a.entry?.platform === 'met'))[0];
  if (weather) add(weather, 'weather', null);
  for (const info of usable) if (isTrainDeparture(info)) add(info, 'train', null);
  // Solar panels: only where the integration says for sure which sensor is which; others can be picked by hand.
  for (const info of usable) {
    const role = isEnvoyPanel(info) ? 'solar_panel' : info.entry?.platform === 'enphase_envoy' ? ENVOY_ROLES[info.entry.translation_key ?? ''] : undefined;
    if (role && fitsSolar(info, role)) add(info, role, null);
  }
  // Calendars (iCloud, Google, ICS links, holidays): all of them; whether one shows is up to you.
  for (const info of usable) if (info.domain === 'calendar') add(info, 'calendar', null);
  // The shopping list: Home Assistant's own (the Shopping list integration), or a to-do list named so.
  for (const info of usable) if (isShoppingList(info)) add(info, 'shopping_list', null);

  // 1. Primary entities.
  for (const info of usable) {
    switch (info.domain) {
      case 'climate':
        add(info, 'thermostat', roomFor(rooms, info));
        break;
      case 'light':
        // Groups are listed but not suggested: the app derives room control from the lights themselves.
        if (!isHueGroup(info.state) && !isLightGroup(info.state)) add(info, 'light', roomFor(rooms, info));
        break;
      case 'media_player':
        if (info.entry?.platform === 'sonos') add(info, 'media_player', roomFor(rooms, info));
        break;
      case 'vacuum':
        add(info, 'vacuum', null);
        break;
      case 'scene':
        add(info, 'scene', roomFor(rooms, info, info.state?.attributes.group_name as string | undefined));
        break;
      case 'automation':
        // Rules made in Home Assistant: all of them, for the whole home.
        add(info, 'automation', null);
        break;
    }
  }

  // 2. Entities whose role depends on their device.
  for (const info of usable) {
    const onVacuum = !!info.device && vacuumDevices.has(info.device.id);
    const deviceClass = info.state?.attributes.device_class;
    if (info.domain === 'image') {
      if (onVacuum) add(info, 'map', null);
      continue;
    }
    const key = info.entry?.translation_key;
    if (info.domain === 'select') {
      if (onVacuum && key && VACUUM_SETTING_KEYS.has(key)) add(info, 'vacuum_setting', null);
      continue;
    }
    if (info.domain !== 'sensor' && info.domain !== 'binary_sensor') continue;
    if (deviceClass === 'battery' || suggestions.has(info.entityId)) continue;
    if (onVacuum) {
      const detail = key
        ? VACUUM_DETAIL_KEYS.has(key)
        : deviceClass === 'battery_charging' || VACUUM_DETAIL.test(info.entityId.split('.', 2)[1] ?? '');
      if (detail) add(info, 'vacuum_detail', null);
      continue;
    }
    if (info.domain !== 'sensor' || (deviceClass !== 'temperature' && deviceClass !== 'humidity')) continue;
    if (info.entry?.entity_category) continue;
    // A thermostat's own reading is already its climate entity's current_temperature;
    // only separate room sensors become room temperature/humidity.
    if (info.device && climateDevices.has(info.device.id)) continue;
    const room = roomFor(rooms, info);
    if (room) add(info, deviceClass, room);
  }

  // 3. Batteries, linked to a device that already has a suggested entity.
  const roomOfDevice = new Map<string, RoomId | null>();
  for (const s of suggestions.values()) if (s.deviceId && !roomOfDevice.has(s.deviceId)) roomOfDevice.set(s.deviceId, s.room);
  for (const info of usable) {
    if (info.domain !== 'sensor' || info.state?.attributes.device_class !== 'battery' || !info.device) continue;
    if (roomOfDevice.has(info.device.id)) add(info, 'battery', roomOfDevice.get(info.device.id) ?? null);
  }

  return suggestions;
}

function allowedRoles(info: EntityInfo): EntityRole[] {
  // A train is only ever an NS route, and solar panels need a power or energy sensor; other sensors needn't offer them.
  return ENTITY_ROLES.filter(
    (role) =>
      ROLE_DOMAINS[role].includes(info.domain) &&
      (role !== 'train' || info.entry?.platform === 'nederlandse_spoorwegen') &&
      (!SOLAR_ROLES.has(role) || fitsSolar(info, role)),
  );
}

function toDiscovered(info: EntityInfo, suggestion: MappedEntity | undefined): DiscoveredEntity {
  const attrs = info.state?.attributes ?? {};
  const optional = <K extends string>(key: K, value: unknown) =>
    typeof value === 'string' && value ? ({ [key]: value } as Record<K, string>) : {};
  return {
    entityId: info.entityId,
    domain: info.domain,
    name: info.name,
    state: info.state?.state ?? 'unavailable',
    ...optional('unit', attrs.unit_of_measurement),
    ...optional('deviceClass', attrs.device_class),
    ...optional('platform', info.entry?.platform),
    ...optional('areaName', info.areaName),
    ...optional('deviceId', info.device?.id),
    ...optional('deviceName', deviceName(info.device)),
    ...optional('manufacturer', info.device?.manufacturer),
    ...optional('model', info.device?.model),
    notes: notes(info),
    suggestedRole: suggestion?.role ?? null,
    suggestedRoom: suggestion?.room ?? null,
    allowedRoles: allowedRoles(info),
  };
}

export interface DiscoveryOutput {
  entities: DiscoveredEntity[];
  /** Suggested approvals, in display order. */
  suggested: MappedEntity[];
}

export function discover(input: DiscoveryInput): DiscoveryOutput {
  const infos = collectEntities(input);
  const suggestions = suggest(infos, areaRooms(input.registries.areas, input.registries.floors ?? [], input.rooms ?? [], input.floors ?? []));
  return {
    entities: infos.map((info) => toDiscovered(info, suggestions.get(info.entityId))),
    suggested: infos.flatMap((info) => suggestions.get(info.entityId) ?? []),
  };
}

/**
 * Pairs app rooms with HA areas (clean_area) and vacuum segments by name.
 * When the vacuum reports segments, rooms it does not know are left out.
 */
export function suggestVacuumRooms(
  method: BackendCapabilities['vacuumRooms'],
  areas: AreaEntry[],
  segments: VacuumSegment[],
  rooms: readonly RoomCandidate[] = [],
  floors: readonly FloorEntry[] = [],
  plan: readonly PlanFloorName[] = [],
): VacuumRoomTarget[] {
  if (method === 'none') return [];
  const targets: VacuumRoomTarget[] = [];
  const { roomOf } = areaRooms(areas, floors, rooms, plan);
  const segmentRoom = matchPlaces(rooms, segments.map((s) => ({ key: s.id, name: s.name })));
  for (const { id: room } of rooms) {
    const area = areas.find((a) => roomOf.get(a.area_id) === room);
    const segment = segments.find((s) => segmentRoom.get(s.id) === room);
    if (method === 'clean_area' && (!area || (segments.length > 0 && !segment))) continue;
    if (method === 'segments' && !segment) continue;
    targets.push({
      room,
      ...(area ? { areaId: area.area_id } : {}),
      ...(segment ? { segmentId: segment.id } : {}),
      name: segment?.name ?? area?.name ?? room,
    });
  }
  return targets;
}
