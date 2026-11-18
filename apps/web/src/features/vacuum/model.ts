import { attr, numericState, planRooms, vacuumCaps, type HassEntity, type MappedEntity, type RoomId, type VacuumSimpleAction } from '@thuis/shared';
import { useMemo } from 'react';
import { currentLocale, t, useLang } from '../../i18n';
import { runCommand } from '../../state/commands';
import { displayName, roomName, useEntityStates, useMappedEntities } from '../../state/hooks';
import { useApp } from '../../state/store';
import { CONSUMABLES, DOCK_ERROR, label, PARTS, ROBOROCK_ERROR, ROBOROCK_STATUS, VACUUM_STATE } from './labels';

export { FAN_SPEED, VACUUM_STATE } from './labels';

/** One of the robot's settings that Home Assistant offers as a select (cleaning mode, mop intensity). */
export interface VacuumSetting {
  mapped: MappedEntity;
  entity: HassEntity | undefined;
  value: string | null;
  options: string[];
}

export interface Consumable {
  key: string;
  label: string;
  /** Hours of cleaning left; negative when overdue. */
  hoursLeft: number;
  /** 0–100 when the part's life is known. */
  percent: number | null;
  action: 'replace' | 'clean';
}

export interface DockPart {
  key: string;
  label: string;
  problem: boolean;
  text: string;
}

export interface VacuumModel {
  mapped: MappedEntity;
  entity: HassEntity | undefined;
  name: string;
  /** The vacuum entity's state: docked, cleaning, returning, paused, idle, error, unavailable. */
  state: string;
  battery: number | null;
  charging: boolean | null;
  /** What it is doing, from Roborock's status sensor, as text ('Washing the mop'). */
  activity: string | null;
  /** The same as Roborock's key ('washing_the_mop'), for logic. */
  activityKey: string | null;
  error: string | null;
  dockError: string | null;
  /** This run: 0–100, m², minutes. */
  progress: number | null;
  area: number | null;
  minutes: number | null;
  /** The room it is in (from its position on the plan, else the robot's own room name). */
  room: string | null;
  mopDryingHours: number | null;
  consumables: Consumable[];
  parts: DockPart[];
  totals: { runs: number | null; hours: number | null; area: number | null; lastEnd: string | null };
  mode: VacuumSetting | null;
  mopIntensity: VacuumSetting | null;
  mopMode: VacuumSetting | null;
  /** Mapped details the app has no place for: listed as they are. */
  details: Array<{ mapped: MappedEntity; entity: HassEntity | undefined }>;
  map: MappedEntity | undefined;
}

const NO_ERROR = new Set(['none', 'ok', 'no_error', 'unknown', 'unavailable', '', 'geen']);

/** Without a translation key (older Home Assistant, another integration): guessed from the entity id. */
function guessKey(entityId: string): string | null {
  const id = entityId.split('.', 2)[1] ?? '';
  if (/_status$/.test(id)) return 'status';
  if (/dock.*error/.test(id)) return 'dock_error';
  if (/error/.test(id)) return 'vacuum_error';
  if (/cleaning_area$/.test(id)) return 'cleaning_area';
  if (/cleaning_time$/.test(id)) return 'cleaning_time';
  if (/(cleaning_progress|clean_percent)$/.test(id)) return 'clean_percent';
  if (entityId.startsWith('binary_sensor.') && /charging/.test(id)) return 'charging';
  return null;
}

