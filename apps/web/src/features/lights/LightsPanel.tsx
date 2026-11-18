import { useMemo } from 'react';
import { Button, EmptyState, Section } from '../../components/ui';
import { useT } from '../../i18n';
import { useCanControl, useEntityStates, useMappedEntities, useRooms } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { PanelTitle } from '../shell/PanelTitle';
import { setLightsOn } from './actions';
import { LightRow } from './LightRow';
import { RoomLights } from './RoomLights';

export function LightsPanel() {
  const t = useT();
  const lights = useMappedEntities({ role: 'light' });
  const ids = useMemo(() => lights.map((l) => l.entityId), [lights]);
  const states = useEntityStates(ids);
  const canControl = useCanControl();
  const setSection = useUi((s) => s.setSection);
  const on = ids.filter((id) => states[id]?.state === 'on');
  const rooms = useRooms();
  const unassigned = lights.filter((l) => !l.room || !rooms.some((r) => r.id === l.room));

  return (
    <div className="section-panel">
      <PanelTitle
        title={t('lights.title')}
        subtitle={lights.length ? (on.length ? t('lights.someOn', { on: on.length, total: lights.length }) : t('lights.allAreOff')) : undefined}
        action={
          on.length > 0 ? (
            <Button icon="power" disabled={!canControl} onClick={() => void setLightsOn(on, false, t('lights.allLights'))}>
              {t('lights.allOff')}
            </Button>
          ) : undefined
        }
      />
      {!lights.length && (
        <EmptyState
          icon="bulb"
          title={t('lights.empty.title')}
          action={<Button onClick={() => setSection('settings')}>{t('lights.empty.action')}</Button>}
        >
          {t('lights.empty.body')}
        </EmptyState>
      )}
      {rooms.map(({ id: room, name }) => {
        const roomLights = lights.filter((l) => l.room === room);
        if (!roomLights.length) return null;
        return (
          <Section key={room} title={name}>
            <RoomLights room={room} lights={roomLights} />
          </Section>
        );
      })}
      {unassigned.length > 0 && (
        <Section title={t('common.noRoom')}>
          <div className="light-list">
            {unassigned.map((l) => (
              <LightRow key={l.entityId} mapped={l} />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
