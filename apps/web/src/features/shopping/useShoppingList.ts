import { todoCaps, type TodoItem } from '@thuis/shared';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { runCommand } from '../../state/commands';
import { useCanControl, useEntity } from '../../state/hooks';
import { newId } from '../../state/socket';
import { useApp } from '../../state/store';
import { addIntent, NO_PENDING, settle, shoppingView, type PendingChanges } from './model';

/** A ticked-off item stays in the list, struck through, this long (so a mistaken tap can be undone). */
const LINGER_MS = 1600;
/** After Home Assistant accepted a change, wait this long for the list to show it, then trust the list. */
const CONFIRM_MS = 8000;
/** An item that was already on the list lights up this long. */
const FLASH_MS = 1200;

/**
 * One mapped shopping list: its items as Home Assistant reports them, with
 * changes that are on their way shown already (and dropped again when Home
 * Assistant refuses them or never shows them), and what can be done with it.
 */
export function useShoppingList(entityId: string, label: string) {
  const items = useApp((s) => s.todo[entityId]) as TodoItem[] | undefined;
  const { entity } = useEntity(entityId);
  const canControl = useCanControl();
  const caps = todoCaps(entity);
  const [pending, setPending] = useState<PendingChanges>(NO_PENDING);
  const [lingering, setLingering] = useState<ReadonlySet<string>>(new Set());
  const [flash, setFlash] = useState<string | null>(null);
  const timers = useRef(new Set<number>());

  useEffect(() => {
    if (items) setPending((p) => settle(p, items));
  }, [items]);
  useEffect(() => {
    const all = timers.current;
    return () => all.forEach((t) => window.clearTimeout(t));
  }, []);

  const later = useCallback((ms: number, run: () => void) => {
    const t = window.setTimeout(() => {
      timers.current.delete(t);
      run();
    }, ms);
    timers.current.add(t);
  }, []);

  const unlinger = useCallback((uid: string) => {
    setLingering((s) => {
      if (!s.has(uid)) return s;
      const next = new Set(s);
      next.delete(uid);
      return next;
    });
  }, []);

  const setStatus = useCallback(
    async (uid: string, status: TodoItem['status']) => {
      const drop = () =>
        setPending((p) => {
          if (p.status[uid] !== status) return p;
          const { [uid]: _, ...rest } = p.status;
          return { ...p, status: rest };
        });
      setPending((p) => ({ ...p, status: { ...p.status, [uid]: status } }));
      if (status === 'completed') {
        setLingering((s) => new Set(s).add(uid));
        later(LINGER_MS, () => unlinger(uid));
      } else {
        unlinger(uid);
      }
      const result = await runCommand({ action: 'todo.update_item', entityIds: [entityId], data: { item: uid, status } }, { label });
      if (result.ok) later(CONFIRM_MS, drop);
      else {
        drop();
        unlinger(uid);
      }
    },
    [entityId, label, later, unlinger],
  );

  /** Adds what was typed; something already on the list lights up, something bought before is put back. */
  const add = useCallback(
    async (text: string) => {
      const intent = addIntent(items ?? [], text);
      if (!intent) return;
      if (intent.kind === 'present') {
        setFlash(intent.uid);
        later(FLASH_MS, () => setFlash((f) => (f === intent.uid ? null : f)));
        return;
      }
      if (intent.kind === 'reopen') return setStatus(intent.uid, 'needs_action');
      const id = newId();
      const drop = () => setPending((p) => ({ ...p, adds: p.adds.filter((a) => a.id !== id) }));
      setPending((p) => ({ ...p, adds: [...p.adds, { id, summary: intent.summary }] }));
      const result = await runCommand({ action: 'todo.add_item', entityIds: [entityId], data: { item: intent.summary } }, { label });
      if (result.ok) later(CONFIRM_MS, drop);
      else drop();
    },
    [items, entityId, label, later, setStatus],
  );

  const clearBought = useCallback(async () => {
    setPending((p) => ({ ...p, clearing: true }));
    const result = await runCommand({ action: 'todo.remove_completed_items', entityIds: [entityId] }, { label });
    const stop = () => setPending((p) => (p.clearing ? { ...p, clearing: false } : p));
    if (result.ok) later(CONFIRM_MS, stop);
    else stop();
  }, [entityId, label, later]);

  const view = useMemo(() => shoppingView(items ?? [], pending, lingering), [items, pending, lingering]);

  const available = !!entity && entity.state !== 'unavailable';
  return { loaded: !!items, available, view, flash, canControl, caps, add, setStatus, clearBought };
}
