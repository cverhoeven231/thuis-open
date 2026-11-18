import type { DeviceSession, RemoteStatus } from '@thuis/shared';
import { useEffect, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { Button, Notice, Section } from '../../components/ui';
import { useT } from '../../i18n';
import { rich } from '../../i18n/rich';
import { dateFormat, formatSince } from '../../lib/format';
import { useRemote } from '../../state/hooks';
import { setState, toast, useApp } from '../../state/store';
import { api, apiErrorText } from './api';

const CONSOLE = 'https://login.tailscale.com/admin';
const DATE: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'long', year: 'numeric' };
const B = { b: (c: ReactNode) => <strong>{c}</strong> };

/**
 * Remote access: Thuis from outside the home network through Tailscale. At home
 * this shows how far the setup is and the devices paired remotely (with a way
 * to sign them out); on a remote device, what does and doesn't work there.
 */
export function RemoteSection() {
  return useRemote() ? <OnRemoteDevice /> : <AtHome />;
}

function OnRemoteDevice() {
  const t = useT();
  const session = useApp((s) => s.session);
  return (
    <>
      <Section anchor="afstand">
        <Notice tone="info" icon="globe" title={t('settings.remote.onRemote')}>
          {t('settings.remote.onRemoteText')}
        </Notice>
      </Section>
      {session?.sessionId && (
        <Section title={t('settings.remote.thisDevice')} anchor="afstand-apparaat">
          <p className="section__description">
            {rich(t('settings.remote.pairedAs', { name: session.deviceName ?? t('settings.access.thisDevice') }), B)}
          </p>
          <Button
            variant="ghost"
            icon="logout"
            onClick={() =>
              api.logout().finally(() =>
                setState((st) => ({
                  session: st.session ? { ...st.session, authenticated: false } : null,
                })),
              )
            }
          >
            {t('settings.access.signOutThis')}
          </Button>
          <p className="section__description">{t('settings.remote.lostPhone')}</p>
        </Section>
      )}
    </>
  );
}

function AtHome() {
  const t = useT();
  const [status, setStatus] = useState<RemoteStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [devices, setDevices] = useState<DeviceSession[] | null>(null);

  const loadDevices = () =>
    api
      .sessions()
      .then((list) => setDevices(list.filter((s) => s.remote)))
      .catch(() => setDevices([]));

  // Follow the setup while this screen is open: quickly while something is pending.
  const state = status?.state;
  useEffect(() => {
    let alive = true;
    let timer = 0;
    const poll = () =>
      api
        .remote()
        .then((s) => {
          if (!alive) return;
          setStatus(s);
          setError(null);
          if (s.state !== 'unavailable' && s.state !== 'running') timer = window.setTimeout(poll, 4000);
        })
        .catch((e: unknown) => alive && setError(apiErrorText(e)));
    void poll();
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [state === 'running']);
  useEffect(() => {
    void loadDevices();
  }, []);

  return (
    <>
      <Section anchor="afstand">
        {error && !status && (
          <Notice tone="danger" title={t('settings.remote.statusFailed')}>
            {error}
          </Notice>
        )}
        {status && <Setup status={status} />}
      </Section>

      <Section title={t('settings.remote.devices')} anchor="afstand-apparaten">
        {devices && devices.length === 0 && <p className="section__description">{t('settings.remote.noDevices')}</p>}
        {devices && devices.length > 0 && (
          <>
            <ul className="device-list">
              {devices.map((d) => (
                <li key={d.id} className="device-row">
                  <span className="device-row__icon">
                    <Icon name="globe" size={18} />
                  </span>
                  <span className="device-row__text">
                    <strong>{d.name}</strong>
                    <span>{t('settings.access.lastSeen', { since: formatSince(d.lastSeenAt) })}</span>
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() =>
                      api
                        .revokeSession(d.id)
                        .then(() => {
                          toast('success', t('settings.remote.signedOut', { name: d.name }));
                          return loadDevices();
                        })
                        .catch(() => toast('error', t('settings.remote.signOutFailed')))
                    }
                  >
                    {t('settings.access.signOut')}
                  </Button>
                </li>
              ))}
            </ul>
            <Button
              variant="ghost"
              icon="logout"
              onClick={() =>
                api
                  .signOutRemote()
                  .then(({ count }) => {
                    toast('success', t('settings.remote.signedOutCount', { count }));
                    return loadDevices();
                  })
                  .catch(() => toast('error', t('settings.remote.signOutFailed')))
              }
            >
              {t('settings.remote.signOutAll')}
            </Button>
          </>
        )}
        <p className="section__description">{t('settings.remote.signOutNote')}</p>
      </Section>
    </>
  );
}

