import { z } from 'zod';
import { domainOf, ENTITY_ROLES, PLAN_ID_PATTERN, PLAN_LIMITS, ROLE_DOMAINS, type EntityRole, type Mapping } from '@thuis/shared';

export const ENTITY_ID_PATTERN = /^[a-z_]+\.[a-z0-9_]+$/;

export const entityIdSchema = z.string().max(255).regex(ENTITY_ID_PATTERN, 'invalid entity id');

const roleSchema = z.enum(ENTITY_ROLES as unknown as [EntityRole, ...EntityRole[]]);
/** A room id of the plan; whether the room exists is checked against the plan (HomeService). */
export const roomIdSchema = z.string().regex(PLAN_ID_PATTERN, 'invalid room id');
const roomSchema = roomIdSchema;

const mappedEntitySchema = z.object({
  entityId: entityIdSchema.describe('Home Assistant entity id, e.g. light.kitchen_spots.'),
  role: roleSchema.describe('What Thuis uses it for; must fit the domain (thermostat → climate.*, temperature/humidity/battery/train/vacuum_detail → sensor.*, light → light.*, …).'),
  room: roomSchema.nullable().describe('A room id from the floor plan, or null for the whole home (weather, calendars, shopping list, trains, rules).'),
  // An emptied label field means "use the Home Assistant name".
  label: z
    .string()
    .trim()
    .max(60, 'label can be at most 60 characters')
    .optional()
    .transform((v) => v || undefined)
    .describe('Name in the app; leave out to use the Home Assistant name.'),
  deviceId: z.string().min(1).max(128).optional().describe('Home Assistant device id; links batteries and vacuum details to their device. Copy it from the discovery suggestion.'),
  // Trains: the weekdays a route matters (ISO, 1 = Monday); none or all seven means every day.
  days: z
    .array(z.int().min(1).max(7))
    .max(7)
    .optional()
    .transform((v) => {
      const days = [...new Set(v ?? [])].sort((a, b) => a - b);
      return days.length && days.length < 7 ? days : undefined;
    })
    .describe('Trains: weekdays the route matters (1 = Monday … 7 = Sunday); leave out for every day.'),
  // Calendars: the colour of their events.
  color: z
    .string()
    .regex(/^#[0-9a-fA-F]{6}$/)
    .optional()
    .describe('Calendars: colour of their events, #rrggbb.'),
  // Calendars: left out of the home screen's agenda list; false is the default and isn't stored.
  hideOnHome: z
    .boolean()
    .optional()
    .transform((v) => v || undefined)
    .describe("Calendars: true keeps its events out of the home screen's agenda list."),
  // Unknown keys are dropped, so files with the lamp placements of earlier versions still load.
});

const vacuumRoomSchema = z
  .object({
    room: roomSchema.describe('A room id from the floor plan.'),
    areaId: z.string().min(1).max(128).optional().describe('Home Assistant area id the vacuum cleans for this room (vacuum.clean_area).'),
    segmentId: z.int().min(0).max(1_000_000).optional().describe("The robot's own segment number for this room (Roborock)."),
    name: z.string().trim().max(60).optional(),
  })
  .refine((t) => t.areaId !== undefined || t.segmentId !== undefined, 'areaId or segmentId is required');

export const mappingInputSchema = z
  .object({
    version: z.literal(1),
    entities: z.array(mappedEntitySchema).max(500).describe('The approved entities: only these are shown and can be controlled.'),
    vacuumRooms: z.array(vacuumRoomSchema).max(PLAN_LIMITS.roomsPerFloor * PLAN_LIMITS.floors).optional(),
    updatedAt: z.string().optional(),
  })
  .superRefine((mapping, ctx) => {
    const seen = new Set<string>();
    mapping.entities.forEach((entity, index) => {
      if (seen.has(entity.entityId)) {
        ctx.addIssue({ code: 'custom', path: ['entities', index, 'entityId'], message: `${entity.entityId} is listed twice` });
      }
      seen.add(entity.entityId);
      if (!ROLE_DOMAINS[entity.role].includes(domainOf(entity.entityId))) {
        ctx.addIssue({
          code: 'custom',
          path: ['entities', index, 'role'],
          message: `role '${entity.role}' does not fit ${entity.entityId}`,
        });
      }
    });
    const rooms = new Set<string>();
    mapping.vacuumRooms?.forEach((target, index) => {
      if (rooms.has(target.room)) {
        ctx.addIssue({ code: 'custom', path: ['vacuumRooms', index, 'room'], message: `room ${target.room} is listed twice` });
      }
      rooms.add(target.room);
    });
  });

/** The device mapping as JSON Schema (draft 2020-12), for tools and AI agents. Also checked by the server: each entity once, the role fits the entity's domain, rooms exist in the floor plan, new entities exist in Home Assistant. */
export function mappingJsonSchema(): Record<string, unknown> {
  return {
    $id: 'https://github.com/ThomasGertenbach/thuis-open/blob/main/docs/schema/mapping.schema.json',
    title: 'Thuis Open device mapping',
    description:
      "Which Home Assistant entities Thuis shows, with their role and room. Also checked by the server: each entity once, the role fits the entity's domain (see ROLE_DOMAINS), rooms exist in the floor plan, new entities exist in Home Assistant. Saved with PUT /api/mapping.",
    ...z.toJSONSchema(mappingInputSchema, { io: 'input' }),
  };
}

export type MappingValidation = { ok: true; mapping: Mapping } | { ok: false; errors: string[] };

/** Validates untrusted mapping JSON (file or PUT body). `updatedAt` is kept as given. */
export function parseMapping(input: unknown): MappingValidation {
  const result = mappingInputSchema.safeParse(input);
  if (!result.success) {
    return {
      ok: false,
      errors: result.error.issues.map((issue) =>
        issue.path.length ? `${issue.path.join('.')}: ${issue.message}` : issue.message,
      ),
    };
  }
  const { entities, vacuumRooms, updatedAt } = result.data;
  return {
    ok: true,
    mapping: {
      version: 1,
      entities: entities.map((e) => ({
        entityId: e.entityId,
        role: e.role,
        room: e.room,
        ...(e.label !== undefined ? { label: e.label } : {}),
        ...(e.deviceId !== undefined ? { deviceId: e.deviceId } : {}),
        ...(e.days !== undefined && e.role === 'train' ? { days: e.days } : {}),
        ...(e.color !== undefined && e.role === 'calendar' ? { color: e.color.toLowerCase() } : {}),
        ...(e.hideOnHome && e.role === 'calendar' ? { hideOnHome: true } : {}),
      })),
      vacuumRooms: (vacuumRooms ?? []).map((t) => ({
        room: t.room,
        ...(t.areaId !== undefined ? { areaId: t.areaId } : {}),
        ...(t.segmentId !== undefined ? { segmentId: t.segmentId } : {}),
        ...(t.name ? { name: t.name } : {}),
      })),
      updatedAt: updatedAt ?? new Date(0).toISOString(),
    },
  };
}
