/**
 * Contract between the Thuis backend and the app.
 *
 * The browser never talks to Home Assistant directly. It receives only the
 * states of entities that are mapped (approved) in the settings screen, and it
 * sends high-level commands that the server validates against the mapping and
 * the entity's capabilities before calling a Home Assistant action.
 */

import type { HassEntity } from './entities';
import type { HomePlan, Point } from './plan';
import type { PresenceState } from './presence';
import type { RoomId } from './rooms';

// --- Mapping -------------------------------------------------------------------

export type EntityRole =
  /** climate.* radiator thermostat */
  | 'thermostat'
  /** room temperature sensor (separate from the thermostat's own reading) */
  | 'temperature'
  | 'humidity'
  /** battery level of a device; linked to that device via deviceId */
  | 'battery'
  | 'light'
  | 'media_player'
  | 'vacuum'
  /** extra vacuum sensors: status, error, cleaning area/time, dock state, … */
  | 'vacuum_detail'
  /** a vacuum setting Home Assistant offers as select.*: cleaning mode (vacuum/mop), mop intensity */
  | 'vacuum_setting'
  /** image.* entity with the vacuum's own map */
  | 'map'
  | 'scene'
  /** weather.* entity (e.g. Met.no): current conditions on the home screen and in the 3D sky. Read-only. */
  | 'weather'
  /**
   * A train route from Home Assistant's Nederlandse Spoorwegen integration: its
   * departure sensor (the next train, or the one at a set time) with delay,
   * platform and status as attributes. Read-only.
   */
  | 'train'
  /** calendar.* entity (iCloud via CalDAV, Google, an ICS link, holidays, …): events on the home screen. Read-only. */
  | 'calendar'
  /**
   * todo.* entity used as the shopping list (Home Assistant's own Shopping
   * list, or another to-do list): what has run out, on the home screen. Items
   * can be added, ticked off, put back and cleared.
   */
  | 'shopping_list'
  /**
   * automation.* entity: a rule that runs in Home Assistant (heating down at
   * night, warm office when working from home). Thuis shows what it does and
   * when it last ran, and can switch it on or off; the rule itself is made in
   * Home Assistant.
   */
  | 'automation'
  /** sensor.* with what the solar panels produce right now (W or kW). Read-only. */
  | 'solar_power'
  /**
   * sensor.* with everything the solar panels ever produced (Wh, kWh or MWh).
   * The production per day is worked out from it, because the "today" counter
   * of some inverters is wrong. Read-only.
   */
  | 'solar_energy'
  /**
   * sensor.* with what one panel (its micro-inverter) last reported (W). Only
   * shown per panel: the total comes from solar_power. Read-only.
   */
  | 'solar_panel';

export const ENTITY_ROLES: readonly EntityRole[] = [
  'thermostat',
  'temperature',
  'humidity',
  'battery',
  'light',
  'media_player',
  'vacuum',
  'vacuum_detail',
  'vacuum_setting',
  'map',
  'scene',
  'weather',
  'train',
  'calendar',
  'shopping_list',
  'automation',
  'solar_power',
  'solar_energy',
  'solar_panel',
];

/** Which HA domains each role accepts. */
export const ROLE_DOMAINS: Record<EntityRole, readonly string[]> = {
  thermostat: ['climate'],
  temperature: ['sensor'],
  humidity: ['sensor'],
  battery: ['sensor'],
  light: ['light'],
  media_player: ['media_player'],
  vacuum: ['vacuum'],
  vacuum_detail: ['sensor', 'binary_sensor'],
  vacuum_setting: ['select'],
  map: ['image'],
  scene: ['scene'],
  weather: ['weather'],
  train: ['sensor'],
  calendar: ['calendar'],
  shopping_list: ['todo'],
  automation: ['automation'],
  solar_power: ['sensor'],
  solar_energy: ['sensor'],
  solar_panel: ['sensor'],
};

