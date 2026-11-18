import {
  attr,
  friendlyName,
  hasValue,
  findRoom,
  floorOfRoom,
  mainFloor,
  numericState,
  planRooms,
  sortedFloors,
  type EntityRole,
  type HassEntity,
  type HomePlan,
  type MappedEntity,
  type PlacedRoom,
  type PlanFloor,
  type RoomId,
} from '@thuis/shared';
import { useMemo } from 'react';
import { useShallow } from 'zustand/react/shallow';
import { glowRgb, type RGB } from '../lib/color';
import { useNow } from '../lib/environment';
import { skyFor, type Sky } from '../lib/sky';
import { DEFAULT_SITE } from '../lib/sun';
import { readWeather, type Weather } from '../lib/weather';
import { displayEntity, getState, selectCanControl, selectIsStale, useApp, type AppState } from './store';
import { usePrefs, useUi } from './ui';

export function useCanControl() {
  return useApp(selectCanControl);
}

export function useIsStale() {
  return useApp(selectIsStale);
}

export function useMode() {
  return useApp((s) => s.status?.mode ?? s.session?.mode ?? null);
}

/** True when this device uses Thuis from outside the home network (through Tailscale). */
export function useRemote() {
  return useApp((s) => s.session?.remote === true);
}

/** Entity with any optimistic overlay applied. */
export function useEntity(entityId: string | undefined) {
  // Select raw store values only; building the merged entity inside the selector
  // would return a new object on every call and loop useSyncExternalStore.
  const { actual, overlay, confirmedAt } = useApp(
    useShallow((s: AppState) => ({
      actual: entityId ? s.states[entityId] : undefined,
      overlay: entityId ? s.overlays[entityId] : undefined,
      confirmedAt: entityId ? s.confirmed[entityId] : undefined,
    })),
  );
  const entity = useMemo(() => displayEntity(actual, overlay), [actual, overlay]);
  return { entity, actual, pending: !!overlay, confirmedAt };
}

export function useMappedEntities(filter?: { role?: EntityRole | EntityRole[]; room?: RoomId | null }) {
  const entities = useApp((s) => s.mapping.entities);
  return useMemo(() => filterMapped(entities, filter), [entities, filter?.room, Array.isArray(filter?.role) ? filter?.role.join() : filter?.role]);
}

export function filterMapped(entities: MappedEntity[], filter?: { role?: EntityRole | EntityRole[]; room?: RoomId | null }) {
  const roles = filter?.role === undefined ? null : Array.isArray(filter.role) ? filter.role : [filter.role];
  return entities.filter(
    (e) => (roles === null || roles.includes(e.role)) && (filter?.room === undefined || e.room === filter.room),
  );
}

/** Display states (overlays applied) for a list of entity ids. Re-renders only when one of them changes. */
export function useEntityStates(ids: string[]) {
  const key = ids.join('|');
  const picked = useApp(
    useShallow((s: AppState) => {
      const out: Record<string, HassEntity | undefined> = {};
      for (const id of ids) out[id] = s.states[id];
      for (const id of ids) out[`~${id}`] = s.overlays[id] as unknown as HassEntity | undefined;
      return out;
    }),
  );
  return useMemo(() => {
    const out: Record<string, HassEntity | undefined> = {};
    for (const id of ids) out[id] = displayEntity(picked[id], picked[`~${id}`] as never);
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, key]);
}

export function displayName(mapped: MappedEntity | undefined, entity: HassEntity | undefined, room?: RoomId | null): string {
  const raw = mapped?.label || friendlyName(entity, mapped?.entityId ?? '');
  if (!room || mapped?.label) return raw;
  // "Kitchen Spots" → "Spots" inside the Kitchen panel.
  const roomName = findRoom(getState().plan, room)?.name;
  if (!roomName) return raw;
  const re = new RegExp(`^${roomName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+`, 'i');
  const stripped = raw.replace(re, '');
  return stripped ? stripped.charAt(0).toUpperCase() + stripped.slice(1) : raw;
}

// --- Room summaries ---------------------------------------------------------------

export interface RoomReading {
  value: number;
  entityId: string;
  /** 'sensor' = separate room sensor, 'thermostat' = the radiator thermostat's own sensor */
  source: 'sensor' | 'thermostat';
  updated: string;
}

export interface RoomSummary {
  id: RoomId;
  name: string;
  temperature: RoomReading | null;
  humidity: RoomReading | null;
  thermostat: MappedEntity | undefined;
  thermostatEntity: HassEntity | undefined;
  /** true/false when the thermostat reports hvac_action, null when unknown */
  heating: boolean | null;
  targetTemperature: number | null;
  lights: MappedEntity[];
  lightsOn: number;
  /** average brightness of lights that are on, 0–1 */
  brightness: number;
  glow: RGB | null;
  players: MappedEntity[];
  playing: boolean;
  scenes: MappedEntity[];
  entityCount: number;
  unavailable: number;
}

