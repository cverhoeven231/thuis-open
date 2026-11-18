import { z } from 'zod';
import { PLAN_ID_PATTERN, PLAN_LIMITS, PLAN_VERSION, ROOM_TYPES, type HomePlan } from '@thuis/shared';

const id = z.string().regex(PLAN_ID_PATTERN, 'invalid id').describe('Lower-case id: letters, digits, - and _ (max 64), starting with a letter or digit.');
const coord = z.number().finite().min(-PLAN_LIMITS.extent).max(PLAN_LIMITS.extent);
const point = z.tuple([coord, coord]).describe('[x, y] in metres. x to the right, y up (away from the viewer), as drawn in the editor.');
const name = z.string().trim().max(PLAN_LIMITS.nameLength);
/** Rounded to the millimetre, so the stored file stays readable. */
const mm = (n: number) => Math.round(n * 1000) / 1000;
const roundPoint = ([x, y]: [number, number]): [number, number] => [mm(x), mm(y)];

const wallSchema = z
  .object({
    id,
    a: point.describe('Start of the wall\'s centre line, metres.'),
    b: point.describe('End of the wall\'s centre line, metres. Walls that meet share the exact same end point; a wall ending on the middle of another wall makes a T-junction.'),
    thickness: z.number().finite().min(0.02).max(2).describe('Metres. Typical: 0.3 outside walls, 0.1 inside walls.'),
    height: z.number().finite().min(0.3).max(20).optional().describe('Metres above the floor; leave out to use the floor\'s ceiling height.'),
  })
  .describe('A straight wall, as its centre line.');

const openingSchema = z
  .object({
    id,
    wallId: id.describe('The wall it is in (same floor).'),
    type: z.enum(['door', 'window', 'opening', 'slidingDoor']).describe('opening = a gap without a door leaf.'),
    offset: z.number().finite().min(0).max(PLAN_LIMITS.extent * 3).describe('Distance along the wall from wall.a to the CENTRE of the opening, metres. Kept inside the wall.'),
    width: z.number().finite().min(0.1).max(30).describe('Metres. Typical: door 0.8–0.9, window 1.0–2.0, sliding door 2.0–3.0.'),
    sill: z.number().finite().min(0).max(20).describe('Bottom of the opening above the floor, metres: 0 for doors, about 0.9 for windows.'),
    head: z.number().finite().min(0.1).max(20).describe('Top of the opening above the floor, metres: about 2.1 for doors, 2.2 for windows. Must be above sill.'),
    hinge: z.enum(['start', 'end']).optional().describe('Doors: the end of the gap the hinge is at, seen from wall.a towards wall.b.'),
    swing: z.enum(['left', 'right']).optional().describe('Doors: the side of the wall the door opens to, seen from wall.a towards wall.b.'),
  })
  .refine((o) => o.head > o.sill, 'the top of an opening must be above its bottom')
  .describe('A door, window, plain opening or sliding door in a wall.');

const roomSchema = z
  .object({
    id: id.describe('Stable room id, unique in the whole home: devices are mapped to it. Derive it from the name ("Living room" → "living-room") and keep it when renaming.'),
    name: name.min(1).describe('Shown in the app, in the household\'s language.'),
    type: z.enum(ROOM_TYPES).describe('Decides the icon, the floor look in 3D and which Home Assistant names suggest this room.'),
    kind: z.enum(['indoor', 'outdoor']).describe('outdoor for a garden, balcony or terrace.'),
    polygon: z
      .array(point)
      .max(PLAN_LIMITS.polygonPoints)
      .refine((p) => p.length === 0 || p.length >= 3, 'a room outline needs at least three corners')
      .describe('Outline along the centre lines of the surrounding walls, metres, 3 or more corners (any winding). [] = not drawn yet: the room still works for devices, just not in 3D.'),
    floorStyle: z.enum(['dry', 'wet', 'utility', 'outdoor']).optional().describe('Floor look in 3D; leave out to follow the type.'),
  })
  .describe('A room: what devices are mapped to.');

const backgroundSchema = z.object({
  imageId: z.string().regex(/^[a-f0-9]{16,64}$/),
  width: z.int().min(1).max(20_000),
  height: z.int().min(1).max(20_000),
  scale: z.number().finite().positive().max(10),
  origin: point,
  rotation: z.number().finite().min(-360).max(360),
  opacity: z.number().finite().min(0).max(1),
});

const floorSchema = z.object({
  id,
  name: name.min(1).describe('Shown in the floor switcher, e.g. "Ground floor".'),
  elevation: z.number().finite().min(-50).max(500).describe('Height of the floor surface above ground level, metres. A floor above another: below.elevation + below.height + 0.3 (the slab).'),
  height: z.number().finite().min(1).max(20).describe('Ceiling height, metres (typically 2.4–2.8).'),
  walls: z.array(wallSchema).max(PLAN_LIMITS.wallsPerFloor),
  openings: z.array(openingSchema).max(PLAN_LIMITS.openingsPerFloor),
  rooms: z.array(roomSchema).max(PLAN_LIMITS.roomsPerFloor),
  background: backgroundSchema.optional().describe('Tracing image under this floor in the editor (set by the editor; leave out).'),
});