/** What the solar panels produced on one local day, worked out from the recorded lifetime counter. */
export interface SolarDay {
  /** ISO timestamp of the local midnight the day starts at. */
  start: string;
  /** null = nothing was recorded that day. */
  kwh: number | null;
  /** Part of the day is missing (Thuis wasn't recording yet, or was off). */
  partial: boolean;
  /** Counted from this moment on, when the start of the day is missing (ISO). */
  from: string | null;
}

export interface SolarProduction {
  /** Oldest first; the last one is today, up to now. */
  days: SolarDay[];
}

export type EnergyPeriod = 'day' | 'week' | 'month' | 'year';

/** What flows are measured; electricity in kWh. */
export type EnergyFlow = 'gridIn' | 'gridOut' | 'solar' | 'batteryIn' | 'batteryOut' | 'home' | 'gas' | 'water';

/**
 * A period of Home Assistant's Energy dashboard: the meters chosen there,
 * per hour (day), day (week, month) or month (year), from Home Assistant's
 * own long-term statistics.
 */
export interface EnergyReport {
  /** false = the Energy dashboard isn't set up in Home Assistant (the rest is empty). */
  configured: boolean;
  step: 'hour' | 'day' | 'month';
  /** Step edges in Unix seconds, one more than there are values. */
  edges: number[];
  /** Per step; null = nothing recorded. Only the flows that have a meter. */
  flows: Partial<Record<EnergyFlow, Array<number | null>>>;
  /** Gas can be metered in m³ or in kWh; water is in m³. */
  gasUnit: 'm³' | 'kWh';
  /** Totals of the period; gridOut is what you got for it. Only what Home Assistant keeps costs of. */
  costs: Partial<Record<'gridIn' | 'gridOut' | 'gas' | 'water', number>>;
  /** Currency code set in Home Assistant, e.g. EUR. */
  currency: string | null;
  /** The individual devices of the dashboard, most used first (kWh). */
  devices: Array<{ name: string; kwh: number }>;
}

/** One item of a to-do list, as `todo/item/subscribe` reports it (due dates and descriptions are left out). */
export interface TodoItem {
  /** Home Assistant's id for the item; commands name items by it. */
  uid: string;
  summary: string;
  status: 'needs_action' | 'completed';
}

/** Longest item text the app may add. */
export const TODO_SUMMARY_MAX = 120;

/** One step of a weather forecast as Home Assistant reports it (`weather.get_forecasts`); missing values stay null. */
export interface ForecastStep {
  datetime: string;
  condition: string | null;
  temperature: number | null;
  /** Daily forecasts: the low. */
  templow: number | null;
  /** Over the step, in the entity's precipitation unit. */
  precipitation: number | null;
  /** Percent. */
  precipitationProbability: number | null;
  windSpeed: number | null;
  windBearing: number | null;
}

/** GET /api/weather/forecast: the mapped weather entity's daily and hourly forecast. */
export interface WeatherForecast {
  entityId: string;
  daily: ForecastStep[];
  hourly: ForecastStep[];
  temperatureUnit: string;
  precipitationUnit: string;
  windSpeedUnit: string | null;
  fetchedAt: string;
  /** Demo mode: made up, and labelled so in the app. */
  simulated: boolean;
}

/** GET /api/weather/radar/frames: Buienradar's radar frames (Web Mercator), 5 minutes apart. */
export interface RadarFrames {
  /** The area the frame images cover (Web Mercator, so linear in x and in Mercator y). */
  bounds: { north: number; south: number; west: number; east: number };
  /** The latest measured frame; later frames are Buienradar's forecast. */
  observedAt: string;
  frames: Array<{ id: string; time: string; forecast: boolean }>;
  fetchedAt: string;
}

/** GET /api/weather/rain: expected precipitation at home for the next two hours, in 5-minute steps (Buienradar). */
export interface RainForecast {
  /** Local Dutch time "HH:MM" and intensity in mm per hour. */
  steps: Array<{ time: string; mmPerHour: number }>;
  fetchedAt: string;
  simulated: boolean;
}

/** Time-in-state for one device over a period (history). */
export interface HistoryDuration {
  entityId: string;
  room: string | null;
  hours: number;
  /** How often it started (heating, switched on, started playing). */
  times: number;
}

