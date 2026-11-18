/**
 * Sonos speakers with groups, queues and favorites (fictional music only).
 * Like real Sonos, transport commands act on the group coordinator and group
 * members mirror its playback; volume and mute stay per speaker.
 */
import { randomBytes } from 'node:crypto';
import { MediaFeature } from '@thuis/shared';
import { ServiceError } from '../../errors';
import type { SpotifyHit, SpotifySearch } from '../../media/spotifySearch';
import type { BrowseNode } from '../types';
import type { DemoWorld } from './world';

interface Track {
  title: string;
  artist: string;
  album: string;
  /** Seconds. */
  duration: number;
}

interface Favorite {
  id: string;
  title: string;
  kind: 'playlist' | 'radio';
  tracks: Track[];
}

type Repeat = 'off' | 'all' | 'one';

interface QueueEntry {
  track: Track;
  /** What Sonos plays it with (x-sonos-spotify:… for Spotify), as sonos.get_queue reports it. */
  uri: string;
}

interface Playback {
  /** The group's queue, as Sonos keeps it. */
  queue: QueueEntry[];
  /** Place in the queue, from 0. */
  queueIndex: number;
  /** A station playing instead of the queue, at a title of its programme. */
  radio: { id: string; index: number } | null;
  /** 'TV' / 'Line-in' instead of the queue */
  source: string | null;
  /** What was started as a whole (a favorite or a Spotify list), reported as media_playlist. */
  listTitle: string | null;
  state: 'playing' | 'paused' | 'idle';
  /** Seconds at positionUpdatedAt. */
  position: number;
  positionUpdatedAt: number;
  shuffle: boolean;
  repeat: Repeat;
}

interface Speaker {
  entityId: string;
  name: string;
  sources: string[];
  available: boolean;
  volume: number;
  muted: boolean;
  coordinator: string;
  /** Only meaningful while this speaker is a coordinator. */
  playback: Playback;
  /** Stands in for HA's media_player access token (rewritten by the relay). */
  token: string;
}

const t = (title: string, artist: string, album: string, duration: number): Track => ({ title, artist, album, duration });

/** The Sonos speakers, one per room that has one (the registry lists the same). */
export const DEMO_SPEAKERS = [
  { entityId: 'media_player.living_room', name: 'Living room', area: 'living_room', model: 'Beam', sources: ['TV', 'Line-in'], volume: 0.32 },
  { entityId: 'media_player.kitchen', name: 'Kitchen', area: 'kitchen', model: 'Era 100', sources: ['Line-in'], volume: 0.24 },
  { entityId: 'media_player.bedroom', name: 'Bedroom', area: 'bedroom', model: 'Era 100', sources: ['Line-in'], volume: 0.18 },
  { entityId: 'media_player.office', name: 'Office', area: 'office', model: 'Era 100', sources: ['Line-in'], volume: 0.3 },
  { entityId: 'media_player.bathroom', name: 'Bathroom', area: 'bathroom', model: 'Era 100', sources: ['Line-in'], volume: 0.2 },
] as const;

/** A Chromecast: a media player that isn't a Sonos, so discovery lists it without suggesting it. */
export const DEMO_TV = { entityId: 'media_player.bedroom_tv', name: 'Bedroom TV' } as const;

