import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef } from 'react';
import {
  Color,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderTarget,
  type WebGLRenderer,
} from 'three';
import { useNow, useResolvedTheme } from '../../../lib/environment';
import type { Sky } from '../../../lib/sky';
import { useUi } from '../../../state/ui';
import { CLOUD_NOISE_GLSL } from '../ambience/cloudNoise';
import { skyStyle } from '../ambience/skyStyle';
import { sceneDirection } from '../orientation';
import { BASE_SOLID } from './BuildingBase';
import { useSceneInfo } from './sceneInfo';

/*
 * Clouds in 3D around the building: camera-facing cloud cards at fixed places
 * in the world (a cloud sea around the lower building, some at mid height and
 * some high and far away). Turning or moving the camera makes them pass each
 * other and the building with real depth; the building hides those behind it.
 *
 * Cheap by design: the cloud shapes are drawn once into a small texture atlas
 * (the same noise as the sky backdrop), the cards are two instanced draw calls
 * (behind the building and in front of it), and they only render when the
 * scene renders anyway (plus once a minute as they drift). Clouds fade out where they would cover the home, and in
 * the top view. Their ring around the home grows with the size of the plan. Near the building they thin out over the last metres, with a
 * fluffy edge, so a card passing through a wall never shows a hard cut: the
 * cloud seems to flow around the building.
 */

const VARIANTS = 4;
/** The cloud rings are laid out for a home about this wide (metres); larger plans spread them out. */
const DESIGN_SIZE = 10;

// --- cloud shapes: one isolated cloud per atlas row -------------------------------

const FULLSCREEN_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const ATLAS_FRAGMENT = /* glsl */ `
precision highp float;
varying vec2 vUv;
${CLOUD_NOISE_GLSL}

float field(vec2 p) {
  vec2 w = vec2(fbm3(p * 0.5), fbm3(p * 0.5 + vec2(4.7, 2.1)));
  float coverage = fbm6(p * 0.45 + 1.4 * w) + 0.5;
  float puffs = billow(p * 1.1 + 0.6 * w);
  return coverage * 0.75 + puffs * 0.35;
}

// Noise shaped by a dome with a flat underside: a single cumulus.
float cloud(vec2 uv, float seed) {
  vec2 c = uv - vec2(0.5, 0.36);
  float dome = 1.0 - length(vec2(c.x * 2.15, c.y * (c.y < 0.0 ? 5.5 : 2.5)));
  vec2 p = uv * vec2(4.2, 2.1) + vec2(seed * 7.3, seed * 3.1);
  float n = field(p) - 0.62 + dome * 0.55;
  return smoothstep(0.0, 0.05, n) * smoothstep(-0.02, 0.12, n);
}

void main() {
  float row = floor(vUv.y * ${VARIANTS}.0);
  vec2 uv = vec2(vUv.x, fract(vUv.y * ${VARIANTS}.0));
  float seed = row + 1.0;
  float d = cloud(uv, seed);
  // Light from above: how much cloud lies over this point.
  float acc = cloud(uv + vec2(0.0, 0.05), seed) + cloud(uv + vec2(0.015, 0.11), seed) + cloud(uv + vec2(0.03, 0.2), seed);
  float lit = exp(-acc * 0.8);
  // Stay clear of the row edges so mipmaps don't bleed between clouds.
  float edge = smoothstep(0.0, 0.06, uv.y) * smoothstep(1.0, 0.94, uv.y) * smoothstep(0.0, 0.04, uv.x) * smoothstep(1.0, 0.96, uv.x);
  gl_FragColor = vec4(lit, d, 0.0, d * edge);
}`;

function renderAtlas(gl: WebGLRenderer): WebGLRenderTarget {
  const target = new WebGLRenderTarget(512, 256 * VARIANTS, {
    depthBuffer: false,
    generateMipmaps: true,
    minFilter: LinearMipmapLinearFilter,
    magFilter: LinearFilter,
  });
  const geometry = new PlaneGeometry(2, 2);
  const material = new ShaderMaterial({ vertexShader: FULLSCREEN_VERTEX, fragmentShader: ATLAS_FRAGMENT, depthTest: false, depthWrite: false });
  const scene = new Scene();
  const quad = new Mesh(geometry, material);
  quad.frustumCulled = false;
  scene.add(quad);
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const previous = gl.getRenderTarget();
  const clearColor = new Color();
  gl.getClearColor(clearColor);
  const clearAlpha = gl.getClearAlpha();
  gl.setRenderTarget(target);
  gl.setClearColor(0x000000, 0);
  gl.clear();
  gl.render(scene, camera);
  gl.setRenderTarget(previous);
  gl.setClearColor(clearColor, clearAlpha);
  geometry.dispose();
  material.dispose();
  return target;
}

