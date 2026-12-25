import {
  type DiscoveredEntity,
  type DiscoveryResult,
  type EntityRole,
  type MappedEntity,
  type Mapping,
  type RoomId,
  type VacuumRoomTarget,
} from '@thuis/shared';
import { AnimatePresence, motion } from 'motion/react';
import { ENTER, EXIT } from '../../lib/motion';
import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Icon } from '../../components/Icon';
import { useT } from '../../i18n';
import { rich } from '../../i18n/rich';
import { Button, Notice, Segmented } from '../../components/ui';
import { toast } from '../../state/store';
import { useFloors, useRooms } from '../../state/hooks';
import { api, ApiError, apiErrorText } from './api';
import { clockOptions, dateFormat, formatSince, weekdayNames } from '../../lib/format';
import { CALENDAR_SWATCHES } from '../calendar/model';
import { useUi } from '../../state/ui';
import { DEVICE_GROUPS, filterDevices, groupOf, roleLabel, type DeviceFilter } from './deviceSearch';
import { lookalikeRooms } from './roomMismatch';

type Draft = Record<string, MappedEntity>;

function toDraft(mapping: Mapping): Draft {
  return Object.fromEntries(mapping.entities.map((e) => [e.entityId, e]));
}

function sameDraft(a: Draft, b: Draft) {
  const ka = Object.keys(a).sort();
  const kb = Object.keys(b).sort();
  if (ka.join() !== kb.join()) return false;
  return ka.every(
    (k) =>
      a[k]!.role === b[k]!.role &&
      a[k]!.room === b[k]!.room &&
      (a[k]!.label ?? '') === (b[k]!.label ?? '') &&
      (a[k]!.days ?? []).join() === (b[k]!.days ?? []).join() &&
      (a[k]!.color ?? '') === (b[k]!.color ?? '') &&
      !!a[k]!.hideOnHome === !!b[k]!.hideOnHome,
  );
}

/**
 * Choose which Home Assistant entities the app may show and control, with
 * their role and room. Nothing is relayed or controllable until saved here.
 */
