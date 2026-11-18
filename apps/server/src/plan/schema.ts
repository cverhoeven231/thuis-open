import { z } from 'zod';
import { PLAN_ID_PATTERN, PLAN_LIMITS, PLAN_VERSION, ROOM_TYPES, type HomePlan } from '@thuis/shared';

const id = z.string().regex(PLAN_ID_PATTERN, 'invalid id');
const coord = z.number().finite().min(-PLAN_LIMITS.extent).max(PLAN_LIMITS.extent);
const point = z.tuple([coord, coord]);
const name = z.string().trim().max(PLAN_LIMITS.nameLength);
/** Rounded to the millimetre, so the stored file stays readable. */
const mm = (n: number) => Math.round(n * 1000) / 1000;
const roundPoint = ([x, y]: [number, number]): [number, number] => [mm(x), mm(y)];

const wallSchema = z.object({
  id,
  a: point,
  b: point,
  thickness: z.number().finite().min(0.02).max(2),
  height: z.number().finite().min(0.3).max(20).optional(),
});

const openingSchema = z
  .object({
    id,
    wallId: id,
    type: z.enum(['door', 'window', 'opening', 'slidingDoor']),
    offset: z.number().finite().min(0).max(PLAN_LIMITS.extent * 3),
    width: z.number().finite().min(0.1).max(30),
    sill: z.number().finite().min(0).max(20),
    head: z.number().finite().min(0.1).max(20),
    hinge: z.enum(['start', 'end']).optional(),
    swing: z.enum(['left', 'right']).optional(),
  })
  .refine((o) => o.head > o.sill, 'the top of an opening must be above its bottom');

const roomSchema = z.object({
  id,
  name: name.min(1),
  type: z.enum(ROOM_TYPES),
  kind: z.enum(['indoor', 'outdoor']),
  polygon: z
    .array(point)
    .max(PLAN_LIMITS.polygonPoints)
    .refine((p) => p.length === 0 || p.length >= 3, 'a room outline needs at least three corners'),
  floorStyle: z.enum(['dry', 'wet', 'utility', 'outdoor']).optional(),
});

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
  name: name.min(1),
  elevation: z.number().finite().min(-50).max(500),
  height: z.number().finite().min(1).max(20),
  walls: z.array(wallSchema).max(PLAN_LIMITS.wallsPerFloor),
  openings: z.array(openingSchema).max(PLAN_LIMITS.openingsPerFloor),
  rooms: z.array(roomSchema).max(PLAN_LIMITS.roomsPerFloor),
  background: backgroundSchema.optional(),
});

const planSchema = z
  .object({
    version: z.literal(PLAN_VERSION),
    northBearing: z.number().finite().min(-360).max(720),
    floors: z.array(floorSchema).max(PLAN_LIMITS.floors),
    updatedAt: z.string().optional(),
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
