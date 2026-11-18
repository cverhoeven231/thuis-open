import type { HassEntity, MappedEntity } from '@thuis/shared';
import { describe, expect, it } from 'vitest';
import { useLangStore } from '../i18n';
import { kelvinToRgb, lightRgb } from '../lib/color';
import { formatPercent, formatTemp } from '../lib/format';
import { summarizeRoom } from '../state/hooks';
import { patchMatches } from '../state/store';

const now = new Date().toISOString();
const e = (entity_id: string, state: string, attributes: Record<string, unknown> = {}): HassEntity => ({
  entity_id,
  state,
  attributes,
  last_changed: now,
  last_updated: now,
});

describe('room summaries', () => {
  const mapped: MappedEntity[] = [
    { entityId: 'climate.radiator_office', role: 'thermostat', room: 'office' },
    { entityId: 'climate.radiator_bedroom', role: 'thermostat', room: 'bedroom' },
    { entityId: 'sensor.bedroom_temperature', role: 'temperature', room: 'bedroom' },
    { entityId: 'sensor.bedroom_humidity', role: 'humidity', room: 'bedroom' },
    { entityId: 'light.a', role: 'light', room: 'bedroom' },
    { entityId: 'light.b', role: 'light', room: 'bedroom' },
  ];
  const states = {
    'climate.radiator_office': e('climate.radiator_office', 'heat', { current_temperature: 19.4, temperature: 19.5 }),
    'climate.radiator_bedroom': e('climate.radiator_bedroom', 'heat', { current_temperature: 20.6, temperature: 18, hvac_action: 'heating' }),
    'sensor.bedroom_temperature': e('sensor.bedroom_temperature', '17.8'),
    'sensor.bedroom_humidity': e('sensor.bedroom_humidity', '58'),
    'light.a': e('light.a', 'on', { brightness: 255, color_mode: 'color_temp', color_temp_kelvin: 2700 }),
    'light.b': e('light.b', 'off'),
  };

  it('prefers the room sensor and keeps the thermostat reading separate', () => {
    const s = summarizeRoom('bedroom', mapped, states);
    expect(s.temperature).toMatchObject({ value: 17.8, source: 'sensor' });
    expect(s.humidity?.value).toBe(58);
    expect(s.heating).toBe(true);
    expect(s.targetTemperature).toBe(18);
  });

  it('falls back to the thermostat reading in the office (no room sensor) and labels it', () => {
    const s = summarizeRoom('office', mapped, states);
    expect(s.temperature).toMatchObject({ value: 19.4, source: 'thermostat' });
    // No hvac_action reported → heating activity is unknown, not "off".
    expect(s.heating).toBeNull();
  });

  it('counts lights and averages brightness of the lights that are on', () => {
    const s = summarizeRoom('bedroom', mapped, states);
    expect(s.lightsOn).toBe(1);
    expect(s.brightness).toBe(1);
    expect(s.glow).not.toBeNull();
  });

  it('treats unavailable sensors as missing readings', () => {
    const s = summarizeRoom('bedroom', mapped, { ...states, 'sensor.bedroom_temperature': e('sensor.bedroom_temperature', 'unavailable') });
    expect(s.temperature?.source).toBe('thermostat');
    expect(s.unavailable).toBe(1);
  });
});

describe('confirmation matching', () => {
  it('accepts small rounding differences from Home Assistant', () => {
    const entity = e('light.x', 'on', { brightness: 162, color_temp_kelvin: 3003, color_mode: 'xy', hs_color: [31.2, 80] });
    expect(patchMatches(entity, { state: 'on', attributes: { brightness: 163 } })).toBe(true);
    expect(patchMatches(entity, { state: 'on', attributes: { color_temp_kelvin: 3000 } })).toBe(true);
    // color_mode is display-only: Hue reports xy after an hs command.
    expect(patchMatches(entity, { state: 'on', attributes: { color_mode: 'hs', hs_color: [32, 82] } })).toBe(true);
    expect(patchMatches(entity, { state: 'on', attributes: { brightness: 200 } })).toBe(false);
  });

  it('does not confirm a thermostat target that differs', () => {
    expect(patchMatches(e('climate.x', 'heat', { temperature: 20 }), { attributes: { temperature: 20.5 } })).toBe(false);
    expect(patchMatches(e('climate.x', 'heat', { temperature: 20.5 }), { attributes: { temperature: 20.5 } })).toBe(true);
  });
});

describe('formatting and colour', () => {
  it('formats numbers in the current language', () => {
    useLangStore.setState({ pref: 'nl' });
    expect(formatTemp(21.44)).toBe('21,4°');
    expect(formatTemp(null)).toBe('–');
    expect(formatPercent(52.4)).toBe('52%');
    useLangStore.setState({ pref: 'en' });
    expect(formatTemp(21.44)).toBe('21.4°');
    expect(formatPercent(52.4)).toBe('52%');
  });

  it('maps colour temperature and colour modes', () => {
    const warm = kelvinToRgb(2200);
    const cool = kelvinToRgb(6500);
    expect(warm[0]).toBeGreaterThan(warm[2]);
    expect(cool[2]).toBeGreaterThan(200);
    expect(lightRgb(e('light.x', 'on', { color_mode: 'hs', hs_color: [0, 100] }))).toEqual([255, 0, 0]);
  });
});