export interface HistoryClimate {
  mean: number;
  min: number;
  max: number;
}

/** GET /api/history/summary?days=N */
export interface HistorySummary {
  from: string;
  to: string;
  days: number;
  rooms: Array<{ room: string; temperature: HistoryClimate | null; humidity: HistoryClimate | null }>;
  heating: HistoryDuration[];
  lights: HistoryDuration[];
  music: HistoryDuration[];
  vacuum: { runs: number; hours: number } | null;
  outdoor: HistoryClimate | null;
}

/** Time step of the insights: bars per bucket, lines per point. */
export type InsightStep = 'hour' | 'day' | 'week' | 'month';

/** What a recorded series is, for the insights (name and unit from Home Assistant, as it is now). */
export interface InsightSeriesInfo {
  entityId: string;
  field: string;
  role: EntityRole | null;
  room: RoomId | null;
  name: string | null;
  unit: string | null;
}

/** A number over time (temperature, humidity, target, battery, …), aligned with `points`. */
export interface InsightNumber extends InsightSeriesInfo {
  mean: Array<number | null>;
  min: Array<number | null>;
  max: Array<number | null>;
  /** Mean per hour of the day (local, 0–23) over the whole period. */
  byHour: Array<number | null>;
}

export type InsightActivityKind = 'heating' | 'light' | 'music' | 'cleaning';

/** Time a device spent doing something (radiator heating, lamp on, playing, cleaning), aligned with `buckets`. */
export interface InsightActivity extends InsightSeriesInfo {
  kind: InsightActivityKind;
  hours: number[];
  /** How often it started, per bucket. */
  starts: number[];
  totalHours: number;
  totalStarts: number;
  /** Hours unreachable ("unavailable") in the period. */
  offlineHours: number;
  /** Hours active per local weekday and hour: 7 × 24, Monday 00:00 first. */
  week: number[];
}

export interface InsightVacuumRun {
  start: string;
  minutes: number;
  /** Cleaned area in m², when the vacuum reports it. */
  area: number | null;
  /** State it ended in: docked, returning, error, … */
  ended: string | null;
}

/** GET /api/history/insights */
export interface HistoryInsights {
  from: string;
  to: string;
  timeZone: string;
  bucket: InsightStep;
  resolution: InsightStep;
  /** Bucket edges (unix seconds): bucket i is [buckets[i], buckets[i + 1]). */
  buckets: number[];
  /** Point edges for the numbers, the same way. */
  points: number[];
  numbers: InsightNumber[];
  activity: InsightActivity[];
  /** Hours of the period (so far) per local weekday and hour, to turn `week` into a share of the time. */
  weekHours: number[];
  scenes: Array<InsightSeriesInfo & { count: number; last: string | null }>;
  /** Hours per weather condition (sunny, cloudy, rainy, …). */
  conditions: Array<{ condition: string; hours: number }>;
  music: {
    artists: Array<{ name: string; tracks: number }>;
    titles: Array<{ title: string; artist: string | null; plays: number }>;
  };
  vacuum: { runs: InsightVacuumRun[]; errors: Array<{ at: string; value: string; entityId: string }> } | null;
  /** First moment anything was recorded. */
  since: string | null;
  /** Demo: the history is made up. */
  simulated: boolean;
}

/** Home Assistant's own backups, from its backup sensors (read by the server). */
export interface HaBackupStatus {
  /** The backup sensors exist (Home Assistant 2025.2+). */
  available: boolean;
  /** Automatic backups are scheduled. */
  scheduled: boolean;
  lastSuccessful: string | null;
  lastAttempted: string | null;
  next: string | null;
  state: string | null;
}

/** GET /api/history/status */
export interface HistoryStatus {
  enabled: boolean;
  /** Why not, when it isn't. */
  reason: string | null;
  sizeBytes: number;
  since: string | null;
  samples: number;
  events: number;
  series: number;
  lastFlush: string | null;
  backup: HaBackupStatus;
}

