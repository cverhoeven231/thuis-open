/**
 * The editor's state, outside React so the canvas gestures, the keyboard and
 * the panels share it without prop chains:
 *
 * - `useEditor`: the draft plan with undo history, the floor, tool and
 *   selection. Changes when the drawing changes.
 * - `useDraft`: what follows the pointer (snapped cursor, the chain being
 *   drawn, previews). Changes on every pointer move; only the overlay reads it.
 * - `useView`: pan and zoom.
 *
 * The plan itself only changes through the pure functions in model/.
 */
import {
  PLAN_DEFAULTS,
  findFloor,
  labelAnchor,
  pointInPolygon,
  polygonArea,
  sortedFloors,
  type HomePlan,
  type OpeningType,
  type PlanBackground,
  type PlanFloor,
  type Point,
  type RoomType,
} from '@thuis/shared';
import { create } from 'zustand';
import { t, type TKey, type TParams } from '../../i18n';
import { setState as setAppState } from '../../state/store';
import { PlanSaveError, savePlan } from './api';
import * as edit from './model/edit';
import { detectRoom, enclosedFaces } from './model/graph';
import { createHistory, push, record, redo, replace, undo, type History } from './model/history';
import type { Hit } from './model/hit';
import type { SnapResult } from './model/snap';
import type { Insets, Size, View } from './model/view';
import { simplifyPolygon } from './model/geometry';
import { shrinkSplitRooms } from './model/rooms';

export type Tool = 'select' | 'wall' | 'box' | 'room' | 'door' | 'window' | 'opening' | 'slidingDoor' | 'delete';
export type ImageMode = 'calibrate' | 'move' | null;
export type Selection = { kind: 'wall' | 'opening' | 'room'; id: string } | null;
export type ThicknessMode = 'exterior' | 'interior' | 'custom';

export const OPENING_TOOLS: readonly OpeningType[] = ['door', 'window', 'opening', 'slidingDoor'];
export const isOpeningTool = (tool: Tool): tool is OpeningType => (OPENING_TOOLS as readonly string[]).includes(tool);

export interface Message {
  tone: 'info' | 'warn';
  key: TKey;
  params?: TParams;
}

export interface SaveProblem {
  /** Translation key of the headline. */
  key: TKey;
  details: string[];
}

export interface EditorState {
  history: History<HomePlan>;
  /** The plan as last saved (or loaded); the draft is clean while it is this object. */
  saved: HomePlan;
  floorId: string;
  tool: Tool;
  imageMode: ImageMode;
  selection: Selection;
  thickness: { mode: ThicknessMode; custom: number; chosen: boolean };
  roomMode: 'detect' | 'draw';
  /** A room without an outline that the room tool is drawing. */
  pendingRoomId: string | null;
  message: Message | null;
  saving: boolean;
  saveProblem: SaveProblem | null;
  /** Set when the editor started from an empty plan: show the welcome card. */
  welcome: boolean;
}

export const useEditor = create<EditorState>(() => ({
  history: createHistory<HomePlan>({ version: 1, northBearing: 0, floors: [], updatedAt: '' }),
  saved: { version: 1, northBearing: 0, floors: [], updatedAt: '' },
  floorId: '',
  tool: 'select',
  imageMode: null,
  selection: null,
  thickness: { mode: 'exterior', custom: 0.2, chosen: false },
  roomMode: 'detect',
  pendingRoomId: null,
  message: null,
  saving: false,
  saveProblem: null,
  welcome: false,
}));

export interface DraftState {
  /** Snapped pointer for the drawing tools. */
  cursor: SnapResult | null;
  /** Corners placed so far (walls, or a room drawn corner by corner). */
  chain: Point[];
  /** Box tool: first corner and the current one; `anchored` after a click without dragging. */
  box: { a: Point; b: Point; anchored: boolean } | null;
  opening: { wallId: string; offset: number; width: number; type: OpeningType } | null;
  /** What the pointer is over (select and delete tools, mouse only). */
  hover: Hit | null;
  /** A length being typed while drawing walls. */
  typed: string;
  /** Tracing image calibration: the points tapped so far. */
  calibration: Point[];
}

