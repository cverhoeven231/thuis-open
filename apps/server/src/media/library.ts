/**
 * The music library: Spotify as Home Assistant's Spotify integration offers it
 * through a Sonos player's media browser (Sonos plays Spotify items as share
 * links, so the Spotify account must also be added in the Sonos app).
 *
 * Only Spotify's part of the media browser is reachable, and only folders and
 * items this server listed before can be opened or played: what it hands out
 * doubles as the allowlist, like the favorites cache.
 */
import type { LibraryItem, LibraryNode, LibraryPage } from '@thuis/shared';
import type { BrowseNode, HomeProvider } from '../providers/types';
import { ServiceError } from '../errors';
import { shortHash } from '../util/hash';
import type { SpotifySearch } from './spotifySearch';

const PREFIX = 'spotify://';
/** Bounds the allowlists; the oldest entries go first. */
const MAX_ENTRIES = 5000;

/** Home Assistant's library folders, with their titles, in the order they're shown. */
const FOLDERS: Record<string, string> = {
  current_user_playlists: 'Playlists',
  current_user_recently_played: 'Recently played',
  current_user_saved_tracks: 'Liked songs',
  current_user_saved_albums: 'Albums',
  current_user_followed_artists: 'Artists',
  current_user_saved_shows: 'Podcasts',
  current_user_top_tracks: 'Your top tracks',
  current_user_top_artists: 'Your top artists',
};
const FOLDER_ORDER = Object.keys(FOLDERS);

const KIND: Record<string, LibraryItem['kind']> = {
  playlist: 'playlist',
  album: 'album',
  artist: 'artist',
  track: 'track',
  show: 'podcast',
  episode: 'episode',
};

const key = (node: LibraryNode) => `${node.type}\n${node.id}`;
const isSpotify = (node: LibraryNode) => node.type.startsWith(PREFIX) && node.id.startsWith(PREFIX);
const thumbnailUrl = (entityId: string, thumbnailKey: string) => `/api/media/thumbnail?entity=${encodeURIComponent(entityId)}&key=${thumbnailKey}`;

/** spotify://<account>/spotify:track:… → spotify:track:… */
function spotifyUri(contentId: string): string | null {
  const uri = contentId.slice(contentId.indexOf('/', PREFIX.length) + 1);
  return uri.startsWith('spotify:') ? uri : null;
}

/** What Sonos plays a Spotify track with (x-sonos-spotify:spotify%3atrack%3a…?sid=…) → spotify:track:… */
function sonosSpotifyUri(contentId: string): string | null {
  const match = /^x-sonos-spotify:([^?]+)/.exec(contentId);
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return null;
  }
}

function remember<V>(map: Map<string, V>, k: string, value: V): void {
  map.delete(k);
  map.set(k, value);
  if (map.size > MAX_ENTRIES) map.delete(map.keys().next().value!);
}

export class MediaLibrary {
  /** Folders handed out → may be opened. */
  private readonly openable = new Map<string, true>();
  /** Items handed out → may be played (by content id, with the type HA gave). */
  private readonly playable = new Map<string, LibraryNode>();
  /** Thumbnail key → original URL (never sent to the app). */
  private readonly thumbnails = new Map<string, string>();
  /** A listed track's Spotify URI → its thumbnail key, for the queue (Sonos' queue has no artwork). */
  private readonly trackArt = new Map<string, string>();
  /** The linked account's content id prefix (spotify://<entry id>), learnt from the root. */
  private account: string | null = null;

  constructor(
    private readonly provider: HomeProvider,
    private readonly searcher: SpotifySearch | null = null,
  ) {}

  /**
   * Spotify's own search (see spotifySearch.ts). Hits are made into the content
   * ids Home Assistant's media browser uses, so they open and play the same way.
   */
  async search(entityId: string, query: string): Promise<LibraryPage> {
    if (!this.searcher) throw new ServiceError('unsupported', 'Spotify search is not set up');
    if (!this.account) await this.root(entityId);
    const account = this.account;
    if (!account) return { linked: false, title: 'Search', items: [] };
    const hits = await this.searcher.search(query);
    const nodes = hits.map((hit) => ({
      title: hit.name,
      media_content_type: `${PREFIX}${hit.type}`,
      media_content_id: `${account}/${hit.uri}`,
      can_play: true,
      can_expand: hit.type !== 'track',
      thumbnail: hit.image ?? null,
      subtitle: hit.by,
    }));
    return { linked: true, title: 'Search', items: this.items(entityId, nodes) };
  }

