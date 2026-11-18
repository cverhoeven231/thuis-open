import { mediaCaps, type LibraryItem, type LibraryNode, type LibraryPage, type MediaEnqueue, type MediaFavorite } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { Button } from '../../components/ui';
import { useCanControl, useEntity } from '../../state/hooks';
import { usePrefs } from '../../state/ui';
import { commandErrorText } from '../../state/commands';
import { socket } from '../../state/socket';
import { toast } from '../../state/store';
import { useT, type TFunction, type TKey } from '../../i18n';
import { listFrom, playFavorite, playLibraryItem, playTracks } from './actions';

const KIND_LABEL: Partial<Record<LibraryItem['kind'], TKey>> = {
  playlist: 'music.library.kind.playlist',
  album: 'music.library.kind.album',
  artist: 'music.library.kind.artist',
  track: 'music.library.kind.track',
  podcast: 'music.library.kind.podcast',
  episode: 'music.library.kind.episode',
};

/** "Playlist", "Album", …; folders and other items have no kind to show. */
const kindLabel = (t: TFunction, kind: LibraryItem['kind']) => {
  const key = KIND_LABEL[kind];
  return key ? t(key) : '';
};

const KIND_ICON: Partial<Record<LibraryItem['kind'], IconName>> = { artist: 'speaker', podcast: 'speaker', episode: 'speaker' };

const FAVORITES = 'favorites';

/** What can go into a Sonos queue; artists and folders can't. */
const QUEUEABLE = new Set<LibraryItem['kind']>(['track', 'album', 'playlist', 'episode', 'podcast']);

/** Sonos plays Spotify with the account added in the Sonos app; without it, playing fails. */
const sonosHint = (t: TFunction) => ` ${t('music.library.sonosHint')}`;

type Load<T> = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: T };

function useRequest<T>(request: Parameters<typeof socket.request>[0] | null, deps: unknown[]): [Load<T>, () => void] {
  const [state, setState] = useState<Load<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!request) return;
    let alive = true;
    setState({ status: 'loading' });
    void socket.request(request).then((res) => {
      if (!alive) return;
      setState(res.ok ? { status: 'ok', data: res.data as T } : { status: 'error', message: commandErrorText(res.error) });
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...deps, attempt]);
  return [state, () => setAttempt((a) => a + 1)];
}

/** The value once it has stopped changing for a moment, so typing doesn't search at every key. */
function useDebounced<T>(value: T, ms: number): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), ms);
    return () => clearTimeout(timer);
  }, [value, ms]);
  return settled;
}

/**
 * Spotify (through Home Assistant) and Sonos favorites, to start music on this
 * group. Folders are chips on top; lists open in place with a way back. On a
 * speaker with a queue (Sonos), a track of a list plays the whole list from
 * there, and anything can also go into the queue.
 */
