import { motion } from 'motion/react';
import { Icon } from '../../components/Icon';
import { StatusDot } from '../../components/ui';
import { t as translate, useT, type TFunction } from '../../i18n';
import { useNow } from '../../lib/environment';
import { formatSince } from '../../lib/format';
import { useRemote } from '../../state/hooks';
import { useApp, type AppState } from '../../state/store';
import { useUi } from '../../state/ui';
import { ENTER } from '../../lib/motion';

export interface ConnectionView {
  tone: 'ok' | 'warn' | 'danger' | 'idle' | 'demo';
  label: string;
  detail?: string;
  pulse: boolean;
}

export function connectionView(s: Pick<AppState, 'socket' | 'status' | 'hasSnapshot'>, t: TFunction = translate): ConnectionView {
  if (s.socket !== 'open') {
    return s.hasSnapshot
      ? { tone: 'danger', label: t('app.connection.noConnection'), detail: t('app.connection.serverUnreachable'), pulse: s.socket === 'connecting' }
      : { tone: 'idle', label: t('app.connection.connecting'), pulse: true };
  }
  const st = s.status;
  if (!st) return { tone: 'idle', label: t('app.connection.connecting'), pulse: true };
  const demo = st.mode === 'demo';
  switch (st.ha) {
    case 'connected':
      return demo
        ? { tone: 'demo', label: t('common.demo'), detail: t('app.connection.demoDetail'), pulse: false }
        : {
            tone: 'ok',
            label: t('app.connection.connected'),
            detail: st.haVersion ? t('app.connection.haVersion', { version: st.haVersion }) : undefined,
            pulse: false,
          };
    case 'connecting':
      return { tone: 'warn', label: t('app.connection.haConnecting'), pulse: true };
    case 'disconnected':
      return { tone: 'danger', label: demo ? t('app.connection.demoFault') : t('app.connection.haUnreachable'), detail: st.message, pulse: true };
    case 'auth_failed':
      return { tone: 'danger', label: t('app.connection.authFailed'), detail: t('app.connection.authFailedDetail'), pulse: false };
    case 'unconfigured':
      return { tone: 'warn', label: t('app.connection.unconfigured'), detail: t('app.connection.unconfiguredDetail'), pulse: false };
  }
}

function useConnectionView() {
  const t = useT();
  const socket = useApp((s) => s.socket);
  const status = useApp((s) => s.status);
  const hasSnapshot = useApp((s) => s.hasSnapshot);
  return connectionView({ socket, status, hasSnapshot }, t);
}

export function ConnectionDot({ className = '' }: { className?: string }) {
  const v = useConnectionView();
  if (v.tone === 'ok') return null;
  return (
    <span className={className}>
      <StatusDot tone={v.tone} pulse={v.pulse} />
    </span>
  );
}

/** Compact status shown over the 3D view. Tapping opens the settings. */
export function ConnectionPill() {
  const t = useT();
  const v = useConnectionView();
  const setSection = useUi((s) => s.setSection);
  const selectRoom = useUi((s) => s.selectRoom);
  return (
    <motion.button
      type="button"
      layout
      className={`conn-pill conn-pill--${v.tone}`}
      onClick={() => {
        selectRoom(null);
        setSection('settings');
      }}
      aria-label={t('app.connection.pillLabel', { status: v.detail ? `${v.label}, ${v.detail}` : v.label })}
    >
      <StatusDot tone={v.tone} pulse={v.pulse} />
      <span className="conn-pill__label">{v.label}</span>
      {v.tone === 'demo' && <span className="conn-pill__detail">{v.detail}</span>}
    </motion.button>
  );
}

/**
 * "Remote": always visible while Thuis is used from outside the home
 * network, so it's clear the lamps you switch are at home, not here.
 */
export function RemotePill() {
  const t = useT();
  const remote = useRemote();
  const openSettings = useUi((s) => s.openSettings);
  if (!remote) return null;
  return (
    <button
      type="button"
      className="remote-pill"
      onClick={() => openSettings('afstand')}
      aria-label={t('app.connection.remoteLabel')}
    >
      <Icon name="globe" size={15} />
      {t('app.connection.remote')}
    </button>
  );
}

/** Shown above controls whenever readings may be outdated; controls are disabled meanwhile. */
export function StaleBanner() {
  const t = useT();
  const v = useConnectionView();
  const lastUpdateAt = useApp((s) => s.lastUpdateAt);
  const stale = useApp((s) => s.hasSnapshot && !(s.socket === 'open' && s.status?.ha === 'connected'));
  const now = useNow(15_000);
  if (!stale) return null;
  return (
    <motion.div
      className="stale-banner"
      role="status"
      initial={{ opacity: 0, transform: 'translateY(-6px)' }}
      animate={{ opacity: 1, transform: 'translateY(0px)' }}
      transition={ENTER}
    >
      <Icon name="offline" size={20} />
      <div>
        <strong>{v.label}</strong>
        <span>{t('app.connection.stale', { since: formatSince(lastUpdateAt, now.getTime()) })}</span>
      </div>
    </motion.div>
  );
}
