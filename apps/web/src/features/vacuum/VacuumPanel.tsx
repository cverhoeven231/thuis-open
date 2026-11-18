import { attr, friendlyName, vacuumCaps, type RoomId } from '@thuis/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { Button, Chip, EmptyState, Notice, Section, Segmented, SyncMark } from '../../components/ui';
import { useLayoutMode, useReducedMotionPref } from '../../lib/environment';
import { currentLocale, useT, type TFunction, type TKey } from '../../i18n';
import { formatNumber, formatSince } from '../../lib/format';
import { ENTER, EXIT, SPRING } from '../../lib/motion';
import { runCommand } from '../../state/commands';
import { useCanControl, useEntity, useMode, useRooms } from '../../state/hooks';
import { useApp } from '../../state/store';
import { useUi } from '../../state/ui';
import { artworkUrl } from '../music/actions';
import { PanelTitle } from '../shell/PanelTitle';
import {
  CLEANING_MODE,
  CLEANING_MODE_SHORT,
  FAN_LEVELS,
  FAN_SPEED,
  MOP_INTENSITY,
  MOP_LEVELS,
  MOP_MODE,
  MOP_MODE_LEVELS,
} from './labels';
import {
  formatHours,
  headline,
  primaryAction,
  selectOption,
  subline,
  useCleanableRooms,
  useVacuum,
  vacuumAction,
  type VacuumModel,
  type VacuumSetting,
} from './model';
import { RobotGlyph } from './RobotGlyph';

export function VacuumPanel() {
  const t = useT();
  const v = useVacuum();
  const setSection = useUi((s) => s.setSection);
  const settingsRef = useRef<HTMLDivElement>(null);
  const dockRef = useRef<HTMLDivElement>(null);
  // Without the 3D home (phone), the robot's own map is the map: right under the controls.
  const phone = useLayoutMode() === 'phone';
  if (!v) {
    return (
      <div className="section-panel">
        <PanelTitle title={t('vacuum.title')} />
        <EmptyState icon="vacuum" title={t('vacuum.empty.title')} action={<Button onClick={() => setSection('settings')}>{t('vacuum.empty.action')}</Button>}>
          {t('vacuum.empty.body')}
        </EmptyState>
      </div>
    );
  }
  const scrollTo = (el: HTMLElement | null) => el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  return (
    <div className="section-panel vac-panel">
      <PanelTitle title={t('vacuum.title')} subtitle={v.name} />
      <VacuumStatus />
      <ControlBar onSettings={() => scrollTo(settingsRef.current)} onDock={() => scrollTo(dockRef.current)} />
      {phone && <VacuumMap />}
      <div ref={settingsRef} className="vac-anchor">
        <CleaningSettings />
      </div>
      <div ref={dockRef} className="vac-anchor">
        <DockParts />
      </div>
      <Maintenance />
      {!phone && <VacuumMap />}
      <Totals />
      <OtherDetails />
      <PositionNote />
    </div>
  );
}

// --- status -----------------------------------------------------------------------------

