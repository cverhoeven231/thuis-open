/**
 * Searching Spotify, which Home Assistant's Spotify integration can't do: Thuis
 * asks Spotify's Web API itself, with its own app key (client credentials, so
 * no account is involved and only public music is found). What it finds is
 * played through the Sonos like the rest of the library (see library.ts).
 */
import { ServiceError } from '../errors';

export interface SpotifyCredentials {
  clientId: string;
  clientSecret: string;
}

export interface SpotifyHit {
  type: 'track' | 'album' | 'playlist';
  /** e.g. spotify:track:4uLU6hMCjMI75M1A2tKUQC */
  uri: string;
  name: string;
  /** The artists, or a playlist's owner. */
  by: string;
  image?: string;
}

export interface SpotifySearch {
  search(query: string): Promise<SpotifyHit[]>;
}

const TOKEN_URL = 'https://accounts.spotify.com/api/token';
const SEARCH_URL = 'https://api.spotify.com/v1/search';
const TIMEOUT_MS = 8_000;
/** Spotify's maximum per type for apps in development mode. */
const LIMIT = 10;
/** Shown per type; tracks first, as those are what's searched for most. */
const SHOWN = { track: 10, album: 5, playlist: 5 } as const;
/** Spotify URIs as they are passed on to Home Assistant. */
const URI_PATTERN = /^spotify:(track|album|playlist):[A-Za-z0-9]+$/;

interface Image {
  url?: unknown;
  width?: unknown;
}
interface Named {
  name?: unknown;
}
interface Item {
  uri?: unknown;
  name?: unknown;
  artists?: Named[];
  owner?: { display_name?: unknown };
  images?: Image[];
  album?: { images?: Image[] };
}
interface SearchResponse {
  tracks?: { items?: (Item | null)[] };
  albums?: { items?: (Item | null)[] };
  playlists?: { items?: (Item | null)[] };
}

/** The smallest picture that still looks sharp in a row, or else the first one. */
function pickImage(images: Image[] | undefined): string | undefined {
  const usable = (images ?? []).filter((i): i is { url: string; width?: unknown } => typeof i?.url === 'string' && i.url.startsWith('https://'));
  const sharp = usable.filter((i) => typeof i.width === 'number' && i.width >= 200).sort((a, b) => (a.width as number) - (b.width as number));
  return (sharp[0] ?? usable[0])?.url;
}

function hits(type: SpotifyHit['type'], items: (Item | null)[] | undefined): SpotifyHit[] {
  const result: SpotifyHit[] = [];
  const seen = new Set<string>();
  for (const item of items ?? []) {
    // Spotify lists removed playlists as null.
    if (!item || typeof item.uri !== 'string' || !URI_PATTERN.test(item.uri) || typeof item.name !== 'string') continue;
    const by =
      type === 'playlist'
        ? typeof item.owner?.display_name === 'string'
          ? item.owner.display_name
          : ''
        : (item.artists ?? []).flatMap((a) => (typeof a?.name === 'string' ? [a.name] : [])).join(', ');
    // A song is often found as single and on the album; it's listed once (the first is Spotify's best match).
    const key = `${item.name.toLowerCase()}\n${by.toLowerCase()}`;
    if (type !== 'playlist' && seen.has(key)) continue;
    seen.add(key);
    const image = pickImage(type === 'track' ? item.album?.images : item.images);
    result.push({ type, uri: item.uri, name: item.name, by, ...(image ? { image } : {}) });
    if (result.length === SHOWN[type]) break;
  }
  return result;
}

export class SpotifyWebSearch implements SpotifySearch {
  private token: { value: string; expires: number } | null = null;

  constructor(
    private readonly credentials: SpotifyCredentials,
    private readonly fetchFn: typeof fetch = fetch,
  ) {}

  async search(query: string): Promise<SpotifyHit[]> {
    const url = `${SEARCH_URL}?${new URLSearchParams({ q: query, type: 'track,album,playlist', limit: String(LIMIT), market: 'NL' })}`;
    let response = await this.get(url);
    // A token Spotify no longer accepts: fetch a fresh one once.
    if (response.status === 401) {
      this.token = null;
      response = await this.get(url);
    }
    if (response.status === 429) throw new ServiceError('rate_limited', 'Spotify search is busy (too many searches); try again shortly');
    if (!response.ok) throw new ServiceError('unavailable', `Spotify search failed (HTTP ${response.status})`);
    const body = (await response.json()) as SearchResponse;
    return [...hits('track', body.tracks?.items), ...hits('album', body.albums?.items), ...hits('playlist', body.playlists?.items)];
  }

  private async get(url: string): Promise<Response> {
    const token = await this.accessToken();
    return this.request(url, { headers: { authorization: `Bearer ${token}` } });
  }

  private async accessToken(): Promise<string> {
    if (this.token && Date.now() < this.token.expires) return this.token.value;
    const { clientId, clientSecret } = this.credentials;
    const response = await this.request(TOKEN_URL, {
      method: 'POST',
      headers: {
        authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}`,
        'content-type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    if (response.status === 400 || response.status === 401) {
      throw new ServiceError('unavailable', "Spotify doesn't accept Thuis's key; check the add-on's Spotify settings");
    }
    if (!response.ok) throw new ServiceError('unavailable', `Spotify is not reachable right now (HTTP ${response.status})`);
    const body = (await response.json()) as { access_token?: unknown; expires_in?: unknown };
    if (typeof body.access_token !== 'string') throw new ServiceError('unavailable', 'Spotify gave no access');
    const lifetime = typeof body.expires_in === 'number' ? body.expires_in : 3600;
    // Renewed a minute early, so a search never starts with a token about to expire.
    this.token = { value: body.access_token, expires: Date.now() + Math.max(lifetime - 60, 30) * 1000 };
    return this.token.value;
  }

  private async request(url: string, init: RequestInit): Promise<Response> {
    try {
      return await this.fetchFn(url, { ...init, signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      throw new ServiceError('unavailable', 'Spotify is not reachable right now');
    }
  }
}
