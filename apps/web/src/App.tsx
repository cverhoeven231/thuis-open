import type { SessionInfo } from '@thuis/shared';
import { useEffect, useState } from 'react';
import { LoginScreen } from './features/auth/LoginScreen';
import { HallwayScreen } from './features/hallway/HallwayScreen';
import { isHallwayView } from './features/hallway/model';
import { AppShell } from './features/shell/AppShell';
import { useThemeEffect, useWakeLockEffect } from './lib/environment';
import { useLangEffect, useT } from './i18n';
import { startOverlayJanitor } from './state/commands';
import { socket } from './state/socket';
import { setState, useApp } from './state/store';

async function fetchSession(): Promise<SessionInfo | null> {
  const res = await fetch('api/session', { credentials: 'same-origin', cache: 'no-store' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  return (await res.json()) as SessionInfo;
}

export function App() {
  const session = useApp((s) => s.session);
  const loading = useApp((s) => s.sessionLoading);
  const t = useT();
  // Whether the server answered at all: the text is chosen at render time, in the current language.
  const [unreachable, setUnreachable] = useState(false);
  useThemeEffect();
  useWakeLockEffect();
  useLangEffect();

  useEffect(() => {
    let cancelled = false;
    const load = () =>
      fetchSession()
        .then((info) => {
          if (cancelled) return;
          setUnreachable(false);
          setState({ session: info, sessionLoading: false });
        })
        .catch(() => {
          if (cancelled) return;
          setUnreachable(true);
          setState({ sessionLoading: false });
          window.setTimeout(load, 5000);
        });
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  const authed = !!session && (!session.authRequired || session.authenticated);

  useEffect(() => {
    if (!authed) return;
    socket.start(() => setState((s) => ({ session: s.session ? { ...s.session, authenticated: false } : s.session })));
    const janitor = startOverlayJanitor();
    return () => {
      window.clearInterval(janitor);
      socket.stop();
    };
  }, [authed]);

  if (loading) return <div className="boot" aria-busy="true" />;
  if (!session) {
    return (
      <div className="boot boot--error" role="alert">
        <strong>{t('app.boot.noConnection')}</strong>
        <p>{navigator.onLine ? (unreachable ? t('errors.http.unreachable') : t('app.boot.loadFailed')) : t('errors.http.offline')}</p>
        <p className="muted">{t('app.boot.note')}</p>
      </div>
    );
  }
  if (!authed) return <LoginScreen onSuccess={(info) => setState({ session: info })} />;
  return isHallwayView(window.location.search) ? <HallwayScreen /> : <AppShell />;
}
