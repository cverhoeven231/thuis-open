import { describe, expect, it } from 'vitest';
import {
  MediaFeature,
  TodoFeature,
  VacuumFeature,
  type BackendCapabilities,
  type EntityRole,
  type HassEntity,
  type MappedEntity,
  type RoomId,
} from '@thuis/shared';
import { toServiceCall } from '../src/commands/execute';
import { roundToStep, validateCommand, type CommandContext } from '../src/commands/validate';

const NOW = '2026-10-10T10:00:00.000Z';
const entity = (entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntity => ({
  entity_id,
  state,
  attributes,
  last_changed: NOW,
  last_updated: NOW,
});

const SONOS =
  MediaFeature.PLAY | MediaFeature.PAUSE | MediaFeature.VOLUME_SET | MediaFeature.GROUPING | MediaFeature.BROWSE_MEDIA | MediaFeature.PLAY_MEDIA | MediaFeature.SELECT_SOURCE;

const STATES = [
  entity('light.color', 'on', { supported_color_modes: ['color_temp', 'xy'], min_color_temp_kelvin: 2000, max_color_temp_kelvin: 6535 }),
  entity('light.onoff', 'off', { supported_color_modes: ['onoff'] }),
  entity('light.unmapped', 'off', { supported_color_modes: ['brightness'] }),
  entity('light.dead', 'unavailable', {}),
  entity('climate.trv', 'heat', { temperature: 20, min_temp: 4, max_temp: 35, target_temp_step: 0.5, hvac_modes: ['off', 'heat'], supported_features: 385 }),
  entity('media_player.leader', 'playing', { supported_features: SONOS | MediaFeature.MEDIA_ENQUEUE, source_list: ['TV'] }),
  entity('media_player.member', 'idle', { supported_features: SONOS }),
  entity('media_player.stranger', 'idle', { supported_features: SONOS }),
  entity('media_player.basic', 'idle', { supported_features: MediaFeature.VOLUME_SET }),
  entity('vacuum.robot', 'docked', { supported_features: VacuumFeature.START | VacuumFeature.FAN_SPEED, fan_speed_list: ['quiet', 'max'] }),
  entity('scene.evening', '2026-10-10T09:00:00.000Z', {}),
  entity('todo.shopping_list', '1', { supported_features: 15 }),
  entity('todo.readonly', '0', { supported_features: TodoFeature.CREATE_TODO_ITEM }),
  entity('automation.nacht', 'on', { last_triggered: null }),
  entity('automation.unmapped', 'on', {}),
];

const mapped = (entityId: string, role: EntityRole, room: RoomId | null = null): MappedEntity => ({ entityId, role, room });

const ALLOWLIST: MappedEntity[] = [
  mapped('light.color', 'light', 'living'),
  mapped('light.onoff', 'light', 'hall'),
  mapped('light.dead', 'light', 'hall'),
  mapped('light.missing', 'light', 'hall'),
  mapped('climate.trv', 'thermostat', 'living'),
  mapped('media_player.leader', 'media_player', 'living'),
  mapped('media_player.member', 'media_player', 'kitchen'),
  mapped('media_player.basic', 'media_player', 'office'),
  mapped('vacuum.robot', 'vacuum'),
  mapped('scene.evening', 'scene', 'living'),
  mapped('todo.shopping_list', 'shopping_list'),
  mapped('todo.readonly', 'shopping_list'),
  mapped('automation.nacht', 'automation'),
];

const SHOPPING = [
  { uid: 'a1', summary: 'Milk', status: 'needs_action' as const },
  { uid: 'b2', summary: 'Cheese', status: 'completed' as const },
];

const NO_CAPS: BackendCapabilities = {
  vacuumRooms: 'none',
  vacuumPositionService: false,
  mediaFavorites: true,
  mediaQueue: true,
  energy: 'unconfigured',
};

/** What the library listed: a playlist and two tracks. */
const LISTED: Record<string, string> = {
  'spotify://abc/spotify:playlist:1': 'spotify://playlist',
  'spotify://abc/spotify:track:1': 'spotify://track',
  'spotify://abc/spotify:track:2': 'spotify://track',
};

function context(overrides: Partial<CommandContext> = {}): CommandContext {
  return {
    status: { mode: 'live', ha: 'connected', since: NOW },
    states: new Map(STATES.map((e) => [e.entity_id, e])),
    allowlist: new Map(ALLOWLIST.map((m) => [m.entityId, m])),
    capabilities: NO_CAPS,
    vacuumRooms: [],
    favorites: async () => [{ title: 'Radio', media_content_id: 'FV:2/12', media_content_type: 'favorite_item_id' }],
    libraryItem: (id) => (LISTED[id] ? { id, type: LISTED[id] } : undefined),
    todoItems: (entityId) => (entityId === 'todo.shopping_list' ? SHOPPING : null),
    ...overrides,
  };
}

async function errorCode(command: unknown, ctx = context()) {
  const result = await validateCommand(command, ctx);
  return result.ok ? 'ok' : result.error.code;
}

describe('validateCommand', () => {
  it('accepts a valid command', async () => {
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.color'], data: { brightness_pct: 40, color_temp_kelvin: 2700 } })).toBe('ok');
  });

  it('rejects unknown actions and malformed data', async () => {
    expect(await errorCode({ action: 'homeassistant.restart', entityIds: ['light.color'] })).toBe('bad_request');
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.color'], data: { brightness_pct: 150 } })).toBe('invalid_params');
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.color'], data: { brightness_pct: 50, extra: 1 } })).toBe('invalid_params');
    expect(await errorCode({ action: 'light.turn_on', entityIds: [] })).toBe('invalid_params');
    expect(await errorCode({ action: 'climate.set_temperature', entityIds: ['climate.trv'], data: { temperature: Infinity } })).toBe('invalid_params');
  });

  it('refuses entities that are not approved: not_allowed', async () => {
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.unmapped'] })).toBe('not_allowed');
    expect(await errorCode({ action: 'light.turn_off', entityIds: ['light.color', 'light.unmapped'] })).toBe('not_allowed');
    // Approved, but for another role/domain.
    expect(await errorCode({ action: 'scene.turn_on', entityIds: ['light.color'] })).toBe('not_allowed');
  });

  it('approved but unknown to Home Assistant: unknown_entity', async () => {
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.missing'] })).toBe('unknown_entity');
  });

  it('unavailable entity: unavailable', async () => {
    expect(await errorCode({ action: 'light.turn_off', entityIds: ['light.dead'] })).toBe('unavailable');
  });

  it('brightness on an on/off-only light: unsupported', async () => {
    const result = await validateCommand({ action: 'light.turn_on', entityIds: ['light.onoff'], data: { brightness_pct: 50 } }, context());
    expect(result).toMatchObject({ ok: false, error: { code: 'unsupported', message: "This light doesn't support brightness" } });
  });

  it('colour temperature outside the light’s range: invalid_params', async () => {
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.color'], data: { color_temp_kelvin: 9000 } })).toBe('invalid_params');
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.color'], data: { color_temp_kelvin: 1500 } })).toBe('invalid_params');
  });

  it('thermostat: rounds to the step and enforces min/max', async () => {
    const ok = await validateCommand({ action: 'climate.set_temperature', entityIds: ['climate.trv'], data: { temperature: 20.3 } }, context());
    expect(ok).toEqual({ ok: true, command: { action: 'climate.set_temperature', entityIds: ['climate.trv'], data: { temperature: 20.5 } } });
    expect(await errorCode({ action: 'climate.set_temperature', entityIds: ['climate.trv'], data: { temperature: 36 } })).toBe('invalid_params');
    expect(await errorCode({ action: 'climate.set_temperature', entityIds: ['climate.trv'], data: { temperature: 3 } })).toBe('invalid_params');
    expect(await errorCode({ action: 'climate.set_hvac_mode', entityIds: ['climate.trv'], data: { hvac_mode: 'cool' } })).toBe('invalid_params');
    expect(await errorCode({ action: 'climate.set_preset_mode', entityIds: ['climate.trv'], data: { preset_mode: 'eco' } })).toBe('unsupported');
    expect(roundToStep(19.74, 0.5)).toBe(19.5);
    expect(roundToStep(21.06, 0.1)).toBe(21.1);
  });

  it('media: feature bits, sources and grouping', async () => {
    expect(await errorCode({ action: 'media_player.media_next_track', entityIds: ['media_player.leader'] })).toBe('unsupported');
    expect(await errorCode({ action: 'media_player.media_play_pause', entityIds: ['media_player.leader'] })).toBe('ok');
    expect(await errorCode({ action: 'media_player.select_source', entityIds: ['media_player.leader'], data: { source: 'Spotify' } })).toBe('invalid_params');
    expect(await errorCode({ action: 'media_player.join', entityIds: ['media_player.leader'], data: { group_members: ['media_player.member'] } })).toBe('ok');
    expect(await errorCode({ action: 'media_player.join', entityIds: ['media_player.leader'], data: { group_members: ['media_player.stranger'] } })).toBe('not_allowed');
    expect(await errorCode({ action: 'media_player.join', entityIds: ['media_player.leader'], data: { group_members: ['media_player.leader'] } })).toBe('invalid_params');
    expect(await errorCode({ action: 'media_player.join', entityIds: ['media_player.basic'], data: { group_members: ['media_player.member'] } })).toBe('unsupported');
  });

  it('play_favorite only plays favorites the server listed (and uses the server’s content type)', async () => {
    expect(
      await errorCode({ action: 'media_player.play_favorite', entityIds: ['media_player.leader'], data: { media_content_id: 'http://evil/stream', media_content_type: 'music' } }),
    ).toBe('not_allowed');
    const ok = await validateCommand(
      { action: 'media_player.play_favorite', entityIds: ['media_player.leader'], data: { media_content_id: 'FV:2/12', media_content_type: 'music' } },
      context(),
    );
    expect(ok).toMatchObject({ ok: true, command: { data: { media_content_id: 'FV:2/12', media_content_type: 'favorite_item_id' } } });
  });

  it('play_media only plays library items the server listed (and uses the server’s content type)', async () => {
    expect(
      await errorCode({ action: 'media_player.play_media', entityIds: ['media_player.leader'], data: { media_content_id: 'http://evil/stream', media_content_type: 'music' } }),
    ).toBe('not_allowed');
    const ok = await validateCommand(
      { action: 'media_player.play_media', entityIds: ['media_player.leader'], data: { media_content_id: 'spotify://abc/spotify:playlist:1', media_content_type: 'music' } },
      context(),
    );
    expect(ok).toMatchObject({ ok: true, command: { data: { media_content_id: 'spotify://abc/spotify:playlist:1', media_content_type: 'spotify://playlist' } } });
  });

  it('play_media goes into the queue only on speakers that have one', async () => {
    const queue = (entityId: string, enqueue: unknown) => ({
      action: 'media_player.play_media',
      entityIds: [entityId],
      data: { media_content_id: 'spotify://abc/spotify:track:1', media_content_type: 'music', enqueue },
    });
    expect(await validateCommand(queue('media_player.leader', 'next'), context())).toMatchObject({
      ok: true,
      command: { data: { media_content_id: 'spotify://abc/spotify:track:1', media_content_type: 'spotify://track', enqueue: 'next' } },
    });
    expect(await errorCode(queue('media_player.leader', 'add'))).toBe('ok');
    expect(await errorCode(queue('media_player.leader', 'replace'))).toBe('invalid_params');
    expect(await errorCode(queue('media_player.member', 'add'))).toBe('unsupported');
  });

  it('play_tracks plays only tracks the server listed, each once', async () => {
    const tracks = (ids: string[], entityId = 'media_player.leader') => ({ action: 'media_player.play_tracks', entityIds: [entityId], data: { media_content_ids: ids } });
    expect(await errorCode(tracks(['spotify://abc/spotify:track:2', 'spotify://abc/spotify:track:1']))).toBe('ok');
    expect(await errorCode(tracks(['spotify://abc/spotify:track:1', 'spotify://abc/spotify:track:9']))).toBe('not_allowed');
    // A listed playlist is played as a whole, not as one of the tracks.
    expect(await errorCode(tracks(['spotify://abc/spotify:track:1', 'spotify://abc/spotify:playlist:1']))).toBe('not_allowed');
    expect(await errorCode(tracks(['spotify://abc/spotify:track:1', 'spotify://abc/spotify:track:1']))).toBe('invalid_params');
    expect(await errorCode(tracks([]))).toBe('invalid_params');
    expect(await errorCode(tracks(Array.from({ length: 101 }, (_, i) => `spotify://abc/spotify:track:${i}`)))).toBe('invalid_params');
    expect(await errorCode(tracks(['spotify://abc/spotify:track:1'], 'media_player.member'))).toBe('unsupported');
  });

  it('the queue: only on approved speakers that have one, at a position with a key', async () => {
    const at = (action: string, entityId: string, data: unknown) => ({ action, entityIds: [entityId], data });
    expect(await errorCode(at('sonos.play_queue', 'media_player.leader', { queue_position: 3, key: 'abc' }))).toBe('ok');
    expect(await errorCode(at('sonos.remove_from_queue', 'media_player.leader', { queue_position: 0, key: 'abc' }))).toBe('ok');
    expect(await errorCode(at('sonos.remove_from_queue', 'media_player.leader', { queue_position: -1, key: 'abc' }))).toBe('invalid_params');
    expect(await errorCode(at('sonos.play_queue', 'media_player.leader', { queue_position: 3 }))).toBe('invalid_params');
    expect(await errorCode(at('sonos.play_queue', 'media_player.member', { queue_position: 3, key: 'abc' }))).toBe('unsupported');
    expect(await errorCode(at('sonos.play_queue', 'media_player.stranger', { queue_position: 3, key: 'abc' }))).toBe('not_allowed');
    expect(await errorCode(at('sonos.play_queue', 'light.color', { queue_position: 3, key: 'abc' }))).toBe('not_allowed');
    // Nothing else of Sonos.
    expect(await errorCode(at('sonos.snapshot', 'media_player.leader', {}))).toBe('bad_request');
  });

  it('vacuum: feature bits and fan speeds', async () => {
    expect(await errorCode({ action: 'vacuum.start', entityIds: ['vacuum.robot'] })).toBe('ok');
    expect(await errorCode({ action: 'vacuum.return_to_base', entityIds: ['vacuum.robot'] })).toBe('unsupported');
    expect(await errorCode({ action: 'vacuum.set_fan_speed', entityIds: ['vacuum.robot'], data: { fan_speed: 'turbo' } })).toBe('invalid_params');
  });

  it('clean_rooms: unsupported without a room-cleaning route', async () => {
    expect(await errorCode({ action: 'vacuum.clean_rooms', entityIds: ['vacuum.robot'], data: { rooms: ['kitchen'] } })).toBe('unsupported');
  });

  it('clean_rooms: every room needs a target for the active route', async () => {
    const ctx = context({
      capabilities: { ...NO_CAPS, vacuumRooms: 'clean_area' },
      vacuumRooms: [{ room: 'kitchen', areaId: 'kitchen' }, { room: 'office', segmentId: 19 }],
    });
    expect(await errorCode({ action: 'vacuum.clean_rooms', entityIds: ['vacuum.robot'], data: { rooms: ['kitchen'] } }, ctx)).toBe('ok');
    const result = await validateCommand({ action: 'vacuum.clean_rooms', entityIds: ['vacuum.robot'], data: { rooms: ['kitchen', 'office'] } }, ctx);
    expect(result).toMatchObject({ ok: false, error: { code: 'invalid_params' } });
    expect(!result.ok && result.error.message).toContain('office');
  });

  it('shopping list: tidies new items, only ticks off items on the list, and follows the feature bits', async () => {
    const add = await validateCommand({ action: 'todo.add_item', entityIds: ['todo.shopping_list'], data: { item: '  Semi-skimmed   milk ' } }, context());
    expect(add).toMatchObject({ ok: true, command: { data: { item: 'Semi-skimmed milk' } } });
    expect(await errorCode({ action: 'todo.add_item', entityIds: ['todo.shopping_list'], data: { item: '   ' } })).toBe('invalid_params');
    expect(await errorCode({ action: 'todo.add_item', entityIds: ['todo.shopping_list'], data: { item: 'x'.repeat(121) } })).toBe('invalid_params');

    const tick = (item: string, entityId = 'todo.shopping_list') => ({ action: 'todo.update_item', entityIds: [entityId], data: { item, status: 'completed' } });
    expect(await errorCode(tick('a1'))).toBe('ok');
    // Named by uid: a text that happens to match an item is not enough.
    expect(await errorCode(tick('Milk'))).toBe('invalid_params');
    expect(await errorCode({ ...tick('a1'), data: { item: 'a1', rename: 'Beer' } })).toBe('invalid_params');
    expect(await errorCode(tick('a1', 'todo.readonly'))).toBe('unsupported');
    expect(await errorCode({ action: 'todo.remove_completed_items', entityIds: ['todo.shopping_list'] })).toBe('ok');
    expect(await errorCode({ action: 'todo.remove_completed_items', entityIds: ['todo.readonly'] })).toBe('unsupported');
    // A to-do list is only reachable with its own role.
    expect(await errorCode({ action: 'todo.add_item', entityIds: ['light.color'], data: { item: 'Milk' } })).toBe('not_allowed');
  });

  it('rules: only mapped ones are switched on or off, and nothing else of automation', async () => {
    expect(await errorCode({ action: 'automation.turn_off', entityIds: ['automation.nacht'] })).toBe('ok');
    expect(await errorCode({ action: 'automation.turn_on', entityIds: ['automation.nacht'] })).toBe('ok');
    expect(await errorCode({ action: 'automation.turn_on', entityIds: ['automation.unmapped'] })).toBe('not_allowed');
    expect(await errorCode({ action: 'automation.trigger', entityIds: ['automation.nacht'] })).toBe('bad_request');
    expect(await errorCode({ action: 'automation.turn_off', entityIds: ['light.color'] })).toBe('not_allowed');
  });

  it('disconnected Home Assistant: not_connected (checked before anything else)', async () => {
    const ctx = context({ status: { mode: 'live', ha: 'disconnected', since: NOW } });
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.color'] }, ctx)).toBe('not_connected');
    expect(await errorCode({ action: 'light.turn_on', entityIds: ['light.unmapped'] }, ctx)).toBe('not_connected');
  });
});

describe('toServiceCall', () => {
  const caps = (vacuumRooms: BackendCapabilities['vacuumRooms']) => ({ ...NO_CAPS, vacuumRooms });
  const vacuumRooms = [{ room: 'kitchen' as const, areaId: 'kitchen_area', segmentId: 17 }];

  it('maps room cleaning to clean_area or app_segment_clean', () => {
    const command = { action: 'vacuum.clean_rooms' as const, entityIds: ['vacuum.robot'] as [string], data: { rooms: ['kitchen' as const], repeat: 2 } };
    expect(toServiceCall(command, { vacuumRooms, capabilities: caps('clean_area') })).toEqual({
      domain: 'vacuum',
      service: 'clean_area',
      data: { cleaning_area_id: ['kitchen_area'] },
      target: { entity_id: 'vacuum.robot' },
    });
    expect(toServiceCall(command, { vacuumRooms, capabilities: caps('segments') })).toEqual({
      domain: 'vacuum',
      service: 'send_command',
      data: { command: 'app_segment_clean', params: [{ segments: [17], repeat: 2 }] },
      target: { entity_id: 'vacuum.robot' },
    });
  });

  it('maps favorites, joins and light groups', () => {
    const ctx = { vacuumRooms: [], capabilities: NO_CAPS };
    expect(
      toServiceCall({ action: 'media_player.play_favorite', entityIds: ['media_player.a'], data: { media_content_id: 'FV:2/1', media_content_type: 'favorite_item_id' } }, ctx),
    ).toMatchObject({ domain: 'media_player', service: 'play_media', data: { media_content_id: 'FV:2/1', media_content_type: 'favorite_item_id' } });
    expect(toServiceCall({ action: 'media_player.join', entityIds: ['media_player.a'], data: { group_members: ['media_player.b'] } }, ctx)).toEqual({
      domain: 'media_player',
      service: 'join',
      data: { group_members: ['media_player.b'] },
      target: { entity_id: 'media_player.a' },
    });
    expect(
      toServiceCall({ action: 'media_player.play_media', entityIds: ['media_player.a'], data: { media_content_id: 's', media_content_type: 'spotify://track', enqueue: 'next' } }, ctx),
    ).toEqual({ domain: 'media_player', service: 'play_media', data: { media_content_id: 's', media_content_type: 'spotify://track', enqueue: 'next' }, target: { entity_id: 'media_player.a' } });
    // The key stays with Thuis.
    expect(toServiceCall({ action: 'sonos.remove_from_queue', entityIds: ['media_player.a'], data: { queue_position: 4, key: 'abc' } }, ctx)).toEqual({
      domain: 'sonos',
      service: 'remove_from_queue',
      data: { queue_position: 4 },
      target: { entity_id: 'media_player.a' },
    });
    expect(toServiceCall({ action: 'light.turn_off', entityIds: ['light.a', 'light.b'] }, ctx)).toEqual({
      domain: 'light',
      service: 'turn_off',
      data: {},
      target: { entity_id: ['light.a', 'light.b'] },
    });
  });
});
