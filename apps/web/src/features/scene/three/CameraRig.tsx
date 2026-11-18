import { CameraControls, CameraControlsImpl } from '@react-three/drei';
import { useThree } from '@react-three/fiber';
import { findRoom, PLAN_DEFAULTS, polygonBounds, type HomePlan, type PlanFloor, type Rect, type RoomId } from '@thuis/shared';
import { useCallback, useEffect, useLayoutEffect, useRef } from 'react';
import { Box3, Vector3 } from 'three';
import { useUi } from '../../../state/ui';
import { PLINTH } from '../model/floors';
import { useSceneInfo } from './sceneInfo';
import { publishCameraAngles, useScene } from './sceneStore';

const DEG = Math.PI / 180;
/** Default tilt: fairly low, more from the side than from above. */
const POLAR = 50 * DEG;
/** The overview sits below the middle of the free area (0 centred … 1 on its bottom edge), so the building underneath runs off screen. */
const LOW = 0.7;
const MIN_POLAR = 14 * DEG;
const MAX_POLAR = 64 * DEG;
/** Top view: straight down. Not exactly 0, so the azimuth still decides which way is up on screen. */
const TOP_POLAR = 1e-4;
const CUT = PLAN_DEFAULTS.cutHeight;
/** Small rooms (a toilet, a hall) need context: never zoom closer than this many metres across. */
const MIN_ROOM_SPAN = 4.2;

/** Overview framing: a floor from the underside of its slab to the top of its back walls (the floors below may run off screen). */
function floorBox(bounds: Rect, floor: PlanFloor): Box3 {
  const [x0, y0, x1, y1] = bounds;
  return new Box3(new Vector3(x0, floor.elevation - PLINTH, -y1), new Vector3(x1, floor.elevation + floor.height, -y0));
}

/** Default view: seen from the south-west so the plan reads like the drawing; turned further for wide frames. */
function defaultAzimuth(aspect: number) {
  return aspect >= 1.3 ? -70 * DEG : -35 * DEG;
}

/**
 * Top view: the plan's long side along the screen's long side, at the quarter turn
 * nearest the default 3D angle (so going to 2D is a short tilt-and-turn, never a spin).
 * Returned in the same turn as `current`, so the camera takes the short way round.
 */
function topAzimuth(aspect: number, current: number) {
  const target = aspect >= 1 ? -90 * DEG : 0;
  return target + 2 * Math.PI * Math.round((current - target) / (2 * Math.PI));
}

function roomBox(plan: HomePlan, room: RoomId, fallback: Box3): Box3 {
  const r = findRoom(plan, room);
  const floor = plan.floors.find((f) => f.id === r?.floorId);
  if (!r || !floor || r.polygon.length < 3) return fallback.clone();
  const [x0, y0, x1, y1] = polygonBounds(r.polygon);
  const box = new Box3(new Vector3(x0, floor.elevation, -y1), new Vector3(x1, floor.elevation + CUT, -y0));
  const size = box.getSize(new Vector3());
  const center = box.getCenter(new Vector3());
  box.expandByVector(new Vector3(Math.max(0, (MIN_ROOM_SPAN - size.x) / 2), 0, Math.max(0, (MIN_ROOM_SPAN - size.z) / 2)));
  box.setFromCenterAndSize(center, box.getSize(new Vector3()));
  return box;
}

const corners = Array.from({ length: 8 }, () => new Vector3());
const WORLD_UP = new Vector3(0, 1, 0);

interface Framing {
  position: Vector3;
  target: Vector3;
  zoom: number;
}

/**
 * Frame a box for an orthographic camera at the given angles. Done by hand
 * because camera-controls' fitToBox snaps the view to the nearest axis.
 */