export const DEMO_FAVORITES: Favorite[] = [
  {
    id: 'FV:2/11',
    title: 'Sunday Morning',
    kind: 'playlist',
    tracks: [
      t('Coffee on the Porch', 'The Linden Orchestra', 'Sunday Morning', 214),
      t('Light Through the Curtains', 'Mira Holloway', 'Morning Light', 241),
      t('Newsprint', 'Canal Trio', 'Waterworks', 187),
      t('Morning Dew', 'Seabright', 'Coastlines', 263),
      t('Pancakes at Eleven', 'The Linden Orchestra', 'Sunday Morning', 198),
    ],
  },
  {
    id: 'FV:2/12',
    title: 'Home Radio',
    kind: 'radio',
    tracks: [
      t('Cycling Along the Dyke', 'The Millers', 'Home Radio', 205),
      t('Afternoon at Home', 'Home Radio', 'Home Radio', 240),
      t('City in July', 'Lotte Crane', 'Home Radio', 192),
    ],
  },
  {
    id: 'FV:2/13',
    title: 'Focus',
    kind: 'playlist',
    tracks: [
      t('Deep Work', 'Lowland Light', 'Quiet Hours', 312),
      t('Grid Pattern', 'Lowland Light', 'Quiet Hours', 287),
      t('Long Corridor', 'North Wall', 'Concrete & Gold Leaf', 344),
      t('Afternoon Sun on the Desk', 'Elsie Bonham', 'Study', 276),
    ],
  },
  {
    id: 'FV:2/14',
    title: 'Evening Jazz',
    kind: 'playlist',
    tracks: [
      t('Blue Hour', 'Silverberg Quartet', 'Past Midnight', 365),
      t('Rain on the Canal', 'Juno & the Low Tones', 'Night Tram', 298),
      t('Last Tram', 'Silverberg Quartet', 'Past Midnight', 331),
      t('Candlelight', 'Oakwood Trio', 'Woodfire', 284),
    ],
  },
];

/** A pretend Spotify account, browsed and played the way Home Assistant does it through Sonos. */
const SPOTIFY_ACCOUNT = 'spotify://demo01';
/** The account's display name, as Home Assistant shows a linked Spotify account. */
const SPOTIFY_ACCOUNT_NAME = 'Family';
export const DEMO_SPOTIFY: Favorite[] = [
  {
    id: 'spotify:playlist:demo-summer-evening',
    title: 'Summer Evening in the Garden',
    kind: 'playlist',
    tracks: [
      t('Long Shadows', 'Seabright', 'Coastlines', 232),
      t('Rosé and Static', 'Mira Holloway', 'Morning Light', 205),
      t('Swallows over the Square', 'The Millers', 'Village Street', 247),
      t('Warm Stones', 'Lotte Crane', 'Heatwave', 219),
    ],
  },
  {
    id: 'spotify:playlist:demo-cooking',
    title: 'Cooking with the Radio On',
    kind: 'playlist',
    tracks: [
      t('Chopping Onions', 'Canal Trio', 'Waterworks', 176),
      t('Pan on the Stove', 'The Linden Orchestra', 'Sunday Morning', 201),
      t('Tasting', 'Juno & the Low Tones', 'Night Tram', 233),
    ],
  },
  {
    id: 'spotify:playlist:demo-party',
    title: 'House Party',
    kind: 'playlist',
    tracks: [
      t('All the Lights On', 'Lowland Light', 'Neon Fields', 198),
      t("The Neighbours Don't Mind", 'North Wall', 'Concrete & Gold Leaf', 212),
      t('One More', 'Lotte Crane', 'Heatwave', 187),
      t('Home at Three', 'The Millers', 'Village Street', 240),
    ],
  },
  {
    id: 'spotify:album:demo-coastlines',
    title: 'Coastlines',
    kind: 'playlist',
    tracks: [
      t('Morning Dew', 'Seabright', 'Coastlines', 263),
      t('Long Shadows', 'Seabright', 'Coastlines', 232),
      t('Tideline', 'Seabright', 'Coastlines', 251),
    ],
  },
];
const SPOTIFY_ALBUMS = new Set(['spotify:album:demo-coastlines']);
/** Recently played: tracks that point back into a list above. */
const SPOTIFY_RECENT: Array<[listId: string, trackIndex: number]> = [
  ['spotify:playlist:demo-cooking', 1],
  ['spotify:playlist:demo-summer-evening', 0],
  ['spotify:album:demo-coastlines', 2],
];
/** Top tracks, likewise. */
const SPOTIFY_TOP: Array<[listId: string, trackIndex: number]> = [
  ['spotify:playlist:demo-party', 2],
  ['spotify:playlist:demo-summer-evening', 0],
  ['spotify:playlist:demo-cooking', 1],
  ['spotify:playlist:demo-party', 0],
  ['spotify:playlist:demo-summer-evening', 3],
  ['spotify:album:demo-coastlines', 2],
  ['spotify:playlist:demo-cooking', 2],
  ['spotify:playlist:demo-party', 3],
];

