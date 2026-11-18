import { mediaCaps, type RoomId } from '@thuis/shared';
import { AnimatePresence, motion } from 'motion/react';
import { useMemo, useState } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { Button, Notice } from '../../components/ui';
import { useNow } from '../../lib/environment';
import { useT } from '../../i18n';
import { dateFormat, formatDate, formatPercent, formatTemp, formatTime } from '../../lib/format';
import { ENTER, EXIT, SPRING_SNAPPY } from '../../lib/motion';
import { DEFAULT_SITE, isDaytime } from '../../lib/sun';
import { conditionIcon, conditionLabel, type WeatherCondition } from '../../lib/weather';
import {
  useCanControl,
  useEntityStates,
  useMappedEntities,
  useRoomSummaries,
  useRooms,
  useWeather,
  type RoomSummary,
} from '../../state/hooks';
import { rectOf, usePrefs, useUi } from '../../state/ui';
import { setLightsOn } from '../lights/actions';
import { transport } from '../music/actions';
import { usePlayerGroups } from '../music/MusicPanel';
import { ScenesStrip } from '../room/ScenesStrip';
import { judgeBackups, useHistoryStatus } from '../settings/backup';
import { VacuumCompact } from '../vacuum/VacuumCompact';
import { useVacuum } from '../vacuum/model';
import { ROOM_TYPE_ICON, roomAriaLabel } from './rooms';
import { calendarColors, dayKey, eventsOn } from '../calendar/model';
import { homeRange, useCalendar } from '../calendar/useCalendar';
import { useApp } from '../../state/store';

function weatherTone(condition: WeatherCondition, daytime: boolean): string {
  if ((condition === 'sunny' || condition === 'partlycloudy') && daytime) return 'sun';
  if (['rainy', 'pouring', 'hail', 'lightning', 'lightning-rainy', 'snowy', 'snowy-rainy'].includes(condition)) return 'wet';
  return 'neutral';
}

/** Date, time and the current weather as Home Assistant reports it. */
export function ClockWidget() {
  const t = useT();
  const now = useNow(1000);
  const weather = useWeather();
  const latitude = usePrefs((s) => s.site?.latitude ?? DEFAULT_SITE.latitude);
  const longitude = usePrefs((s) => s.site?.longitude ?? DEFAULT_SITE.longitude);
  const daytime = isDaytime(now, { latitude, longitude });
  const condition = weather?.condition ?? null;
  const openWeather = useUi((s) => s.setWeatherOpen);

  return (
    <section className="widget widget--clock" aria-label={t('overview.widgets.clock')}>
      <div className="clock">
        <p className="clock__date">{formatDate(now)}</p>
        <p className="clock__time tabular">{formatTime(now)}</p>
        {condition && <p className="clock__condition">{conditionLabel(condition, weather?.cloudCoverage ?? null)}</p>}
      </div>
      {weather && weather.temperature !== null && (
        // Tapping the weather opens the details: the coming hours and days, and (in the Netherlands and Belgium) Buienradar.
        <button
          type="button"
          className="clock__weather"
          onClick={() => openWeather(true)}
          aria-label={t('overview.outside', { temp: formatTemp(weather.temperature, 0) })}
        >
          {condition && <Icon name={conditionIcon(condition, daytime)} size={46} className={`weather-icon tone-${weatherTone(condition, daytime)}`} />}
          <span className="clock__temp tabular">{formatTemp(weather.temperature, 0)}</span>
        </button>
      )}
    </section>
  );
}

const mean = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : null);

