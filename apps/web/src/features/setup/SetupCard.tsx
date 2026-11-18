import { hasDrawing, planRooms } from '@thuis/shared';
import { useState } from 'react';
import { Icon } from '../../components/Icon';
import { Button } from '../../components/ui';
import { useT, type TKey } from '../../i18n';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';

const HIDDEN_KEY = 'thuis.setupHidden';

function readHidden(): boolean {
  try {
    return localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    return false;
  }
}

function writeHidden(hidden: boolean) {
  try {
    if (hidden) localStorage.setItem(HIDDEN_KEY, '1');
    else localStorage.removeItem(HIDDEN_KEY);
  } catch {
    // Private mode: the card simply comes back next time.
  }
}

export type SetupStepId = 'connect' | 'plan' | 'devices';

export interface SetupStep {
  id: SetupStepId;
  done: boolean;
}

/** Where a new home stands: Home Assistant connected, a floor plan with rooms, devices chosen. */
export function setupSteps(input: { connected: boolean; plan: Parameters<typeof hasDrawing>[0]; mapped: number }): SetupStep[] {
  return [
    { id: 'connect', done: input.connected },
    { id: 'plan', done: hasDrawing(input.plan) && planRooms(input.plan).length > 0 },
    { id: 'devices', done: input.mapped > 0 },
  ];
}

const TEXT: Record<SetupStepId, { title: TKey; body: TKey; action?: TKey }> = {
  connect: { title: 'setup.connect.title', body: 'setup.connect.body' },
  plan: { title: 'setup.plan.title', body: 'setup.plan.body', action: 'setup.plan.action' },
  devices: { title: 'setup.devices.title', body: 'setup.devices.body', action: 'setup.devices.action' },
};

/**
 * The first-run checklist on the home screen (live mode, at home): connect
 * Home Assistant, draw the floor plan, choose the devices. Each step that can
 * be done now opens where it's done (the plan doesn't need Home Assistant);
 * the card goes away once everything is set up, or when it's hidden on this
 * device after devices were chosen.
 */
export function SetupCard() {
  const t = useT();
  const status = useApp((s) => s.status);
  const plan = useApp((s) => s.plan);
  const mapped = useApp((s) => s.mapping.entities.length);
  const openPlanner = useUi((s) => s.openPlanner);
  const openSettings = useUi((s) => s.openSettings);
  const [hidden, setHidden] = useState(readHidden);

  const steps = setupSteps({ connected: status?.ha === 'connected', plan, mapped });
  const next = steps.find((s) => !s.done);
  // Hiding only counts once devices are chosen: without them the home screen has nothing else to offer.
  if (!next || (hidden && mapped > 0)) return null;
  const doneCount = steps.filter((s) => s.done).length;

  const act = (id: SetupStepId) => {
    if (id === 'plan') openPlanner();
    else if (id === 'devices') openSettings('apparaten');
  };

  return (
    <section className="widget setup" aria-labelledby="setup-title">
      <header className="setup__head">
        <div>
          <h2 className="widget__title" id="setup-title">
            {t('setup.title')}
          </h2>
          <p className="setup__lead">{t('setup.progress', { done: doneCount, total: steps.length })}</p>
        </div>
        {mapped > 0 && (
          <button
            type="button"
            className="text-btn setup__hide"
            onClick={() => {
              writeHidden(true);
              setHidden(true);
            }}
          >
            {t('setup.hide')}
          </button>
        )}
      </header>
      <ol className="setup__steps">
        {steps.map((step, i) => {
          const text = TEXT[step.id];
          const current = step.id === next.id;
          // The plan can be drawn before Home Assistant is connected; devices need it.
          const canAct = !step.done && !!text.action && (step.id !== 'devices' || steps[0]!.done);
          return (
            <li key={step.id} className={`setup__step${step.done ? ' is-done' : ''}${current ? ' is-current' : ''}`}>
              <span className="setup__mark" aria-hidden="true">
                {step.done ? <Icon name="check" size={14} strokeWidth={2.6} /> : i + 1}
              </span>
              <div className="setup__text">
                <strong>
                  {t(text.title)}
                  {step.done && <span className="sr-only"> · {t('setup.done')}</span>}
                </strong>
                {current && <p>{t(text.body)}</p>}
                {canAct && (
                  <Button variant={current ? 'primary' : 'secondary'} size="sm" onClick={() => act(step.id)}>
                    {t(text.action!)}
                  </Button>
                )}
              </div>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