/** Collect the vacuum and everything mapped alongside it. */
export function useVacuum(): VacuumModel | null {
  // Texts are made here: follow the language.
  useLang();
  const vacuums = useMappedEntities({ role: 'vacuum' });
  const all = useMappedEntities();
  const keys = useApp((s) => s.entityKeys);
  const pose = useApp((s) => s.robotPose);
  const mapped = vacuums[0];
  const related = useMemo(
    () =>
      mapped
        ? all.filter(
            (e) =>
              e.entityId !== mapped.entityId &&
              (e.role === 'vacuum_detail' ||
                e.role === 'vacuum_setting' ||
                e.role === 'map' ||
                (e.role === 'battery' && !!mapped.deviceId && e.deviceId === mapped.deviceId)),
          )
        : [],
    [all, mapped],
  );
  const ids = useMemo(() => (mapped ? [mapped.entityId, ...related.map((r) => r.entityId)] : []), [mapped, related]);
  const states = useEntityStates(ids);
  if (!mapped) return null;

  const entity = states[mapped.entityId];
  const state = entity?.state ?? 'unavailable';
  const batteryEntity = related.find((r) => r.role === 'battery');
  const battery = batteryEntity ? numericState(states[batteryEntity.entityId]) : (attr<number>(entity, 'battery_level') ?? null);

  // Each detail by what it is.
  const byKey = new Map<string, { mapped: MappedEntity; entity: HassEntity | undefined }>();
  const unknown: Array<{ mapped: MappedEntity; entity: HassEntity | undefined }> = [];
  for (const r of related) {
    if (r.role !== 'vacuum_detail' && r.role !== 'vacuum_setting') continue;
    const key =
      keys[r.entityId] ??
      (r.entityId.startsWith('binary_sensor.') && states[r.entityId]?.attributes.device_class === 'battery_charging' ? 'charging' : guessKey(r.entityId));
    if (key && !byKey.has(key)) byKey.set(key, { mapped: r, entity: states[r.entityId] });
    else unknown.push({ mapped: r, entity: states[r.entityId] });
  }
  const raw = (key: string) => {
    const s = byKey.get(key)?.entity?.state;
    return s === undefined || s === 'unavailable' || s === 'unknown' ? null : s;
  };
  const num = (key: string) => {
    const s = raw(key);
    const n = s === null || s.trim() === '' ? NaN : Number(s);
    return Number.isFinite(n) ? n : null;
  };
  const setting = (key: string): VacuumSetting | null => {
    const found = byKey.get(key);
    if (!found || found.mapped.role !== 'vacuum_setting') return null;
    const options = attr<string[]>(found.entity, 'options') ?? [];
    return { mapped: found.mapped, entity: found.entity, value: raw(key), options };
  };

  const errorKey = raw('vacuum_error');
  const error =
    (errorKey && !NO_ERROR.has(errorKey.toLowerCase()) ? label(ROBOROCK_ERROR, errorKey) : null) ??
    (state === 'error' ? (attr<string>(entity, 'status') ?? t('vacuum.error.unknown')) : null);
  const dockKey = raw('dock_error');
  const statusKey = raw('status');
  const charging = raw('charging');

  const consumables: Consumable[] = [];
  for (const [key, info] of Object.entries(CONSUMABLES)) {
    const hours = num(key);
    if (hours === null) continue;
    consumables.push({
      key,
      label: t(info.label),
      hoursLeft: hours,
      percent: info.life ? Math.max(0, Math.min(100, Math.round((hours / info.life) * 100))) : null,
      action: info.action,
    });
  }
  const parts: DockPart[] = [];
  for (const [key, info] of Object.entries(PARTS)) {
    const s = raw(key);
    if (s !== 'on' && s !== 'off') continue;
    const problem = s === info.problemWhen;
    parts.push({ key, label: t(info.label), problem, text: t(problem ? info.problem : info.ok) });
  }

  const roomFromPose = pose && !pose.docked && pose.room ? roomName(pose.room) : null;
  const busy = state === 'cleaning' || state === 'returning' || state === 'paused';

  return {
    mapped,
    entity,
    name: displayName(mapped, entity, null),
    state,
    battery,
    charging: charging === null ? null : charging === 'on',
    activity: label(ROBOROCK_STATUS, statusKey),
    activityKey: statusKey,
    error,
    dockError: dockKey && !NO_ERROR.has(dockKey.toLowerCase()) ? label(DOCK_ERROR, dockKey) : null,
    progress: busy ? num('clean_percent') : null,
    area: num('cleaning_area'),
    minutes: num('cleaning_time'),
    room: busy ? (roomFromPose ?? raw('current_room')) : null,
    mopDryingHours: num('mop_drying_remaining_time'),
    consumables,
    parts,
    totals: {
      runs: num('total_cleaning_count'),
      hours: num('total_cleaning_time'),
      area: num('total_cleaning_area'),
      lastEnd: raw('last_clean_end'),
    },
    mode: setting('cleaning_mode'),
    mopIntensity: setting('mop_intensity'),
    mopMode: setting('mop_mode'),
    details: unknown,
    map: related.find((r) => r.role === 'map'),
  };
}

