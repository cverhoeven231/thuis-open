import type { MappedEntity } from '@thuis/shared';
import { useState } from 'react';
import { Chip } from '../../components/ui';
import { useT } from '../../i18n';
import { runCommand } from '../../state/commands';
import { displayName, useCanControl, useEntityStates } from '../../state/hooks';

/** Existing Home Assistant scenes (e.g. Hue scenes). Scenes are stateless, so we only show the call result. */
export function ScenesStrip({ scenes }: { scenes: MappedEntity[] }) {
  const t = useT();
  const states = useEntityStates(scenes.map((s) => s.entityId));
  const canControl = useCanControl();
  const [busy, setBusy] = useState<string | null>(null);
  return (
    <div className="chip-row" role="group" aria-label={t('room.scenes')}>
      {scenes.map((s) => {
        const entity = states[s.entityId];
        const name = displayName(s, entity, s.room);
        const unavailable = !entity || entity.state === 'unavailable';
        return (
          <Chip
            key={s.entityId}
            icon="sparkle"
            tone="light"
            pending={busy === s.entityId}
            disabled={!canControl || unavailable}
            onClick={async () => {
              setBusy(s.entityId);
              await runCommand({ action: 'scene.turn_on', entityIds: [s.entityId] }, { label: t('room.scene', { name }) });
              setBusy(null);
            }}
          >
            {name}
          </Chip>
        );
      })}
    </div>
  );
}
