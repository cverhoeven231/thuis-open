import { Html, Line, RoundedBox } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import type { Point } from '@thuis/shared';
import { useEffect, useMemo, useRef, useState } from 'react';
import { CanvasTexture, Group, type Mesh, type MeshStandardMaterial } from 'three';
import { useT } from '../../../i18n';
import { useApp } from '../../../state/store';
import { useUi } from '../../../state/ui';
import { robotFloor } from '../model/floors';
import type { ScenePalette } from '../sceneColors';
import { RobotMotion } from './robotMotion';
import { useSceneInfo } from './sceneInfo';

/*
 * The robot vacuum and its dock in 3D: a simple Roborock (round body, lidar
 * turret, bumper, status light, a side brush that turns while it cleans) at
 * real size, driving through the home as the server reports it, on the floor
 * it cleans (shown only while that floor is). Plan coordinates (metres) are
 * (x, elevation + height, −y) in three.js; the heading turns about +y.
 * Frames only while it moves or cleans (30 a second).
 */

const FPS = 30;
const R = 0.175; // body radius: a Roborock is 35 cm across
/** Zoomed out, the robot and dock grow to at least this many pixels across; close up they are true to size. */
const MIN_PX = 26;
const MAX_GROW = 2.2;
const SAGE = '#6c8c70';
const DARK = '#2a2a2d';

interface Look {
  body: string;
  lid: string;
  dock: string;
}

function lookFor(palette: ScenePalette): Look {
  const dark = palette.background === '#000000';
  return dark ? { body: '#c9c9cd', lid: '#b6b6bb', dock: '#bdbdc2' } : { body: '#fbfbfc', lid: '#ededef', dock: '#f4f4f5' };
}

let haloTexture: CanvasTexture | null = null;
function halo(): CanvasTexture {
  if (haloTexture) return haloTexture;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.55, 'rgba(255,255,255,0.55)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 64, 64);
  haloTexture = new CanvasTexture(canvas);
  return haloTexture;
}

