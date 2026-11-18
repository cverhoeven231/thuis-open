import { polygonArea, type RoomId } from '@thuis/shared';
import { LayoutGroup, motion } from 'motion/react';
import { Icon } from '../../components/Icon';
import { Button, EmptyState, IconButton, Section } from '../../components/ui';
import { useT } from '../../i18n';
import { formatNumber, formatPercent, formatSince, formatTemp } from '../../lib/format';
import { useMappedEntities, useRoom, useRoomSummary } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { PlayerCard } from '../music/PlayerCard';
import { DeviceList } from './DeviceList';
import { RoomControls } from './RoomControls';
import { ScenesStrip } from './ScenesStrip';

export function RoomPanel({ room, onClose }: { room: RoomId; onClose?: () => void }) {
  const t = useT();
  const summary = useRoomSummary(room)!;
  const selectRoom = useUi((s) => s.selectRoom);
  const setSection = useUi((s) => s.setSection);
  const section = useUi((s) => s.section);
  const all = useMappedEntities({ room });
  const thermostats = all.filter((e) => e.role === 'thermostat');
  const placed = useRoom(room);
  const area = placed && placed.polygon.length >= 3 ? polygonArea(placed.polygon) : null;
  const close = onClose ?? (() => selectRoom(null));
  const backLabel = section === 'overview' ? t('room.backToOverview') : t('common.back');

  return (
    <article className="room-panel" aria-labelledby={`room-${room}-title`}>
      <header className="room-panel__header">
        {onClose ? (
          <span />
        ) : (
          <button type="button" className="back-btn" onClick={close}>
            <Icon name="chevronLeft" size={20} />
            {backLabel}
          </button>
        )}
        {onClose && <IconButton icon="close" label={t('common.close')} variant="filled" onClick={close} />}
      </header>

      <div className="room-hero">
        <div className="room-hero__title">
          <h1 id={`room-${room}-title`}>{summary.name}</h1>
          {area !== null && <span className="room-hero__area tabular">{formatNumber(area)} m²</span>}
        </div>
        {summary.temperature ? (
          <motion.div className="room-hero__climate" layout>
            <div className="room-hero__temp tabular">{formatTemp(summary.temperature.value)}</div>
            <div className="room-hero__meta">
              <span className="room-hero__source">
                <Icon name="thermo" size={15} />
                {t(`room.source.${summary.temperature.source}`)}
              </span>
              {summary.humidity && (
                <span className="room-hero__humidity tabular">
                  <Icon name="drop" size={15} />
                  {t('room.humidity', { value: formatPercent(summary.humidity.value) })}
                </span>
              )}
              <span className="room-hero__updated">{formatSince(summary.temperature.updated)}</span>
            </div>
          </motion.div>
        ) : (
          thermostats.length === 0 && <p className="room-hero__none">{t('room.noTemperature')}</p>
        )}
      </div>

      {all.length === 0 && (
        <EmptyState
          icon="link"
          title={t('room.empty.title')}
          action={
            <Button
              onClick={() => {
                selectRoom(null);
                setSection('settings');
              }}
            >
              {t('room.empty.action')}
            </Button>
          }
        >
          {t('room.empty.body')}
        </EmptyState>
      )}

      {/* Heating and lights side by side; a tile grows into its full control, and what follows glides along. */}
      <LayoutGroup id={`room-${room}`}>
        <RoomControls room={room} thermostats={thermostats} lights={summary.lights} />
        <motion.div layout="position" className="room-panel__rest">
          {summary.scenes.length > 0 && (
            <Section title={t('room.scenes')}>
              <ScenesStrip scenes={summary.scenes} />
            </Section>
          )}

          {summary.players.length > 0 && (
            <Section title={t('room.music')}>
              <div className="player-stack">
                {summary.players.map((p) => (
                  <PlayerCard key={p.entityId} mapped={p} compact />
                ))}
              </div>
            </Section>
          )}

          {all.length > 0 && (
            <Section title={t('room.devices')}>
              <DeviceList entities={all} />
            </Section>
          )}

          {summary.humidity && summary.humidity.value >= 70 && (
            <p className="hint">
              <Icon name="drop" size={14} /> {t('room.highHumidity', { value: formatPercent(summary.humidity.value) })}
            </p>
          )}
        </motion.div>
      </LayoutGroup>
    </article>
  );
}
