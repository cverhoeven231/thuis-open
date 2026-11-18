import type { AutomationInfo, MappedEntity } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { Toggle } from '../../components/Toggle';
import { Section } from '../../components/ui';
import { useT } from '../../i18n';
import { formatSince } from '../../lib/format';
import { runCommand } from '../../state/commands';
import { displayName, useCanControl, useEntity, useMappedEntities } from '../../state/hooks';
import { socket } from '../../state/socket';

/**
 * Rules that run in Home Assistant (say, heating down at night): what each
 * does, when it last ran, and a switch. The rules themselves are made in
 * Home Assistant.
 */
export function RulesSection() {
  const t = useT();
  const rules = useMappedEntities({ role: 'automation' });
  if (!rules.length) return null;
  return (
    <Section title={t('climate.rules.title')} description={t('climate.rules.description')}>
      <ul className="device-list rule-list">
        {rules.map((r) => (
          <RuleRow key={r.entityId} mapped={r} />
        ))}
      </ul>
    </Section>
  );
}

function useDescription(entityId: string): string | null {
  const [description, setDescription] = useState<string | null>(null);
  useEffect(() => {
    let current = true;
    void socket.request({ kind: 'automation_info', entityId }).then((res) => {
      if (current && res.ok) setDescription((res.data as AutomationInfo).description || null);
    });
    return () => {
      current = false;
    };
  }, [entityId]);
  return description;
}

function RuleRow({ mapped }: { mapped: MappedEntity }) {
  const t = useT();
  const { entity, pending } = useEntity(mapped.entityId);
  const canControl = useCanControl();
  const description = useDescription(mapped.entityId);
  const name = displayName(mapped, entity);
  const on = entity?.state === 'on';
  const unavailable = !entity || entity.state === 'unavailable';
  const lastRun = entity?.attributes.last_triggered;

  const toggle = (next: boolean) =>
    runCommand(
      { action: next ? 'automation.turn_on' : 'automation.turn_off', entityIds: [mapped.entityId] },
      { label: name, patches: { [mapped.entityId]: { state: next ? 'on' : 'off' } }, confirmWindowMs: 6000 },
    );

  return (
    <li className={`rule-row${on ? '' : ' is-off'}`}>
      <div className="rule-row__text">
        <strong>{name}</strong>
        {description && <p>{description}</p>}
        <span className="rule-row__meta">
          {unavailable
            ? t('climate.rules.unavailable')
            : !on
              ? t('climate.rules.off')
              : typeof lastRun === 'string'
                ? t('climate.rules.lastRun', { when: formatSince(lastRun) })
                : t('climate.rules.neverRun')}
        </span>
      </div>
      <Toggle checked={on} onChange={toggle} label={t('climate.rules.toggle', { name })} pending={pending} disabled={!canControl || unavailable} />
    </li>
  );
}
