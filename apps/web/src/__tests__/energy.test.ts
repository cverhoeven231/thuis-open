import type { EnergyReport } from '@thuis/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { formatKwh, formatMoney, formatVolume, netCosts, usageOf } from '../features/energy/model';
import { useLangStore } from '../i18n';

const report = (flows: EnergyReport['flows'], costs: EnergyReport['costs'] = {}): EnergyReport => ({
  configured: true, step: 'hour', edges: [0, 3600, 7200], flows, costs, gasUnit: 'm³', currency: 'EUR', devices: [],
});

describe('energy overview', () => {
  beforeEach(() => useLangStore.setState({ pref: 'nl' }));

  it('works out usage from the grid, the sun and the battery', () => {
    const u = usageOf(report({ gridIn: [1, 0], gridOut: [0, 2], solar: [0.5, 5], batteryIn: [0, 1], batteryOut: [0.25, null] }))!;
    expect(u).toEqual({ solar: [0.5, 2], battery: [0.25, 0], grid: [1, 0], total: 3.75 });
  });

  it('follows a meter for the whole home, and says nothing without a meter', () => {
    expect(usageOf(report({ home: [1, 2], solar: [0.5, 5] }))).toMatchObject({ solar: [0.5, 2], grid: [0.5, 0], total: 3 });
    expect(usageOf(report({ solar: [1, 2] }))).toBeNull();
  });

  it('subtracts what sending back brings in', () => {
    expect(netCosts(report({}, { gridIn: 2, gas: 1, gridOut: 0.5 }))).toBe(2.5);
    expect(netCosts(report({}))).toBeNull();
    expect(formatMoney(12.5, 'EUR').replace(/\s/g, ' ')).toBe('€ 12,50');
    expect(formatVolume(0.12, true)).toBe('120 L');
    expect([formatKwh(0.04), formatKwh(12.34), formatKwh(null)]).toEqual(['0,04 kWh', '12,3 kWh', '–']);
    expect(formatVolume(3.4)).toBe('3,40 m³');
  });
});