/** Spotify's search over the pretend account: titles and artists that contain the words. */
export const demoSpotifySearch: SpotifySearch = {
  async search(query) {
    const words = slug(query).split('-').filter(Boolean);
    const matches = (...texts: string[]) => words.every((w) => texts.some((t) => slug(t).includes(w)));
    const tracks: SpotifyHit[] = DEMO_SPOTIFY.flatMap((f) =>
      f.tracks.flatMap((track, i) =>
        matches(track.title, track.artist)
          ? [{ type: 'track' as const, uri: `spotify:track:${f.id}:${i}`, name: track.title, by: track.artist, image: favoriteThumbnail({ title: track.album }) }]
          : [],
      ),
    );
    // A track can be on several lists; it's found once.
    const unique = tracks.filter((t, i) => tracks.findIndex((o) => o.name === t.name && o.by === t.by) === i);
    const lists: SpotifyHit[] = DEMO_SPOTIFY.filter((f) => matches(f.title, ...f.tracks.map((t) => t.artist))).map((f) => ({
      type: SPOTIFY_ALBUMS.has(f.id) ? 'album' : 'playlist',
      uri: f.id,
      name: f.title,
      by: SPOTIFY_ALBUMS.has(f.id) ? f.tracks[0]!.artist : SPOTIFY_ACCOUNT_NAME,
      image: favoriteThumbnail(f),
    }));
    return [...unique, ...lists.filter((l) => l.type === 'album'), ...lists.filter((l) => l.type === 'playlist')];
  },
};

/** spotify://demo01/spotify:track:<list>:<index> → [list, index] */
function spotifyTrack(uri: string): [Favorite, number] | null {
  const match = /^spotify:track:(.+):(\d+)$/.exec(uri);
  const list = match && DEMO_SPOTIFY.find((f) => f.id === match[1]);
  return list && list.tracks[Number(match[2])] ? [list, Number(match[2])] : null;
}

/** A list's tracks as queue entries, with content ids like the ones Sonos reports. */
function entries(list: Favorite, from = 0, to = list.tracks.length): QueueEntry[] {
  const spotify = DEMO_SPOTIFY.includes(list);
  return list.tracks.slice(from, to).map((track, i) => ({
    track,
    uri: spotify
      ? `x-sonos-spotify:${encodeURIComponent(`spotify:track:${list.id}:${from + i}`)}?sid=9&flags=8232&sn=2`
      : `x-file-cifs://demo/${slug(list.title)}/${from + i + 1}.flac`,
  }));
}

/** What play_media can start: a station, or tracks for the queue (`list`: a whole list, named after it). */
type Playable = { radio: Favorite } | { tracks: QueueEntry[]; list: string | null };

export type Enqueue = 'replace' | 'add' | 'next' | 'play';

const FOLDERS = {
  playlist: { id: 'object.container.playlistContainer', title: 'Playlists', mediaClass: 'playlist' },
  radio: { id: 'object.item.audioItem.audioBroadcast', title: 'Radio', mediaClass: 'genre' },
} as const;

const SONOS_FEATURES =
  MediaFeature.PAUSE |
  MediaFeature.SEEK |
  MediaFeature.VOLUME_SET |
  MediaFeature.VOLUME_MUTE |
  MediaFeature.PREVIOUS_TRACK |
  MediaFeature.NEXT_TRACK |
  MediaFeature.PLAY_MEDIA |
  MediaFeature.SELECT_SOURCE |
  MediaFeature.STOP |
  MediaFeature.CLEAR_PLAYLIST |
  MediaFeature.PLAY |
  MediaFeature.SHUFFLE_SET |
  MediaFeature.BROWSE_MEDIA |
  MediaFeature.REPEAT_SET |
  MediaFeature.GROUPING |
  MediaFeature.MEDIA_ENQUEUE;

const CAST_FEATURES =
  MediaFeature.PAUSE |
  MediaFeature.VOLUME_SET |
  MediaFeature.VOLUME_MUTE |
  MediaFeature.TURN_ON |
  MediaFeature.TURN_OFF |
  MediaFeature.PLAY_MEDIA |
  MediaFeature.STOP |
  MediaFeature.PLAY |
  MediaFeature.BROWSE_MEDIA;

