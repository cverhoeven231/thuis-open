/**
 * Demo only: a made-up past for the demo home, so the Insights screen has
 * something to show. Written into the demo's own history file (never the
 * live one) and labelled as simulated wherever it is shown.
 *
 * A simple model, deterministic per period: outdoor weather by season and
 * time of day, rooms that cool towards the outside and warm from radiators
 * (with an invented demo schedule), the sun and cooking; lamps around sunset
 * and bedtime; music sessions; vacuum runs (with the occasional error);
 * scenes; slowly draining batteries.
 */
import type { MappedEntity } from '@thuis/shared';
import { DEMO_FAVORITES } from '../providers/demo/media';
import { demoSolar } from '../providers/demo/solar';
import { HEARTBEAT, SOLAR_ENERGY_FIELD } from './recorder';
import type { EventRow, HistoryStore, SampleRow } from './store';
import type { Zone } from './zone';

const HOUR = 3600;
const STEP = 600;

/** The demo house's rooms (DEMO_PLAN) that get their own habits; other rooms follow the defaults. */
const ROOMS = {
  living: 'living',
  kitchen: 'kitchen',
  bedroom: 'bedroom',
  kids: 'kids-room',
  office: 'office',
  bathroom: 'bathroom',
} as const;

function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Sky = 'sunny' | 'partlycloudy' | 'cloudy' | 'rainy' | 'fog';
type Condition = Sky | 'clear-night';
const SUN: Record<Sky, number> = { sunny: 1, partlycloudy: 0.6, cloudy: 0.2, rainy: 0.08, fog: 0.15 };
const CLOUD: Record<Sky, number> = { sunny: 8, partlycloudy: 45, cloudy: 88, rainy: 96, fog: 100 };

interface Day {
  start: number;
  doy: number;
  weekday: number;
  weekend: boolean;
  sunrise: number;
  sunset: number;
  sky: Sky;
  /** Warmer or colder than usual for the season (°C). */
  anomaly: number;
}

