import type { TodoItem } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { addIntent, NO_PENDING, settle, shoppingView } from '../features/shopping/model';

const ITEMS: TodoItem[] = [
  { uid: 'm', summary: 'Melk', status: 'needs_action' },
  { uid: 'k', summary: 'kaas', status: 'completed' },
  { uid: 'b', summary: 'Brood', status: 'needs_action' },
  { uid: 'a', summary: 'Afwasmiddel', status: 'completed' },
];

const summaries = (rows: Array<{ summary: string }>) => rows.map((r) => r.summary);

describe('shopping list', () => {
  it('shows what is needed in Home Assistant’s order and what was bought alphabetically', () => {
    const view = shoppingView(ITEMS, NO_PENDING);
    expect(summaries(view.open)).toEqual(['Melk', 'Brood']);
    expect(summaries(view.bought)).toEqual(['Afwasmiddel', 'kaas']);
  });

  it('knows what typing something means: already there, back on the list, or new', () => {
    expect(addIntent(ITEMS, ' melk ')).toEqual({ kind: 'present', uid: 'm' });
    expect(addIntent(ITEMS, 'Kaas')).toEqual({ kind: 'reopen', uid: 'k' });
    expect(addIntent(ITEMS, 'Halfvolle   melk')).toEqual({ kind: 'new', summary: 'Halfvolle melk' });
    expect(addIntent(ITEMS, '   ')).toBeNull();
  });

  it('shows changes on their way, and keeps a ticked-off item a moment longer', () => {
    const pending = { status: { m: 'completed' as const, k: 'needs_action' as const }, adds: [{ id: 'x', summary: 'Eieren' }], clearing: false };
    const view = shoppingView(ITEMS, pending, new Set(['m']));
    expect(view.open.map((r) => [r.summary, r.done, r.pending])).toEqual([
      ['Melk', true, true],
      ['kaas', false, true],
      ['Brood', false, false],
      ['Eieren', false, true],
    ]);
    expect(summaries(view.bought)).toEqual(['Afwasmiddel']);
    // Without lingering it has moved to what was bought.
    expect(summaries(shoppingView(ITEMS, pending).bought)).toEqual(['Afwasmiddel', 'Melk']);
    expect(shoppingView(ITEMS, { ...NO_PENDING, clearing: true }).bought).toEqual([]);
  });

  it('drops pending changes once Home Assistant’s list shows them', () => {
    const pending = { status: { m: 'completed' as const, b: 'completed' as const }, adds: [{ id: 'x', summary: 'Eieren' }], clearing: true };
    const now: TodoItem[] = [
      { uid: 'm', summary: 'Melk', status: 'completed' },
      { uid: 'b', summary: 'Brood', status: 'needs_action' },
      { uid: 'e', summary: 'eieren', status: 'needs_action' },
    ];
    expect(settle(pending, now)).toEqual({ status: { b: 'completed' }, adds: [], clearing: true });
    expect(settle(pending, now.filter((i) => i.uid !== 'b' && i.status !== 'completed'))).toEqual(NO_PENDING);
    // Nothing settled: the same object, so nothing re-renders.
    const waiting = { ...NO_PENDING, adds: [{ id: 'y', summary: 'Thee' }] };
    expect(settle(waiting, ITEMS)).toBe(waiting);
  });
});