const EMPTY_DRAFT: DraftState = { cursor: null, chain: [], box: null, opening: null, hover: null, typed: '', calibration: [] };

export const useDraft = create<DraftState>(() => ({ ...EMPTY_DRAFT }));

export const resetDraft = (keep?: Partial<DraftState>) => useDraft.setState({ ...EMPTY_DRAFT, ...keep });

export const useView = create<{ view: View; size: Size; insets: Insets; fitted: boolean }>(() => ({
  view: { cx: 4, cy: 4, scale: 60 },
  size: { width: 800, height: 600 },
  insets: { top: 80, right: 0, bottom: 80, left: 90 },
  fitted: false,
}));

const get = useEditor.getState;
const set = useEditor.setState;

// --- reading ------------------------------------------------------------------------

export const draftPlan = () => get().history.present;

export function currentFloor(state: EditorState = get()): PlanFloor | undefined {
  return findFloor(state.history.present, state.floorId) ?? sortedFloors(state.history.present)[0];
}

/** The floor right below the current one (shown faintly for alignment). */
export function floorBelow(plan: HomePlan, floorId: string): PlanFloor | undefined {
  const floors = sortedFloors(plan);
  const i = floors.findIndex((f) => f.id === floorId);
  return i > 0 ? floors[i - 1] : undefined;
}

export const isDirty = (state: EditorState = get()) => state.history.present !== state.saved;

export function wallThickness(state: EditorState = get()): number {
  const { mode, custom } = state.thickness;
  return mode === 'exterior' ? PLAN_DEFAULTS.exteriorWall : mode === 'interior' ? PLAN_DEFAULTS.interiorWall : custom;
}

// --- lifecycle ------------------------------------------------------------------------

/** Starts editing `plan` (called when the editor opens). */
export function openEditor(plan: HomePlan) {
  const draft = edit.initialDraft(plan, t('planner.floors.groundFloor'));
  const empty = !plan.floors.some((f) => f.walls.length || f.rooms.length);
  set({
    history: createHistory(draft),
    // A plan without floors gets one: that alone is not an unsaved change worth asking about.
    saved: draft,
    floorId: sortedFloors(draft)[0]?.id ?? '',
    tool: 'select',
    imageMode: null,
    selection: null,
    thickness: { mode: 'exterior', custom: 0.2, chosen: false },
    roomMode: 'detect',
    pendingRoomId: null,
    message: null,
    saving: false,
    saveProblem: null,
    welcome: empty,
  });
  resetDraft();
  useView.setState({ fitted: false });
}

/** True while nothing was changed since opening (a plan arriving late may replace the draft). */
export const isPristine = () => {
  const s = get();
  return s.history.past.length === 0 && s.history.future.length === 0 && s.history.present === s.saved;
};

// --- history ---------------------------------------------------------------------------

/** Keeps floor and selection pointing at things that exist after undo, redo or a delete. */
function repairRefs(plan: HomePlan) {
  const s = get();
  const floor = findFloor(plan, s.floorId) ?? sortedFloors(plan)[0];
  let selection = s.selection;
  if (selection && floor) {
    const exists =
      selection.kind === 'wall'
        ? floor.walls.some((w) => w.id === selection!.id)
        : selection.kind === 'opening'
          ? floor.openings.some((o) => o.id === selection!.id)
          : floor.rooms.some((r) => r.id === selection!.id);
    if (!exists) selection = null;
  }
  const pendingRoomId = s.pendingRoomId && floor?.rooms.some((r) => r.id === s.pendingRoomId && r.polygon.length === 0) ? s.pendingRoomId : null;
  set({ floorId: floor?.id ?? '', selection, pendingRoomId });
}

export function commit(next: HomePlan) {
  const s = get();
  if (next === s.history.present) return;
  set({ history: push(s.history, next), welcome: false, saveProblem: null });
  repairRefs(next);
}

export function commitFloor(fn: (floor: PlanFloor) => PlanFloor) {
  const s = get();
  commit(edit.updateFloor(s.history.present, s.floorId, fn));
}

