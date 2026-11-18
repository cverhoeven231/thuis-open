/**
 * What each tool does with the pointer. The gesture layer (useCanvasGestures)
 * turns raw pointer events into these calls: `hover` for a mouse moving
 * without a button, `down` to start, and the returned session for the rest of
 * that press. Pinch and pan are handled there, never here.
 */
import { PLAN_DEFAULTS, wallLength, type PlanFloor, type Point } from '@thuis/shared';
import * as edit from '../model/edit';
import { add, dist, mul, normalize, projectOnLine, roundTo, samePoint, sub, tidy } from '../model/geometry';
import { hitTest } from '../model/hit';
import { placeOpening, slideOpening, snapPoint, type SnapResult } from '../model/snap';
import { parseLength } from '../model/format';
import {
  addBoxRoom,
  addChainWall,
  cancelGesture,
  currentFloor,
  deleteHit,
  draftPlan,
  finishGesture,
  isOpeningTool,
  placeOpeningAt,
  preview,
  resetDraft,
  roomAt,
  roomFromPolygon,
  say,
  select,
  useDraft,
  useEditor,
} from '../store';

export interface PointerInfo {
  /** Plan point under the pointer (unsnapped). */
  plan: Point;
  screen: Point;
  /** Shift or Alt: draw without angle and grid snapping. */
  free: boolean;
  touch: boolean;
  /** Snap and hit reach, metres. */
  tolerance: number;
  /** Snap step, metres. */
  grid: number;
  /** Second tap/click in a row at the same spot. */
  double: boolean;
}

export interface Session {
  move(p: PointerInfo, dragged: boolean): void;
  up(p: PointerInfo, dragged: boolean): void;
  /** A second finger came down: undo whatever the press changed. */
  cancel(): void;
  /** Dragging this press pans the view instead (empty space with the select tool). */
  panOnDrag?: boolean;
}

export interface ToolHandler {
  hover?(p: PointerInfo): void;
  down(p: PointerInfo): Session | null;
}

const draft = useDraft.getState;
const setDraft = useDraft.setState;
const noop = () => {};

function floorNow(): PlanFloor | null {
  return currentFloor() ?? null;
}

/** A tap that does `onTap` and pans when dragged. */
function tapSession(onTap: (p: PointerInfo) => void): Session {
  return { panOnDrag: true, move: noop, up: (p, dragged) => !dragged && onTap(p), cancel: noop };
}

// --- walls -------------------------------------------------------------------------

function snapForChain(p: PointerInfo, floor: PlanFloor, extra: Point[] = []): SnapResult {
  const chain = draft().chain;
  return snapPoint(p.plan, { walls: floor.walls, points: [...chain, ...extra], tolerance: p.tolerance, grid: p.grid, from: chain.at(-1), free: p.free });
}

/** Ends the chain being drawn (walls placed so far stay). */
export function endChain() {
  setDraft({ chain: [], typed: '' });
}

function placeWallCorner(point: Point, double: boolean) {
  const chain = draft().chain;
  const last = chain.at(-1);
  if (!last) {
    setDraft({ chain: [point], typed: '' });
    return;
  }
  if (double || samePoint(point, last, 1e-4)) {
    endChain();
    return;
  }
  addChainWall(last, point);
  if (chain.length >= 2 && samePoint(point, chain[0]!, 1e-4)) {
    endChain();
    say({ tone: 'info', key: 'planner.hints.loopClosed' }, 6000);
    return;
  }
  setDraft({ chain: [...chain, point], typed: '' });
}

/** Enter while drawing walls: the typed length along the current direction, or the end of the chain. */
export function applyTypedLength(): boolean {
  const { chain, typed, cursor } = draft();
  const last = chain.at(-1);
  const length = parseLength(typed);
  if (!last || length === null) return false;
  let dir: Point = [1, 0];
  if (cursor && dist(cursor.point, last) > 1e-6) dir = normalize(sub(cursor.point, last));
  else if (chain.length >= 2) dir = normalize(sub(last, chain.at(-2)!));
  placeWallCorner(tidy(add(last, mul(dir, length))), false);
  return true;
}

