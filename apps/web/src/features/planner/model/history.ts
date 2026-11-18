/**
 * Undo and redo over whole-plan snapshots. Plans are immutable and edits share
 * everything they don't change, so a hundred snapshots cost little.
 *
 * A drag shows its result live with `replace` (no history) and is recorded
 * once at the end with `record(base)`, so one drag is one undo step.
 */
export const HISTORY_LIMIT = 100;

export interface History<T> {
  past: T[];
  present: T;
  future: T[];
}

export function createHistory<T>(present: T): History<T> {
  return { past: [], present, future: [] };
}

/** A new present; the old one becomes undoable. Nothing happens when it's the same object. */
export function push<T>(h: History<T>, next: T, limit = HISTORY_LIMIT): History<T> {
  if (next === h.present) return h;
  return { past: [...h.past, h.present].slice(-limit), present: next, future: [] };
}

/** Changes the present without a history step (live drag). */
export function replace<T>(h: History<T>, next: T): History<T> {
  return next === h.present ? h : { ...h, present: next };
}

/** Records a finished drag: `base` (the plan before it) becomes undoable, the present stays. */
export function record<T>(h: History<T>, base: T, limit = HISTORY_LIMIT): History<T> {
  if (base === h.present) return h;
  return { past: [...h.past, base].slice(-limit), present: h.present, future: [] };
}

export function undo<T>(h: History<T>): History<T> {
  const prev = h.past.at(-1);
  if (prev === undefined) return h;
  return { past: h.past.slice(0, -1), present: prev, future: [h.present, ...h.future] };
}

export function redo<T>(h: History<T>): History<T> {
  const next = h.future[0];
  if (next === undefined) return h;
  return { past: [...h.past, h.present], present: next, future: h.future.slice(1) };
}

export const canUndo = <T>(h: History<T>) => h.past.length > 0;
export const canRedo = <T>(h: History<T>) => h.future.length > 0;
