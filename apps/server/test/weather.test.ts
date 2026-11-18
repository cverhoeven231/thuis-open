import type { Mapping } from '@thuis/shared';
import { describe, expect, it, vi } from 'vitest';
import type { HomeService } from '../src/home';
import { silentLogger } from '../src/logger';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import type { HomeProvider } from '../src/providers/types';
import { BUIENRADAR_RAIN_URL, parseRainText, WeatherError, WeatherService } from '../src/weather/service';

const mapping = (withWeather: boolean): Mapping => ({
  version: 1,
  entities: withWeather ? [{ entityId: 'weather.forecast_home', role: 'weather', room: null }] : [],
  vacuumRooms: [],
  updatedAt: '2026-10-11T10:00:00.000Z',
});

const homeWith = (m: Mapping, site = { latitude: 52.37, longitude: 4.9 }) =>
  ({ currentMapping: () => m, siteLocation: () => site }) as unknown as HomeService;

describe('Buienradar rain text', () => {
  it('turns intensities into mm per hour', () => {
    expect(parseRainText('000|12:20\n077|12:25\n109|12:30\n141|12:35\nrubbish\n')).toEqual([
      { time: '12:20', mmPerHour: 0 },
      { time: '12:25', mmPerHour: 0.1 },
      { time: '12:30', mmPerHour: 1 },
      { time: '12:35', mmPerHour: 10 },
    ]);
  });
});

describe('weather service', () => {
  it('gives the mapped entity’s daily and hourly forecast from Home Assistant', async () => {
    const provider = new DemoProvider({ tickMs: 0, commandDelayMs: [0, 0] });
    const weather = new WeatherService(provider, homeWith(mapping(true)), silentLogger);
    const forecast = await weather.forecast();
    expect(forecast.entityId).toBe('weather.forecast_home');
    expect(forecast.daily).toHaveLength(7);
    expect(forecast.hourly.length).toBeGreaterThan(24);
    expect(forecast.daily[0]).toMatchObject({ condition: expect.any(String), temperature: expect.any(Number), templow: expect.any(Number) });
    expect(forecast.simulated).toBe(true);
  });

  it('needs a mapped weather entity', async () => {
    const weather = new WeatherService(new DemoProvider({ tickMs: 0 }), homeWith(mapping(false)), silentLogger);
    await expect(weather.forecast()).rejects.toMatchObject({ statusCode: 404 });
  });

  it('asks Buienradar with the rounded home location only, and caches the answer', async () => {
    const fetchImpl = vi.fn(async () => new Response('000|12:20\n109|12:25\n', { status: 200 }));
    const live = { mode: 'live' } as unknown as HomeProvider;
    const weather = new WeatherService(live, homeWith(mapping(true)), silentLogger, fetchImpl as unknown as typeof fetch);
    const rain = await weather.rain(new Date('2026-10-11T10:00:00Z'));
    expect(rain.steps).toEqual([
      { time: '12:20', mmPerHour: 0 },
      { time: '12:25', mmPerHour: 1 },
    ]);
    expect(fetchImpl).toHaveBeenCalledWith(`${BUIENRADAR_RAIN_URL}?lat=52.37&lon=4.90`, expect.anything());
    await weather.rain(new Date('2026-10-11T10:02:00Z'));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it('reports Buienradar being down instead of making something up', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ENOTFOUND');
    });
    const live = { mode: 'live' } as unknown as HomeProvider;
    const weather = new WeatherService(live, homeWith(mapping(true)), silentLogger, fetchImpl as unknown as typeof fetch);
    await expect(weather.rain()).rejects.toBeInstanceOf(WeatherError);
  });

  it('simulates the rain in the demo', async () => {
    const weather = new WeatherService(new DemoProvider({ tickMs: 0 }), homeWith(mapping(true)), silentLogger);
    expect((await weather.rain()).simulated).toBe(true);
  });
});
