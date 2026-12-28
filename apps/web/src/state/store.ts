import {
  emptyMapping,
  emptyPlan,
  type HomePlan,
  type BackendCapabilities,
  type BackendStatus,
  type DeviceInfo,
  type HassEntity,
  type Mapping,
  type PresenceState,
  type RobotPose,
  type SessionInfo,
  type Snapshot,
  type TodoItem,
} from '@thuis/shared';
import { create } from 'zustand';
import { usePrefs } from './ui';

export type SocketState = 'idle' | 'connecting' | 'open' | 'closed';

/** Optimistic change shown while a command is in flight. */
export interface Overlay {
  commandId: string;
  patch: EntityPatch;
  /** 'sent' until the server confirms the HA call, then 'acknowledged' until the state matches. */
  phase: 'sent' | 'acknowledged';
  createdAt: number;
  ackAt?: number;
  /** How long to wait for the state to match after acknowledgement. */
  confirmWindowMs: number;
  label: string;
}

export interface EntityPatch {
  state?: string;
  attributes?: Record<string, unknown>;
}

export interface Toast {
  id: string;
  tone: 'info' | 'error' | 'success' | 'warning';
  title: string;
  detail?: string;
  createdAt: number;
}

export interface AppState {
  session: SessionInfo | null;
  sessionLoading: boolean;
  socket: SocketState;
  socketSince: number;
  hasSnapshot: boolean;
  status: BackendStatus | null;
  mapping: Mapping;
  /** The floor plan: floors, walls, openings and the rooms devices are mapped to. */
  plan: HomePlan;
  devices: Record<string, DeviceInfo>;
  capabilities: BackendCapabilities | null;
  states: Record<string, HassEntity>;
  /** Home Assistant's translation key per mapped entity (what kind of sensor it is). */
  entityKeys: Record<string, string>;
  /** When the most recent state/snapshot arrived (ms). */
  lastUpdateAt: number | null;
  serverVersion: string | null;
  robotPose: RobotPose | null;
  /** Items of the mapped shopping lists, by entity id (absent until Home Assistant sent them). */
  todo: Record<string, TodoItem[]>;
  /** Who is home (the hallway screen); null until the server sent it. */
  presence: PresenceState[] | null;
  overlays: Record<string, Overlay>;
  /** entityId → time of the last confirmed command (drives the "confirmed" tick). */
  confirmed: Record<string, number>;
  toasts: Toast[];
}

export const useApp = create<AppState>(() => ({
  session: null,
  sessionLoading: true,
  socket: 'idle',
  socketSince: Date.now(),
  hasSnapshot: false,
  status: null,
  mapping: emptyMapping(),
  plan: emptyPlan(),
  devices: {},
  capabilities: null,
  states: {},
  entityKeys: {},
  lastUpdateAt: null,
  serverVersion: null,
  robotPose: null,
  todo: {},
  presence: null,
  overlays: {},
  confirmed: {},
  toasts: [],
}));

export const setState = useApp.setState;
export const getState = useApp.getState;

export function applySnapshot(snapshot: Snapshot) {
  setState({
    hasSnapshot: true,
    status: snapshot.status,
    mapping: snapshot.mapping,
    plan: snapshot.plan,
    devices: snapshot.devices,
    capabilities: snapshot.capabilities,
    states: snapshot.states,
    entityKeys: snapshot.entityKeys ?? {},
    todo: snapshot.todo ?? {},
    serverVersion: snapshot.serverVersion,
    lastUpdateAt: Date.now(),
  });
  if (snapshot.site) usePrefs.getState().setSite(snapshot.site);
  reconcileOverlays();
}

export function applyStates(changed: Record<string, HassEntity>, removed: string[]) {
  setState((s) => {
    const states = { ...s.states, ...changed };
    for (const id of removed) delete states[id];
    return { states, lastUpdateAt: Date.now() };
  });
  reconcileOverlays(Object.keys(changed));
}

