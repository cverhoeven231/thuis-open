import { attr, mediaCaps, type MappedEntity } from '@thuis/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Icon } from '../../components/Icon';
import { PillSlider } from '../../components/PillSlider';
import { IconButton, SyncMark } from '../../components/ui';
import { useNow } from '../../lib/environment';
import { formatDuration } from '../../lib/format';
import { displayName, useCanControl, useEntity, useEntityStates, useMappedEntities, useRoomName } from '../../state/hooks';
import { useApp } from '../../state/store';
import { throttle } from '../lights/actions';
import { artworkUrl, cycleRepeat, groupOf, livePosition, setMute, setShuffle, setVolume, transport } from './actions';
import { MusicLibrary } from './MusicLibrary';
import { QueueList } from './QueueList';
import { SpeakerChips } from './SpeakerChips';
import { ENTER, EXIT, SPRING } from '../../lib/motion';
import { useT, type TKey } from '../../i18n';

const REPEAT_MODE: Record<string, TKey> = {
  off: 'music.player.repeatMode.off',
  all: 'music.player.repeatMode.all',
  one: 'music.player.repeatMode.one',
};

/**
 * One Sonos player or group. `mapped` is the coordinator; grouped members get
 * their own volume rows. Controls appear only when the player supports them.
 */
export function PlayerCard({ mapped, compact }: { mapped: MappedEntity; compact?: boolean }) {
  const t = useT();
  const { entity, pending, confirmedAt } = useEntity(mapped.entityId);
  const players = useMappedEntities({ role: 'media_player' });
  const canControl = useCanControl();
  const [drawer, setDrawer] = useState<'library' | 'queue' | null>(null);
  const caps = mediaCaps(entity);
  const hasQueue = useApp((s) => !!s.capabilities?.mediaQueue) && caps.enqueue;
  const queueSize = attr<number>(entity, 'queue_size');
  const name = displayName(mapped, entity, null);
  const roomLabel = useRoomName(mapped.room);
  const state = entity?.state ?? 'unavailable';
  const unavailable = state === 'unavailable';
  const playing = state === 'playing';
  const title = attr<string>(entity, 'media_title');
  const artist = attr<string>(entity, 'media_artist');
  const album = attr<string>(entity, 'media_album_name');
  const source = attr<string>(entity, 'source');
  const art = artworkUrl(entity);
  const group = groupOf(entity);
  const memberIds = group.length > 1 ? group : [mapped.entityId];
  const memberStates = useEntityStates(memberIds);
  const disabled = !canControl || unavailable;
  const hasMedia = !!title;
  const repeat = attr<string>(entity, 'repeat') ?? 'off';
  const repeatLabel = REPEAT_MODE[repeat] ? t(REPEAT_MODE[repeat]) : repeat;
  const groupNames = group
    .map((id) => {
      const m = players.find((p) => p.entityId === id);
      return m ? displayName(m, memberStates[id], null) : null;
    })
    .filter(Boolean);

  const volumeDrag = useMemo(
    () => throttle((ids: string[], v: number, label: string) => void setVolume(ids, v / 100, label), 350),
    [],
  );

  return (
    <div className={`player${compact ? ' player--compact' : ''}${playing ? ' is-playing' : ''}${unavailable ? ' is-unavailable' : ''}`}>
      <div className="player__top">
        <div className="player__art" aria-hidden="true">
          <AnimatePresence initial={false} mode="popLayout">
            {art ? (
              <motion.img
                key={art}
                src={art}
                alt=""
                // A slight blur bridges the cross-fade between two covers.
                initial={{ opacity: 0, transform: 'scale(1.04)', filter: 'blur(6px)' }}
                animate={{ opacity: 1, transform: 'scale(1)', filter: 'blur(0px)', transition: ENTER }}
                exit={{ opacity: 0, transition: EXIT }}
              />
            ) : (
              <motion.span key="none" className="player__art-empty" initial={{ opacity: 0 }} animate={{ opacity: 1 }}>
                <Icon name="speaker" size={compact ? 22 : 30} />
              </motion.span>
            )}
          </AnimatePresence>
          {playing && <span className="player__eq" aria-hidden="true"><i /><i /><i /></span>}
        </div>
        <div className="player__meta">
          <span className="player__where">
            {groupNames.length > 1 ? groupNames.join(' + ') : name}
            <SyncMark pending={pending} confirmedAt={confirmedAt} />
          </span>
          {hasMedia ? (
            <>
              <strong className="player__title">{title}</strong>
              <span className="player__artist">{[artist, compact ? null : album].filter(Boolean).join(' · ') || source}</span>
            </>
          ) : (
            <strong className="player__title player__title--idle">{unavailable ? t('music.unavailable') : source ? source : t('music.player.idle')}</strong>
          )}
        </div>
        {compact && caps.play && caps.pause && !unavailable && (
          <IconButton
            icon={playing ? 'pause' : 'play'}
            label={playing ? t('music.player.pause') : t('music.player.play')}
            variant="primary"
            size="lg"
            disabled={disabled || (!hasMedia && !playing)}
            pending={pending}
            onClick={() => void transport(mapped.entityId, 'media_player.media_play_pause', name, playing ? 'paused' : 'playing')}
          />
        )}
      </div>

      {!compact && hasMedia && <Progress entityId={mapped.entityId} />}

      {!compact && !unavailable && (
        <div className="player__transport">
          {caps.shuffle && (
            <IconButton
              icon="shuffle"
              label={attr<boolean>(entity, 'shuffle') ? t('music.player.shuffleOff') : t('music.player.shuffleOn')}
              active={!!attr<boolean>(entity, 'shuffle')}
              disabled={disabled || !hasMedia}
              onClick={() => void setShuffle(mapped.entityId, !attr<boolean>(entity, 'shuffle'), name)}
            />
          )}
          {caps.previous && (
            <IconButton icon="prev" label={t('music.player.previous')} size="lg" disabled={disabled || !hasMedia} onClick={() => void transport(mapped.entityId, 'media_player.media_previous_track', name)} />
          )}
          {(caps.play || caps.pause) && (
            <IconButton
              icon={playing ? 'pause' : 'play'}
              label={playing ? t('music.player.pause') : t('music.player.play')}
              variant="primary"
              size="lg"
              className="player__play"
              disabled={disabled || (!hasMedia && !playing)}
              pending={pending}
              onClick={() => void transport(mapped.entityId, 'media_player.media_play_pause', name, playing ? 'paused' : 'playing')}
            />
          )}
          {caps.next && (
            <IconButton icon="next" label={t('music.player.next')} size="lg" disabled={disabled || !hasMedia} onClick={() => void transport(mapped.entityId, 'media_player.media_next_track', name)} />
          )}
          {caps.repeat && (
            <IconButton
              icon="repeat"
              label={t('music.player.repeat', { mode: repeatLabel })}
              active={(attr<string>(entity, 'repeat') ?? 'off') !== 'off'}
              className={attr<string>(entity, 'repeat') === 'one' ? 'is-repeat-one' : ''}
              disabled={disabled || !hasMedia}
              onClick={() => void cycleRepeat(mapped.entityId, attr<string>(entity, 'repeat'), name)}
            />
          )}
        </div>
      )}

      {!compact && !unavailable && caps.grouping && <SpeakerChips group={memberIds} />}

      {!unavailable && (
        <div className="player__volumes">
          {memberIds.map((id) => {
            const member = memberStates[id];
            const memberMapped = players.find((p) => p.entityId === id);
            if (!memberMapped) return null; // not approved for this app
            const memberCaps = mediaCaps(member);
            if (!memberCaps.volumeSet) return null;
            const vol = Math.round(Number(attr(member, 'volume_level') ?? 0) * 100);
            const muted = !!attr<boolean>(member, 'is_volume_muted');
            const memberName = displayName(memberMapped, member, null);
            const memberDisabled = !canControl || member?.state === 'unavailable';
            return (
              <div key={id} className="volume-row">
                {memberCaps.volumeMute && (
                  <IconButton
                    icon={muted ? 'mute' : vol < 35 ? 'volumeLow' : 'volume'}
                    label={muted ? t('music.player.unmute', { name: memberName }) : t('music.player.mute', { name: memberName })}
                    active={muted}
                    size="sm"
                    disabled={memberDisabled}
                    onClick={() => void setMute(id, !muted, memberName)}
                  />
                )}
                <PillSlider
                  label={memberIds.length > 1 ? memberName : t('music.player.volume')}
                  value={vol}
                  valueText={muted ? t('music.player.muted') : `${vol}%`}
                  fill="var(--music-fill)"
                  disabled={memberDisabled}
                  onChange={(v) => volumeDrag([id], v, memberName)}
                  onCommit={(v) => {
                    volumeDrag.cancel();
                    void setVolume([id], v / 100, memberName);
                  }}
                />
              </div>
            );
          })}
        </div>
      )}

      {!compact && !unavailable && caps.browse && caps.playMedia && (
        <div className="player__actions">
          <button
            type="button"
            className={`text-btn${drawer === 'library' ? ' is-active' : ''}`}
            onClick={() => setDrawer((d) => (d === 'library' ? null : 'library'))}
            aria-expanded={drawer === 'library'}
          >
            <Icon name="music" size={18} /> Spotify
          </button>
          {hasQueue && (
            <button
              type="button"
              className={`text-btn${drawer === 'queue' ? ' is-active' : ''}`}
              onClick={() => setDrawer((d) => (d === 'queue' ? null : 'queue'))}
              aria-expanded={drawer === 'queue'}
            >
              <Icon name="queue" size={18} /> {t('music.player.queue')}
              {!!queueSize && <span className="player__count tabular">{queueSize}</span>}
            </button>
          )}
        </div>
      )}
      <AnimatePresence initial={false}>
        {drawer && !unavailable && (
          <motion.div
            className="player__drawer"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={SPRING}
          >
            {drawer === 'library' ? (
              // Only closes the library: the queue may have been opened while the music started.
              <MusicLibrary entityId={mapped.entityId} label={name} onPlayed={() => setDrawer((d) => (d === 'library' ? null : d))} />
            ) : (
              <QueueList entityId={mapped.entityId} label={name} />
            )}
          </motion.div>
        )}
      </AnimatePresence>
      {!compact && roomLabel && <span className="sr-only">{t('music.player.inRoom', { room: roomLabel })}</span>}
    </div>
  );
}

function Progress({ entityId }: { entityId: string }) {
  const t = useT();
  const { entity } = useEntity(entityId);
  const now = useNow(1000);
  const duration = attr<number>(entity, 'media_duration');
  const pos = livePosition(entity, now.getTime());
  if (!duration || pos === null) return null;
  return (
    <div className="progress" aria-label={t('music.player.progress', { position: formatDuration(pos), duration: formatDuration(duration) })}>
      <div className="progress__track">
        <div className="progress__fill" style={{ transform: `scaleX(${Math.min(1, pos / duration)})` }} />
      </div>
      <div className="progress__times tabular">
        <span>{formatDuration(pos)}</span>
        <span>-{formatDuration(Math.max(0, duration - pos))}</span>
      </div>
    </div>
  );
}
