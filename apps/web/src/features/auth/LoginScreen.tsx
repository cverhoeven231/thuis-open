import type { SessionInfo } from '@thuis/shared';
import { motion } from 'motion/react';
import { useState, type FormEvent } from 'react';
import { t as translate, useT } from '../../i18n';
import { SPRING_SHEET } from '../../lib/motion';

function guessDeviceName() {
  const ua = navigator.userAgent;
  if (/iPad|Macintosh/.test(ua) && navigator.maxTouchPoints > 1) return 'iPad';
  if (/iPhone/.test(ua)) return 'iPhone';
  if (/Android/.test(ua)) return 'Android';
  if (/Mac/.test(ua)) return 'Mac';
  if (/Windows/.test(ua)) return 'Windows';
  return translate('app.login.browser');
}

type LoginError = { kind: 'wrong' } | { kind: 'unreachable' } | { kind: 'tooMany'; minutes: number };

export function LoginScreen({ onSuccess }: { onSuccess: (info: SessionInfo) => void }) {
  const t = useT();
  const [passcode, setPasscode] = useState('');
  const [deviceName, setDeviceName] = useState(guessDeviceName);
  const [error, setError] = useState<LoginError | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!passcode || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('api/login', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode, deviceName: deviceName.trim() || undefined }),
      });
      if (res.status === 429) {
        const wait = Number(res.headers.get('retry-after') ?? 0);
        setError({ kind: 'tooMany', minutes: Math.max(1, Math.ceil(wait / 60)) });
      } else if (!res.ok) {
        setError({ kind: 'wrong' });
      } else {
        onSuccess((await res.json()) as SessionInfo);
        return;
      }
    } catch {
      setError({ kind: 'unreachable' });
    }
    setBusy(false);
    setPasscode('');
  }

  const errorText = !error
    ? null
    : error.kind === 'tooMany'
      ? t('app.login.tooMany', { count: error.minutes })
      : error.kind === 'wrong'
        ? t('app.login.wrongCode')
        : t('errors.http.unreachable');

  return (
    <main className="login">
      <motion.form
        className="login__card"
        onSubmit={submit}
        initial={{ opacity: 0, transform: 'translateY(16px) scale(0.98)' }}
        animate={{ opacity: 1, transform: 'translateY(0px) scale(1)' }}
        transition={SPRING_SHEET}
      >
        <h1 className="login__title">{t('app.name')}</h1>
        <p className="login__lead">{t('app.login.lead')}</p>
        <label className="field">
          <span className="field__label">{t('app.login.code')}</span>
          <motion.input
            className="field__input field__input--code"
            type="password"
            inputMode="text"
            autoComplete="current-password"
            autoFocus
            value={passcode}
            onChange={(e) => setPasscode(e.target.value)}
            // Wrong code: a short shake on the field, feedback for the attempt.
            animate={
              error
                ? { transform: ['translateX(0px)', 'translateX(-8px)', 'translateX(8px)', 'translateX(-5px)', 'translateX(5px)', 'translateX(0px)'] }
                : { transform: 'translateX(0px)' }
            }
            transition={{ duration: 0.36, ease: 'easeOut' }}
            aria-invalid={!!error}
            aria-describedby={error ? 'login-error' : undefined}
          />
        </label>
        <label className="field">
          <span className="field__label">{t('app.login.deviceName')}</span>
          <input className="field__input" value={deviceName} maxLength={40} onChange={(e) => setDeviceName(e.target.value)} />
        </label>
        {errorText && (
          <p id="login-error" className="login__error" role="alert">
            {errorText}
          </p>
        )}
        <button className="btn btn--primary btn--lg login__submit" type="submit" disabled={!passcode || busy} aria-busy={busy}>
          {busy ? t('app.login.checking') : t('app.login.submit')}
        </button>
        <p className="login__hint">{t('app.login.hint')}</p>
      </motion.form>
    </main>
  );
}