export function applyTodo(entityId: string, items: TodoItem[] | null) {
  setState((s) => {
    const todo = { ...s.todo };
    if (items) todo[entityId] = items;
    else delete todo[entityId];
    return { todo, lastUpdateAt: Date.now() };
  });
}


// --- Overlays -------------------------------------------------------------------

const TOLERANCE: Record<string, number> = {
  brightness: 4,
  color_temp_kelvin: 60,
  temperature: 0.05,
  volume_level: 0.02,
  media_position: Infinity,
};

/** Shown optimistically but not required to match (HA may report an equivalent mode, e.g. xy for hs). */
const DISPLAY_ONLY = new Set(['color_mode']);

function valuesMatch(key: string, expected: unknown, actual: unknown): boolean {
  if (typeof expected === 'number' && typeof actual === 'number') {
    return Math.abs(expected - actual) <= (TOLERANCE[key] ?? 0.001);
  }
  if (Array.isArray(expected) && Array.isArray(actual)) {
    if (key === 'hs_color') {
      return expected.length === actual.length && expected.every((v, i) => Math.abs(Number(v) - Number(actual[i])) <= 3);
    }
    if (key === 'group_members') {
      return expected.length === actual.length && expected.every((v) => actual.includes(v));
    }
    return JSON.stringify(expected) === JSON.stringify(actual);
  }
  return expected === actual;
}

export function patchMatches(entity: HassEntity | undefined, patch: EntityPatch): boolean {
  if (!entity) return false;
  if (patch.state !== undefined && entity.state !== patch.state) return false;
  // Attributes of a light that is off are meaningless; state match is enough.
  if (patch.state === 'off') return true;
  for (const [key, value] of Object.entries(patch.attributes ?? {})) {
    if (DISPLAY_ONLY.has(key)) continue;
    if (!valuesMatch(key, value, entity.attributes[key])) return false;
  }
  return true;
}

/** Drop overlays whose change is now reflected by Home Assistant. */
export function reconcileOverlays(entityIds?: string[]) {
  const { overlays, states } = getState();
  const ids = entityIds ?? Object.keys(overlays);
  let next: Record<string, Overlay> | null = null;
  let confirmed: Record<string, number> | null = null;
  for (const id of ids) {
    const overlay = overlays[id];
    if (!overlay || overlay.phase !== 'acknowledged') continue;
    if (patchMatches(states[id], overlay.patch)) {
      next ??= { ...overlays };
      delete next[id];
      confirmed ??= { ...getState().confirmed };
      confirmed[id] = Date.now();
    }
  }
  if (next) setState({ overlays: next, ...(confirmed ? { confirmed } : {}) });
}

export function displayEntity(entity: HassEntity | undefined, overlay: Overlay | undefined): HassEntity | undefined {
  if (!entity || !overlay) return entity;
  return {
    ...entity,
    state: overlay.patch.state ?? entity.state,
    attributes: { ...entity.attributes, ...(overlay.patch.attributes ?? {}) },
  };
}

// --- Toasts -----------------------------------------------------------------------

let toastSeq = 0;

export function toast(tone: Toast['tone'], title: string, detail?: string) {
  const id = `t${++toastSeq}`;
  setState((s) => ({
    toasts: [...s.toasts.filter((t) => !(t.title === title && t.detail === detail)), { id, tone, title, detail, createdAt: Date.now() }].slice(-4),
  }));
  const ttl = tone === 'error' ? 7000 : 4000;
  window.setTimeout(() => dismissToast(id), ttl);
  return id;
}

export function dismissToast(id: string) {
  setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
}

// --- Derived ----------------------------------------------------------------------

/** Commands are only possible with a live socket and a connected Home Assistant. */
export function selectCanControl(s: AppState): boolean {
  return s.socket === 'open' && s.hasSnapshot && s.status?.ha === 'connected';
}

/** Readings are stale when we can't trust them to be current. */
export function selectIsStale(s: AppState): boolean {
  return s.hasSnapshot && !(s.socket === 'open' && s.status?.ha === 'connected');
}