const wallTool: ToolHandler = {
  hover(p) {
    const floor = floorNow();
    if (floor) setDraft({ cursor: snapForChain(p, floor) });
  },
  down(p) {
    const floor = floorNow();
    if (!floor) return null;
    setDraft({ cursor: snapForChain(p, floor) });
    return {
      move: (q) => setDraft({ cursor: snapForChain(q, floor) }),
      up: (q) => {
        const snapped = snapForChain(q, floorNow() ?? floor);
        placeWallCorner(snapped.point, q.double);
        if (q.touch) setDraft({ cursor: draft().chain.length ? { ...snapped } : null });
      },
      cancel: noop,
    };
  },
};

// --- box ---------------------------------------------------------------------------

const MIN_BOX = 0.3;

function snapCorner(p: PointerInfo, floor: PlanFloor): SnapResult {
  return snapPoint(p.plan, { walls: floor.walls, tolerance: p.tolerance, grid: p.grid, free: p.free });
}

const boxTool: ToolHandler = {
  hover(p) {
    const floor = floorNow();
    if (!floor) return;
    const box = draft().box;
    const c = snapCorner(p, floor);
    setDraft(box?.anchored ? { box: { ...box, b: c.point }, cursor: c } : { cursor: c });
  },
  down(p) {
    const floor = floorNow();
    if (!floor) return null;
    const c = snapCorner(p, floor);
    const anchored = draft().box?.anchored ? draft().box : null;
    const a = anchored ? anchored.a : c.point;
    setDraft({ box: { a, b: c.point, anchored: false }, cursor: c });
    const big = (b: Point) => Math.abs(b[0] - a[0]) >= MIN_BOX && Math.abs(b[1] - a[1]) >= MIN_BOX;
    return {
      move: (q) => {
        const s = snapCorner(q, floor);
        setDraft({ box: { a, b: s.point, anchored: false }, cursor: s });
      },
      up: (q) => {
        const b = snapCorner(q, floor).point;
        if (big(b)) {
          addBoxRoom(a, b);
          setDraft({ box: null, cursor: null });
        } else if (!anchored) {
          // A click without dragging: the next click sets the other corner.
          setDraft({ box: { a, b: a, anchored: true } });
        } else setDraft({ box: { a, b, anchored: true } });
      },
      cancel: () => setDraft({ box: null }),
    };
  },
};

// --- rooms -------------------------------------------------------------------------

function roomCorners(floor: PlanFloor): Point[] {
  return floor.rooms.flatMap((r) => r.polygon);
}

function snapRoomCorner(p: PointerInfo, floor: PlanFloor): SnapResult {
  const chain = draft().chain;
  return snapPoint(p.plan, { walls: floor.walls, points: [...chain, ...roomCorners(floor)], tolerance: p.tolerance, grid: p.grid, from: chain.at(-1), free: p.free });
}

/** Finishes a room drawn corner by corner. */
export function finishRoomOutline() {
  const chain = draft().chain;
  if (chain.length >= 3) roomFromPolygon(chain);
  else if (chain.length) say({ tone: 'warn', key: 'planner.hints.roomTooFewCorners' });
  setDraft({ chain: [], cursor: null });
}

function placeRoomCorner(point: Point, double: boolean) {
  const chain = draft().chain;
  if (chain.length >= 3 && (double || samePoint(point, chain[0]!, 1e-4))) {
    finishRoomOutline();
    return;
  }
  if (chain.length && samePoint(point, chain.at(-1)!, 1e-4)) {
    if (double) finishRoomOutline();
    return;
  }
  setDraft({ chain: [...chain, point] });
}

const roomTool: ToolHandler = {
  hover(p) {
    const floor = floorNow();
    if (floor && useEditor.getState().roomMode === 'draw') setDraft({ cursor: snapRoomCorner(p, floor) });
  },
  down(p) {
    const floor = floorNow();
    if (!floor) return null;
    if (useEditor.getState().roomMode === 'detect') return tapSession((q) => roomAt(q.plan));
    setDraft({ cursor: snapRoomCorner(p, floor) });
    return {
      move: (q) => setDraft({ cursor: snapRoomCorner(q, floor) }),
      up: (q) => placeRoomCorner(snapRoomCorner(q, floor).point, q.double),
      cancel: noop,
    };
  },
};

// --- openings ------------------------------------------------------------------------