// --- where the clouds are -----------------------------------------------------------

interface Slot {
  /** Position relative to the home's centre at ground level (metres, scene space). */
  x: number;
  y: number;
  z: number;
  width: number;
  variant: number;
  /** The cloud shows from this cloud cover on. */
  from: number;
  /** Drift phase 0–1 along the wind. */
  phase: number;
}

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

const SLOTS: Slot[] = (() => {
  const rnd = seeded(31);
  const slots: Slot[] = [];
  const ring = (count: number, r: [number, number], y: [number, number], w: [number, number]) => {
    for (let i = 0; i < count; i++) {
      const angle = ((i + rnd() * 0.7) / count) * Math.PI * 2;
      const radius = r[0] + rnd() * (r[1] - r[0]);
      slots.push({
        x: Math.cos(angle) * radius,
        y: y[0] + rnd() * (y[1] - y[0]),
        z: Math.sin(angle) * radius,
        width: w[0] + rnd() * (w[1] - w[0]),
        variant: Math.floor(rnd() * VARIANTS),
        from: 0,
        phase: rnd(),
      });
    }
  };
  ring(14, [7, 19], [-9.5, -3.5], [6, 13]); // the cloud sea around the lower building
  ring(8, [13, 24], [-1.5, 5], [8, 15]); // mid height
  ring(6, [24, 36], [8, 15], [12, 22]); // high and far
  // Spread the thresholds so more cover means more clouds everywhere; a clear sky keeps a few.
  const order = slots.map((_, i) => i).sort(() => rnd() - 0.5);
  order.forEach((index, rank) => (slots[index]!.from = -0.12 + (rank / slots.length) * 1.0));
  return slots;
})();

/** Wind drift: metres per minute along the wind, over this span before a cloud wraps round. */
const DRIFT_SPEED = 0.15;
const DRIFT_SPAN = 26;

// --- the cards ----------------------------------------------------------------------

const CARD_VERTEX = /* glsl */ `
attribute vec3 aCenter;
attribute vec2 aSize;
attribute float aVariant;
attribute float aFade;
varying vec2 vUv;
varying float vVariant;
varying float vFade;
varying vec2 vNdc;
varying vec3 vWorld;
void main() {
  // Billboard: the card always faces the camera.
  vec4 mv = modelViewMatrix * vec4(aCenter, 1.0);
  mv.xy += position.xy * aSize;
  gl_Position = projectionMatrix * mv;
  // The same point in the world (the mesh sits at the origin): along the camera's right and up axes.
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]);
  vec3 up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vWorld = aCenter + right * position.x * aSize.x + up * position.y * aSize.y;
  vUv = uv;
  vVariant = aVariant;
  vFade = aFade;
  vNdc = gl_Position.xy / gl_Position.w;
}`;