/** Radio tracks have a nominal airtime but no reported length or position. */
const isRadio = (favorite: Favorite | undefined) => favorite?.kind === 'radio';

export function slug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
}

export function favoriteThumbnail(favorite: { title: string }): string {
  return `/demo/artwork/${slug(favorite.title)}`;
}

export class DemoMedia {
  private readonly speakers = new Map<string, Speaker>();

  constructor(private readonly world: DemoWorld) {
    const now = world.now();
    const idle = (): Playback => ({
      queue: [],
      queueIndex: 0,
      radio: null,
      source: null,
      listTitle: null,
      state: 'idle',
      position: 0,
      positionUpdatedAt: now,
      shuffle: false,
      repeat: 'off',
    });
    const started = (id: string): Pick<Playback, 'queue' | 'listTitle'> => {
      const favorite = DEMO_FAVORITES.find((f) => f.id === id)!;
      return { queue: entries(favorite), listTitle: favorite.title };
    };
    const add = ({ entityId, name, sources, volume }: (typeof DEMO_SPEAKERS)[number], playback = idle(), available = true) =>
      this.speakers.set(entityId, {
        entityId,
        name,
        sources: [...sources],
        available,
        volume,
        muted: false,
        coordinator: entityId,
        playback,
        token: randomBytes(16).toString('hex'),
      });
    const [living, kitchen, bedroom, office, bathroom] = DEMO_SPEAKERS;

    add(living!, { ...idle(), ...started('FV:2/11'), queueIndex: 2, state: 'playing', position: 63, repeat: 'all' });
    add(kitchen!);
    add(bedroom!, { ...idle(), ...started('FV:2/14'), state: 'paused', position: 128 });
    add(office!);
    add(bathroom!, idle(), false);
    // The kitchen plays along with the living room.
    this.speaker(kitchen!.entityId).coordinator = living!.entityId;

    this.renderAll();
    // Not a Sonos: listed in discovery but not suggested.
    world.set(DEMO_TV.entityId, 'off', {
      device_class: 'tv',
      friendly_name: DEMO_TV.name,
      supported_features: CAST_FEATURES,
    });
  }

  has(entityId: string): boolean {
    return this.speakers.has(entityId);
  }

  // --- transport (acts on the coordinator) -------------------------------------------

  play(entityId: string): void {
    this.withPlayback(entityId, (p) => {
      // An idle speaker with nothing queued starts the radio, so the demo always responds.
      if (!p.queue.length && !p.radio && !p.source) p.radio = { id: 'FV:2/12', index: 0 };
      this.setState(p, 'playing');
    });
  }

  pause(entityId: string): void {
    this.withPlayback(entityId, (p) => {
      if (p.state === 'playing') this.setState(p, 'paused');
    });
  }

  playPause(entityId: string): void {
    const p = this.coordinatorOf(entityId).playback;
    if (p.state === 'playing') this.pause(entityId);
    else this.play(entityId);
  }

  stop(entityId: string): void {
    this.withPlayback(entityId, (p) => {
      this.setState(p, 'idle');
      p.position = 0;
    });
  }

  next(entityId: string): void {
    this.withPlayback(entityId, (p) => this.skip(p, 1));
  }

  previous(entityId: string): void {
    this.withPlayback(entityId, (p) => {
      // Like Sonos: "previous" restarts the track unless it just started.
      if (this.position(p) > 3) this.seek(p, 0);
      else this.skip(p, -1);
    });
  }

  setShuffle(entityId: string, shuffle: boolean): void {
    this.withPlayback(entityId, (p) => {
      p.shuffle = shuffle;
    });
  }

  setRepeat(entityId: string, repeat: Repeat): void {
    this.withPlayback(entityId, (p) => {
      p.repeat = repeat;
    });
  }

  selectSource(entityId: string, source: string): void {
    const speaker = this.available(entityId);
    if (!speaker.sources.includes(source)) throw new ServiceError('ha_error', `Unknown source: ${source}`);
    this.withPlayback(entityId, (p) => {
      this.start(p, { radio: null, source });
    });
  }

