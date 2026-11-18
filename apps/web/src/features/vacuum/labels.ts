import { t, type TKey } from '../../i18n';

/**
 * Text for what a Roborock reports. Home Assistant sends enum sensors and
 * selects as keys ('segment_cleaning', 'main_brush_jammed'); its own
 * translations live in its frontend, so the app has its own (in the
 * `vacuum` namespace). Short, so they fit on one line in the panel. The
 * tables map the robot's keys to text keys; `label()` translates.
 */

/** The vacuum entity's own state. */
export const VACUUM_STATE: Record<string, TKey> = {
  docked: 'vacuum.state.docked',
  cleaning: 'vacuum.state.cleaning',
  returning: 'vacuum.state.returning',
  paused: 'vacuum.state.paused',
  idle: 'vacuum.state.idle',
  error: 'vacuum.state.error',
  unavailable: 'vacuum.state.unavailable',
  unknown: 'common.unknown',
};

/** Roborock's detailed status sensor ('status'). */
export const ROBOROCK_STATUS: Record<string, TKey | null> = {
  unknown: null,
  starting: 'vacuum.status.starting',
  charger_disconnected: 'vacuum.status.chargerDisconnected',
  idle: 'vacuum.state.idle',
  remote_control_active: 'vacuum.status.remoteControl',
  cleaning: 'vacuum.state.cleaning',
  returning_home: 'vacuum.state.returning',
  manual_mode: 'vacuum.status.manualMode',
  charging: 'vacuum.status.charging',
  charging_problem: 'vacuum.status.chargingProblem',
  paused: 'vacuum.state.paused',
  spot_cleaning: 'vacuum.status.spotCleaning',
  error: 'vacuum.state.error',
  shutting_down: 'vacuum.status.shuttingDown',
  updating: 'vacuum.status.updating',
  docking: 'vacuum.status.docking',
  going_to_target: 'vacuum.status.goingToTarget',
  zoned_cleaning: 'vacuum.status.zonedCleaning',
  segment_cleaning: 'vacuum.status.segmentCleaning',
  emptying_the_bin: 'vacuum.status.emptyingBin',
  washing_the_mop: 'vacuum.status.washingMop',
  going_to_wash_the_mop: 'vacuum.status.goingToWashMop',
  back_to_dock_washing_duster: 'vacuum.status.goingToWashMop',
  in_call: 'vacuum.status.inCall',
  mapping: 'vacuum.status.mapping',
  egg_attack: 'vacuum.status.playing',
  patrol: 'vacuum.status.patrol',
  attaching_the_mop: 'vacuum.status.attachingMop',
  detaching_the_mop: 'vacuum.status.detachingMop',
  charging_complete: 'vacuum.status.chargingComplete',
  device_offline: 'vacuum.status.offline',
  locked: 'vacuum.status.locked',
  air_drying_stopping: 'vacuum.status.dryingStopping',
  robot_status_mopping: 'vacuum.status.mopping',
  clean_mop_cleaning: 'vacuum.status.vacAndMop',
  clean_mop_mopping: 'vacuum.status.mopping',
  segment_mopping: 'vacuum.status.moppingRooms',
  segment_clean_mop_cleaning: 'vacuum.status.vacAndMopRooms',
  segment_clean_mop_mopping: 'vacuum.status.moppingRooms',
  zoned_mopping: 'vacuum.status.moppingZone',
  zoned_clean_mop_cleaning: 'vacuum.status.vacAndMopZone',
  zoned_clean_mop_mopping: 'vacuum.status.moppingZone',
};

