/** Hue lights, the living room's Hue group and Hue scenes. */
import type { DemoWorld } from './world';
import { hsToRgb, kelvinToRgb, rgbToHs, rgbToXy } from './color';

type ColorMode = 'color_temp' | 'xy' | 'brightness';

interface LightSetting {
  /** 1–255 */
  brightness: number;
  mode: ColorMode;
  kelvin?: number;
  hs?: [number, number];
}

interface LightDef {
  entityId: string;
  /** The Hue light's name (also its device's). */
  name: string;
  deviceId: string;
  model: string;
  /** Home Assistant area. */
  area: string;
  modes: ColorMode[];
  initial: LightSetting;
  on: boolean;
}

const MIN_KELVIN = 2000;
const MAX_KELVIN = 6535;
/** FLASH | TRANSITION, as the Hue integration reports. */
const HUE_FEATURES = 8 | 32;

const ct = (pct: number, kelvin: number): LightSetting => ({ brightness: Math.round((pct / 100) * 255), mode: 'color_temp', kelvin });
const color = (pct: number, hs: [number, number]): LightSetting => ({ brightness: Math.round((pct / 100) * 255), mode: 'xy', hs });

const light = (
  entityId: string,
  name: string,
  model: string,
  area: string,
  modes: ColorMode[],
  initial: LightSetting,
  on: boolean,
): LightDef => ({ entityId, name, deviceId: `demo_hue_${entityId.slice('light.'.length)}`, model, area, modes, initial, on });

const WHITE_AND_COLOR = 'Hue White and Color Ambiance';
const AMBIANCE = 'Hue White Ambiance';

export const DEMO_LIGHTS: LightDef[] = [
  light('light.living_room_ceiling_lamp', 'Ceiling lamp', WHITE_AND_COLOR, 'living_room', ['color_temp', 'xy'], ct(70, 2700), true),
  light('light.living_room_dining_table', 'Dining table', AMBIANCE, 'living_room', ['color_temp'], ct(65, 2700), true),
  light('light.living_room_floor_lamp', 'Floor lamp', AMBIANCE, 'living_room', ['color_temp'], ct(45, 2400), true),
  light('light.living_room_tv_lightstrip', 'TV lightstrip', 'Hue Play gradient lightstrip', 'living_room', ['xy', 'color_temp'], color(40, [28, 70]), false),
  light('light.kitchen_spots', 'Kitchen spots', 'Hue White Ambiance GU10', 'kitchen', ['color_temp'], ct(100, 4000), false),
  light('light.hall_ceiling', 'Hall ceiling', 'Hue White', 'hall', ['brightness'], { brightness: 200, mode: 'brightness' }, false),
  light('light.toilet_light', 'Toilet light', 'Hue White', 'toilet', ['brightness'], { brightness: 230, mode: 'brightness' }, false),
  light('light.landing_ceiling', 'Landing ceiling', 'Hue White', 'landing', ['brightness'], { brightness: 180, mode: 'brightness' }, false),
  light('light.bedroom_ceiling', 'Bedroom ceiling', AMBIANCE, 'bedroom', ['color_temp'], ct(80, 3000), false),
  light('light.bedroom_bedside_lamp', 'Bedside lamp', 'Hue Go', 'bedroom', ['xy', 'color_temp'], color(15, [30, 80]), true),
  light('light.office_desk_lamp', 'Desk lamp', AMBIANCE, 'office', ['color_temp'], ct(80, 4000), true),
  light('light.kids_room_ceiling', 'Kids room ceiling', WHITE_AND_COLOR, 'kids_room', ['color_temp', 'xy'], ct(60, 3000), false),
  light('light.bathroom_ceiling', 'Bathroom ceiling', AMBIANCE, 'bathroom', ['color_temp'], ct(90, 4000), false),
  light('light.garden_lights', 'Garden lights', 'Hue Lily outdoor spot', 'garden', ['xy', 'color_temp'], ct(60, 2700), false),
];

