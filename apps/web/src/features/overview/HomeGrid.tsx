import { animate, AnimatePresence, motion, useMotionValue, type MotionValue } from 'motion/react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { useLayoutMode, useReducedMotionPref } from '../../lib/environment';
import { ENTER, EXIT, SPRING, SPRING_SNAPPY } from '../../lib/motion';
import { usePrefs, useUi } from '../../state/ui';
import {
  hideWidget,
  moveWidget,
  normalize,
  resizeWidget,
  showWidget,
  WIDGET_INFO,
  widgetLabel,
  type HomeLayout,
  type WidgetId,
  type WidgetSize,
} from './layout';

/** Hold this long on a widget to start arranging (and pick it up). */
const LONG_PRESS_MS = 450;
/** While arranging, a touch picks a widget up after a short hold, so a quick swipe still scrolls. */
const HOLD_TO_DRAG_MS = 160;
/** More movement than this before the hold ends means scrolling, not picking up. */
const MOVE_TOLERANCE = 10;
/** Near the edge of the list while dragging, it scrolls along. */
const EDGE = 76;
/** Dragging the size handle this far switches between half and full width. */
const RESIZE_STEP = 26;

interface SlotHandle {
  el: HTMLDivElement;
  x: MotionValue<number>;
  y: MotionValue<number>;
}

interface Drag {
  id: WidgetId;
  pointerId: number;
  /** Where in the widget it was picked up. */
  grabX: number;
  grabY: number;
  /** The pointer now. */
  px: number;
  py: number;
  lastTarget: WidgetId | null;
  lastSwap: number;
}

/** A touch that was a long press shouldn't also tap whatever is under it. */
function swallowNextClick() {
  const stop = (e: Event) => {
    e.stopPropagation();
    e.preventDefault();
  };
  window.addEventListener('click', stop, { capture: true, once: true });
  window.setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 700);
}

/** Waits for a hold without moving; `onHold` gets the pointer's position then. Returns a cancel. */
function holdPointer(
  e: React.PointerEvent,
  ms: number,
  onHold: (px: number, py: number) => void,
  onMoveEarly?: (px: number, py: number) => boolean,
) {
  const { pointerId, clientX: sx, clientY: sy } = e;
  let px = sx;
  let py = sy;
  const cancel = () => {
    window.clearTimeout(timer);
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', cancel);
    window.removeEventListener('pointercancel', cancel);
  };
  const move = (ev: PointerEvent) => {
    if (ev.pointerId !== pointerId) return;
    px = ev.clientX;
    py = ev.clientY;
    if (onMoveEarly?.(px - sx, py - sy)) {
      cancel();
      onHold(px, py);
    } else if (Math.hypot(px - sx, py - sy) > MOVE_TOLERANCE) cancel();
  };
  const timer = window.setTimeout(() => {
    cancel();
    onHold(px, py);
  }, ms);
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', cancel);
  window.addEventListener('pointercancel', cancel);
  return cancel;
}

/**
 * The home screen's widgets in two columns, each half or full width. Hold a
 * widget to arrange them, as on an iPhone: they jiggle, and then you drag one
 * to another place (the others make way), switch its width with the handle
 * in its corner (drag or tap), or hide it with −. Hidden widgets come back
 * from the bar on top; "Done" ends it. Every change moves with a layout
 * animation; the arrangement is kept on this device, per layout.
 */