/** Live change during a drag (no undo step yet). */
export function preview(next: HomePlan) {
  set((s) => ({ history: replace(s.history, next) }));
}

/** Ends a drag: the plan before it becomes one undo step. */
export function finishGesture(base: HomePlan) {
  set((s) => ({ history: record(s.history, base), welcome: false, saveProblem: null }));
  repairRefs(get().history.present);
}

/** Puts the plan back as it was before a drag that was cancelled (a second finger came down). */
export function cancelGesture(base: HomePlan) {
  set((s) => ({ history: replace(s.history, base) }));
}

export function undoEdit() {
  resetDraft();
  set((s) => ({ history: undo(s.history) }));
  repairRefs(get().history.present);
}

export function redoEdit() {
  resetDraft();
  set((s) => ({ history: redo(s.history) }));
  repairRefs(get().history.present);
}

// --- tools and selection ---------------------------------------------------------------

export function setTool(tool: Tool) {
  const s = get();
  resetDraft();
  const floor = currentFloor(s);
  // Until someone picks a thickness: outside walls on an empty floor, inside walls after that.
  const thickness = s.thickness.chosen ? s.thickness : { ...s.thickness, mode: floor?.walls.length ? ('interior' as const) : ('exterior' as const) };
  set({
    tool,
    imageMode: null,
    thickness,
    message: null,
    welcome: false,
    pendingRoomId: tool === 'room' ? s.pendingRoomId : null,
    selection: tool === 'select' ? s.selection : isOpeningTool(tool) || tool === 'delete' ? null : s.selection,
  });
}

export function setThickness(mode: ThicknessMode, custom?: number) {
  set((s) => ({ thickness: { mode, custom: custom ?? s.thickness.custom, chosen: true } }));
}

export function select(selection: Selection) {
  set({ selection });
}

export function setFloor(floorId: string) {
  resetDraft();
  set({ floorId, selection: null, pendingRoomId: null, imageMode: null, message: null });
}

let messageTimer: ReturnType<typeof setTimeout> | undefined;

/** A short message in the hint bar; it goes away by itself. */
export function say(message: Message | null, ms = 5000) {
  clearTimeout(messageTimer);
  set({ message });
  if (message) messageTimer = setTimeout(() => set({ message: null }), ms);
}

export function setImageMode(mode: ImageMode) {
  resetDraft();
  set({ imageMode: mode, tool: 'select', selection: null, message: null });
}

// --- edits used by tools, panels and keys ------------------------------------------------

const ids = () => edit.idMaker(draftPlan());

export function deleteSelection() {
  const s = get();
  const sel = s.selection;
  if (!sel) return;
  if (sel.kind === 'room') commit(edit.removeRoom(s.history.present, sel.id));
  else if (sel.kind === 'wall') commitFloor((f) => edit.removeWall(f, sel.id));
  else commitFloor((f) => edit.removeOpening(f, sel.id));
  set({ selection: null });
}

export function deleteHit(hit: Hit) {
  const plan = draftPlan();
  if (hit.kind === 'room') commit(edit.removeRoom(plan, hit.id));
  else if (hit.kind === 'wall') commitFloor((f) => edit.removeWall(f, hit.id));
  else if (hit.kind === 'opening') commitFloor((f) => edit.removeOpening(f, hit.id));
}

/** Adds one wall of a chain with the chosen thickness; false when nothing was added (already there, too short). */
export function addChainWall(a: Point, b: Point): boolean {
  const s = get();
  const floor = currentFloor(s);
  if (!floor) return false;
  const r = edit.addWall(floor, a, b, wallThickness(s), ids());
  if (r.floor === floor) return false;
  commitFloor(() => r.floor);
  return true;
}

