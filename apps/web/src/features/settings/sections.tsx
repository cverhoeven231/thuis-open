import { friendlyName, numericState, type DeviceSession } from '@thuis/shared';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { Toggle } from '../../components/Toggle';
import { BatteryLevel, Button, Notice, Section, Segmented, StatusDot } from '../../components/ui';
import { LANGUAGES, useLang, useLangStore, useT, type LangPref, type TFunction } from '../../i18n';
import { rich } from '../../i18n/rich';
import { isStandalone, useLayoutMode, useNow, useResolvedTheme, wakeLockSupported } from '../../lib/environment';
import { formatSince, formatTime } from '../../lib/format';
import { DEFAULT_SITE, nextSunChange } from '../../lib/sun';
import { useEntityStates, useMappedEntities, useMode, useRooms, useWeather } from '../../state/hooks';
import { dismissToast, setState, toast, useApp } from '../../state/store';
import { usePrefs, useUi } from '../../state/ui';
import { connectionView } from '../shell/ConnectionPill';
import { api } from './api';

export function ConnectionSection() {
  const t = useT();
  const socket = useApp((s) => s.socket);
  const status = useApp((s) => s.status);
  const hasSnapshot = useApp((s) => s.hasSnapshot);
  const version = useApp((s) => s.serverVersion);
  const mode = useMode();
  const view = connectionView({ socket, status, hasSnapshot }, t);
  const [fault, setFault] = useState<'none' | 'disconnect' | 'command_failures'>('none');

  return (
    <Section anchor="verbinding">
      <div className={`conn-card conn-card--${view.tone}`}>
        <StatusDot tone={view.tone} pulse={view.pulse} />
        <div className="conn-card__text">
          <strong>{view.label}</strong>
          <span>
            {view.detail ?? (mode === 'live' ? t('settings.connection.live') : '')}
            {status?.since ? t('settings.connection.since', { since: formatSince(status.since) }) : ''}
          </span>
        </div>
        {mode === 'live' && (status?.ha === 'auth_failed' || status?.ha === 'disconnected') && (
          <Button
            size="sm"
            icon="refresh"
            onClick={() =>
              api
                .reconnect()
                .then(() => toast('info', t('settings.connection.reconnecting')))
                .catch(() => toast('error', t('settings.connection.reconnectFailed')))
            }
          >
            {t('settings.connection.reconnect')}
          </Button>
        )}
      </div>
      {status?.ha === 'auth_failed' && (
        <Notice tone="danger" title={t('settings.connection.tokenRefused')}>
          {t('settings.connection.tokenRefusedText')}
        </Notice>
      )}
      {status?.ha === 'unconfigured' && (
        <Notice tone="warn" title={t('settings.connection.unconfigured')}>
          {t('settings.connection.unconfiguredText')}
        </Notice>
      )}
      {mode === 'demo' && (
        <div className="demo-tools" data-setting="storing">
          <p className="section__description">{t('settings.connection.demoText')}</p>
          <Segmented
            size="sm"
            label={t('settings.connection.fault')}
            value={fault}
            onChange={(f) => {
              setFault(f);
              api.demoFault(f).catch(() => toast('error', t('settings.connection.faultFailed')));
            }}
            options={[
              { value: 'none', label: t('settings.connection.faultNone') },
              { value: 'disconnect', label: t('settings.connection.faultDisconnect') },
              { value: 'command_failures', label: t('settings.connection.faultCommands') },
            ]}
          />
        </div>
      )}
      <dl className="facts" data-setting="versies">
        <div>
          <dt>{t('settings.connection.mode')}</dt>
          <dd>{mode === 'demo' ? t('settings.connection.modeDemo') : mode === 'live' ? t('settings.connection.modeLive') : '–'}</dd>
        </div>
        <div>
          <dt>Home Assistant</dt>
          <dd>{status?.haVersion ?? '–'}</dd>
        </div>
        <div>
          <dt>{t('settings.connection.server')}</dt>
          <dd>{version ?? '–'}</dd>
        </div>
      </dl>
    </Section>
  );
}