export function HomeGrid({ widgets }: { widgets: Record<WidgetId, () => ReactNode> }) {
  const t = useT();
  const mode = useLayoutMode();
  const stored = usePrefs((s) => s.homeLayouts[mode]);
  const setStored = usePrefs((s) => s.setHomeLayout);
  const layout = useMemo(() => normalize(stored, mode), [stored, mode]);
  const editing = useUi((s) => s.homeEditing);
  const setEditing = useUi((s) => s.setHomeEditing);
  const reduced = useReducedMotionPref();
  const [dragId, setDragId] = useState<WidgetId | null>(null);

  const grid = useRef<HTMLDivElement>(null);
  const slots = useRef(new Map<WidgetId, SlotHandle>());
  const drag = useRef<Drag | null>(null);
  const frame = useRef(0);
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const save = useCallback((next: HomeLayout) => setStored(mode, next), [setStored, mode]);

  /** Keeps the dragged widget under the finger, wherever its place in the grid now is. */
  const place = useCallback(() => {
    const d = drag.current;
    const s = d && slots.current.get(d.id);
    const g = grid.current;
    if (!d || !s || !g) return;
    const box = g.getBoundingClientRect();
    s.x.set(d.px - d.grabX - (box.left + s.el.offsetLeft));
    s.y.set(d.py - d.grabY - (box.top + s.el.offsetTop));
  }, []);

  /** Over another widget: take its place. Uses the layout boxes, not the animating ones, so nothing flips back and forth. */
  const hitTest = useCallback(() => {
    const d = drag.current;
    const g = grid.current;
    if (!d || !g) return;
    const box = g.getBoundingClientRect();
    for (const [id, s] of slots.current) {
      if (id === d.id || !s.el.offsetWidth) continue;
      const left = box.left + s.el.offsetLeft;
      const top = box.top + s.el.offsetTop;
      if (d.px < left || d.px > left + s.el.offsetWidth || d.py < top || d.py > top + s.el.offsetHeight) continue;
      const now = performance.now();
      if (d.lastTarget === id && now - d.lastSwap < 400) return;
      d.lastTarget = id;
      d.lastSwap = now;
      save(
        moveWidget(
          layoutRef.current,
          d.id,
          layoutRef.current.items.findIndex((x) => x.id === id),
        ),
      );
      return;
    }
  }, [save]);

  // After a move the dragged widget has a new place in the grid: correct its offset before it's drawn.
  useLayoutEffect(place, [layout, place]);

  const endDrag = useCallback(() => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    cancelAnimationFrame(frame.current);
    const s = slots.current.get(d.id);
    if (s) {
      animate(s.x, 0, SPRING);
      animate(s.y, 0, SPRING);
    }
    setDragId(null);
  }, []);

  const startDrag = useCallback(
    (id: WidgetId, pointerId: number, px: number, py: number) => {
      const s = slots.current.get(id);
      const g = grid.current;
      if (!s || !g || drag.current) return;
      const box = g.getBoundingClientRect();
      const left = box.left + s.el.offsetLeft + s.x.get();
      const top = box.top + s.el.offsetTop + s.y.get();
      drag.current = { id, pointerId, grabX: px - left, grabY: py - top, px, py, lastTarget: null, lastSwap: 0 };
      setDragId(id);
      navigator.vibrate?.(8);

      const move = (e: PointerEvent) => {
        const d = drag.current;
        if (!d || e.pointerId !== d.pointerId) return;
        d.px = e.clientX;
        d.py = e.clientY;
        place();
        hitTest();
      };
      const up = (e: PointerEvent) => {
        if (drag.current && e.pointerId !== drag.current.pointerId) return;
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('pointercancel', up);
        endDrag();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('pointercancel', up);

      // Scroll along near the top and bottom edge of the list.
      const scroller = g.closest<HTMLElement>('.panel__scroll');
      const tick = () => {
        const d = drag.current;
        if (!d) return;
        if (scroller) {
          const r = scroller.getBoundingClientRect();
          const v =
            d.py < r.top + EDGE
              ? -((r.top + EDGE - d.py) / EDGE) * 14
              : d.py > r.bottom - EDGE
                ? ((d.py - (r.bottom - EDGE)) / EDGE) * 14
                : 0;
          if (v) {
            const before = scroller.scrollTop;
            scroller.scrollTop += v;
            if (scroller.scrollTop !== before) {
              place();
              hitTest();
            }
          }
        }
        frame.current = requestAnimationFrame(tick);
      };
      frame.current = requestAnimationFrame(tick);
    },
    [place, hitTest, endDrag],
  );

  // While dragging, a finger moves the widget, not the page.
  useEffect(() => {
    const block = (e: TouchEvent) => {
      if (drag.current) e.preventDefault();
    };
    document.addEventListener('touchmove', block, { passive: false });
    return () => document.removeEventListener('touchmove', block);
  }, []);

  useEffect(() => {
    if (!editing) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setEditing(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [editing, setEditing]);

  const register = useCallback((id: WidgetId, handle: SlotHandle | null) => {
    if (handle) slots.current.set(id, handle);
    else slots.current.delete(id);
  }, []);

  /** Not arranging yet: a long press starts it, with this widget already picked up. */
  const onPressStart = (id: WidgetId) => (e: React.PointerEvent) => {
    if (editing || (e.pointerType === 'mouse' && e.button !== 0)) return;
    holdPointer(e, LONG_PRESS_MS, (px, py) => {
      swallowNextClick();
      setEditing(true);
      startDrag(id, e.pointerId, px, py);
    });
  };

  /** Arranging: a mouse picks up on moving, a finger after a short hold. */
  const onShieldDown = (id: WidgetId) => (e: React.PointerEvent) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (e.pointerType === 'mouse') e.preventDefault();
    holdPointer(
      e,
      e.pointerType === 'mouse' ? 60_000 : HOLD_TO_DRAG_MS,
      (px, py) => startDrag(id, e.pointerId, px, py),
      e.pointerType === 'mouse' ? (dx, dy) => Math.hypot(dx, dy) > 4 : undefined,
    );
  };

  return (
    <>
      <div
        ref={grid}
        className={`home-grid${editing ? ' is-editing' : ''}${reduced ? ' is-still' : ''}`}
        onClick={(e) => editing && e.target === e.currentTarget && setEditing(false)}
      >
        {layout.items.map((item, i) => (
          <Slot
            key={item.id}
            id={item.id}
            size={item.size}
            index={i}
            editing={editing}
            dragging={dragId === item.id}
            reduced={reduced}
            register={register}
            onPressStart={onPressStart(item.id)}
            onShieldDown={onShieldDown(item.id)}
            onResize={(size) => save(resizeWidget(layoutRef.current, item.id, size))}
            onRemove={() => save(hideWidget(layout, item.id))}
          >
            {widgets[item.id]()}
          </Slot>
        ))}
      </div>
      <AnimatePresence initial={false}>
        {editing && (
          <motion.div
            key="edit-bar"
            className="home-edit-bar"
            initial={reduced ? { opacity: 0 } : { opacity: 0, transform: 'translateY(8px)' }}
            animate={{ opacity: 1, transform: 'translateY(0px)', transition: ENTER }}
            exit={{ opacity: 0, transition: EXIT }}
          >
            <div className="home-edit-bar__hidden">
              {layout.hidden.length ? (
                layout.hidden.map((id) => (
                  <motion.button
                    key={id}
                    layout
                    type="button"
                    className="home-edit-bar__add"
                    onClick={() => save(showWidget(layout, id, mode))}
                    transition={SPRING_SNAPPY}
                  >
                    <Icon name="plus" size={15} />
                    {t(widgetLabel(id))}
                  </motion.button>
                ))
              ) : (
                <span className="home-edit-bar__hint">{t('overview.arrange.dragHint')}</span>
              )}
            </div>
            <button type="button" className="home-edit-bar__reset" onClick={() => setStored(mode, null)} disabled={!stored}>
              {t('overview.arrange.reset')}
            </button>
            <button type="button" className="home-edit-bar__done" onClick={() => setEditing(false)}>
              {t('common.done')}
            </button>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

function Slot({
  id,
  size,
  index,
  editing,
  dragging,
  reduced,
  register,
  onPressStart,
  onShieldDown,
  onResize,
  onRemove,
  children,
}: {
  id: WidgetId;
  size: WidgetSize;
  index: number;
  editing: boolean;
  dragging: boolean;
  reduced: boolean;
  register: (id: WidgetId, handle: SlotHandle | null) => void;
  onPressStart: (e: React.PointerEvent) => void;
  onShieldDown: (e: React.PointerEvent) => void;
  onResize: (size: WidgetSize) => void;
  onRemove: () => void;
  children: ReactNode;
}) {
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const ref = useRef<HTMLDivElement>(null);
  const t = useT();
  const info = WIDGET_INFO[id];
  const name = t(widgetLabel(id));
  useLayoutEffect(() => {
    register(id, { el: ref.current!, x, y });
    return () => register(id, null);
  }, [id, register, x, y]);
  const other: WidgetSize = size === 'half' ? 'full' : 'half';
  const dragged = useRef(false);
  // The size handle: dragged outward (right or down) it grows, inward it shrinks; a tap switches.
  const onResizeDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const { pointerId, clientX: sx, clientY: sy } = e;
    dragged.current = false;
    const move = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId || dragged.current) return;
      const d = ev.clientX - sx + (ev.clientY - sy);
      if ((size === 'half' && d > RESIZE_STEP) || (size === 'full' && d < -RESIZE_STEP)) {
        dragged.current = true;
        navigator.vibrate?.(6);
        onResize(other);
      }
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  };

  // The dragged widget follows the finger exactly; the others make way smoothly.
  const transition = { layout: dragging || reduced ? { duration: 0 } : SPRING };

  return (
    <motion.div
      ref={ref}
      layout
      className={`widget-slot widget-slot--${size}${dragging ? ' is-dragging' : ''}`}
      style={{ x, y, '--jiggle-delay': `${(index % 3) * -0.09}s` } as unknown as React.CSSProperties}
      transition={transition}
      onPointerDownCapture={onPressStart}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* The glass grows and shrinks (corners kept round); the content takes its new size at once, so nothing is stretched. */}
      <motion.div layout className="widget-slot__card" style={{ borderRadius: 24 }} transition={transition}>
        <motion.div layout="position" className="widget-slot__body" transition={transition}>
          {children}
          {editing && (
            <div className="widget-slot__placeholder">
              <strong>{name}</strong>
              <span>{t('overview.arrange.nothingNow')}</span>
            </div>
          )}
        </motion.div>
      </motion.div>
      {editing && <div className="widget-slot__shield" onPointerDown={onShieldDown} aria-hidden="true" />}
      <AnimatePresence>
        {editing && (
          <motion.button
            key="remove"
            type="button"
            className="widget-slot__remove"
            aria-label={t('overview.arrange.hide', { name })}
            initial={{ opacity: 0, transform: 'scale(0.5)' }}
            animate={{ opacity: 1, transform: 'scale(1)', transition: SPRING_SNAPPY }}
            exit={{ opacity: 0, transform: 'scale(0.5)', transition: EXIT }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={onRemove}
          >
            <Icon name="minus" size={14} strokeWidth={3} />
          </motion.button>
        )}
        {editing && info.sizes.length > 1 && (
          <motion.button
            key="resize"
            type="button"
            className="widget-slot__resize"
            aria-label={t(size === 'half' ? 'overview.arrange.wider' : 'overview.arrange.narrower', { name })}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1, transition: ENTER }}
            exit={{ opacity: 0, transition: EXIT }}
            onPointerDown={onResizeDown}
            onClick={() => {
              if (dragged.current) dragged.current = false;
              else onResize(other);
            }}
          />
        )}
      </AnimatePresence>
    </motion.div>
  );
}
