import { describe, expect, it } from 'vitest';
import { silentLogger } from '../src/logger';
import type { HomeProvider } from '../src/providers/types';
import { TodoLists, toTodoItems } from '../src/todo/lists';

/** A provider that only follows to-do lists, driven by the test. */
function fakeProvider() {
  const watching = new Map<string, (items: unknown[] | null) => void>();
  let started = 0;
  const provider = {
    watchTodo(entityId: string, onItems: (items: unknown[] | null) => void) {
      started += 1;
      watching.set(entityId, onItems);
      return () => watching.delete(entityId);
    },
  } as unknown as HomeProvider;
  return { provider, watching, started: () => started };
}

describe('TodoLists', () => {
  it('passes on only uid, text and status, and skips what it cannot use', () => {
    expect(
      toTodoItems([
        { uid: 'a', summary: ' Milk ', status: 'needs_action', due: '2026-10-13', description: 'semi-skimmed' },
        { uid: 'b', summary: 'Cheese', status: 'completed' },
        { summary: 'zonder uid', status: 'needs_action' },
        null,
      ]),
    ).toEqual([
      { uid: 'a', summary: 'Milk', status: 'needs_action' },
      { uid: 'b', summary: 'Cheese', status: 'completed' },
    ]);
  });

  it('follows exactly the mapped lists', () => {
    const { provider, watching } = fakeProvider();
    const lists = new TodoLists(provider, silentLogger);
    const seen: Array<[string, unknown]> = [];
    lists.on('items', (id, items) => seen.push([id, items]));
    lists.follow(['todo.a', 'todo.b']);
    watching.get('todo.a')!([{ uid: '1', summary: 'Milk', status: 'needs_action' }]);
    expect(lists.all()).toEqual({ 'todo.a': [{ uid: '1', summary: 'Milk', status: 'needs_action' }] });
    lists.follow(['todo.b']);
    expect([...watching.keys()]).toEqual(['todo.b']);
    expect(lists.items('todo.a')).toBeNull();
    expect(seen).toHaveLength(1);
  });

  it('asks again for a list Home Assistant could not give yet, once its entity shows up', () => {
    const { provider, watching, started } = fakeProvider();
    const lists = new TodoLists(provider, silentLogger);
    lists.follow(['todo.a']);
    lists.retry('todo.a'); // not failed: nothing happens
    expect(started()).toBe(1);
    watching.get('todo.a')!(null);
    lists.retry('todo.a');
    expect(started()).toBe(2);
    watching.get('todo.a')!([{ uid: '1', summary: 'Bread', status: 'needs_action' }]);
    expect(lists.items('todo.a')).toHaveLength(1);
  });
});
