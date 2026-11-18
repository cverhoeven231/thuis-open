/**
 * The items of the mapped shopping lists, followed live through Home
 * Assistant (`todo/item/subscribe`), so the app sees every change, also ones
 * made in Home Assistant's own app or by voice. Only uid, text and status are
 * passed on.
 */
import { EventEmitter } from 'node:events';
import type { TodoItem } from '@thuis/shared';
import type { Logger } from '../logger';
import type { HomeProvider } from '../providers/types';

/** More than any shopping list needs; keeps a runaway list from flooding the app. */
const MAX_ITEMS = 300;

/** Home Assistant's items in the app's shape; unusable ones are skipped. */
export function toTodoItems(raw: unknown[]): TodoItem[] {
  const items: TodoItem[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== 'object') continue;
    const { uid, summary, status } = entry as Record<string, unknown>;
    if (typeof uid !== 'string' || !uid || typeof summary !== 'string') continue;
    items.push({ uid, summary: summary.trim(), status: status === 'completed' ? 'completed' : 'needs_action' });
    if (items.length === MAX_ITEMS) break;
  }
  return items;
}

export interface TodoListsEvents {
  items: [entityId: string, items: TodoItem[] | null];
}

interface FollowedList {
  stop: () => void;
  items: TodoItem[] | null;
  /** Home Assistant refused it (no such list, or not loaded yet). */
  failed: boolean;
}

export class TodoLists extends EventEmitter<TodoListsEvents> {
  private readonly lists = new Map<string, FollowedList>();

  constructor(
    private readonly provider: HomeProvider,
    private readonly logger: Logger,
  ) {
    super();
  }

  /** Follows exactly these lists: new ones are subscribed to, ones no longer mapped are let go. */
  follow(entityIds: readonly string[]): void {
    const wanted = new Set(entityIds);
    for (const [entityId, list] of this.lists) {
      if (wanted.has(entityId)) continue;
      list.stop();
      this.lists.delete(entityId);
    }
    for (const entityId of wanted) if (!this.lists.has(entityId)) this.watch(entityId);
  }

  /**
   * Asks again for a list Home Assistant couldn't give, e.g. because Thuis
   * connected while Home Assistant was still starting and the list wasn't
   * loaded yet. Called when its entity reports a state.
   */
  retry(entityId: string): void {
    const list = this.lists.get(entityId);
    if (!list?.failed) return;
    list.stop();
    this.watch(entityId);
  }

  /** The current items of a followed list (null until Home Assistant has sent them). */
  items(entityId: string): TodoItem[] | null {
    return this.lists.get(entityId)?.items ?? null;
  }

  /** Every followed list Home Assistant has sent, for the snapshot. */
  all(): Record<string, TodoItem[]> {
    const out: Record<string, TodoItem[]> = {};
    for (const [entityId, list] of this.lists) if (list.items) out[entityId] = list.items;
    return out;
  }

  stop(): void {
    this.follow([]);
  }

  private watch(entityId: string): void {
    const list: FollowedList = { stop: () => undefined, items: null, failed: false };
    this.lists.set(entityId, list);
    list.stop = this.provider.watchTodo(entityId, (raw) => {
      if (this.lists.get(entityId) !== list) return;
      if (!raw) this.logger.warn({ entityId }, 'Shopping list could not be read');
      list.failed = !raw;
      list.items = raw ? toTodoItems(raw) : null;
      this.emit('items', entityId, list.items);
    });
  }
}
