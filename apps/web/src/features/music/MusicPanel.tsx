import type { HassEntity, MappedEntity } from '@thuis/shared';
import { motion } from 'motion/react';
import { useMemo } from 'react';
import { Button, EmptyState, Section } from '../../components/ui';
import { useEntityStates, useMappedEntities } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { PanelTitle } from '../shell/PanelTitle';
import { groupOf } from './actions';
import { PlayerCard } from './PlayerCard';
import { SPRING } from '../../lib/motion';
import { useT } from '../../i18n';

const RANK: Record<string, number> = { playing: 0, buffering: 1, paused: 2, on: 3, idle: 4, off: 5, unavailable: 9 };

/** One entry per Sonos group (coordinator) plus every ungrouped player. */
export function usePlayerGroups() {
  const players = useMappedEntities({ role: 'media_player' });
  const ids = useMemo(() => players.map((p) => p.entityId), [players]);
  const states = useEntityStates(ids);
  return useMemo(() => {
    const seen = new Set<string>();
    const groups: Array<{ coordinator: MappedEntity; members: string[]; state: HassEntity | undefined }> = [];
    for (const p of players) {
      const st = states[p.entityId];
      const members = groupOf(st);
      const coordinatorId = members[0] ?? p.entityId;
      // A member is shown inside its coordinator's card when that coordinator is mapped too.
      const coordinator = players.find((x) => x.entityId === coordinatorId) ?? p;
      if (seen.has(coordinator.entityId)) continue;
      seen.add(coordinator.entityId);
      groups.push({ coordinator, members, state: states[coordinator.entityId] });
    }
    return groups.sort((a, b) => (RANK[a.state?.state ?? 'unavailable'] ?? 6) - (RANK[b.state?.state ?? 'unavailable'] ?? 6));
  }, [players, states]);
}

export function MusicPanel() {
  const t = useT();
  const groups = usePlayerGroups();
  const setSection = useUi((s) => s.setSection);
  const playing = groups.filter((g) => g.state?.state === 'playing').length;
  const available = groups.filter((g) => g.state && g.state.state !== 'unavailable');
  const unavailable = groups.filter((g) => !g.state || g.state.state === 'unavailable');

  return (
    <div className="section-panel">
      <PanelTitle
        title={t('music.title')}
        subtitle={groups.length ? (playing ? t('music.groupsPlaying', { count: playing }) : t('music.nothingPlaying')) : undefined}
      />
      {!groups.length && (
        <EmptyState
          icon="speaker"
          title={t('music.noSpeakers')}
          action={<Button onClick={() => setSection('settings')}>{t('music.toSettings')}</Button>}
        >
          {t('music.noSpeakersHelp')}
        </EmptyState>
      )}
      <div className="player-stack">
        {available.map((g) => (
          <motion.div key={g.coordinator.entityId} layout transition={SPRING}>
            <PlayerCard mapped={g.coordinator} />
          </motion.div>
        ))}
      </div>
      {unavailable.length > 0 && (
        <Section title={t('music.unavailable')}>
          <div className="player-stack">
            {unavailable.map((g) => (
              <PlayerCard key={g.coordinator.entityId} mapped={g.coordinator} compact />
            ))}
          </div>
        </Section>
      )}
    </div>
  );
}