function computeFrame(
  box: Box3,
  azimuth: number,
  polar: number,
  viewW: number,
  viewH: number,
  padding: number,
  low = 0,
): Framing {
  const forward = new Vector3(-Math.sin(polar) * Math.sin(azimuth), -Math.cos(polar), -Math.sin(polar) * Math.cos(azimuth));
  const right = new Vector3().crossVectors(forward, WORLD_UP).normalize();
  const up = new Vector3().crossVectors(right, forward).normalize();
  const center = box.getCenter(new Vector3());
  const { min, max } = box;
  const xs = [min.x, max.x];
  const ys = [min.y, max.y];
  const zs = [min.z, max.z];
  let i = 0;
  for (const x of xs) for (const y of ys) for (const z of zs) corners[i++]!.set(x, y, z).sub(center);
  let u0 = Infinity;
  let u1 = -Infinity;
  let v0 = Infinity;
  let v1 = -Infinity;
  for (const c of corners) {
    const u = c.dot(right);
    const v = c.dot(up);
    u0 = Math.min(u0, u);
    u1 = Math.max(u1, u);
    v0 = Math.min(v0, v);
    v1 = Math.max(v1, v);
  }
  const zoom = Math.min(viewW / (u1 - u0), viewH / (v1 - v0)) * (1 - padding);
  // low (0 centred … 1 on the bottom edge) moves the box down into the height it leaves free.
  const spare = Math.max(0, viewH * (1 - padding) - (v1 - v0) * zoom);
  const target = center.addScaledVector(right, (u0 + u1) / 2).addScaledVector(up, (v0 + v1) / 2 + (low * spare) / 2 / zoom);
  return { target, zoom, position: target.clone().addScaledVector(forward, -40) };
}

function applyFrame(controls: CameraControlsImpl, f: Framing, animate: boolean) {
  void controls.setLookAt(f.position.x, f.position.y, f.position.z, f.target.x, f.target.y, f.target.z, animate);
  void controls.zoomTo(f.zoom, animate);
}

