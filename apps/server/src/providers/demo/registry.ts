/**
 * Simulated Home Assistant registry for the demo: a family house with the
 * usual devices (Zigbee radiator thermostats and room sensors, Hue, Sonos, a
 * Roborock), with English names. Areas are named after the demo plan's
 * rooms, so discovery suggests the right room for every device.
 */
import type { AreaEntry, DeviceRegistryEntry, EntityRegistryEntry, ServiceCatalog } from '../types';
import { DEMO_RULES } from './automations';
import { DEMO_CALENDARS } from './calendar';
import { CLIMATE_ROOMS } from './climate';
import { DEMO_LIGHTS, HUE_GROUP, HUE_SCENES } from './lights';
import { DEMO_SPEAKERS, DEMO_TV } from './media';
import { DEMO_PANELS, SOLAR_DEVICE_ID, SOLAR_ENERGY_ID, SOLAR_POWER_ID } from './solar';
import { TODO_ENTITY_ID } from './todo';
import { DEMO_TRAIN_ROUTES } from './trains';
import { WEATHER_ENTITY_ID } from './weather';

export const DEMO_HA_VERSION = '2026.10.0 (demo)';

export const DEMO_AREAS: AreaEntry[] = [
  { area_id: 'living_room', name: 'Living room' },
  { area_id: 'kitchen', name: 'Kitchen' },
  { area_id: 'hall', name: 'Hall' },
  { area_id: 'toilet', name: 'Toilet' },
  { area_id: 'garden', name: 'Garden' },
  { area_id: 'landing', name: 'Landing' },
  { area_id: 'bathroom', name: 'Bathroom' },
  { area_id: 'office', name: 'Office' },
  { area_id: 'bedroom', name: 'Bedroom' },
  { area_id: 'kids_room', name: 'Kids room' },
];

const device = (
  id: string,
  name: string,
  manufacturer: string,
  model: string,
  area_id: string | null,
): DeviceRegistryEntry => ({ id, name, name_by_user: null, manufacturer, model, area_id });

const SIGNIFY = 'Signify Netherlands B.V.';

export const DEMO_DEVICES: DeviceRegistryEntry[] = [
  ...CLIMATE_ROOMS.flatMap((r) => [
    ...(r.thermostat ? [device(`demo_trv_${r.area}`, `${r.label} radiator`, 'SONOFF', 'TRVZB', r.area)] : []),
    ...(r.sensor ? [device(`demo_snzb_${r.area}`, `${r.label} sensor`, 'SONOFF', 'SNZB-02P', r.area)] : []),
  ]),
  device('demo_hue_bridge', 'Hue Bridge', SIGNIFY, 'BSB002', null),
  ...DEMO_LIGHTS.map((l) => device(l.deviceId, l.name, SIGNIFY, l.model, l.area)),
  ...DEMO_SPEAKERS.map((s) => device(`demo_sonos_${s.area}`, s.name, 'Sonos', s.model, s.area)),
  device('demo_chromecast', DEMO_TV.name, 'Google Inc.', 'Chromecast with Google TV', 'bedroom'),
  device('demo_roborock', 'Roborock QV 35A', 'Roborock', 'QV 35A', 'living_room'),
  { ...device('demo_roborock_dock', 'Roborock QV 35A Dock', 'Roborock', 'QV 35A dock', 'living_room'), via_device_id: 'demo_roborock' },
  device(SOLAR_DEVICE_ID, 'Envoy', 'Enphase', 'Envoy', null),
  ...DEMO_PANELS.map((p) => ({ ...device(p.deviceId, p.name, 'Enphase', 'Inverter', null), via_device_id: SOLAR_DEVICE_ID })),
  // One "service" device per route, as the NS integration makes them.
  ...DEMO_TRAIN_ROUTES.map((r) => device(r.deviceId, r.name, 'Nederlandse Spoorwegen', 'Route', null)),
];