export function VacuumStatus() {
  const t = useT();
  const v = useVacuum()!;
  const { pending, confirmedAt } = useEntity(v.mapped.entityId);
  const mode = useMode();
  const busy = v.state === 'cleaning' || v.state === 'returning' || v.state === 'paused';
  const tone = v.error ? 'danger' : v.state === 'cleaning' || v.state === 'returning' ? 'active' : v.state === 'unavailable' ? 'off' : 'idle';
  const stats: Array<{ value: string; unit: string; label: string }> = [];
  if (busy) {
    if (v.area !== null) stats.push({ value: formatNumber(v.area, 0), unit: 'm²', label: t('vacuum.statusCard.done') });
    if (v.minutes !== null) stats.push({ value: formatNumber(v.minutes, 0), unit: 'min', label: t('vacuum.statusCard.elapsed') });
    if (v.battery !== null) stats.push({ value: String(Math.round(v.battery)), unit: '%', label: t('vacuum.statusCard.battery') });
  }
  return (
    <div className={`vac-status vac-status--${tone}`}>
      <div className="vac-status__main">
        <RobotGlyph progress={busy ? v.progress : null} tone={tone} battery={busy ? null : v.battery} />
        <div className="vac-status__text">
          <strong className="vac-status__headline">
            <span>{headline(v)}</span>
            <SyncMark pending={pending} confirmedAt={confirmedAt} />
          </strong>
          {subline(v) && <span className="vac-status__sub tabular">{subline(v)}</span>}
        </div>
      </div>
      {stats.length > 0 && (
        <dl className="vac-stats">
          {stats.map((s) => (
            <div key={s.label}>
              <dd className="tabular">
                {s.value}
                <small>{s.unit}</small>
              </dd>
              <dt>{s.label}</dt>
            </div>
          ))}
        </dl>
      )}
      <AnimatePresence initial={false}>
        {(v.error || v.dockError) && (
          <motion.div
            className="vac-status__notice"
            initial={{ opacity: 0, height: 0 }}
            animate={{ opacity: 1, height: 'auto', transition: ENTER }}
            exit={{ opacity: 0, height: 0, transition: EXIT }}
          >
            {v.error && (
              <Notice tone="danger" title={v.error}>
                {t('vacuum.statusCard.errorHelp', { name: v.name })}
              </Notice>
            )}
            {v.dockError && <Notice tone="warn" title={t('vacuum.statusCard.dockError', { error: v.dockError })} />}
          </motion.div>
        )}
      </AnimatePresence>
      {mode === 'demo' && busy && <p className="vac-status__sim">{t('vacuum.statusCard.simulated')}</p>}
    </div>
  );
}

// --- control bar -----------------------------------------------------------------------

/** A reported key as text from one of the label tables; unknown keys as they are. */
function named(t: TFunction, table: Record<string, TKey>, key: string): string {
  const found = table[key];
  return found ? t(found) : key;
}

function modeSummary(t: TFunction, v: VacuumModel): { icon: IconName; label: string } | null {
  const mode = v.mode?.value;
  if (mode) return { icon: mode === 'mop' ? 'mop' : mode === 'vacuum' ? 'vacuum' : 'vacMop', label: named(t, { ...CLEANING_MODE, ...CLEANING_MODE_SHORT }, mode) };
  const fan = attr<string>(v.entity, 'fan_speed');
  if (fan) return { icon: 'vacuum', label: named(t, FAN_SPEED, fan) };
  return null;
}

