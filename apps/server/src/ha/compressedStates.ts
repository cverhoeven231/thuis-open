/**
 * Applies Home Assistant `subscribe_entities` events (the compressed state
 * format the HA frontend uses) to a map of full entity states.
 */
import type { HassEntity } from '@thuis/shared';

/** Full state in compressed form. `lc`/`lu` are unix seconds (floats). */
export interface CompressedState {
  s?: string;
  a?: Record<string, unknown>;
  /** context id or object; not relayed */
  c?: unknown;
  lc?: number;
  lu?: number;
}

export interface CompressedDiff {
  '+'?: CompressedState;
  '-'?: { a?: string[] };
}

export interface EntitiesEvent {
  a?: Record<string, CompressedState>;
  c?: Record<string, CompressedDiff>;
  r?: string[];
}

export interface StateChanges {
  changed: Map<string, HassEntity>;
  removed: string[];
}

function iso(unixSeconds: number): string {
  return new Date(unixSeconds * 1000).toISOString();
}

export function expandState(entityId: string, compressed: CompressedState): HassEntity {
  const lastChanged = iso(compressed.lc ?? 0);
  return {
    entity_id: entityId,
    state: compressed.s ?? 'unknown',
    attributes: { ...(compressed.a ?? {}) },
    last_changed: lastChanged,
    last_updated: compressed.lu !== undefined ? iso(compressed.lu) : lastChanged,
  };
}

function applyDiff(current: HassEntity, diff: CompressedDiff): HassEntity {
  const next: HassEntity = { ...current, attributes: { ...current.attributes } };
  const add = diff['+'];
  if (add) {
    if (add.s !== undefined) next.state = add.s;
    if (add.a) Object.assign(next.attributes, add.a);
    // A changed state (lc) implies an update at the same moment.
    if (add.lc !== undefined) {
      next.last_changed = next.last_updated = iso(add.lc);
    } else if (add.lu !== undefined) {
      next.last_updated = iso(add.lu);
    }
  }
  for (const key of diff['-']?.a ?? []) delete next.attributes[key];
  return next;
}

function sameState(a: HassEntity, b: HassEntity): boolean {
  return (
    a.state === b.state &&
    a.last_changed === b.last_changed &&
    a.last_updated === b.last_updated &&
    JSON.stringify(a.attributes) === JSON.stringify(b.attributes)
  );
}

/**
 * Mutates `states` and returns what changed.
 *
 * @param initial true for the first event after (re)subscribing: it contains
 *   every entity, so anything not in it has been removed while we were away.
 */
export function applyEntitiesEvent(
  states: Map<string, HassEntity>,
  event: EntitiesEvent,
  initial = false,
): StateChanges {
  const changed = new Map<string, HassEntity>();
  const removed: string[] = [];

  if (event.a) {
    if (initial) {
      for (const entityId of [...states.keys()]) {
        if (!(entityId in event.a)) {
          states.delete(entityId);
          removed.push(entityId);
        }
      }
    }
    for (const [entityId, compressed] of Object.entries(event.a)) {
      const entity = expandState(entityId, compressed);
      const previous = states.get(entityId);
      states.set(entityId, entity);
      if (!previous || !sameState(previous, entity)) changed.set(entityId, entity);
    }
  }

  if (event.c) {
    for (const [entityId, diff] of Object.entries(event.c)) {
      const current = states.get(entityId);
      // HA only sends diffs for entities it sent before; ignore stray ones.
      if (!current) continue;
      const entity = applyDiff(current, diff);
      states.set(entityId, entity);
      changed.set(entityId, entity);
    }
  }

  for (const entityId of event.r ?? []) {
    if (states.delete(entityId)) {
      changed.delete(entityId);
      removed.push(entityId);
    }
  }

  return { changed, removed };
}
