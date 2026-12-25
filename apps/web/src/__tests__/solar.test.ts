import type { HassEntity } from '@thuis/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { formatEnergy, formatPower, totalKwh, totalOfDays, totalWatts } from '../features/solar/model';
import { useLangStore } from '../i18n';

const sensor = (state: string, unit: string) => ({ entity_id: 'sensor.x', state, attributes: { unit_of_measurement: unit } }) as unknown as HassEntity;

describe('solar panels', () => {
  beforeEach(() => useLangStore.setState({ pref: 'nl' }));

  it('reads any unit Home Assistant uses, and adds up inverters', () => {
    expect(totalWatts([sensor('0.078', 'kW')])).toBeCloseTo(78);
    expect(totalWatts([sensor('10', 'W'), sensor('unavailable', 'W'), sensor('9', 'W')])).toBe(19);
    expect(totalKwh([sensor('8.064', 'MWh')])).toBeCloseTo(8064);
    expect(totalKwh([sensor('unavailable', 'MWh'), undefined])).toBeNull();
    expect(totalWatts([sensor('21', '°C')])).toBeNull();
  });

  it('writes power and energy in a readable unit', () => {
    expect(formatPower(78)).toBe('78 W');
    expect(formatPower(1240)).toBe('1,24 kW');
    expect(formatPower(999.7)).toBe('1,00 kW');
    expect(formatPower(null)).toBe('–');
    expect(formatEnergy(3.42)).toBe('3,4 kWh');
    expect(formatEnergy(8064)).toBe('8,06 MWh');
  });

  it('adds up the days, and says when something is missing', () => {
    const day = (kwh: number | null, partial = false) => ({ start: '2026-01-01T00:00:00Z', kwh, partial, from: null });
    expect(totalOfDays([day(1.5), day(2)])).toEqual({ kwh: 3.5, partial: false });
    expect(totalOfDays([day(null, true), day(2)])).toEqual({ kwh: 2, partial: true });
    expect(totalOfDays([day(null, true)])).toEqual({ kwh: null, partial: true });
  });
});