function openingTool(type: 'door' | 'window' | 'opening' | 'slidingDoor'): ToolHandler {
  const preview = (p: PointerInfo) => {
    const floor = floorNow();
    const at = floor ? placeOpening(floor.walls, p.plan, p.tolerance, PLAN_DEFAULTS[type].width) : null;
    setDraft({ opening: at ? { ...at, type } : null });
  };
  return {
    hover: preview,
    down(p) {
      preview(p);
      return {
        move: preview,
        up: (q) => {
          preview(q);
          const at = draft().opening;
          if (at) placeOpeningAt(at.wallId, type, at.offset);
          else say({ tone: 'info', key: 'planner.hints.openingNeedsWall' });
          if (q.touch) setDraft({ opening: null });
        },
        cancel: () => setDraft({ opening: null }),
      };
    },
  };
}

// --- select --------------------------------------------------------------------------

function dragSession(base: ReturnType<typeof draftPlan>, onMove: (q: PointerInfo) => ReturnType<typeof draftPlan>, onEnd?: () => void, onTap?: () => void): Session {
  return {
    move: (q, dragged) => {
      if (dragged) preview(onMove(q));
    },
    up: (_q, dragged) => {
      if (!dragged) {
        onTap?.();
        return;
      }
      onEnd?.();
      finishGesture(base);
    },
    cancel: () => cancelGesture(base),
  };
}

const selectTool: ToolHandler = {
  hover(p) {
    const floor = floorNow();
    if (!floor) return;
    const sel = useEditor.getState().selection;
    setDraft({ hover: hitTest(floor, p.plan, { tolerance: p.tolerance, selectedRoomId: sel?.kind === 'room' ? sel.id : null }) });
  },
  down(p) {
    const floor = floorNow();
    if (!floor) return null;
    const state = useEditor.getState();
    const sel = state.selection;
    const hit = hitTest(floor, p.plan, { tolerance: p.tolerance, selectedRoomId: sel?.kind === 'room' ? sel.id : null });
    const base = draftPlan();
    const floorId = floor.id;
    setDraft({ hover: null });

    if (hit?.kind === 'roomCorner') {
      const corners = roomCorners(floor);
      return dragSession(base, (q) => {
        const s = snapPoint(q.plan, { walls: floor.walls, points: corners.filter((c) => c !== floor.rooms.find((r) => r.id === hit.roomId)?.polygon[hit.index]), tolerance: q.tolerance, grid: q.grid, free: q.free });
        setDraft({ cursor: s });
        return edit.moveRoomCorner(base, hit.roomId, hit.index, s.point);
      }, () => setDraft({ cursor: null }));
    }

    if (hit?.kind === 'opening') {
      select({ kind: 'opening', id: hit.id });
      const opening = floor.openings.find((o) => o.id === hit.id)!;
      const wall = floor.walls.find((w) => w.id === opening.wallId)!;
      const grab = projectOnLine(p.plan, wall.a, wall.b).t * wallLength(wall) - opening.offset;
      return dragSession(base, (q) =>
        edit.updateFloor(base, floorId, (f) => edit.patchOpening(f, opening.id, { offset: slideOpening(wall, opening, q.plan, grab, q.free) })),
      );
    }

    if (hit?.kind === 'corner') {
      const corner = hit.point;
      const attached = new Set(floor.walls.filter((w) => samePoint(w.a, corner) || samePoint(w.b, corner)).map((w) => w.id));
      const others = floor.walls.filter((w) => !attached.has(w.id));
      // The far ends of the walls at this corner: lining up with them keeps walls straight.
      const ends = floor.walls.filter((w) => attached.has(w.id)).map((w) => (samePoint(w.a, corner) ? w.b : w.a));
      let target = corner;
      return dragSession(
        base,
        (q) => {
          const s = snapPoint(q.plan, { walls: others, points: ends, tolerance: q.tolerance, grid: q.grid, free: q.free });
          target = s.point;
          setDraft({ cursor: s });
          return edit.updateFloor(base, floorId, (f) => edit.moveCorner(f, corner, target));
        },
        () => {
          setDraft({ cursor: null });
          const ids = edit.idMaker(draftPlan());
          preview(edit.updateFloor(draftPlan(), floorId, (f) => edit.normalizeFloor(edit.joinCorner(f, target, ids))));
        },
        () => {
          // A tap on a corner selects the wall there.
          const wall = floor.walls.find((w) => attached.has(w.id));
          if (wall) select({ kind: 'wall', id: wall.id });
        },
      );
    }

    if (hit?.kind === 'wall') {
      select({ kind: 'wall', id: hit.id });
      const wall = floor.walls.find((w) => w.id === hit.id)!;
      const start = p.plan;
      let moved: Point[] = [];
      return dragSession(
        base,
        (q) => {
          const across = edit.acrossWall(wall, sub(q.plan, start));
          const nrm = normalize(across);
          const k = q.free ? Math.hypot(across[0], across[1]) : roundTo(Math.hypot(across[0], across[1]), q.grid);
          const delta = mul(nrm, k);
          moved = [add(wall.a, delta), add(wall.b, delta)];
          return edit.updateFloor(base, floorId, (f) => edit.moveWall(f, wall.id, delta));
        },
        () => {
          const ids = edit.idMaker(draftPlan());
          preview(
            edit.updateFloor(draftPlan(), floorId, (f) => edit.normalizeFloor(moved.reduce((acc, point) => edit.joinCorner(acc, point, ids), f))),
          );
        },
      );
    }

    return tapSession(() => select(hit?.kind === 'room' ? { kind: 'room', id: hit.id } : null));
  },
};

