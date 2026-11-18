/**
 * Sonos favorites via media browsing, flattened to a playable list and cached
 * per player. The cache doubles as the allowlist for play_favorite commands
 * and for thumbnail proxying.
 */
import type { MediaFavorite } from '@thuis/shared';
import type { BrowseNode, HomeProvider } from '../providers/types';
import { shortHash } from '../util/hash';

const TTL_MS = 10 * 60_000;
/** Sonos groups favorites in folders (radio, playlists, …); bound the follow-up browses. */
const MAX_FOLDERS = 10;

interface Entry {
  favorites: MediaFavorite[];
  /** thumbnail key → original thumbnail URL/path (never sent to the client) */
  thumbnails: Map<string, string>;
  at: number;
}

export class FavoritesCache {
  private readonly entries = new Map<string, Entry>();
  private readonly inflight = new Map<string, Promise<Entry>>();

  constructor(
    private readonly provider: HomeProvider,
    private readonly ttlMs = TTL_MS,
  ) {}

  async get(entityId: string): Promise<MediaFavorite[]> {
    return (await this.entry(entityId)).favorites;
  }

  /** Original thumbnail location for a key handed out in MediaFavorite.thumbnail. */
  thumbnailSource(entityId: string, key: string): string | undefined {
    return this.entries.get(entityId)?.thumbnails.get(key);
  }

  clear(): void {
    this.entries.clear();
  }

  private entry(entityId: string): Promise<Entry> {
    const cached = this.entries.get(entityId);
    if (cached && Date.now() - cached.at < this.ttlMs) return Promise.resolve(cached);
    let pending = this.inflight.get(entityId);
    if (!pending) {
      pending = this.load(entityId).finally(() => this.inflight.delete(entityId));
      this.inflight.set(entityId, pending);
    }
    return pending;
  }

  private async load(entityId: string): Promise<Entry> {
    const root = await this.provider.browseMedia(entityId, 'favorites', '');
    const playable: BrowseNode[] = [];
    let folders = 0;
    for (const child of root.children ?? []) {
      if (child.can_play) {
        playable.push(child);
      } else if (child.can_expand && folders < MAX_FOLDERS) {
        folders += 1;
        const folder = await this.provider.browseMedia(entityId, child.media_content_type, child.media_content_id);
        playable.push(...(folder.children ?? []).filter((c) => c.can_play));
      }
    }

    const thumbnails = new Map<string, string>();
    const seen = new Set<string>();
    const favorites: MediaFavorite[] = [];
    for (const node of playable) {
      if (seen.has(node.media_content_id)) continue;
      seen.add(node.media_content_id);
      const favorite: MediaFavorite = {
        title: node.title,
        media_content_id: node.media_content_id,
        media_content_type: node.media_content_type,
      };
      if (node.thumbnail) {
        // A key instead of the URL itself: HA thumbnail URLs may carry access tokens.
        const key = shortHash(node.thumbnail);
        thumbnails.set(key, node.thumbnail);
        favorite.thumbnail = `/api/media/thumbnail?entity=${encodeURIComponent(entityId)}&key=${key}`;
      }
      favorites.push(favorite);
    }

    const entry: Entry = { favorites, thumbnails, at: Date.now() };
    this.entries.set(entityId, entry);
    return entry;
  }
}
