import type { HassEntity } from '@thuis/shared';

export type StateListener = (entityId: string, entity: HassEntity) => void;

/**
 * The demo's entity state store, with Home Assistant's timestamp semantics:
 * last_updated moves on any change, last_changed only when the state does.
 */
export class DemoWorld {
  private readonly entities = new Map<string, HassEntity>();
  /** Entities changed while "disconnected"; announced on reconnect. */
  private readonly held = new Set<string>();
  private holding = false;

  constructor(
    private readonly listener: StateListener,
    readonly random: () => number = Math.random,
    readonly now: () => number = Date.now,
  ) {}

  get states(): ReadonlyMap<string, HassEntity> {
    return this.entities;
  }

  get(entityId: string): HassEntity | undefined {
    return this.entities.get(entityId);
  }

  /** Replaces state and attributes. */
  set(entityId: string, state: string, attributes: Record<string, unknown>): void {
    const previous = this.entities.get(entityId);
    if (previous && previous.state === state && JSON.stringify(previous.attributes) === JSON.stringify(attributes)) {
      return;
    }
    const now = new Date(this.now()).toISOString();
    const entity: HassEntity = {
      entity_id: entityId,
      state,
      attributes,
      last_changed: previous && previous.state === state ? previous.last_changed : now,
      last_updated: now,
    };
    this.entities.set(entityId, entity);
    if (this.holding) this.held.add(entityId);
    else this.listener(entityId, entity);
  }

  /** Merges attributes into the current state. */
  patch(entityId: string, update: { state?: string; attributes?: Record<string, unknown> }): void {
    const current = this.entities.get(entityId);
    if (!current) return;
    this.set(entityId, update.state ?? current.state, { ...current.attributes, ...update.attributes });
  }

  /** While holding, changes are recorded but not announced (simulated connection loss). */
  hold(holding: boolean): void {
    this.holding = holding;
    if (holding) return;
    for (const entityId of this.held) {
      const entity = this.entities.get(entityId);
      if (entity) this.listener(entityId, entity);
    }
    this.held.clear();
  }

  /** Uniform random number in [min, max). */
  between(min: number, max: number): number {
    return min + this.random() * (max - min);
  }
}