const entity = (
  entity_id: string,
  device_id: string | null,
  platform: string,
  extra: Partial<EntityRegistryEntry> = {},
): EntityRegistryEntry => ({
  entity_id,
  device_id,
  area_id: null,
  platform,
  disabled_by: null,
  hidden_by: null,
  entity_category: null,
  name: null,
  original_name: null,
  ...extra,
});

/** The robot's sensors as the Roborock integration names them (English Home Assistant), with their translation keys. */
const ROBOT_DIAGNOSTICS = [
  ['sensor.roborock_qv_35a_status', 'Status', 'status'],
  ['sensor.roborock_qv_35a_vacuum_error', 'Vacuum error', 'vacuum_error'],
  ['sensor.roborock_qv_35a_cleaning_area', 'Cleaning area', 'cleaning_area'],
  ['sensor.roborock_qv_35a_cleaning_time', 'Cleaning time', 'cleaning_time'],
  ['sensor.roborock_qv_35a_cleaning_progress', 'Cleaning progress', 'clean_percent'],
  ['sensor.roborock_qv_35a_current_room', 'Current room', 'current_room'],
  ['sensor.roborock_qv_35a_main_brush_time_left', 'Main brush time left', 'main_brush_time_left'],
  ['sensor.roborock_qv_35a_side_brush_time_left', 'Side brush time left', 'side_brush_time_left'],
  ['sensor.roborock_qv_35a_filter_time_left', 'Filter time left', 'filter_time_left'],
  ['sensor.roborock_qv_35a_sensor_time_left', 'Sensor time left', 'sensor_time_left'],
  ['sensor.roborock_qv_35a_total_cleaning_count', 'Total cleaning count', 'total_cleaning_count'],
  ['sensor.roborock_qv_35a_total_cleaning_time', 'Total cleaning time', 'total_cleaning_time'],
  ['sensor.roborock_qv_35a_total_cleaning_area', 'Total cleaning area', 'total_cleaning_area'],
  ['sensor.roborock_qv_35a_last_clean_start', 'Last clean begin', 'last_clean_start'],
  ['sensor.roborock_qv_35a_last_clean_end', 'Last clean end', 'last_clean_end'],
  ['binary_sensor.roborock_qv_35a_water_shortage', 'Water shortage', 'water_shortage'],
  ['binary_sensor.roborock_qv_35a_mop_attached', 'Mop attached', 'mop_attached'],
] as const;

const DOCK_DIAGNOSTICS = [
  ['sensor.roborock_qv_35a_dock_error', 'Dock error', 'dock_error'],
  ['binary_sensor.roborock_qv_35a_dock_clean_water_box_empty', 'Clean water box empty', 'clean_box_empty'],
  ['binary_sensor.roborock_qv_35a_dock_dirty_water_box_full', 'Dirty water box full', 'dirty_box_full'],
] as const;

