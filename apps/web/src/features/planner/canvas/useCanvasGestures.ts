/**
 * Pointer, wheel and trackpad input for the canvas.
 *
 * - One finger, the mouse or a pen goes to the active tool (tools.ts).
 * - Two fingers pan and pinch; a tool press in progress is cancelled.
 * - Middle mouse, or Space held, drags the view; the wheel zooms at the
 *   pointer (a trackpad pinch arrives as ctrl+wheel in Chrome and as gesture
 *   events in Safari).
 *
 * Listeners are native (not React) so the wheel can be non-passive and
 * pointer moves don't render anything except what the stores change.
 */
import { useEffect, type RefObject } from 'react';
import type { Point } from '@thuis/shared';
import { panBy, snapStep, toPlan, zoomAt, type View } from '../model/view';
import { useView } from '../store';
import { activeHandler, pointerLeft, type PointerInfo, type Session } from './tools';

const DRAG_PX = { mouse: 4, touch: 9 };
const REACH_PX = { mouse: 11, touch: 24 };
const DOUBLE_MS = 380;

/** True while the space bar is held (pan with the mouse). */
let spaceHeld = false;
export function setSpaceHeld(held: boolean) {
  spaceHeld = held;
}

export function useCanvasGestures(ref: RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    const pointers = new Map<number, Point>();
    let mode: 'idle' | 'tool' | 'pan' | 'pinch' = 'idle';
    let session: Session | null = null;
    let press: { id: number; screen: Point; touch: boolean; dragged: boolean } | null = null;
    let panStart: { view: View; screen: Point } | null = null;
    let pinchStart: { view: View; distance: number; anchor: Point } | null = null;
    let lastTap: { time: number; screen: Point } | null = null;
    let gestureStart: View | null = null;

    const local = (e: { clientX: number; clientY: number }): Point => {
      const r = el.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top];
    };

    const info = (e: PointerEvent, double = false): PointerInfo => {
      const { view, size } = useView.getState();
      const screen = local(e);
      const touch = e.pointerType !== 'mouse';
      return {
        screen,
        plan: toPlan(view, size, screen),
        free: e.shiftKey || e.altKey,
        touch,
        tolerance: (touch ? REACH_PX.touch : REACH_PX.mouse) / view.scale,
        grid: snapStep(view.scale),
        double,
      };
    };

    const setView = (view: View) => useView.setState({ view });

    const twoFingers = () => {
      const [p, q] = [...pointers.values()];
      return { p: p!, q: q!, distance: Math.hypot(q![0] - p![0], q![1] - p![1]), mid: [(p![0] + q![0]) / 2, (p![1] + q![1]) / 2] as Point };
    };

    const startPinch = () => {
      const { view, size } = useView.getState();
      const { distance, mid } = twoFingers();
      pinchStart = { view, distance: Math.max(distance, 1), anchor: toPlan(view, size, mid) };
      mode = 'pinch';
    };

    const onDown = (e: PointerEvent) => {
      const screen = local(e);
      pointers.set(e.pointerId, screen);
      el.setPointerCapture?.(e.pointerId);
      if (e.pointerType === 'touch' && pointers.size === 2) {
        if (mode === 'tool' && session) session.cancel();
        session = null;
        press = null;
        startPinch();
        return;
      }
      if (pointers.size > 1) return;
      e.preventDefault();
      if (e.button === 1 || (spaceHeld && e.pointerType === 'mouse')) {
        mode = 'pan';
        panStart = { view: useView.getState().view, screen };
        return;
      }
      if (e.button !== 0) return;
      const touch = e.pointerType !== 'mouse';
      session = activeHandler().down(info(e));
      press = { id: e.pointerId, screen, touch, dragged: false };
      if (session) mode = 'tool';
      else {
        mode = 'pan';
        panStart = { view: useView.getState().view, screen };
      }
    };

    const onMove = (e: PointerEvent) => {
      if (!pointers.has(e.pointerId)) {
        if (e.pointerType === 'mouse' && mode === 'idle' && !spaceHeld) activeHandler().hover?.(info(e));
        return;
      }
      const screen = local(e);
      pointers.set(e.pointerId, screen);
      if (mode === 'pinch' && pinchStart && pointers.size >= 2) {
        const { size } = useView.getState();
        const { distance, mid } = twoFingers();
        const zoomed = zoomAt(pinchStart.view, size, mid, distance / pinchStart.distance);
        // Keep the plan point that was between the fingers between them.
        const now = toPlan(zoomed, size, mid);
        setView({ scale: zoomed.scale, cx: zoomed.cx + pinchStart.anchor[0] - now[0], cy: zoomed.cy + pinchStart.anchor[1] - now[1] });
        return;
      }
      if (mode === 'pan' && panStart) {
        setView(panBy(panStart.view, screen[0] - panStart.screen[0], screen[1] - panStart.screen[1]));
        return;
      }
      if (mode === 'tool' && session && press && e.pointerId === press.id) {
        if (!press.dragged && Math.hypot(screen[0] - press.screen[0], screen[1] - press.screen[1]) > (press.touch ? DRAG_PX.touch : DRAG_PX.mouse)) {
          press.dragged = true;
          if (session.panOnDrag) {
            session = null;
            mode = 'pan';
            panStart = { view: useView.getState().view, screen: press.screen };
            setView(panBy(panStart.view, screen[0] - panStart.screen[0], screen[1] - panStart.screen[1]));
            return;
          }
        }
        session.move(info(e), press.dragged);
      }
    };

    const end = (e: PointerEvent, cancelled: boolean) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.delete(e.pointerId);
      if (mode === 'tool' && session && press && e.pointerId === press.id) {
        if (cancelled) session.cancel();
        else {
          const screen = local(e);
          const now = performance.now();
          const double = !press.dragged && !!lastTap && now - lastTap.time < DOUBLE_MS && Math.hypot(screen[0] - lastTap.screen[0], screen[1] - lastTap.screen[1]) < 14;
          lastTap = press.dragged || double ? null : { time: now, screen };
          session.up(info(e, double), press.dragged);
        }
        session = null;
        press = null;
      }
      if (pointers.size === 0) {
        mode = 'idle';
        panStart = null;
        pinchStart = null;
      } else if (mode === 'pinch' && pointers.size === 1) {
        // One finger left after a pinch: keep panning with it rather than starting a tool.
        const [screen] = [...pointers.values()];
        mode = 'pan';
        panStart = { view: useView.getState().view, screen: screen! };
      }
    };

    const onUp = (e: PointerEvent) => end(e, false);
    const onCancel = (e: PointerEvent) => end(e, true);

    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { view, size } = useView.getState();
      const lines = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
      const dy = e.deltaY * lines;
      // Pinch (ctrl+wheel) sends small deltas; a mouse wheel sends big steps.
      const factor = Math.exp(-dy * (e.ctrlKey ? 0.012 : 0.0022));
      setView(zoomAt(view, size, local(e), factor));
    };

    // Safari's trackpad pinch (not sent as ctrl+wheel there). Touch pinches go through pointers.
    type GestureEvent = UIEvent & { scale: number; clientX: number; clientY: number };
    const onGestureStart = (e: Event) => {
      e.preventDefault();
      if (pointers.size === 0) gestureStart = useView.getState().view;
    };
    const onGestureChange = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEvent;
      if (!gestureStart || pointers.size > 0) return;
      const { size } = useView.getState();
      setView(zoomAt(gestureStart, size, local(g), g.scale));
    };
    const onGestureEnd = (e: Event) => {
      e.preventDefault();
      gestureStart = null;
    };
    const onLeave = (e: PointerEvent) => {
      if (e.pointerType === 'mouse' && mode === 'idle') pointerLeft();
    };
    const onContextMenu = (e: Event) => e.preventDefault();

    el.addEventListener('pointerdown', onDown);
    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onUp);
    el.addEventListener('pointercancel', onCancel);
    el.addEventListener('pointerleave', onLeave);
    el.addEventListener('wheel', onWheel, { passive: false });
    el.addEventListener('gesturestart', onGestureStart);
    el.addEventListener('gesturechange', onGestureChange);
    el.addEventListener('gestureend', onGestureEnd);
    el.addEventListener('contextmenu', onContextMenu);
    return () => {
      el.removeEventListener('pointerdown', onDown);
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onUp);
      el.removeEventListener('pointercancel', onCancel);
      el.removeEventListener('pointerleave', onLeave);
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('gesturestart', onGestureStart);
      el.removeEventListener('gesturechange', onGestureChange);
      el.removeEventListener('gestureend', onGestureEnd);
      el.removeEventListener('contextmenu', onContextMenu);
    };
  }, [ref]);
}