export const planSchema = z
  .object({
    version: z.literal(PLAN_VERSION),
    northBearing: z.number().finite().min(-360).max(720).describe('Compass bearing of the plan\'s +y direction, degrees clockwise from north (0 = up is north, 90 = up is east). Used for sunlight in 3D.'),
    floors: z.array(floorSchema).max(PLAN_LIMITS.floors).describe('Every floor; order doesn\'t matter (sorted by elevation).'),
    updatedAt: z.string().optional().describe('Set by the server.'),
  })
  .superRefine((plan, ctx) => {
    const floorIds = new Set<string>();
    const roomIds = new Set<string>();
    plan.floors.forEach((floor, f) => {
      if (floorIds.has(floor.id)) ctx.addIssue({ code: 'custom', path: ['floors', f, 'id'], message: `floor ${floor.id} appears twice` });
      floorIds.add(floor.id);
      const wallIds = new Set<string>();
      floor.walls.forEach((wall, w) => {
        if (wallIds.has(wall.id)) ctx.addIssue({ code: 'custom', path: ['floors', f, 'walls', w, 'id'], message: `wall ${wall.id} appears twice` });
        wallIds.add(wall.id);
      });
      const openingIds = new Set<string>();
      floor.openings.forEach((opening, o) => {
        if (openingIds.has(opening.id)) ctx.addIssue({ code: 'custom', path: ['floors', f, 'openings', o, 'id'], message: `opening ${opening.id} appears twice` });
        openingIds.add(opening.id);
        if (!wallIds.has(opening.wallId)) {
          ctx.addIssue({ code: 'custom', path: ['floors', f, 'openings', o, 'wallId'], message: `opening ${opening.id} is in a wall that does not exist` });
        }
      });
      floor.rooms.forEach((room, r) => {
        // Devices are mapped to room ids, so they must be unique in the whole home.
        if (roomIds.has(room.id)) ctx.addIssue({ code: 'custom', path: ['floors', f, 'rooms', r, 'id'], message: `room ${room.id} appears twice` });
        roomIds.add(room.id);
      });
    });
  });

/** The plan as JSON Schema (draft 2020-12), for tools and AI agents that write plans. The cross-checks in superRefine (unique ids, openings in existing walls) are described, not encoded. */
export function planJsonSchema(): Record<string, unknown> {
  return {
    $id: 'https://github.com/ThomasGertenbach/thuis-open/blob/main/docs/schema/plan.schema.json',
    title: 'Thuis Open floor plan',
    description:
      'A home as floors with walls (centre lines), openings and rooms, in metres. Also checked by the server: ids unique per floor, room ids unique in the whole home, every opening in an existing wall of its floor. Saved with PUT /api/plan.',
    ...z.toJSONSchema(planSchema, { io: 'input' }),
  };
}

export type PlanValidation = { ok: true; plan: HomePlan } | { ok: false; errors: string[] };

/** Validates untrusted plan JSON (file or PUT body) and normalises it (unknown keys dropped, millimetres). */
export function parsePlan(input: unknown): PlanValidation {
  const result = planSchema.safeParse(input);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.slice(0, 20).map((issue) => (issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message)),
    };
  }
  const p = result.data;
  return {
    ok: true,
    plan: {
      version: PLAN_VERSION,
      northBearing: ((p.northBearing % 360) + 360) % 360,
      floors: p.floors.map((f) => ({
        id: f.id,
        name: f.name,
        elevation: mm(f.elevation),
        height: mm(f.height),
        walls: f.walls.map((w) => ({
          id: w.id,
          a: roundPoint(w.a),
          b: roundPoint(w.b),
          thickness: mm(w.thickness),
          ...(w.height !== undefined ? { height: mm(w.height) } : {}),
        })),
        openings: f.openings.map((o) => ({
          id: o.id,
          wallId: o.wallId,
          type: o.type,
          offset: mm(o.offset),
          width: mm(o.width),
          sill: mm(o.sill),
          head: mm(o.head),
          ...(o.type === 'door' ? { hinge: o.hinge ?? 'start', swing: o.swing ?? 'left' } : {}),
        })),
        rooms: f.rooms.map((r) => ({
          id: r.id,
          name: r.name,
          type: r.type,
          kind: r.kind,
          polygon: r.polygon.map(roundPoint),
          ...(r.floorStyle ? { floorStyle: r.floorStyle } : {}),
        })),
        ...(f.background
          ? { background: { ...f.background, origin: roundPoint(f.background.origin), opacity: Math.round(f.background.opacity * 100) / 100 } }
          : {}),
      })),
      updatedAt: p.updatedAt ?? new Date(0).toISOString(),
    },
  };
}
