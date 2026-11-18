import { describe, expect, it } from 'vitest';
import { PLAY_TRACKS_MAX, type LibraryItem } from '@thuis/shared';
import { listFrom, speakerToggle } from '../features/music/actions';

describe('speakerToggle', () => {
  const group = ['media_player.living_room', 'media_player.kitchen'];

  it('adds speakers that aren’t in the group and takes members out', () => {
    expect(speakerToggle(group, 'media_player.office')).toBe('add');
    expect(speakerToggle(group, 'media_player.kitchen')).toBe('remove');
    // The coordinator may leave too; Sonos hands the music to the others.
    expect(speakerToggle(group, 'media_player.living_room')).toBe('remove');
  });

  it('keeps the last speaker: the music has to play somewhere', () => {
    expect(speakerToggle(['media_player.office'], 'media_player.office')).toBe('none');
  });
});

describe('listFrom', () => {
  const track = (id: string, extra: Partial<LibraryItem> = {}): LibraryItem => ({
    title: id,
    kind: 'track',
    canPlay: true,
    canOpen: false,
    node: { type: 'spotify://track', id: `spotify://a/spotify:track:${id}` },
    ...extra,
  });
  const ids = (list: string[]) => list.map((id) => id.split(':').at(-1));

  it('plays the whole list from the tapped track, with the ones before it at the end', () => {
    const list = ['a', 'b', 'c', 'd'].map((id) => track(id));
    expect(ids(listFrom(list))).toEqual(['a', 'b', 'c', 'd']);
    expect(ids(listFrom(list, list[2]))).toEqual(['c', 'd', 'a', 'b']);
  });

  it('keeps only tracks, each once (recently played repeats them)', () => {
    const list = [track('a'), track('b'), track('a'), track('p', { kind: 'playlist', canOpen: true }), track('x', { canPlay: false }), track('c')];
    expect(ids(listFrom(list, list[2]))).toEqual(['a', 'b', 'c']);
  });

  it('stays within what one command may queue, starting at the tapped track', () => {
    const list = Array.from({ length: 120 }, (_, i) => track(String(i)));
    const order = listFrom(list, list[110]);
    expect(order).toHaveLength(PLAY_TRACKS_MAX);
    expect(ids(order.slice(0, 3))).toEqual(['110', '111', '112']);
  });
});
