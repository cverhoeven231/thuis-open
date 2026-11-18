import { beforeEach, describe, expect, it } from 'vitest';
import { ALL_GROUPS, SEARCH_ENTRIES, searchSettings, visibleSettings } from '../features/settings/groups';
import { useLangStore } from '../i18n';

beforeEach(() => useLangStore.setState({ pref: 'nl' }));

describe('settings search', () => {
  it('finds settings by keyword, ignoring case and accents', () => {
    expect(searchSettings('DONKER').map((r) => r.id)).toEqual(['thema']);
    expect(searchSettings('scenes').map((r) => r.id)).toContain('standen');
    expect(searchSettings('roborock kamers').map((r) => r.id)).toEqual(['stofzuiger-kamers']);
  });

  it('searches in the language of the app', () => {
    useLangStore.setState({ pref: 'en' });
    expect(searchSettings('DARK').map((r) => r.id)).toEqual(['thema']);
    expect(searchSettings('language')[0]?.id).toBe('taal');
    expect(searchSettings('scenes').map((r) => r.id)).toContain('standen');
    expect(searchSettings('donker')).toEqual([]);
    useLangStore.setState({ pref: 'nl' });
    expect(searchSettings('taal')[0]?.id).toBe('taal');
  });

  it('ranks titles that start with the query first and returns nothing for an empty query', () => {
    expect(searchSettings('batterij')[0]?.id).toBe('batterijen');
    expect(searchSettings('   ')).toEqual([]);
  });

  it('only points at groups that exist', () => {
    const groups = new Set(ALL_GROUPS.map((g) => g.id));
    for (const entry of SEARCH_ENTRIES) expect(groups.has(entry.group)).toBe(true);
  });
});

describe('developer options', () => {
  it('stay hidden, also from search, until switched on', () => {
    const off = visibleSettings(false);
    expect(off.sections.flatMap((s) => s.groups).some((g) => g.id === 'ontwikkelaar')).toBe(false);
    expect(searchSettings('omgeving testen', off.entries)).toEqual([]);
    const on = visibleSettings(true);
    expect(on.sections.flatMap((s) => s.groups).some((g) => g.id === 'ontwikkelaar')).toBe(true);
    expect(searchSettings('omgeving testen', on.entries)[0]?.id).toBe('omgeving-testen');
  });
});

describe('remote and phone', () => {
  const groups = (v: ReturnType<typeof visibleSettings>) => v.sections.flatMap((s) => s.groups).map((g) => g.id);

  it('remotely shows only this device and information, never setting up the home', () => {
    const remote = visibleSettings(true, { remote: true });
    expect(groups(remote)).toEqual(['batterijen', 'afstand', 'weergave', 'beginscherm', 'over']);
    expect(searchSettings('apparaten koppelen', remote.entries)).toEqual([]);
    expect(searchSettings('backup', remote.entries)).toEqual([]);
    expect(searchSettings('tailscale', remote.entries)[0]?.id).toBe('afstand');
    // No section is left without groups.
    expect(remote.sections.every((s) => s.groups.length > 0)).toBe(true);
    expect(groups(visibleSettings(false))).toContain('apparaten');
  });

  it('leaves out the 3D settings on phones', () => {
    expect(searchSettings('3d kwaliteit', visibleSettings(false, { phone: true }).entries)).toEqual([]);
    expect(searchSettings('3d kwaliteit', visibleSettings(false).entries)[0]?.id).toBe('kwaliteit');
  });
});
