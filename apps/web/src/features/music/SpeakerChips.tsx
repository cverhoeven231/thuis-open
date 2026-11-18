import { mediaCaps } from '@thuis/shared';
import { useMemo, useState } from 'react';
import { Icon } from '../../components/Icon';
import { displayName, useCanControl, useEntityStates, useMappedEntities } from '../../state/hooks';
import { useT } from '../../i18n';
import { addSpeakers, removeSpeaker, speakerToggle } from './actions';

/**
 * Where this group plays: one chip per speaker, a tap adds it to the music or
 * takes it out at once. `group` is the coordinator first.
 */
export function SpeakerChips({ group }: { group: string[] }) {
  const t = useT();
  const players = useMappedEntities({ role: 'media_player' });
  const ids = useMemo(() => players.map((p) => p.entityId), [players]);
  const states = useEntityStates(ids);
  const canControl = useCanControl();
  const [busy, setBusy] = useState<string | null>(null);

  const speakers = players.filter((p) => group.includes(p.entityId) || mediaCaps(states[p.entityId]).grouping);
  if (speakers.length < 2) return null;
  const nameOf = (id: string) => displayName(players.find((p) => p.entityId === id), states[id], null);
  const reachable = (id: string) => !!states[id] && states[id]!.state !== 'unavailable';
  const addable = speakers.map((p) => p.entityId).filter((id) => !group.includes(id) && reachable(id));

  const run = async (key: string, action: () => Promise<unknown>) => {
    setBusy(key);
    await action();
    setBusy(null);
  };

  return (
    <div className="speaker-chips" role="group" aria-label={t('music.speakers.playsIn')}>
      <span className="speaker-chips__label">{t('music.speakers.playsIn')}</span>
      <div className="speaker-chips__row">
        {speakers.map((p) => {
          const id = p.entityId;
          const name = nameOf(id);
          const selected = group.includes(id);
          const toggle = speakerToggle(group, id);
          const st = states[id];
          // Playing something else: tapping takes it away from that music.
          const elsewhere = !selected && st?.state === 'playing';
          const offline = !reachable(id);
          return (
            <button
              key={id}
              type="button"
              className={`chip chip--music is-interactive${selected ? ' is-selected' : ''}${toggle === 'none' ? ' is-fixed' : ''}${busy === id ? ' is-pending' : ''}`}
              aria-pressed={selected}
              disabled={!canControl || offline || toggle === 'none' || !!busy}
              title={
                offline
                  ? t('music.unavailable')
                  : elsewhere
                    ? t('music.speakers.elsewhere')
                    : toggle === 'none'
                      ? t('music.speakers.playsHere')
                      : undefined
              }
              onClick={() =>
                void run(id, () => (toggle === 'add' ? addSpeakers(group, [id], name) : removeSpeaker(group, id, name)))
              }
            >
              <Icon name={selected ? 'check' : 'plus'} size={15} strokeWidth={2.6} />
              {name}
              {elsewhere && <Icon name="music" size={13} className="speaker-chips__elsewhere" />}
              {offline && <span className="sr-only"> {t('music.speakers.unavailable')}</span>}
            </button>
          );
        })}
        {addable.length > 1 && (
          <button
            type="button"
            className={`chip chip--music is-interactive speaker-chips__all${busy === 'all' ? ' is-pending' : ''}`}
            disabled={!canControl || !!busy}
            onClick={() => void run('all', () => addSpeakers(group, addable, t('music.speakers.everywhere')))}
          >
            {t('music.speakers.everywhere')}
          </button>
        )}
      </div>
    </div>
  );
}