  /** Like Sonos: replaces the queue, or adds to it (`add`: at the end, `next`/`play`: after what plays now). */
  playMedia(entityId: string, contentId: string, contentType: string, enqueue: Enqueue = 'replace'): void {
    const found = this.playable(contentId, contentType);
    this.withPlayback(entityId, (p) => {
      if ('radio' in found) {
        // A station plays instead of the queue, which stays.
        this.start(p, { radio: { id: found.radio.id, index: 0 }, source: null });
        return;
      }
      if (enqueue === 'replace') {
        this.start(p, { queue: found.tracks, queueIndex: 0, radio: null, source: null, listTitle: found.list });
        return;
      }
      if (enqueue === 'add') {
        p.queue.push(...found.tracks);
        return;
      }
      const at = p.queue.length ? Math.min(p.queueIndex + 1, p.queue.length) : 0;
      p.queue.splice(at, 0, ...found.tracks);
      if (enqueue === 'play') this.start(p, { queueIndex: at, radio: null, source: null });
    });
  }

  // --- the queue (sonos.*) -------------------------------------------------------------

  getQueue(entityId: string): Record<string, unknown>[] {
    return this.coordinatorOf(entityId).playback.queue.map(({ track, uri }) => ({
      media_title: track.title,
      media_album_name: track.album,
      media_artist: track.artist,
      media_content_id: uri,
    }));
  }

  /** Plays from a position in the queue (from 0). */
  playQueue(entityId: string, position: number): void {
    this.withPlayback(entityId, (p) => {
      if (!Number.isInteger(position) || !p.queue[position]) throw new ServiceError('ha_error', 'There is nothing at this position in the queue');
      this.start(p, { queueIndex: position, radio: null, source: null });
    });
  }

  /** Takes the item at a position (from 0) out of the queue; the next one takes its place. */
  removeFromQueue(entityId: string, position: number): void {
    this.withPlayback(entityId, (p) => {
      if (!Number.isInteger(position) || !p.queue[position]) throw new ServiceError('ha_error', 'There is nothing at this position in the queue');
      p.queue.splice(position, 1);
      if (position < p.queueIndex) p.queueIndex -= 1;
      else if (position === p.queueIndex && !p.radio && !p.source) {
        this.seek(p, 0);
        if (!p.queue.length) {
          Object.assign(p, { queueIndex: 0, listTitle: null });
          this.setState(p, 'idle');
        } else if (p.queueIndex >= p.queue.length) {
          p.queueIndex = p.queue.length - 1;
          this.setState(p, 'idle');
        }
      }
    });
  }

  // --- per speaker -----------------------------------------------------------------------

  setVolume(entityIds: string[], level: number): void {
    for (const id of entityIds) this.available(id).volume = Math.round(level * 100) / 100;
    this.renderAll();
  }

  setMuted(entityId: string, muted: boolean): void {
    this.available(entityId).muted = muted;
    this.renderAll();
  }

  // --- grouping --------------------------------------------------------------------------

  join(leaderId: string, memberIds: string[]): void {
    const coordinator = this.available(leaderId).coordinator;
    for (const id of memberIds) {
      if (id === coordinator) continue;
      this.available(id);
      this.detach(id);
      this.speaker(id).coordinator = coordinator;
    }
    this.renderAll();
  }

  unjoin(entityId: string): void {
    this.available(entityId);
    this.detach(entityId);
    this.renderAll();
  }

  // --- browsing --------------------------------------------------------------------------

