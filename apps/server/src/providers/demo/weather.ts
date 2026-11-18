/**
 * Simulated Met.no forecast entity, like the one Home Assistant sets up for
 * home: current conditions only, read-only. The temperature follows the time
 * of day; the conditions stay put (the app has a preview for other weather).
 */
import type { DemoWorld } from './world';

export const WEATHER_ENTITY_ID = 'weather.forecast_home';

const round1 = (v: number) => Math.round(v * 10) / 10;

export class DemoWeather {
  constructor(private readonly world: DemoWorld) {
    this.update(new Date());
  }

  tick(): void {
    this.update(new Date());
  }

  /**
   * Like `weather.get_forecasts`: a made-up week (a few showers, one wet day)
   * and the next 48 hours, deterministic per day.
   */
  forecasts(entityIds: string[], type: string): Record<string, { forecast: Array<Record<string, unknown>> }> {
    const now = new Date();
    const forecast = type === 'hourly' ? hourly(now) : daily(now);
    return Object.fromEntries(entityIds.map((id) => [id, { forecast }]));
  }

  private update(now: Date): void {
    // Coolest around 05:00, warmest around 15:00.
    const hour = now.getHours() + now.getMinutes() / 60;
    const temperature = round1(10 + 3.5 * Math.sin(((hour - 9) / 24) * 2 * Math.PI));
    const current = this.world.get(WEATHER_ENTITY_ID);
    if (current && current.attributes.temperature === temperature) return;
    this.world.set(WEATHER_ENTITY_ID, 'partlycloudy', {
      friendly_name: 'Forecast Home',
      temperature,
      temperature_unit: '°C',
      humidity: 76,
      cloud_coverage: 35,
      pressure: 1016,
      pressure_unit: 'hPa',
      wind_bearing: 225,
      wind_speed: 15,
      wind_speed_unit: 'km/h',
      visibility_unit: 'km',
      precipitation_unit: 'mm',
      attribution: 'Simulated forecast (demo)',
      supported_features: 3,
    });
  }
}

const WEEK: Array<{ condition: string; high: number; low: number; rain: number; chance: number }> = [
  { condition: 'partlycloudy', high: 13, low: 7, rain: 0.3, chance: 20 },
  { condition: 'rainy', high: 11, low: 8, rain: 6.4, chance: 85 },
  { condition: 'cloudy', high: 12, low: 6, rain: 0.8, chance: 35 },
  { condition: 'sunny', high: 15, low: 5, rain: 0, chance: 5 },
  { condition: 'partlycloudy', high: 14, low: 8, rain: 0.2, chance: 15 },
  { condition: 'pouring', high: 10, low: 7, rain: 14.2, chance: 95 },
  { condition: 'cloudy', high: 11, low: 4, rain: 1.1, chance: 40 },
];

function daily(now: Date) {
  const start = new Date(now);
  start.setHours(12, 0, 0, 0);
  const offset = Math.floor(now.valueOf() / 86_400_000) % WEEK.length;
  return Array.from({ length: 7 }, (_, i) => {
    const day = WEEK[(offset + i) % WEEK.length]!;
    return {
      datetime: new Date(start.valueOf() + i * 86_400_000).toISOString(),
      condition: day.condition,
      temperature: day.high,
      templow: day.low,
      precipitation: day.rain,
      precipitation_probability: day.chance,
      wind_speed: 14 + ((i * 7) % 12),
      wind_bearing: 200 + i * 15,
    };
  });
}

function hourly(now: Date) {
  const start = new Date(now);
  start.setMinutes(0, 0, 0);
  return Array.from({ length: 48 }, (_, i) => {
    const t = new Date(start.valueOf() + i * 3_600_000);
    const hour = t.getHours();
    const night = hour < 7 || hour > 19;
    // A shower in the coming hours, and a wet spell tomorrow afternoon.
    const shower = i >= 1 && i <= 2;
    const wet = i >= 26 && i <= 31;
    return {
      datetime: t.toISOString(),
      condition: wet ? 'rainy' : shower ? 'rainy' : night ? (i % 5 === 0 ? 'cloudy' : 'clear-night') : i % 4 === 0 ? 'cloudy' : 'partlycloudy',
      temperature: round1(10 + 3.5 * Math.sin(((hour - 9) / 24) * 2 * Math.PI)),
      precipitation: wet ? 0.8 : shower ? 0.4 : 0,
      precipitation_probability: wet ? 80 : shower ? 60 : 10,
      wind_speed: 15,
      wind_bearing: 225,
    };
  });
}
