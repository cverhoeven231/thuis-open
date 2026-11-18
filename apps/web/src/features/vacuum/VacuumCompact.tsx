import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { IconButton } from '../../components/ui';
import { useT } from '../../i18n';
import { useCanControl } from '../../state/hooks';
import { useUi } from '../../state/ui';
import { headline, primaryAction, subline, useVacuum, vacuumAction } from './model';

export function VacuumCompact() {
  const t = useT();
  const v = useVacuum();
  const setSection = useUi((s) => s.setSection);
  const canControl = useCanControl();
  const [busy, setBusy] = useState(false);
  if (!v) return null;
  const primary = primaryAction(v);
  const active = v.state === 'cleaning' || v.state === 'returning';
  return (
    <div className={`quick-row${active ? ' is-active tone-sage' : ''}${v.error ? ' tone-danger' : ''}`}>
      <button type="button" className="quick-row__main" onClick={() => setSection('vacuum')}>
        <span className="quick-row__icon">
          <Icon name={v.error ? 'warning' : 'vacuum'} size={22} />
        </span>
        <span className="quick-row__text">
          <strong>{v.error ? `${v.name}: ${v.error}` : `${v.name} · ${headline(v).toLowerCase()}`}</strong>
          <span className="tabular">{subline(v)}</span>
        </span>
      </button>
      {primary && (
        <IconButton
          icon={primary.icon}
          label={
            primary.action === 'vacuum.start' && v.state !== 'paused'
              ? t('vacuum.compact.start', { name: v.name })
              : t('vacuum.compact.action', { action: primary.label, name: v.name })
          }
          variant={active ? 'filled' : 'primary'}
          pending={busy}
          disabled={!canControl || v.state === 'unavailable'}
          onClick={async () => {
            setBusy(true);
            await vacuumAction(v, primary.action, primary.next);
            setBusy(false);
          }}
        />
      )}
    </div>
  );
}