  browse(entityId: string, contentType?: string, contentId?: string): BrowseNode {
    this.available(entityId);
    const folder = Object.entries(FOLDERS).find(([, f]) => f.id === contentId);
    if (contentType === 'favorites_folder' && folder) {
      const [kind, info] = folder;
      return {
        title: info.title,
        media_class: 'directory',
        media_content_type: 'favorites',
        media_content_id: '',
        can_play: false,
        can_expand: true,
        children: DEMO_FAVORITES.filter((f) => f.kind === kind).map((f) => ({
          title: f.title,
          media_class: info.mediaClass,
          media_content_type: 'favorite_item_id',
          media_content_id: f.id,
          can_play: true,
          can_expand: false,
          thumbnail: favoriteThumbnail(f),
        })),
      };
    }
    if (contentType?.startsWith('spotify://')) return this.browseSpotify(contentType, contentId ?? '');
    if (contentType === undefined) {
      // Like Home Assistant's Sonos root: favorites, then a linked Spotify account.
      return {
        title: 'Sonos',
        media_class: 'directory',
        media_content_type: 'root',
        media_content_id: '',
        can_play: false,
        can_expand: true,
        children: [
          { title: 'Favorites', media_class: 'directory', media_content_type: 'favorites', media_content_id: '', can_play: false, can_expand: true },
          {
            title: SPOTIFY_ACCOUNT_NAME,
            media_class: 'app',
            media_content_type: 'spotify://library',
            media_content_id: SPOTIFY_ACCOUNT,
            can_play: false,
            can_expand: true,
            thumbnail: '/api/brands/integration/spotify/logo.png',
          },
        ],
      };
    }
    if (contentType === 'favorites') {
      return {
        title: 'Favorites',
        media_class: 'directory',
        media_content_type: 'favorites',
        media_content_id: '',
        can_play: false,
        can_expand: true,
        children: Object.values(FOLDERS).map((f) => ({
          title: f.title,
          media_class: f.mediaClass,
          media_content_type: 'favorites_folder',
          media_content_id: f.id,
          can_play: false,
          can_expand: true,
        })),
      };
    }
    throw new ServiceError('ha_error', 'Media not found');
  }

  private browseSpotify(contentType: string, contentId: string): BrowseNode {
    const type = contentType.slice('spotify://'.length);
    const uri = contentId.startsWith(`${SPOTIFY_ACCOUNT}/`) ? contentId.slice(SPOTIFY_ACCOUNT.length + 1) : '';
    const url = (u: string) => `${SPOTIFY_ACCOUNT}/${u}`;
    const dir = (title: string, children: BrowseNode[], extra: Partial<BrowseNode> = {}): BrowseNode => ({
      title,
      media_class: 'directory',
      media_content_type: contentType,
      media_content_id: contentId,
      can_play: false,
      can_expand: true,
      children,
      ...extra,
    });
    const list = (f: Favorite): BrowseNode => {
      const album = SPOTIFY_ALBUMS.has(f.id);
      return {
        title: f.title,
        media_class: album ? 'album' : 'playlist',
        media_content_type: album ? 'spotify://album' : 'spotify://playlist',
        media_content_id: url(f.id),
        can_play: true,
        can_expand: true,
        thumbnail: favoriteThumbnail(f),
      };
    };
    const track = (f: Favorite, i: number): BrowseNode => ({
      title: f.tracks[i]!.title,
      media_class: 'track',
      media_content_type: 'spotify://track',
      media_content_id: url(`spotify:track:${f.id}:${i}`),
      can_play: true,
      can_expand: false,
      thumbnail: favoriteThumbnail({ title: f.tracks[i]!.album }),
    });
    const folder = (key: string, title: string): BrowseNode => ({
      title,
      media_class: 'directory',
      media_content_type: `spotify://${key}`,
      media_content_id: url(key),
      can_play: false,
      can_expand: true,
    });

    if (type === 'library' && contentId === SPOTIFY_ACCOUNT) {
      // English titles and HA's order, as Home Assistant sends them; Thuis translates.
      return dir('Media Library', [
        folder('current_user_playlists', 'Playlists'),
        folder('current_user_followed_artists', 'Artists'),
        folder('current_user_saved_albums', 'Albums'),
        folder('current_user_saved_tracks', 'Liked songs'),
        folder('current_user_recently_played', 'Recently played'),
        folder('current_user_top_tracks', 'Top Tracks'),
      ]);
    }
    switch (type) {
      case 'current_user_playlists':
        return dir('Playlists', DEMO_SPOTIFY.filter((f) => !SPOTIFY_ALBUMS.has(f.id)).map(list));
      case 'current_user_saved_albums':
        return dir('Albums', DEMO_SPOTIFY.filter((f) => SPOTIFY_ALBUMS.has(f.id)).map(list));
      case 'current_user_followed_artists':
        return dir('Artists', []);
      case 'current_user_saved_tracks':
        return dir('Liked songs', [track(DEMO_SPOTIFY[0]!, 1), track(DEMO_SPOTIFY[2]!, 0), track(DEMO_SPOTIFY[3]!, 0)]);
      case 'current_user_recently_played':
        return dir(
          'Recently played',
          SPOTIFY_RECENT.map(([id, i]) => track(DEMO_SPOTIFY.find((f) => f.id === id)!, i)),
        );
      case 'current_user_top_tracks':
        return dir(
          'Top Tracks',
          SPOTIFY_TOP.map(([id, i]) => track(DEMO_SPOTIFY.find((f) => f.id === id)!, i)),
        );
      case 'playlist':
      case 'album': {
        const f = DEMO_SPOTIFY.find((x) => x.id === uri);
        if (!f) break;
        return dir(f.title, f.tracks.map((_, i) => track(f, i)), {
          media_class: type,
          can_play: true,
          thumbnail: favoriteThumbnail(f),
        });
      }
    }
    throw new ServiceError('ha_error', 'Media not found');
  }