export function addBoxRoom(a: Point, b: Point) {
  const s = get();
  const floor = currentFloor(s);
  if (!floor) return;
  const r = edit.addBox(floor, a, b, wallThickness(s), ids());
  let plan = edit.updateFloor(s.history.present, floor.id, () => r.floor);
  const covered = floor.rooms.some((room) => room.polygon.length >= 3 && edit.samePolygon(room.polygon, r.polygon));
  let roomId: string | null = null;
  if (!covered) {
    const added = placeRoom(plan, floor.id, r.polygon);
    plan = added.plan;
    roomId = added.roomId;
  }
  commit(plan);
  if (roomId) set({ selection: { kind: 'room', id: roomId } });
}

export function roomTypeLabel(type: RoomType): string {
  return t(`planner.roomTypes.${type}` as TKey);
}

/** A new room for an outline, or the outline for the room waiting to be drawn. */
function placeRoom(plan: HomePlan, floorId: string, polygon: Point[]): { plan: HomePlan; roomId: string } {
  const pending = get().pendingRoomId;
  if (pending && plan.floors.some((f) => f.rooms.some((r) => r.id === pending))) {
    set({ pendingRoomId: null });
    return { plan: edit.patchRoom(edit.moveRoomToFloor(plan, pending, floorId), pending, { polygon }), roomId: pending };
  }
  const floor = findFloor(plan, floorId);
  const name = edit.defaultRoomName(t('planner.room.defaultName'), floor?.rooms.map((r) => r.name) ?? []);
  return edit.addRoom(plan, floorId, { name, type: 'other', polygon });
}

/** Room tool, "tap a space": finds the enclosed space at `point` and makes it a room. */
export function roomAt(point: Point) {
  const s = get();
  const floor = currentFloor(s);
  if (!floor) return;
  const drawn = floor.rooms.filter((r) => r.polygon.length >= 3 && r.id !== s.pendingRoomId);
  // The smallest room under the tap (nested rooms).
  const existing = drawn.filter((r) => pointInPolygon(point, r.polygon)).sort((a, b) => polygonArea(a.polygon) - polygonArea(b.polygon))[0];
  const found = detectRoom(floor.walls, point);
  const showExisting = (key: TKey) => {
    set({ selection: { kind: 'room', id: existing!.id } });
    say({ tone: 'info', key, params: { name: existing!.name } });
  };
  if (!found.ok) {
    if (existing) return showExisting('planner.hints.roomExists');
    say({ tone: 'warn', key: found.reason === 'noWalls' ? 'planner.hints.roomNoWalls' : 'planner.hints.roomNotEnclosed' }, 7000);
    return;
  }
  // Tapped in a room that is the whole space, or part of a bigger open space: that room it is.
  if (existing && (edit.samePolygon(existing.polygon, found.polygon) || found.area >= polygonArea(existing.polygon) - 0.05)) return showExisting('planner.hints.roomExists');
  // An open space that runs into other rooms would overlap them.
  const into = drawn.find((r) => r.id !== existing?.id && pointInPolygon(labelAnchor(r.polygon), found.polygon) && !pointInPolygon(labelAnchor(found.polygon), r.polygon));
  if (into && !existing) {
    say({ tone: 'warn', key: 'planner.hints.roomRunsInto', params: { name: into.name } }, 8000);
    return;
  }
  let plan = s.history.present;
  // A room drawn as one box and since split by a wall gives up the part that becomes this room.
  for (const [roomId, polygon] of shrinkSplitRooms(floor, found.polygon, s.pendingRoomId ?? undefined)) plan = edit.patchRoom(plan, roomId, { polygon });
  const added = placeRoom(plan, floor.id, found.polygon);
  commit(added.plan);
  set({ selection: { kind: 'room', id: added.roomId } });
}

/** Room tool, "draw corners": the finished outline. */
export function roomFromPolygon(polygon: Point[]) {
  const s = get();
  const floor = currentFloor(s);
  if (!floor || polygon.length < 3) return;
  const added = placeRoom(s.history.present, floor.id, polygon);
  commit(added.plan);
  set({ selection: { kind: 'room', id: added.roomId } });
}