const CARD_FRAGMENT = /* glsl */ `
precision highp float;
uniform sampler2D uAtlas;
uniform vec3 uLight;
uniform vec3 uShade;
uniform vec3 uRim;
uniform float uRimAmount;
uniform vec2 uSunView;
uniform vec4 uKeepOut;
uniform float uOpacity;
uniform float uVisible;
// The building as boxes (x0, z0, x1, z1) between two heights; below uHeight.x it fades into the sky.
uniform vec4 uBox0;
uniform vec4 uBox1;
uniform vec3 uHeight; // solid bottom, top, where the building has faded
varying vec2 vUv;
varying float vVariant;
varying float vFade;
varying vec2 vNdc;
varying vec3 vWorld;

float boxDistance(vec3 p, vec4 b) {
  vec3 centre = vec3(b.x + b.z, uHeight.x + uHeight.y, b.y + b.w) * 0.5;
  vec3 extent = vec3(b.z - b.x, uHeight.y - uHeight.x, b.w - b.y) * 0.5; // ("half" is reserved in GLSL ES)
  vec3 q = abs(p - centre) - extent;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0);
}

void main() {
  vec4 t = texture2D(uAtlas, vec2(vUv.x, (vVariant + vUv.y) / ${VARIANTS}.0));
  if (t.a < 0.01) discard;
  // Light: from above (baked in the atlas) and from the sun's side of the card.
  float side = clamp(dot(normalize(vUv - vec2(0.5, 0.4) + 0.0001), uSunView) * 0.5 + 0.5, 0.0, 1.0);
  float light = clamp(0.12 + 0.62 * t.r + 0.38 * side * t.r, 0.0, 1.0);
  vec3 col = mix(uShade, uLight, light);
  float edge = 1.0 - smoothstep(0.0, 0.7, t.g);
  col = mix(col, uLight, 0.3 * edge * side);
  col = mix(col, uRim, clamp(uRimAmount * side * (0.3 + edge), 0.0, 1.0));
  // Never in front of the home itself.
  float keep = smoothstep(0.92, 1.3, length((vNdc - uKeepOut.xy) / uKeepOut.zw));
  // Thin out over the last metres before the building, with the cloud's own density as a fluffy edge,
  // so where a card meets a wall there is no cloud left to cut. Weaker where the building fades out below.
  float d = min(boxDistance(vWorld, uBox0), boxDistance(vWorld, uBox1));
  float near = smoothstep(0.0, 2.6, d + 0.9 * (t.g - 0.55));
  float solid = smoothstep(uHeight.z, uHeight.x, vWorld.y);
  float around = mix(1.0, near, solid);
  gl_FragColor = vec4(col, t.a * uOpacity * vFade * keep * around * uVisible);
}`;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const rgb = (c: [number, number, number]) => new Color(c[0] / 255, c[1] / 255, c[2] / 255);
const tmp = new Vector3();
const view = new Vector3();
const toCamera = new Vector3();

