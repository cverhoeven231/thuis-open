import { useFrame, useThree } from '@react-three/fiber';
import { labelAnchor, pointInPolygon, polygonArea, polygonBounds, type PlanFloor, type PlanRoom, type Point, type RoomId } from '@thuis/shared';
import { useEffect, useMemo, useRef } from 'react';
import {
  AddEquation,
  AdditiveBlending,
  CustomBlending,
  Group,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  OneFactor,
  PlaneGeometry,
  ShaderMaterial,
  Shape,
  ShapeGeometry,
  SrcColorFactor,
  Vector2,
  Vector3,
  ZeroFactor,
} from 'three';
import { useIsStale, useRoomSummaries } from '../../../state/hooks';
import { useApp } from '../../../state/store';
import { useUi } from '../../../state/ui';
import { useSceneInfo } from './sceneInfo';

/*
 * Heating, shown in 3D: while a room's radiator reports that it is heating
 * (its own hvac_action, nothing inferred), the room's floor glows warm with a
 * slow drift of warmth over it, and thin heat lines rise from it. It eases in
 * and out, and disappears while Thuis has no connection (heating then isn't
 * known). Cost: nothing while no room heats; while one does, 24 frames a
 * second; with reduced motion or in Zuinig a still glow only.
 */

const FPS = 24;
/** Seconds for the effect to come and go. */
const EASE = 1.6;
const FLOOR_Y = 0.032; // just above the lamp glow (0.026)
const WAVE_HEIGHT = 1.7;
const EMPHASIS: Record<string, number> = { climate: 1.25, lights: 0.45 };

const THEME = {
  light: { color: new Vector3(1, 0.42, 0.16), lines: new Vector3(0.93, 0.4, 0.15), floor: 0.36, waves: 0.55, multiply: true },
  dark: { color: new Vector3(1, 0.46, 0.2), lines: new Vector3(1, 0.6, 0.32), floor: 0.36, waves: 0.5, multiply: false },
} as const;

const NOISE = /* glsl */ `
  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    vec2 u = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), u.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), u.x), u.y);
  }
`;

