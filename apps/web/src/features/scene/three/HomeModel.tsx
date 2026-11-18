import { useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import type { Point, RoomId } from '@thuis/shared';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { Color, Mesh, Vector3, type MeshStandardMaterial } from 'three';
import { useRoomSummaries } from '../../../state/hooks';
import { useUi } from '../../../state/ui';
import { backWalls } from '../model/exterior';
import { temperatureTintRgb, type ScenePalette } from '../sceneColors';
import {
  createFloorObjects,
  createSharedMaterials,
  dimmedColor,
  disposeFloorObjects,
  disposeShared,
  floorColor,
  markDirty,
  pieceColors,
  writeAll,
  writeWall,
  type FloorObjects,
} from './floorMeshes';
import { pickVacuumRoom } from './pickVacuumRoom';
import { useSceneInfo } from './sceneInfo';
import { useScene } from './sceneStore';

const DEG = Math.PI / 180;
/** How fast walls sink or rise when the cutaway changes (exponential ease-out, per second). */
const LIFT_RATE = 10;
/** Coming back from the top view, the back walls rise once the camera has tilted past this. */
const TOP_WALLS_BELOW = 12 * DEG;
/** The back walls are worked out again when the camera has turned this far. */
const DIRECTION_STEP = 2 * DEG;

const noRaycast = () => {};
const forward = new Vector3();

/**
 * The home, built from the plan: every floor as merged meshes (see
 * floorMeshes). The active floor is cut open at plan height except for the
 * outside walls at its back (seen from the camera), which stay standing and
 * sink or rise smoothly as the camera turns; floors below stand at full
 * height, slightly faded; floors above are hidden. App state binds through
 * userData (roomId, floorId), never through names.
 */
export function HomeModel({ palette, reduced, onReady }: { palette: ScenePalette; reduced: boolean; onReady: () => void }) {
  const info = useSceneInfo();
  const { gl, invalidate } = useThree();
  const setHovered = useScene((s) => s.setHovered);
  const selectRoom = useUi((s) => s.selectRoom);

  // eslint-disable-next-line react-hooks/exhaustive-deps -- created once; the palette is applied below
  const shared = useMemo(() => createSharedMaterials(palette), []);
  useEffect(() => () => disposeShared(shared), [shared]);

  // Rebuilt only when the plan changes.
  const floors = useMemo(() => info.builds.map((b) => createFloorObjects(b, shared)), [info.builds, shared]);
  useEffect(() => () => floors.forEach(disposeFloorObjects), [floors]);

  /** The camera direction the back walls were last worked out for ('' = work them out again). */
  const viewKey = useRef('');

  // Roles (which floor is shown) and the theme: visibility, tapping, colours, and where walls are heading.
  useLayoutEffect(() => {
    shared.glass.color.set(palette.glass);
    shared.contact.opacity = palette.contact;
    for (const fo of floors) {
      const role = info.roles.get(fo.build.floor.id) ?? 'hidden';
      const previous = fo.role;
      fo.role = role;
      fo.group.visible = role !== 'hidden';
      const dim = role === 'below' ? palette.lowerDim : 0;
      fo.colors = pieceColors(palette, dim);
      dimmedColor(palette.plinth, palette, dim, fo.slabMaterial.color);
      for (const r of fo.rooms) r.mesh.raycast = role === 'active' ? Mesh.prototype.raycast : noRaycast;
      if (role === 'below') fo.target.fill(1);
      // A floor coming into view as the active one starts at full height and sinks into the cutaway.
      if (previous === 'hidden' && role === 'active' && !reduced) fo.lift.fill(1);
      writeAll(fo, fo.colors);
    }
    viewKey.current = '';
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [floors, info.roles, palette, shared, reduced, gl, invalidate]);

  useEffect(() => {
    onReady();
  }, [onReady]);

  useFrame((state, delta) => {
    // Which outside walls stand: those at the back as seen from the camera; none when looking straight down.
    state.camera.getWorldDirection(forward);
    const top = useUi.getState().view === 'top' || -forward.y > Math.cos(TOP_WALLS_BELOW);
    const flat = Math.hypot(forward.x, forward.z);
    const toCamera: Point = flat > 1e-4 ? [-forward.x / flat, forward.z / flat] : [0, -1];
    const key = top ? 'top' : String(Math.round(Math.atan2(toCamera[1], toCamera[0]) / DIRECTION_STEP));
    if (key !== viewKey.current) {
      viewKey.current = key;
      for (const fo of floors) {
        if (fo.role !== 'active') continue;
        const back = top || !fo.build.bounds ? new Set<string>() : backWalls(fo.build.exterior, toCamera, fo.build.bounds);
        fo.build.walls.forEach((w, i) => (fo.target[i] = back.has(w.id) ? 1 : 0));
      }
    }

    // Walls sink or rise towards their target; frames render only while they move.
    let moving = false;
    const k = 1 - Math.exp(-delta * LIFT_RATE);
    for (const fo of floors) {
      if (!fo.group.visible || !fo.colors) continue;
      let dirty = false;
      for (let w = 0; w < fo.lift.length; w++) {
        const target = fo.target[w]!;
        let lift = fo.lift[w]!;
        if (lift === target) continue;
        if (lift < 0 || reduced) lift = target;
        else {
          lift += (target - lift) * k;
          if (Math.abs(target - lift) < 0.01) lift = target;
        }
        fo.lift[w] = lift;
        writeWall(fo, w, fo.colors);
        dirty = true;
      }
      if (dirty) {
        markDirty(fo);
        moving = true;
      }
    }
    if (moving) {
      gl.shadowMap.needsUpdate = true;
      invalidate();
    }
  });

  return (
    <group
      onClick={(e: ThreeEvent<MouseEvent>) => {
        const room = e.object.userData.roomId as RoomId | undefined;
        if (!room) return;
        e.stopPropagation();
        if (pickVacuumRoom(room)) return;
        selectRoom(useUi.getState().selectedRoom === room ? null : room);
      }}
      onPointerMove={(e: ThreeEvent<PointerEvent>) => {
        if (e.pointerType !== 'mouse') return;
        const room = (e.object.userData.roomId as string | undefined) ?? null;
        if (useScene.getState().hoveredRoom !== room) {
          setHovered(room);
          document.body.style.cursor = room ? 'pointer' : '';
        }
      }}
      onPointerOut={() => {
        setHovered(null);
        document.body.style.cursor = '';
      }}
    >
      {floors.map((fo) => (
        <primitive key={fo.build.floor.id} object={fo.group} />
      ))}
      <FloorColors floors={floors} palette={palette} />
    </group>
  );
}

const NONE: RoomId[] = [];

interface ColorEntry {
  room: RoomId;
  material: MeshStandardMaterial;
  target: Color;
}

/**
 * Floor colours follow state: selection, hover, temperature (climate view)
 * and rooms picked for the vacuum, on the active floor; floors below keep
 * their own faded colour. Lamp light is per room (RoomLights). Colours ease
 * toward their target, rendering only while they move.
 */
function FloorColors({ floors, palette }: { floors: FloorObjects[]; palette: ScenePalette }) {
  const info = useSceneInfo();
  const rooms = useRoomSummaries();
  const selected = useUi((s) => s.selectedRoom);
  const section = useUi((s) => s.section);
  const picked = useUi((s) => (s.section === 'vacuum' && s.vacuumTarget === 'rooms' ? s.vacuumRooms : NONE));
  const hovered = useScene((s) => s.hoveredRoom);
  const invalidate = useThree((s) => s.invalidate);
  const entries = useRef<ColorEntry[]>([]);
  const selectedColor = useMemo(() => new Color(palette.selected), [palette]);
  const sageColor = useMemo(() => new Color(palette.background === '#000000' ? '#4d6a54' : '#a9c4ae'), [palette]);

  useEffect(() => {
    const tint = new Color();
    const bg = new Color(palette.background);
    const previousByMaterial = new Map(entries.current.map((e) => [e.material, e]));
    const next: ColorEntry[] = [];
    let changed = false;
    for (const fo of floors) {
      const role = info.roles.get(fo.build.floor.id) ?? 'hidden';
      for (const r of fo.rooms) {
        const target = dimmedColor(floorColor(palette, r.style), palette, role === 'below' ? palette.lowerDim : 0);
        if (role === 'active') {
          const summary = rooms.find((s) => s.id === r.room.id);
          if (section === 'climate' && summary?.temperature) {
            const [cr, cg, cb] = temperatureTintRgb(summary.temperature.value);
            target.lerp(tint.setRGB(cr / 255, cg / 255, cb / 255, 'srgb'), 0.65);
          }
          if (picked.includes(r.room.id)) target.lerp(sageColor, 0.7);
          if (selected === r.room.id) target.lerp(selectedColor, 0.28);
          else if (hovered === r.room.id) target.lerp(selectedColor, 0.16);
          else if (selected) target.lerp(bg, 0.22);
        }
        const previous = previousByMaterial.get(r.material);
        if (!previous || !previous.target.equals(target)) changed = true;
        // A floor seen for the first time (a new plan) starts at its colour.
        if (!previous) r.material.color.copy(target);
        next.push({ room: r.room.id, material: r.material, target });
      }
    }
    entries.current = next;
    // Sensor updates that don't change any colour (e.g. humidity) cost no frame.
    if (changed) invalidate();
  }, [floors, info.roles, rooms, selected, section, picked, hovered, selectedColor, sageColor, palette, invalidate]);

  useFrame((_, delta) => {
    let moving = false;
    const k = 1 - Math.exp(-delta * 9);
    for (const entry of entries.current) {
      const c = entry.material.color;
      if (colorsClose(c, entry.target)) {
        if (!c.equals(entry.target)) c.copy(entry.target);
        continue;
      }
      c.lerp(entry.target, k);
      moving = true;
    }
    if (moving) invalidate();
  });

  return null;
}

function colorsClose(a: Color, b: Color) {
  return Math.abs(a.r - b.r) + Math.abs(a.g - b.g) + Math.abs(a.b - b.b) < 0.003;
}