function Setup({ status }: { status: RemoteStatus }) {
  const t = useT();
  switch (status.state) {
    case 'unavailable':
      return (
        <>
          <p className="section__description">{rich(t('settings.remote.intro'), B)}</p>
          <ol className="steps">
            <li>{rich(t('settings.remote.enableStep'), B)}</li>
            <li>{t('settings.remote.comeBack')}</li>
          </ol>
        </>
      );
    case 'starting':
      return (
        <p className="settings-progress" role="status">
          <span className="scene-spinner__ring" aria-hidden="true" /> {t('settings.remote.starting')}
          {status.message ? ` (${status.message})` : ''}
        </p>
      );
    case 'needs_login':
      return (
        <>
          <p className="section__description">{t('settings.remote.needsLogin')}</p>
          <ol className="steps">
            <li>{t('settings.remote.noAccount')}</li>
            <li>
              {status.loginUrl ? (
                <a className="btn btn--primary btn--sm" href={status.loginUrl} target="_blank" rel="noopener noreferrer">
                  {t('settings.remote.addToTailscale')}
                </a>
              ) : (
                <span>{status.message ?? t('settings.remote.waitingForLink')}</span>
              )}
            </li>
            <li>{t('settings.remote.sameAccount')}</li>
          </ol>
          {status.message && status.loginUrl && <p className="section__description">{status.message}</p>}
        </>
      );
    case 'needs_https':
      return (
        <>
          <Notice tone="info" title={t('settings.remote.httpsTitle')}>
            {t('settings.remote.httpsText')}
          </Notice>
          <ol className="steps">
            <li>
              {rich(t('settings.remote.httpsOpen'), {
                link: (c) => (
                  <a href={`${CONSOLE}/dns`} target="_blank" rel="noopener noreferrer">
                    {c}
                  </a>
                ),
              })}
            </li>
            <li>{rich(t('settings.remote.httpsEnable'), B)}</li>
            <li>{t('settings.remote.httpsThen')}</li>
          </ol>
        </>
      );
    case 'running':
      return <Running status={status} />;
    case 'error':
      return (
        <Notice tone="danger" title={t('settings.remote.errorTitle')}>
          {t('settings.remote.errorText', { message: status.message ?? t('errors.http.unknown') })}
        </Notice>
      );
  }
}

function Running({ status }: { status: RemoteStatus }) {
  const t = useT();
  const url = status.url ?? '';
  const expiry = status.keyExpiry ? new Date(status.keyExpiry) : null;
  return (
    <>
      <p className="settings-ok">
        <Icon name="check" size={16} /> {t('settings.remote.running')}
      </p>
      <div className="remote-url">
        <code>{url.replace(/\/$/, '')}</code>
        <Button
          size="sm"
          variant="secondary"
          icon="copy"
          onClick={() =>
            navigator.clipboard
              .writeText(url)
              .then(() => toast('success', t('settings.remote.copied')))
              .catch(() => toast('error', t('settings.remote.copyFailed')))
          }
        >
          {t('settings.remote.copy')}
        </Button>
      </div>
      <ol className="steps">
        <li>{t('settings.remote.stepInstall')}</li>
        <li>{t('settings.remote.stepOpen')}</li>
        <li>{rich(t('settings.remote.stepHomeScreen'), B)}</li>
        <li>{t('settings.remote.stepPair')}</li>
      </ol>
      {expiry && (
        <Notice tone="warn" title={t('settings.remote.expiry', { date: dateFormat(DATE).format(expiry) })}>
          {rich(t('settings.remote.expiryText', { host: status.hostname ?? 'thuis' }), {
            ...B,
            link: (c) => (
              <a href={`${CONSOLE}/machines`} target="_blank" rel="noopener noreferrer">
                {c}
              </a>
            ),
          })}
        </Notice>
      )}
    </>
  );
}