/** Rooms the vacuum can clean on their own, in plan order. */
export function useCleanableRooms(): RoomId[] {
  const method = useApp((s) => s.capabilities?.vacuumRooms ?? 'none');
  const targets = useApp((s) => s.mapping.vacuumRooms);
  const plan = useApp((s) => s.plan);
  return useMemo(() => {
    if (method === 'none' || !targets) return [];
    const usable = new Set(targets.filter((t) => (method === 'clean_area' ? !!t.areaId : t.segmentId !== undefined)).map((t) => t.room));
    return planRooms(plan)
      .map((r) => r.id)
      .filter((r) => usable.has(r));
  }, [method, targets, plan]);
}

/** Roborock activities that happen at the dock (mop care, emptying the bin, drying): worth a headline there. */
const DOCK_ACTIVITY = /mop|bin|dry|duster/;

/** One line for what the robot is doing: the headline of the panel and the home-screen row. */
export function headline(v: VacuumModel): string {
  if (v.error) return t('vacuum.headline.error');
  if (v.state === 'docked') {
    if (v.activity && v.activityKey && DOCK_ACTIVITY.test(v.activityKey)) return v.activity;
    return t('vacuum.state.docked');
  }
  if (v.state === 'cleaning') return v.activity && v.activityKey !== 'idle' && v.activityKey !== 'charging' ? v.activity : t('vacuum.state.cleaning');
  const known = VACUUM_STATE[v.state];
  return known ? t(known) : v.state;
}

/** The line under it: battery and what the dock does. */
export function subline(v: VacuumModel): string {
  const parts: string[] = [];
  if (v.state === 'docked') {
    if (v.mopDryingHours !== null && v.mopDryingHours > 0) parts.push(t('vacuum.subline.dryingMop', { time: formatHours(v.mopDryingHours) }));
    else if (v.battery !== null && v.battery >= 100) parts.push(t('vacuum.subline.fullyCharged'));
    else if (v.charging || v.activityKey === 'charging') parts.push(t('vacuum.subline.charging'));
    if (v.battery !== null && v.battery < 100) parts.push(`${Math.round(v.battery)}%`);
    return parts.join(' · ');
  }
  if (v.room) parts.push(v.room);
  if (v.progress !== null) parts.push(t('vacuum.subline.progress', { percent: Math.round(v.progress) }));
  else if (v.battery !== null && v.state !== 'cleaning' && v.state !== 'returning' && v.state !== 'paused') {
    parts.push(t('vacuum.subline.battery', { percent: Math.round(v.battery) }));
  }
  return parts.join(' · ');
}

/** Hours of cleaning as text: "45 min", "1.5 hours" ("1,5 uur"). */
export function formatHours(hours: number): string {
  if (hours < 1) return t('vacuum.minutes', { count: Math.max(1, Math.round(hours * 60)) });
  const digits = hours < 10 ? 1 : 0;
  const rounded = Number(hours.toFixed(digits));
  return t('vacuum.hours', { count: rounded, value: rounded.toLocaleString(currentLocale(), { maximumFractionDigits: digits }) });
}

export function vacuumAction(v: VacuumModel, action: VacuumSimpleAction, nextState?: string) {
  return runCommand(
    { action, entityIds: [v.mapped.entityId] },
    { label: v.name, patches: nextState ? { [v.mapped.entityId]: { state: nextState } } : undefined, confirmWindowMs: 45_000 },
  );
}

export function selectOption(v: VacuumModel, setting: VacuumSetting, option: string) {
  return runCommand(
    { action: 'select.select_option', entityIds: [setting.mapped.entityId], data: { option } },
    { label: v.name, patches: { [setting.mapped.entityId]: { state: option } }, confirmWindowMs: 30_000 },
  );
}

/** The single most useful action for the current state. */
export function primaryAction(v: VacuumModel): { action: VacuumSimpleAction; label: string; icon: 'play' | 'pause' | 'dock'; next?: string } | null {
  const caps = vacuumCaps(v.entity);
  switch (v.state) {
    case 'cleaning':
      return caps.pause ? { action: 'vacuum.pause', label: t('vacuum.action.pause'), icon: 'pause', next: 'paused' } : null;
    case 'returning':
      return caps.pause ? { action: 'vacuum.pause', label: t('vacuum.action.stop'), icon: 'pause', next: 'paused' } : null;
    case 'paused':
      return caps.start ? { action: 'vacuum.start', label: t('vacuum.action.resume'), icon: 'play', next: 'cleaning' } : null;
    case 'docked':
    case 'idle':
    case 'error':
      return caps.start ? { action: 'vacuum.start', label: t('common.wholeHome'), icon: 'play', next: 'cleaning' } : null;
    default:
      return null;
  }
}