export function seedDemoHistory(store: HistoryStore, entities: MappedEntity[], from: number, to: number, zone: Zone): { samples: number; events: number } {
  const random = rng(Math.floor(from / 86_400) * 7919 + 17);
  const pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
  const samples: SampleRow[] = [];
  const events: EventRow[] = [];
  const lastNumber = new Map<number, number>();
  const lastText = new Map<number, string>();

  const series = (e: MappedEntity, field: string, kind: 'number' | 'text') => store.series(e.entityId, field, kind, e.role, e.room).id;
  const num = (id: number, ts: number, value: number, digits = 1) => {
    if (ts < from || ts >= to) return;
    const f = 10 ** digits;
    const v = Math.round(value * f) / f;
    if (lastNumber.get(id) === v) return;
    lastNumber.set(id, v);
    samples.push({ series: id, ts: Math.floor(ts), value: v });
  };
  const text = (id: number, ts: number, value: string) => {
    if (ts < from || ts >= to) return;
    if (lastText.get(id) === value) return;
    lastText.set(id, value);
    events.push({ series: id, ts: Math.floor(ts), value });
  };
  /** Local clock hour (with fraction) and the day it belongs to. */
  const localHour = (ts: number) => ((((ts + zone.offset(ts)) % 86_400) + 86_400) % 86_400) / HOUR;

  // --- days: season, sun, weather type ----------------------------------------
  const days: Day[] = [];
  let anomaly = 0;
  let previousSky: Sky = 'cloudy';
  for (let d = zone.startOf('day', from); d < to; d = zone.next('day', d)) {
    const p = zone.parts(d);
    const doy = Math.round((Date.UTC(p.year, p.month, p.day) - Date.UTC(p.year, 0, 1)) / 86_400_000) + 1;
    const season = Math.cos((2 * Math.PI * (doy - 172)) / 365);
    const winter = Math.max(0, -Math.cos((2 * Math.PI * (doy - 200)) / 365));
    anomaly = anomaly * 0.7 + (random() - 0.5) * 3;
    const roll = random();
    let sky: Sky = roll < 0.22 ? 'sunny' : roll < 0.5 ? 'partlycloudy' : roll < 0.78 ? 'cloudy' : 'rainy';
    if (random() < 0.45) sky = previousSky; // weather comes in spells
    if (winter > 0.3 && random() < 0.12) sky = 'fog';
    previousSky = sky;
    days.push({
      start: d,
      doy,
      weekday: p.weekday,
      weekend: p.weekday >= 5,
      sunrise: 7.15 - 1.8 * season,
      sunset: 19.3 + 2.75 * season,
      sky,
      anomaly,
    });
  }
  const dayAt = (ts: number) => {
    let lo = 0;
    let hi = days.length - 1;
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (days[mid]!.start <= ts) lo = mid;
      else hi = mid - 1;
    }
    return days[lo]!;
  };
  const at = (day: Day, hour: number) => day.start + hour * HOUR;
  const dark = (day: Day, hour: number) => hour < day.sunrise + 0.4 || hour > day.sunset - 0.5;

  // --- outdoor weather (hourly) -------------------------------------------------
  const outdoor = (ts: number) => {
    const day = dayAt(ts);
    const h = localHour(ts);
    const mean = 10.8 + 7.2 * Math.cos((2 * Math.PI * (day.doy - 200)) / 365) + day.anomaly;
    const swing = day.sky === 'sunny' ? 4.5 : day.sky === 'partlycloudy' ? 3.5 : day.sky === 'fog' ? 1.5 : 2;
    return mean + swing * Math.cos((2 * Math.PI * (h - 15)) / 24);
  };
  /** Sun on the glass: 0 at night, peaks mid-afternoon (the garden side faces south). */
  const sunshine = (ts: number) => {
    const day = dayAt(ts);
    const h = localHour(ts);
    if (h < day.sunrise || h > day.sunset) return 0;
    const x = (h - day.sunrise) / (day.sunset - day.sunrise);
    return Math.max(0, Math.sin(Math.PI * Math.min(1, x * 1.15))) * SUN[day.sky];
  };
  const skyNow = (ts: number): Condition => {
    const day = dayAt(ts);
    const h = localHour(ts);
    if (day.sky === 'fog') return h < 11 ? 'fog' : 'cloudy';
    if (day.sky === 'rainy') return Math.floor(h / 3) % 2 === 0 ? 'rainy' : 'cloudy';
    if (day.sky === 'partlycloudy') return Math.floor(h / 4) % 3 === 1 ? 'cloudy' : 'partlycloudy';
    if (day.sky === 'sunny') return h < day.sunrise || h > day.sunset ? 'clear-night' : 'sunny';
    return day.sky;
  };

  for (const e of entities.filter((x) => x.role === 'weather')) {
    const ids = {
      condition: series(e, 'condition', 'text'),
      temperature: series(e, 'temperature', 'number'),
      humidity: series(e, 'humidity', 'number'),
      wind: series(e, 'wind_speed', 'number'),
      cloud: series(e, 'cloud_coverage', 'number'),
    };
    for (let t = Math.floor(from / HOUR) * HOUR; t < to; t += HOUR) {
      const day = dayAt(t);
      const temp = outdoor(t);
      const sky = skyNow(t);
      text(ids.condition, t, sky);
      num(ids.temperature, t, temp);
      num(ids.humidity, t, Math.min(99, 78 - (temp - 10) * 1.4 + (day.sky === 'rainy' ? 12 : 0) + (random() - 0.5) * 6), 0);
      num(ids.wind, t, Math.max(0, (day.sky === 'rainy' ? 22 : 12) + (random() - 0.5) * 10), 1);
      num(ids.cloud, t, Math.min(100, Math.max(0, CLOUD[sky === 'clear-night' ? 'sunny' : sky] + (random() - 0.5) * 10)), 0);
    }
  }

  // --- rooms and radiators (10-minute steps) --------------------------------------
  const targetFor = (room: string | null, ts: number): number => {
    const day = dayAt(ts);
    const h = localHour(ts);
    if (room === ROOMS.living) return h >= (day.weekend ? 8 : 7) && h < (day.weekend ? 23.5 : 23) ? 20 : 16;
    if (room === ROOMS.bedroom) return (h >= 21.5 && h < 23) || (h >= 6.5 && h < 7.5) ? 18 : 16.5;
    if (room === ROOMS.kids) return (h >= 18.5 && h < 20) || (h >= 7 && h < 8) ? 19 : 16.5;
    if (room === ROOMS.office) return !day.weekend && h >= 8.5 && h < 17.5 ? 19.5 : 15;
    return 18;
  };
  const LOSS: Record<string, number> = { [ROOMS.living]: 0.035, [ROOMS.bedroom]: 0.04, [ROOMS.kids]: 0.04, [ROOMS.office]: 0.045, [ROOMS.kitchen]: 0.04, [ROOMS.bathroom]: 0.03 };
  const SOLAR: Record<string, number> = { [ROOMS.living]: 0.55, [ROOMS.bedroom]: 0.35, [ROOMS.kids]: 0.4, [ROOMS.office]: 0.15, [ROOMS.kitchen]: 0.1, [ROOMS.bathroom]: 0.1 };
  const cooking = (ts: number) => {
    const h = localHour(ts);
    return h >= 17.75 && h < 19 ? 1 : h >= 7.25 && h < 7.6 ? 0.4 : 0;
  };

  const thermostats = entities.filter((e) => e.role === 'thermostat');
  const sensors = entities.filter((e) => (e.role === 'temperature' || e.role === 'humidity') && e.room);
  const roomsModelled = new Set<string>([...thermostats, ...sensors].map((e) => e.room ?? '').filter(Boolean));
  const temp = new Map<string, number>();
  const heating = new Map<string, boolean>();
  for (const room of roomsModelled) temp.set(room, 19 + random());
  const ids = new Map<string, { current: number; target: number; action: number; mode: number }>();
  for (const e of thermostats) {
    ids.set(e.entityId, {
      current: series(e, 'current_temperature', 'number'),
      target: series(e, 'target_temperature', 'number'),
      action: series(e, 'hvac_action', 'text'),
      mode: series(e, 'hvac_mode', 'text'),
    });
    text(ids.get(e.entityId)!.mode, from, 'heat');
  }
  const sensorIds = new Map(sensors.map((e) => [e.entityId, series(e, 'state', 'number')]));

  const start = Math.ceil(from / STEP) * STEP;
  for (let t = start; t < to; t += STEP) {
    const out = outdoor(t);
    const sun = sunshine(t);
    const h = localHour(t);
    for (const room of roomsModelled) {
      const thermostat = thermostats.find((e) => e.room === room);
      let T = temp.get(room)!;
      let on = heating.get(room) ?? false;
      if (thermostat) {
        const target = targetFor(room, t);
        on = T < target - 0.25 ? true : T > target + 0.15 ? false : on;
      }
      const occupied = room === ROOMS.living && h >= 18 && h < 23 ? 0.18 : room === ROOMS.office && !dayAt(t).weekend && h >= 8.5 && h < 17.5 ? 0.25 : 0;
      const cook = room === ROOMS.kitchen ? cooking(t) * 0.9 : 0;
      // The kitchen is open to the living room.
      const follow = room === ROOMS.kitchen && temp.has(ROOMS.living) ? 0.4 * (temp.get(ROOMS.living)! - T) : 0;
      const dT = (LOSS[room] ?? 0.04) * (out - T) + (on ? 1.3 : 0) + (SOLAR[room] ?? 0.1) * sun + occupied + cook + follow;
      T += (dT * STEP) / HOUR;
      temp.set(room, T);
      if (thermostat) {
        heating.set(room, on);
        const id = ids.get(thermostat.entityId)!;
        text(id.action, t, on ? 'heating' : 'idle');
        num(id.target, t, targetFor(room, t));
        if (t % 1800 === 0) num(id.current, t, T + (on ? 0.8 : 0.3) + (random() - 0.5) * 0.1);
      }
    }
    if (t % 1800 === 0) {
      for (const e of sensors) {
        const room = e.room!;
        const T = temp.get(room) ?? 19;
        if (e.role === 'temperature') num(sensorIds.get(e.entityId)!, t, T + (random() - 0.5) * 0.1);
        else {
          const day = dayAt(t);
          const base = 50 + 8 * Math.cos((2 * Math.PI * (day.doy - 210)) / 365) - (heating.get(room) ? 3 : 0);
          const shower = (h >= 7 && h < 7.5) || (h >= 19.5 && h < 19.8);
          const extra = room === ROOMS.kitchen ? cooking(t) * 14 : room === ROOMS.bedroom && (h >= 23 || h < 7) ? 6 : room === ROOMS.bathroom && shower ? 25 : 0;
          num(sensorIds.get(e.entityId)!, t, Math.min(95, base + extra + (random() - 0.5) * 2));
        }
      }
    }
  }

  // --- solar panels ----------------------------------------------------------------
  for (const e of entities.filter((x) => x.role === 'solar_power' || x.role === 'solar_energy')) {
    const power = e.role === 'solar_power';
    const id = series(e, power ? 'watts' : SOLAR_ENERGY_FIELD, 'number');
    for (let t = start; t < to; t += STEP) {
      const now = demoSolar(new Date(t * 1000));
      num(id, t, power ? now.watts : now.kwh, power ? 0 : 3);
    }
  }

  // --- lamps ---------------------------------------------------------------------
  const lights = entities.filter((e) => e.role === 'light');
  const offlineLight = lights.length ? pick(lights).entityId : null;
  const offlineDay = Math.floor(days.length * 0.4);
  for (const e of lights) {
    const id = series(e, 'state', 'text');
    const name = e.entityId.toLowerCase();
    text(id, from, 'off');
    days.forEach((day, i) => {
      const spans: Array<[number, number]> = [];
      const bedtime = (day.weekend ? 23.6 : 22.9) + random() * 0.9;
      const dusk = day.sunset - 0.4 + (random() - 0.5) * 0.6;
      if (name.includes('bedside')) {
        if (random() < 0.7) spans.push([22.6 + random() * 0.4, bedtime + 0.2]);
      } else if (name.includes('kids')) {
        spans.push([Math.min(dusk, 18.6), 19.6 + random() * 0.3]);
        if (day.sunrise > 7) spans.push([7, 7.6]);
      } else if (name.includes('bedroom')) {
        spans.push([bedtime - 0.5, bedtime + 0.1]);
        if (day.sunrise > 7) spans.push([6.8, 7.3]);
      } else if (name.includes('bathroom')) {
        spans.push([7, 7.45], [bedtime - 0.4, bedtime - 0.2]);
      } else if (name.includes('kitchen')) {
        if (day.sunrise > 7.1) spans.push([7.05, 7.6]);
        spans.push([Math.min(dusk, 17.8), 19.3 + random() * 0.5]);
      } else if (name.includes('office') || name.includes('desk')) {
        if (!day.weekend) {
          if (day.sunrise > 8 || day.sky === 'rainy' || day.sky === 'cloudy') spans.push([8.6, Math.min(17.5, day.sunset > 17.5 ? 12 : 17.5)]);
          if (day.sunset < 17.5) spans.push([day.sunset - 0.3, 17.6]);
        }
      } else if (name.includes('hall') || name.includes('landing') || name.includes('toilet')) {
        const n = 2 + Math.floor(random() * 4);
        for (let k = 0; k < n; k++) {
          const s = Math.max(dusk, 17) + random() * Math.max(0.5, bedtime - Math.max(dusk, 17));
          spans.push([s, s + 0.04 + random() * 0.06]);
        }
      } else if (name.includes('garden')) {
        // On at sunset (one of the rules), off at bedtime.
        if (random() < 0.8) spans.push([dusk, Math.min(bedtime, 23)]);
      } else if (name.includes('dining')) {
        if (dusk < 19 || random() < 0.3) spans.push([18.1 + random() * 0.3, 19.2 + random() * 0.4]);
      } else if (name.includes('tv') || name.includes('strip')) {
        if (random() < 0.65) spans.push([Math.max(dusk, 19.8), bedtime]);
      } else if (random() < 0.85) {
        spans.push([Math.min(dusk, 21.5), bedtime]);
      }
      for (const [s, end] of spans) {
        if (end <= s) continue;
        text(id, at(day, s), 'on');
        text(id, at(day, end), 'off');
      }
      if (e.entityId === offlineLight && i === offlineDay) {
        text(id, at(day, 12.5), 'unavailable');
        text(id, at(day, 15.2), 'off');
      }
    });
  }

  // --- scenes ----------------------------------------------------------------------
  for (const e of entities.filter((x) => x.role === 'scene')) {
    const id = series(e, 'activated', 'text');
    const name = e.entityId.toLowerCase();
    for (const day of days) {
      const [hour, chance] = name.includes('dimmed')
        ? [day.sunset - 0.3, 0.35]
        : name.includes('relax')
          ? [21 + random() * 0.6, 0.3]
          : name.includes('kids')
            ? [19.2 + random() * 0.3, 0.6]
          : name.includes('night')
            ? [22.7 + random() * 0.4, 0.4]
            : name.includes('bright')
              ? [18 + random() * 0.6, 0.12]
              : [20 + random(), 0.08];
      if (random() < chance) {
        const ts = Math.floor(at(day, hour));
        text(id, ts, new Date(ts * 1000).toISOString());
      }
    }
  }

  // --- music -----------------------------------------------------------------------
  const playlist = (title: string) => DEMO_FAVORITES.find((f) => f.title === title)?.tracks ?? DEMO_FAVORITES[0]!.tracks;
  for (const e of entities.filter((x) => x.role === 'media_player')) {
    const state = series(e, 'state', 'text');
    const titleId = series(e, 'media_title', 'text');
    const artistId = series(e, 'media_artist', 'text');
    const room = e.room ?? '';
    text(state, from, 'idle');
    for (const day of days) {
      const sessions: Array<[number, number, string]> = [];
      if (room === ROOMS.living) {
        if (random() < (day.weekend ? 0.7 : 0.45)) sessions.push([19.4 + random(), 21 + random() * 1.4, 'Evening Jazz']);
        if (day.weekend && random() < 0.55) sessions.push([9.4 + random() * 0.5, 11 + random(), 'Sunday Morning']);
      } else if (room === ROOMS.kitchen) {
        if (!day.weekend && random() < 0.55) sessions.push([7.15, 7.75 + random() * 0.2, 'Home Radio']);
        if (random() < 0.35) sessions.push([17.9, 18.9 + random() * 0.3, 'Home Radio']);
      } else if (room === ROOMS.office) {
        if (!day.weekend && random() < 0.4) sessions.push([9 + random() * 0.5, 11.5 + random(), 'Focus']);
      } else if (room === ROOMS.bathroom) {
        if (random() < 0.3) sessions.push([7, 7.3, 'Home Radio']);
      } else if (room === ROOMS.bedroom && !e.entityId.endsWith('_tv')) {
        if (random() < 0.12) sessions.push([22.4, 22.9, 'Evening Jazz']);
      }
      for (const [s, end, list] of sessions) {
        const tracks = playlist(list);
        let ts = at(day, s);
        const stop = at(day, end);
        let k = Math.floor(random() * tracks.length);
        text(state, ts, 'playing');
        while (ts < stop) {
          const track = tracks[k % tracks.length]!;
          text(titleId, ts, track.title);
          text(artistId, ts, track.artist);
          ts += track.duration;
          k++;
        }
        text(state, stop, 'paused');
        text(state, stop + 1800, 'idle');
      }
    }
  }

  // --- vacuum ----------------------------------------------------------------------
  const vacuum = entities.find((e) => e.role === 'vacuum');
  if (vacuum) {
    const objectId = vacuum.entityId.split('.')[1] ?? '';
    const detail = (suffix: RegExp) => entities.find((e) => e.entityId.startsWith(`sensor.${objectId}`) && suffix.test(e.entityId));
    const state = series(vacuum, 'state', 'text');
    const battery = series(vacuum, 'battery_level', 'number');
    const batterySensor = entities.find((e) => (e.role === 'battery' || e.role === 'vacuum_detail') && e.entityId === `sensor.${objectId}_battery`);
    const batteryIds = [battery, ...(batterySensor ? [series(batterySensor, 'state', 'number')] : [])];
    const statusE = detail(/_status$/);
    const errorE = detail(/_error$/);
    const areaE = detail(/_cleaning_area$/);
    const timeE = detail(/_cleaning_time$/);
    const status = statusE ? series(statusE, 'state', 'text') : null;
    const error = errorE ? series(errorE, 'state', 'text') : null;
    const area = areaE ? series(areaE, 'state', 'number') : null;
    const minutesId = timeE ? series(timeE, 'state', 'number') : null;
    const setBattery = (ts: number, v: number) => batteryIds.forEach((id) => num(id, ts, Math.round(v), 0));
    text(state, from, 'docked');
    if (status) text(status, from, 'charging_complete');
    if (error) text(error, from, 'none');
    setBattery(from, 100);
    for (const day of days) {
      const scheduled = (!day.weekend && day.weekday % 2 === 0) || (day.weekday === 5 && random() < 0.35);
      if (!scheduled) continue;
      const begin = at(day, (day.weekend ? 11 : 10.4) + random() * 0.4);
      const minutes = 36 + Math.floor(random() * 20);
      text(state, begin, 'cleaning');
      if (status) text(status, begin, 'segment_cleaning');
      let level = 100;
      const failed = random() < 0.06;
      const ran = failed ? Math.floor(minutes * (0.3 + random() * 0.4)) : minutes;
      for (let m = 10; m <= ran; m += 10) setBattery(begin + m * 60, (level = 100 - m * 1.1));
      let end = begin + ran * 60;
      if (failed) {
        text(state, end, 'error');
        if (error) text(error, end, pick(['main_brush_jammed', 'wheels_suspended', 'cliff_sensor_error', 'side_brush_error']));
        end += 25 * 60;
        if (error) text(error, end, 'none');
      } else {
        text(state, end, 'returning');
        if (status) text(status, end, 'returning_home');
        end += 180;
      }
      text(state, end, 'docked');
      if (status) text(status, end, 'charging');
      if (area) num(area, end, 18 + ran * 0.9 + random() * 4, 0);
      if (minutesId) num(minutesId, end, ran, 0);
      for (let m = 10; level < 100; m += 10) setBattery(end + m * 60, (level = Math.min(100, level + 20)));
      if (status) text(status, end + 4 * 3600, 'charging_complete');
    }
  }

  // --- batteries -----------------------------------------------------------------
  const vacuumObject = vacuum?.entityId.split('.')[1];
  const batteries = entities.filter((e) => e.role === 'battery' && !(vacuumObject && e.entityId.startsWith(`sensor.${vacuumObject}`)));
  const replaced = batteries.length ? pick(batteries).entityId : null;
  for (const e of batteries) {
    const id = series(e, 'state', 'number');
    let level = 60 + random() * 40;
    const drain = 0.02 + random() * 0.06;
    days.forEach((day, i) => {
      if (e.entityId === replaced && i === Math.floor(days.length * 0.6)) level = 100;
      level = Math.max(1, level - drain * (0.8 + random() * 0.4));
      num(id, at(day, 4 + random() * 3), level, 0);
    });
  }

  // Like the recorder: an unchanged number is written again every few hours.
  const perSeries = new Map<number, SampleRow[]>();
  for (const row of samples) {
    const list = perSeries.get(row.series);
    if (list) list.push(row);
    else perSeries.set(row.series, [row]);
  }
  for (const list of perSeries.values()) {
    list.sort((a, b) => a.ts - b.ts);
    for (let i = 0; i < list.length; i++) {
      const next = i + 1 < list.length ? list[i + 1]!.ts : to;
      for (let ts = list[i]!.ts + HEARTBEAT; ts < next; ts += HEARTBEAT) samples.push({ series: list[i]!.series, ts, value: list[i]!.value });
    }
  }
  store.write(samples, events);
  return { samples: samples.length, events: events.length };
}