/** Makes a room of every enclosed space on the floor that has none yet. */
export function findAllRooms(): number {
  const s = get();
  const floor = currentFloor(s);
  if (!floor) return 0;
  let plan = s.history.present;
  let count = 0;
  for (const face of enclosedFaces(floor.walls)) {
    const polygon = simplifyPolygon(face.polygon);
    const inside = labelAnchor(polygon);
    const current = findFloor(plan, floor.id)!;
    if (current.rooms.some((r) => r.polygon.length >= 3 && pointInPolygon(inside, r.polygon))) continue;
    const name = edit.defaultRoomName(t('planner.room.defaultName'), current.rooms.map((r) => r.name));
    plan = edit.addRoom(plan, floor.id, { name, type: 'other', polygon }).plan;
    count++;
  }
  commit(plan);
  return count;
}

export function placeOpeningAt(wallId: string, type: OpeningType, offset: number) {
  const floor = currentFloor();
  if (!floor) return;
  const r = edit.addOpening(floor, wallId, type, offset, ids());
  if (!r.openingId) return;
  commitFloor(() => r.floor);
  set({ selection: { kind: 'opening', id: r.openingId } });
}

export function flipSelectedDoor() {
  const s = get();
  const floor = currentFloor(s);
  const sel = s.selection;
  if (!floor || sel?.kind !== 'opening') return;
  const o = floor.openings.find((x) => x.id === sel.id);
  if (!o || o.type !== 'door') return;
  commitFloor((f) => edit.patchOpening(f, o.id, edit.flippedDoor(o)));
}

/** Starts drawing a room that has no outline yet. */
export function drawPendingRoom(roomId: string) {
  resetDraft();
  set({ tool: 'room', pendingRoomId: roomId, selection: null, imageMode: null, message: null });
}

export function addFloor(copyOutline: boolean) {
  const plan = draftPlan();
  const count = plan.floors.length;
  const name = count < 4 ? t(`planner.floors.names.${count}` as TKey) : t('planner.floors.nth', { n: count });
  const r = edit.addFloorAbove(plan, name, copyOutline, ids());
  commit(r.plan);
  setFloor(r.floorId);
}

export function deleteFloor(floorId: string) {
  const plan = draftPlan();
  if (plan.floors.length <= 1) return;
  commit(edit.removeFloor(plan, floorId));
  const next = sortedFloors(get().history.present)[0];
  setFloor(next?.id ?? '');
}

export function setBackground(background: PlanBackground | undefined) {
  const s = get();
  commit(edit.patchFloor(s.history.present, s.floorId, { background }));
}

export function startFromExample() {
  const names = {
    floors: { ground: t('planner.example.floors.ground'), first: t('planner.example.floors.first') },
    rooms: Object.fromEntries(
      ['living', 'kitchen', 'hall', 'toilet', 'garden', 'bathroom', 'landing', 'kids-room', 'office', 'bedroom'].map((id) => [id, t(`planner.example.rooms.${id}` as TKey)]),
    ),
  };
  const plan = { ...edit.examplePlan(names), updatedAt: draftPlan().updatedAt };
  commit(plan);
  set({ floorId: sortedFloors(plan)[0]!.id, selection: null, welcome: false });
  useView.setState({ fitted: false });
}

export function dismissWelcome() {
  set({ welcome: false });
}

// --- saving ------------------------------------------------------------------------------

export async function saveDraft(): Promise<boolean> {
  const plan = draftPlan();
  set({ saving: true, saveProblem: null });
  try {
    const stored = await savePlan(plan);
    // Keep the server's version (rounded to millimetres) as the clean draft, unless editing went on meanwhile.
    set((s) => ({ saving: false, saved: s.history.present === plan ? stored : plan, history: s.history.present === plan ? replace(s.history, stored) : s.history }));
    setAppState({ plan: stored });
    return true;
  } catch (error) {
    const e = error instanceof PlanSaveError ? error : new PlanSaveError(0, 'network');
    const key: TKey =
      e.status === 400 ? 'planner.save.invalid' : e.status === 403 ? 'planner.save.remote' : e.status === 401 ? 'planner.save.signedOut' : 'planner.save.failed';
    set({ saving: false, saveProblem: { key, details: e.details } });
    return false;
  }
}

export function dismissSaveProblem() {
  set({ saveProblem: null });
}
