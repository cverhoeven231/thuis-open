import { useThree } from '@react-three/fiber';
import type { Point, Rect } from '@thuis/shared';
import { useEffect, useMemo } from 'react';
import { BufferAttribute, BufferGeometry, CanvasTexture, Color, MeshStandardMaterial, Shape, ShapeGeometry, type Texture } from 'three';
import type { ScenePalette } from '../sceneColors';
import { useSceneInfo } from './sceneInfo';

/** How far the base visibly continues below the home before it has faded out. */
export const BASE_DEPTH = 10;
/** The upper part is solid (and hides clouds behind it); below it the facades fade into the sky. */
export const BASE_SOLID = 2.6;
/** A house on the ground stands on a plot: this much land around the outline, this thick, then a short fade. */
const PLOT_MARGIN = 1.6;
const PLOT_SOLID = 0.45;
const PLOT_DEPTH = 2.4;
const PLOT_CORNER = 0.9;

/** A rounded rectangle around the bounds, counter-clockwise in plan coordinates. */
export function plotOutline([x0, y0, x1, y1]: Rect, margin = PLOT_MARGIN, radius = PLOT_CORNER): Point[] {
  const ax = x0 - margin;
  const ay = y0 - margin;
  const bx = x1 + margin;
  const by = y1 + margin;
  const r = Math.min(radius, (bx - ax) / 2, (by - ay) / 2);
  const corners: Array<[number, number, number]> = [
    [bx - r, ay + r, -Math.PI / 2],
    [bx - r, by - r, 0],
    [ax + r, by - r, Math.PI / 2],
    [ax + r, ay + r, Math.PI],
  ];
  const out: Point[] = [];
  const steps = 6;
  for (const [cx, cy, start] of corners) {
    for (let i = 0; i <= steps; i++) {
      const a = start + (i / steps) * (Math.PI / 2);
      out.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
    }
  }
  return out;
}

/** The plot's flat top at `top`, lying in three.js space (plan y → −z). */
function plotTop(loop: readonly Point[], top: number): BufferGeometry {
  const shape = new Shape(loop.map(([x, y]) => ({ x, y }) as never));
  const geometry = new ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  geometry.translate(0, top, 0);
  return geometry;
}

/** Alpha strip for the fading part: solid at its top, gone at the bottom (read from the second UV set). */
function fadeTexture(): Texture {
  const h = 128;
  const canvas = document.createElement('canvas');
  canvas.width = 1;
  canvas.height = h;
  const ctx = canvas.getContext('2d')!;
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#fff');
  g.addColorStop(0.2, '#d9d9d9');
  g.addColorStop(0.5, '#737373');
  g.addColorStop(0.8, '#1f1f1f');
  g.addColorStop(1, '#000');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 1, h);
  const texture = new CanvasTexture(canvas);
  texture.channel = 1;
  return texture;
}

/**
 * Facades along the outline loops (counter-clockwise in plan, so every face
 * points outwards) between two depths below `top`. `uv1` runs 0 → 1 down
 * this part, for the fade.
 */
export function facades(loops: readonly Point[][], top: number, from: number, to: number): BufferGeometry {
  const y0 = top - from;
  const y1 = top - to;
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs1: number[] = [];
  for (const loop of loops) {
    // three.js space (x, z = −plan y).
    const ring = loop.map(([x, y]) => [x, -y] as const);
    for (let i = 0; i < ring.length; i++) {
      const [ax, az] = ring[i]!;
      const [bx, bz] = ring[(i + 1) % ring.length]!;
      // Outward normal, and triangles wound counter-clockwise as seen from outside.
      const nx = az - bz;
      const nz = bx - ax;
      const len = Math.hypot(nx, nz) || 1;
      const quad = [
        [ax, y0, az, 0],
        [bx, y1, bz, 1],
        [bx, y0, bz, 0],
        [ax, y0, az, 0],
        [ax, y1, az, 1],
        [bx, y1, bz, 1],
      ] as const;
      for (const [x, y, z, v] of quad) {
        positions.push(x, y, z);
        normals.push(nx / len, 0, nz / len);
        uvs1.push(0.5, 1 - v);
      }
    }
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(positions), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normals), 3));
  geometry.setAttribute('uv1', new BufferAttribute(new Float32Array(uvs1), 2));
  return geometry;
}

/**
 * What the home stands on, so it sits on something instead of floating. A
 * flat higher up: the building continues below it along the outline of the
 * lowest floor, solid for a storey's height, then fading into the sky (the
 * clouds drift over the fading part). A house at ground level: a plot of land
 * a little wider than the house, with a short fade below. Decorative: no
 * picking, no shadows cast.
 */
export function BuildingBase({ palette }: { palette: ScenePalette }) {
  const invalidate = useThree((s) => s.invalidate);
  const { base } = useSceneInfo();
  const materials = useMemo(() => {
    const alphaMap = fadeTexture();
    const solid = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
    const fading = new MeshStandardMaterial({ alphaMap, transparent: true, depthWrite: false, roughness: 0.95, metalness: 0 });
    return { alphaMap, solid, fading };
  }, []);
  const geometries = useMemo(() => {
    if (!base.grounded) {
      return { solid: facades(base.loops, base.top, 0, BASE_SOLID), fading: facades(base.loops, base.top, BASE_SOLID, BASE_DEPTH), top: null };
    }
    // Just under the floor slab, so the home's own floors always win where they overlap.
    const loop = plotOutline(base.bounds);
    const top = base.top - 0.01;
    return { solid: facades([loop], top, 0, PLOT_SOLID), fading: facades([loop], top, PLOT_SOLID, PLOT_DEPTH), top: plotTop(loop, top) };
  }, [base.loops, base.top, base.bounds, base.grounded]);

  useEffect(() => {
    materials.solid.color = new Color(palette.plinth);
    materials.fading.color = new Color(palette.plinth);
    invalidate();
  }, [materials, palette, invalidate]);

  useEffect(() => () => Object.values(materials).forEach((m) => m.dispose()), [materials]);
  useEffect(() => () => Object.values(geometries).forEach((g) => g?.dispose()), [geometries]);

  return (
    <>
      {geometries.top && <mesh geometry={geometries.top} material={materials.solid} receiveShadow raycast={() => {}} />}
      <mesh geometry={geometries.solid} material={materials.solid} receiveShadow raycast={() => {}} />
      {/* Drawn before the clouds (renderOrder), which then drift over it. */}
      <mesh geometry={geometries.fading} material={materials.fading} receiveShadow renderOrder={1} raycast={() => {}} />
    </>
  );
}