export interface MappedEntity {
  entityId: string;
  role: EntityRole;
  /** null = not tied to a room (whole home) */
  room: RoomId | null;
  /** Optional display name override (Dutch). */
  label?: string;
  /** HA device registry id. Used to group batteries with their device. */
  deviceId?: string;
  /**
   * Trains: only on these weekdays (ISO, 1 = Monday … 7 = Sunday), for routes
   * taken on fixed days. Absent = every day.
   */
  days?: number[];
  /** Calendars: the colour (hex) its events get; absent = by position. */
  color?: string;
  /** Calendars: true = left out of the home screen's agenda list (still in the big agenda). */
  hideOnHome?: boolean;
}

/**
 * How an app room is cleaned by the vacuum.
 * - areaId: Home Assistant area for `vacuum.clean_area` (HA 2026.3+). The
 *   vacuum's segment↔area mapping itself is configured in Home Assistant.
 * - segmentId: legacy Roborock route (`roborock.get_maps` +
 *   `vacuum.send_command app_segment_clean`).
 */
export interface VacuumRoomTarget {
  room: RoomId;
  areaId?: string;
  segmentId?: number;
  /** Name the vacuum/HA uses, for display in settings. */
  name?: string;
}

export interface Mapping {
  version: 1;
  entities: MappedEntity[];
  /** Room cleaning targets. Only used when the vacuum supports room cleaning. */
  vacuumRooms?: VacuumRoomTarget[];
  updatedAt: string;
}

export function emptyMapping(): Mapping {
  return { version: 1, entities: [], vacuumRooms: [], updatedAt: new Date(0).toISOString() };
}

export interface DeviceInfo {
  id: string;
  name: string;
  manufacturer?: string;
  model?: string;
}

// --- Backend status ----------------------------------------------------------

export type HaConnectionState =
  /** live mode without URL/token configured */
  | 'unconfigured'
  | 'connecting'
  | 'connected'
  /** Home Assistant rejected the token. No automatic retries (avoids IP bans). */
  | 'auth_failed'
  /** lost connection; retrying with backoff */
  | 'disconnected';

export interface BackendStatus {
  mode: 'demo' | 'live';
  ha: HaConnectionState;
  /** ISO timestamp of the last change of `ha` */
  since: string;
  message?: string;
  haVersion?: string;
  /** ISO timestamp of the next reconnection attempt */
  nextRetryAt?: string;
}

export interface BackendCapabilities {
  /**
   * Room cleaning route for the mapped vacuum:
   * 'clean_area' (vacuum.clean_area, HA 2026.3+, VacuumEntityFeature.CLEAN_AREA),
   * 'segments' (Roborock get_maps + send_command), or 'none'.
   */
  vacuumRooms: 'clean_area' | 'segments' | 'none';
  /** The integration offers a position service (not shown: needs map calibration). */
  vacuumPositionService: boolean;
  /** Sonos favorites via media browsing. */
  mediaFavorites: boolean;
  /** A speaker's queue can be read and changed (Sonos' get_queue, play_queue, remove_from_queue). */
  mediaQueue: boolean;
  /** Planned P1 smart-meter energy monitoring. */
  energy: 'unconfigured' | 'available';
}

/**
 * Home location from Home Assistant, rounded to about 1 km. Only used to work
 * out sunrise and sunset for the automatic light/dark theme.
 */
export interface SiteLocation {
  latitude: number;
  longitude: number;
}

export interface Snapshot {
  status: BackendStatus;
  mapping: Mapping;
  devices: Record<string, DeviceInfo>;
  /** States of mapped entities only. */
  states: Record<string, HassEntity>;
  /**
   * The integration's own name for the kind of each mapped entity (Home
   * Assistant's translation key, e.g. Roborock's 'vacuum_error' or
   * 'clean_percent'), when it has one. Unlike entity ids and names it doesn't
   * depend on Home Assistant's language.
   */
  entityKeys: Record<string, string>;
  capabilities: BackendCapabilities;
  /** The floor plan: floors, walls, openings and the rooms devices are mapped to. */
  plan: HomePlan;
  /** Null until Home Assistant has reported its location. */
  site: SiteLocation | null;
  /** Items of the mapped shopping lists, by entity id, once Home Assistant has sent them. */
  todo: Record<string, TodoItem[]>;
  serverTime: string;
  serverVersion: string;
}