  /** Advances queues at the end of each track. */
  tick(): void {
    let changed = false;
    for (const speaker of this.speakers.values()) {
      if (speaker.coordinator !== speaker.entityId) continue;
      const p = speaker.playback;
      const track = this.track(p);
      if (p.state !== 'playing' || !track || this.position(p) < track.duration) continue;
      changed = true;
      if (p.radio) {
        // A station never ends; the "now playing" title just moves on.
        p.radio.index = (p.radio.index + 1) % this.station(p)!.tracks.length;
        this.seek(p, 0);
      } else if (p.repeat === 'one') {
        this.seek(p, 0);
      } else if (!this.skip(p, 1)) {
        this.setState(p, 'idle');
      }
    }
    if (changed) this.renderAll();
  }

  // --- internals ---------------------------------------------------------------------------

  private speaker(entityId: string): Speaker {
    const speaker = this.speakers.get(entityId);
    if (!speaker) throw new ServiceError('ha_error', `Unknown speaker ${entityId}`);
    return speaker;
  }

  private available(entityId: string): Speaker {
    const speaker = this.speaker(entityId);
    if (!speaker.available) throw new ServiceError('ha_error', `${speaker.name} is unavailable`);
    return speaker;
  }

  private coordinatorOf(entityId: string): Speaker {
    return this.speaker(this.available(entityId).coordinator);
  }

  private withPlayback(entityId: string, change: (p: Playback) => void): void {
    change(this.coordinatorOf(entityId).playback);
    this.renderAll();
  }

  private members(coordinatorId: string): string[] {
    const others = [...this.speakers.values()]
      .filter((s) => s.coordinator === coordinatorId && s.entityId !== coordinatorId)
      .map((s) => s.entityId);
    return [coordinatorId, ...others];
  }

  /** Takes a speaker out of its group; a leaving coordinator hands playback to the next member. */
  private detach(entityId: string): void {
    const speaker = this.speaker(entityId);
    if (speaker.coordinator === entityId) {
      const [, heir, ...rest] = this.members(entityId);
      if (heir) {
        this.speaker(heir).playback = { ...speaker.playback, queue: [...speaker.playback.queue] };
        for (const id of [heir, ...rest]) this.speaker(id).coordinator = heir;
      }
    }
    speaker.coordinator = entityId;
    speaker.playback = {
      ...speaker.playback,
      queue: [],
      queueIndex: 0,
      radio: null,
      source: null,
      listTitle: null,
      state: 'idle',
      position: 0,
      positionUpdatedAt: this.world.now(),
    };
  }

  private station(p: Playback): Favorite | undefined {
    return p.radio ? DEMO_FAVORITES.find((f) => f.id === p.radio!.id) : undefined;
  }

  /** What plays: a title of the station's programme, or the queue's item (nothing for TV or line-in). */
  private track(p: Playback): Track | undefined {
    if (p.source) return undefined;
    if (p.radio) return this.station(p)?.tracks[p.radio.index];
    return p.queue[p.queueIndex]?.track;
  }

