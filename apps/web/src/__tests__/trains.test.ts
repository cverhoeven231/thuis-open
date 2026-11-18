import type { HassEntity, MappedEntity } from '@thuis/shared';
import { beforeEach, describe, expect, it } from 'vitest';
import { useLangStore } from '../i18n';
import { commonOrigin, minutesLate, showTrain, trainView } from '../features/trains/model';

const mapped = (over: Partial<MappedEntity> = {}): MappedEntity => ({ entityId: 'sensor.dordrecht_rotterdam_centraal_vertrek', role: 'train', room: null, ...over });

const departure = (attributes: Record<string, unknown>, state = '2026-10-12T06:16:00+00:00'): HassEntity =>
  ({
    entity_id: 'sensor.dordrecht_rotterdam_centraal_vertrek',
    state,
    attributes: {
      friendly_name: 'Dordrecht – Rotterdam Centraal Vertrek',
      device_class: 'timestamp',
      departure_time_planned: '08:12',
      departure_time_actual: '08:12',
      departure_delay: false,
      departure_platform_planned: '3',
      departure_platform_actual: '3',
      arrival_time_planned: '08:28',
      arrival_time_actual: '08:28',
      next: '08:27',
      status: 'normal',
      transfers: 0,
      route: ['Dordrecht', 'Rotterdam Centraal'],
      ...attributes,
    },
    last_changed: '2026-10-12T06:00:00+00:00',
    last_updated: '2026-10-12T06:05:00+00:00',
    context: { id: 'x' },
  }) as unknown as HassEntity;

describe('trains', () => {
  beforeEach(() => useLangStore.setState({ pref: 'nl' }));

  it('counts minutes late, also across midnight', () => {
    expect(minutesLate('08:12', '08:16')).toBe(4);
    expect(minutesLate('23:58', '00:03')).toBe(5);
    expect(minutesLate('08:12', null)).toBe(0);
  });

  it('reads an on-time train', () => {
    const t = trainView(mapped(), departure({}));
    expect(t).toMatchObject({
      name: 'Dordrecht → Rotterdam Centraal',
      from: 'Dordrecht',
      to: 'Rotterdam Centraal',
      found: true,
      departure: '08:12',
      plannedDeparture: null,
      tone: 'ok',
      statusLabel: 'Op tijd',
      platform: '3',
      plannedPlatform: null,
      arrival: '08:28',
      next: '08:27',
    });
  });

  it('shows a late train with its planned time, and a changed platform', () => {
    const t = trainView(
      mapped(),
      departure({ departure_time_actual: '08:16', departure_delay: true, departure_platform_actual: '5', arrival_time_actual: '08:33' }),
    );
    expect(t).toMatchObject({ departure: '08:16', plannedDeparture: '08:12', delayMinutes: 4, tone: 'late', statusLabel: '+4 min' });
    expect(t).toMatchObject({ platform: '5', plannedPlatform: '3', arrivalDelayMinutes: 5 });
  });

  it('says a cancelled train does not run, and names other NS statuses', () => {
    expect(trainView(mapped(), departure({ status: 'cancelled' }))).toMatchObject({ cancelled: true, tone: 'cancelled', statusLabel: 'Rijdt niet' });
    expect(trainView(mapped(), departure({ status: 'alternative_transport' }))).toMatchObject({ tone: 'notice', statusLabel: 'Vervangend vervoer' });
    expect(trainView(mapped(), departure({ status: 'something_new' }))).toMatchObject({ tone: 'notice', statusLabel: 'Something new' });
    useLangStore.setState({ pref: 'en' });
    expect(trainView(mapped(), departure({ status: 'cancelled' })).statusLabel).toBe('Cancelled');
    expect(trainView(mapped(), departure({ status: 'maintenance' })).statusLabel).toBe('Engineering works');
    expect(trainView(mapped(), departure({})).statusLabel).toBe('On time');
  });

  it('does not make anything up when Home Assistant has no trip', () => {
    const none = trainView(mapped(), departure({ departure_time_planned: undefined, departure_time_actual: undefined }, 'unknown'));
    expect(none).toMatchObject({ found: false, departure: null, platform: null, next: null, tone: 'none', statusLabel: 'Geen trein gevonden' });
    expect(trainView(mapped(), undefined)).toMatchObject({ found: false, name: 'sensor.dordrecht_rotterdam_centraal_vertrek' });
    expect(trainView(mapped(), departure({}, 'unavailable')).statusLabel).toBe('Niet beschikbaar');
  });

  it('uses an own label, and the shared departure station once', () => {
    expect(trainView(mapped({ label: 'Naar werk' }), departure({})).name).toBe('Naar werk');
    const a = trainView(mapped(), departure({}));
    const b = trainView(mapped({ entityId: 'sensor.b' }), departure({ route: ['Dordrecht', 'Breda'] }));
    const c = trainView(mapped({ entityId: 'sensor.c' }), departure({ route: ['Rotterdam Centraal', 'Dordrecht'] }));
    expect(commonOrigin([a, b])).toBe('Dordrecht');
    expect(commonOrigin([a, c])).toBeNull();
  });
});

describe('trains on fixed days', () => {
  // Sunday 11 October 2026; the Monday 06:12 train leaves at 04:12 UTC on the 12th.
  const monday = departure({ departure_time_planned: '06:12', departure_time_actual: '06:12' }, '2026-10-12T04:12:00Z');
  const view = trainView(mapped(), monday);
  const at = (iso: string) => new Date(iso);

  it('shows a Monday/Thursday train only from the evening before until it leaves', () => {
    expect(showTrain(view, undefined, at('2026-10-11T08:00:00Z'))).toBe(true); // no days: always
    expect(showTrain(view, [1, 4], at('2026-10-11T08:00:00Z'))).toBe(false); // Sunday morning: too early
    expect(showTrain(view, [1, 4], at('2026-10-11T18:00:00Z'))).toBe(true); // Sunday evening
    expect(showTrain(view, [2, 3, 5], at('2026-10-11T18:00:00Z'))).toBe(false); // not a travel day
  });

  it('on a travel day without a trip, still says so', () => {
    const none = trainView(mapped(), departure({ departure_time_planned: undefined, departure_time_actual: undefined }, 'unknown'));
    expect(showTrain(none, [1, 4], at('2026-10-12T05:00:00Z'))).toBe(true); // Monday
    expect(showTrain(none, [1, 4], at('2026-10-13T05:00:00Z'))).toBe(false); // Tuesday
  });
});