// --- Commands ----------------------------------------------------------------

type One = [string];

/** Where play_media puts something in the queue: right after what plays now, or at the end. */
export type MediaEnqueue = 'next' | 'add';

/** Most tracks one play_tracks command may queue (Spotify's folders list up to 50). */
export const PLAY_TRACKS_MAX = 100;

export type MediaTransportAction =
  | 'media_player.media_play'
  | 'media_player.media_pause'
  | 'media_player.media_play_pause'
  | 'media_player.media_next_track'
  | 'media_player.media_previous_track'
  | 'media_player.media_stop';

export type VacuumSimpleAction =
  | 'vacuum.start'
  | 'vacuum.pause'
  | 'vacuum.stop'
  | 'vacuum.return_to_base'
  | 'vacuum.locate'
  | 'vacuum.clean_spot';

export type Command =
  | {
      action: 'light.turn_on';
      entityIds: string[];
      data?: {
        brightness_pct?: number;
        color_temp_kelvin?: number;
        hs_color?: [number, number];
        transition?: number;
      };
    }
  | { action: 'light.turn_off'; entityIds: string[]; data?: { transition?: number } }
  | { action: 'climate.set_temperature'; entityIds: One; data: { temperature: number } }
  | { action: 'climate.set_hvac_mode'; entityIds: One; data: { hvac_mode: string } }
  | { action: 'climate.set_preset_mode'; entityIds: One; data: { preset_mode: string } }
  | { action: MediaTransportAction; entityIds: One }
  | { action: 'media_player.volume_set'; entityIds: string[]; data: { volume_level: number } }
  | { action: 'media_player.volume_mute'; entityIds: One; data: { is_volume_muted: boolean } }
  | { action: 'media_player.shuffle_set'; entityIds: One; data: { shuffle: boolean } }
  | { action: 'media_player.repeat_set'; entityIds: One; data: { repeat: 'off' | 'all' | 'one' } }
  | { action: 'media_player.join'; entityIds: One; data: { group_members: string[] } }
  | { action: 'media_player.unjoin'; entityIds: One }
  | { action: 'media_player.select_source'; entityIds: One; data: { source: string } }
  | {
      action: 'media_player.play_favorite';
      entityIds: One;
      data: { media_content_id: string; media_content_type: string };
    }
  /**
   * Something from the music library (Spotify through Home Assistant) that the
   * server listed. It replaces the queue, or with `enqueue` goes into it: right
   * after what plays now ('next') or at the end ('add').
   */
  | {
      action: 'media_player.play_media';
      entityIds: One;
      data: { media_content_id: string; media_content_type: string; enqueue?: MediaEnqueue };
    }
  /**
   * Tracks the server listed, as one list (a folder such as Je topnummers,
   * which can't be played as a whole): the first plays at once and replaces
   * the queue, the others follow in this order.
   */
  | { action: 'media_player.play_tracks'; entityIds: One; data: { media_content_ids: string[] } }
  /**
   * The speaker's queue (Sonos): play from an item, or take it out. Only when
   * the item at that position is still the one the app was shown (`key`).
   */
  | { action: 'sonos.play_queue'; entityIds: One; data: { queue_position: number; key: string } }
  | { action: 'sonos.remove_from_queue'; entityIds: One; data: { queue_position: number; key: string } }
  | { action: VacuumSimpleAction; entityIds: One }
  | { action: 'vacuum.set_fan_speed'; entityIds: One; data: { fan_speed: string } }
  | { action: 'vacuum.clean_rooms'; entityIds: One; data: { rooms: RoomId[]; repeat?: number } }
  /** Only for vacuum settings (role vacuum_setting); the option must be one the entity offers. */
  | { action: 'select.select_option'; entityIds: One; data: { option: string } }
  | { action: 'scene.turn_on'; entityIds: One }
  /** Shopping list (role shopping_list). Items are named by uid, and must be on the list. */
  | { action: 'todo.add_item'; entityIds: One; data: { item: string } }
  | { action: 'todo.update_item'; entityIds: One; data: { item: string; status: TodoItem['status'] } }
  | { action: 'todo.remove_completed_items'; entityIds: One }
  /** Rules (role automation): on or off. */
  | { action: 'automation.turn_on'; entityIds: One }
  | { action: 'automation.turn_off'; entityIds: One };