export function BatterySection() {
  const t = useT();
  const rooms = useRooms();
  const batteries = useMappedEntities({ role: 'battery' });
  const all = useMappedEntities();
  const devices = useApp((s) => s.devices);
  const ids = useMemo(() => batteries.map((b) => b.entityId), [batteries]);
  const states = useEntityStates(ids);
  if (!batteries.length) {
    return (
      <Section anchor="batterijen">
        <p className="section__description">{t('settings.batteries.empty')}</p>
      </Section>
    );
  }
  const rows = batteries
    .map((b) => {
      const owner = all.find((e) => e.deviceId && e.deviceId === b.deviceId && e.role !== 'battery');
      const device = b.deviceId ? devices[b.deviceId] : undefined;
      return {
        id: b.entityId,
        name: owner?.label || device?.name || friendlyName(states[b.entityId], b.entityId),
        room: b.room ?? owner?.room ?? null,
        level: numericState(states[b.entityId]),
        unavailable: states[b.entityId]?.state === 'unavailable',
      };
    })
    .sort((a, b) => (a.level ?? 101) - (b.level ?? 101));
  return (
    <Section anchor="batterijen">
      <ul className="device-list">
        {rows.map((r) => (
          <li key={r.id} className={`device-row${r.unavailable ? ' is-unavailable' : ''}`}>
            <span className="device-row__icon">
              <Icon name="battery" size={18} />
            </span>
            <span className="device-row__text">
              <strong>{r.name}</strong>
              <span>{r.room ? (rooms.find((x) => x.id === r.room)?.name ?? r.room) : t('common.wholeHome')}</span>
            </span>
            {r.unavailable ? (
              <span className="device-row__status is-warn">{t('settings.batteries.unavailable')}</span>
            ) : (
              <BatteryLevel level={r.level} />
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
}

function themeHint(t: TFunction, resolved: 'light' | 'dark', site: { latitude: number; longitude: number } | null, now: Date): string {
  const next = nextSunChange(now, site ?? DEFAULT_SITE);
  const switchTo =
    resolved === 'light'
      ? next
        ? t('settings.display.darkAt', { time: formatTime(next) })
        : t('settings.display.dark')
      : next
        ? t('settings.display.lightAt', { time: formatTime(next) })
        : t('settings.display.light');
  const where = site ? '' : ` ${t('settings.display.noLocation')}`;
  return `${t('settings.display.themeAuto')} ${switchTo}${where}`;
}

export function DisplaySection() {
  const t = useT();
  const { theme, quality, keepAwake, site, setTheme, setQuality, setKeepAwake } = usePrefs();
  const langPref = useLangStore((s) => s.pref);
  const setLangPref = useLangStore((s) => s.setPref);
  const lang = useLang();
  const resolved = useResolvedTheme();
  const now = useNow(60_000);
  // Phones show no 3D home, so its settings don't apply there.
  const threeD = useLayoutMode() !== 'phone';
  return (
    <Section>
      <div className="settings-row" data-setting="taal">
        <span>
          {t('settings.display.language')}
          {langPref === 'auto' ? (
            <small>{t('settings.display.languageAuto', { language: LANGUAGES.find((l) => l.id === lang)?.name ?? lang })}</small>
          ) : null}
        </span>
        <Segmented<LangPref>
          size="sm"
          label={t('settings.display.language')}
          value={langPref}
          onChange={setLangPref}
          // Each language in its own name, so it can be found whichever language is showing.
          options={[{ value: 'auto', label: t('settings.display.auto') }, ...LANGUAGES.map((l) => ({ value: l.id, label: l.name }))]}
        />
      </div>
      <div className="settings-row" data-setting="thema">
        <span>
          {t('settings.display.theme')}
          {theme === 'auto' ? <small>{themeHint(t, resolved, site, now)}</small> : null}
        </span>
        <Segmented
          size="sm"
          label={t('settings.display.theme')}
          value={theme}
          onChange={setTheme}
          options={[
            { value: 'auto', label: t('settings.display.auto') },
            { value: 'light', label: t('settings.display.themeLight') },
            { value: 'dark', label: t('settings.display.themeDark') },
          ]}
        />
      </div>
      {threeD && (
        <div className="settings-row" data-setting="kwaliteit">
          <span>{t('settings.display.quality')}</span>
          <Segmented
            size="sm"
            label={t('settings.display.quality')}
            value={quality}
            onChange={setQuality}
            options={[
              { value: 'auto', label: t('settings.display.auto') },
              { value: 'low', label: t('settings.display.qualityLow') },
              { value: 'high', label: t('settings.display.qualityHigh') },
            ]}
          />
        </div>
      )}
      <div className="settings-row" data-setting="scherm">
        <span>
          {t('settings.display.keepAwake')}
          <small>{wakeLockSupported() ? t('settings.display.keepAwakeHint') : t('settings.display.keepAwakeUnsupported')}</small>
        </span>
        <Toggle checked={keepAwake} onChange={setKeepAwake} label={t('settings.display.keepAwake')} disabled={!wakeLockSupported()} />
      </div>
      {threeD && <AmbienceSettings />}
    </Section>
  );
}

/** Weather and time of day in the 3D surroundings, and a way to try other conditions. */
function AmbienceSettings() {
  const t = useT();
  const ambience = usePrefs((s) => s.ambience);
  const setAmbience = usePrefs((s) => s.setAmbience);
  const weather = useWeather();
  return (
    <>
      <div className="settings-row" data-setting="omgeving">
        <span>
          {t('settings.display.ambience')}
          <small>{weather ? t('settings.display.ambienceWeather') : t('settings.display.ambienceSun')}</small>
        </span>
        <Toggle checked={ambience} onChange={setAmbience} label={t('settings.display.ambience')} />
      </div>
    </>
  );
}

export function InstallSection() {
  const t = useT();
  const standalone = isStandalone();
  const secure = window.isSecureContext;
  const tags = {
    b: (c: ReactNode) => <strong>{c}</strong>,
    share: (c: ReactNode) => (
      <>
        <strong>{c}</strong> <Icon name="link" size={14} />
      </>
    ),
  };
  return (
    <Section anchor="beginscherm">
      {standalone ? (
        <p className="settings-ok">
          <Icon name="check" size={16} /> {t('settings.install.standalone')}
        </p>
      ) : (
        <ol className="steps">
          <li>{rich(t('settings.install.stepIos'), tags)}</li>
          <li>{rich(t('settings.install.stepAndroid'), tags)}</li>
          <li>{t('settings.install.stepPair')}</li>
        </ol>
      )}
      {!secure && (
        <Notice tone="warn" title={t('settings.install.noHttps')}>
          {t('settings.install.noHttpsText')}
        </Notice>
      )}
      <p className="section__description">{t('settings.install.wall')}</p>
    </Section>
  );
}

export function SessionsSection() {
  const t = useT();
  const session = useApp((s) => s.session);
  const [sessions, setSessions] = useState<DeviceSession[] | null>(null);
  const load = () => {
    api
      .sessions()
      .then(setSessions)
      .catch(() => setSessions([]));
  };
  useEffect(() => {
    if (session?.authRequired) load();
  }, [session?.authRequired]);
  if (!session?.authRequired) {
    return (
      <Section anchor="toegang">
        <p className="section__description">{session?.ingress ? t('settings.access.ingress') : t('settings.access.noCode')}</p>
      </Section>
    );
  }
  return (
    <Section title={t('settings.access.title')} anchor="toegang">
      <ul className="device-list">
        {(sessions ?? []).map((s) => (
          <li key={s.id} className="device-row">
            <span className="device-row__icon">
              <Icon name="lock" size={18} />
            </span>
            <span className="device-row__text">
              <strong>
                {s.name}
                {s.current && <span className="tag">{t('settings.access.thisDevice')}</span>}
                {s.remote && <span className="tag tag--remote">{t('settings.access.remote')}</span>}
              </strong>
              <span>{t('settings.access.lastSeen', { since: formatSince(s.lastSeenAt) })}</span>
            </span>
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                api
                  .revokeSession(s.id)
                  .then(() => (s.current ? window.location.reload() : load()))
                  .catch(() => toast('error', t('settings.access.revokeFailed')))
              }
            >
              {s.current ? t('settings.access.signOut') : t('settings.access.revoke')}
            </Button>
          </li>
        ))}
      </ul>
      <Button
        variant="ghost"
        icon="lock"
        onClick={() =>
          api
            .logout()
            .finally(() => setState((st) => ({ session: st.session ? { ...st.session, authenticated: false } : null })))
        }
      >
        {t('settings.access.signOutThis')}
      </Button>
    </Section>
  );
}

/** Settings → Coming soon: what's planned, without buttons that do nothing. */
export function LaterSection() {
  const t = useT();
  const energy = useApp((s) => s.capabilities?.energy ?? 'unconfigured');
  return (
    <Section anchor="binnenkort" description={t('settings.later.description')}>
      <ul className="later-list">
        <li data-setting="energie">
          <Icon name="bolt" size={18} />
          <div>
            <strong>{t('settings.later.energy')}</strong>
            <span>{energy === 'unconfigured' ? t('settings.later.energyText') : t('settings.later.energyAvailable')}</span>
          </div>
        </li>
        <li data-setting="standen">
          <Icon name="sparkle" size={18} />
          <div>
            <strong>{t('settings.later.modes')}</strong>
            <span>{t('settings.later.modesText')}</span>
          </div>
        </li>
      </ul>
    </Section>
  );
}

const DEV_TAPS = 7;

/** "Version": tapped seven times in a row, it switches on the developer options (like Android's build number). */
function VersionRow() {
  const t = useT();
  const version = useApp((s) => s.serverVersion);
  const devMode = usePrefs((s) => s.devMode);
  const setDevMode = usePrefs((s) => s.setDevMode);
  const taps = useRef({ count: 0, at: 0 });
  // One hint at a time: each new count replaces the previous one.
  const hint = useRef<string | null>(null);
  const showHint = (tone: 'info' | 'success', title: string, detail: string) => {
    if (hint.current) dismissToast(hint.current);
    hint.current = toast(tone, title, detail);
  };
  const where = t('settings.about.devWhere', { group: t('settings.groups.developer.title') });
  const tap = () => {
    if (devMode) {
      showHint('info', t('settings.about.devAlreadyOn'), where);
      return;
    }
    const now = Date.now();
    taps.current = { count: now - taps.current.at < 1500 ? taps.current.count + 1 : 1, at: now };
    const left = DEV_TAPS - taps.current.count;
    if (left <= 0) {
      setDevMode(true);
      taps.current = { count: 0, at: 0 };
      showHint('success', t('settings.about.devOn'), where);
    } else if (left <= 3) {
      showHint('info', t('settings.about.tapsLeft', { count: left }), t('settings.about.tapsLeftDetail'));
    }
  };
  return (
    <dl className="facts">
      <div>
        <dt>{t('settings.about.version')}</dt>
        <dd>
          <button type="button" className="version-tap" onClick={tap}>
            {t('app.name')} {version ?? '–'}
          </button>
        </dd>
      </div>
    </dl>
  );
}

export function AboutSection() {
  const t = useT();
  return (
    <Section anchor="versie" description={t('app.tagline')}>
      <VersionRow />
    </Section>
  );
}

/** Settings → Developer (only after unlocking): test tools that change nothing in the home. */
export function DeveloperSection() {
  const t = useT();
  const setDevMode = usePrefs((s) => s.setDevMode);
  const ambience = usePrefs((s) => s.ambience);
  const previousSection = useUi((s) => s.previousSection);
  const setSection = useUi((s) => s.setSection);
  const openLab = useUi((s) => s.setSkyLabOpen);
  return (
    <Section>
      <div className="settings-row" data-setting="omgeving-testen">
        <span>
          {t('settings.developer.skyLab')}
          <small>
            {ambience
              ? t('settings.developer.skyLabHint')
              : t('settings.developer.skyLabOff', { setting: t('settings.display.ambience'), group: t('settings.groups.display.title') })}
          </small>
        </span>
        <Button
          size="sm"
          icon="sun"
          disabled={!ambience}
          onClick={() => {
            setSection(previousSection);
            openLab(true);
          }}
        >
          {t('settings.developer.open')}
        </Button>
      </div>
      <div className="settings-row" data-setting="ontwikkelaarsopties">
        <span>
          {t('settings.developer.options')}
          <small>{t('settings.developer.optionsHint', { group: t('settings.groups.about.title') })}</small>
        </span>
        <Toggle checked onChange={(on) => !on && setDevMode(false)} label={t('settings.developer.options')} />
      </div>
    </Section>
  );
}