// --- delete ----------------------------------------------------------------------------

const deleteTool: ToolHandler = {
  hover(p) {
    const floor = floorNow();
    if (floor) setDraft({ hover: hitTest(floor, p.plan, { tolerance: p.tolerance, corners: false }) });
  },
  down: () =>
    tapSession((q) => {
      const floor = floorNow();
      const hit = floor ? hitTest(floor, q.plan, { tolerance: q.tolerance, corners: false }) : null;
      if (hit) deleteHit(hit);
      setDraft({ hover: null });
    }),
};

// --- tracing image ---------------------------------------------------------------------

const calibrateTool: ToolHandler = {
  down: () =>
    tapSession((q) => {
      const points = draft().calibration;
      setDraft({ calibration: points.length >= 2 ? [q.plan] : [...points, q.plan] });
    }),
};

const moveImageTool: ToolHandler = {
  down(p) {
    const floor = floorNow();
    const bg = floor?.background;
    if (!floor || !bg) return null;
    const base = draftPlan();
    return dragSession(base, (q) => {
      const d = sub(q.plan, p.plan);
      return edit.patchFloor(base, floor.id, { background: { ...bg, origin: tidy(add(bg.origin, d)) } });
    });
  },
};

export function activeHandler(): ToolHandler {
  const { tool, imageMode } = useEditor.getState();
  if (imageMode === 'calibrate') return calibrateTool;
  if (imageMode === 'move') return moveImageTool;
  if (tool === 'wall') return wallTool;
  if (tool === 'box') return boxTool;
  if (tool === 'room') return roomTool;
  if (tool === 'delete') return deleteTool;
  if (isOpeningTool(tool)) return openingTools[tool];
  return selectTool;
}

const openingTools = {
  door: openingTool('door'),
  window: openingTool('window'),
  opening: openingTool('opening'),
  slidingDoor: openingTool('slidingDoor'),
};

/** The pointer left the canvas: hide previews that follow it. */
export function pointerLeft() {
  const d = draft();
  if (d.cursor || d.opening || d.hover) setDraft({ cursor: d.chain.length || d.box ? d.cursor : null, opening: null, hover: null });
}

/** Esc: steps back one level (current drawing, then selection, then tool). Returns false when there was nothing to undo. */
export function escape(): boolean {
  const d = draft();
  const s = useEditor.getState();
  if (d.chain.length || d.box || d.typed || d.calibration.length) {
    resetDraft();
    return true;
  }
  if (s.imageMode) {
    useEditor.setState({ imageMode: null });
    return true;
  }
  if (s.selection) {
    select(null);
    return true;
  }
  if (s.tool !== 'select' || s.pendingRoomId) {
    resetDraft();
    useEditor.setState({ tool: 'select', pendingRoomId: null, message: null });
    return true;
  }
  return false;
}

