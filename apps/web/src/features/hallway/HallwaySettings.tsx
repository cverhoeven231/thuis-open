import { PRESENCE_MAX_PEOPLE, PRESENCE_NAME_MAX, type PresencePerson, type PresenceSetup } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { Button, IconButton, Notice, Section } from '../../components/ui';
import { useT } from '../../i18n';
import { toast, useApp } from '../../state/store';
import { api, apiErrorText } from '../settings/api';
import { HALLWAY_QUERY, hallwayUrl } from './model';

/** Settings → Hallway screen: who is on it, whom they follow, and the address for the screen. */
export function HallwaySettings() {
  const t = useT();
  const session = useApp((s) => s.session);
  const [setup, setSetup] = useState<PresenceSetup | null>(null);
  const [people, setPeople] = useState<PresencePerson[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .presence()
      .then((loaded) => {
        setSetup(loaded);
        setPeople(loaded.people);
      })
      .catch((e: unknown) => setError(apiErrorText(e)));
  }, []);

  if (error) return <Notice tone="danger" title={t('hallway.settings.loadFailed')}>{error}</Notice>;
  if (!setup) return <p className="section__description">{t('common.loading')}</p>;

  const change = (index: number, patch: Partial<PresencePerson>) => setPeople(people.map((p, i) => (i === index ? { ...p, ...patch } : p)));
  const follow = (index: number, entityId: string | null) => {
    const name = people[index]!.name || (setup.available.find((a) => a.entityId === entityId)?.name.slice(0, PRESENCE_NAME_MAX) ?? '');
    change(index, { entityId, name });
  };
  const dirty = JSON.stringify(people) !== JSON.stringify(setup.people);
  const complete = people.every((p) => p.name.trim());

  const save = async () => {
    setSaving(true);
    try {
      const saved = await api.savePresence(people);
      setSetup(saved);
      setPeople(saved.people);
      toast('success', t('hallway.settings.saved'));
    } catch (e) {
      toast('error', t('hallway.settings.saveFailed'), apiErrorText(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <Section title={t('hallway.settings.people')} description={t('hallway.settings.peopleText')} anchor="gangscherm">
        {people.map((p, i) => (
          <div key={p.id || `new-${i}`} className="hallway-person">
            <label className="select select--grow">
              {t('hallway.settings.name')}
              <input value={p.name} maxLength={PRESENCE_NAME_MAX} onChange={(e) => change(i, { name: e.target.value })} />
            </label>
            <label className="select select--grow">
              {t('hallway.settings.follows')}
              <select value={p.entityId ?? ''} onChange={(e) => follow(i, e.target.value || null)}>
                <option value="">{t('hallway.settings.byHand')}</option>
                {p.entityId && !setup.available.some((a) => a.entityId === p.entityId) && (
                  <option value={p.entityId}>{t('hallway.settings.gone', { entity: p.entityId })}</option>
                )}
                {setup.available.map((a) => (
                  <option key={a.entityId} value={a.entityId}>
                    {a.name} ({a.entityId})
                  </option>
                ))}
              </select>
            </label>
            <IconButton icon="trash" label={t('hallway.settings.remove', { name: p.name })} onClick={() => setPeople(people.filter((_, j) => j !== i))} />
          </div>
        ))}
        <div className="transfer__actions">
          <Button icon="plus" disabled={people.length >= PRESENCE_MAX_PEOPLE} onClick={() => setPeople([...people, { id: '', name: '', entityId: null }])}>
            {t('hallway.settings.add')}
          </Button>
          <Button variant="primary" disabled={!dirty || !complete || saving} onClick={() => void save()}>
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        </div>
      </Section>
      <Section title={t('hallway.settings.screen')} description={t('hallway.settings.screenText')}>
        <code className="hallway-address">{hallwayUrl(document.baseURI, session)}</code>
        <div>
          <a className="btn btn--secondary btn--md hallway-open" href={`./${HALLWAY_QUERY}`} target="_blank" rel="noreferrer">
            {t('hallway.settings.open')}
          </a>
        </div>
      </Section>
    </>
  );
}