/** The living room's Hue group (a light entity of its own); listed in discovery, not suggested. */
export const HUE_GROUP = {
  entityId: 'light.living_room',
  name: 'Living room',
  members: ['light.living_room_ceiling_lamp', 'light.living_room_dining_table', 'light.living_room_floor_lamp', 'light.living_room_tv_lightstrip'],
};

interface SceneDef {
  entityId: string;
  /** The Hue room it belongs to. */
  group: string;
  name: string;
  /** null = turn off */
  lights: Record<string, LightSetting | null>;
}

export const HUE_SCENES: SceneDef[] = [
  {
    entityId: 'scene.living_room_relax',
    group: 'Living room',
    name: 'Relax',
    lights: {
      'light.living_room_ceiling_lamp': ct(55, 2700),
      'light.living_room_dining_table': ct(50, 2700),
      'light.living_room_floor_lamp': ct(45, 2400),
      'light.living_room_tv_lightstrip': color(35, [28, 70]),
    },
  },
  {
    entityId: 'scene.living_room_bright',
    group: 'Living room',
    name: 'Bright',
    lights: {
      'light.living_room_ceiling_lamp': ct(100, 4000),
      'light.living_room_dining_table': ct(100, 4000),
      'light.living_room_floor_lamp': ct(100, 4000),
      'light.living_room_tv_lightstrip': ct(80, 4000),
    },
  },
  {
    entityId: 'scene.living_room_dimmed',
    group: 'Living room',
    name: 'Dimmed',
    lights: {
      'light.living_room_ceiling_lamp': null,
      'light.living_room_dining_table': ct(35, 2200),
      'light.living_room_floor_lamp': ct(30, 2200),
      'light.living_room_tv_lightstrip': color(25, [20, 85]),
    },
  },
  {
    entityId: 'scene.bedroom_nightlight',
    group: 'Bedroom',
    name: 'Nightlight',
    lights: { 'light.bedroom_ceiling': null, 'light.bedroom_bedside_lamp': color(15, [30, 80]) },
  },
  {
    entityId: 'scene.kids_room_nightlight',
    group: 'Kids room',
    name: 'Nightlight',
    lights: { 'light.kids_room_ceiling': color(8, [270, 60]) },
  },
];

export interface TurnOnData {
  brightness_pct?: number;
  color_temp_kelvin?: number;
  hs_color?: [number, number];
}

export class DemoLights {
  /** Last "on" setting per light, restored by a plain turn_on (like Hue does). */
  private readonly settings = new Map<string, LightSetting>();
  private readonly on = new Set<string>();

  constructor(private readonly world: DemoWorld) {
    for (const light of DEMO_LIGHTS) {
      this.settings.set(light.entityId, light.initial);
      if (light.on) this.on.add(light.entityId);
      this.render(light);
    }
    this.renderGroup();
    const earlier = new Date(world.now() - 3 * 3600_000).toISOString();
    for (const scene of HUE_SCENES) {
      world.set(scene.entityId, scene.entityId === 'scene.living_room_relax' ? earlier : 'unknown', {
        group_name: scene.group,
        group_type: 'room',
        name: scene.name,
        speed: 0.5,
        is_dynamic: false,
        friendly_name: `${scene.group} ${scene.name}`,
      });
    }
  }

  has(entityId: string): boolean {
    return entityId === HUE_GROUP.entityId || DEMO_LIGHTS.some((l) => l.entityId === entityId);
  }

  turnOn(entityIds: string[], data: TurnOnData): void {
    for (const entityId of this.expand(entityIds)) {
      if (data.brightness_pct === 0) {
        this.turnOff([entityId]);
        continue;
      }
      const light = this.light(entityId);
      const setting = { ...this.settings.get(entityId)! };
      if (data.brightness_pct !== undefined) setting.brightness = Math.max(1, Math.round((data.brightness_pct / 100) * 255));
      if (data.color_temp_kelvin !== undefined && light.modes.includes('color_temp')) {
        setting.mode = 'color_temp';
        setting.kelvin = Math.min(MAX_KELVIN, Math.max(MIN_KELVIN, data.color_temp_kelvin));
      }
      if (data.hs_color !== undefined && light.modes.includes('xy')) {
        setting.mode = 'xy';
        setting.hs = data.hs_color;
      }
      this.settings.set(entityId, setting);
      this.on.add(entityId);
      this.render(light);
    }
    this.renderGroup();
  }

