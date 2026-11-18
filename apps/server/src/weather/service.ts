/**
 * Weather details for the app: the forecast of the mapped weather entity (from
 * Home Assistant, `weather.get_forecasts`) and Buienradar's rain for the next
 * two hours (the radar map is in radar.ts). The app never contacts Buienradar
 * itself; the server does, with Home Assistant's home location rounded to
 * about 1 km.
 * Everything is cached briefly, so opening the panel repeatedly costs nothing.
 */
import type { ForecastStep, RainForecast, WeatherForecast } from '@thuis/shared';
import type { HomeService } from '../home';
import type { Logger } from '../logger';
import type { HomeProvider } from '../providers/types';

const FORECAST_TTL_MS = 15 * 60_000;
const RAIN_TTL_MS = 5 * 60_000;
const FETCH_TIMEOUT_MS = 8000;

export const BUIENRADAR_RAIN_URL = 'https://gpsgadget.buienradar.nl/data/raintext';

/** WeatherEntityFeature in Home Assistant. */
const FORECAST_DAILY = 1;
const FORECAST_HOURLY = 2;

export class WeatherError extends Error {
  constructor(
    readonly statusCode: number,
    message: string,
  ) {
    super(message);
  }
}

const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

function toStep(raw: unknown): ForecastStep | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.datetime !== 'string') return null;
  return {
    datetime: r.datetime,
    condition: typeof r.condition === 'string' ? r.condition : null,
    temperature: num(r.temperature),
    templow: num(r.templow),
    precipitation: num(r.precipitation),
    precipitationProbability: num(r.precipitation_probability),
    windSpeed: num(r.wind_speed),
    windBearing: num(r.wind_bearing),
  };
}

/**
 * Buienradar's rain text: one line per 5 minutes, "intensity|HH:MM", where the
 * intensity (0–255) maps to mm/h as 10^((value − 109) / 32).
 */
export function parseRainText(text: string): RainForecast['steps'] {
  const steps: RainForecast['steps'] = [];
  for (const line of text.split(/\r?\n/)) {
    const match = /^\s*(\d{1,3})\|(\d{2}:\d{2})\s*$/.exec(line);
    if (!match) continue;
    const value = Number(match[1]);
    const mmPerHour = value <= 0 ? 0 : Math.round(10 ** ((value - 109) / 32) * 100) / 100;
    steps.push({ time: match[2]!, mmPerHour });
  }
  return steps;
}

/** Demo: a passing shower, so the chart has something to show (labelled simulated in the app). */
function demoRain(now: Date): RainForecast {
  const start = new Date(Math.floor(now.valueOf() / 300_000) * 300_000);
  const steps = Array.from({ length: 24 }, (_, i) => {
    const t = new Date(start.valueOf() + i * 300_000);
    const shower = Math.max(0, 1.8 * Math.exp(-(((i - 10) / 3.5) ** 2)) - 0.08);
    return { time: `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`, mmPerHour: Math.round(shower * 100) / 100 };
  });
  return { steps, fetchedAt: now.toISOString(), simulated: true };
}

export class WeatherService {
  private forecastCache: { entityId: string; at: number; data: WeatherForecast } | null = null;
  private rainCache: { key: string; at: number; data: RainForecast } | null = null;

  constructor(
    private readonly provider: HomeProvider,
    private readonly home: HomeService,
    private readonly logger: Logger,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  async forecast(now = Date.now()): Promise<WeatherForecast> {
    const mapped = this.home.currentMapping().entities.find((e) => e.role === 'weather');
    if (!mapped) throw new WeatherError(404, 'No weather forecast is set up.');
    const entity = this.provider.states().get(mapped.entityId);
    if (!entity || entity.state === 'unavailable') throw new WeatherError(503, 'The weather forecast is not available right now.');
    const cached = this.forecastCache;
    if (cached && cached.entityId === mapped.entityId && now - cached.at < FORECAST_TTL_MS) return cached.data;

    const features = Number(entity.attributes.supported_features ?? 0);
    const get = async (type: 'daily' | 'hourly') => {
      const response = (await this.provider.callService('weather', 'get_forecasts', { type }, { entity_id: mapped.entityId }, true)) as
        | Record<string, { forecast?: unknown[] }>
        | undefined;
      return (response?.[mapped.entityId]?.forecast ?? []).map(toStep).filter((s): s is ForecastStep => s !== null);
    };
    const [daily, hourly] = await Promise.all([
      features & FORECAST_DAILY ? get('daily') : Promise.resolve([]),
      features & FORECAST_HOURLY ? get('hourly') : Promise.resolve([]),
    ]);
    const a = entity.attributes;
    const data: WeatherForecast = {
      entityId: mapped.entityId,
      daily: daily.slice(0, 8),
      hourly: hourly.filter((s) => Date.parse(s.datetime) > now - 3_600_000).slice(0, 36),
      temperatureUnit: typeof a.temperature_unit === 'string' ? a.temperature_unit : '°C',
      precipitationUnit: typeof a.precipitation_unit === 'string' ? a.precipitation_unit : 'mm',
      windSpeedUnit: typeof a.wind_speed_unit === 'string' ? a.wind_speed_unit : null,
      fetchedAt: new Date(now).toISOString(),
      simulated: this.provider.mode === 'demo',
    };
    this.forecastCache = { entityId: mapped.entityId, at: now, data };
    return data;
  }

  async rain(now = new Date()): Promise<RainForecast> {
    if (this.provider.mode === 'demo') return demoRain(now);
    const site = this.home.siteLocation();
    if (!site) throw new WeatherError(503, "Your home's location is not known from Home Assistant yet.");
    const key = `${site.latitude.toFixed(2)},${site.longitude.toFixed(2)}`;
    const cached = this.rainCache;
    if (cached && cached.key === key && now.valueOf() - cached.at < RAIN_TTL_MS) return cached.data;
    const url = `${BUIENRADAR_RAIN_URL}?lat=${site.latitude.toFixed(2)}&lon=${site.longitude.toFixed(2)}`;
    const response = await this.get(url);
    const steps = parseRainText(await response.text());
    if (!steps.length) throw new WeatherError(502, 'Buienradar gave no usable forecast.');
    const data: RainForecast = { steps, fetchedAt: now.toISOString(), simulated: false };
    this.rainCache = { key, at: now.valueOf(), data };
    return data;
  }

  private async get(url: string): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS), redirect: 'follow' });
    } catch (error) {
      this.logger.warn({ err: (error as Error).message, host: new URL(url).host }, 'Buienradar not reachable');
      throw new WeatherError(502, 'Buienradar is not reachable.');
    }
    if (!response.ok) throw new WeatherError(502, `Buienradar answered with ${response.status}.`);
    return response;
  }
}
