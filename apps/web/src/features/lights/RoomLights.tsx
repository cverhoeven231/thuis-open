import { type MappedEntity, type RoomId } from '@thuis/shared';
import { type CSSProperties } from 'react';
import { Icon } from '../../components/Icon';
import { PillSlider } from '../../components/PillSlider';
import { Toggle } from '../../components/Toggle';
import { useT } from '../../i18n';
import { LightRow } from './LightRow';
import { useRoomLightsControl } from './useRoomLightsControl';

/**
 * Room-level light control (all lights at once) followed by the individual
 * lights; `listOnly` leaves out the room-level part (the room tile has it).
 */
export function RoomLights({ room, lights, listOnly }: { room: RoomId; lights: MappedEntity[]; listOnly?: boolean }) {
  const t = useT();
  const c = useRoomLightsControl(room, lights);
  const { on, available, dimmable, avg, glow, canControl, pending, label } = c;

  if (lights.length < 2 || listOnly) {
    return (
      <div className="light-list">
        {lights.map((l) => (
          <LightRow key={l.entityId} mapped={l} room={room} />
        ))}
      </div>
    );
  }

  return (
    <div className="room-lights" style={{ '--lamp': glow } as CSSProperties}>
      <div className="room-lights__master">
        <div className="room-lights__text">
          <strong>{t('lights.allLights')}</strong>
          <span>{on.length ? t('lights.onOf', { on: on.length, total: available.length }) : t('lights.allOff')}</span>
        </div>
        <Toggle
          checked={on.length > 0}
          tone="light"
          size="lg"
          label={t(on.length ? 'lights.turnOff' : 'lights.turnOn', { name: label })}
          disabled={!canControl || !available.length}
          pending={pending}
          onChange={c.toggle}
        />
      </div>
      {dimmable.length > 0 && (
        <PillSlider
          size="lg"
          label={t('lights.roomBrightness')}
          value={avg}
          valueText={on.length ? `${avg}%` : t('common.off')}
          fill={glow}
          icon={<Icon name="sun" size={20} />}
          disabled={!canControl}
          onChange={c.dim}
          onCommit={c.commitBrightness}
        />
      )}
      <div className="light-list">
        {lights.map((l) => (
          <LightRow key={l.entityId} mapped={l} room={room} />
        ))}
      </div>
    </div>
  );
}
