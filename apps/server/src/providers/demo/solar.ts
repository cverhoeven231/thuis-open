/**
 * Simulated solar panels behind an Enphase Envoy, as Home Assistant reports
 * them: power now (kW) and the lifetime counter (MWh). A made-up yield per
 * day, by season and with better and worse days, spread over the daylight; a
 * pure function of time, so the demo's history and its live values agree.
 */
import type { DemoWorld } from './world';

export const SOLAR_POWER_ID = 'sensor.envoy_demo_current_power_production';
export const SOLAR_ENERGY_ID = 'sensor.envoy_demo_lifetime_energy_production';
export const SOLAR_DEVICE_ID = 'demo_envoy';

/** The panels, each with its own micro-inverter; `share` of an average panel's yield (some get more shade). */
export const DEMO_PANELS = [1.06, 1.05, 1.04, 1.02, 1.03, 1.01, 0.94, 0.85].map((share, i) => ({
  entityId: `sensor.inverter_demo_${i + 1}`,
  deviceId: `demo_inverter_${i + 1}`,
  name: `Inverter ${i + 1}`,
  share,
}));

/** On the counter at the start of 2024. */
const BASE_KWH = 5200;

interface SolarDay {
  kwh: number;
  sunrise: number;
  sunset: number;
}

function solarDay(date: Date): SolarDay {
  const doy = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(date.getFullYear(), 0, 1)) / 86_400_000) + 1;
  const season = Math.cos((2 * Math.PI * (doy - 172)) / 365);
  const roll = Math.abs(Math.sin((date.getFullYear() * 400 + doy) * 12.9898) * 43758.5453) % 1;
  return { kwh: (8.5 + 7 * season) * (0.3 + 0.7 * roll), sunrise: 7.15 - 1.8 * season, sunset: 19.3 + 2.75 * season };
}

/** Completed days' total at each local midnight since 2024, filled as far as asked for. */
const totals: number[] = [BASE_KWH];
const midnight = (index: number) => new Date(2024, 0, 1 + index);

function totalAt(index: number): number {
  for (let i = totals.length; i <= index; i++) totals.push(totals[i - 1]! + solarDay(midnight(i - 1)).kwh);
  return totals[Math.max(0, index)]!;
}

export function demoSolar(now: Date): { watts: number; kwh: number } {
  const index = Math.round((new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime() - midnight(0).getTime()) / 86_400_000);
  const day = solarDay(now);
  const hour = now.getHours() + now.getMinutes() / 60 + now.getSeconds() / 3600;
  const length = day.sunset - day.sunrise;
  const x = Math.min(1, Math.max(0, (hour - day.sunrise) / length));
  // Half a sine over the daylight; its area is the day's yield.
  return {
    watts: Math.round(((day.kwh * Math.PI) / (2 * length)) * Math.sin(Math.PI * x) * 1000),
    kwh: totalAt(index) + (day.kwh * (1 - Math.cos(Math.PI * x))) / 2,
  };
}

export class DemoSolar {
  private lastMinute = -1;

  constructor(private readonly world: DemoWorld) {
    this.update(new Date());
  }

  tick(): void {
    const now = new Date();
    if (now.getMinutes() !== this.lastMinute) this.update(now);
  }

  private update(now: Date): void {
    this.lastMinute = now.getMinutes();
    const { watts, kwh } = demoSolar(now);
    this.world.set(SOLAR_POWER_ID, String(watts / 1000), {
      friendly_name: 'Envoy Current power production',
      unit_of_measurement: 'kW',
      device_class: 'power',
      state_class: 'measurement',
    });
    for (const panel of DEMO_PANELS) {
      this.world.set(panel.entityId, String(Math.round((watts / DEMO_PANELS.length) * panel.share)), {
        friendly_name: panel.name,
        unit_of_measurement: 'W',
        device_class: 'power',
        state_class: 'measurement',
      });
    }
    this.world.set(SOLAR_ENERGY_ID, (kwh / 1000).toFixed(6), {
      friendly_name: 'Envoy Lifetime energy production',
      unit_of_measurement: 'MWh',
      device_class: 'energy',
      state_class: 'total_increasing',
    });
  }
}
