import { attr, type MediaQueue, type QueueItem } from '@thuis/shared';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/ui';
import { useCanControl, useEntity } from '../../state/hooks';
import { commandErrorText } from '../../state/commands';
import { socket } from '../../state/socket';
import { playFromQueue, removeFromQueue } from './actions';
import { Art } from './MusicLibrary';
import { useT } from '../../i18n';

type Load = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ok'; data: MediaQueue };

/** Least time between two reads while the queue keeps changing (a list going in). */
const REREAD_MS = 1200;

/**
 * Reads the queue, and again whenever `version` changes, at most every
 * REREAD_MS. Answers are shown in order; a failed re-read keeps the last list.
 */
function useQueue(entityId: string, version: string): [Load, () => void] {
  const [load, setLoad] = useState<Load>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const reads = useRef({ at: 0, sent: 0, shown: 0, alive: true });

  useEffect(() => {
    const r = reads.current;
    r.alive = true;
    return () => {
      r.alive = false;
    };
  }, []);

  useEffect(() => {
    const r = reads.current;
    const timer = setTimeout(() => {
      const id = ++r.sent;
      r.at = Date.now();
      void socket.request({ kind: 'media_queue', entityId }).then((res) => {
        if (!r.alive || id < r.shown) return;
        r.shown = id;
        setLoad((before) => {
          if (res.ok) return { status: 'ok', data: res.data as MediaQueue };
          return before.status === 'ok' ? before : { status: 'error', message: commandErrorText(res.error) };
        });
      });
    }, Math.max(0, r.at + REREAD_MS - Date.now()));
    return () => clearTimeout(timer);
  }, [entityId, version, attempt]);

  return [load, () => setAttempt((a) => a + 1)];
}

/**
 * The speaker's queue (Sonos): what has played, what plays now and what comes
 * next. Tapping an item plays from there; − takes it out.
 */
export function QueueList({ entityId, label }: { entityId: string; label: string }) {
  const t = useT();
  const { entity } = useEntity(entityId);
  const canControl = useCanControl();
  // What the speaker reports about its queue; a change means it's worth reading again.
  const version = ['queue_size', 'queue_position', 'media_title'].map((a) => String(attr(entity, a) ?? '')).join('|');
  const [load, retry] = useQueue(entityId, version);
  const [busy, setBusy] = useState<string | null>(null);
  const [removed, setRemoved] = useState<string[]>([]);
  const listRef = useRef<HTMLUListElement>(null);
  const scrolled = useRef(false);

  // A fresh read shows what really is in the queue.
  useEffect(() => setRemoved([]), [load]);

  // Opens at what plays now, not at what played long ago.
  useEffect(() => {
    const list = listRef.current;
    if (scrolled.current || !list) return;
    scrolled.current = true;
    const row = list.querySelector<HTMLElement>('[data-current]');
    if (row) list.scrollTop = Math.max(0, row.offsetTop - 8);
  }, [load]);

  if (load.status === 'loading') return <p className="library__note" aria-busy="true">{t('music.queue.loading')}</p>;
  if (load.status === 'error') {
    return (
      <div className="library__note">
        <p>{t('music.queue.failed', { message: load.message })}</p>
        <Button size="sm" icon="refresh" onClick={retry}>
          {t('common.retry')}
        </Button>
      </div>
    );
  }
  const { items, current, total } = load.data;
  if (!items.length) {
    return <p className="library__note">{t('music.queue.empty')}</p>;
  }

  const playing = entity?.state === 'playing';
  const idOf = (item: QueueItem) => `${item.position}:${item.key}`;
  const run = async (item: QueueItem, action: typeof playFromQueue) => {
    setBusy(idOf(item));
    const res = await action(entityId, item, label);
    setBusy(null);
    return res.ok;
  };
  const remove = async (item: QueueItem) => {
    if (await run(item, removeFromQueue)) setRemoved((r) => [...r, idOf(item)]);
  };

  return (
    <div className="library">
      <ul className="library__list queue" ref={listRef}>
        {items
          .filter((item) => !removed.includes(idOf(item)))
          .map((item) => {
            const now = item.position === current;
            const played = current !== null && item.position < current;
            const sub = now ? [playing ? t('music.queue.playingNow') : t('music.queue.stoppedHere'), item.artist].filter(Boolean).join(' · ') : (item.artist ?? '');
            return (
              <li key={idOf(item)} data-current={now || undefined}>
                <div className={`library-row${now ? ' is-current' : ''}${played ? ' is-played' : ''}${busy === idOf(item) ? ' is-pending' : ''}`}>
                  <button
                    type="button"
                    className="library-row__main"
                    disabled={!canControl || !!busy || (now && playing)}
                    onClick={() => void run(item, playFromQueue)}
                    aria-label={now && playing ? t('music.queue.playingNowLabel', { title: item.title }) : t('music.library.play', { title: item.title })}
                  >
                    <Art thumbnail={item.thumbnail} kind="track" />
                    <span className="library-row__text">
                      <span className="library-row__title">{item.title}</span>
                      {sub && <span className="library-row__sub">{sub}</span>}
                    </span>
                    {now && playing && (
                      <span className="queue__eq" aria-hidden="true">
                        <i />
                        <i />
                        <i />
                      </span>
                    )}
                  </button>
                  {!now && (
                    <button
                      type="button"
                      className="library-row__toggle"
                      disabled={!canControl || !!busy}
                      onClick={() => void remove(item)}
                      aria-label={t('music.queue.remove', { title: item.title })}
                    >
                      <Icon name="minus" size={16} />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
      </ul>
      <div className="library__footer">
        {t('music.queue.tracks', { count: total })}
        {total > items.length && ` · ${t('music.queue.shown', { count: items.length })}`}
      </div>
    </div>
  );
}