export const DEMO_ENTITY_REGISTRY: EntityRegistryEntry[] = [
  ...CLIMATE_ROOMS.flatMap((r) => [
    ...(r.thermostat
      ? [
          entity(r.thermostat.entityId, `demo_trv_${r.area}`, 'zha'),
          entity(`${r.thermostat.entityId.replace('climate.', 'sensor.')}_battery`, `demo_trv_${r.area}`, 'zha', { original_name: 'Battery' }),
        ]
      : []),
    ...(r.sensor
      ? [
          entity(`${r.sensor}_temperature`, `demo_snzb_${r.area}`, 'zha', { original_name: 'Temperature' }),
          entity(`${r.sensor}_humidity`, `demo_snzb_${r.area}`, 'zha', { original_name: 'Humidity' }),
          entity(`${r.sensor}_battery`, `demo_snzb_${r.area}`, 'zha', { original_name: 'Battery' }),
        ]
      : []),
  ]),
  ...DEMO_LIGHTS.map((l) => entity(l.entityId, l.deviceId, 'hue')),
  entity(HUE_GROUP.entityId, 'demo_hue_bridge', 'hue', { area_id: 'living_room' }),
  ...HUE_SCENES.map((s) => entity(s.entityId, 'demo_hue_bridge', 'hue')),
  ...DEMO_SPEAKERS.map((s) => entity(s.entityId, `demo_sonos_${s.area}`, 'sonos')),
  entity(DEMO_TV.entityId, 'demo_chromecast', 'cast'),
  entity('vacuum.roborock_qv_35a', 'demo_roborock', 'roborock', { translation_key: 'roborock' }),
  entity('sensor.roborock_qv_35a_battery', 'demo_roborock', 'roborock', { original_name: 'Battery', entity_category: 'diagnostic' }),
  ...ROBOT_DIAGNOSTICS.map(([id, name, key]) =>
    entity(id, 'demo_roborock', 'roborock', { original_name: name, translation_key: key, entity_category: 'diagnostic' }),
  ),
  ...DOCK_DIAGNOSTICS.map(([id, name, key]) =>
    entity(id, 'demo_roborock_dock', 'roborock', { original_name: name, translation_key: key, entity_category: 'diagnostic' }),
  ),
  entity('binary_sensor.roborock_qv_35a_charging', 'demo_roborock', 'roborock', { original_name: 'Charging', entity_category: 'diagnostic' }),
  entity('select.roborock_qv_35a_cleaning_mode', 'demo_roborock', 'roborock', { original_name: 'Cleaning mode', translation_key: 'cleaning_mode', entity_category: 'config' }),
  entity('select.roborock_qv_35a_mop_intensity', 'demo_roborock', 'roborock', { original_name: 'Mop intensity', translation_key: 'mop_intensity', entity_category: 'config' }),
  entity('image.roborock_qv_35a_map', 'demo_roborock', 'roborock', { original_name: 'Map', entity_category: 'diagnostic' }),
  entity(WEATHER_ENTITY_ID, null, 'met'),
  ...DEMO_TRAIN_ROUTES.map((r) =>
    entity(r.entityId, r.deviceId, 'nederlandse_spoorwegen', { original_name: 'Departure', translation_key: 'departure' }),
  ),
  entity(SOLAR_POWER_ID, SOLAR_DEVICE_ID, 'enphase_envoy', { original_name: 'Current power production', translation_key: 'current_power_production' }),
  entity(SOLAR_ENERGY_ID, SOLAR_DEVICE_ID, 'enphase_envoy', { original_name: 'Lifetime energy production', translation_key: 'lifetime_production' }),
  ...DEMO_PANELS.map((p) => entity(p.entityId, p.deviceId, 'enphase_envoy')),
  ...DEMO_CALENDARS.map((c) => entity(c.entityId, null, c.platform)),
  entity(TODO_ENTITY_ID, null, 'shopping_list'),
  ...DEMO_RULES.map((r) => entity(r.entityId, null, 'automation')),
];

const services = (...names: string[]) => Object.fromEntries(names.map((n) => [n, {}]));

export const DEMO_SERVICES: ServiceCatalog = {
  weather: services('get_forecasts'),
  calendar: services('get_events'),
  todo: services('add_item', 'update_item', 'remove_item', 'remove_completed_items', 'get_items'),
  homeassistant: services('update_entity'),
  automation: services('turn_on', 'turn_off', 'trigger', 'toggle'),
  light: services('turn_on', 'turn_off', 'toggle'),
  climate: services('set_temperature', 'set_hvac_mode', 'set_preset_mode', 'turn_on', 'turn_off'),
  media_player: services(
    'media_play',
    'media_pause',
    'media_play_pause',
    'media_next_track',
    'media_previous_track',
    'media_stop',
    'volume_set',
    'volume_mute',
    'shuffle_set',
    'repeat_set',
    'join',
    'unjoin',
    'select_source',
    'play_media',
  ),
  vacuum: services(
    'start',
    'pause',
    'stop',
    'return_to_base',
    'locate',
    'clean_spot',
    'set_fan_speed',
    'send_command',
    'clean_area',
  ),
  scene: services('turn_on'),
  roborock: services('get_maps', 'get_vacuum_current_position'),
  sonos: services('get_queue', 'play_queue', 'remove_from_queue'),
  select: services('select_option'),
};
