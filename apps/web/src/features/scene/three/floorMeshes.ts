import { floorStyleOf, PLAN_DEFAULTS, type FloorStyle, type PlanRoom } from '@thuis/shared';
import {
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  Shape,
  ShapeGeometry,
  Sphere,
  Vector2,
  Vector3,
  type Material,
} from 'three';
import type { FloorBuild } from '../model/build';
import type { FloorRole } from '../model/floors';
import { clippedBand, wallClip, type Piece } from '../model/pieces';
import { allocatePrisms, collapsePrism, writePrism, type PrismBuffers, type Rgb } from '../model/prisms';
import type { ScenePalette } from '../sceneColors';

/*
 * One floor of the plan as three.js objects: the wall pieces merged into one
 * opaque mesh (walls, frames, thresholds and railings share a material and
 * differ by vertex colour) and one glass mesh, the slab, the soft contact
 * shadows along the walls, and a mesh per room floor (each room has its own
 * colour for selection, temperature and the like, and is what a tap hits).
 *
 * The floor's group stands at its elevation; everything in it is relative to
 * the floor. Walls sink and rise by rewriting their pieces in place.
 */

/** Room floors lie this far above the slab (a floor finish); the walls stand on the slab. */
export const FLOOR_Y = 0.01;
const CONTACT_Y = FLOOR_Y + 0.0015;

export interface RoomFloor {
  room: PlanRoom;
  style: FloorStyle;
  mesh: Mesh;
  material: MeshStandardMaterial;
}

export interface FloorObjects {
  build: FloorBuild;
  group: Group;
  solid: { buffers: PrismBuffers; geometry: BufferGeometry; mesh: Mesh };
  glass: { buffers: PrismBuffers; geometry: BufferGeometry; mesh: Mesh };
  slab: Mesh | null;
  slabMaterial: MeshStandardMaterial;
  contact: Mesh | null;
  rooms: RoomFloor[];
  /** Per wall (FloorBuild.walls order): where it stands now (0 cut … 1 full; −1 = not placed yet) and where it is going. */
  lift: Float32Array;
  target: Float32Array;
  /** What the floor is in the view now, and the piece colours that go with it (set by the model). */
  role: FloorRole | null;
  colors: PieceColors | null;
}

/** Materials shared by every floor. */
export interface SharedMaterials {
  solid: MeshStandardMaterial;
  glass: MeshStandardMaterial;
  contact: MeshBasicMaterial;
}

export function createSharedMaterials(palette: ScenePalette): SharedMaterials {
  return {
    solid: new MeshStandardMaterial({ vertexColors: true, roughness: 0.92, metalness: 0 }),
    glass: new MeshStandardMaterial({
      color: palette.glass,
      transparent: true,
      opacity: 0.38,
      roughness: 0.1,
      metalness: 0,
      depthWrite: false,
    }),
    contact: new MeshBasicMaterial({
      color: '#000000',
      vertexColors: true,
      transparent: true,
      opacity: palette.contact,
      depthWrite: false,
      side: DoubleSide,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -2,
    }),
  };
}

const noRaycast = () => {};

function geometryOf(buffers: PrismBuffers): BufferGeometry {
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(buffers.position, 3));
  g.setAttribute('normal', new BufferAttribute(buffers.normal, 3));
  g.setAttribute('color', new BufferAttribute(buffers.color, 3));
  g.setIndex(new BufferAttribute(buffers.index, 1));
  return g;
}

/** A bounding sphere around every piece at full height (cut walls only shrink inside it). */
function boundsOf(pieces: readonly Piece[]): Sphere {
  const min = new Vector3(Infinity, 0, Infinity);
  const max = new Vector3(-Infinity, 0, -Infinity);
  for (const p of pieces) {
    for (const [x, y] of p.quad) {
      min.x = Math.min(min.x, x);
      max.x = Math.max(max.x, x);
      min.z = Math.min(min.z, -y);
      max.z = Math.max(max.z, -y);
    }
    max.y = Math.max(max.y, p.y1);
  }
  if (!pieces.length) return new Sphere(new Vector3(), 0.01);
  const centre = min.clone().add(max).multiplyScalar(0.5);
  return new Sphere(centre, centre.distanceTo(max) + 0.01);
}

function slabGeometry(build: FloorBuild): BufferGeometry | null {
  if (!build.outline.length) return null;
  const shapes = build.outline.map((loop) => new Shape(loop.map(([x, y]) => new Vector2(x, y))));
  const g = new ExtrudeGeometry(shapes, { depth: build.slab, bevelEnabled: false });
  // Extruded along +z in plan space; turned so plan y runs along −z and the slab ends at the floor.
  g.rotateX(-Math.PI / 2);
  g.translate(0, -build.slab, 0);
  return g;
}

