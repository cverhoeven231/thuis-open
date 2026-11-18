/**
 * Server-side command validation. Every command from the app is checked
 * against the approval mapping and the entity's reported capabilities (with
 * the same helpers the UI uses), so the server never becomes a generic HA proxy.
 */
import {
  climateCaps,
  domainOf,
  friendlyName,
  lightCaps,
  mediaCaps,
  todoCaps,
  vacuumCaps,
  type BackendCapabilities,
  type BackendStatus,
  type Command,
  type CommandError,
  type CommandErrorCode,
  type EntityRole,
  type HassEntity,
  type MappedEntity,
  type MediaCaps,
  type MediaFavorite,
  type TodoItem,
  type VacuumCaps,
  type VacuumRoomTarget,
} from '@thuis/shared';
import { MESSAGES, toCommandError } from '../errors';
import { commandSchema, KNOWN_ACTIONS } from './schema';

export interface CommandContext {
  status: BackendStatus;
  states: ReadonlyMap<string, HassEntity>;
  /** Approved entities by entity id. */
  allowlist: ReadonlyMap<string, MappedEntity>;
  capabilities: BackendCapabilities;
  vacuumRooms: readonly VacuumRoomTarget[];
  /** Favorites as fetched by the server for this player (cached). */
  favorites(entityId: string): Promise<readonly MediaFavorite[]>;
  /** A music library item the server listed as playable (any player may play it). */
  libraryItem(contentId: string): { type: string; id: string } | undefined;
  /** A followed shopping list's items (null until Home Assistant has sent them). */
  todoItems(entityId: string): readonly TodoItem[] | null;
}

export type Validation = { ok: true; command: Command } | { ok: false; error: CommandError };

class Rejection extends Error {
  constructor(
    readonly code: CommandErrorCode,
    message: string,
  ) {
    super(message);
  }
}

function reject(code: CommandErrorCode, message: string): never {
  throw new Rejection(code, message);
}

/** Role an entity must have for actions of each domain. */
const ACTION_ROLE: Record<string, EntityRole> = {
  light: 'light',
  climate: 'thermostat',
  media_player: 'media_player',
  vacuum: 'vacuum',
  scene: 'scene',
  select: 'vacuum_setting',
  todo: 'shopping_list',
  automation: 'automation',
  // The speaker's queue.
  sonos: 'media_player',
};

const MEDIA_FEATURE: Partial<Record<Command['action'], (caps: MediaCaps) => boolean>> = {
  'media_player.media_play': (c) => c.play,
  'media_player.media_pause': (c) => c.pause,
  'media_player.media_play_pause': (c) => c.play || c.pause,
  'media_player.media_next_track': (c) => c.next,
  'media_player.media_previous_track': (c) => c.previous,
  'media_player.media_stop': (c) => c.stop,
  'media_player.volume_set': (c) => c.volumeSet,
  'media_player.volume_mute': (c) => c.volumeMute,
  'media_player.shuffle_set': (c) => c.shuffle,
  'media_player.repeat_set': (c) => c.repeat,
  'media_player.join': (c) => c.grouping,
  'media_player.unjoin': (c) => c.grouping,
  'media_player.select_source': (c) => c.selectSource,
  'media_player.play_favorite': (c) => c.playMedia && c.browse,
  'media_player.play_media': (c) => c.playMedia && c.browse,
  'media_player.play_tracks': (c) => c.playMedia && c.browse && c.enqueue,
  'sonos.play_queue': (c) => c.enqueue,
  'sonos.remove_from_queue': (c) => c.enqueue,
};

/** The media browser's type of a Spotify track; only tracks play as a list. */
const TRACK_TYPE = 'spotify://track';

const VACUUM_FEATURE: Partial<Record<Command['action'], (caps: VacuumCaps) => boolean>> = {
  'vacuum.start': (c) => c.start,
  'vacuum.pause': (c) => c.pause,
  'vacuum.stop': (c) => c.stop,
  'vacuum.return_to_base': (c) => c.returnHome,
  'vacuum.locate': (c) => c.locate,
  'vacuum.clean_spot': (c) => c.cleanSpot,
  'vacuum.set_fan_speed': (c) => c.fanSpeed,
};

/** A number as people read it: no trailing zeros, at most two decimals. */
const formatNumber = (n: number) => n.toLocaleString('en-US', { maximumFractionDigits: 2 });

export function roundToStep(value: number, step: number): number {
  return Number((Math.round(value / step) * step).toFixed(4));
}

function displayName(ctx: CommandContext, entityId: string): string {
  return ctx.allowlist.get(entityId)?.label ?? friendlyName(ctx.states.get(entityId), entityId);
}

