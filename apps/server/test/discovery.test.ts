import { describe, expect, it } from 'vitest';
import { DEMO_PLAN, planRooms, type MappedEntity } from '@thuis/shared';
import { discover, suggestVacuumRooms } from '../src/mapping/discovery';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import { DEMO_AREAS, DEMO_DEVICES, DEMO_ENTITY_REGISTRY } from '../src/providers/demo/registry';

const ROOMS = planRooms(DEMO_PLAN);

async function demoDiscovery() {
  const provider = new DemoProvider({ tickMs: 0 });
  return discover({ states: provider.states(), registries: await provider.registries(), rooms: ROOMS });
}

const byId = (list: MappedEntity[]) => new Map(list.map((e) => [e.entityId, e]));

/** The demo's areas and the plan rooms they are (by name). */
const AREA_ROOM: Record<string, string> = {
  living_room: 'living',
  kitchen: 'kitchen',
  hall: 'hall',
  toilet: 'toilet',
  garden: 'garden',
  landing: 'landing',
  bathroom: 'bathroom',
  office: 'office',
  bedroom: 'bedroom',
  kids_room: 'kids-room',
};

describe('discovery on the demo registry', () => {
  it('suggests the room of every demo device: its area is a room of the demo plan', async () => {
    const { suggested } = await demoDiscovery();
    const devices = new Map(DEMO_DEVICES.map((d) => [d.id, d]));
    const registry = new Map(DEMO_ENTITY_REGISTRY.map((e) => [e.entity_id, e]));
    const withArea = suggested.filter((e) => {
      const entry = registry.get(e.entityId);
      return entry?.area_id ?? (entry?.device_id ? devices.get(entry.device_id)?.area_id : null);
    });
    expect(withArea.length).toBeGreaterThan(30);
    for (const entity of withArea) {
      const entry = registry.get(entity.entityId)!;
      const area = entry.area_id ?? devices.get(entry.device_id!)!.area_id!;
      // The robot and its sensors belong to the whole home, not to the room its device is in.
      const expected = entity.deviceId?.startsWith('demo_roborock') ? null : AREA_ROOM[area];
      expect([entity.entityId, entity.room]).toEqual([entity.entityId, expected]);
    }
    // Every area is a room of the plan, and every plan room has an area.
    expect(DEMO_AREAS.map((a) => AREA_ROOM[a.area_id]).sort()).toEqual(ROOMS.map((r) => r.id).sort());
    // Scenes have no area: their Hue room's name decides.
    const byEntity = byId(suggested);
    expect(byEntity.get('scene.living_room_dimmed')).toMatchObject({ role: 'scene', room: 'living' });
    expect(byEntity.get('scene.kids_room_nightlight')).toMatchObject({ role: 'scene', room: 'kids-room' });
    // Without a plan nothing gets a room.
    const provider = new DemoProvider({ tickMs: 0 });
    const bare = discover({ states: provider.states(), registries: await provider.registries() });
    expect(bare.suggested.every((e) => e.room === null)).toBe(true);
  });

  it('suggests a thermostat per radiator room', async () => {
    const suggested = byId((await demoDiscovery()).suggested);
    for (const [area, room] of [['living_room', 'living'], ['bedroom', 'bedroom'], ['kids_room', 'kids-room'], ['office', 'office']]) {
      expect(suggested.get(`climate.${area}_radiator`)).toMatchObject({ role: 'thermostat', room, deviceId: `demo_trv_${area}` });
      expect(suggested.get(`sensor.${area}_radiator_battery`)).toMatchObject({ role: 'battery', room, deviceId: `demo_trv_${area}` });
    }
    expect([...suggested.values()].filter((e) => e.role === 'thermostat').map((e) => e.room).sort()).toEqual(['bedroom', 'kids-room', 'living', 'office']);
  });

  it('suggests room sensors where there are any, but none for the office', async () => {
    const suggested = (await demoDiscovery()).suggested;
    const rooms = (role: string) => suggested.filter((e) => e.role === role).map((e) => e.room).sort();
    expect(rooms('temperature')).toEqual(['bathroom', 'bedroom', 'kids-room', 'kitchen', 'living']);
    expect(rooms('humidity')).toEqual(['bathroom', 'bedroom', 'kids-room', 'kitchen', 'living']);
    expect(byId(suggested).get('sensor.kitchen_sensor_battery')).toMatchObject({ role: 'battery', room: 'kitchen' });
  });

  it('lists the Hue group with a note but does not suggest it', async () => {
    const { entities, suggested } = await demoDiscovery();
    const group = entities.find((e) => e.entityId === 'light.living_room');
    expect(group).toMatchObject({ notes: ['Hue group'], suggestedRole: null });
    expect(byId(suggested).has('light.living_room')).toBe(false);
    expect(suggested.filter((e) => e.role === 'light')).toHaveLength(14);
    expect(byId(suggested).get('light.hall_ceiling')).toMatchObject({ role: 'light', room: 'hall' });
    expect(byId(suggested).get('light.garden_lights')).toMatchObject({ role: 'light', room: 'garden' });
  });

  it('suggests the Sonos players (also the unavailable one), not the Chromecast', async () => {
    const { entities, suggested } = await demoDiscovery();
    expect(
      suggested
        .filter((e) => e.role === 'media_player')
        .map((e) => e.entityId)
        .sort(),
    ).toEqual(['media_player.bathroom', 'media_player.bedroom', 'media_player.kitchen', 'media_player.living_room', 'media_player.office']);
    expect(entities.find((e) => e.entityId === 'media_player.bedroom_tv')?.suggestedRole).toBeNull();
    expect(entities.find((e) => e.entityId === 'media_player.bathroom')?.notes).toContain('unavailable');
  });

  it('suggests the NS routes as trains, by their departure sensor, without a room', async () => {
    const { entities, suggested } = await demoDiscovery();
    const trains = suggested.filter((e) => e.role === 'train');
    expect(trains.map((e) => e.entityId).sort()).toEqual([
      'sensor.utrecht_centraal_amsterdam_centraal_departure',
      'sensor.utrecht_centraal_rotterdam_centraal_departure',
    ]);
    expect(trains.every((e) => e.room === null)).toBe(true);
    const departure = entities.find((e) => e.entityId === 'sensor.utrecht_centraal_amsterdam_centraal_departure');
    expect(departure).toMatchObject({ platform: 'nederlandse_spoorwegen', suggestedRole: 'train' });
    expect(departure?.allowedRoles).toContain('train');
  });

  it('suggests the vacuum with its details, settings, dock, battery and map, without a room', async () => {
    const { suggested } = await demoDiscovery();
    const vacuum = suggested.filter((e) => e.deviceId === 'demo_roborock' || e.deviceId === 'demo_roborock_dock');
    const roles = Object.fromEntries(vacuum.map((e) => [e.entityId, e.role]));
    expect(roles).toMatchObject({
      'vacuum.roborock_qv_35a': 'vacuum',
      'sensor.roborock_qv_35a_status': 'vacuum_detail',
      'sensor.roborock_qv_35a_vacuum_error': 'vacuum_detail',
      'sensor.roborock_qv_35a_cleaning_progress': 'vacuum_detail',
      'sensor.roborock_qv_35a_filter_time_left': 'vacuum_detail',
      'binary_sensor.roborock_qv_35a_charging': 'vacuum_detail',
      // On the dock, a device of its own connected through the robot.
      'sensor.roborock_qv_35a_dock_error': 'vacuum_detail',
      'binary_sensor.roborock_qv_35a_dock_dirty_water_box_full': 'vacuum_detail',
      'select.roborock_qv_35a_cleaning_mode': 'vacuum_setting',
      'select.roborock_qv_35a_mop_intensity': 'vacuum_setting',
      'sensor.roborock_qv_35a_battery': 'battery',
      'image.roborock_qv_35a_map': 'map',
    });
    expect(vacuum.every((e) => e.room === null)).toBe(true);
  });

  it('matches vacuum details by translation key, so a Home Assistant in another language works too', () => {
    const registries = {
      areas: [],
      devices: [{ id: 'r', name: 'Stoffie', name_by_user: null, manufacturer: 'Roborock', model: 'QV 35A', area_id: null }],
      entities: [
        { entity_id: 'vacuum.stoffie', device_id: 'r', area_id: null, platform: 'roborock', disabled_by: null, hidden_by: null, entity_category: null, name: null, original_name: null },
        ...(
          [
            ['sensor.stoffie_stofzuigerfout', 'vacuum_error'],
            ['sensor.stoffie_schoonmaakvoortgang', 'clean_percent'],
            ['sensor.stoffie_totaal_schoonmaakgebied', 'total_cleaning_area'],
            ['sensor.stoffie_volume_iets', 'something_else'],
            ['select.stoffie_schoonmaakmodus', 'cleaning_mode'],
            ['select.stoffie_geselecteerde_kaart', 'selected_map'],
          ] as const
        ).map(([entity_id, translation_key]) => ({
          entity_id,
          device_id: 'r',
          area_id: null,
          platform: 'roborock',
          disabled_by: null,
          hidden_by: null,
          entity_category: 'diagnostic' as const,
          name: null,
          original_name: null,
          translation_key,
        })),
      ],
    };
    const states = new Map(
      registries.entities.map((e) => [e.entity_id, { entity_id: e.entity_id, state: '1', attributes: {}, last_changed: '', last_updated: '' }]),
    );
    const roles = Object.fromEntries(discover({ states, registries }).suggested.map((e) => [e.entityId, e.role]));
    expect(roles).toEqual({
      'vacuum.stoffie': 'vacuum',
      'sensor.stoffie_stofzuigerfout': 'vacuum_detail',
      'sensor.stoffie_schoonmaakvoortgang': 'vacuum_detail',
      'sensor.stoffie_totaal_schoonmaakgebied': 'vacuum_detail',
      'select.stoffie_schoonmaakmodus': 'vacuum_setting',
    });
  });

  it('suggests one weather entity for the whole home, read-only', async () => {
    const { suggested, entities } = await demoDiscovery();
    expect(suggested.filter((e) => e.role === 'weather')).toEqual([{ entityId: 'weather.forecast_home', role: 'weather', room: null }]);
    expect(entities.find((e) => e.entityId === 'weather.forecast_home')?.allowedRoles).toEqual(['weather']);
  });

  it('suggests the shopping list (Home Assistant’s own), not other to-do lists such as reminders', async () => {
    const { entities, suggested } = await demoDiscovery();
    expect(byId(suggested).get('todo.shopping_list')).toEqual({ entityId: 'todo.shopping_list', role: 'shopping_list', room: null });

    const todo = (entity_id: string, friendly_name: string) => ({ entity_id, state: '0', attributes: { friendly_name, supported_features: 15 }, last_changed: '', last_updated: '' });
    const entry = (entity_id: string, platform: string) => ({ entity_id, device_id: null, area_id: null, platform, disabled_by: null, hidden_by: null, entity_category: null, name: null, original_name: null });
    const live = discover({
      states: new Map([
        ['todo.groceries', todo('todo.groceries', 'Groceries')],
        ['todo.reminders', todo('todo.reminders', 'Reminders')],
      ]),
      registries: { entities: [entry('todo.groceries', 'local_todo'), entry('todo.reminders', 'caldav')], devices: [], areas: [] },
    });
    // Not Home Assistant's own, but named as one.
    expect(live.suggested.map((e) => [e.entityId, e.role])).toEqual([['todo.groceries', 'shopping_list']]);
    expect(live.entities.find((e) => e.entityId === 'todo.reminders')?.allowedRoles).toEqual(['shopping_list']);
    expect(entities.find((e) => e.entityId === 'todo.shopping_list')?.allowedRoles).toEqual(['shopping_list']);
  });

  it('suggests scenes with rooms from the Hue group name', async () => {
    const suggested = byId((await demoDiscovery()).suggested);
    expect(suggested.get('scene.living_room_relax')).toMatchObject({ role: 'scene', room: 'living' });
    expect(suggested.get('scene.bedroom_nightlight')).toMatchObject({ role: 'scene', room: 'bedroom' });
  });

  it('lists allowed roles per domain', async () => {
    const { entities } = await demoDiscovery();
    expect(entities.find((e) => e.entityId === 'sensor.kitchen_sensor_temperature')?.allowedRoles).toEqual([
      'temperature',
      'humidity',
      'battery',
      'vacuum_detail',
    ]);
  });

  it('pairs rooms with areas and vacuum segments', async () => {
    const provider = new DemoProvider({ tickMs: 0 });
    const segments = await provider.vacuumSegments('vacuum.roborock_qv_35a');
    const indoor = ROOMS.filter((r) => r.kind === 'indoor');
    const targets = suggestVacuumRooms('clean_area', DEMO_AREAS, segments, indoor);
    expect(targets.find((t) => t.room === 'kitchen')).toEqual({ room: 'kitchen', areaId: 'kitchen', segmentId: 17, name: 'Kitchen' });
    // Only the rooms the robot knows (the ground floor's living room, kitchen and hall).
    expect(targets.map((t) => t.room).sort()).toEqual(['hall', 'kitchen', 'living']);
    expect(targets.find((t) => t.room === 'living')).toMatchObject({ areaId: 'living_room', segmentId: 16, name: 'Living room' });
    // By area alone (no segments): every room with an area.
    expect(suggestVacuumRooms('clean_area', DEMO_AREAS, [], indoor).map((t) => t.room)).toHaveLength(indoor.length);
    expect(suggestVacuumRooms('none', DEMO_AREAS, segments, indoor)).toEqual([]);
  });
});
