import { useFrame, useThree } from '@react-three/fiber';
import { labelAnchor, polygonBounds, type PlanFloor, type PlanRoom } from '@thuis/shared';
import { useEffect, useMemo, useRef } from 'react';
import { Color, PointLight } from 'three';
import { useResolvedTheme } from '../../../lib/environment';
import { useRoomSummaries } from '../../../state/hooks';
import { useApp } from '../../../state/store';
import { useUi } from '../../../state/ui';
import { useSceneInfo } from './sceneInfo';

/** Intensity/colour changes ease to the new value over this time, then rendering stops. */
const FADE_MS = 250;
/** Where the room's light hangs (below the ceiling). */
const LIGHT_HEIGHT = 2.3;
/** PointLight intensity (cd) for a room at full brightness, before the wall cap. */
const INTENSITY = 13;
/** Highest illuminance the light may put on the nearest wall by day (keeps walls from clipping to white). */
const MAX_WALL_LUX = 4.6;

/** Day: lamps are a warm accent on the near-white rooms. Night: they light the dark floors and walls, so they need more. */
const THEME = { light: 1.1, dark: 4 } as const;

const EMPHASIS: Record<string, number> = { lights: 1.15, climate: 0.45 };

const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);

interface Values {
  level: number;
  r: number;
  g: number;
  b: number;
}

interface RoomRuntime {
  room: PlanRoom;
  light: PointLight;
  /** Intensity at full brightness after the wall cap. */
  intensity: number;
  from: Values;
  to: Values;
  current: Values;
  start: number;
  done: boolean;
}

const sameValues = (a: Values, b: Values) =>
  Math.abs(a.level - b.level) < 1e-4 && Math.abs(a.r - b.r) < 1e-4 && Math.abs(a.g - b.g) < 1e-4 && Math.abs(a.b - b.b) < 1e-4;

function buildRoom(room: PlanRoom, floor: PlanFloor): RoomRuntime {
  const [x0, y0, x1, y1] = polygonBounds(room.polygon);
  const [ax, ay] = labelAnchor(room.polygon);
  // Close to a wall the light would clip it to white: cap by distance² to the nearest wall.
  const clearance = Math.max(0.25, Math.min(ax - x0, x1 - ax, ay - y0, y1 - ay));
  const light = new PointLight('#ffffff', 0, Math.max(4.4, Math.hypot(x1 - x0, y1 - y0) * 0.9), 2);
  light.position.set(ax, floor.elevation + Math.min(LIGHT_HEIGHT, floor.height - 0.25), -ay);
  light.castShadow = false;

  const values: Values = { level: 0, r: 1, g: 0.85, b: 0.7 };
  return {
    room,
    light,
    intensity: Math.min(INTENSITY, MAX_WALL_LUX * clearance * clearance),
    from: { ...values },
    to: { ...values },
    current: { ...values },
    start: 0,
    done: true,
  };
}

/**
 * General room lighting: for every room of the shown floor with mapped lamps,
 * one soft light in the average colour and brightness of the lamps that are
 * on; nothing painted on the floor, the light itself lights it. The set of
 * lights is fixed per mapping and floor (off = intensity 0), so lamp changes
 * never recompile shaders; changes ease over 250 ms, then frames stop.
 */
export function RoomLights() {
  const { active } = useSceneInfo();
  const entities = useApp((s) => s.mapping.entities);
  const summaries = useRoomSummaries();
  const section = useUi((s) => s.section);
  const theme = useResolvedTheme();
  const invalidate = useThree((s) => s.invalidate);
  const look = THEME[theme];
  const emphasis = EMPHASIS[section] ?? 1;
  const initialised = useRef(false);

  // Rooms that have lamps; rebuilt only when the mapping changes which rooms those are.
  const roomKey = useMemo(
    () => [...new Set(entities.filter((e) => e.role === 'light' && e.room).map((e) => e.room!))].sort().join(','),
    [entities],
  );
  const runtimes = useMemo(() => {
    const ids = new Set(roomKey ? roomKey.split(',') : []);
    return active.rooms.filter((r) => ids.has(r.id) && r.polygon.length >= 3).map((r) => buildRoom(r, active));
  }, [roomKey, active]);

  useEffect(
    () => () => {
      for (const rt of runtimes) {
        rt.light.dispose();
      }
      initialised.current = false;
    },
    [runtimes],
  );

  // New targets from the rooms' lamps; animate toward them.
  const appliedLook = useRef(look);
  useEffect(() => {
    const now = performance.now();
    let changed = false;
    for (const rt of runtimes) {
      const summary = summaries.find((s) => s.id === rt.room.id);
      const on = (summary?.lightsOn ?? 0) > 0;
      const [r, g, b] = summary?.glow ?? [255, 217, 178];
      const target: Values = {
        level: on ? (0.18 + 0.82 * (summary?.brightness ?? 1)) * emphasis : 0,
        r: r / 255,
        g: g / 255,
        b: b / 255,
      };
      if (sameValues(target, rt.to)) continue;
      rt.from = { ...rt.current };
      rt.to = target;
      rt.start = now;
      rt.done = false;
      changed = true;
    }
    if (!initialised.current) {
      // First frame: show the current state at once (the canvas fades in by itself).
      for (const rt of runtimes) {
        rt.current = { ...rt.to };
        rt.done = true;
      }
    }
    if (!initialised.current || appliedLook.current !== look) {
      for (const rt of runtimes) apply(rt, look);
      initialised.current = true;
      appliedLook.current = look;
      changed = true;
    }
    if (changed) invalidate();
  }, [runtimes, summaries, emphasis, look, invalidate]);

  useFrame(() => {
    let running = false;
    const now = performance.now();
    for (const rt of runtimes) {
      if (rt.done) continue;
      const t = Math.min(1, (now - rt.start) / FADE_MS);
      const e = easeOut(t);
      rt.current = {
        level: rt.from.level + (rt.to.level - rt.from.level) * e,
        r: rt.from.r + (rt.to.r - rt.from.r) * e,
        g: rt.from.g + (rt.to.g - rt.from.g) * e,
        b: rt.from.b + (rt.to.b - rt.from.b) * e,
      };
      apply(rt, look);
      if (t >= 1) rt.done = true;
      else running = true;
    }
    if (running) invalidate();
  });

  return (
    <group>
      {runtimes.map((rt) => (
        <primitive key={rt.room.id} object={rt.light} />
      ))}
    </group>
  );
}

const tmpColor = new Color();

function apply(rt: RoomRuntime, look: number) {
  const { level, r, g, b } = rt.current;
  tmpColor.setRGB(r, g, b, 'srgb');
  rt.light.color.copy(tmpColor);
  rt.light.intensity = rt.intensity * look * level;
}
