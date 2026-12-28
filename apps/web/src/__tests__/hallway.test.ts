import { beforeEach, describe, expect, it } from 'vitest';
import { hallwayUrl, isHallwayView, sinceText, tileColumns } from '../features/hallway/model';
import { useLangStore } from '../i18n';

beforeEach(() => useLangStore.setState({ pref: 'nl' }));

describe('hallway screen', () => {
  it('opens at its own address only', () => {
    expect(isHallwayView('?view=hallway')).toBe(true);
    expect(isHallwayView('')).toBe(false);
    expect(isHallwayView('?view=other')).toBe(false);
  });

  it('gives an address that works on another device, also from inside Home Assistant', () => {
    expect(hallwayUrl('http://thuis.local:8099/?x=1', {})).toBe('http://thuis.local:8099/?view=hallway');
    expect(hallwayUrl('https://ha.local/api/hassio_ingress/abc/', { ingress: true })).toBe('http://ha.local:8099/?view=hallway');
  });

  it('says since when, with the date when that was not today', () => {
    const now = new Date(2026, 11, 28, 18, 0);
    expect(sinceText(new Date(2026, 11, 28, 14, 2).toISOString(), now)).toBe('sinds 14:02');
    expect(sinceText(new Date(2026, 11, 27, 9, 5).toISOString(), now)).toMatch(/^sinds 27 dec\.? 09:05$/);
    expect(sinceText(null, now)).toBeNull();
  });

  it('puts up to three people next to each other, more in two rows', () => {
    expect([0, 1, 2, 3, 4, 5, 6].map(tileColumns)).toEqual([1, 1, 2, 3, 2, 3, 3]);
  });
});