function ControlBar({ onSettings, onDock }: { onSettings: () => void; onDock: () => void }) {
  const t = useT();
  const v = useVacuum()!;
  const canControl = useCanControl();
  const target = useUi((s) => s.vacuumTarget);
  const setTarget = useUi((s) => s.setVacuumTarget);
  const picked = useUi((s) => s.vacuumRooms);
  const clearPicked = useUi((s) => s.clearVacuumRooms);
  const cleanable = useCleanableRooms();
  const reduced = useReducedMotionPref();
  const [busy, setBusy] = useState<string | null>(null);
  const caps = vacuumCaps(v.entity);
  const unavailable = v.state === 'unavailable';
  const disabled = !canControl || unavailable;
  const working = v.state === 'cleaning' || v.state === 'returning' || v.state === 'paused';
  const canPick = !working && cleanable.length > 0;
  const rooms = target === 'rooms' && canPick ? picked.filter((r) => cleanable.includes(r)) : [];
  const primary = primaryAction(v);
  const summary = modeSummary(t, v);
  const hasDockSection = v.parts.length > 0 || !!v.dockError || v.consumables.length > 0;

  const act = async (key: string, run: () => Promise<{ ok: boolean }>) => {
    setBusy(key);
    const res = await run();
    setBusy(null);
    return res;
  };

  const start = async () => {
    if (rooms.length) {
      const res = await act('go', () =>
        runCommand(
          { action: 'vacuum.clean_rooms', entityIds: [v.mapped.entityId], data: { rooms } },
          { label: v.name, patches: { [v.mapped.entityId]: { state: 'cleaning' } }, confirmWindowMs: 60_000 },
        ),
      );
      if (res.ok) clearPicked();
      return;
    }
    if (primary) await act('go', () => vacuumAction(v, primary.action, primary.next));
  };

  // The big button: start (whole home or the picked rooms), pause, or continue.
  const pickMissing = target === 'rooms' && canPick && rooms.length === 0;
  const goLabel = working ? (primary?.label ?? '') : pickMissing ? t('vacuum.bar.pickRooms') : t('vacuum.bar.start');
  const goIcon: IconName = primary?.icon === 'pause' ? 'pause' : 'play';
  const goDisabled = disabled || (!working && (pickMissing || (!rooms.length && !primary))) || (working && !primary);
  const goCaption = working
    ? null
    : rooms.length
      ? t('vacuum.bar.roomCount', { count: rooms.length })
      : target === 'all' || !canPick
        ? t('common.wholeHome')
        : null;

  // Right: back to the dock, stop on the way, or the dock itself.
  let side: { label: string; icon: IconName; onClick: () => void; pending?: boolean; disabled?: boolean; alert?: boolean } | null = null;
  if (v.state === 'returning' && caps.stop) {
    side = { label: t('vacuum.bar.stop'), icon: 'stop', pending: busy === 'stop', disabled, onClick: () => void act('stop', () => vacuumAction(v, 'vacuum.stop', 'idle')) };
  } else if (v.state !== 'docked' && caps.returnHome) {
    side = { label: t('vacuum.bar.toDock'), icon: 'dock', pending: busy === 'dock', disabled, onClick: () => void act('dock', () => vacuumAction(v, 'vacuum.return_to_base', 'returning')) };
  } else if (v.state === 'docked') {
    side = { label: t('vacuum.bar.dock'), icon: 'dock', disabled: !hasDockSection, alert: !!v.dockError || v.parts.some((p) => p.problem), onClick: onDock };
  }

  return (
    <section className="vac-bar" aria-label={t('vacuum.bar.label')}>
      {canPick && (
        <div className="vac-bar__target">
          <Segmented
            label={t('vacuum.bar.whatToClean')}
            value={target}
            onChange={setTarget}
            disabled={disabled}
            options={[
              { value: 'all', label: t('common.wholeHome') },
              { value: 'rooms', label: t('common.rooms') },
            ]}
          />
          <AnimatePresence initial={false}>
            {target === 'rooms' && (
              <motion.div
                className="vac-bar__rooms"
                initial={reduced ? { opacity: 0 } : { opacity: 0, height: 0 }}
                animate={reduced ? { opacity: 1 } : { opacity: 1, height: 'auto', transition: SPRING }}
                exit={reduced ? { opacity: 0 } : { opacity: 0, height: 0, transition: EXIT }}
              >
                <RoomPicker rooms={cleanable} disabled={disabled} />
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      )}
      <div className="vac-bar__actions">
        <button type="button" className="vac-bar__side" onClick={onSettings} disabled={!summary} aria-label={summary ? t('vacuum.bar.settingsWith', { value: summary.label }) : t('common.settings')}>
          <span className="vac-bar__side-icon">
            <Icon name={summary?.icon ?? 'settings'} size={22} />
          </span>
          <span className="vac-bar__side-label">{summary?.label ?? t('common.settings')}</span>
        </button>
        <div className="vac-bar__go-wrap">
          <button
            type="button"
            className={`vac-bar__go${busy === 'go' ? ' is-pending' : ''}`}
            onClick={() => void start()}
            disabled={goDisabled}
            aria-busy={busy === 'go' || undefined}
            aria-label={goCaption ? `${goLabel}: ${goCaption}` : goLabel}
          >
            {working && v.progress !== null && <ProgressRing value={v.progress} />}
            <Icon name={goIcon} size={30} />
          </button>
          <span className="vac-bar__go-label">
            {goLabel}
            {goCaption && <small>{goCaption}</small>}
          </span>
        </div>
        {side ? (
          <button type="button" className="vac-bar__side" onClick={side.onClick} disabled={side.disabled} aria-busy={side.pending || undefined}>
            <span className={`vac-bar__side-icon${side.pending ? ' is-pending' : ''}`}>
              <Icon name={side.icon} size={22} />
              {side.alert && <span className="vac-bar__alert" aria-label={t('vacuum.bar.dockAlert')} />}
            </span>
            <span className="vac-bar__side-label">{side.label}</span>
          </button>
        ) : (
          <span className="vac-bar__side" aria-hidden="true" />
        )}
      </div>
      <SecondaryActions disabled={disabled} />
    </section>
  );
}

function ProgressRing({ value }: { value: number }) {
  const r = 38;
  const c = 2 * Math.PI * r;
  return (
    <svg className="vac-bar__ring" viewBox="0 0 84 84" aria-hidden="true">
      <circle cx="42" cy="42" r={r} className="vac-bar__ring-track" />
      <motion.circle
        cx="42"
        cy="42"
        r={r}
        className="vac-bar__ring-fill"
        strokeDasharray={c}
        initial={false}
        animate={{ strokeDashoffset: c * (1 - Math.min(100, Math.max(0, value)) / 100) }}
        transition={{ type: 'spring', duration: 0.6, bounce: 0 }}
        transform="rotate(-90 42 42)"
      />
    </svg>
  );
}

function RoomPicker({ rooms, disabled }: { rooms: RoomId[]; disabled: boolean }) {
  const t = useT();
  const picked = useUi((s) => s.vacuumRooms);
  const toggle = useUi((s) => s.toggleVacuumRoom);
  const layout = useLayoutMode();
  const placed = useRooms();
  const roomName = (id: RoomId) => placed.find((r) => r.id === id)?.name ?? id;
  return (
    <div className="vac-rooms">
      <p className="vac-rooms__hint">{layout === 'phone' ? t('vacuum.bar.pickHintPhone') : t('vacuum.bar.pickHint')}</p>
      <div className="chip-row" role="group" aria-label={t('common.rooms')}>
        {rooms.map((room) => (
          <Chip key={room} tone="sage" selected={picked.includes(room)} disabled={disabled} icon={picked.includes(room) ? 'check' : undefined} onClick={() => toggle(room)}>
            {roomName(room)}
          </Chip>
        ))}
      </div>
    </div>
  );
}

function SecondaryActions({ disabled }: { disabled: boolean }) {
  const t = useT();
  const v = useVacuum()!;
  const caps = vacuumCaps(v.entity);
  const [busy, setBusy] = useState<string | null>(null);
  const act = async (action: Parameters<typeof vacuumAction>[1], next?: string) => {
    setBusy(action);
    await vacuumAction(v, action, next);
    setBusy(null);
  };
  const buttons: ReactNode[] = [];
  if (caps.locate) {
    buttons.push(
      <Button key="locate" size="sm" variant="ghost" icon="target" disabled={disabled} pending={busy === 'vacuum.locate'} onClick={() => void act('vacuum.locate')}>
        {t('vacuum.secondary.locate')}
      </Button>,
    );
  }
  if (caps.cleanSpot && (v.state === 'idle' || v.state === 'paused' || v.state === 'docked')) {
    buttons.push(
      <Button key="spot" size="sm" variant="ghost" icon="spot" disabled={disabled} pending={busy === 'vacuum.clean_spot'} onClick={() => void act('vacuum.clean_spot', 'cleaning')}>
        {t('vacuum.secondary.spot')}
      </Button>,
    );
  }
  if (caps.stop && (v.state === 'cleaning' || v.state === 'paused')) {
    buttons.push(
      <Button key="stop" size="sm" variant="ghost" icon="stop" disabled={disabled} pending={busy === 'vacuum.stop'} onClick={() => void act('vacuum.stop', 'idle')}>
        {t('vacuum.secondary.stop')}
      </Button>,
    );
  }
  return buttons.length ? <div className="vac-secondary">{buttons}</div> : null;
}

// --- cleaning settings ---------------------------------------------------------------------

function CleaningSettings() {
  const t = useT();
  const v = useVacuum()!;
  const canControl = useCanControl();
  const caps = vacuumCaps(v.entity);
  const disabled = !canControl || v.state === 'unavailable';
  const fan = attr<string>(v.entity, 'fan_speed') ?? null;
  const mode = v.mode?.value ?? null;
  const mops = mode !== 'vacuum';
  const vacuums = mode !== 'mop';
  const fanLevels = FAN_LEVELS.filter((l) => caps.fanSpeeds.includes(l));
  const rows: ReactNode[] = [];

  if (v.mode) rows.push(<ModeTiles key="mode" setting={v.mode} disabled={disabled} />);
  if (caps.fanSpeed && fanLevels.length > 1 && vacuums) {
    rows.push(
      <LevelPicker
        key="fan"
        title={t('vacuum.settings.suction')}
        kind="bars"
        levels={fanLevels}
        names={FAN_SPEED}
        value={fan}
        disabled={disabled}
        caption={fan === 'max_plus' ? t('vacuum.settings.maxPlusNote') : null}
        onChange={(speed) =>
          void runCommand(
            { action: 'vacuum.set_fan_speed', entityIds: [v.mapped.entityId], data: { fan_speed: speed } },
            { label: v.name, patches: { [v.mapped.entityId]: { attributes: { fan_speed: speed } } }, confirmWindowMs: 45_000 },
          )
        }
      />,
    );
  }
  const water = v.mopIntensity;
  const waterLevels = water ? MOP_LEVELS.filter((l) => water.options.includes(l)) : [];
  if (water && waterLevels.length > 1 && mops) {
    rows.push(
      <LevelPicker
        key="water"
        title={t('vacuum.settings.water')}
        kind="drops"
        levels={waterLevels}
        names={MOP_INTENSITY}
        value={water.value}
        disabled={disabled}
        caption={water.value === 'extreme' ? t('vacuum.settings.extremeNote') : null}
        onChange={(option) => void selectOption(v, water, option)}
      />,
    );
  }
  const route = v.mopMode;
  const routeLevels = route ? MOP_MODE_LEVELS.filter((l) => route.options.includes(l)) : [];
  if (route && routeLevels.length > 1 && mops) {
    rows.push(
      <div key="route" className="vac-setting">
        <SettingLabel title={t('vacuum.settings.mopping')} value={route.value ? named(t, MOP_MODE, route.value) : null} />
        <Segmented
          label={t('vacuum.settings.mopping')}
          size="sm"
          value={route.value && routeLevels.includes(route.value) ? route.value : null}
          disabled={disabled}
          options={routeLevels.map((l) => ({ value: l, label: l === 'deep_plus' ? t('vacuum.mopMode.deepPlusShort') : named(t, MOP_MODE, l) }))}
          onChange={(option) => void selectOption(v, route, option)}
        />
      </div>,
    );
  }
  if (!rows.length) return null;
  return (
    <Section title={t('vacuum.settings.title')}>
      <div className="vac-settings">{rows}</div>
    </Section>
  );
}

function SettingLabel({ title, value, outside }: { title: string; value: string | null; outside?: boolean }) {
  return (
    <div className="vac-setting__label">
      <span>{title}</span>
      {value && <span className={`vac-setting__value${outside ? ' is-outside' : ''}`}>{value}</span>}
    </div>
  );
}

const MODE_TILES: Array<{ value: string; icon: IconName }> = [
  { value: 'vacuum', icon: 'vacuum' },
  { value: 'vac_and_mop', icon: 'vacMop' },
  { value: 'mop', icon: 'mop' },
];

function ModeTiles({ setting, disabled }: { setting: VacuumSetting; disabled: boolean }) {
  const t = useT();
  const v = useVacuum()!;
  const tiles = MODE_TILES.filter((tile) => setting.options.includes(tile.value));
  const outside = setting.value !== null && !tiles.some((tile) => tile.value === setting.value);
  return (
    <div className="vac-setting">
      <SettingLabel
        title={t('vacuum.settings.mode')}
        value={outside && setting.value ? t('vacuum.settings.fromApp', { value: named(t, CLEANING_MODE, setting.value) }) : null}
        outside
      />
      <div className="vac-modes" role="radiogroup" aria-label={t('vacuum.settings.mode')}>
        {tiles.map((tile) => {
          const selected = setting.value === tile.value;
          return (
            <button
              key={tile.value}
              type="button"
              role="radio"
              aria-checked={selected}
              className={`vac-mode${selected ? ' is-selected' : ''}`}
              disabled={disabled}
              onClick={() => !selected && void selectOption(v, setting, tile.value)}
            >
              <Icon name={tile.icon} size={24} />
              <span>{named(t, CLEANING_MODE_SHORT, tile.value)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** A row of levels drawn as rising bars (suction) or drops (water); the name of the chosen one beside the title. */
function LevelPicker({
  title,
  kind,
  levels,
  names,
  value,
  disabled,
  caption,
  onChange,
}: {
  title: string;
  kind: 'bars' | 'drops';
  levels: string[];
  names: Record<string, TKey>;
  value: string | null;
  disabled: boolean;
  caption: string | null;
  onChange: (value: string) => void;
}) {
  const t = useT();
  const index = value ? levels.indexOf(value) : -1;
  const outside = value !== null && index < 0;
  const name = (level: string) => named(t, names, level);
  return (
    <div className="vac-setting">
      <SettingLabel title={title} value={value ? (outside ? t('vacuum.settings.fromApp', { value: name(value) }) : name(value)) : null} outside={outside} />
      <div className={`vac-levels vac-levels--${kind}`} role="radiogroup" aria-label={title}>
        {levels.map((level, i) => {
          const selected = i === index;
          return (
            <button
              key={level}
              type="button"
              role="radio"
              aria-checked={selected}
              aria-label={name(level)}
              title={name(level)}
              className={`vac-level${selected ? ' is-selected' : ''}${index >= 0 && i <= index ? ' is-filled' : ''}`}
              disabled={disabled}
              onClick={() => !selected && onChange(level)}
            >
              <LevelGlyph kind={kind} step={i} of={levels.length} />
            </button>
          );
        })}
      </div>
      {caption && <p className="vac-setting__caption">{caption}</p>}
    </div>
  );
}

function LevelGlyph({ kind, step, of }: { kind: 'bars' | 'drops'; step: number; of: number }) {
  if (kind === 'drops') {
    const drops = Math.min(3, step + 1);
    const xs = drops === 1 ? [12] : drops === 2 ? [8.5, 15.5] : [6, 12, 18];
    return (
      <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
        {xs.map((x) => (
          <path key={x} d={`M${x} 6.5s-3.2 3.6-3.2 6a3.2 3.2 0 0 0 6.4 0c0-2.4-3.2-6-3.2-6Z`} />
        ))}
      </svg>
    );
  }
  // Bars rising to this level, the rest faint.
  const n = Math.min(of, 5);
  const width = 24 / (n * 1.6);
  return (
    <svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true">
      {Array.from({ length: n }, (_, i) => {
        const h = 5 + (14 * (i + 1)) / n;
        const x = 2 + i * width * 1.6 + (24 - 4 - (n - 1) * width * 1.6 - width) / 2;
        return <rect key={i} x={x} y={20 - h} width={width} height={h} rx={width / 2} className={i <= (step * (n - 1)) / Math.max(1, of - 1) ? 'on' : 'off'} />;
      })}
    </svg>
  );
}

// --- dock, maintenance, map, totals ----------------------------------------------------------

function DockParts() {
  const t = useT();
  const v = useVacuum()!;
  if (!v.parts.length && !v.dockError && v.mopDryingHours === null) return null;
  return (
    <Section title={t('vacuum.dock.title')}>
      <ul className="vac-list">
        {v.dockError && (
          <li className="is-problem">
            <span>{t('vacuum.dock.dock')}</span>
            <strong>{v.dockError}</strong>
          </li>
        )}
        {v.parts.map((p) => (
          <li key={p.key} className={p.problem ? 'is-problem' : undefined}>
            <span>{p.label}</span>
            <strong>
              <span className={`vac-dot${p.problem ? ' vac-dot--problem' : ''}`} aria-hidden="true" />
              {p.text}
            </strong>
          </li>
        ))}
        {v.mopDryingHours !== null && v.mopDryingHours > 0 && (
          <li>
            <span>{t('vacuum.dock.mopDrying')}</span>
            <strong className="tabular">{t('vacuum.left', { time: formatHours(v.mopDryingHours) })}</strong>
          </li>
        )}
      </ul>
    </Section>
  );
}

function Maintenance() {
  const t = useT();
  const v = useVacuum()!;
  if (!v.consumables.length) return null;
  return (
    <Section title={t('vacuum.maintenance.title')}>
      <ul className="vac-list vac-list--parts">
        {v.consumables.map((c) => {
          const due = c.hoursLeft <= 0;
          const low = !due && c.percent !== null && c.percent <= 10;
          return (
            <li key={c.key} className={due ? 'is-problem' : low ? 'is-low' : undefined}>
              <div className="vac-part">
                <span className="vac-part__name">{c.label}</span>
                <span className="vac-part__left tabular">{due ? t(c.action === 'replace' ? 'vacuum.maintenance.replaceNow' : 'vacuum.maintenance.cleanNow') : t('vacuum.left', { time: formatHours(c.hoursLeft) })}</span>
              </div>
              {c.percent !== null && (
                <span className="vac-meter" aria-hidden="true">
                  <span style={{ transform: `scaleX(${c.percent / 100})` }} />
                </span>
              )}
            </li>
          );
        })}
      </ul>
      <p className="footnote">{t('vacuum.maintenance.note')}</p>
    </Section>
  );
}

function VacuumMap() {
  const t = useT();
  const v = useVacuum()!;
  const { entity } = useEntity(v.map?.entityId);
  const [failed, setFailed] = useState<string | null>(null);
  if (!v.map || !entity || entity.state === 'unavailable') return null;
  const url = artworkUrl(entity);
  if (!url) return null;
  return (
    <Section title={t('vacuum.map.title', { name: v.name })} description={t('vacuum.map.updated', { since: formatSince(entity.last_updated) })}>
      <div className="vac-map">
        {failed === url ? (
          <p className="vac-map__failed">
            <Icon name="offline" size={18} /> {t('vacuum.map.failed')}
          </p>
        ) : (
          <img src={url} alt={t('vacuum.map.title', { name: v.name })} loading="lazy" onError={() => setFailed(url)} />
        )}
      </div>
    </Section>
  );
}

function Totals() {
  const t = useT();
  const v = useVacuum()!;
  const { runs, hours, area, lastEnd } = v.totals;
  const rows: Array<[string, string]> = [];
  if (lastEnd) {
    const when = new Date(lastEnd);
    if (!Number.isNaN(when.getTime())) {
      rows.push([t('vacuum.totals.lastRun'), when.toLocaleString(currentLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })]);
    }
  }
  if (runs !== null) rows.push([t('vacuum.totals.runs'), formatNumber(runs, 0)]);
  if (hours !== null) rows.push([t('vacuum.totals.time'), t('vacuum.hours', { count: Math.round(hours), value: formatNumber(hours, 0) })]);
  if (area !== null) rows.push([t('vacuum.totals.area'), `${formatNumber(area, 0)} m²`]);
  if (!rows.length) return null;
  return (
    <Section title={t('vacuum.totals.title')}>
      <dl className="facts facts--list">
        {rows.map(([dt, dd]) => (
          <div key={dt}>
            <dt>{dt}</dt>
            <dd className="tabular">{dd}</dd>
          </div>
        ))}
      </dl>
    </Section>
  );
}

function OtherDetails() {
  const t = useT();
  const v = useVacuum()!;
  if (!v.details.length) return null;
  return (
    <Section title={t('vacuum.details.title')}>
      <dl className="facts facts--list">
        {v.details.map(({ mapped, entity }) => {
          const unit = attr<string>(entity, 'unit_of_measurement');
          const n = Number(entity?.state);
          const value =
            !entity || entity.state === 'unavailable'
              ? t('vacuum.details.unavailable')
              : Number.isFinite(n) && entity.state.trim() !== ''
                ? `${formatNumber(n, Number.isInteger(n) ? 0 : 1)}${unit ? ` ${unit}` : ''}`
                : entity.state === 'on'
                  ? t('common.yes')
                  : entity.state === 'off'
                    ? t('common.no')
                    : entity.state;
          return (
            <div key={mapped.entityId}>
              <dt>{mapped.label || friendlyName(entity, mapped.entityId).replace(new RegExp(`^${v.name}\\s*`, 'i'), '')}</dt>
              <dd className="tabular">{value}</dd>
            </div>
          );
        })}
      </dl>
    </Section>
  );
}

/** Live, when the robot has a map but isn't on the plan yet: say where to fix that. */
function PositionNote() {
  const t = useT();
  const v = useVacuum()!;
  const mode = useMode();
  const pose = useApp((s) => s.robotPose);
  const openSettings = useUi((s) => s.openSettings);
  const layout = useLayoutMode();
  if (mode !== 'live' || pose || !v.map || layout === 'phone') return null;
  return (
    <p className="footnote">
      <Icon name="info" size={15} />
      <span>
        {t('vacuum.position.notOnPlan', { name: v.name })}{' '}
        <button type="button" className="link-btn" onClick={() => openSettings('stofzuiger')}>
          {t('vacuum.position.align')}
        </button>
      </span>
    </p>
  );
}
