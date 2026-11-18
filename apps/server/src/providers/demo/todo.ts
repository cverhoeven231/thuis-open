/**
 * The demo's shopping list, like Home Assistant's Shopping list integration:
 * items with a uid, a text and a status, in the order they were added. The
 * entity's state is the number of items still to buy; `todo/item/subscribe`
 * listeners get the whole list after every change.
 */
import { randomUUID } from 'node:crypto';
import { ServiceError } from '../../errors';
import type { DemoWorld } from './world';

export const TODO_ENTITY_ID = 'todo.shopping_list';

interface DemoItem {
  uid: string;
  summary: string;
  status: 'needs_action' | 'completed';
}

const START: Array<[string, DemoItem['status']]> = [
  ['Milk', 'needs_action'],
  ['Coffee beans', 'needs_action'],
  ['Bread', 'needs_action'],
  ['Apples', 'needs_action'],
  ['Eggs', 'completed'],
  ['Cheese', 'completed'],
  ['Bananas', 'completed'],
  ['Dish soap', 'completed'],
  ['Toilet paper', 'completed'],
];

export class DemoTodo {
  private items: DemoItem[] = START.map(([summary, status]) => ({ uid: randomUUID().replace(/-/g, ''), summary, status }));
  private readonly listeners = new Set<(items: DemoItem[]) => void>();

  constructor(private readonly world: DemoWorld) {
    this.publish();
  }

  has(entityId: string): boolean {
    return entityId === TODO_ENTITY_ID;
  }

  /** Like `todo/item/subscribe`: the list right away (just after, as Home Assistant does), then after every change. */
  watch(listener: (items: DemoItem[]) => void): () => void {
    this.listeners.add(listener);
    queueMicrotask(() => this.listeners.has(listener) && listener(this.copy()));
    return () => this.listeners.delete(listener);
  }

  handle(service: string, data: Record<string, unknown>): void {
    switch (service) {
      case 'add_item':
        this.items.push({ uid: randomUUID().replace(/-/g, ''), summary: String(data.item), status: 'needs_action' });
        break;
      case 'update_item': {
        const item = this.find(String(data.item));
        if (data.status === 'needs_action' || data.status === 'completed') item.status = data.status;
        if (typeof data.rename === 'string') item.summary = data.rename;
        break;
      }
      case 'remove_item': {
        const gone = new Set((Array.isArray(data.item) ? data.item : [data.item]).map((i) => this.find(String(i)).uid));
        this.items = this.items.filter((i) => !gone.has(i.uid));
        break;
      }
      case 'remove_completed_items':
        this.items = this.items.filter((i) => i.status !== 'completed');
        break;
      default:
        throw new ServiceError('ha_error', `Action todo.${service} not found`);
    }
    this.publish();
  }

  /** By uid, else by text (as Home Assistant matches). */
  private find(key: string): DemoItem {
    const item = this.items.find((i) => i.uid === key) ?? this.items.find((i) => i.summary === key);
    if (!item) throw new ServiceError('ha_error', `Item not found: ${key}`);
    return item;
  }

  private copy(): DemoItem[] {
    return this.items.map((i) => ({ ...i }));
  }

  private publish(): void {
    this.world.set(TODO_ENTITY_ID, String(this.items.filter((i) => i.status === 'needs_action').length), {
      friendly_name: 'Shopping list',
      supported_features: 15,
    });
    for (const listener of this.listeners) listener(this.copy());
  }
}