/** Indoor climate in one line: the room sensors' average, humidity and what the radiators do. */
export function IndoorWidget() {
  const t = useT();
  const rooms = useRoomSummaries();
  const setSection = useUi((s) => s.setSection);
  // Separate room sensors when there are any; a radiator's own reading runs warm next to the radiator.
  const sensorRooms = rooms.filter((r) => r.temperature?.source === 'sensor');
  const tempRooms = sensorRooms.length ? sensorRooms : rooms.filter((r) => r.temperature);
  const temperature = mean(tempRooms.map((r) => r.temperature!.value));
  const humidity = mean(rooms.flatMap((r) => (r.humidity ? [r.humidity.value] : [])));
  const radiators = rooms.filter((r) => r.thermostat);
  const heating = radiators.filter((r) => r.heating).length;
  const on = radiators.some((r) => r.targetTemperature !== null);
  if (temperature === null && !radiators.length) return null;

  const source = t('overview.indoor.source', { count: tempRooms.length });
  const heatingText = heating
    ? t('overview.indoor.heating', { count: heating })
    : on
      ? t('overview.indoor.atTemperature')
      : t('overview.indoor.heatingOff');

  return (
    <button type="button" className="widget widget--indoor" onClick={() => setSection('climate')} aria-label={t('overview.indoor.aria', { temp: formatTemp(temperature), source, heating: heatingText })}>
      <span className="widget__icon-tile" aria-hidden="true">
        <Icon name="home" size={22} />
      </span>
      <span className="indoor__main">
        <span className="indoor__label" title={source}>
          {t('overview.indoor.label')}
        </span>
        <span className="indoor__value tabular">{formatTemp(temperature)}</span>
      </span>
      <span className="indoor__facts">
        {humidity !== null && (
          <span className="indoor__fact tone-humid">
            <Icon name="drop" size={17} />
            {formatPercent(humidity)}
          </span>
        )}
        {radiators.length > 0 && (
          <span className={`indoor__fact${heating ? ' tone-heat' : ''}`}>
            <Icon name={heating ? 'flame' : 'thermo'} size={17} />
            {heatingText}
          </span>
        )}
      </span>
      <Icon name="chevronRight" size={18} className="widget__chevron" />
    </button>
  );
}

interface Tile {
  id: string;
  icon: IconName;
  title: string;
  status: string;
  tone: string;
  active: boolean;
  pending?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
}

/**
 * Four shortcuts. Lamps and music act directly (they have an obvious on/off);
 * heating opens Climate; scenes open inline, grouped by room in plan order. Only devices that are mapped get a tile.
 */