export type CommandAction = Command['action'];

export type CommandErrorCode =
  | 'not_connected'
  | 'unknown_entity'
  | 'not_allowed'
  | 'unsupported'
  | 'invalid_params'
  | 'unavailable'
  | 'ha_error'
  | 'timeout'
  | 'rate_limited'
  | 'bad_request';

export interface CommandError {
  code: CommandErrorCode;
  message: string;
}

// --- Requests (read-only queries) ---------------------------------------------

export interface MediaFavorite {
  title: string;
  media_content_id: string;
  media_content_type: string;
  /** Proxied, token-free URL, if the favorite has artwork. */
  thumbnail?: string;
}

/** Where to open the music library: a folder the server listed before. */
export interface LibraryNode {
  type: string;
  id: string;
}

export interface LibraryItem {
  title: string;
  /** What it is, for the subtitle and the artwork placeholder. */
  kind: 'folder' | 'playlist' | 'album' | 'artist' | 'track' | 'podcast' | 'episode' | 'other';
  /** Plays on the speaker (media_player.play_media). */
  canPlay: boolean;
  /** Opens as a list (another media_library request with this node). */
  canOpen: boolean;
  node: LibraryNode;
  /** Who made it (artists, a playlist's owner), when known; search results have it. */
  subtitle?: string;
  /** Proxied, token-free URL. */
  thumbnail?: string;
}

/**
 * A page of the music library. The library is Spotify as Home Assistant's
 * Spotify integration offers it through the Sonos player; `linked` is false
 * while that integration isn't set up.
 */
export interface LibraryPage {
  linked: boolean;
  /** The root page only: Spotify can be searched (media_search), as Thuis has its own Spotify key. */
  canSearch?: boolean;
  title: string;
  items: LibraryItem[];
}

/** One item of a speaker's queue. */
export interface QueueItem {
  /** Place in the queue, from 0. */
  position: number;
  title: string;
  artist?: string;
  /** Proxied, token-free URL; only for tracks Thuis listed itself. */
  thumbnail?: string;
  /** Names the item in sonos.play_queue and remove_from_queue (not its content id). */
  key: string;
}

/** A speaker's queue (Sonos), as media_queue answers it. */
export interface MediaQueue {
  items: QueueItem[];
  /** Position of what plays now, when the speaker plays from its queue. */
  current: number | null;
  /** All items, also those not sent (a very long queue is cut off). */
  total: number;
}

export interface VacuumRoomOptions {
  method: 'clean_area' | 'segments' | 'none';
  /** Home Assistant areas (for clean_area). */
  areas: { id: string; name: string }[];
  /** Segments reported by the vacuum (for the legacy route, or for reference). */
  segments: { id: number; name: string }[];
}

/** A rule's own description and settings from Home Assistant (role automation). */
export interface AutomationInfo {
  /** As written in Home Assistant; empty when it has none. */
  description: string;
}

export type RequestBody =
  | { kind: 'media_favorites'; entityId: string }
  /** Without a node: the library's main folders (playlists, recently played, …). */
  | { kind: 'media_library'; entityId: string; node?: LibraryNode }
  /** Spotify's search; answers a LibraryPage of tracks, then albums, then playlists. */
  | { kind: 'media_search'; entityId: string; query: string }
  /** The speaker's queue (MediaQueue). */
  | { kind: 'media_queue'; entityId: string }
  | { kind: 'vacuum_rooms'; entityId: string }
  /** A rule's description (AutomationInfo). */
  | { kind: 'automation_info'; entityId: string };

// --- Robot overlay -------------------------------------------------------------

/**
 * Robot position in floor plan coordinates (metres, see plan.ts), on the
 * floor `floorId`. Live, it is read from the robot's own map as Home Assistant
 * draws it (updated about every 30 seconds while cleaning) and placed on the
 * plan with a calibration (VacuumMapCalibration). The demo makes it up
 * (simulated: true).
 */