  async page(entityId: string, node?: LibraryNode): Promise<LibraryPage> {
    if (!node) return this.root(entityId);
    if (!isSpotify(node) || !this.openable.has(key(node))) throw new ServiceError('not_allowed', 'This folder is not available');
    const result = await this.browse(entityId, node);
    // An album's tracks come without artwork of their own: they get the album's.
    return { linked: true, title: this.titleOf(result), items: this.items(entityId, result.children ?? [], result.thumbnail) };
  }

  /**
   * Home Assistant's own errors from Spotify are English and say little
   * ("Unknown error"; its client can't read some answers of Spotify's newer
   * API, e.g. for a playlist's tracks), so the app gets a clearer one instead.
   */
  private async browse(entityId: string, node: LibraryNode): Promise<BrowseNode> {
    try {
      return await this.provider.browseMedia(entityId, node.type, node.id);
    } catch (error) {
      if (error instanceof ServiceError && error.code === 'ha_error') {
        throw new ServiceError('ha_error', "Spotify won't show what's in here right now", error.haCode);
      }
      throw error;
    }
  }

  /** The type to play an item with, if this server listed it as playable. */
  playableItem(contentId: string): LibraryNode | undefined {
    return this.playable.get(contentId);
  }

  thumbnailSource(thumbnailKey: string): string | undefined {
    return this.thumbnails.get(thumbnailKey);
  }

  /** Artwork for an item of a speaker's queue, by the content id Sonos plays it with, if this server listed that track. */
  queueArtwork(entityId: string, contentId: string): string | undefined {
    const uri = sonosSpotifyUri(contentId);
    const thumbnailKey = uri ? this.trackArt.get(uri) : undefined;
    return thumbnailKey ? thumbnailUrl(entityId, thumbnailKey) : undefined;
  }

  private async root(entityId: string): Promise<LibraryPage> {
    const root = await this.provider.browseMedia(entityId);
    const accounts = (root.children ?? []).filter((c) => c.media_content_type === `${PREFIX}library` && c.media_content_id.startsWith(PREFIX));
    this.account = accounts[0]?.media_content_id ?? null;
    const canSearch = this.searcher !== null;
    if (!accounts.length) return { linked: false, title: 'Spotify', items: [] };
    // Several linked accounts: let the app pick one first (search uses the first).
    if (accounts.length > 1) return { linked: true, canSearch, title: 'Spotify', items: this.items(entityId, accounts) };
    const library = await this.browse(entityId, { type: accounts[0]!.media_content_type, id: accounts[0]!.media_content_id });
    return { linked: true, canSearch, title: 'Spotify', items: this.items(entityId, library.children ?? []) };
  }

  private items(entityId: string, nodes: (BrowseNode & { subtitle?: string })[], parentThumbnail?: string | null): LibraryItem[] {
    const items: LibraryItem[] = [];
    for (const n of nodes) {
      const node = { type: n.media_content_type, id: n.media_content_id };
      if (!isSpotify(node)) continue;
      const type = node.type.slice(PREFIX.length);
      const folder = FOLDERS[type];
      const item: LibraryItem = {
        title: folder ?? n.title,
        kind: type === 'library' || folder ? 'folder' : (KIND[type] ?? 'other'),
        canPlay: n.can_play,
        canOpen: n.can_expand,
        node,
        ...(n.subtitle ? { subtitle: n.subtitle } : {}),
      };
      if (n.can_expand) remember(this.openable, key(node), true);
      if (n.can_play) remember(this.playable, node.id, node);
      const thumbnail = n.thumbnail || (item.kind === 'track' || item.kind === 'episode' ? parentThumbnail : null);
      // Folders get no artwork (HA has none for them, only the Spotify logo for accounts).
      if (thumbnail && item.kind !== 'folder') {
        // A key instead of the URL: HA thumbnail URLs may carry access tokens.
        const thumbnailKey = shortHash(thumbnail);
        remember(this.thumbnails, thumbnailKey, thumbnail);
        item.thumbnail = thumbnailUrl(entityId, thumbnailKey);
        const uri = item.kind === 'track' || item.kind === 'episode' ? spotifyUri(node.id) : null;
        if (uri) remember(this.trackArt, uri, thumbnailKey);
      }
      items.push(item);
    }
    const rank = (i: LibraryItem) => {
      const index = FOLDER_ORDER.indexOf(i.node.type.slice(PREFIX.length));
      return index === -1 ? FOLDER_ORDER.length : index;
    };
    // Only folders are reordered; playlists and tracks keep Spotify's order.
    return items.every((i) => i.kind === 'folder') ? items.sort((a, b) => rank(a) - rank(b)) : items;
  }

  private titleOf(result: BrowseNode): string {
    const type = result.media_content_type.slice(PREFIX.length);
    return FOLDERS[type] ?? result.title;
  }
}
