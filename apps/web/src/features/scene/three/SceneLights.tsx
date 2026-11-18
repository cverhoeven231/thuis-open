import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import { Color, Vector3, type DirectionalLight, type HemisphereLight } from 'three';
import type { Sky } from '../../../lib/sky';
import { sceneDirection } from '../orientation';
import type { ScenePalette } from '../sceneColors';
import { useSceneInfo } from './sceneInfo';

/** Used without weather and time (ambience off): high, from the plan's lower left. */
const STUDIO = new Vector3(-3, 16, 12).normalize();
/** The sun is used at its real altitude, but never lower than this: shadows would cross the whole home. */
const MIN_SHADOW_ALTITUDE = 15;

const DAWN = new Color(1, 0.74, 0.62);
const DUSK = new Color(1, 0.68, 0.42);
const MOON = new Color(0.75, 0.82, 1);
const SKY_BLUE = new Color(0.84, 0.91, 1);
const SKY_DAWN = new Color(1, 0.86, 0.84);
const SKY_DUSK = new Color(1, 0.84, 0.7);
const SKY_BLUE_HOUR = new Color(0.6, 0.68, 1);
const SKY_GREY = new Color(0.92, 0.92, 0.93);

interface LightTarget {
  dir: Vector3;
  sunColor: Color;
  sunIntensity: number;
  hemiSky: Color;
  hemiIntensity: number;
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp01((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};

/** Direction towards a body at compass azimuth / altitude, in scene space (turned like the real home). */
const towards = (compass: number, altitude: number, bearing: number) => new Vector3(...sceneDirection(compass, altitude, bearing));

function lightTarget(palette: ScenePalette, sky: Sky | null, bearing: number): LightTarget {
  const base: LightTarget = {
    dir: STUDIO.clone(),
    sunColor: new Color(palette.sun),
    sunIntensity: palette.sunIntensity,
    hemiSky: new Color(palette.hemiSky),
    hemiIntensity: palette.hemiIntensity,
  };
  if (!sky) return base;
  const { altitude, azimuth } = sky.sun;
  const overcast = clamp01(sky.cloud * 1.1 - 0.15 + sky.fog * 0.6);
  const dawn = azimuth < 180;

  // The real sun while it's up; after sunset the light turns into a soft moonlight from high up, opposite.
  const sun = towards(azimuth, Math.min(75, Math.max(MIN_SHADOW_ALTITUDE, altitude)), bearing);
  const moon = towards(azimuth + 180, 50, bearing);
  base.dir.copy(sun.lerp(moon, smoothstep(0, -8, altitude))).normalize();

  base.sunColor.lerp(dawn ? DAWN : DUSK, 0.75 * sky.golden * (1 - 0.7 * overcast)).lerp(MOON, 0.5 * (1 - sky.daylight));
  base.sunIntensity *= (1 - 0.75 * overcast) * (1 - 0.35 * sky.golden) * (1 - 0.15 * Math.max(sky.rain, sky.snow));

  base.hemiSky
    .lerp(SKY_BLUE, 0.45 * (1 - overcast) * sky.daylight * (1 - sky.golden))
    .lerp(dawn ? SKY_DAWN : SKY_DUSK, 0.5 * sky.golden * (1 - 0.5 * overcast))
    .lerp(SKY_BLUE_HOUR, 0.6 * sky.blue)
    .lerp(SKY_GREY, 0.4 * overcast);
  base.hemiIntensity *= (1 + 0.3 * overcast) * (1 - 0.2 * sky.golden) * (1 + 0.6 * sky.blue);
  return base;
}

const close = (a: number, b: number) => Math.abs(a - b) < 0.002;
const colorsClose = (a: Color, b: Color) => close(a.r, b.r) && close(a.g, b.g) && close(a.b, b.b);

/**
 * Soft sky fill plus one shadow-casting sun. With `sky` the light follows the
 * time of day and the weather a little: warmer around sunrise and sunset,
 * softer when overcast, cool moonlight at night. Changes ease over a few
 * seconds; frames render only while they do.
 *
 * Without baked occlusion the sun carries more of the shading than the fill:
 * soft shadows (filtered, not too dark) give walls and rooms their depth.
 * The shadow camera fits snugly around what is visible (the active floor and
 * the floors below), so the shadow map's pixels go where they are seen.
 */
export function SceneLights({ palette, shadows, quality, sky }: { palette: ScenePalette; shadows: boolean; quality: 'auto' | 'low' | 'high'; sky: Sky | null }) {
  const sun = useRef<DirectionalLight>(null);
  const hemi = useRef<HemisphereLight>(null);
  const { gl, invalidate } = useThree();
  const info = useSceneInfo();
  const bearing = info.plan.northBearing;
  const target = useMemo(() => lightTarget(palette, sky, bearing), [palette, sky, bearing]);
  const current = useRef<LightTarget | null>(null);

  // A sphere around everything visible: the plan's footprint from the ground to the top of the active floor.
  const [minX, minY, maxX, maxY] = info.planBounds;
  const bottom = info.base.top;
  const centre = useMemo(
    () => new Vector3((minX + maxX) / 2, (bottom + info.activeTop) / 2, -(minY + maxY) / 2),
    [minX, minY, maxX, maxY, bottom, info.activeTop],
  );
  const radius = Math.hypot(maxX - minX, maxY - minY, info.activeTop - bottom) / 2 + 0.5;
  const distance = Math.max(20, radius * 2);

  useEffect(() => {
    const light = sun.current;
    if (!light) return;
    light.target.position.copy(centre);
    light.target.updateMatrixWorld();
    const cam = light.shadow.camera;
    cam.left = -radius;
    cam.right = radius;
    cam.top = radius;
    cam.bottom = -radius;
    cam.near = Math.max(0.1, distance - radius - 1);
    cam.far = distance + radius + 1;
    cam.updateProjectionMatrix();
    light.shadow.intensity = palette.shadowIntensity;
    current.current = null; // re-place the sun around the new centre
    gl.shadowMap.needsUpdate = true;
    invalidate();
  }, [centre, radius, distance, palette.shadowIntensity, gl, invalidate]);

  useEffect(() => {
    const light = sun.current;
    if (!light) return;
    const size = quality === 'high' ? 2048 : 1024;
    if (light.shadow.mapSize.x !== size) {
      light.shadow.mapSize.set(size, size);
      light.shadow.map?.dispose();
      light.shadow.map = null;
      gl.shadowMap.needsUpdate = true;
      invalidate();
    }
  }, [quality, gl, invalidate]);

  // A new palette (theme switch) jumps; sky changes ease.
  useEffect(() => {
    current.current = null;
    invalidate();
  }, [palette, invalidate]);

  useEffect(() => invalidate(), [target, invalidate]);

  useFrame((_, delta) => {
    const light = sun.current;
    const fill = hemi.current;
    if (!light || !fill) return;
    if (!current.current) {
      current.current = {
        dir: target.dir.clone(),
        sunColor: target.sunColor.clone(),
        sunIntensity: target.sunIntensity,
        hemiSky: target.hemiSky.clone(),
        hemiIntensity: target.hemiIntensity,
      };
    } else {
      const c = current.current;
      const settled =
        c.dir.distanceTo(target.dir) < 0.001 &&
        colorsClose(c.sunColor, target.sunColor) &&
        close(c.sunIntensity, target.sunIntensity) &&
        colorsClose(c.hemiSky, target.hemiSky) &&
        close(c.hemiIntensity, target.hemiIntensity);
      if (settled) {
        if (c.dir.equals(target.dir) && c.sunIntensity === target.sunIntensity) return;
        c.dir.copy(target.dir);
        c.sunColor.copy(target.sunColor);
        c.sunIntensity = target.sunIntensity;
        c.hemiSky.copy(target.hemiSky);
        c.hemiIntensity = target.hemiIntensity;
      } else {
        const k = 1 - Math.exp(-delta * 1.6);
        c.dir.lerp(target.dir, k).normalize();
        c.sunColor.lerp(target.sunColor, k);
        c.sunIntensity += (target.sunIntensity - c.sunIntensity) * k;
        c.hemiSky.lerp(target.hemiSky, k);
        c.hemiIntensity += (target.hemiIntensity - c.hemiIntensity) * k;
        invalidate();
      }
    }
    const c = current.current;
    light.position.copy(centre).addScaledVector(c.dir, distance);
    light.color.copy(c.sunColor);
    light.intensity = c.sunIntensity;
    fill.color.copy(c.hemiSky);
    fill.groundColor.set(palette.hemiGround);
    fill.intensity = c.hemiIntensity;
    gl.shadowMap.needsUpdate = true;
  });

  return (
    <>
      <hemisphereLight ref={hemi} args={[palette.hemiSky, palette.hemiGround, palette.hemiIntensity]} />
      <directionalLight
        ref={sun}
        position={[centre.x - 3, centre.y + 16, centre.z + 12]}
        intensity={palette.sunIntensity}
        color={palette.sun}
        castShadow={shadows}
        shadow-bias={-0.0006}
        shadow-normalBias={0.025}
        shadow-radius={5}
      />
    </>
  );
}