export interface RobotPose {
  x: number;
  y: number;
  /** Radians, counter-clockwise from the plan's +x axis. */
  heading: number;
  /** The plan room it is in; null in a doorway or outside every outline. */
  room: RoomId | null;
  /** The plan floor it drives on (absent from servers before floor plans). */
  floorId?: string;
  /** Standing in its dock. */
  docked: boolean;
  /**
   * The way it drove since the previous pose (plan metres, oldest first, not
   * including this pose), when the map shows it; for moving the robot along its
   * real route between updates.
   */
  trail?: Point[];
  /** Where the dock stands and which way it faces (the robot's heading when docked), once known. */
  dock: { x: number; y: number; heading: number } | null;
  /** Demo: made up, and labelled so in the app. */
  simulated: boolean;
  updatedAt: string;
}

/**
 * How the robot's map image lies on the floor plan: image pixels are
 * turned into metres (y up), scaled, rotated counter-clockwise and moved.
 * Stored per home in `<dataDir>/<mode>/vacuum-map.json`.
 */
export interface VacuumMapCalibration {
  /** Size of the map image it was made for, [width, height] in pixels. */
  image: [number, number];
  /** Pixels per metre in the map image (Home Assistant draws Roborock maps at 80). */
  pxPerMetre: number;
  /** Degrees, counter-clockwise. */
  rotation: number;
  /** 1 = the robot's own measurements. */
  scale: number;
  /** Plan metres. */
  offset: Point;
  /** Found by matching the map to the plan, not set by hand. */
  auto: boolean;
  /** The floor of the plan the robot cleans; absent = the floor of its rooms, else the main floor. */
  floorId?: string;
  updatedAt: string;
}

/** Map image pixel → plan metres. */
export function mapToPlan(c: VacuumMapCalibration, [px, py]: Point): Point {
  const x = (px / c.pxPerMetre) * c.scale;
  const y = (-py / c.pxPerMetre) * c.scale;
  const a = (c.rotation * Math.PI) / 180;
  return [Math.cos(a) * x - Math.sin(a) * y + c.offset[0], Math.sin(a) * x + Math.cos(a) * y + c.offset[1]];
}

/** Plan metres → map image pixel (the inverse of mapToPlan). */
export function planToMap(c: VacuumMapCalibration, [X, Y]: Point): Point {
  const a = (c.rotation * Math.PI) / 180;
  const dx = X - c.offset[0];
  const dy = Y - c.offset[1];
  const x = Math.cos(a) * dx + Math.sin(a) * dy;
  const y = -Math.sin(a) * dx + Math.cos(a) * dy;
  return [(x / c.scale) * c.pxPerMetre, (-y / c.scale) * c.pxPerMetre];
}

/** GET /api/vacuum/map: the calibration and what the server currently sees on the robot's map. */
export interface VacuumMapStatus {
  /** The calibration in use (stored, or found automatically). */
  calibration: VacuumMapCalibration | null;
  /** What automatic matching finds for the current map, with how well it fits (0–1). */
  suggestion: (VacuumMapCalibration & { fit: number }) | null;
  /** The current map image: proxied URL and size. */
  image: { url: string; width: number; height: number } | null;
  /** Where the robot is drawn on the map image, in pixels. */
  robot: { x: number; y: number; heading: number } | null;
  /** Why there is no position (plain English; shown as is). */
  problem: string | null;
}

// --- Messages ----------------------------------------------------------------

export type ClientMessage =
  | { type: 'command'; id: string; command: Command }
  | { type: 'request'; id: string; request: RequestBody }
  | { type: 'ping'; t: number };