export function Roborock({ palette, animate }: { palette: ScenePalette; animate: boolean }) {
  const t = useT();
  const { plan, active } = useSceneInfo();
  const pose = useApp((s) => s.robotPose);
  const vacuumRooms = useApp((s) => s.mapping.vacuumRooms);
  const vacuumState = useApp((s) => {
    const mapped = s.mapping.entities.find((e) => e.role === 'vacuum');
    return mapped ? s.states[mapped.entityId]?.state : undefined;
  });
  const name = useApp((s) => {
    const mapped = s.mapping.entities.find((e) => e.role === 'vacuum');
    const entity = mapped ? s.states[mapped.entityId] : undefined;
    return mapped?.label ?? (entity?.attributes.friendly_name as string | undefined) ?? null;
  });
  // The server says which floor the pose is on (its calibration); older poses fall back to the room.
  const floor = useMemo(
    () => robotFloor(plan, { calibrationFloorId: pose?.floorId, poseRoom: pose?.room, vacuumRooms }),
    [plan, pose?.floorId, pose?.room, vacuumRooms],
  );
  const section = useUi((s) => s.section);
  const invalidate = useThree((s) => s.invalidate);
  const look = useMemo(() => lookFor(palette), [palette]);

  const robot = useRef<Group>(null);
  const body = useRef<Group>(null);
  const dockRef = useRef<Group>(null);
  const tag = useRef<Group>(null);
  const brush = useRef<Group>(null);
  const led = useRef<Mesh>(null);
  const motion = useRef(new RobotMotion());
  const last = useRef(performance.now());
  const [run, setRun] = useState<Point[]>([]);

  const cleaning = vacuumState === 'cleaning';
  const working = cleaning || vacuumState === 'returning';
  const error = vacuumState === 'error';

  // New report: drive there; remember the route of this run (gone once it's back in the dock).
  useEffect(() => {
    if (!pose) {
      motion.current.placed = false;
      return;
    }
    motion.current.update(pose, performance.now() / 1000);
    setRun((prev) => (pose.docked ? [] : [...prev, ...(pose.trail ?? []), [pose.x, pose.y] as Point].slice(-4000)));
    invalidate();
  }, [pose, invalidate]);

  // Frames while it moves or its brush turns; none while it stands still.
  useEffect(() => {
    if (!pose) return;
    let timer = 0;
    const tick = () => {
      invalidate();
      if (working || motion.current.moving) timer = window.setTimeout(tick, 1000 / FPS);
    };
    tick();
    return () => window.clearTimeout(timer);
  }, [pose, working, invalidate]);

  useFrame((state) => {
    const now = performance.now();
    const dt = Math.min(0.25, (now - last.current) / 1000);
    last.current = now;
    const m = motion.current;
    if (animate) m.step(dt);
    else m.step(60); // reduced motion: jump to where it is
    const g = robot.current;
    if (g) {
      g.position.set(m.x, 0, -m.y);
      g.rotation.y = m.heading;
    }
    const grow = Math.min(MAX_GROW, Math.max(1, MIN_PX / (2 * R * state.camera.zoom)));
    body.current?.scale.setScalar(grow);
    dockRef.current?.scale.setScalar(grow);
    tag.current?.position.set(0, 0.14 * grow, 0);
    if (brush.current && cleaning && animate) brush.current.rotation.y -= dt * 9;
    if (led.current) {
      const mat = led.current.material as MeshStandardMaterial;
      mat.emissiveIntensity = working || error ? 1.6 : 0.5;
    }
  });

  if (!pose || !floor || floor.id !== active.id) return null;
  const dock = pose.dock;
  const showLabel = section === 'vacuum' || pose.simulated;
  const ledColor = error ? '#d0472a' : working ? SAGE : '#e8e8ea';

  return (
    <group position-y={floor.elevation}>
      {dock && <Dock ref={dockRef} x={dock.x} y={dock.y} heading={dock.heading} look={look} />}
      {section === 'vacuum' && run.length > 1 && (
        <Line points={run.map(([x, y]) => [x, 0.014, -y] as [number, number, number])} color={SAGE} lineWidth={2} transparent opacity={0.5} />
      )}
      <group ref={robot}>
        {/* Soft sage pool under it, so it can be found from across the room. */}
        <mesh rotation-x={-Math.PI / 2} position={[0, 0.006, 0]} visible={section === 'vacuum' || working}>
          <planeGeometry args={[0.9, 0.9]} />
          <meshBasicMaterial map={halo()} color={SAGE} transparent opacity={working ? 0.45 : 0.3} depthWrite={false} />
        </mesh>
        <group ref={body}>
        {/* Base and bumper: a dark band all round. */}
        <mesh position={[0, 0.026, 0]} castShadow>
          <cylinderGeometry args={[R, R, 0.034, 40]} />
          <meshStandardMaterial color={DARK} roughness={0.55} />
        </mesh>
        <mesh position={[0, 0.066, 0]} castShadow>
          <cylinderGeometry args={[R - 0.003, R, 0.048, 40]} />
          <meshStandardMaterial color={look.body} roughness={0.35} />
        </mesh>
        {/* Lid seam, the lidar turret towards the front, the status light behind it. */}
        <mesh position={[-0.01, 0.0905, 0]}>
          <cylinderGeometry args={[R - 0.022, R - 0.022, 0.002, 40]} />
          <meshStandardMaterial color={look.lid} roughness={0.4} />
        </mesh>
        <mesh position={[0.045, 0.104, 0]} castShadow>
          <cylinderGeometry args={[0.046, 0.048, 0.028, 32]} />
          <meshStandardMaterial color={DARK} roughness={0.4} />
        </mesh>
        <mesh position={[0.045, 0.1195, 0]}>
          <cylinderGeometry args={[0.04, 0.046, 0.004, 32]} />
          <meshStandardMaterial color={look.body} roughness={0.3} />
        </mesh>
        <mesh ref={led} position={[-0.055, 0.0915, 0]}>
          <boxGeometry args={[0.012, 0.003, 0.05]} />
          <meshStandardMaterial color={ledColor} emissive={ledColor} emissiveIntensity={0.5} />
        </mesh>
        {/* Side brush, front right, peeking out from under the bumper. */}
        <group ref={brush} position={[0.12, 0.008, 0.115]}>
          {[0, 1, 2].map((i) => (
            <mesh key={i} rotation-y={(i * 2 * Math.PI) / 3} position={[0, 0, 0]}>
              <boxGeometry args={[0.085, 0.003, 0.006]} />
              <meshStandardMaterial color="#5a5a5f" />
            </mesh>
          ))}
        </group>
        </group>
        <group ref={tag} position={[0, 0.5, 0]}>
          {showLabel && (
            <Html zIndexRange={[40, 30]} style={{ pointerEvents: 'none' }}>
              <div className="robot-tag-anchor">
                <span className={`robot-tag${pose.simulated ? ' is-simulated' : ''}`}>
                  {pose.simulated ? t('common.simulated') : (name ?? t('scene.robot.fallback'))}
                </span>
              </div>
            </Html>
          )}
        </group>
      </group>
    </group>
  );
}

/**
 * The dock: a station against the wall behind where the robot parks (it
 * backs in), with a ramp under the robot and the two water tanks on top.
 */
function Dock({ ref, x, y, heading, look }: { ref: React.Ref<Group>; x: number; y: number; heading: number; look: Look }) {
  return (
    <group ref={ref} position={[x, 0, -y]} rotation-y={heading}>
      {/* Ramp under the parked robot. */}
      <RoundedBox args={[0.42, 0.012, 0.36]} radius={0.005} position={[-0.06, 0.006, 0]} receiveShadow>
        <meshStandardMaterial color="#8e8e93" roughness={0.7} />
      </RoundedBox>
      {/* Station body behind it. */}
      <RoundedBox args={[0.2, 0.4, 0.36]} radius={0.03} smoothness={3} position={[-R - 0.12, 0.2, 0]} castShadow receiveShadow>
        <meshStandardMaterial color={look.dock} roughness={0.45} />
      </RoundedBox>
      {/* Dark front panel and the two water tanks on top. */}
      <mesh position={[-R - 0.019, 0.25, 0]}>
        <boxGeometry args={[0.004, 0.2, 0.28]} />
        <meshStandardMaterial color={DARK} roughness={0.25} />
      </mesh>
      {[-0.085, 0.085].map((z) => (
        <RoundedBox key={z} args={[0.16, 0.05, 0.15]} radius={0.015} position={[-R - 0.12, 0.42, z]} castShadow>
          <meshStandardMaterial color={z < 0 ? '#9fb6c6' : '#a3a3a8'} roughness={0.3} transparent opacity={0.92} />
        </RoundedBox>
      ))}
    </group>
  );
}
