/**
 * Home Assistant entity shapes and capability helpers.
 *
 * Capabilities are derived from what the entity actually reports
 * (supported_features, supported_color_modes, hvac_modes, …). The UI only
 * shows controls the entity supports, and the server rejects anything else.
 */

export interface HassEntity {
  entity_id: string;
  state: string;
  attributes: Record<string, unknown>;
  /** ISO timestamp */
  last_changed: string;
  /** ISO timestamp */
  last_updated: string;
}

export type EntityDomain =
  | 'light'
  | 'climate'
  | 'sensor'
  | 'binary_sensor'
  | 'media_player'
  | 'vacuum'
  | 'scene'
  | 'image'
  | 'switch'
  | 'select'
  | 'number'
  | 'button';

export function domainOf(entityId: string): string {
  return entityId.split('.', 1)[0] ?? '';
}

/** 'unavailable' = HA can't reach the device. 'unknown' = reachable, no value yet. */
export function isUnavailable(entity: HassEntity | undefined): boolean {
  return !entity || entity.state === 'unavailable';
}

export function hasValue(entity: HassEntity | undefined): entity is HassEntity {
  return !!entity && entity.state !== 'unavailable' && entity.state !== 'unknown';
}

export function numericState(entity: HassEntity | undefined): number | null {
  if (!hasValue(entity)) return null;
  const n = Number(entity.state);
  return Number.isFinite(n) ? n : null;
}

const WATTS: Record<string, number> = { W: 1, kW: 1000, MW: 1_000_000 };
const KWH: Record<string, number> = { Wh: 0.001, kWh: 1, MWh: 1000, GWh: 1_000_000 };

function inUnit(entity: HassEntity | undefined, factors: Record<string, number>): number | null {
  const n = numericState(entity);
  const factor = factors[String(entity?.attributes.unit_of_measurement)];
  return n === null || factor === undefined ? null : n * factor;
}

/** A power sensor's reading in watts, whichever unit Home Assistant shows it in; null without a power unit. */
export const powerWatts = (entity: HassEntity | undefined) => inUnit(entity, WATTS);

/** An energy sensor's reading in kWh, whichever unit Home Assistant shows it in; null without an energy unit. */
export const energyKwh = (entity: HassEntity | undefined) => inUnit(entity, KWH);

export function attr<T = unknown>(entity: HassEntity | undefined, key: string): T | undefined {
  return entity?.attributes[key] as T | undefined;
}

export function friendlyName(entity: HassEntity | undefined, fallback = ''): string {
  return (attr<string>(entity, 'friendly_name') ?? fallback) || entity?.entity_id || fallback;
}

export function supports(entity: HassEntity | undefined, flag: number): boolean {
  const features = Number(attr(entity, 'supported_features') ?? 0);
  return (features & flag) === flag;
}

// --- Feature flags (mirror homeassistant.components.*.const) -----------------

export const LightFeature = { EFFECT: 4, FLASH: 8, TRANSITION: 32 } as const;

export const ClimateFeature = {
  TARGET_TEMPERATURE: 1,
  TARGET_TEMPERATURE_RANGE: 2,
  TARGET_HUMIDITY: 4,
  FAN_MODE: 8,
  PRESET_MODE: 16,
  SWING_MODE: 32,
  TURN_OFF: 128,
  TURN_ON: 256,
} as const;

export const MediaFeature = {
  PAUSE: 1,
  SEEK: 2,
  VOLUME_SET: 4,
  VOLUME_MUTE: 8,
  PREVIOUS_TRACK: 16,
  NEXT_TRACK: 32,
  TURN_ON: 128,
  TURN_OFF: 256,
  PLAY_MEDIA: 512,
  VOLUME_STEP: 1024,
  SELECT_SOURCE: 2048,
  STOP: 4096,
  CLEAR_PLAYLIST: 8192,
  PLAY: 16384,
  SHUFFLE_SET: 32768,
  SELECT_SOUND_MODE: 65536,
  BROWSE_MEDIA: 131072,
  REPEAT_SET: 262144,
  GROUPING: 524288,
  MEDIA_ANNOUNCE: 1048576,
  /** play_media can add to the queue instead of replacing it (enqueue: next / add). */
  MEDIA_ENQUEUE: 2097152,
  SEARCH_MEDIA: 4194304,
} as const;

export const VacuumFeature = {
  PAUSE: 4,
  STOP: 8,
  RETURN_HOME: 16,
  FAN_SPEED: 32,
  BATTERY: 64,
  SEND_COMMAND: 256,
  LOCATE: 512,
  CLEAN_SPOT: 1024,
  MAP: 2048,
  STATE: 4096,
  START: 8192,
  /** HA 2026.3+: vacuum.clean_area with Home Assistant area ids. */
  CLEAN_AREA: 16384,
} as const;

// --- Lights ------------------------------------------------------------------

export interface LightCaps {
  brightness: boolean;
  colorTemp: boolean;
  color: boolean;
  minKelvin: number;
  maxKelvin: number;
  transition: boolean;
}

const COLOR_MODES = new Set(['hs', 'xy', 'rgb', 'rgbw', 'rgbww']);