function parse(raw: unknown): Command {
  const action = (raw as { action?: unknown } | null)?.action;
  if (typeof action !== 'string' || !KNOWN_ACTIONS.has(action)) reject('bad_request', 'Unknown command');
  const result = commandSchema.safeParse(raw);
  if (!result.success) {
    const issue = result.error.issues[0];
    reject('invalid_params', `Invalid parameters${issue ? ` (${[...issue.path, issue.message].join(': ')})` : ''}`);
  }
  return result.data;
}

/** Steps 2 and 3: approved with the right role, known to HA, reachable. */
function checkEntity(ctx: CommandContext, entityId: string, role: EntityRole): HassEntity {
  const mapped = ctx.allowlist.get(entityId);
  if (!mapped || mapped.role !== role || ACTION_ROLE[domainOf(entityId)] !== role) {
    reject('not_allowed', `${entityId} is not approved for this command`);
  }
  const entity = ctx.states.get(entityId);
  if (!entity) reject('unknown_entity', `${entityId} does not exist in Home Assistant`);
  if (entity.state === 'unavailable') reject('unavailable', `${displayName(ctx, entityId)} is unavailable`);
  return entity;
}

function unsupported(ctx: CommandContext, command: Command, entityId: string, what: string, noun: string): never {
  const subject = command.entityIds.length > 1 ? displayName(ctx, entityId) : `This ${noun}`;
  return reject('unsupported', `${subject} doesn't support ${what}`);
}

function checkLight(ctx: CommandContext, command: Command & { action: 'light.turn_on' }, entityId: string, entity: HassEntity) {
  const data = command.data ?? {};
  const caps = lightCaps(entity);
  if (data.brightness_pct !== undefined && !caps.brightness) unsupported(ctx, command, entityId, 'brightness', 'light');
  if (data.color_temp_kelvin !== undefined) {
    if (!caps.colorTemp) unsupported(ctx, command, entityId, 'color temperature', 'light');
    if (data.color_temp_kelvin < caps.minKelvin || data.color_temp_kelvin > caps.maxKelvin) {
      reject('invalid_params', `Color temperature must be between ${caps.minKelvin} and ${caps.maxKelvin} K`);
    }
  }
  if (data.hs_color !== undefined && !caps.color) unsupported(ctx, command, entityId, 'color', 'light');
}

/** Returns the command with the temperature rounded to the thermostat's step. */
function checkClimate(command: Command, entity: HassEntity): Command {
  const caps = climateCaps(entity);
  switch (command.action) {
    case 'climate.set_temperature': {
      if (!caps.targetTemperature) reject('unsupported', "This thermostat doesn't support a target temperature");
      const temperature = roundToStep(command.data.temperature, caps.step);
      if (temperature < caps.minTemp || temperature > caps.maxTemp) {
        reject('invalid_params', `Temperature must be between ${formatNumber(caps.minTemp)} and ${formatNumber(caps.maxTemp)} °C`);
      }
      return { ...command, data: { temperature } };
    }
    case 'climate.set_hvac_mode':
      if (!caps.hvacModes.includes(command.data.hvac_mode)) reject('invalid_params', 'This mode is not available');
      return command;
    case 'climate.set_preset_mode':
      if (caps.presetModes.length === 0) reject('unsupported', "This thermostat doesn't support presets");
      if (!caps.presetModes.includes(command.data.preset_mode)) reject('invalid_params', 'This preset is not available');
      return command;
    default:
      return command;
  }
}

async function checkMedia(ctx: CommandContext, command: Command, entity: HassEntity): Promise<Command> {
  const caps = mediaCaps(entity);
  const supported = MEDIA_FEATURE[command.action];
  if (supported && !supported(caps)) reject('unsupported', "This speaker doesn't support this");

  switch (command.action) {
    case 'media_player.join':
      for (const member of command.data.group_members) {
        if (member === entity.entity_id) reject('invalid_params', "A speaker can't group with itself");
        const memberEntity = checkEntity(ctx, member, 'media_player');
        if (!mediaCaps(memberEntity).grouping) reject('unsupported', `${displayName(ctx, member)} can't group`);
      }
      return command;
    case 'media_player.select_source': {
      const sources = entity.attributes.source_list;
      if (!Array.isArray(sources) || !sources.includes(command.data.source)) reject('invalid_params', 'This source is not available');
      return command;
    }
    case 'media_player.play_favorite': {
      const favorites = await ctx.favorites(entity.entity_id);
      const favorite = favorites.find((f) => f.media_content_id === command.data.media_content_id);
      if (!favorite) return reject('not_allowed', 'This favorite is not available');
      // Use the type the server saw, not what the client sent.
      return { ...command, data: { media_content_id: favorite.media_content_id, media_content_type: favorite.media_content_type } };
    }
    case 'media_player.play_media': {
      const item = ctx.libraryItem(command.data.media_content_id);
      if (!item) return reject('not_allowed', 'This track or list is not available');
      const { enqueue } = command.data;
      if (enqueue && !caps.enqueue) reject('unsupported', 'This speaker has no queue');
      return { ...command, data: { media_content_id: item.id, media_content_type: item.type, ...(enqueue ? { enqueue } : {}) } };
    }
    case 'media_player.play_tracks':
      for (const id of command.data.media_content_ids) {
        if (ctx.libraryItem(id)?.type !== TRACK_TYPE) reject('not_allowed', 'One of these tracks is not available');
      }
      return command;
    default:
      return command;
  }
}