function contactGeometry(build: FloorBuild): BufferGeometry | null {
  if (!build.contact.length) return null;
  const n = build.contact.length;
  const position = new Float32Array(n * 8 * 3);
  const color = new Float32Array(n * 8 * 4);
  const index = new Uint32Array(n * 18);
  build.contact.forEach((strip, s) => {
    const v = s * 8;
    // Vertices 0–3 along the wall, 4–7 where the shade has faded; darkness only in the alpha channel.
    [...strip.near, ...strip.far].forEach(([x, y], k) => {
      position.set([x, CONTACT_Y, -y], (v + k) * 3);
      color.set([0, 0, 0, k < 4 ? strip.alpha[k]! : 0], (v + k) * 4);
    });
    for (let q = 0; q < 3; q++) {
      // Either winding: the material draws both sides.
      index.set([v + q, v + q + 1, v + q + 5, v + q, v + q + 5, v + q + 4], s * 18 + q * 6);
    }
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(position, 3));
  g.setAttribute('color', new BufferAttribute(color, 4));
  g.setIndex(new BufferAttribute(index, 1));
  return g;
}

function roomGeometry(room: PlanRoom): BufferGeometry {
  const g = new ShapeGeometry(new Shape(room.polygon.map(([x, y]) => new Vector2(x, y))));
  g.rotateX(-Math.PI / 2);
  return g;
}

export function createFloorObjects(build: FloorBuild, shared: SharedMaterials): FloorObjects {
  const group = new Group();
  group.position.y = build.floor.elevation;
  group.userData.floorId = build.floor.id;

  const solidBuffers = allocatePrisms(build.solid.length);
  const solidGeometry = geometryOf(solidBuffers);
  solidGeometry.boundingSphere = boundsOf(build.solid);
  const solidMesh = new Mesh(solidGeometry, shared.solid);
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  solidMesh.raycast = noRaycast;
  solidMesh.userData.floorId = build.floor.id;
  group.add(solidMesh);

  const glassBuffers = allocatePrisms(build.glass.length);
  const glassGeometry = geometryOf(glassBuffers);
  glassGeometry.boundingSphere = boundsOf(build.glass);
  const glassMesh = new Mesh(glassGeometry, shared.glass);
  glassMesh.raycast = noRaycast;
  glassMesh.renderOrder = 2;
  group.add(glassMesh);

  const slabMaterial = new MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  const slabGeo = slabGeometry(build);
  let slab: Mesh | null = null;
  if (slabGeo) {
    slab = new Mesh(slabGeo, slabMaterial);
    slab.castShadow = true;
    slab.receiveShadow = true;
    slab.raycast = noRaycast;
    group.add(slab);
  }

  const contactGeo = contactGeometry(build);
  let contact: Mesh | null = null;
  if (contactGeo) {
    contact = new Mesh(contactGeo, shared.contact);
    contact.raycast = noRaycast;
    contact.renderOrder = 1;
    group.add(contact);
  }

  const rooms: RoomFloor[] = [];
  for (const room of build.floor.rooms) {
    if (room.polygon.length < 3) continue;
    const material = new MeshStandardMaterial({ roughness: 0.92, metalness: 0 });
    const mesh = new Mesh(roomGeometry(room), material);
    mesh.position.y = FLOOR_Y;
    mesh.receiveShadow = true;
    mesh.userData.roomId = room.id;
    mesh.userData.floorId = build.floor.id;
    group.add(mesh);
    rooms.push({ room, style: floorStyleOf(room), mesh, material });
  }

  const lift = new Float32Array(build.walls.length).fill(-1);
  const target = new Float32Array(build.walls.length);
  return {
    build,
    group,
    solid: { buffers: solidBuffers, geometry: solidGeometry, mesh: solidMesh },
    glass: { buffers: glassBuffers, geometry: glassGeometry, mesh: glassMesh },
    slab,
    slabMaterial,
    contact,
    rooms,
    lift,
    target,
    role: null,
    colors: null,
  };
}

export function disposeFloorObjects(fo: FloorObjects): void {
  fo.solid.geometry.dispose();
  fo.glass.geometry.dispose();
  fo.slab?.geometry.dispose();
  fo.slabMaterial.dispose();
  fo.contact?.geometry.dispose();
  for (const r of fo.rooms) {
    r.mesh.geometry.dispose();
    r.material.dispose();
  }
}

export function disposeShared(shared: SharedMaterials): void {
  for (const m of Object.values(shared) as Material[]) m.dispose();
}

// --- colours ------------------------------------------------------------------------

export interface PieceColors {
  wall: Rgb;
  wallExterior: Rgb;
  wallCut: Rgb;
  frame: Rgb;
  threshold: Rgb;
  railing: Rgb;
  foot: number;
}

const tmp = new Color();
const bg = new Color();

/** Linear colour of a palette entry, moved `dim` of the way towards the background. */
function linear(hex: string, palette: ScenePalette, dim: number): Rgb {
  tmp.set(hex);
  if (dim > 0) tmp.lerp(bg.set(palette.background), dim);
  return [tmp.r, tmp.g, tmp.b];
}

export function pieceColors(palette: ScenePalette, dim: number): PieceColors {
  return {
    wall: linear(palette.wall, palette, dim),
    wallExterior: linear(palette.wallExterior, palette, dim),
    wallCut: linear(palette.wallCut, palette, dim),
    frame: linear(palette.frame, palette, dim),
    threshold: linear(palette.threshold, palette, dim),
    railing: linear(palette.railing, palette, dim),
    foot: palette.foot,
  };
}

/** The colour a room's floor has by its style. */
export function floorColor(palette: ScenePalette, style: FloorStyle): string {
  return style === 'wet' ? palette.floorWet : style === 'utility' ? palette.floorUtility : style === 'outdoor' ? palette.floorOutdoor : palette.floor;
}

export function dimmedColor(hex: string, palette: ScenePalette, dim: number, out = new Color()): Color {
  out.set(hex);
  if (dim > 0) out.lerp(bg.set(palette.background), dim);
  return out;
}

// --- writing pieces -------------------------------------------------------------------

const WHITE: Rgb = [1, 1, 1];

function writeSolid(fo: FloorObjects, index: number, clip: number, colors: PieceColors) {
  const piece = fo.build.solid[index]!;
  const band = clippedBand(piece, clip);
  if (!band) {
    collapsePrism(fo.solid.buffers, index, piece.quad[0], piece.y0);
    return;
  }
  const cut = band[1] < piece.y1 - 1e-4;
  let side: Rgb;
  let top: Rgb;
  let foot = 1;
  switch (piece.kind) {
    case 'wall':
    case 'wallExterior':
      side = piece.kind === 'wall' ? colors.wall : colors.wallExterior;
      top = cut ? colors.wallCut : side;
      foot = piece.y0 < 1e-6 ? colors.foot : 1;
      break;
    case 'frame':
      side = top = colors.frame;
      break;
    case 'threshold':
      side = top = colors.threshold;
      break;
    default:
      side = top = colors.railing;
  }
  writePrism(fo.solid.buffers, index, piece.quad, band[0], band[1], { top, side, foot });
}

function writeGlass(fo: FloorObjects, index: number, clip: number) {
  const piece = fo.build.glass[index]!;
  const band = clippedBand(piece, clip);
  if (!band) collapsePrism(fo.glass.buffers, index, piece.quad[0], piece.y0);
  else writePrism(fo.glass.buffers, index, piece.quad, band[0], band[1], { top: WHITE, side: WHITE, foot: 1 });
}

/** Rewrites one wall's pieces at its current lift. */
export function writeWall(fo: FloorObjects, wallIndex: number, colors: PieceColors): void {
  const wall = fo.build.walls[wallIndex]!;
  const clip = wallClip(wall.top, PLAN_DEFAULTS.cutHeight, Math.max(0, fo.lift[wallIndex]!));
  for (const i of wall.solid) writeSolid(fo, i, clip, colors);
  for (const i of wall.glass) writeGlass(fo, i, clip);
}

/** Rewrites everything (new colours, or the first time). Pieces without a wall (railings) never move. */
export function writeAll(fo: FloorObjects, colors: PieceColors): void {
  fo.build.solid.forEach((p, i) => {
    if (p.wallId === null) writeSolid(fo, i, Infinity, colors);
  });
  fo.build.glass.forEach((p, i) => {
    if (p.wallId === null) writeGlass(fo, i, Infinity);
  });
  for (let w = 0; w < fo.build.walls.length; w++) writeWall(fo, w, colors);
  markDirty(fo);
}

export function markDirty(fo: FloorObjects): void {
  for (const g of [fo.solid.geometry, fo.glass.geometry]) {
    g.attributes.position!.needsUpdate = true;
    g.attributes.normal!.needsUpdate = true;
    g.attributes.color!.needsUpdate = true;
  }
}