export function CameraRig({ reduced }: { reduced: boolean }) {
  const ref = useRef<CameraControlsImpl>(null);
  const info = useSceneInfo();
  const size = useThree((s) => s.size);
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const insets = useScene((s) => s.insets);
  const selected = useUi((s) => s.selectedRoom);
  const view = useUi((s) => s.view);
  const resetToken = useUi((s) => s.resetViewToken);
  const setCameraAzimuth = useScene((s) => s.setCameraAzimuth);
  const coarse = typeof window !== 'undefined' && window.matchMedia('(pointer: coarse)').matches;
  const phone = size.width < 560 && coarse;

  const apply = useCallback(
    (animate: boolean, resetAngles: boolean) => {
      const controls = ref.current;
      if (!controls || size.width === 0) return;
      // Frame into the part of the screen the glass leaves free, centred across it.
      const viewW = Math.max(160, size.width - insets.left - insets.right);
      const viewH = Math.max(160, size.height - insets.top - insets.bottom);
      const aspect = viewW / viewH;
      const top = useUi.getState().view === 'top';
      const az = top ? topAzimuth(aspect, controls.azimuthAngle) : resetAngles ? defaultAzimuth(aspect) : controls.azimuthAngle;
      const polar = top ? TOP_POLAR : resetAngles ? POLAR : controls.polarAngle;
      const room = useUi.getState().selectedRoom;
      const fullBox = floorBox(info.activeBounds, info.active);
      const full = computeFrame(fullBox, az, polar, viewW, viewH, 0.06, top ? 0 : LOW);
      // Zoom out far enough to see the whole plan, in close enough for a single room.
      const whole = computeFrame(floorBox(info.planBounds, info.active), az, polar, viewW, viewH, 0.06);
      controls.minZoom = Math.min(full.zoom, whole.zoom) * 0.75;
      controls.maxZoom = full.zoom * 4.5;
      // Keep the home in reach while panning.
      const [px0, py0, px1, py1] = info.planBounds;
      const margin = Math.max(4, (px1 - px0 + py1 - py0) / 4);
      controls.setBoundary(new Box3(new Vector3(px0 - margin, -60, -py1 - margin), new Vector3(px1 + margin, 60, -py0 + margin)));
      if (top) {
        // Locked straight down; pan and zoom only.
        controls.minPolarAngle = 0;
        controls.maxPolarAngle = 0;
        controls.minAzimuthAngle = az;
        controls.maxAzimuthAngle = az;
      } else {
        controls.minPolarAngle = MIN_POLAR;
        controls.maxPolarAngle = MAX_POLAR;
        controls.minAzimuthAngle = defaultAzimuth(aspect) - 65 * DEG;
        controls.maxAzimuthAngle = defaultAzimuth(aspect) + 65 * DEG;
      }
      applyFrame(controls, room ? computeFrame(roomBox(info.plan, room, fullBox), az, polar, viewW, viewH, 0.14) : full, animate);
      invalidate();
    },
    [size.width, size.height, insets, invalidate, info],
  );

  // Move the projection centre to the middle of the free area (a constant pixel shift at every zoom).
  useLayoutEffect(() => {
    if (size.width === 0) return;
    const dx = (insets.left - insets.right) / 2;
    const dy = (insets.top - insets.bottom) / 2;
    camera.setViewOffset(size.width, size.height, -dx, -dy, size.width, size.height);
    camera.updateProjectionMatrix();
    invalidate();
  }, [camera, size.width, size.height, insets, invalidate]);

  // Initial framing, and re-framing when the canvas size or the free area changes.
  const first = useRef(true);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  useEffect(() => {
    const controls = ref.current;
    if (!controls) return;
    controls.smoothTime = reduced ? 0 : 0.42;
    controls.draggingSmoothTime = reduced ? 0 : 0.12;
    controls.dollyToCursor = true;
    controls.boundaryEnclosesCamera = false;
    applyRef.current(!first.current && !reduced, first.current);
    first.current = false;
  }, [size.width, size.height, insets, reduced]);

  // Another floor (picked, or the floor of a room selected from the panel): glide up or down to it.
  // A redrawn plan re-frames only when the floor's size changed noticeably, so live edits don't jolt the view.
  const [fx0, fy0, fx1, fy1] = info.activeBounds;
  const frameKey = [info.active.id, info.active.elevation, fx0, fy0, fx1, fy1].map((v) => (typeof v === 'number' ? v.toFixed(1) : v)).join('|');
  const lastFrameKey = useRef(frameKey);
  useEffect(() => {
    if (lastFrameKey.current === frameKey) return;
    lastFrameKey.current = frameKey;
    applyRef.current(!reduced, false);
  }, [frameKey, reduced]);

  // Input: in 3D one finger (or the left button) turns the model; from above it pans, like a map.
  useEffect(() => {
    const controls = ref.current;
    if (!controls) return;
    const A = CameraControlsImpl.ACTION;
    const top = view === 'top';
    controls.mouseButtons.left = top ? A.TRUCK : A.ROTATE;
    controls.mouseButtons.right = A.TRUCK;
    controls.mouseButtons.wheel = A.ZOOM;
    // On phones the plan sits in a scrolling page: one finger scrolls, taps still select rooms.
    controls.touches.one = phone ? A.NONE : top ? A.TOUCH_TRUCK : A.TOUCH_ROTATE;
    controls.touches.two = A.TOUCH_ZOOM_TRUCK;
    controls.touches.three = A.NONE;
  }, [view, phone]);

  // 3D ⇄ 2D: one continuous camera move (tilt, turn and re-frame together) to or from straight above.
  const lastView = useRef(view);
  useEffect(() => {
    if (lastView.current === view) return;
    lastView.current = view;
    applyRef.current(!reduced, true);
  }, [view, reduced]);

  useEffect(() => {
    // touch-action is set by camera-controls; let vertical page scroll through on phones.
    const el = (ref.current as unknown as { _domElement?: HTMLElement })?._domElement;
    if (el) el.style.touchAction = phone ? 'pan-y' : 'none';
  }, [phone]);

  // Room focus / overview transitions.
  const lastSelected = useRef<RoomId | null>(null);
  useEffect(() => {
    if (lastSelected.current === selected) return;
    lastSelected.current = selected;
    applyRef.current(!reduced, false);
  }, [selected, reduced]);

  useEffect(() => {
    if (resetToken > 0) applyRef.current(!reduced, true);
  }, [resetToken, reduced]);

  // The sky glow and the far sky layer follow the camera (the walls follow it in HomeModel).
  const onChange = useCallback(() => {
    const controls = ref.current;
    if (!controls) return;
    // Coarse steps: the sky glow only needs to know roughly where the camera looks from.
    setCameraAzimuth(Math.round(controls.azimuthAngle / DEG / 5) * 5);
    publishCameraAngles({ azimuth: controls.azimuthAngle / DEG, polar: controls.polarAngle / DEG });
  }, [setCameraAzimuth]);

  return (
    <CameraControls
      ref={ref}
      makeDefault
      onChange={onChange}
      onStart={() => invalidate()}
    />
  );
}
