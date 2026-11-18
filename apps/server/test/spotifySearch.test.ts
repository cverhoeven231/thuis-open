import { describe, expect, it } from 'vitest';
import { SpotifyWebSearch } from '../src/media/spotifySearch';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const img = (width: number) => ({ url: `https://i.scdn.co/image/${width}`, width, height: width });

const SEARCH = {
  tracks: {
    items: [
      { uri: 'spotify:track:1', name: 'Greedy', artists: [{ name: 'Tate McRae' }], album: { images: [img(640), img(300), img(64)] } },
      { uri: 'not-a-uri', name: 'Kapot' },
      // The same song as a single: listed once.
      { uri: 'spotify:track:9', name: 'greedy', artists: [{ name: 'Tate McRae' }], album: { images: [img(300)] } },
    ],
  },
  albums: { items: [{ uri: 'spotify:album:2', name: 'Think Later', artists: [{ name: 'Tate McRae' }], images: [img(640)] }] },
  // Spotify lists removed playlists as null.
  playlists: { items: [null, { uri: 'spotify:playlist:3', name: 'This Is Tate McRae', owner: { display_name: 'Spotify' }, images: [{ url: 'https://mosaic.scdn.co/x', width: null }] }] },
};

function spotify(answers: Response[]) {
  const calls: Array<{ url: string; init?: RequestInit }> = [];
  const fetchFn = (async (url: string, init?: RequestInit) => {
    calls.push({ url, init });
    const next = answers.shift();
    if (!next) throw new Error('no more answers');
    return next;
  }) as unknown as typeof fetch;
  return { search: new SpotifyWebSearch({ clientId: 'id', clientSecret: 'secret' }, fetchFn), calls };
}

describe('SpotifyWebSearch', () => {
  it('gets a token with the app key, then lists tracks, albums and playlists', async () => {
    const { search, calls } = spotify([json({ access_token: 'tok', expires_in: 3600 }), json(SEARCH), json(SEARCH)]);
    expect(await search.search('tate')).toEqual([
      { type: 'track', uri: 'spotify:track:1', name: 'Greedy', by: 'Tate McRae', image: 'https://i.scdn.co/image/300' },
      { type: 'album', uri: 'spotify:album:2', name: 'Think Later', by: 'Tate McRae', image: 'https://i.scdn.co/image/640' },
      { type: 'playlist', uri: 'spotify:playlist:3', name: 'This Is Tate McRae', by: 'Spotify', image: 'https://mosaic.scdn.co/x' },
    ]);
    expect(calls[0]!.url).toBe('https://accounts.spotify.com/api/token');
    expect((calls[0]!.init!.headers as Record<string, string>).authorization).toBe(`Basic ${Buffer.from('id:secret').toString('base64')}`);
    const url = new URL(calls[1]!.url);
    expect(url.searchParams.get('q')).toBe('tate');
    expect(url.searchParams.get('type')).toBe('track,album,playlist');
    expect((calls[1]!.init!.headers as Record<string, string>).authorization).toBe('Bearer tok');
    // The token is kept for the next search.
    await search.search('greedy');
    expect(calls.map((c) => new URL(c.url).hostname)).toEqual(['accounts.spotify.com', 'api.spotify.com', 'api.spotify.com']);
  });

  it('fetches a fresh token once when Spotify no longer takes the old one', async () => {
    const { search, calls } = spotify([json({ access_token: 'old', expires_in: 3600 }), json({}, 401), json({ access_token: 'new', expires_in: 3600 }), json(SEARCH)]);
    expect(await search.search('tate')).toHaveLength(3);
    expect((calls[3]!.init!.headers as Record<string, string>).authorization).toBe('Bearer new');
  });

  it('explains a refused key, too many searches and Spotify being away, in Dutch', async () => {
    await expect(spotify([json({ error: 'invalid_client' }, 400)]).search.search('x')).rejects.toMatchObject({ code: 'unavailable', message: expect.stringContaining('key') });
    await expect(spotify([json({ access_token: 't' }), json({}, 429)]).search.search('x')).rejects.toMatchObject({ code: 'rate_limited' });
    await expect(spotify([]).search.search('x')).rejects.toMatchObject({ code: 'unavailable', message: 'Spotify is not reachable right now' });
  });
});
