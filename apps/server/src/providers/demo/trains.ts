/**
 * Simulated routes of Home Assistant's NS integration (Nederlandse
 * Spoorwegen): per route the departure sensor with the trip as attributes,
 * in the shape the real integration reports. The timetable is made up; delays,
 * platform changes and the odd cancellation are drawn per trip, so the same
 * trip keeps the same fate for the whole day.
 */
import type { DemoWorld } from './world';

interface DemoRoute {
  entityId: string;
  deviceId: string;
  name: string;
  stations: string[];
  /** Departures, minutes past every hour (05:00–24:00). */
  minutes: number[];
  travelMinutes: number;
  platform: string;
  transfers: number;
}

export const DEMO_TRAIN_ROUTES: DemoRoute[] = [
  {
    entityId: 'sensor.utrecht_centraal_amsterdam_centraal_departure',
    deviceId: 'demo_ns_amsterdam',
    name: 'Utrecht Centraal – Amsterdam Centraal',
    stations: ['Utrecht Centraal', 'Amsterdam Amstel', 'Amsterdam Centraal'],
    minutes: [4, 19, 34, 49],
    travelMinutes: 27,
    platform: '5',
    transfers: 0,
  },
  {
    entityId: 'sensor.utrecht_centraal_rotterdam_centraal_departure',
    deviceId: 'demo_ns_rotterdam',
    name: 'Utrecht Centraal – Rotterdam Centraal',
    stations: ['Utrecht Centraal', 'Gouda', 'Rotterdam Centraal'],
    minutes: [8, 38],
    travelMinutes: 38,
    platform: '12',
    transfers: 0,
  },
];

interface Trip {
  planned: Date;
  actual: Date;
  delayMinutes: number;
  cancelled: boolean;
  platform: string;
}

const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

/** 0–1, the same for the same trip all day. */
function chance(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return ((h >>> 0) % 10_000) / 10_000;
}

function tripAt(route: DemoRoute, planned: Date): Trip {
  const key = `${route.entityId}|${planned.toDateString()}|${hhmm(planned)}`;
  const roll = chance(key);
  const cancelled = roll > 0.96;
  const delayMinutes = !cancelled && roll > 0.72 ? 2 + Math.round(chance(`${key}|d`) * 7) : 0;
  const platform = chance(`${key}|p`) > 0.9 ? String(Number(route.platform) + 1) : route.platform;
  return { planned, actual: new Date(planned.getTime() + delayMinutes * 60_000), delayMinutes, cancelled, platform };
}

/** The first trips of a route that haven't left yet (by their actual time), from `now`. */
function upcoming(route: DemoRoute, now: Date, count: number): Trip[] {
  const trips: Trip[] = [];
  const start = new Date(now);
  start.setMinutes(0, 0, 0);
  for (let h = -1; trips.length < count && h < 30; h++) {
    const hour = new Date(start.getTime() + h * 3_600_000);
    if (hour.getHours() < 5) continue; // no trains at night
    for (const m of route.minutes) {
      const planned = new Date(hour);
      planned.setMinutes(m);
      const trip = tripAt(route, planned);
      if (trip.actual > now) trips.push(trip);
    }
  }
  return trips.sort((a, b) => a.actual.getTime() - b.actual.getTime()).slice(0, count);
}

export class DemoTrains {
  private lastMinute = -1;

  constructor(private readonly world: DemoWorld) {
    this.update(new Date());
  }

  tick(): void {
    const now = new Date();
    if (now.getMinutes() !== this.lastMinute) this.update(now);
  }

  private update(now: Date): void {
    this.lastMinute = now.getMinutes();
    for (const route of DEMO_TRAIN_ROUTES) {
      const [first, next] = upcoming(route, now, 2);
      if (!first) continue;
      const arrivalPlanned = new Date(first.planned.getTime() + route.travelMinutes * 60_000);
      const arrivalActual = new Date(first.actual.getTime() + route.travelMinutes * 60_000);
      this.world.set(route.entityId, first.actual.toISOString(), {
        friendly_name: `${route.name} Departure`,
        device_class: 'timestamp',
        going: true,
        departure_time_planned: hhmm(first.planned),
        departure_time_actual: hhmm(first.actual),
        departure_delay: first.delayMinutes > 0,
        departure_platform_planned: route.platform,
        departure_platform_actual: first.platform,
        arrival_time_planned: hhmm(arrivalPlanned),
        arrival_time_actual: hhmm(arrivalActual),
        arrival_delay: first.delayMinutes > 0,
        arrival_platform_planned: '7',
        arrival_platform_actual: '7',
        next: next ? hhmm(next.actual) : null,
        status: first.cancelled ? 'cancelled' : 'normal',
        transfers: route.transfers,
        route: route.stations,
        remarks: null,
        attribution: 'Simulated timetable (demo)',
      });
    }
  }
}
