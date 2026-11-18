import type { TodoItem } from '@thuis/shared';
import { currentLocale } from '../../i18n';

/*
 * The shopping list as the widget shows it: what's still needed (in Home
 * Assistant's order) and what was bought before (to put back with one tap),
 * with the changes still on their way to Home Assistant already applied.
 * Pure functions; the hook keeps the pending changes.
 */

export interface PendingChanges {
  /** uid → the status asked for, until Home Assistant's list shows it. */
  status: Record<string, TodoItem['status']>;
  /** Texts being added, until they're on the list. */
  adds: Array<{ id: string; summary: string }>;
  /** Clearing what was bought, until it's gone. */
  clearing: boolean;
}

export const NO_PENDING: PendingChanges = { status: {}, adds: [], clearing: false };

export interface ShoppingRow {
  /** The item's uid, or the pending add's id. */
  key: string;
  uid: string | null;
  summary: string;
  /** Ticked off (still shown for a moment, so it can be undone). */
  done: boolean;
  pending: boolean;
}

export interface ShoppingView {
  open: ShoppingRow[];
  /** Bought before, alphabetically. */
  bought: ShoppingRow[];
}

/** For comparing texts: "  Semi-skimmed  Milk" and "semi-skimmed milk" are the same thing. */
export const sameText = (a: string, b: string) => {
  const locale = currentLocale();
  return tidy(a).toLocaleLowerCase(locale) === tidy(b).toLocaleLowerCase(locale);
};

export const tidy = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * What adding this text means: nothing (it's already on the list), putting a
 * bought item back, or a new item.
 */
export function addIntent(items: readonly TodoItem[], text: string): { kind: 'present'; uid: string } | { kind: 'reopen'; uid: string } | { kind: 'new'; summary: string } | null {
  const summary = tidy(text);
  if (!summary) return null;
  const open = items.find((i) => i.status === 'needs_action' && sameText(i.summary, summary));
  if (open) return { kind: 'present', uid: open.uid };
  const bought = items.find((i) => i.status === 'completed' && sameText(i.summary, summary));
  if (bought) return { kind: 'reopen', uid: bought.uid };
  return { kind: 'new', summary };
}

/**
 * @param lingering uids ticked off a moment ago: they stay among the open
 *   items (struck through) for a little while.
 */
export function shoppingView(items: readonly TodoItem[], pending: PendingChanges, lingering: ReadonlySet<string> = new Set()): ShoppingView {
  const open: ShoppingRow[] = [];
  const bought: ShoppingRow[] = [];
  for (const item of items) {
    const status = pending.status[item.uid] ?? item.status;
    const row: ShoppingRow = { key: item.uid, uid: item.uid, summary: item.summary, done: status === 'completed', pending: item.uid in pending.status };
    if (status === 'needs_action' || lingering.has(item.uid)) open.push(row);
    else if (!pending.clearing) bought.push(row);
  }
  for (const add of pending.adds) {
    if (!open.some((r) => !r.done && sameText(r.summary, add.summary))) {
      open.push({ key: add.id, uid: null, summary: add.summary, done: false, pending: true });
    }
  }
  const locale = currentLocale();
  bought.sort((a, b) => a.summary.localeCompare(b.summary, locale, { sensitivity: 'base' }));
  return { open, bought };
}

/** The pending changes Home Assistant's list now shows (or that no longer apply) are dropped. */
export function settle(pending: PendingChanges, items: readonly TodoItem[]): PendingChanges {
  const byUid = new Map(items.map((i) => [i.uid, i]));
  const status: PendingChanges['status'] = {};
  for (const [uid, wanted] of Object.entries(pending.status)) {
    const item = byUid.get(uid);
    if (item && item.status !== wanted) status[uid] = wanted;
  }
  const adds = pending.adds.filter((a) => !items.some((i) => i.status === 'needs_action' && sameText(i.summary, a.summary)));
  const clearing = pending.clearing && items.some((i) => i.status === 'completed');
  const unchanged =
    Object.keys(status).length === Object.keys(pending.status).length && adds.length === pending.adds.length && clearing === pending.clearing;
  return unchanged ? pending : { status, adds, clearing };
}