  turnOff(entityIds: string[]): void {
    for (const entityId of this.expand(entityIds)) {
      this.on.delete(entityId);
      this.render(this.light(entityId));
    }
    this.renderGroup();
  }

  activateScene(entityId: string): boolean {
    const scene = HUE_SCENES.find((s) => s.entityId === entityId);
    if (!scene) return false;
    for (const [lightId, setting] of Object.entries(scene.lights)) {
      if (setting) {
        this.settings.set(lightId, setting);
        this.on.add(lightId);
      } else {
        this.on.delete(lightId);
      }
      this.render(this.light(lightId));
    }
    this.renderGroup();
    this.world.patch(entityId, { state: new Date(this.world.now()).toISOString() });
    return true;
  }

  private expand(entityIds: string[]): string[] {
    return entityIds.flatMap((id) => (id === HUE_GROUP.entityId ? HUE_GROUP.members : [id]));
  }

  private light(entityId: string): LightDef {
    const light = DEMO_LIGHTS.find((l) => l.entityId === entityId);
    if (!light) throw new Error(`Unknown demo light ${entityId}`);
    return light;
  }

  private render(light: LightDef): void {
    const on = this.on.has(light.entityId);
    const setting = this.settings.get(light.entityId)!;
    const hasColor = light.modes.some((m) => m !== 'brightness');
    const attributes: Record<string, unknown> = {
      ...(light.modes.includes('color_temp') ? { min_color_temp_kelvin: MIN_KELVIN, max_color_temp_kelvin: MAX_KELVIN } : {}),
      supported_color_modes: light.modes,
      color_mode: on ? setting.mode : null,
      brightness: on ? setting.brightness : null,
    };
    if (hasColor) {
      const rgb = !on ? null : setting.mode === 'xy' ? hsToRgb(setting.hs ?? [0, 0]) : kelvinToRgb(setting.kelvin ?? 2700);
      Object.assign(attributes, {
        color_temp_kelvin: on && setting.mode === 'color_temp' ? setting.kelvin : null,
        hs_color: rgb ? (setting.mode === 'xy' ? setting.hs : rgbToHs(rgb)) : null,
        rgb_color: rgb,
        xy_color: rgb ? rgbToXy(rgb) : null,
      });
    }
    Object.assign(attributes, { mode: 'normal', dynamics: 'none', friendly_name: light.name, supported_features: HUE_FEATURES });
    this.world.set(light.entityId, on ? 'on' : 'off', attributes);
  }

  private renderGroup(): void {
    const members = HUE_GROUP.members.map((id) => this.world.get(id)!);
    const lit = members.filter((m) => m.state === 'on');
    const brightness = lit.length
      ? Math.round(lit.reduce((sum, m) => sum + Number(m.attributes.brightness ?? 0), 0) / lit.length)
      : null;
    this.world.set(HUE_GROUP.entityId, lit.length ? 'on' : 'off', {
      min_color_temp_kelvin: MIN_KELVIN,
      max_color_temp_kelvin: MAX_KELVIN,
      supported_color_modes: ['color_temp', 'xy'],
      color_mode: lit[0]?.attributes.color_mode ?? null,
      brightness,
      is_hue_group: true,
      hue_scenes: HUE_SCENES.filter((s) => s.group === HUE_GROUP.name).map((s) => s.name),
      hue_type: 'room',
      lights: HUE_GROUP.members.map((id) => this.light(id).name),
      entity_id: HUE_GROUP.members,
      dynamics: 'none',
      friendly_name: HUE_GROUP.name,
      supported_features: HUE_FEATURES,
    });
  }
}