export type ServerMessage =
  | { type: 'snapshot'; snapshot: Snapshot }
  | { type: 'states'; changed: Record<string, HassEntity>; removed: string[] }
  | { type: 'status'; status: BackendStatus }
  | { type: 'command_result'; id: string; ok: true }
  | { type: 'command_result'; id: string; ok: false; error: CommandError }
  | { type: 'response'; id: string; ok: true; data: unknown }
  | { type: 'response'; id: string; ok: false; error: CommandError }
  | { type: 'robot_pose'; pose: RobotPose | null }
  /** A mapped shopping list changed (the whole list; null when Home Assistant can't give it). */
  | { type: 'todo_items'; entityId: string; items: TodoItem[] | null }
  /** The floor plan changed (saved in the plan editor). */
  | { type: 'plan'; plan: HomePlan }
  /** Who is home (the whole list), after connecting and after every change. */
  | { type: 'presence'; people: PresenceState[] }
  | { type: 'pong'; t: number }
  | { type: 'error'; error: CommandError };

// --- REST payloads -------------------------------------------------------------

export interface SessionInfo {
  authenticated: boolean;
  authRequired: boolean;
  mode: 'demo' | 'live';
  sessionId?: string;
  deviceName?: string;
  /** true when the request came through Home Assistant ingress */
  ingress?: boolean;
  /**
   * true when this device uses Thuis from outside the home network (through
   * Tailscale). Device commands work; setup and pairing other devices don't.
   */
  remote?: boolean;
}

export interface DiscoveredEntity {
  entityId: string;
  domain: string;
  name: string;
  state: string;
  unit?: string;
  deviceClass?: string;
  platform?: string;
  areaName?: string;
  deviceId?: string;
  deviceName?: string;
  manufacturer?: string;
  model?: string;
  /** e.g. 'Hue-groep', 'diagnostisch', 'uitgeschakeld' */
  notes: string[];
  suggestedRole: EntityRole | null;
  suggestedRoom: RoomId | null;
  /** Roles this entity may be given (domain-compatible). */
  allowedRoles: EntityRole[];
}

export interface DiscoveryResult {
  mode: 'demo' | 'live';
  generatedAt: string;
  haVersion?: string;
  entities: DiscoveredEntity[];
  suggestion: Mapping;
  capabilities: BackendCapabilities;
  /** Room-cleaning options for the mapped vacuum (empty when unsupported). */
  vacuumRooms: VacuumRoomOptions;
}

export interface DeviceSession {
  id: string;
  name: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
  /** Paired on the remote address (Tailscale) and only valid there. */
  remote: boolean;
}

/**
 * Remote access through Tailscale, which runs inside the Thuis app on the Pi.
 * - unavailable: switched off in the app configuration (or not running as the app)
 * - starting: Tailscale is starting or not reachable yet
 * - needs_login: Thuis must be added to a tailnet once (loginUrl)
 * - needs_https: HTTPS certificates are switched off for the tailnet
 * - running: reachable at url from devices in the tailnet
 * - error: something failed (message)
 */
export type RemoteState = 'unavailable' | 'starting' | 'needs_login' | 'needs_https' | 'running' | 'error';

/** One event of a mapped calendar, as Home Assistant's `calendar.get_events` returns it. */
export interface CalendarEvent {
  /** The calendar entity it belongs to. */
  calendar: string;
  /** ISO date-time, or a date (YYYY-MM-DD) for all-day events. */
  start: string;
  /** Exclusive end; for all-day events the day after the last one. */
  end: string;
  allDay: boolean;
  summary: string;
  location: string | null;
}

export interface CalendarInfo {
  entityId: string;
  /** The label from the mapping, else Home Assistant's name. */
  name: string;
  color: string | null;
}

export interface CalendarEvents {
  from: string;
  to: string;
  calendars: CalendarInfo[];
  events: CalendarEvent[];
  /** Calendars that could not be read just now (the others still are). */
  errors: Array<{ entityId: string; message: string }>;
  fetchedAt: string;
  simulated: boolean;
}

export interface RemoteStatus {
  state: RemoteState;
  /** https://<name>.<tailnet>.ts.net/ once running */
  url?: string;
  loginUrl?: string;
  /** The machine name in the tailnet, e.g. "thuis". */
  hostname?: string;
  /** ISO time the Thuis machine's Tailscale key expires (absent when expiry is switched off). */
  keyExpiry?: string;
  message?: string;
}