export function MusicLibrary({ entityId, label, onPlayed }: { entityId: string; label: string; onPlayed: () => void }) {
  const t = useT();
  const [root, retryRoot] = useRequest<LibraryPage>({ kind: 'media_library', entityId }, [entityId]);
  const [favorites] = useRequest<MediaFavorite[]>({ kind: 'media_favorites', entityId }, [entityId]);
  const [folder, setFolder] = useState<string | null>(null);
  /** Lists opened from the folder, deepest last. */
  const [stack, setStack] = useState<LibraryItem[]>([]);
  const [playing, setPlaying] = useState<string | null>(null);
  const canControl = useCanControl();
  const [query, setQuery] = useState('');
  const term = useDebounced(query.trim(), 350);
  const [results, retrySearch] = useRequest<LibraryPage>(term ? { kind: 'media_search', entityId, query: term } : null, [entityId, term]);
  const canEnqueue = mediaCaps(useEntity(entityId).entity).enqueue;

  const favoriteList = favorites.status === 'ok' ? favorites.data : [];
  const folders = root.status === 'ok' ? root.data.items.filter((i) => i.canOpen && !i.canPlay) : [];
  const current = folder ?? folders[0]?.node.id ?? (favoriteList.length ? FAVORITES : null);

  const play = async (key: string, run: () => ReturnType<typeof playLibraryItem>, title: string, hint = '') => {
    setPlaying(key);
    const res = await run();
    setPlaying(null);
    if (res.ok) return onPlayed();
    toast('error', t('music.library.notPlayed', { title }), `${commandErrorText(res.error)}${hint}`);
  };
  const playItem = (item: LibraryItem) => play(item.node.id, () => playLibraryItem(entityId, item, label), item.title, sonosHint(t));
  // The whole list from this track on; without a queue only the track itself.
  const playInList = (item: LibraryItem, list: LibraryItem[]) => {
    const ids = canEnqueue && item.kind === 'track' ? listFrom(list, item) : [];
    if (ids.length < 2) return playItem(item);
    return play(item.node.id, () => playTracks(entityId, ids, `${label}: ${item.title}`), item.title, sonosHint(t));
  };
  const playAll = (key: string, title: string, list: LibraryItem[]) =>
    play(key, () => playTracks(entityId, listFrom(list), `${label}: ${title}`), title, sonosHint(t));
  const queueItem = async (item: LibraryItem, where: MediaEnqueue) => {
    const res = await playLibraryItem(entityId, item, label, where);
    if (res.ok) toast('success', where === 'next' ? t('music.library.playsNext') : t('music.library.addedToQueue'), item.title);
    else toast('error', t('music.library.notQueued', { title: item.title }), `${commandErrorText(res.error)}${sonosHint(t)}`);
  };

  if (root.status === 'loading') return <div className="library library--loading" aria-busy="true">{t('music.library.loadingSpotify')}</div>;
  if (root.status === 'error') {
    return (
      <div className="library library--error">
        <p>{t('music.library.loadFailed', { message: root.message })}</p>
        <Button size="sm" icon="refresh" onClick={retryRoot}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }

  const open = stack.at(-1);
  const rowProps: RowHandlers = {
    canControl,
    playing,
    onPlay: playItem,
    onPlayInList: playInList,
    onOpen: (item) => setStack((s) => [...s, item]),
    ...(canEnqueue ? { onQueue: queueItem, onPlayAll: playAll } : {}),
  };
  const searching = !!term && !!root.data.canSearch;

  return (
    <div className="library">
      {!root.data.linked && <NotLinked />}
      {root.data.linked && root.data.canSearch && !open && (
        <label className="search-field library__search">
          <Icon name="search" size={18} />
          <input
            type="search"
            placeholder={t('music.library.search')}
            aria-label={t('music.library.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            enterKeyHint="search"
            autoComplete="off"
            autoCorrect="off"
            spellCheck={false}
          />
          {query && (
            <button type="button" className="search-field__clear" aria-label={t('music.library.clearSearch')} onClick={() => setQuery('')}>
              <Icon name="close" size={14} />
            </button>
          )}
        </label>
      )}
      {(folders.length > 0 || (root.data.linked && favoriteList.length > 0)) && !open && !searching && (
        <div className="library__folders" role="tablist" aria-label={t('music.library.library')}>
          {folders.map((f) => (
            <button
              key={f.node.id}
              type="button"
              role="tab"
              aria-selected={current === f.node.id}
              className={`chip chip--ink is-interactive${current === f.node.id ? ' is-selected' : ''}`}
              onClick={() => setFolder(f.node.id)}
            >
              {f.title}
            </button>
          ))}
          {favoriteList.length > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={current === FAVORITES}
              className={`chip chip--ink is-interactive${current === FAVORITES ? ' is-selected' : ''}`}
              onClick={() => setFolder(FAVORITES)}
            >
              {t('music.library.sonosFavorites')}
            </button>
          )}
        </div>
      )}

      {open ? (
        <OpenList
          key={open.node.id}
          entityId={entityId}
          item={open}
          back={
            stack.at(-2)?.title ??
            (searching ? t('music.library.searchResults') : folders.find((f) => f.node.id === current)?.title) ??
            t('common.back')
          }
          onBack={() => setStack((s) => s.slice(0, -1))}
          {...rowProps}
        />
      ) : searching ? (
        <Items page={results} retry={retrySearch} empty={t('music.library.nothingFound', { term })} {...rowProps} />
      ) : current === FAVORITES ? (
        <ul className="library__list">
          {favoriteList.map((f) => (
            <li key={f.media_content_id}>
              <Row
                title={f.title}
                subtitle={t('music.library.sonosFavorite')}
                thumbnail={f.thumbnail}
                icon="star"
                pending={playing === f.media_content_id}
                disabled={!canControl || !!playing}
                onPlay={() => void play(f.media_content_id, () => playFavorite(entityId, f, label), f.title)}
              />
            </li>
          ))}
        </ul>
      ) : current ? (
        <FolderList key={current} entityId={entityId} node={folders.find((f) => f.node.id === current)!.node} {...rowProps} />
      ) : null}
    </div>
  );
}

interface RowHandlers {
  canControl: boolean;
  playing: string | null;
  onPlay: (item: LibraryItem) => void;
  /** A track of a list: plays the list from it. */
  onPlayInList: (item: LibraryItem, list: LibraryItem[]) => void;
  onOpen: (item: LibraryItem) => void;
  /** Only where the speaker has a queue. */
  onQueue?: (item: LibraryItem, where: MediaEnqueue) => Promise<void>;
  /** Plays a whole list of tracks (by `key` while it starts); only where the speaker has a queue. */
  onPlayAll?: (key: string, title: string, list: LibraryItem[]) => void;
}

/** A folder's list; what's hidden on this device stays out of it until shown again under Edit. */
function FolderList({ entityId, node, ...handlers }: { entityId: string; node: LibraryNode } & RowHandlers) {
  const t = useT();
  const [page, retry] = useRequest<LibraryPage>({ kind: 'media_library', entityId, node }, [entityId, node.id]);
  const hiddenIds = usePrefs((s) => s.hiddenMusic);
  const setHidden = usePrefs((s) => s.setMusicHidden);
  const [editing, setEditing] = useState(false);
  if (page.status !== 'ok' || !page.data.items.length) return <Items page={page} retry={retry} {...handlers} />;

  const isHidden = (item: LibraryItem) => hiddenIds.includes(item.node.id);
  const hidden = page.data.items.filter(isHidden);
  const shown = page.data.items.filter((i) => !isHidden(i));
  const footer = (
    <div className="library__footer">
      {!editing && hidden.length > 0 && <span>{t('music.library.hiddenCount', { count: hidden.length })}</span>}
      <button type="button" className="text-btn" onClick={() => setEditing((e) => !e)}>
        {editing ? t('common.done') : t('music.library.customize')}
      </button>
    </div>
  );

  if (!editing) {
    const tracks = listFrom(shown);
    return (
      <>
        {handlers.onPlayAll && tracks.length > 1 && (
          <div className="library__playall">
            <Button
              variant="primary"
              size="sm"
              icon="play"
              pending={handlers.playing === node.id}
              disabled={!handlers.canControl || !!handlers.playing}
              onClick={() => handlers.onPlayAll!(node.id, page.data.title, shown)}
            >
              {t('music.player.play')}
            </Button>
            <span>{t('music.queue.tracks', { count: tracks.length })}</span>
          </div>
        )}
        <Items page={{ status: 'ok', data: { ...page.data, items: shown } }} retry={retry} asList {...handlers} />
        {footer}
      </>
    );
  }
  const editRow = (item: LibraryItem, hide: boolean) => (
    <li key={item.node.id}>
      <div className={`library-row${hide ? '' : ' is-hidden'}`}>
        <div className="library-row__main">
          <Art thumbnail={item.thumbnail} kind={item.kind} />
          <span className="library-row__text">
            <span className="library-row__title">{item.title}</span>
            <span className="library-row__sub">{hide ? kindLabel(t, item.kind) : t('music.library.hidden')}</span>
          </span>
        </div>
        <button
          type="button"
          className={`library-row__toggle${hide ? '' : ' is-off'}`}
          onClick={() => setHidden(item.node.id, hide)}
          aria-label={hide ? t('music.library.hide', { title: item.title }) : t('music.library.show', { title: item.title })}
        >
          <Icon name={hide ? 'minus' : 'plus'} size={16} />
        </button>
      </div>
    </li>
  );
  return (
    <>
      <ul className="library__list">
        {shown.map((item) => editRow(item, true))}
        {hidden.map((item) => editRow(item, false))}
      </ul>
      {footer}
    </>
  );
}

function OpenList({
  entityId,
  item,
  back,
  onBack,
  ...handlers
}: { entityId: string; item: LibraryItem; back: string; onBack: () => void } & RowHandlers) {
  const t = useT();
  const [page, retry] = useRequest<LibraryPage>({ kind: 'media_library', entityId, node: item.node }, [entityId, item.node.id]);
  return (
    <div className="library__open">
      <button type="button" className="text-btn library__back" onClick={onBack}>
        <Icon name="chevronLeft" size={18} /> {back}
      </button>
      <div className="library__head">
        <Art thumbnail={item.thumbnail} kind={item.kind} large />
        <div className="library__head-text">
          <strong>{item.title}</strong>
          <span>{kindLabel(t, item.kind)}</span>
        </div>
        {item.canPlay && (
          <Button
            variant="primary"
            icon="play"
            pending={handlers.playing === item.node.id}
            disabled={!handlers.canControl || !!handlers.playing}
            onClick={() => handlers.onPlay(item)}
          >
            {t('music.player.play')}
          </Button>
        )}
      </div>
      <Items page={page} retry={retry} hint={item.canPlay ? t('music.library.playWholeList') : undefined} asList {...handlers} />
    </div>
  );
}

/** `asList`: the page is one list, whose tracks play together (search results play one by one). */
function Items({
  page,
  retry,
  hint,
  empty,
  asList,
  canControl,
  playing,
  onPlay,
  onPlayInList,
  onOpen,
  onQueue,
}: { page: Load<LibraryPage>; retry: () => void; hint?: string; empty?: string; asList?: boolean } & RowHandlers) {
  const t = useT();
  if (page.status === 'loading') return <p className="library__note" aria-busy="true">{t('common.loading')}</p>;
  if (page.status === 'error') {
    return (
      <div className="library__note">
        <p>
          {t('music.library.loadError', { message: page.message })}
          {hint && ` ${hint}`}
        </p>
        <Button size="sm" icon="refresh" onClick={retry}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  if (!page.data.items.length) return <p className="library__note">{empty ?? t('music.library.empty')}</p>;
  const { items } = page.data;
  return (
    <ul className="library__list">
      {items.map((item, i) => (
        // Recently played can list the same track twice.
        <li key={`${i}:${item.node.id}`}>
          <Row
            title={item.title}
            subtitle={[kindLabel(t, item.kind), item.subtitle].filter(Boolean).join(' · ')}
            thumbnail={item.thumbnail}
            kind={item.kind}
            pending={playing === item.node.id}
            disabled={!canControl || !!playing}
            onPlay={item.canPlay ? () => (asList ? onPlayInList(item, items) : onPlay(item)) : undefined}
            onOpen={item.canOpen ? () => onOpen(item) : undefined}
            onQueue={onQueue && item.canPlay && QUEUEABLE.has(item.kind) ? (where) => onQueue(item, where) : undefined}
          />
        </li>
      ))}
    </ul>
  );
}

/**
 * Tapping plays; a list that can also be opened gets a chevron for that.
 * Folders only open. With a queue, + shows where to put it in the queue.
 */
function Row({
  title,
  subtitle,
  thumbnail,
  kind,
  icon,
  pending,
  disabled,
  onPlay,
  onOpen,
  onQueue,
}: {
  title: string;
  subtitle: string;
  thumbnail?: string;
  kind?: LibraryItem['kind'];
  icon?: IconName;
  pending: boolean;
  disabled: boolean;
  onPlay?: () => void;
  onOpen?: () => void;
  onQueue?: (where: MediaEnqueue) => Promise<void>;
}) {
  const t = useT();
  const [queueing, setQueueing] = useState(false);
  const [adding, setAdding] = useState<MediaEnqueue | null>(null);
  const main = onPlay ?? onOpen;
  const queue = async (where: MediaEnqueue) => {
    setAdding(where);
    await onQueue!(where);
    setAdding(null);
    setQueueing(false);
  };
  return (
    <>
      <div className={`library-row${pending ? ' is-pending' : ''}`}>
        <button type="button" className="library-row__main" disabled={onPlay ? disabled : false} onClick={main} aria-label={onPlay ? t('music.library.play', { title }) : t('music.library.open', { title })}>
          <Art thumbnail={thumbnail} kind={kind} icon={icon} />
          <span className="library-row__text">
            <span className="library-row__title">{title}</span>
            {subtitle && <span className="library-row__sub">{subtitle}</span>}
          </span>
          {/* With +, the row has its own control at the end; it still plays on a tap. */}
          {onPlay ? !onQueue && <Icon name="play" size={16} className="library-row__play" /> : <Icon name="chevronRight" size={18} className="library-row__chevron" />}
        </button>
        {onQueue && (
          <button
            type="button"
            className={`library-row__open library-row__queue-toggle${queueing ? ' is-open' : ''}`}
            onClick={() => setQueueing((q) => !q)}
            disabled={disabled && !queueing}
            aria-expanded={queueing}
            aria-label={queueing ? t('common.close') : t('music.library.addToQueue', { title })}
          >
            <Icon name="plus" size={18} />
          </button>
        )}
        {onPlay && onOpen && (
          <button type="button" className="library-row__open" onClick={onOpen} aria-label={t('music.library.open', { title })}>
            <Icon name="chevronRight" size={18} />
          </button>
        )}
      </div>
      {queueing && (
        <div className="library-row__queue" role="group" aria-label={t('music.library.inQueue', { title })}>
          <Button size="sm" icon="next" pending={adding === 'next'} disabled={!!adding} onClick={() => void queue('next')}>
            {t('music.library.playNext')}
          </Button>
          <Button size="sm" icon="queue" pending={adding === 'add'} disabled={!!adding} onClick={() => void queue('add')}>
            {t('music.library.playLast')}
          </Button>
        </div>
      )}
    </>
  );
}

export function Art({ thumbnail, kind, icon, large }: { thumbnail?: string; kind?: LibraryItem['kind']; icon?: IconName; large?: boolean }) {
  // Artwork that doesn't load shows the icon rather than a broken image.
  const [failed, setFailed] = useState<string | null>(null);
  return (
    <span className={`library-art${large ? ' library-art--lg' : ''}${kind === 'artist' ? ' library-art--round' : ''}`} aria-hidden="true">
      {thumbnail && failed !== thumbnail ? <img src={thumbnail.replace(/^\//, '')} alt="" loading="lazy" onError={() => setFailed(thumbnail)} /> : <Icon name={icon ?? (kind && KIND_ICON[kind]) ?? 'music'} size={large ? 24 : 18} />}
    </span>
  );
}

function NotLinked() {
  const t = useT();
  return (
    <div className="library__setup">
      <strong>{t('music.library.notLinkedTitle')}</strong>
      <p>{t('music.library.notLinkedText')}</p>
    </div>
  );
}
