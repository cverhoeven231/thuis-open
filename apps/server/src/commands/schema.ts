import { z } from 'zod';
import { PLAN_ID_PATTERN, PLAY_TRACKS_MAX, TODO_SUMMARY_MAX, type Command, type MediaTransportAction, type VacuumSimpleAction } from '@thuis/shared';
import { entityIdSchema } from '../mapping/schema';

const one = z.tuple([entityIdSchema]);
const many = z
  .array(entityIdSchema)
  .min(1)
  .max(30)
  .refine((ids) => new Set(ids).size === ids.length, 'duplicate entity ids');

const MEDIA_TRANSPORT: readonly MediaTransportAction[] = [
  'media_player.media_play',
  'media_player.media_pause',
  'media_player.media_play_pause',
  'media_player.media_next_track',
  'media_player.media_previous_track',
  'media_player.media_stop',
];

const VACUUM_SIMPLE: readonly VacuumSimpleAction[] = [
  'vacuum.start',
  'vacuum.pause',
  'vacuum.stop',
  'vacuum.return_to_base',
  'vacuum.locate',
  'vacuum.clean_spot',
];

const text = (max: number) => z.string().min(1).max(max);

const commandSchemas = [
  z.strictObject({
    action: z.literal('light.turn_on'),
    entityIds: many,
    data: z
      .strictObject({
        brightness_pct: z.number().min(0).max(100).optional(),
        color_temp_kelvin: z.number().min(1000).max(12000).optional(),
        hs_color: z.tuple([z.number().min(0).max(360), z.number().min(0).max(100)]).optional(),
        transition: z.number().min(0).max(30).optional(),
      })
      .refine((d) => !(d.color_temp_kelvin !== undefined && d.hs_color !== undefined), 'choose a color or a color temperature')
      .optional(),
  }),
  z.strictObject({
    action: z.literal('light.turn_off'),
    entityIds: many,
    data: z.strictObject({ transition: z.number().min(0).max(30).optional() }).optional(),
  }),
  z.strictObject({
    action: z.literal('climate.set_temperature'),
    entityIds: one,
    data: z.strictObject({ temperature: z.number().min(-50).max(100) }),
  }),
  z.strictObject({
    action: z.literal('climate.set_hvac_mode'),
    entityIds: one,
    data: z.strictObject({ hvac_mode: text(40) }),
  }),
  z.strictObject({
    action: z.literal('climate.set_preset_mode'),
    entityIds: one,
    data: z.strictObject({ preset_mode: text(60) }),
  }),
  ...MEDIA_TRANSPORT.map((action) => z.strictObject({ action: z.literal(action), entityIds: one })),
  z.strictObject({
    action: z.literal('media_player.volume_set'),
    entityIds: many,
    data: z.strictObject({ volume_level: z.number().min(0).max(1) }),
  }),
  z.strictObject({
    action: z.literal('media_player.volume_mute'),
    entityIds: one,
    data: z.strictObject({ is_volume_muted: z.boolean() }),
  }),
  z.strictObject({
    action: z.literal('media_player.shuffle_set'),
    entityIds: one,
    data: z.strictObject({ shuffle: z.boolean() }),
  }),
  z.strictObject({
    action: z.literal('media_player.repeat_set'),
    entityIds: one,
    data: z.strictObject({ repeat: z.enum(['off', 'all', 'one']) }),
  }),
  z.strictObject({
    action: z.literal('media_player.join'),
    entityIds: one,
    data: z.strictObject({
      group_members: z
        .array(entityIdSchema)
        .min(1)
        .max(10)
        .refine((ids) => new Set(ids).size === ids.length, 'duplicate speakers'),
    }),
  }),
  z.strictObject({ action: z.literal('media_player.unjoin'), entityIds: one }),
  z.strictObject({
    action: z.literal('media_player.select_source'),
    entityIds: one,
    data: z.strictObject({ source: text(100) }),
  }),
  z.strictObject({
    action: z.literal('media_player.play_favorite'),
    entityIds: one,
    data: z.strictObject({ media_content_id: text(2000), media_content_type: text(100) }),
  }),
  z.strictObject({
    action: z.literal('media_player.play_media'),
    entityIds: one,
    data: z.strictObject({ media_content_id: text(2000), media_content_type: text(100), enqueue: z.enum(['next', 'add']).optional() }),
  }),
  z.strictObject({
    action: z.literal('media_player.play_tracks'),
    entityIds: one,
    data: z.strictObject({
      media_content_ids: z
        .array(text(2000))
        .min(1)
        .max(PLAY_TRACKS_MAX)
        .refine((ids) => new Set(ids).size === ids.length, 'duplicate tracks'),
    }),
  }),
  ...(['sonos.play_queue', 'sonos.remove_from_queue'] as const).map((action) =>
    z.strictObject({
      action: z.literal(action),
      entityIds: one,
      data: z.strictObject({ queue_position: z.int().min(0).max(9999), key: text(40) }),
    }),
  ),
  ...VACUUM_SIMPLE.map((action) => z.strictObject({ action: z.literal(action), entityIds: one })),
  z.strictObject({
    action: z.literal('vacuum.set_fan_speed'),
    entityIds: one,
    data: z.strictObject({ fan_speed: text(60) }),
  }),
  z.strictObject({
    action: z.literal('vacuum.clean_rooms'),
    entityIds: one,
    data: z.strictObject({
      rooms: z
        .array(z.string().regex(PLAN_ID_PATTERN))
        .min(1)
        .max(200)
        .refine((rooms) => new Set(rooms).size === rooms.length, 'duplicate rooms'),
      repeat: z.int().min(1).max(3).optional(),
    }),
  }),
  z.strictObject({ action: z.literal('scene.turn_on'), entityIds: one }),
  z.strictObject({
    action: z.literal('select.select_option'),
    entityIds: one,
    data: z.strictObject({ option: text(100) }),
  }),
  z.strictObject({
    action: z.literal('todo.add_item'),
    entityIds: one,
    data: z.strictObject({ item: text(TODO_SUMMARY_MAX) }),
  }),
  z.strictObject({
    action: z.literal('todo.update_item'),
    entityIds: one,
    data: z.strictObject({ item: text(200), status: z.enum(['needs_action', 'completed']) }),
  }),
  z.strictObject({ action: z.literal('todo.remove_completed_items'), entityIds: one }),
  z.strictObject({ action: z.literal('automation.turn_on'), entityIds: one }),
  z.strictObject({ action: z.literal('automation.turn_off'), entityIds: one }),
] as const;

export const KNOWN_ACTIONS: ReadonlySet<string> = new Set(commandSchemas.map((s) => s.shape.action.value));

// The annotation makes the compiler check that the schemas match the shared Command type.
export const commandSchema: z.ZodType<Command> = z.discriminatedUnion('action', commandSchemas);