/** The robot's error sensor ('vacuum_error'). */
export const ROBOROCK_ERROR: Record<string, TKey | null> = {
  none: null,
  lidar_blocked: 'vacuum.error.lidarBlocked',
  bumper_stuck: 'vacuum.error.bumperStuck',
  wheels_suspended: 'vacuum.error.wheelsSuspended',
  cliff_sensor_error: 'vacuum.error.cliffSensor',
  main_brush_jammed: 'vacuum.error.mainBrushJammed',
  side_brush_jammed: 'vacuum.error.sideBrushJammed',
  wheels_jammed: 'vacuum.error.wheelsJammed',
  robot_trapped: 'vacuum.error.trapped',
  no_dustbin: 'vacuum.error.noDustbin',
  strainer_error: 'vacuum.error.strainer',
  compass_error: 'vacuum.error.compass',
  low_battery: 'vacuum.error.lowBattery',
  charging_error: 'vacuum.status.chargingProblem',
  battery_error: 'vacuum.error.battery',
  wall_sensor_dirty: 'vacuum.error.wallSensorDirty',
  robot_tilted: 'vacuum.error.tilted',
  side_brush_error: 'vacuum.error.sideBrush',
  fan_error: 'vacuum.error.fan',
  dock: 'vacuum.error.dock',
  optical_flow_sensor_dirt: 'vacuum.error.floorSensorDirty',
  vertical_bumper_pressed: 'vacuum.error.topPressed',
  dock_locator_error: 'vacuum.error.dockNotFound',
  return_to_dock_fail: 'vacuum.error.returnFailed',
  nogo_zone_detected: 'vacuum.error.noGoZone',
  visual_sensor: 'vacuum.error.cameraDirty',
  light_touch: 'vacuum.error.lightSensor',
  vibrarise_jammed: 'vacuum.error.mopSystemJammed',
  robot_on_carpet: 'vacuum.error.onCarpet',
  filter_blocked: 'vacuum.error.filterBlocked',
  invisible_wall_detected: 'vacuum.error.virtualWall',
  cannot_cross_carpet: 'vacuum.error.cannotCrossCarpet',
  internal_error: 'vacuum.error.internal',
  collect_dust_error_3: 'vacuum.error.dockCannotEmpty',
  collect_dust_error_4: 'vacuum.error.dockCannotEmpty',
  mopping_roller_1: 'vacuum.error.mopRollerJammed',
  mopping_roller_error_2: 'vacuum.error.mopRollerJammed',
  clear_water_box_hoare: 'vacuum.error.cleanTankEmptyOrLoose',
  dirty_water_box_hoare: 'vacuum.error.dirtyTankFullOrLoose',
  sink_strainer_hoare: 'vacuum.error.drainFilterFull',
  clear_water_box_exception: 'vacuum.error.cleanTank',
  clear_brush_exception: 'vacuum.error.dockBrushJammed',
  clear_brush_exception_2: 'vacuum.error.dockBrushJammed',
  filter_screen_exception: 'vacuum.error.filterScreen',
  up_water_exception: 'vacuum.error.refillFailed',
  drain_water_exception: 'vacuum.error.drainFailed',
  temperature_protection: 'vacuum.error.temperature',
  clean_carousel_exception: 'vacuum.error.washTrayJammed',
  clean_carousel_water_full: 'vacuum.error.washTrayFull',
  water_carriage_drop: 'vacuum.error.waterTankLoose',
  check_clean_carouse: 'vacuum.error.checkWashTray',
  audio_error: 'vacuum.error.audio',
};

/** The dock's error sensor ('dock_error'). */
export const DOCK_ERROR: Record<string, TKey | null> = {
  ok: null,
  no_dustbin_or_filter: 'vacuum.dockError.noBagOrFilter',
  auto_empty_dock_fan_error: 'vacuum.dockError.fan',
  duct_blockage: 'vacuum.dockError.ductBlocked',
  auto_empty_dock_voltage_error: 'vacuum.dockError.voltage',
  water_empty: 'vacuum.dockError.waterEmpty',
  waste_water_tank_full: 'vacuum.dockError.wasteTankFull',
  maintenance_brush_jammed: 'vacuum.dockError.brushJammed',
  dirty_tank_latch_open: 'vacuum.dockError.tankNotLocked',
  no_dustbin: 'vacuum.dockError.noBag',
  cleaning_tank_full_or_blocked: 'vacuum.dockError.washTrayFull',
};

export const FAN_SPEED: Record<string, TKey> = {
  off: 'common.off',
  quiet: 'vacuum.fan.quiet',
  silent: 'vacuum.fan.quiet',
  gentle: 'vacuum.fan.gentle',
  balanced: 'vacuum.fan.normal',
  standard: 'vacuum.fan.normal',
  medium: 'vacuum.fan.normal',
  turbo: 'vacuum.fan.turbo',
  strong: 'vacuum.fan.strong',
  max: 'vacuum.fan.max',
  max_plus: 'vacuum.fan.maxPlus',
  custom: 'vacuum.setting.perRoom',
  smart_mode: 'vacuum.setting.smart',
};

/** Suction levels in order, as the level picker shows them. Others (off, smart, per room) are set in the Roborock app. */
export const FAN_LEVELS = ['quiet', 'silent', 'gentle', 'balanced', 'standard', 'medium', 'turbo', 'strong', 'max', 'max_plus'];