  private playable(contentId: string, contentType: string): Playable {
    if (contentType === 'favorite_item_id') {
      const favorite = DEMO_FAVORITES.find((f) => f.id === contentId);
      if (favorite) return isRadio(favorite) ? { radio: favorite } : { tracks: entries(favorite), list: favorite.title };
    } else if (contentType.startsWith('spotify://') && contentId.startsWith(`${SPOTIFY_ACCOUNT}/`)) {
      const uri = contentId.slice(SPOTIFY_ACCOUNT.length + 1);
      const list = DEMO_SPOTIFY.find((f) => f.id === uri);
      if (list) return { tracks: entries(list), list: list.title };
      const track = spotifyTrack(uri);
      if (track) return { tracks: entries(track[0], track[1], track[1] + 1), list: null };
    }
    throw new ServiceError('ha_error', 'This item cannot be played');
  }

  private position(p: Playback): number {
    return p.state === 'playing' ? p.position + (this.world.now() - p.positionUpdatedAt) / 1000 : p.position;
  }

  private seek(p: Playback, seconds: number): void {
    p.position = seconds;
    p.positionUpdatedAt = this.world.now();
  }

  private setState(p: Playback, state: Playback['state']): void {
    this.seek(p, this.position(p));
    p.state = state;
  }

  /** Starts something else from its beginning. */
  private start(p: Playback, changes: Partial<Playback>): void {
    Object.assign(p, changes);
    this.seek(p, 0);
    p.state = 'playing';
  }

  /** Moves through the queue (or the station's titles); false at the end of the queue with repeat off. */
  private skip(p: Playback, step: 1 | -1): boolean {
    if (p.source) return false;
    const station = this.station(p);
    const length = station ? station.tracks.length : p.queue.length;
    if (!length) return false;
    const from = p.radio ? p.radio.index : p.queueIndex;
    let index: number;
    if (p.shuffle && length > 1) {
      index = (from + 1 + Math.floor(this.world.random() * (length - 1))) % length;
    } else {
      index = from + step;
      if (index >= length || index < 0) {
        if (p.repeat === 'off' && step === 1) return false;
        index = (index + length) % length;
      }
    }
    if (p.radio) p.radio.index = index;
    else p.queueIndex = index;
    this.seek(p, 0);
    return true;
  }

  private renderAll(): void {
    for (const speaker of this.speakers.values()) this.render(speaker);
  }

  private render(speaker: Speaker): void {
    const base = {
      source_list: speaker.sources,
      device_class: 'speaker',
      friendly_name: speaker.name,
      supported_features: SONOS_FEATURES,
    };
    if (!speaker.available) {
      this.world.set(speaker.entityId, 'unavailable', base);
      return;
    }
    const coordinator = this.speaker(speaker.coordinator);
    const p = coordinator.playback;
    const station = this.station(p);
    const track = this.track(p);
    const attributes: Record<string, unknown> = {
      group_members: this.members(coordinator.entityId),
      volume_level: speaker.volume,
      is_volume_muted: speaker.muted,
    };
    if (track) {
      Object.assign(attributes, {
        media_content_type: 'music',
        ...(station
          ? { media_channel: station.title, media_content_id: `x-sonosapi-stream:demo-${slug(station.title)}?sid=254&flags=8224&sn=0` }
          : {
              media_content_id: p.queue[p.queueIndex]!.uri,
              media_duration: track.duration,
              media_position: Math.floor(p.position),
              media_position_updated_at: new Date(p.positionUpdatedAt).toISOString(),
              ...(p.listTitle ? { media_playlist: p.listTitle } : {}),
            }),
        media_title: track.title,
        media_artist: track.artist,
        media_album_name: track.album,
        entity_picture: `/api/media_player_proxy/${speaker.entityId}?token=${speaker.token}&cache=${slug(track.album)}`,
      });
    } else if (p.source) {
      Object.assign(attributes, { media_content_type: 'music', media_title: p.source, source: p.source });
    }
    // Like Sonos, the queue is reported whatever plays.
    if (p.queue.length) Object.assign(attributes, { queue_position: p.queueIndex + 1, queue_size: p.queue.length });
    Object.assign(attributes, { shuffle: p.shuffle, repeat: p.repeat, ...base });
    const state = track || p.source ? p.state : 'idle';
    this.world.set(speaker.entityId, state, attributes);
  }
}