export function QuickActionsWidget() {
  const t = useT();
  const canControl = useCanControl();
  const setSection = useUi((s) => s.setSection);
  const rooms = useRoomSummaries();
  const lights = useMappedEntities({ role: 'light' });
  const lightIds = useMemo(() => lights.map((l) => l.entityId), [lights]);
  const lightStates = useEntityStates(lightIds);
  const groups = usePlayerGroups();
  const scenes = useMappedEntities({ role: 'scene' });
  const [busy, setBusy] = useState<string | null>(null);
  const [scenesOpen, setScenesOpen] = useState(false);

  const run = async (id: string, action: () => Promise<unknown> | undefined) => {
    setBusy(id);
    await action();
    setBusy(null);
  };

  const tiles: Tile[] = [];
  if (lights.length) {
    const on = lightIds.filter((id) => lightStates[id]?.state === 'on');
    const reachable = lightIds.filter((id) => lightStates[id] && lightStates[id]!.state !== 'unavailable');
    tiles.push({
      id: 'lights',
      icon: 'bulb',
      title: t('overview.quick.allLights'),
      status: on.length ? t('overview.quick.lightsOn', { count: on.length }) : t('common.off'),
      tone: 'light',
      active: on.length > 0,
      pending: busy === 'lights',
      disabled: !canControl || !reachable.length,
      onClick: () => void run('lights', () => setLightsOn(on.length ? on : reachable, !on.length, t('overview.quick.allLights'))),
    });
  }
  const radiators = rooms.filter((r) => r.thermostat);
  if (radiators.length) {
    const heating = radiators.filter((r) => r.heating).length;
    const on = radiators.some((r) => r.targetTemperature !== null);
    tiles.push({
      id: 'heating',
      icon: heating ? 'flame' : 'thermo',
      title: t('overview.quick.heating'),
      status: heating ? t('overview.indoor.heating', { count: heating }) : on ? t('common.on') : t('common.off'),
      tone: 'heat',
      active: heating > 0,
      onClick: () => setSection('climate'),
    });
  }
  if (groups.length) {
    const top = groups.find((g) => g.state?.state === 'playing') ?? groups.find((g) => g.state?.state === 'paused');
    const playing = top?.state?.state === 'playing';
    const caps = top?.state ? mediaCaps(top.state) : null;
    const canToggle = !!top?.state && !!caps && (caps.play || caps.pause);
    tiles.push({
      id: 'music',
      icon: 'music',
      title: t('overview.quick.music'),
      status: playing ? t('overview.quick.playing') : top ? t('overview.quick.paused') : t('common.off'),
      tone: 'music',
      active: playing,
      pending: busy === 'music',
      disabled: canToggle && !canControl,
      onClick: () =>
        canToggle
          ? void run('music', () => transport(top!.coordinator.entityId, 'media_player.media_play_pause', t('overview.quick.music'), playing ? 'paused' : 'playing'))
          : setSection('music'),
    });
  }
  if (scenes.length) {
    tiles.push({
      id: 'scenes',
      icon: 'sparkle',
      title: t('overview.quick.scenes'),
      status: t('overview.quick.sceneCount', { count: scenes.length }),
      tone: 'scene',
      active: scenesOpen,
      pressed: scenesOpen,
      onClick: () => setScenesOpen((o) => !o),
    });
  }
  if (!tiles.length) return null;

  // Rooms in plan order; scenes of no room (or of a room since removed) under the whole home, last.
  const byRoom = new Map<RoomId | null, typeof scenes>(rooms.map((r) => [r.id, []]));
  for (const s of scenes) {
    const room = s.room && byRoom.has(s.room) ? s.room : null;
    byRoom.set(room, [...(byRoom.get(room) ?? []), s]);
  }
  const sceneGroups = [...byRoom].filter(([, list]) => list.length);

  return (
    <section className="widget widget--quick" aria-labelledby="quick-title">
      <h2 className="widget__title" id="quick-title">
        {t('overview.quick.title')}
      </h2>
      <div className="quick-tiles" data-count={tiles.length}>
        {tiles.map((tile) => (
          <button
            key={tile.id}
            type="button"
            className={`quick-tile tone-${tile.tone}${tile.active ? ' is-active' : ''}${tile.pending ? ' is-pending' : ''}`}
            disabled={tile.disabled}
            aria-pressed={tile.pressed}
            aria-busy={tile.pending || undefined}
            onClick={tile.onClick}
          >
            <Icon name={tile.icon} size={26} className="quick-tile__icon" />
            <span className="quick-tile__title">{tile.title}</span>
            <span className="quick-tile__status">{tile.status}</span>
          </button>
        ))}
      </div>
      <AnimatePresence initial={false}>
        {scenesOpen && (
          <motion.div
            key="scenes"
            className="quick-scenes"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: 'auto', opacity: 1, transition: ENTER }}
            exit={{ height: 0, opacity: 0, transition: EXIT }}
          >
            <div className="quick-scenes__inner">
              {sceneGroups.map(([room, list]) => (
                <div key={room ?? '~home'} className="quick-scenes__group">
                  <h3 className="quick-scenes__room">{room ? (rooms.find((r) => r.id === room)?.name ?? room) : t('common.wholeHome')}</h3>
                  <ScenesStrip scenes={list} />
                </div>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}

/** Short weekday names, Monday first ("Mo", "Tu" … / "Ma", "Di" …), in the current language. */
function weekdayNames(): string[] {
  const fmt = dateFormat({ weekday: 'short' });
  // 2024-01-01 was a Monday.
  return Array.from({ length: 7 }, (_, i) => {
    const s = fmt.format(new Date(2024, 0, 1 + i)).replace('.', '');
    return s.charAt(0).toUpperCase() + s.slice(1, 2);
  });
}

/** This month, Monday first, with today marked. */
export function CalendarWidget() {
  const t = useT();
  const now = useNow(60_000);
  const year = now.getFullYear();
  const month = now.getMonth();
  const today = now.getDate();
  // Days with events get a dot per calendar (up to three); with calendars, a day opens the big agenda there.
  const hasCalendars = useApp((s) => s.mapping.entities.some((e) => e.role === 'calendar'));
  const range = useMemo(() => homeRange(now), [dayKey(now)]); // eslint-disable-line react-hooks/exhaustive-deps
  const { data } = useCalendar(range.from, range.to);
  const colors = useMemo(() => calendarColors(data?.calendars ?? []), [data]);
  const openAgenda = useUi((s) => s.openAgenda);
  const cells = useMemo(() => {
    const offset = (new Date(year, month, 1).getDay() + 6) % 7;
    const days = new Date(year, month + 1, 0).getDate();
    const total = Math.ceil((offset + days) / 7) * 7;
    return Array.from({ length: total }, (_, i) => new Date(year, month, i - offset + 1));
  }, [year, month]);
  const title = dateFormat({ month: 'long', year: 'numeric' }).format(now);
  const dayFmt = dateFormat({ weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <section className="widget widget--calendar" aria-label={t('overview.month.label', { month: title })}>
      <h2 className="widget__title">{title.charAt(0).toUpperCase() + title.slice(1)}</h2>
      <div className="month" role="grid" aria-readonly="true">
        <div className="month__row month__row--head" role="row">
          {weekdayNames().map((d, i) => (
            <span key={i} className="month__weekday" role="columnheader">
              {d}
            </span>
          ))}
        </div>
        {Array.from({ length: cells.length / 7 }, (_, w) => (
          <div key={w} className="month__row" role="row">
            {cells.slice(w * 7, w * 7 + 7).map((d) => {
              const inMonth = d.getMonth() === month;
              const isToday = inMonth && d.getDate() === today;
              const key = dayKey(d);
              const events = data ? eventsOn(data.events, key) : [];
              const dots = [...new Set(events.map((e) => e.calendar))].slice(0, 3);
              const className = `month__day${inMonth ? '' : ' is-outside'}${isToday ? ' is-today' : ''}`;
              const label = `${dayFmt.format(d)}${events.length ? `, ${t('overview.month.events', { count: events.length })}` : ''}`;
              const content = (
                <>
                  {d.getDate()}
                  {dots.length > 0 && (
                    <span className="month__dots" aria-hidden="true">
                      {dots.map((c) => (
                        <span key={c} style={{ background: colors.get(c) }} />
                      ))}
                    </span>
                  )}
                </>
              );
              return hasCalendars ? (
                <button
                  key={d.valueOf()}
                  type="button"
                  role="gridcell"
                  className={className}
                  aria-current={isToday ? 'date' : undefined}
                  aria-label={label}
                  onClick={(ev) => openAgenda(key, rectOf(ev.currentTarget))}
                >
                  {content}
                </button>
              ) : (
                <span key={d.valueOf()} role="gridcell" className={className} aria-current={isToday ? 'date' : undefined} aria-label={label}>
                  {content}
                </span>
              );
            })}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Every room with its temperature; the icon picks up the room's lamp and heating state. */
export function RoomsWidget() {
  const t = useT();
  const rooms = useRoomSummaries();
  const placed = useRooms();
  const selectRoom = useUi((s) => s.selectRoom);
  // Rooms with devices; the living room always (a home's first stop), indoor rooms first.
  const visible = rooms.filter((r) => r.entityCount > 0 || placed.find((p) => p.id === r.id)?.type === 'living');
  const iconOf = (id: string): IconName => ROOM_TYPE_ICON[placed.find((p) => p.id === id)?.type ?? 'other'];

  return (
    <section className="widget widget--rooms" aria-labelledby="rooms-title">
      <h2 className="widget__title" id="rooms-title">
        {t('common.rooms')}
      </h2>
      <ul className="rooms">
        {visible.map((room) => (
          <li key={room.id}>
            <RoomRow room={room} icon={iconOf(room.id)} onOpen={() => selectRoom(room.id)} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function RoomRow({ room, icon, onOpen }: { room: RoomSummary; icon: IconName; onOpen: () => void }) {
  const lit = room.lightsOn > 0;
  return (
    <button type="button" className="rooms__row" onClick={onOpen} aria-label={roomAriaLabel(room)}>
      <span className={`rooms__icon${lit ? ' is-lit' : ''}`} aria-hidden="true">
        <Icon name={icon} size={20} />
        <AnimatePresence>
          {room.heating && (
            <motion.span
              key="heat"
              className="rooms__badge"
              initial={{ opacity: 0, transform: 'scale(0.6)' }}
              animate={{ opacity: 1, transform: 'scale(1)', transition: SPRING_SNAPPY }}
              exit={{ opacity: 0, transform: 'scale(0.6)', transition: EXIT }}
            >
              <Icon name="flame" size={11} />
            </motion.span>
          )}
        </AnimatePresence>
      </span>
      <span className="rooms__name">{room.name}</span>
      {room.unavailable > 0 && <Icon name="warning" size={15} className="rooms__warn" />}
      <span className="rooms__temp tabular">{room.temperature ? formatTemp(room.temperature.value) : '–'}</span>
      <Icon name="chevronRight" size={16} className="rooms__chevron" />
    </button>
  );
}

/** Only while the robot is busy or stuck; otherwise it lives under Vacuum. */
export function VacuumWidget() {
  const t = useT();
  const v = useVacuum();
  if (!v || !(v.error || v.state === 'cleaning' || v.state === 'returning')) return null;
  return (
    <section className="widget widget--row" aria-label={t('overview.widgets.vacuum')}>
      <VacuumCompact />
    </section>
  );
}

/** Only when Home Assistant's backups are missing, failed or old: losing everything is the one thing to prevent. */
export function BackupWarning() {
  const t = useT();
  const status = useHistoryStatus();
  const openSettings = useUi((s) => s.openSettings);
  if (!status) return null;
  const verdict = judgeBackups(status.backup);
  if (verdict.level !== 'warn' && verdict.level !== 'danger') return null;
  return (
    <div className="widget widget--notice">
      <Notice
        tone={verdict.level === 'danger' ? 'danger' : 'warn'}
        title={verdict.title}
        action={
          <Button size="sm" onClick={() => openSettings('gegevens')}>
            {t('overview.backupView')}
          </Button>
        }
      >
        {verdict.detail}
      </Notice>
    </div>
  );
}
