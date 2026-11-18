import { describe, expect, it } from 'vitest';
import { ServiceError } from '../src/errors';
import { MediaLibrary } from '../src/media/library';
import type { BrowseNode, HomeProvider } from '../src/providers/types';

const node = (title: string, type: string, id: string, extra: Partial<BrowseNode> = {}): BrowseNode => ({
  title,
  media_content_type: type,
  media_content_id: id,
  can_play: false,
  can_expand: true,
  ...extra,
});

/** A Sonos media browser as Home Assistant answers it, keyed by content type. */
function provider(tree: Record<string, BrowseNode>) {
  const calls: Array<[string | undefined, string | undefined]> = [];
  const p = {
    async browseMedia(_entityId: string, type?: string, id?: string) {
      calls.push([type, id]);
      const result = tree[type ?? 'root'];
      if (!result) throw new Error(`not found: ${type}`);
      return result;
    },
  } as unknown as HomeProvider;
  return { p, calls };
}

const SONOS_ROOT = node('Sonos', 'root', '', {
  children: [node('Favorites', 'favorites', ''), node('My media', 'app', 'media-source://media_source'), node('Camera', 'app', 'media-source://camera')],
});

describe('MediaLibrary', () => {
  it('says Spotify isn’t linked when the Sonos root has no Spotify account', async () => {
    const library = new MediaLibrary(provider({ root: SONOS_ROOT }).p);
    expect(await library.page('media_player.living_room')).toEqual({ linked: false, title: 'Spotify', items: [] });
  });

  it('lists several accounts first, and skips everything outside Spotify', async () => {
    const root = node('Sonos', 'root', '', {
      children: [...SONOS_ROOT.children!, node('Alex', 'spotify://library', 'spotify://aaa'), node('Guest', 'spotify://library', 'spotify://bbb')],
    });
    const page = await new MediaLibrary(provider({ root }).p).page('media_player.living_room');
    expect(page.items.map((i) => i.title)).toEqual(['Alex', 'Guest']);
  });

  it('opens one account’s library with its own folder titles and only hands out what it listed', async () => {
    const { p } = provider({
      root: node('Sonos', 'root', '', { children: [...SONOS_ROOT.children!, node('Alex', 'spotify://library', 'spotify://aaa')] }),
      'spotify://library': node('Media Library', 'spotify://library', 'spotify://aaa/library', {
        children: [
          node('Playlists', 'spotify://current_user_playlists', 'spotify://aaa/current_user_playlists'),
          node('Liked songs', 'spotify://current_user_saved_tracks', 'spotify://aaa/current_user_saved_tracks'),
          node('Recently played', 'spotify://current_user_recently_played', 'spotify://aaa/current_user_recently_played'),
        ],
      }),
      'spotify://current_user_playlists': node('Playlists', 'spotify://current_user_playlists', 'spotify://aaa/current_user_playlists', {
        children: [
          node('Friday', 'spotify://playlist', 'spotify://aaa/spotify:playlist:1', { can_play: true, thumbnail: 'https://i.scdn.co/image/x' }),
        ],
      }),
    });
    const library = new MediaLibrary(p);
    const root = await library.page('media_player.living_room');
    expect(root.linked).toBe(true);
    expect(root.items.map((i) => i.title)).toEqual(['Playlists', 'Recently played', 'Liked songs']);
    expect(library.playableItem('spotify://aaa/spotify:playlist:1')).toBeUndefined();

    const playlists = await library.page('media_player.living_room', root.items[0]!.node);
    expect(playlists.title).toBe('Playlists');
    const [friday] = playlists.items;
    expect(friday).toMatchObject({ title: 'Friday', kind: 'playlist', canPlay: true, canOpen: true });
    // The thumbnail URL itself never reaches the app.
    expect(friday!.thumbnail).toMatch(/^\/api\/media\/thumbnail\?entity=media_player\.living_room&key=[\w-]+$/);
    expect(library.thumbnailSource(new URL(friday!.thumbnail!, 'http://x').searchParams.get('key')!)).toBe('https://i.scdn.co/image/x');
    expect(library.playableItem('spotify://aaa/spotify:playlist:1')).toEqual({ type: 'spotify://playlist', id: 'spotify://aaa/spotify:playlist:1' });

    await expect(library.page('media_player.living_room', { type: 'spotify://playlist', id: 'spotify://aaa/spotify:playlist:2' })).rejects.toMatchObject({ code: 'not_allowed' });
    await expect(library.page('media_player.living_room', { type: 'app', id: 'media-source://camera' })).rejects.toMatchObject({ code: 'not_allowed' });
  });

  it('says plainly when Home Assistant can’t open a list', async () => {
    const root = node('Sonos', 'root', '', { children: [node('Alex', 'spotify://library', 'spotify://aaa')] });
    const library = new MediaLibrary({
      async browseMedia(_entityId: string, type?: string) {
        if (type === undefined) return root;
        if (type === 'spotify://library') return node('Media Library', type, 'spotify://aaa/library', { children: [node('Jm', 'spotify://playlist', 'spotify://aaa/spotify:playlist:1', { can_play: true })] });
        // What Home Assistant answers when its Spotify client can't read a playlist.
        throw new ServiceError('ha_error', 'Unknown error', 'unknown_error');
      },
    } as unknown as HomeProvider);
    const [jm] = (await library.page('media_player.living_room')).items;
    await expect(library.page('media_player.living_room', jm!.node)).rejects.toMatchObject({ code: 'ha_error', message: "Spotify won't show what's in here right now" });
  });

  it('gives an album’s tracks the album’s artwork, as they come without their own', async () => {
    const album = node('eternal sunshine', 'spotify://album', 'spotify://aaa/spotify:album:1', { can_play: true, thumbnail: 'https://i.scdn.co/image/album' });
    const { p } = provider({
      root: node('Sonos', 'root', '', { children: [node('Alex', 'spotify://library', 'spotify://aaa')] }),
      'spotify://library': node('Media Library', 'spotify://library', 'spotify://aaa/library', { children: [album] }),
      'spotify://album': {
        ...album,
        children: [node('bye', 'spotify://track', 'spotify://aaa/spotify:track:1', { can_play: true, can_expand: false, thumbnail: null })],
      },
    });
    const library = new MediaLibrary(p);
    const [opened] = (await library.page('media_player.living_room')).items;
    const [bye] = (await library.page('media_player.living_room', opened!.node)).items;
    expect(library.thumbnailSource(new URL(bye!.thumbnail!, 'http://x').searchParams.get('key')!)).toBe('https://i.scdn.co/image/album');
  });

  it('searches Spotify and hands out what it found as the media browser’s own ids', async () => {
    const { p } = provider({
      root: node('Sonos', 'root', '', { children: [node('Alex', 'spotify://library', 'spotify://AAA')] }),
      'spotify://library': node('Media Library', 'spotify://library', 'spotify://aaa/library', { children: [] }),
      'spotify://album': node('Think Later', 'spotify://album', 'spotify://AAA/spotify:album:2', { children: [] }),
    });
    const searcher = {
      async search() {
        return [
          { type: 'track' as const, uri: 'spotify:track:1', name: 'Greedy', by: 'Tate McRae', image: 'https://i.scdn.co/image/t' },
          { type: 'album' as const, uri: 'spotify:album:2', name: 'Think Later', by: 'Tate McRae' },
        ];
      },
    };
    const library = new MediaLibrary(p, searcher);
    expect((await library.page('media_player.living_room')).canSearch).toBe(true);
    const page = await library.search('media_player.living_room', 'tate');
    expect(page.items).toMatchObject([
      { title: 'Greedy', subtitle: 'Tate McRae', kind: 'track', canPlay: true, canOpen: false, node: { type: 'spotify://track', id: 'spotify://AAA/spotify:track:1' } },
      { title: 'Think Later', kind: 'album', canPlay: true, canOpen: true },
    ]);
    expect(library.playableItem('spotify://AAA/spotify:track:1')).toEqual({ type: 'spotify://track', id: 'spotify://AAA/spotify:track:1' });
    expect((await library.page('media_player.living_room', page.items[1]!.node)).title).toBe('Think Later');
  });

  it('can’t search without Thuis’ own Spotify key', async () => {
    const library = new MediaLibrary(provider({ root: SONOS_ROOT }).p);
    await expect(library.search('media_player.living_room', 'tate')).rejects.toMatchObject({ code: 'unsupported' });
  });
});