export function CloudBank({ sky }: { sky: Sky }) {
  const gl = useThree((s) => s.gl);
  const invalidate = useThree((s) => s.invalidate);
  const theme = useResolvedTheme();
  const previewMinutes = useUi((s) => s.skyPreview?.minutes ?? null);
  const now = useNow(60_000);
  const minutes = (now.getDay() * 1440 + (previewMinutes ?? now.getHours() * 60 + now.getMinutes())) % 10080;
  const info = useSceneInfo();
  const bearing = info.plan.northBearing;
  const style = useMemo(() => skyStyle(sky, theme, 0, bearing), [sky, theme, bearing]);

  // Where the home is: its centre at ground level, its size (the rings scale with it), the active floor's
  // box (clouds keep out of it on screen) and the building as a box for the shader.
  const layout = useMemo(() => {
    const [x0, y0, x1, y1] = info.planBounds;
    const [ax0, ay0, ax1, ay1] = info.activeBounds;
    const [bx0, by0, bx1, by1] = info.base.bounds;
    const ground = info.base.top;
    return {
      centre: new Vector3((x0 + x1) / 2, ground, -(y0 + y1) / 2),
      scale: Math.max(1, Math.max(x1 - x0, y1 - y0) / DESIGN_SIZE),
      corners: Array.from(
        { length: 8 },
        (_, i) => new Vector3(i & 1 ? ax1 : ax0, i & 2 ? info.activeTop : info.active.elevation, i & 4 ? -ay0 : -ay1),
      ),
      box: new Vector4(bx0, -by1, bx1, -by0),
      // The solid part of the base ends a storey down; the facades have faded some 5 m lower.
      height: new Vector3(ground - BASE_SOLID, info.activeTop + 0.2, ground - 7.35),
    };
  }, [info]);

  const atlas = useMemo(() => renderAtlas(gl), [gl]);
  const { groups, material } = useMemo(() => {
    const material = new ShaderMaterial({
      vertexShader: CARD_VERTEX,
      fragmentShader: CARD_FRAGMENT,
      transparent: true,
      depthWrite: false,
      depthTest: true,
      toneMapped: false,
      uniforms: {
        uAtlas: { value: atlas.texture },
        uLight: { value: new Color(1, 1, 1) },
        uShade: { value: new Color(0.8, 0.83, 0.88) },
        uRim: { value: new Color(1, 0.8, 0.6) },
        uRimAmount: { value: 0 },
        uSunView: { value: new Vector2(0, 1) },
        uKeepOut: { value: new Vector4(0, 0, 0.5, 0.5) },
        uOpacity: { value: 0 },
        uVisible: { value: 1 },
        uBox0: { value: new Vector4() },
        uBox1: { value: new Vector4() },
        uHeight: { value: new Vector3() },
      },
    });
    // Clouds behind the building are drawn before its fading facades, which then cover them as much as
    // they're still opaque (no hard edge where the solid storey ends); the rest is drawn after them.
    const groups = [cardGroup(material, 0.5), cardGroup(material, 2)] as const;
    return { groups, material };
  }, [atlas]);

  useEffect(
    () => () => {
      for (const g of groups) g.mesh.geometry.dispose();
      material.dispose();
      atlas.dispose();
    },
    [groups, material, atlas],
  );

  // Eased state: per-cloud fade (cover) and the colours, so weather changes drift in.
  const fades = useRef(new Float32Array(SLOTS.length));
  const colours = useRef<{ light: Color; shade: Color; rim: Color; rimAmount: number; opacity: number } | null>(null);
  const target = useMemo(() => {
    const c = style.cloudColors;
    return {
      fades: SLOTS.map((s) => clamp01((style.cloudCover - s.from) / 0.12)),
      light: rgb(c.light),
      shade: rgb(c.shade),
      rim: rgb(c.rim),
      rimAmount: c.rimAmount,
      opacity: style.cloudOpacity,
    };
  }, [style]);
  const sunWorld = useMemo(
    () => new Vector3(...sceneDirection(sky.sun.azimuth, Math.max(5, sky.sun.altitude), bearing)),
    [sky.sun.azimuth, sky.sun.altitude, bearing],
  );
  const wind = useMemo(() => new Vector3(...sceneDirection(90, 0, bearing)), [bearing]); // drifting towards the east

  useEffect(() => invalidate(), [target, minutes, invalidate]);

  useEffect(() => {
    (material.uniforms.uBox0!.value as Vector4).copy(layout.box);
    (material.uniforms.uBox1!.value as Vector4).copy(layout.box);
    (material.uniforms.uHeight!.value as Vector3).copy(layout.height);
    lastCamera.current.set(Infinity, 0, 0);
    invalidate();
  }, [layout, material, invalidate]);

  // Back-to-front order of the cards, rebuilt when the camera moves.
  const order = useRef<number[]>(SLOTS.map((_, i) => i));
  const lastCamera = useRef(new Vector3(Infinity, 0, 0));

  useFrame(({ camera }, delta) => {
    let moving = false;
    const k = 1 - Math.exp(-delta * 2.2);
    if (!colours.current) {
      colours.current = { light: target.light.clone(), shade: target.shade.clone(), rim: target.rim.clone(), rimAmount: target.rimAmount, opacity: target.opacity };
      fades.current.set(target.fades);
    } else {
      const c = colours.current;
      const ease = (from: number, to: number) => {
        if (Math.abs(to - from) < 0.002) return to;
        moving = true;
        return from + (to - from) * k;
      };
      c.light.lerp(target.light, k);
      c.shade.lerp(target.shade, k);
      c.rim.lerp(target.rim, k);
      c.rimAmount = ease(c.rimAmount, target.rimAmount);
      c.opacity = ease(c.opacity, target.opacity);
      for (let i = 0; i < SLOTS.length; i++) fades.current[i] = ease(fades.current[i]!, target.fades[i]!);
    }
    const c = colours.current;
    const u = material.uniforms;
    (u.uLight!.value as Color).copy(c.light);
    (u.uShade!.value as Color).copy(c.shade);
    (u.uRim!.value as Color).copy(c.rim);
    u.uRimAmount!.value = c.rimAmount;
    u.uOpacity!.value = c.opacity;

    // Sun direction on screen, for the sunlit side of each card.
    view.copy(sunWorld).transformDirection(camera.matrixWorldInverse);
    (u.uSunView!.value as Vector2).set(view.x, view.y + 1e-4).normalize();
    // Hidden in the top view (looking straight down).
    camera.getWorldDirection(tmp);
    u.uVisible!.value = 1 - clamp01((-tmp.y - 0.9) / 0.08);
    // Where the active floor is on screen (cards fade there).
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (const corner of layout.corners) {
      tmp.copy(corner).project(camera);
      x0 = Math.min(x0, tmp.x);
      x1 = Math.max(x1, tmp.x);
      y0 = Math.min(y0, tmp.y);
      y1 = Math.max(y1, tmp.y);
    }
    (u.uKeepOut!.value as Vector4).set((x0 + x1) / 2, (y0 + y1) / 2, ((x1 - x0) / 2) * 1.05, ((y1 - y0) / 2) * 1.05);

    // Positions (drifting with the wind, wrapping round with a fade) and back-to-front order.
    const cameraMoved = !lastCamera.current.equals(camera.position);
    if (cameraMoved) {
      lastCamera.current.copy(camera.position);
      const back = camera.getWorldDirection(tmp).negate().clone();
      order.current.sort((a, b) => depthOf(SLOTS[a]!, back, layout.scale) - depthOf(SLOTS[b]!, back, layout.scale));
    }
    camera.getWorldDirection(toCamera).negate();
    const counts = [0, 0];
    for (const slotIndex of order.current) {
      const s = SLOTS[slotIndex]!;
      const f = (s.phase + (minutes * DRIFT_SPEED) / DRIFT_SPAN) % 1;
      const along = (f - 0.5) * DRIFT_SPAN * layout.scale;
      const x = s.x * layout.scale + wind.x * along;
      const z = s.z * layout.scale + wind.z * along;
      // Behind the home's centre, seen from the camera?
      const g = x * toCamera.x + s.y * toCamera.y + z * toCamera.z < 0 ? 0 : 1;
      const { attributes } = groups[g];
      const i = counts[g]!++;
      const width = s.width * Math.sqrt(layout.scale);
      (attributes.center.array as Float32Array).set([layout.centre.x + x, layout.centre.y + s.y, layout.centre.z + z], i * 3);
      (attributes.size.array as Float32Array).set([width, width * 0.5], i * 2);
      (attributes.variant.array as Float32Array)[i] = s.variant;
      (attributes.fade.array as Float32Array)[i] = fades.current[slotIndex]! * clamp01(f / 0.12) * clamp01((1 - f) / 0.12);
    }
    groups.forEach((group, g) => {
      (group.mesh.geometry as InstancedBufferGeometry).instanceCount = counts[g]!;
      for (const a of Object.values(group.attributes)) a.needsUpdate = true;
    });
    if (moving) invalidate();
  });

  return (
    <>
      <primitive object={groups[0].mesh} />
      <primitive object={groups[1].mesh} />
    </>
  );
}

