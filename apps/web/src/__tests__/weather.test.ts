import type { HassEntity } from '@thuis/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLangStore } from '../i18n';
import { conditionLabel, hasRainRadar, rainSummary, readWeather, windFrom } from '../lib/weather';

beforeEach(() => useLangStore.setState({ pref: 'nl' }));

describe('weather', () => {
  it('reads only what Home Assistant reports', () => {
    const entity = {
      entity_id: 'weather.forecast_home',
      state: 'partlycloudy',
      attributes: { temperature: 11.9, humidity: 76, cloud_coverage: 13.3, wind_speed: 15.5, wind_speed_unit: 'km/h' },
      last_changed: '',
      last_updated: '2026-10-11T10:00:00Z',
    } as unknown as HassEntity;
    expect(readWeather(entity)).toMatchObject({ condition: 'partlycloudy', temperature: 11.9, cloudCoverage: 13.3 });
    expect(readWeather({ ...entity, state: 'unavailable' })).toBeNull();
    expect(readWeather(undefined)).toBeNull();
  });

  it('labels conditions in Dutch', () => {
    expect(conditionLabel('partlycloudy', 13)).toBe('Licht bewolkt');
    expect(conditionLabel('partlycloudy', 60)).toBe('Half bewolkt');
    expect(conditionLabel('pouring')).toBe('Zware regen');
  });

  it('labels conditions in English', () => {
    useLangStore.setState({ pref: 'en' });
    expect(conditionLabel('partlycloudy', 13)).toBe('A few clouds');
    expect(conditionLabel('partlycloudy')).toBe('Partly cloudy');
    expect(conditionLabel('clear-night')).toBe('Clear');
    expect(conditionLabel('snowy-rainy')).toBe('Sleet');
  });
});

describe('rain in words', () => {
  const steps = (mm: number[]) => mm.map((mmPerHour, i) => ({ time: `12:${String(i * 5).padStart(2, '0')}`, mmPerHour }));

  it('says when it stays dry', () => {
    expect(rainSummary(steps([0, 0, 0]))).toBe('Droog tot 12:10.');
    expect(rainSummary([])).toBe('');
  });

  it('says when rain starts and stops, with Buienradar’s intensity bands', () => {
    expect(rainSummary(steps([0, 0.3, 0.6, 0, 0]))).toBe('Lichte regen vanaf 12:05, tot ongeveer 12:15.');
    expect(rainSummary(steps([0, 0, 2.4, 6, 3]))).toBe('Zware regen vanaf 12:10.');
    expect(rainSummary(steps([1.5, 1, 0, 0]))).toBe('Nu matige regen, droog vanaf 12:10.');
    expect(rainSummary(steps([0.2, 0.4, 0.3]))).toBe('Nu lichte regen, de komende twee uur.');
  });

  it('says the same in English', () => {
    useLangStore.setState({ pref: 'en' });
    expect(rainSummary(steps([0, 0, 0]))).toBe('Dry until 12:10.');
    expect(rainSummary(steps([0, 0.3, 0.6, 0, 0]))).toBe('Light rain from 12:05, until about 12:15.');
    expect(rainSummary(steps([0, 0, 2.4, 6, 3]))).toBe('Heavy rain from 12:10.');
    expect(rainSummary(steps([1.5, 1, 0, 0]))).toBe('Now moderate rain, dry from 12:10.');
  });

  it('names where the wind comes from', () => {
    expect(windFrom(225)).toBe('ZW');
    expect(windFrom(359)).toBe('N');
    expect(windFrom(90)).toBe('O');
    useLangStore.setState({ pref: 'en' });
    expect(windFrom(90)).toBe('E');
    expect(windFrom(45)).toBe('NE');
    expect(windFrom(-135)).toBe('SW');
  });
});

describe('rain radar coverage', () => {
  it('covers homes in the Netherlands and Belgium', () => {
    expect(hasRainRadar({ latitude: 52.37, longitude: 4.9 })).toBe(true); // Amsterdam
    expect(hasRainRadar({ latitude: 53.22, longitude: 6.57 })).toBe(true); // Groningen
    expect(hasRainRadar({ latitude: 50.85, longitude: 4.35 })).toBe(true); // Brussels
    expect(hasRainRadar({ latitude: 49.6, longitude: 6.13 })).toBe(true); // Luxembourg, still on the radar
  });

  it('leaves out homes elsewhere', () => {
    expect(hasRainRadar({ latitude: 51.51, longitude: -0.13 })).toBe(false); // London
    expect(hasRainRadar({ latitude: 48.86, longitude: 2.35 })).toBe(false); // Paris
    expect(hasRainRadar({ latitude: 52.52, longitude: 13.4 })).toBe(false); // Berlin
    expect(hasRainRadar({ latitude: 40.71, longitude: -74.01 })).toBe(false); // New York
    expect(hasRainRadar({ latitude: -33.87, longitude: 151.21 })).toBe(false); // Sydney
  });

  it('keeps showing it when the location is unknown', () => {
    expect(hasRainRadar(null)).toBe(true);
    expect(hasRainRadar(undefined)).toBe(true);
    expect(hasRainRadar({ latitude: Number.NaN, longitude: 4.9 })).toBe(true);
  });
});
