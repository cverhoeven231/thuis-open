import type { HassEntity, MappedEntity } from '@thuis/shared';
import { t, type TKey } from '../../i18n';

/*
 * A route of Home Assistant's NS integration, as the departure sensor reports
 * it: the next train (or the first one from a set time) with its planned and
 * actual times as "HH:MM", platforms, the next train's time and a status.
 * Only what the sensor says; nothing is guessed.
 */

export type TrainTone = 'ok' | 'late' | 'cancelled' | 'notice' | 'none';

export interface TrainView {
  entityId: string;
  /** "Dordrecht → Rotterdam Centraal" */
  name: string;
  /** First and last station of the route, when Home Assistant gives them (and no own label is set). */
  from: string | null;
  to: string | null;
  /** False when Home Assistant has no trip (unavailable, or none found). */
  found: boolean;
  /** Actual departure "HH:MM" (the planned one when there's no actual). */
  departure: string | null;
  /** Planned departure, only when it differs from the actual one. */
  plannedDeparture: string | null;
  delayMinutes: number;
  cancelled: boolean;
  tone: TrainTone;
  /** "On time", "+4 min", "Cancelled", "Engineering works", … (in the current language) */
  statusLabel: string;
  platform: string | null;
  /** The planned platform when the train leaves from another one. */
  plannedPlatform: string | null;
  arrival: string | null;
  arrivalDelayMinutes: number;
  next: string | null;
  transfers: number | null;
  updatedAt: string | null;
  /** When this train leaves (ISO, the sensor's state), date included: a set-time route may show tomorrow's. */
  departureAt: string | null;
}

/** A train set for fixed days shows from this long before it leaves (the evening before an early train). */
export const SHOW_HOURS_AHEAD = 14;

/** ISO weekday, 1 = Monday … 7 = Sunday. */
const isoWeekday = (d: Date) => ((d.getDay() + 6) % 7) + 1;

/**
 * Whether a route belongs on the screen now. Routes for fixed days (`days`)
 * show only when their train runs on one of them, from SHOW_HOURS_AHEAD
 * before; on other days they stay out of the way. Without days: always.
 */
export function showTrain(view: TrainView, days: number[] | undefined, now: Date): boolean {
  if (!days?.length) return true;
  if (!view.found || !view.departureAt) return days.includes(isoWeekday(now));
  const at = new Date(view.departureAt);
  if (Number.isNaN(at.getTime())) return days.includes(isoWeekday(now));
  return days.includes(isoWeekday(at)) && at.getTime() - now.getTime() <= SHOW_HOURS_AHEAD * 3_600_000;
}

/** NS trip statuses besides normal and cancelled (the integration passes them on lowercased). */
const STATUS_LABEL: Record<string, TKey> = {
  alternative_transport: 'trains.status.alternativeTransport',
  disruption: 'trains.status.disruption',
  maintenance: 'trains.status.maintenance',
  change_noticed: 'trains.status.changeNoticed',
  uncertain: 'trains.status.uncertain',
  not_possible: 'trains.status.notPossible',
  transfer_not_possible: 'trains.status.transferNotPossible',
  replacement: 'trains.status.alternativeTransport',
  additional: 'trains.status.additional',
};

const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

/** The station all routes leave from, if they share one (then rows only need the destination). */
export function commonOrigin(trains: TrainView[]): string | null {
  const from = trains[0]?.from ?? null;
  return from && trains.every((t) => t.from === from && t.to) ? from : null;
}

/** Minutes from `planned` to `actual` ("HH:MM"), across midnight; 0 when either is missing. */
export function minutesLate(planned: string | null, actual: string | null): number {
  const parse = (t: string | null) => {
    const m = t?.match(/^(\d{1,2}):(\d{2})$/);
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  };
  const p = parse(planned);
  const a = parse(actual);
  if (p === null || a === null) return 0;
  let d = a - p;
  if (d > 720) d -= 1440;
  if (d < -720) d += 1440;
  return d;
}

/** "Dordrecht → Rotterdam Centraal" from the route, the label, or the sensor's name. */
function routeName(mapped: MappedEntity, entity: HassEntity | undefined): string {
  if (mapped.label) return mapped.label;
  const route = entity?.attributes.route;
  if (Array.isArray(route) && route.length >= 2) return `${route[0]} → ${route[route.length - 1]}`;
  const name = text(entity?.attributes.friendly_name);
  return name ? name.replace(/\s+(vertrek|departure)$/i, '').replace(/\s+[-–]\s+/, ' → ') : mapped.entityId;
}

export function trainView(mapped: MappedEntity, entity: HassEntity | undefined): TrainView {
  const a = entity?.attributes ?? {};
  const stations = !mapped.label && Array.isArray(a.route) && a.route.length >= 2 ? (a.route as unknown[]).map(String) : null;
  const plannedTime = text(a.departure_time_planned);
  const actualTime = text(a.departure_time_actual) ?? plannedTime;
  const found = !!entity && entity.state !== 'unavailable' && entity.state !== 'unknown' && !!actualTime;
  const status = text(a.status)?.toLowerCase() ?? null;
  const cancelled = status === 'cancelled';
  const delayMinutes = Math.max(0, minutesLate(plannedTime, actualTime));
  const platform = text(a.departure_platform_actual) ?? text(a.departure_platform_planned);
  const plannedPlatform = text(a.departure_platform_planned);
  const arrivalPlanned = text(a.arrival_time_planned);
  const arrival = text(a.arrival_time_actual) ?? arrivalPlanned;

  let tone: TrainTone;
  let statusLabel: string;
  if (!found) {
    tone = 'none';
    statusLabel = entity?.state === 'unavailable' ? t('trains.status.unavailable') : t('trains.status.noTrain');
  } else if (cancelled) {
    tone = 'cancelled';
    statusLabel = t('trains.status.cancelled');
  } else if (status && status !== 'normal') {
    tone = 'notice';
    const key = STATUS_LABEL[status];
    statusLabel = key ? t(key) : status.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
  } else if (delayMinutes > 0) {
    tone = 'late';
    statusLabel = t('trains.status.late', { minutes: delayMinutes });
  } else {
    tone = 'ok';
    statusLabel = t('trains.status.onTime');
  }

  return {
    entityId: mapped.entityId,
    name: routeName(mapped, entity),
    from: stations ? stations[0]! : null,
    to: stations ? stations[stations.length - 1]! : null,
    found,
    departure: found ? actualTime : null,
    plannedDeparture: found && plannedTime && plannedTime !== actualTime ? plannedTime : null,
    delayMinutes,
    cancelled,
    tone,
    statusLabel,
    platform: found ? platform : null,
    plannedPlatform: found && plannedPlatform && platform && plannedPlatform !== platform ? plannedPlatform : null,
    arrival: found ? arrival : null,
    arrivalDelayMinutes: Math.max(0, minutesLate(arrivalPlanned, arrival)),
    next: found ? text(a.next) : null,
    transfers: typeof a.transfers === 'number' ? a.transfers : null,
    updatedAt: entity?.last_updated ?? null,
    departureAt: found && entity && /^\d{4}-\d{2}-\d{2}T/.test(entity.state) ? entity.state : null,
  };
}
