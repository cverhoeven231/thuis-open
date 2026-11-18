/**
 * Radiator thermostats (SONOFF TRVZB) and room sensors (SONOFF SNZB-02P).
 * Thermostats use and report the room sensor reading when present, otherwise
 * their local reading, which is warmer next to a heating radiator.
 */
import { ServiceError } from '../../errors';
import type { DemoWorld } from './world';

interface Thermostat {
  entityId: string;
  target: number;
  mode: 'heat' | 'off';
  /** Local TRV reading minus room temperature; grows while the radiator is hot. */
  offset: number;
  heating: boolean;
}

interface RoomClimate {
  /** Home Assistant area (and entity id prefix). */
  area: string;
  /** Room name as it starts the devices' names ("Living room radiator"). */
  label: string;
  temperature: number;
  /** Where the room drifts to without heating (kitchen: the fridge and oven keep it warm). */
  ambient: number;
  humidity: { value: number; base: number } | null;
  /** Entity id prefix of the room sensor (…_temperature, …_humidity, …_battery). */
  sensor: string | null;
  thermostat: Thermostat | null;
}

interface Battery {
  entityId: string;
  name: string;
  level: number;
}

const HEAT_ON_MARGIN = 0.2;
const TRV_FEATURES = 1 | 128 | 256; // TARGET_TEMPERATURE | TURN_OFF | TURN_ON

const round1 = (v: number) => Math.round(v * 10) / 10;

const thermostat = (area: string, target: number, offset: number): Thermostat => ({
  entityId: `climate.${area}_radiator`,
  target,
  mode: 'heat',
  offset,
  heating: false,
});

const sensor = (area: string) => `sensor.${area}_sensor`;

/** Starting conditions; the registry lists the same devices. */
function startingRooms(): RoomClimate[] {
  return [
    {
      area: 'living_room',
      label: 'Living room',
      temperature: 19.4,
      ambient: 17,
      humidity: { value: 52, base: 52 },
      sensor: sensor('living_room'),
      thermostat: thermostat('living_room', 20.5, 0.7),
    },
    {
      area: 'bedroom',
      label: 'Bedroom',
      temperature: 17.8,
      ambient: 16.5,
      humidity: { value: 58, base: 57 },
      sensor: sensor('bedroom'),
      thermostat: thermostat('bedroom', 18, 0.5),
    },
    {
      area: 'kids_room',
      label: 'Kids room',
      temperature: 18.6,
      ambient: 16.8,
      humidity: { value: 55, base: 54 },
      sensor: sensor('kids_room'),
      thermostat: thermostat('kids_room', 19, 0.6),
    },
    // The office has a radiator but no room sensor: its thermostat goes by its own reading.
    { area: 'office', label: 'Office', temperature: 18.3, ambient: 16.5, humidity: null, sensor: null, thermostat: thermostat('office', 19.5, 0.6) },
    // The kitchen and the bathroom have a room sensor but no radiator thermostat.
    { area: 'kitchen', label: 'Kitchen', temperature: 20.6, ambient: 20.6, humidity: { value: 61, base: 60 }, sensor: sensor('kitchen'), thermostat: null },
    { area: 'bathroom', label: 'Bathroom', temperature: 19.8, ambient: 19, humidity: { value: 66, base: 64 }, sensor: sensor('bathroom'), thermostat: null },
  ];
}

/** The demo's climate devices per room (for the registry). */
export const CLIMATE_ROOMS: readonly Pick<RoomClimate, 'area' | 'label' | 'sensor' | 'thermostat'>[] = startingRooms();

const BATTERY_LEVELS: Record<string, number> = {
  living_room_radiator: 87,
  bedroom_radiator: 64,
  kids_room_radiator: 78,
  office_radiator: 92,
  living_room_sensor: 100,
  bedroom_sensor: 81,
  kids_room_sensor: 69,
  kitchen_sensor: 73,
  bathroom_sensor: 58,
};

export class DemoClimate {
  private readonly rooms: RoomClimate[] = startingRooms();

  private readonly batteries: Battery[] = this.rooms.flatMap((r) => [
    ...(r.thermostat ? [{ entityId: `sensor.${r.area}_radiator_battery`, name: `${r.label} radiator Battery`, level: BATTERY_LEVELS[`${r.area}_radiator`] ?? 80 }] : []),
    ...(r.sensor ? [{ entityId: `${r.sensor}_battery`, name: `${r.label} sensor Battery`, level: BATTERY_LEVELS[`${r.area}_sensor`] ?? 80 }] : []),
  ]);