export function lightCaps(entity: HassEntity | undefined): LightCaps {
  const modes = (attr<string[]>(entity, 'supported_color_modes') ?? []).filter(Boolean);
  return {
    brightness: modes.some((m) => m !== 'onoff'),
    colorTemp: modes.includes('color_temp'),
    color: modes.some((m) => COLOR_MODES.has(m)),
    minKelvin: Number(attr(entity, 'min_color_temp_kelvin') ?? 2000),
    maxKelvin: Number(attr(entity, 'max_color_temp_kelvin') ?? 6500),
    transition: supports(entity, LightFeature.TRANSITION),
  };
}

/** HA brightness is 0–255; the UI works in percent. */
export function brightnessPct(entity: HassEntity | undefined): number {
  if (!entity || entity.state !== 'on') return 0;
  const b = Number(attr(entity, 'brightness') ?? 255);
  return Math.max(1, Math.round((b / 255) * 100));
}

// --- Climate -----------------------------------------------------------------

export interface ClimateCaps {
  targetTemperature: boolean;
  minTemp: number;
  maxTemp: number;
  step: number;
  hvacModes: string[];
  presetModes: string[];
  reportsAction: boolean;
}

export function climateCaps(entity: HassEntity | undefined): ClimateCaps {
  const step = Number(attr(entity, 'target_temp_step') ?? 0.5);
  return {
    targetTemperature:
      supports(entity, ClimateFeature.TARGET_TEMPERATURE) || typeof attr(entity, 'temperature') === 'number',
    minTemp: Number(attr(entity, 'min_temp') ?? 5),
    maxTemp: Number(attr(entity, 'max_temp') ?? 30),
    step: step > 0 ? step : 0.5,
    hvacModes: attr<string[]>(entity, 'hvac_modes') ?? [],
    presetModes: supports(entity, ClimateFeature.PRESET_MODE) ? (attr<string[]>(entity, 'preset_modes') ?? []) : [],
    reportsAction: attr(entity, 'hvac_action') !== undefined,
  };
}

// --- Media players -----------------------------------------------------------

export interface MediaCaps {
  play: boolean;
  pause: boolean;
  stop: boolean;
  next: boolean;
  previous: boolean;
  volumeSet: boolean;
  volumeMute: boolean;
  shuffle: boolean;
  repeat: boolean;
  grouping: boolean;
  browse: boolean;
  playMedia: boolean;
  selectSource: boolean;
  seek: boolean;
  /** Adds to its queue (play next, add to the end); Sonos does. */
  enqueue: boolean;
}

export function mediaCaps(entity: HassEntity | undefined): MediaCaps {
  const s = (f: number) => supports(entity, f);
  return {
    play: s(MediaFeature.PLAY),
    pause: s(MediaFeature.PAUSE),
    stop: s(MediaFeature.STOP),
    next: s(MediaFeature.NEXT_TRACK),
    previous: s(MediaFeature.PREVIOUS_TRACK),
    volumeSet: s(MediaFeature.VOLUME_SET),
    volumeMute: s(MediaFeature.VOLUME_MUTE),
    shuffle: s(MediaFeature.SHUFFLE_SET),
    repeat: s(MediaFeature.REPEAT_SET),
    grouping: s(MediaFeature.GROUPING),
    browse: s(MediaFeature.BROWSE_MEDIA),
    playMedia: s(MediaFeature.PLAY_MEDIA),
    selectSource: s(MediaFeature.SELECT_SOURCE),
    seek: s(MediaFeature.SEEK),
    enqueue: s(MediaFeature.MEDIA_ENQUEUE),
  };
}

// --- Vacuum ------------------------------------------------------------------

export interface VacuumCaps {
  start: boolean;
  pause: boolean;
  stop: boolean;
  returnHome: boolean;
  fanSpeed: boolean;
  fanSpeeds: string[];
  locate: boolean;
  cleanSpot: boolean;
  sendCommand: boolean;
  cleanArea: boolean;
}

export function vacuumCaps(entity: HassEntity | undefined): VacuumCaps {
  const s = (f: number) => supports(entity, f);
  return {
    start: s(VacuumFeature.START),
    pause: s(VacuumFeature.PAUSE),
    stop: s(VacuumFeature.STOP),
    returnHome: s(VacuumFeature.RETURN_HOME),
    fanSpeed: s(VacuumFeature.FAN_SPEED),
    fanSpeeds: s(VacuumFeature.FAN_SPEED) ? (attr<string[]>(entity, 'fan_speed_list') ?? []) : [],
    locate: s(VacuumFeature.LOCATE),
    cleanSpot: s(VacuumFeature.CLEAN_SPOT),
    sendCommand: s(VacuumFeature.SEND_COMMAND),
    cleanArea: s(VacuumFeature.CLEAN_AREA),
  };
}

// --- To-do lists -------------------------------------------------------------

export const TodoFeature = {
  CREATE_TODO_ITEM: 1,
  DELETE_TODO_ITEM: 2,
  UPDATE_TODO_ITEM: 4,
  MOVE_TODO_ITEM: 8,
} as const;

export interface TodoCaps {
  add: boolean;
  /** Tick off and put back. */
  update: boolean;
  remove: boolean;
}

export function todoCaps(entity: HassEntity | undefined): TodoCaps {
  const s = (f: number) => supports(entity, f);
  return { add: s(TodoFeature.CREATE_TODO_ITEM), update: s(TodoFeature.UPDATE_TODO_ITEM), remove: s(TodoFeature.DELETE_TODO_ITEM) };
}