export const CLEANING_MODE: Record<string, TKey> = {
  vacuum: 'vacuum.mode.vacuum',
  vac_and_mop: 'vacuum.mode.vacAndMop',
  mop: 'vacuum.mode.mop',
  vac_then_mop: 'vacuum.mode.vacThenMop',
  custom: 'vacuum.setting.perRoom',
  smart_mode: 'vacuum.setting.smart',
};

/** Short, for the mode tiles. */
export const CLEANING_MODE_SHORT: Record<string, TKey> = {
  vacuum: 'vacuum.mode.vacuum',
  vac_and_mop: 'vacuum.mode.vacAndMopShort',
  mop: 'vacuum.mode.mop',
  vac_then_mop: 'vacuum.mode.vacThenMopShort',
  custom: 'vacuum.setting.perRoom',
  smart_mode: 'vacuum.setting.smart',
};

export const MOP_INTENSITY: Record<string, TKey> = {
  off: 'common.off',
  low: 'vacuum.water.low',
  mild: 'vacuum.water.low',
  medium: 'vacuum.water.medium',
  moderate: 'vacuum.water.medium',
  standard: 'vacuum.water.medium',
  high: 'vacuum.water.high',
  intense: 'vacuum.water.high',
  extreme: 'vacuum.water.extreme',
  custom_water_flow: 'vacuum.water.custom',
  custom: 'vacuum.setting.perRoom',
  smart_mode: 'vacuum.setting.smart',
};

export const MOP_LEVELS = ['low', 'mild', 'medium', 'moderate', 'standard', 'high', 'intense', 'extreme'];

export const MOP_MODE: Record<string, TKey> = {
  standard: 'vacuum.mopMode.standard',
  fast: 'vacuum.mopMode.fast',
  deep: 'vacuum.mopMode.deep',
  deep_plus: 'vacuum.mopMode.deepPlus',
  custom: 'vacuum.setting.perRoom',
  smart_mode: 'vacuum.setting.smart',
};

export const MOP_MODE_LEVELS = ['fast', 'standard', 'deep', 'deep_plus'];

/** Parts that wear: Roborock's replacement intervals (hours of cleaning). */
export const CONSUMABLES: Record<string, { label: TKey; life: number | null; action: 'replace' | 'clean' }> = {
  main_brush_time_left: { label: 'vacuum.part.mainBrush', life: 300, action: 'replace' },
  side_brush_time_left: { label: 'vacuum.part.sideBrush', life: 200, action: 'replace' },
  filter_time_left: { label: 'vacuum.part.filter', life: 150, action: 'replace' },
  sensor_time_left: { label: 'vacuum.part.sensors', life: 30, action: 'clean' },
  strainer_time_left: { label: 'vacuum.part.dockStrainer', life: null, action: 'clean' },
  cleaning_brush_time_left: { label: 'vacuum.part.dockBrush', life: null, action: 'replace' },
};

/** Dock and water parts: binary sensors, and what on/off means. */
export const PARTS: Record<string, { label: TKey; problemWhen: 'on' | 'off'; ok: TKey; problem: TKey }> = {
  clean_box_empty: { label: 'vacuum.part.cleanTank', problemWhen: 'on', ok: 'vacuum.part.filled', problem: 'vacuum.part.empty' },
  dirty_box_full: { label: 'vacuum.part.dirtyTank', problemWhen: 'on', ok: 'vacuum.part.ok', problem: 'vacuum.part.full' },
  water_shortage: { label: 'vacuum.part.robotWater', problemWhen: 'on', ok: 'vacuum.part.ok', problem: 'vacuum.part.short' },
  water_box_attached: { label: 'vacuum.part.waterTank', problemWhen: 'off', ok: 'vacuum.part.inPlace', problem: 'vacuum.part.notInPlace' },
  mop_attached: { label: 'vacuum.part.mop', problemWhen: 'off', ok: 'vacuum.part.attached', problem: 'vacuum.part.notAttached' },
};

/** 'charging_complete' → 'Charging complete', for values the app doesn't know yet. */
export function humanize(key: string): string {
  const text = key.replace(/_/g, ' ').trim();
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** The text for a reported key in the current language; unknown keys made readable, known non-values null. */
export function label(table: Record<string, TKey | null>, key: string | null | undefined): string | null {
  if (!key) return null;
  if (!(key in table)) return humanize(key);
  const textKey = table[key];
  return textKey ? t(textKey) : null;
}