  constructor(private readonly world: DemoWorld) {
    for (const room of this.rooms) {
      if (room.thermostat) room.thermostat.heating = this.shouldHeat(room);
      this.render(room);
    }
    for (const battery of this.batteries) this.renderBattery(battery);
  }

  has(entityId: string): boolean {
    return this.rooms.some((r) => r.thermostat?.entityId === entityId);
  }

  setTemperature(entityId: string, temperature: number): void {
    this.update(entityId, (t) => {
      t.target = temperature;
    });
  }

  setHvacMode(entityId: string, mode: string): void {
    if (mode !== 'heat' && mode !== 'off') throw new ServiceError('ha_error', `Invalid mode: ${mode}`);
    this.update(entityId, (t) => {
      t.mode = mode;
    });
  }

  tick(dt: number): void {
    const { world } = this;
    for (const room of this.rooms) {
      const t = room.thermostat;
      if (t) {
        t.heating = this.shouldHeat(room);
        t.offset += ((t.heating ? 1.1 : 0.4) - t.offset) * 0.02 * dt;
      }
      // Heating warms the room by roughly 0.25 °C a minute; otherwise it drifts to ambient.
      room.temperature += t?.heating ? 0.004 * dt : (room.ambient - room.temperature) * 0.0003 * dt;
      room.temperature += world.between(-0.002, 0.002) * dt;
      if (room.humidity) {
        const h = room.humidity;
        h.value += (h.base - h.value) * 0.002 * dt + world.between(-0.05, 0.05) * dt;
      }
      this.render(room);
    }
    for (const battery of this.batteries) {
      if (world.random() < dt / 7200 && battery.level > 5) {
        battery.level -= 1;
        this.renderBattery(battery);
      }
    }
  }

  private update(entityId: string, change: (t: Thermostat) => void): void {
    const room = this.rooms.find((r) => r.thermostat?.entityId === entityId);
    if (!room?.thermostat) throw new Error(`Unknown demo thermostat ${entityId}`);
    change(room.thermostat);
    room.thermostat.heating = this.shouldHeat(room);
    this.render(room);
  }

  /** Demo rooms use their room sensor when present, otherwise the local TRV reading, with hysteresis. */
  private shouldHeat(room: RoomClimate): boolean {
    const t = room.thermostat;
    if (!t || t.mode !== 'heat') return false;
    const reading = room.sensor ? room.temperature : room.temperature + t.offset;
    return t.heating ? reading < t.target : t.target > reading + HEAT_ON_MARGIN;
  }

  private render(room: RoomClimate): void {
    const { world } = this;
    const t = room.thermostat;
    if (t) {
      world.set(t.entityId, t.mode, {
        hvac_modes: ['off', 'heat'],
        min_temp: 4,
        max_temp: 35,
        target_temp_step: 0.5,
        // Like the live TRV, this reports the selected temperature source.
        current_temperature: round1(room.sensor ? room.temperature : room.temperature + t.offset),
        temperature: t.target,
        hvac_action: t.mode === 'off' ? 'off' : t.heating ? 'heating' : 'idle',
        friendly_name: `${room.label} radiator`,
        supported_features: TRV_FEATURES,
      });
    }
    if (room.sensor) {
      const label = `${room.label} sensor`;
      world.set(`${room.sensor}_temperature`, round1(room.temperature).toFixed(1), {
        state_class: 'measurement',
        unit_of_measurement: '°C',
        device_class: 'temperature',
        friendly_name: `${label} Temperature`,
      });
      if (room.humidity) {
        world.set(`${room.sensor}_humidity`, round1(room.humidity.value).toFixed(1), {
          state_class: 'measurement',
          unit_of_measurement: '%',
          device_class: 'humidity',
          friendly_name: `${label} Humidity`,
        });
      }
    }
  }

  private renderBattery(battery: Battery): void {
    this.world.set(battery.entityId, String(battery.level), {
      state_class: 'measurement',
      unit_of_measurement: '%',
      device_class: 'battery',
      friendly_name: battery.name,
    });
  }
}