export function MappingEditor({ current }: { current: Mapping }) {
  const t = useT();
  const [discovery, setDiscovery] = useState<DiscoveryResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [draft, setDraft] = useState<Draft>(() => toDraft(current));
  const [vacuumRooms, setVacuumRooms] = useState<VacuumRoomTarget[]>(current.vacuumRooms ?? []);
  const [filter, setFilter] = useState<DeviceFilter>('suggested');
  const [query, setQuery] = useState('');
  // A search started from the settings' own search field continues here.
  const requestedQuery = useUi((s) => s.deviceQuery);
  const clearRequestedQuery = useUi((s) => s.clearDeviceQuery);
  useEffect(() => {
    if (requestedQuery === null) return;
    setQuery(requestedQuery);
    clearRequestedQuery();
  }, [requestedQuery, clearRequestedQuery]);
  const [saving, setSaving] = useState(false);
  const base = useMemo(() => toDraft(current), [current]);
  const dirty = !sameDraft(draft, base) || JSON.stringify(vacuumRooms) !== JSON.stringify(current.vacuumRooms ?? []);

  const load = () => {
    setError(null);
    api
      .discovery()
      .then(setDiscovery)
      .catch((e: unknown) => setError(apiErrorText(e)));
  };
  useEffect(load, []);

  // Keep in sync when the mapping changes elsewhere and we have no local edits.
  useEffect(() => {
    if (!dirty) {
      setDraft(toDraft(current));
      setVacuumRooms(current.vacuumRooms ?? []);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current]);

  const byId = useMemo(() => new Map(discovery?.entities.map((e) => [e.entityId, e]) ?? []), [discovery]);

  const { shown: visible, outside } = useMemo(
    () => (discovery ? filterDevices(discovery.entities, draft, filter, query) : { shown: [], outside: 0 }),
    [discovery, draft, filter, query],
  );

  const rooms = useRooms();
  const misplaced = useMemo(() => (discovery ? lookalikeRooms(discovery.entities, draft, rooms) : []), [discovery, draft, rooms]);
  const missing = Object.keys(draft).filter((id) => discovery && !byId.has(id));

  const applySuggestions = () => {
    if (!discovery) return;
    const next = { ...draft };
    let added = 0;
    for (const s of discovery.suggestion.entities) {
      if (!next[s.entityId]) {
        next[s.entityId] = s;
        added++;
      }
    }
    setDraft(next);
    if (!vacuumRooms.length && discovery.suggestion.vacuumRooms?.length) setVacuumRooms(discovery.suggestion.vacuumRooms);
    toast('info', t('settings.devices.suggestionsAdded', { count: added }), t('settings.devices.suggestionsCheck'));
  };

  const save = async () => {
    setSaving(true);
    const mapping: Mapping = {
      version: 1,
      entities: Object.values(draft),
      vacuumRooms,
      updatedAt: new Date().toISOString(),
    };
    try {
      await api.saveMapping(mapping);
      toast('success', t('settings.devices.saved'));
    } catch (e) {
      const unknown = e instanceof ApiError ? (e.details as { unknown?: unknown } | undefined)?.unknown : undefined;
      const detail = Array.isArray(unknown) && unknown.length ? `${apiErrorText(e)}: ${unknown.join(', ')}` : apiErrorText(e);
      toast('error', t('settings.devices.saveFailed'), detail);
    }
    setSaving(false);
  };

  const toggle = (e: DiscoveredEntity, on: boolean) => {
    setDraft((d) => {
      const next = { ...d };
      if (!on) delete next[e.entityId];
      else {
        const role = e.suggestedRole ?? e.allowedRoles[0];
        if (!role) return d;
        next[e.entityId] = { entityId: e.entityId, role, room: e.suggestedRoom, ...(e.deviceId ? { deviceId: e.deviceId } : {}) };
      }
      return next;
    });
  };

  const update = (id: string, patch: Partial<MappedEntity>) => setDraft((d) => (d[id] ? { ...d, [id]: { ...d[id]!, ...patch } } : d));

  if (error) {
    return (
      <Notice
        tone="danger"
        title={t('settings.devices.loadFailed')}
        action={
          <Button size="sm" icon="refresh" onClick={load}>
            {t('common.retry')}
          </Button>
        }
      >
        {error}
      </Notice>
    );
  }
  if (!discovery) return <p className="muted" aria-busy="true">{t('settings.devices.loading')}</p>;

  const mappedCount = Object.keys(draft).length;
  // While searching, only what was searched for: the warnings and the vacuum's rooms come back after.
  const searching = query.trim() !== '';

  return (
    <div className="mapping">
      <div className="mapping__toolbar">
        <p className="mapping__count">
          {rich(t('settings.devices.count', { mapped: mappedCount, found: discovery.entities.length }), {
            b: (c: ReactNode) => <strong className="tabular">{c}</strong>,
          })}
          {discovery.mode === 'demo' && <span className="tag tag--demo">{t('settings.devices.demoTag')}</span>}
        </p>
        <div className="mapping__buttons">
          <Button size="sm" icon="sparkle" onClick={applySuggestions}>
            {t('settings.devices.applySuggestions')}
          </Button>
          <Button size="sm" icon="refresh" variant="ghost" onClick={load}>
            {t('settings.devices.refresh')}
          </Button>
        </div>
      </div>
      <div className="mapping__filters">
        <Segmented
          size="sm"
          label={t('settings.devices.filter')}
          value={filter}
          onChange={setFilter}
          options={[
            { value: 'suggested', label: t('settings.devices.filterSuggested') },
            { value: 'mapped', label: t('settings.devices.filterMapped') },
            { value: 'all', label: t('settings.devices.filterAll') },
          ]}
        />
        <input
          className="field__input field__input--search"
          type="search"
          placeholder={t('settings.devices.searchPlaceholder')}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label={t('settings.devices.searchLabel')}
          enterKeyHint="search"
          autoComplete="off"
        />
      </div>
      {query.trim() && (visible.length === 0 || outside > 0) && (
        <p className="mapping__search-note" role="status">
          {visible.length === 0 && outside === 0
            ? t('settings.devices.nothingFound', { query: query.trim() })
            : visible.length === 0
              ? t('settings.devices.onlyUnderAll', { count: outside })
              : t('settings.devices.moreUnderAll', { count: outside })}
          {outside > 0 && (
            <Button size="sm" variant="ghost" onClick={() => setFilter('all')}>
              {t('settings.devices.showAll')}
            </Button>
          )}
        </p>
      )}

      {missing.length > 0 && !searching && (
        <Notice
          tone="warn"
          title={t('settings.devices.missing')}
          action={
            <Button
              size="sm"
              onClick={() =>
                setDraft((d) => {
                  const next = { ...d };
                  for (const id of missing) delete next[id];
                  return next;
                })
              }
            >
              {t('settings.devices.remove')}
            </Button>
          }
        >
          {t('settings.devices.missingText', { ids: missing.join(', ') })}
        </Notice>
      )}

      {misplaced.length > 0 && !searching && (
        <Notice
          tone="warn"
          title={t('settings.devices.otherRoom', { count: misplaced.length })}
          action={
            <Button
              size="sm"
              onClick={() =>
                setDraft((d) => {
                  const next = { ...d };
                  for (const { entityId, room } of misplaced) if (next[entityId]) next[entityId] = { ...next[entityId], room };
                  return next;
                })
              }
            >
              {t('settings.devices.moveRooms')}
            </Button>
          }
        >
          {t('settings.devices.otherRoomText', {
            list: misplaced
              .map(({ entityId, room }) => `${draft[entityId]?.label || byId.get(entityId)?.name || entityId} → ${rooms.find((r) => r.id === room)?.name ?? room}`)
              .join(', '),
          })}
        </Notice>
      )}

      {DEVICE_GROUPS.map((g) => {
        const items = visible.filter((e) => groupOf(e) === g);
        if (!items.length) return null;
        return (
          <div key={g.id} className="mapping__group">
            <h4 className="mapping__group-title">{t(g.titleKey)}</h4>
            <ul className="mapping__list">
              {items.map((e) => (
                <EntityRow key={e.entityId} entity={e} mapped={draft[e.entityId]} onToggle={(on) => toggle(e, on)} onChange={(p) => update(e.entityId, p)} />
              ))}
            </ul>
          </div>
        );
      })}

      {discovery.capabilities.vacuumRooms !== 'none' && !searching && (
        <VacuumRoomEditor discovery={discovery} value={vacuumRooms} onChange={setVacuumRooms} />
      )}

      <AnimatePresence>
        {dirty && (
          <motion.div
            className="mapping__savebar"
            initial={{ transform: 'translateY(24px)', opacity: 0 }}
            animate={{ transform: 'translateY(0px)', opacity: 1, transition: ENTER }}
            exit={{ transform: 'translateY(24px)', opacity: 0, transition: EXIT }}
          >
            <span>{t('settings.devices.unsaved')}</span>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setDraft(base);
                setVacuumRooms(current.vacuumRooms ?? []);
              }}
            >
              {t('settings.devices.revert')}
            </Button>
            <Button variant="primary" size="sm" icon="check" pending={saving} disabled={saving} onClick={() => void save()}>
              {t('common.save')}
            </Button>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

function EntityRow({
  entity: e,
  mapped,
  onToggle,
  onChange,
}: {
  entity: DiscoveredEntity;
  mapped: MappedEntity | undefined;
  onToggle: (on: boolean) => void;
  onChange: (patch: Partial<MappedEntity>) => void;
}) {
  const t = useT();
  const rooms = useRooms();
  const timestamp = /^\d{4}-\d{2}-\d{2}T/.test(e.state);
  const state =
    e.state === 'unavailable'
      ? t('settings.devices.unavailable')
      : timestamp && e.domain === 'scene'
        ? t('settings.devices.used', { since: formatSince(e.state) }) // scenes report when they were last activated
        : timestamp
          ? dateFormat({ weekday: 'short', ...clockOptions() }).format(new Date(e.state)) // e.g. a train's departure
          : `${e.state}${e.unit ? ` ${e.unit}` : ''}`;
  const meta = [e.areaName, e.deviceName && e.deviceName !== e.name ? e.deviceName : null, [e.manufacturer, e.model].filter(Boolean).join(' ')].filter(Boolean).join(' · ');
  return (
    <li className={`map-row${mapped ? ' is-mapped' : ''}`}>
      <label className="map-row__head">
        <input type="checkbox" checked={!!mapped} onChange={(ev) => onToggle(ev.target.checked)} disabled={!e.allowedRoles.length} />
        <span className="check-row__box" aria-hidden="true">
          <Icon name="check" size={14} strokeWidth={2.6} />
        </span>
        <span className="map-row__text">
          <strong>{e.name}</strong>
          <code>{e.entityId}</code>
          {meta && <span className="map-row__meta">{meta}</span>}
        </span>
        <span className={`map-row__state${e.state === 'unavailable' ? ' is-warn' : ''}`}>{state}</span>
      </label>
      {(e.notes.length > 0 || (!mapped && e.suggestedRole)) && (
        <div className="map-row__notes">
          {!mapped && e.suggestedRole && (
            <span className="tag tag--suggest">
              {t('settings.devices.suggested', { role: roleLabel(e.suggestedRole) })}
              {e.suggestedRoom ? ` · ${rooms.find((r) => r.id === e.suggestedRoom)?.name ?? e.suggestedRoom}` : ''}
            </span>
          )}
          {e.notes.map((n) => (
            <span key={n} className="tag">
              {n}
            </span>
          ))}
        </div>
      )}
      {mapped && (
        <div className="map-row__fields">
          <label className="select">
            <span>{t('settings.devices.role')}</span>
            <select value={mapped.role} onChange={(ev) => onChange({ role: ev.target.value as EntityRole })}>
              {e.allowedRoles.map((r) => (
                <option key={r} value={r}>
                  {roleLabel(r)}
                </option>
              ))}
            </select>
          </label>
          <label className="select">
            <span>{t('common.room')}</span>
            <select value={mapped.room ?? ''} onChange={(ev) => onChange({ room: (ev.target.value || null) as RoomId | null })}>
              <option value="">{t('common.wholeHome')}</option>
              <RoomOptions />
            </select>
          </label>
          <label className="select select--grow">
            <span>{t('settings.devices.label')}</span>
            <input value={mapped.label ?? ''} placeholder={e.name} maxLength={60} onChange={(ev) => onChange({ label: ev.target.value || undefined })} />
          </label>
          {mapped.role === 'train' && <TrainDays value={mapped.days} onChange={(days) => onChange({ days })} />}
          {mapped.role === 'calendar' && <CalendarColor value={mapped.color} onChange={(color) => onChange({ color })} />}
          {mapped.role === 'calendar' && <CalendarOnHome hidden={!!mapped.hideOnHome} onChange={(hideOnHome) => onChange({ hideOnHome: hideOnHome || undefined })} />}
        </div>
      )}
    </li>
  );
}

/** The colour a calendar's events get. None chosen = by its position in the list. */
function CalendarColor({ value, onChange }: { value: string | undefined; onChange: (color: string | undefined) => void }) {
  const t = useT();
  return (
    <div className="calendar-color" role="radiogroup" aria-label={t('settings.devices.calendarColorLabel')}>
      <span>
        {t('settings.devices.calendarColor')} {!value && <small>{t('settings.devices.automatic')}</small>}
      </span>
      <div className="calendar-color__list">
        {CALENDAR_SWATCHES.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={value === c}
            aria-label={c}
            className={`calendar-color__swatch${value === c ? ' is-on' : ''}`}
            style={{ background: c }}
            onClick={() => onChange(value === c ? undefined : c)}
          />
        ))}
      </div>
    </div>
  );
}

/** Whether a calendar's events are listed on the home screen (e.g. work: only in the big agenda). */
function CalendarOnHome({ hidden, onChange }: { hidden: boolean; onChange: (hidden: boolean) => void }) {
  const t = useT();
  return (
    <div className="train-days" role="radiogroup" aria-label={t('settings.devices.calendarOnHomeLabel')}>
      <span>{t('settings.devices.calendarOnHome')}</span>
      <div className="train-days__list">
        {[
          { label: t('common.yes'), value: false },
          { label: t('common.no'), value: true },
        ].map((o) => (
          <button
            key={o.label}
            type="button"
            role="radio"
            aria-checked={hidden === o.value}
            className={`train-days__day train-days__day--wide${hidden === o.value ? ' is-on' : ''}`}
            onClick={() => onChange(o.value)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}


/** The days a train route matters; the home screen shows it only then (from the evening before). None = every day. */
function TrainDays({ value, onChange }: { value: number[] | undefined; onChange: (days: number[] | undefined) => void }) {
  const t = useT();
  const short = weekdayNames('short');
  const long = weekdayNames('long');
  const days = new Set(value ?? []);
  const toggle = (d: number) => {
    const next = new Set(days);
    if (next.has(d)) next.delete(d);
    else next.add(d);
    const list = [...next].sort((a, b) => a - b);
    onChange(list.length && list.length < 7 ? list : undefined);
  };
  return (
    <div className="train-days" role="group" aria-label={t('settings.devices.trainDaysLabel')}>
      <span>
        {t('settings.devices.trainDays')} {days.size === 0 && <small>{t('settings.devices.everyDay')}</small>}
      </span>
      <div className="train-days__list">
        {short.map((label, i) => (
          <button
            key={i}
            type="button"
            className={`train-days__day${days.has(i + 1) ? ' is-on' : ''}`}
            aria-pressed={days.has(i + 1)}
            aria-label={long[i]}
            onClick={() => toggle(i + 1)}
          >
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

function VacuumRoomEditor({ discovery, value, onChange }: { discovery: DiscoveryResult; value: VacuumRoomTarget[]; onChange: (v: VacuumRoomTarget[]) => void }) {
  const t = useT();
  const method = discovery.capabilities.vacuumRooms;
  const options = discovery.vacuumRooms;
  const rooms = useRooms()
    .filter((r) => r.kind === 'indoor')
    .map((r) => r.id);
  const names = useRooms();
  const set = (room: RoomId, raw: string) => {
    const rest = value.filter((v) => v.room !== room);
    if (!raw) return onChange(rest);
    if (method === 'clean_area') {
      const area = options.areas.find((a) => a.id === raw);
      onChange([...rest, { room, areaId: raw, name: area?.name }]);
    } else {
      const seg = options.segments.find((s) => String(s.id) === raw);
      onChange([...rest, { room, segmentId: Number(raw), name: seg?.name }]);
    }
  };
  return (
    <div className="mapping__group" data-setting="stofzuiger-kamers">
      <h4 className="mapping__group-title">{t('settings.devices.vacuumRooms')}</h4>
      <p className="section__description">
        {method === 'clean_area' ? t('settings.devices.vacuumCleanArea') : t('settings.devices.vacuumSegments')}
      </p>
      <ul className="mapping__list">
        {rooms.map((room) => {
          const current = value.find((v) => v.room === room);
          const selected = method === 'clean_area' ? (current?.areaId ?? '') : current?.segmentId !== undefined ? String(current.segmentId) : '';
          return (
            <li key={room} className="map-row map-row--compact">
              <span className="map-row__room">{names.find((r) => r.id === room)?.name ?? room}</span>
              <label className="select">
                <span className="sr-only">{method === 'clean_area' ? t('settings.devices.haArea') : t('settings.devices.segment')}</span>
                <select value={selected} onChange={(ev) => set(room, ev.target.value)}>
                  <option value="">{t('settings.devices.dontClean')}</option>
                  {method === 'clean_area'
                    ? options.areas.map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name}
                        </option>
                      ))
                    : options.segments.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name} ({s.id})
                        </option>
                      ))}
                </select>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** The plan's rooms as select options, grouped by floor when the home has more than one. */
function RoomOptions() {
  const floors = useFloors();
  const rooms = useRooms();
  if (floors.length <= 1) {
    return (
      <>
        {rooms.map((r) => (
          <option key={r.id} value={r.id}>
            {r.name}
          </option>
        ))}
      </>
    );
  }
  return (
    <>
      {floors.map((f) => (
        <optgroup key={f.id} label={f.name}>
          {rooms
            .filter((r) => r.floorId === f.id)
            .map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}