export function summarizeRoom(
  room: RoomId,
  mapped: MappedEntity[],
  states: Record<string, HassEntity | undefined>,
  name: string = room,
): RoomSummary {
  const inRoom = mapped.filter((m) => m.room === room);
  const byRole = (role: EntityRole) => inRoom.filter((m) => m.role === role);

  const reading = (role: 'temperature' | 'humidity'): RoomReading | null => {
    for (const m of byRole(role)) {
      const e = states[m.entityId];
      const v = numericState(e);
      if (v !== null && e) return { value: v, entityId: m.entityId, source: 'sensor', updated: e.last_updated };
    }
    return null;
  };

  const thermostat = byRole('thermostat')[0];
  const thermostatEntity = thermostat ? states[thermostat.entityId] : undefined;
  let temperature = reading('temperature');
  if (!temperature && thermostatEntity && hasValue(thermostatEntity)) {
    const current = attr<number>(thermostatEntity, 'current_temperature');
    if (typeof current === 'number') {
      temperature = { value: current, entityId: thermostatEntity.entity_id, source: 'thermostat', updated: thermostatEntity.last_updated };
    }
  }
  const action = attr<string>(thermostatEntity, 'hvac_action');
  const target = attr<number>(thermostatEntity, 'temperature');

  const lights = byRole('light');
  const on = lights.map((l) => states[l.entityId]).filter((e): e is HassEntity => e?.state === 'on');
  const brightness = on.length
    ? on.reduce((sum, e) => sum + Number(attr(e, 'brightness') ?? 255) / 255, 0) / on.length
    : 0;
  let glow: RGB | null = null;
  if (on.length) {
    const sum = on.reduce<[number, number, number]>(
      (acc, e) => {
        const c = glowRgb(e);
        return [acc[0] + c[0], acc[1] + c[1], acc[2] + c[2]];
      },
      [0, 0, 0],
    );
    glow = sum.map((v) => Math.round(v / on.length)) as RGB;
  }

  const players = byRole('media_player');
  return {
    id: room,
    name,
    temperature,
    humidity: reading('humidity'),
    thermostat,
    thermostatEntity,
    heating: thermostatEntity && hasValue(thermostatEntity) && action !== undefined ? action === 'heating' || action === 'preheating' : null,
    targetTemperature: typeof target === 'number' && thermostatEntity?.state !== 'off' ? target : null,
    lights,
    lightsOn: on.length,
    brightness,
    glow,
    players,
    playing: players.some((p) => states[p.entityId]?.state === 'playing'),
    scenes: byRole('scene'),
    entityCount: inRoom.length,
    unavailable: inRoom.filter((m) => states[m.entityId]?.state === 'unavailable').length,
  };
}

/** Summaries for all rooms of the plan, in plan order; cheap enough to recompute on every state change. */
export function useRoomSummaries(): RoomSummary[] {
  const mapped = useApp((s) => s.mapping.entities);
  const states = useApp((s) => s.states);
  const overlays = useApp((s) => s.overlays);
  const rooms = useRooms();
  return useMemo(() => {
    const display: Record<string, HassEntity | undefined> = {};
    for (const m of mapped) display[m.entityId] = displayEntity(states[m.entityId], overlays[m.entityId]);
    return rooms.map((room) => summarizeRoom(room.id, mapped, display, room.name));
  }, [mapped, states, overlays, rooms]);
}

// --- The floor plan --------------------------------------------------------------------

export function usePlan(): HomePlan {
  return useApp((s) => s.plan);
}

/** Every room of the plan: floors bottom-up, rooms in their listed order. */
export function useRooms(): PlacedRoom[] {
  const plan = usePlan();
  return useMemo(() => planRooms(plan), [plan]);
}

export function useRoom(room: RoomId | null | undefined): PlacedRoom | undefined {
  const rooms = useRooms();
  return room ? rooms.find((r) => r.id === room) : undefined;
}

/** A room's name from the plan; null for no room. Unknown ids (a room since removed) show their id. */
export function useRoomName(room: RoomId | null | undefined): string | null {
  const found = useRoom(room);
  return room ? (found?.name ?? room) : null;
}

/** A room's name outside React (reads the current plan). */
export function roomName(room: RoomId | null | undefined): string | null {
  if (!room) return null;
  return findRoom(getState().plan, room)?.name ?? room;
}

/**
 * The floor the 3D view shows: the selected room's floor, else the one picked
 * with the floor switcher, else the main floor (the lowest with rooms).
 */
export function useActiveFloor(): PlanFloor | undefined {
  const plan = usePlan();
  const selectedRoom = useUi((s) => s.selectedRoom);
  const picked = useUi((s) => s.floorId);
  return useMemo(
    () => floorOfRoom(plan, selectedRoom) ?? plan.floors.find((f) => f.id === picked) ?? mainFloor(plan),
    [plan, selectedRoom, picked],
  );
}

/** Floors bottom-up. */
export function useFloors(): PlanFloor[] {
  const plan = usePlan();
  return useMemo(() => sortedFloors(plan), [plan]);
}

export function useRoomSummary(room: RoomId | null): RoomSummary | null {
  const all = useRoomSummaries();
  return room ? (all.find((r) => r.id === room) ?? null) : null;
}

/** Battery entity linked to the same HA device as `mapped`. */
export function useBatteryFor(mapped: MappedEntity | undefined) {
  const entities = useApp((s) => s.mapping.entities);
  const battery = mapped?.deviceId
    ? entities.find((e) => e.role === 'battery' && e.deviceId === mapped.deviceId && e.entityId !== mapped.entityId)
    : undefined;
  return useEntity(battery?.entityId).entity;
}

/** Current conditions from the mapped weather entity, or null when none is mapped (or it has no value). */
export function useWeather(): Weather | null {
  const entityId = useApp((s) => s.mapping.entities.find((e) => e.role === 'weather')?.entityId);
  const entity = useApp((s) => (entityId ? s.states[entityId] : undefined));
  return useMemo(() => readWeather(entity), [entity]);
}

/** The sky around the home now (or as previewed): sun at home plus the reported weather. */
export function useSky(): Sky {
  const now = useNow(60_000);
  const latitude = usePrefs((s) => s.site?.latitude ?? DEFAULT_SITE.latitude);
  const longitude = usePrefs((s) => s.site?.longitude ?? DEFAULT_SITE.longitude);
  const weather = useWeather();
  const preview = useUi((s) => s.skyPreview);
  return useMemo(() => skyFor(now, { latitude, longitude }, weather, preview), [now, latitude, longitude, weather, preview]);
}
