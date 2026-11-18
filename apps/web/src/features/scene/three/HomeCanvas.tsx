import { Canvas } from '@react-three/fiber';
import type { HomePlan, PlanFloor } from '@thuis/shared';
import { motion } from 'motion/react';
import { useCallback, useEffect } from 'react';
import { PCFShadowMap } from 'three';
import { useDocumentVisible, useReducedMotionPref, useResolvedTheme } from '../../../lib/environment';
import { useSky } from '../../../state/hooks';
import { usePrefs, useUi } from '../../../state/ui';
import { PALETTES } from '../sceneColors';
import { BuildingBase } from './BuildingBase';
import { CameraRig } from './CameraRig';
import { CloudBank } from './CloudBank';
import { HomeModel } from './HomeModel';
import { Roborock } from './Roborock';
import { RoomBadges } from './RoomBadges';
import { RoomHeat } from './RoomHeat';
import { RoomLights } from './RoomLights';
import { SceneLights } from './SceneLights';
import { SceneInfoProvider } from './sceneInfo';
import { SelectionOutline } from './SelectionOutline';
import { useScene } from './sceneStore';

/** Longest step one frame may advance animations by (seconds). */
const MAX_FRAME_DELTA = 1 / 30;

function pickDpr(quality: 'auto' | 'low' | 'high') {
  const device = window.devicePixelRatio || 1;
  // iPad renders at 2x natively; 1.5x keeps edges crisp at roughly half the fill cost.
  if (quality === 'low') return 1;
  if (quality === 'high') return Math.min(2, device);
  return Math.min(1.5, device);
}

/**
 * The 3D home, generated from the floor plan in the browser. Loaded lazily
 * (three.js is a separate chunk) and only when the plan has something drawn.
 */
export default function HomeCanvas({ plan, floor }: { plan: HomePlan; floor: PlanFloor }) {
  const theme = useResolvedTheme();
  const quality = usePrefs((s) => s.quality);
  const ambience = usePrefs((s) => s.ambience);
  const sky = useSky();
  const visible = useDocumentVisible();
  const reduced = useReducedMotionPref();
  const selectRoom = useUi((s) => s.selectRoom);
  const ready = useScene((s) => s.modelReady);
  const setModelReady = useScene((s) => s.setModelReady);
  const onReady = useCallback(() => setModelReady(true), [setModelReady]);
  const palette = PALETTES[theme];
  const shadows = quality !== 'low';

  // The scene shows a spinner until the model is on screen, also after a remount.
  useEffect(() => () => setModelReady(false), [setModelReady]);

  return (
    <motion.div className="scene-canvas" initial={{ opacity: 0 }} animate={{ opacity: ready ? 1 : 0 }} transition={{ duration: reduced ? 0 : 0.5 }}>
      <Canvas
        orthographic
        // Render only when something changes, and not at all while the page is hidden.
        frameloop={visible ? 'demand' : 'never'}
        dpr={pickDpr(quality)}
        shadows={shadows ? { type: PCFShadowMap } : false}
        flat
        gl={{ antialias: true, alpha: true, powerPreference: 'default', preserveDrawingBuffer: false }}
        camera={{ position: [-10, 16, 18], zoom: 40, near: 0.1, far: 400 }}
        onCreated={({ gl, clock }) => {
          // The scene is static: re-render shadows only when the geometry or lights change.
          gl.shadowMap.autoUpdate = false;
          gl.shadowMap.needsUpdate = true;
          // Frames render on demand, so the first frame after a pause would report the whole
          // pause as its delta and every eased move (camera, colours, lamps) would jump to its
          // end. Capped, a transition always plays from the start.
          const getDelta = clock.getDelta.bind(clock);
          clock.getDelta = () => Math.min(getDelta(), MAX_FRAME_DELTA);
        }}
        onPointerMissed={(e) => {
          if (e.type === 'click') selectRoom(null);
        }}
      >
        <SceneInfoProvider plan={plan} active={floor}>
          <SceneLights palette={palette} shadows={shadows} quality={quality} sky={ambience ? sky : null} />
          <BuildingBase palette={palette} />
          {ambience && <CloudBank sky={sky} />}
          <HomeModel palette={palette} reduced={reduced} onReady={onReady} />
          <RoomLights />
          <RoomHeat theme={theme} animate={!reduced && quality !== 'low'} />
          <RoomBadges />
          <SelectionOutline palette={palette} />
          <Roborock palette={palette} animate={!reduced} />
          <CameraRig reduced={reduced} />
        </SceneInfoProvider>
      </Canvas>
    </motion.div>
  );
}
