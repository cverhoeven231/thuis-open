import { describe, expect, it, vi } from 'vitest';
import { DemoClimate } from '../src/providers/demo/climate';
import { DemoWorld } from '../src/providers/demo/world';

function setup() {
  // Midpoint randomness removes temperature noise without mocking the climate model.
  const world = new DemoWorld(vi.fn(), () => 0.5, () => Date.parse('2026-10-26T12:00:00Z'));
  return { world, climate: new DemoClimate(world) };
}

const sensorRooms = [
  // Targets below the initial local TRV readings (20.1 / 18.3 °C) catch local-sensor control.
  { room: 'living_room', roomTemperature: 19.4, target: 20 },
  { room: 'bedroom', roomTemperature: 17.8, target: 18.2 },
];

describe('demo climate', () => {
  it('initializes heat mode, targets, and selected room or local thermostat readings', () => {
    const { world } = setup();

    expect(world.get('climate.living_room_radiator')).toMatchObject({
      state: 'heat',
      attributes: { temperature: 20.5, current_temperature: 19.4, hvac_action: 'heating' },
    });
    expect(world.get('climate.bedroom_radiator')).toMatchObject({
      state: 'heat',
      attributes: { temperature: 18, current_temperature: 17.8, hvac_action: 'idle' },
    });
    expect(world.get('climate.office_radiator')).toMatchObject({
      state: 'heat',
      attributes: { temperature: 19.5, current_temperature: 18.9, hvac_action: 'heating' },
    });
    expect(world.get('sensor.living_room_sensor_temperature')?.state).toBe('19.4');
    expect(world.get('sensor.bedroom_sensor_temperature')?.state).toBe('17.8');
    expect(world.get('sensor.office_sensor_temperature')).toBeUndefined();
    expect(world.get('sensor.kitchen_sensor_temperature')?.state).toBe('20.6');
    expect(world.get('climate.kitchen_radiator')).toBeUndefined();
    // The kids room heats by its room sensor too; the bathroom only has a sensor.
    expect(world.get('climate.kids_room_radiator')).toMatchObject({ attributes: { temperature: 19, current_temperature: 18.6, friendly_name: 'Kids room radiator' } });
    expect(world.get('sensor.bathroom_sensor_humidity')?.attributes.friendly_name).toBe('Bathroom sensor Humidity');
    expect(world.get('sensor.office_radiator_battery')?.attributes).toMatchObject({ device_class: 'battery', friendly_name: 'Office radiator Battery' });
  });

  it.each(sensorRooms)('heats $room from its room sensor even when the local TRV reading is above target', ({ room, roomTemperature, target }) => {
    const { climate, world } = setup();
    const entityId = `climate.${room}_radiator`;

    climate.setHvacMode(entityId, 'off');
    climate.setTemperature(entityId, target);
    climate.setHvacMode(entityId, 'heat');

    expect(world.get(entityId)).toMatchObject({
      state: 'heat',
      attributes: { temperature: target, current_temperature: roomTemperature, hvac_action: 'heating' },
    });
    expect(Number(world.get(`sensor.${room}_sensor_temperature`)?.state)).toBe(roomTemperature);
  });

  it.each(sensorRooms)('heats $room to target on ticks despite the local TRV offset', ({ room, roomTemperature }) => {
    const { climate, world } = setup();
    const entityId = `climate.${room}_radiator`;
    const sensorId = `sensor.${room}_sensor_temperature`;
    const target = roomTemperature + 0.5;
    climate.setTemperature(entityId, target);

    climate.tick(50);
    expect(world.get(entityId)?.attributes.current_temperature).toBeCloseTo(roomTemperature + 0.2);
    expect(Number(world.get(sensorId)?.state)).toBeLessThan(target);

    climate.tick(25);
    expect(world.get(entityId)).toMatchObject({
      state: 'heat',
      attributes: { temperature: target, hvac_action: 'heating' },
    });
    expect(Number(world.get(sensorId)?.state)).toBeCloseTo(roomTemperature + 0.3);
    expect(world.get(entityId)?.attributes.current_temperature).toBeCloseTo(roomTemperature + 0.3);

    climate.tick(50);
    climate.tick(0);
    expect(Number(world.get(sensorId)?.state)).toBeCloseTo(target);
    expect(world.get(entityId)).toMatchObject({
      state: 'heat',
      attributes: { temperature: target, current_temperature: target, hvac_action: 'idle' },
    });
  });

  it('uses the local TRV reading for the office, including after the radiator warms up', () => {
    const { climate, world } = setup();
    const entityId = 'climate.office_radiator';

    // The room starts at 18.3 °C, but the only available reading is the TRV's 18.9 °C.
    climate.setTemperature(entityId, 18.8);
    expect(world.get(entityId)).toMatchObject({
      state: 'heat',
      attributes: { temperature: 18.8, current_temperature: 18.9, hvac_action: 'idle' },
    });

    climate.setTemperature(entityId, 19);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('idle');
    climate.setTemperature(entityId, 19.2);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('heating');
    climate.setTemperature(entityId, 19);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('heating');

    climate.tick(50);
    expect(world.get(entityId)?.attributes.current_temperature).toBe(19.6);
    climate.tick(1);
    expect(world.get(entityId)).toMatchObject({
      state: 'heat',
      attributes: { temperature: 19, hvac_action: 'idle' },
    });
  });

  it.each(sensorRooms)('preserves the strict start margin and stop threshold in $room', ({ room, roomTemperature }) => {
    const { climate, world } = setup();
    const entityId = `climate.${room}_radiator`;
    climate.setTemperature(entityId, roomTemperature);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('idle');

    climate.setTemperature(entityId, roomTemperature + 0.2);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('idle');
    climate.setTemperature(entityId, roomTemperature + 0.21);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('heating');

    climate.setTemperature(entityId, roomTemperature + 0.1);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('heating');
    climate.tick(0);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('heating');

    climate.setTemperature(entityId, roomTemperature);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('idle');
    climate.setTemperature(entityId, roomTemperature - 0.1);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('idle');
  });

  it.each(['living_room', 'bedroom', 'kids_room', 'office'])('preserves targets and honors off mode in %s across updates and ticks', (room) => {
    const { climate, world } = setup();
    const entityId = `climate.${room}_radiator`;
    climate.setTemperature(entityId, 22);
    expect(world.get(entityId)?.attributes.hvac_action).toBe('heating');

    climate.setHvacMode(entityId, 'off');
    expect(world.get(entityId)).toMatchObject({
      state: 'off',
      attributes: { temperature: 22, hvac_action: 'off' },
    });
    climate.setTemperature(entityId, 23);
    expect(world.get(entityId)).toMatchObject({
      state: 'off',
      attributes: { temperature: 23, hvac_action: 'off' },
    });
    climate.tick(60);
    expect(world.get(entityId)).toMatchObject({
      state: 'off',
      attributes: { temperature: 23, hvac_action: 'off' },
    });

    climate.setHvacMode(entityId, 'heat');
    expect(world.get(entityId)).toMatchObject({
      state: 'heat',
      attributes: { temperature: 23, hvac_action: 'heating' },
    });
  });
});