const floorVertex = /* glsl */ `
  varying vec2 vPlan;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vPlan = vec2(world.x, -world.z);
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

/** Warmth over the whole floor, softer towards the walls, drifting slowly and breathing. */
const floorFragment = /* glsl */ `
  uniform float uTime;
  uniform float uLevel;
  uniform vec3 uColor;
  uniform vec2 uCenter;
  uniform vec2 uRadii;
  uniform float uMultiply;
  varying vec2 vPlan;
  ${NOISE}
  void main() {
    float t = clamp(length((vPlan - uCenter) / uRadii), 0.0, 1.0);
    float body = 1.0 - t * t;
    float drift = noise(vPlan * 0.85 + vec2(uTime * 0.05, -uTime * 0.08)) * 0.6
      + noise(vPlan * 2.0 - vec2(uTime * 0.1, uTime * 0.04)) * 0.4;
    float breathe = 0.86 + 0.14 * sin(uTime * 1.2);
    float dither = (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 255.0;
    float a = clamp(uLevel * body * (0.5 + 0.5 * drift) * breathe + dither, 0.0, 1.0);
    if (uMultiply > 0.5) {
      // Day: tint the floor warm without brightening it.
      gl_FragColor = vec4(mix(vec3(1.0), uColor, a), 1.0);
    } else {
      gl_FragColor = vec4(uColor, a);
    }
  }
`;

/** A vertical card that turns about the up axis to face the camera, standing on the floor. */
const waveVertex = /* glsl */ `
  attribute vec3 aBase;
  attribute vec2 aSize;
  attribute float aSeed;
  varying vec2 vUv;
  varying float vSeed;
  void main() {
    vec3 right = normalize(vec3(viewMatrix[0][0], 0.0, viewMatrix[2][0]) + vec3(1e-5, 0.0, 0.0));
    vec3 world = aBase + right * position.x * aSize.x + vec3(0.0, (position.y + 0.5) * aSize.y, 0.0);
    vUv = uv;
    vSeed = aSeed;
    gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
  }
`;

/**
 * Heat lines, like the symbol for warmth: per card three thin wavy lines, a
 * couple of pixels wide at any zoom. Each shows a stretch that rises up the
 * card and fades at both ends, one after the other.
 */
const waveFragment = /* glsl */ `
  uniform float uTime;
  uniform float uLevel;
  uniform vec3 uColor;
  varying vec2 vUv;
  varying float vSeed;
  void main() {
    float y = vUv.y;
    float a = 0.0;
    for (int k = 0; k < 3; k++) {
      float fk = float(k);
      float phase = fract(vSeed + fk * 0.37);
      float centre = 0.5 + (fk - 1.0) * 0.22;
      float arg = 6.2832 * (y * 2.2 + phase) - uTime * 1.8;
      float amp = 0.035;
      float dist = (vUv.x - centre - amp * sin(arg)) / sqrt(1.0 + pow(amp * 13.8 * cos(arg) * 0.53, 2.0));
      float px = abs(dist) / max(fwidth(dist), 1e-5);
      float line = 1.0 - smoothstep(0.55, 1.5, px);
      float head = fract(uTime * 0.26 + phase) * 1.6;
      float stretch = smoothstep(head - 0.6, head - 0.32, y) * (1.0 - smoothstep(head - 0.1, head, y));
      a += line * stretch;
    }
    float ends = smoothstep(0.0, 0.1, y) * (1.0 - smoothstep(0.72, 1.0, y));
    gl_FragColor = vec4(uColor, uLevel * min(a, 1.0) * ends);
  }
`;

interface HeatRuntime {
  room: RoomId;
  group: Group;
  floor: ShaderMaterial;
  floorMesh: Mesh;
  waves: ShaderMaterial;
  wavesMesh: Mesh;
  level: number;
  target: number;
}

/** A few spots spread over the room, inside its outline, where waves rise. */
function waveSpots(room: PlanRoom, anchor: Point): Point[] {
  const [x0, y0, x1, y1] = polygonBounds(room.polygon);
  const count = Math.max(2, Math.min(4, Math.round(polygonArea(room.polygon) / 6)));
  const long = x1 - x0 >= y1 - y0;
  const spots: Point[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const wobble = (i % 2 === 0 ? -1 : 1) * 0.18;
    const x = long ? x0 + (x1 - x0) * t : x0 + (x1 - x0) * (0.5 + wobble);
    const y = long ? y0 + (y1 - y0) * (0.5 + wobble) : y0 + (y1 - y0) * t;
    spots.push(pointInPolygon([x, y], room.polygon) ? [x, y] : anchor);
  }
  return spots;
}

function buildRoom(room: PlanRoom, floor: PlanFloor, time: { value: number }): HeatRuntime {
  const [x0, y0, x1, y1] = polygonBounds(room.polygon);
  const anchor = labelAnchor(room.polygon);
  const area = polygonArea(room.polygon);
  const group = new Group();
  group.position.y = floor.elevation;

  const floorMaterial = new ShaderMaterial({
    vertexShader: floorVertex,
    fragmentShader: floorFragment,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: {
      uTime: time,
      uLevel: { value: 0 },
      uColor: { value: new Vector3() },
      uCenter: { value: new Vector2(anchor[0], anchor[1]) },
      uRadii: { value: new Vector2(Math.max(0.8, (x1 - x0) / 2 + 0.2), Math.max(0.8, (y1 - y0) / 2 + 0.2)) },
      uMultiply: { value: 0 },
    },
  });
  const floorMesh = new Mesh(new ShapeGeometry(new Shape(room.polygon.map(([x, y]) => new Vector2(x, y)))), floorMaterial);
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.y = FLOOR_Y;
  floorMesh.renderOrder = 3;
  floorMesh.raycast = () => {};
  floorMesh.visible = false;
  group.add(floorMesh);

  const spots = waveSpots(room, anchor);
  const base = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  // The wave shader works in world space: the floor's elevation goes into the base points.
  geometry.setAttribute('aBase', new InstancedBufferAttribute(new Float32Array(spots.flatMap(([x, y]) => [x, floor.elevation + FLOOR_Y, -y])), 3));
  geometry.setAttribute(
    'aSize',
    new InstancedBufferAttribute(new Float32Array(spots.flatMap((_, i) => [0.9 + (i % 3) * 0.15, WAVE_HEIGHT - (i % 2) * 0.25])), 2),
  );
  geometry.setAttribute(
    'aSeed',
    new InstancedBufferAttribute(new Float32Array(spots.map((_, i) => (i * 0.618 + area * 0.13) % 1)), 1),
  );
  geometry.instanceCount = spots.length;
  const waves = new ShaderMaterial({
    vertexShader: waveVertex,
    fragmentShader: waveFragment,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
    uniforms: { uTime: time, uLevel: { value: 0 }, uColor: { value: new Vector3() } },
  });
  const wavesMesh = new Mesh(geometry, waves);
  wavesMesh.frustumCulled = false;
  wavesMesh.renderOrder = 4;
  wavesMesh.raycast = () => {};
  wavesMesh.visible = false;
  group.add(wavesMesh);

  return { room: room.id, group, floor: floorMaterial, floorMesh, waves, wavesMesh, level: 0, target: 0 };
}

export function RoomHeat({ theme, animate }: { theme: 'light' | 'dark'; animate: boolean }) {
  const { active } = useSceneInfo();
  const entities = useApp((s) => s.mapping.entities);
  const summaries = useRoomSummaries();
  const stale = useIsStale();
  const section = useUi((s) => s.section);
  const topView = useUi((s) => s.view === 'top');
  const invalidate = useThree((s) => s.invalidate);
  const look = THEME[theme];
  const emphasis = EMPHASIS[section] ?? 1;
  const time = useRef({ value: 0 });
  const last = useRef(performance.now());

  // Rooms of the shown floor with a radiator; rebuilt only when the mapping or the floor changes which rooms those are.
  const roomKey = useMemo(
    () => [...new Set(entities.filter((e) => e.role === 'thermostat' && e.room).map((e) => e.room!))].sort().join(','),
    [entities],
  );
  const runtimes = useMemo(() => {
    const ids = new Set(roomKey ? roomKey.split(',') : []);
    return active.rooms.filter((r) => ids.has(r.id) && r.polygon.length >= 3).map((r) => buildRoom(r, active, time.current));
  }, [roomKey, active]);

  useEffect(
    () => () => {
      for (const rt of runtimes) {
        rt.floor.dispose();
        rt.floorMesh.geometry.dispose();
        rt.waves.dispose();
        rt.wavesMesh.geometry.dispose();
      }
    },
    [runtimes],
  );

  // Colours and blending per theme: a warm tint by day, added light at night.
  useEffect(() => {
    for (const rt of runtimes) {
      (rt.floor.uniforms.uColor!.value as Vector3).copy(look.color);
      (rt.waves.uniforms.uColor!.value as Vector3).copy(look.lines);
      rt.floor.uniforms.uMultiply!.value = look.multiply ? 1 : 0;
      if (look.multiply) {
        rt.floor.blending = CustomBlending;
        rt.floor.blendEquation = AddEquation;
        rt.floor.blendSrc = ZeroFactor;
        rt.floor.blendDst = SrcColorFactor;
        rt.floor.blendSrcAlpha = ZeroFactor;
        rt.floor.blendDstAlpha = OneFactor;
        rt.waves.blending = NormalBlending;
      } else {
        rt.floor.blending = AdditiveBlending;
        rt.waves.blending = AdditiveBlending;
      }
      rt.floor.needsUpdate = true;
      rt.waves.needsUpdate = true;
    }
    invalidate();
  }, [runtimes, look, invalidate]);

  // Targets: only rooms whose radiator says it is heating, and only while that is known.
  const heatingKey = stale
    ? ''
    : summaries
        .filter((s) => s.heating === true)
        .map((s) => s.id)
        .sort()
        .join(',');
  useEffect(() => {
    const heating = new Set(heatingKey.split(',').filter(Boolean));
    for (const rt of runtimes) {
      rt.target = heating.has(rt.room) ? emphasis : 0;
      if (!animate) rt.level = rt.target; // no easing either: it simply is, or isn't
    }
    invalidate();
  }, [runtimes, heatingKey, emphasis, animate, invalidate]);

  // Frames while something heats or eases (24 a second), none otherwise.
  const heating = heatingKey !== '' && runtimes.some((rt) => heatingKey.split(',').includes(rt.room));
  useEffect(() => {
    if (!animate) return;
    let timer = 0;
    const tick = () => {
      invalidate();
      if (heating || runtimes.some((rt) => Math.abs(rt.level - rt.target) > 0.002)) timer = window.setTimeout(tick, 1000 / FPS);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [animate, heating, runtimes, invalidate]);

  useFrame(() => {
    const now = performance.now();
    const dt = Math.min(0.25, (now - last.current) / 1000);
    last.current = now;
    if (animate) time.current.value = (time.current.value + dt) % 3600;
    const k = 1 - Math.exp(-dt * (3 / EASE));
    for (const rt of runtimes) {
      rt.level = animate ? rt.level + (rt.target - rt.level) * k : rt.target;
      if (Math.abs(rt.level - rt.target) < 0.002) rt.level = rt.target;
      rt.floor.uniforms.uLevel!.value = rt.level * look.floor;
      rt.waves.uniforms.uLevel!.value = rt.level * look.waves;
      rt.floorMesh.visible = rt.level > 0.002;
      // Rising waves read from the side; looking straight down they'd be lines. A still glow keeps them out too.
      rt.wavesMesh.visible = rt.level > 0.002 && animate && !topView;
    }
  });

  return (
    <group>
      {runtimes.map((rt) => (
        <primitive key={rt.room} object={rt.group} />
      ))}
    </group>
  );
}