/** One instanced draw call for a set of cloud cards (room for all of them), drawn at `renderOrder`. */
function cardGroup(material: ShaderMaterial, renderOrder: number) {
  const base = new PlaneGeometry(1, 1);
  const geometry = new InstancedBufferGeometry();
  geometry.index = base.index;
  geometry.setAttribute('position', base.getAttribute('position'));
  geometry.setAttribute('uv', base.getAttribute('uv'));
  const n = SLOTS.length;
  const attributes = {
    center: new InstancedBufferAttribute(new Float32Array(n * 3), 3),
    size: new InstancedBufferAttribute(new Float32Array(n * 2), 2),
    variant: new InstancedBufferAttribute(new Float32Array(n), 1),
    fade: new InstancedBufferAttribute(new Float32Array(n), 1),
  };
  geometry.setAttribute('aCenter', attributes.center);
  geometry.setAttribute('aSize', attributes.size);
  geometry.setAttribute('aVariant', attributes.variant);
  geometry.setAttribute('aFade', attributes.fade);
  geometry.instanceCount = 0;
  const mesh = new Mesh(geometry, material);
  mesh.frustumCulled = false;
  mesh.renderOrder = renderOrder; // the building's fading facades are 1
  mesh.raycast = () => {};
  return { mesh, attributes };
}

/** Distance along the view direction (towards the camera): far cards are drawn first. */
function depthOf(s: Slot, toCamera: Vector3, scale: number) {
  return s.x * scale * toCamera.x + s.y * toCamera.y + s.z * scale * toCamera.z;
}