function checkVacuum(ctx: CommandContext, command: Command, entity: HassEntity): Command {
  const caps = vacuumCaps(entity);
  const supported = VACUUM_FEATURE[command.action];
  if (supported && !supported(caps)) reject('unsupported', "The vacuum doesn't support this");

  if (command.action === 'vacuum.set_fan_speed' && !caps.fanSpeeds.includes(command.data.fan_speed)) {
    reject('invalid_params', 'This suction power is not available');
  }
  if (command.action === 'vacuum.clean_rooms') {
    const method = ctx.capabilities.vacuumRooms;
    if (method === 'none') reject('unsupported', 'Cleaning single rooms is not supported');
    for (const room of command.data.rooms) {
      const target = ctx.vacuumRooms.find((t) => t.room === room);
      const usable = method === 'clean_area' ? target?.areaId !== undefined : target?.segmentId !== undefined;
      if (!usable) reject('invalid_params', `No cleaning area set up for room ${room}`);
    }
  }
  return command;
}

/** Returns the command with the item's text tidied (no stray spaces). */
function checkTodo(ctx: CommandContext, command: Command, entity: HassEntity): Command {
  const caps = todoCaps(entity);
  switch (command.action) {
    case 'todo.add_item': {
      if (!caps.add) reject('unsupported', 'Nothing can be added to this list');
      const item = command.data.item.replace(/\s+/g, ' ').trim();
      if (!item) reject('invalid_params', 'What should go on the list?');
      return { ...command, data: { item } };
    }
    case 'todo.update_item': {
      if (!caps.update) reject('unsupported', 'Nothing can be checked off on this list');
      const items = ctx.todoItems(entity.entity_id);
      if (!items) reject('unavailable', 'The list has not loaded yet');
      // Only items Home Assistant listed: never a free-text match on some other item.
      if (!items.some((i) => i.uid === command.data.item)) reject('invalid_params', 'This is no longer on the list');
      return command;
    }
    case 'todo.remove_completed_items':
      if (!caps.remove) reject('unsupported', 'Nothing can be cleared from this list');
      return command;
    default:
      return command;
  }
}

async function check(raw: unknown, ctx: CommandContext): Promise<Command> {
  const command = parse(raw);
  if (ctx.status.ha !== 'connected') reject('not_connected', MESSAGES.notConnected);

  const role = ACTION_ROLE[domainOf(command.action)]!;
  const entities = command.entityIds.map((id) => [id, checkEntity(ctx, id, role)] as const);

  switch (role) {
    case 'light':
      if (command.action === 'light.turn_on') for (const [id, entity] of entities) checkLight(ctx, command, id, entity);
      return command;
    case 'thermostat':
      return checkClimate(command, entities[0]![1]);
    case 'media_player': {
      // Only volume_set targets several players; it is never rewritten.
      let checked = command;
      for (const [, entity] of entities) checked = await checkMedia(ctx, command, entity);
      return checked;
    }
    case 'vacuum':
      return checkVacuum(ctx, command, entities[0]![1]);
    case 'shopping_list':
      return checkTodo(ctx, command, entities[0]![1]);
    case 'vacuum_setting': {
      const options = entities[0]![1].attributes.options;
      if (command.action === 'select.select_option' && !(Array.isArray(options) && options.includes(command.data.option))) {
        reject('invalid_params', 'This setting is not available');
      }
      return command;
    }
    default:
      return command;
  }
}

export async function validateCommand(raw: unknown, ctx: CommandContext): Promise<Validation> {
  try {
    return { ok: true, command: await check(raw, ctx) };
  } catch (error) {
    if (error instanceof Rejection) return { ok: false, error: { code: error.code, message: error.message } };
    return { ok: false, error: toCommandError(error) };
  }
}
