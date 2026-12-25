/**
 * Records the history of the mapped devices from the state stream the server
 * already receives (one Home Assistant subscription; nothing extra is asked of
 * Home Assistant).
 *
 * What is kept, per role:
 * - temperature, humidity, battery: the reading
 * - thermostat: own reading, target, mode (off/heat/auto) and activity (heating/idle)
 * - light: on/off and brightness
 * - media player: playing/paused/idle, and title and artist while playing
 * - vacuum: status, battery, fan speed; vacuum details (status, error, area, time, …)
 * - weather: condition, temperature, humidity, wind, cloud cover
 * - scene: each activation
 * - solar panels: power (W) and the lifetime counter (kWh, whatever unit Home Assistant uses)
 * - train: per trip the planned and actual departure and the status (normal, cancelled, …)
 *
 * Load: numbers are kept at most once a minute per series and only when they
 * change; states on every change. Everything goes to disk in one transaction a
 * minute; hourly summaries are computed every quarter of an hour. A number that
 * stays the same is written again every three hours while the device is
 * reachable, so a quiet sensor is not mistaken for one that is gone.
 *
 * Shortly after start and every quarter of an hour, the current states of all
 * mapped devices are taken in as well: Home Assistant's first states arrive
 * before the mapping is loaded, and a sensor that doesn't change would
 * otherwise never be recorded (nor a change made while Thuis was down).
 */
import { energyKwh, powerWatts, type EntityRole, type HassEntity, type MappedEntity } from '@thuis/shared';
import type { HomeService } from '../home';
import type { Logger } from '../logger';
import type { EventRow, FieldKind, HistoryStore, SampleRow, SeriesInfo } from './store';

interface FieldSpec {
  field: string;
  kind: FieldKind;
  read: (entity: HassEntity) => number | string | null;
  /** Which timestamp says when this value changed. */
  at: 'state' | 'attributes';
}

const MISSING = new Set(['unavailable', 'unknown']);

const toNumber = (v: unknown): number | null => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
  return null;
};

const stateNumber = (field = 'state'): FieldSpec => ({
  field,
  kind: 'number',
  read: (e) => (MISSING.has(e.state) ? null : toNumber(e.state)),
  at: 'state',
});
const attrNumber = (attribute: string, field = attribute): FieldSpec => ({
  field,
  kind: 'number',
  read: (e) => (MISSING.has(e.state) ? null : toNumber(e.attributes[attribute])),
  at: 'attributes',
});
/** The entity's state as text, including "unavailable" (when a device was offline is history too). */
const stateText = (field = 'state'): FieldSpec => ({ field, kind: 'text', read: (e) => e.state, at: 'state' });
const attrText = (attribute: string, when?: (e: HassEntity) => boolean): FieldSpec => ({
  field: attribute,
  kind: 'text',
  read: (e) => {
    if (when && !when(e)) return null;
    const v = e.attributes[attribute];
    return typeof v === 'string' && v ? v : null;
  },
  at: 'attributes',
});
const playing = (e: HassEntity) => e.state === 'playing';

/** The lifetime counter of the solar panels, in kWh. */
export const SOLAR_ENERGY_FIELD = 'kwh';

const FIELDS: Record<EntityRole, (entity: HassEntity) => FieldSpec[]> = {
  temperature: () => [stateNumber()],
  humidity: () => [stateNumber()],
  battery: () => [stateNumber()],
  thermostat: () => [attrNumber('current_temperature'), attrNumber('temperature', 'target_temperature'), stateText('hvac_mode'), attrText('hvac_action')],
  light: () => [stateText(), attrNumber('brightness')],
  media_player: () => [stateText(), attrText('media_title', playing), attrText('media_artist', playing)],
  vacuum: () => [stateText(), attrNumber('battery_level'), attrText('fan_speed')],
  // Numbers when the sensor has a unit (area, time, battery); otherwise text (status, error).
  vacuum_detail: (e) => [typeof e.attributes.unit_of_measurement === 'string' ? stateNumber() : stateText()],
  vacuum_setting: () => [stateText()],
  map: () => [],
  scene: () => [stateText('activated')],
  weather: () => [stateText('condition'), attrNumber('temperature'), attrNumber('humidity'), attrNumber('wind_speed'), attrNumber('cloud_coverage')],
  train: () => [attrText('departure_time_planned'), attrText('departure_time_actual'), attrText('status')],
  calendar: () => [],
  shopping_list: () => [],
  // Switched on or off, and every time it ran.
  automation: () => [stateText(), attrText('last_triggered')],
  solar_power: () => [{ field: 'watts', kind: 'number', read: powerWatts, at: 'state' }],
  // In kWh: a counter shown in MWh would lose too much when rounded.
  solar_energy: () => [{ field: SOLAR_ENERGY_FIELD, kind: 'number', read: energyKwh, at: 'state' }],
  // Only shown as it is now; the whole system's power is recorded above.
  solar_panel: () => [],
};

const FLUSH_MS = 60_000;
const ROLLUP_MS = 15 * 60_000;
/** The first sync, once Home Assistant's states and the mapping are in. */
const FIRST_SYNC_MS = 20_000;
const HOUR = 3600;
/** Unchanged numbers are written again after this long (well within the store's carry limit). */
export const HEARTBEAT = 3 * HOUR;
/** Hours are summarised a little after they end, when the last minute has been written. */
const ROLLUP_DELAY = 5 * 60;

export interface RecorderStatus {
  lastFlush: string | null;
  pending: number;
  written: number;
}

export class HistoryRecorder {
  private readonly pendingNumbers = new Map<number, { ts: number; value: number }>();
  private pendingEvents: EventRow[] = [];
  private heartbeats: SampleRow[] = [];
  private readonly lastNumber = new Map<number, { ts: number; value: number }>();
  private readonly lastText = new Map<number, { ts: number; value: string }>();
  private flushTimer: NodeJS.Timeout | null = null;
  private rollupTimer: NodeJS.Timeout | null = null;
  private syncTimer: NodeJS.Timeout | null = null;
  private lastFlush: Date | null = null;
  private written = 0;
  private mappingStamp = '';
  private mapped = new Map<string, MappedEntity>();
  private readonly onState = (entityId: string, entity: HassEntity | null) => this.record(entityId, entity);

  constructor(
    private readonly store: HistoryStore,
    private readonly home: HomeService,
    private readonly logger: Logger,
    private readonly now: () => number = Date.now,
  ) {}

  start(): void {
    this.home.on('state', this.onState);
    this.flushTimer = setInterval(() => this.safely('flush', () => this.flush()), FLUSH_MS);
    this.rollupTimer = setInterval(() => {
      this.safely('sync', () => this.sync());
      this.safely('rollup', () => this.rollup());
    }, ROLLUP_MS);
    this.syncTimer = setTimeout(() => this.safely('sync', () => this.sync()), FIRST_SYNC_MS);
    this.flushTimer.unref();
    this.rollupTimer.unref();
    this.syncTimer.unref();
    this.safely('rollup', () => this.rollup());
  }

  stop(): void {
    this.home.off('state', this.onState);
    if (this.flushTimer) clearInterval(this.flushTimer);
    if (this.rollupTimer) clearInterval(this.rollupTimer);
    if (this.syncTimer) clearTimeout(this.syncTimer);
    this.flushTimer = this.rollupTimer = this.syncTimer = null;
    this.safely('flush', () => this.flush());
  }

  status(): RecorderStatus {
    return {
      lastFlush: this.lastFlush ? this.lastFlush.toISOString() : null,
      pending: this.pendingNumbers.size + this.pendingEvents.length + this.heartbeats.length,
      written: this.written,
    };
  }

  private mappedEntity(entityId: string): MappedEntity | undefined {
    const mapping = this.home.currentMapping();
    if (mapping.updatedAt !== this.mappingStamp) {
      this.mappingStamp = mapping.updatedAt;
      this.mapped = new Map(mapping.entities.map((e) => [e.entityId, e]));
    }
    return this.mapped.get(entityId);
  }

  /** Takes in one state change. Only mapped entities are recorded. */
  record(entityId: string, entity: HassEntity | null): void {
    const mapped = this.mappedEntity(entityId);
    if (!mapped || !entity) return;
    const nowSec = Math.floor(this.now() / 1000);
    for (const spec of FIELDS[mapped.role](entity)) {
      const value = spec.read(entity);
      if (value === null) continue;
      const series = this.store.series(entityId, spec.field, spec.kind, mapped.role, mapped.room);
      const stamp = Date.parse(spec.at === 'state' ? entity.last_changed : entity.last_updated);
      const ts = Math.min(nowSec, Number.isFinite(stamp) ? Math.floor(stamp / 1000) : nowSec);
      if (spec.kind === 'number') this.queueNumber(series, ts, value as number);
      else this.queueText(series, ts, String(value));
    }
  }

  private queueNumber(series: SeriesInfo, ts: number, value: number): void {
    const rounded = Math.round(value * 1000) / 1000;
    // Only the latest value per flush (at most one a minute per series).
    this.pendingNumbers.set(series.id, { ts, value: rounded });
  }

  private queueText(series: SeriesInfo, ts: number, value: string): void {
    const last = this.lastText.get(series.id) ?? this.loadLast(series);
    if (last && last.value === value) return;
    const at = last ? Math.max(ts, last.ts) : ts;
    this.pendingEvents.push({ series: series.id, ts: at, value });
    this.lastText.set(series.id, { ts: at, value });
  }

  private loadLast(series: SeriesInfo): { ts: number; value: string } | null {
    const last = this.store.last(series);
    if (!last) return null;
    if (series.kind === 'number') {
      const v = { ts: last.ts, value: Number(last.value) };
      this.lastNumber.set(series.id, v);
      return null;
    }
    const v = { ts: last.ts, value: String(last.value) };
    this.lastText.set(series.id, v);
    return v;
  }

  /**
   * Takes in the current state of every mapped device: values not recorded
   * yet, changes that were missed, and the heartbeat of unchanged numbers.
   * Written with the next flush.
   */
  sync(): number {
    const heartbeats = this.heartbeat();
    for (const m of this.home.currentMapping().entities) {
      const entity = this.home.currentState(m.entityId);
      if (entity) this.record(m.entityId, entity);
    }
    return heartbeats;
  }

  /**
   * Numbers that have not changed for a while are written again (with the
   * current time) if the device still reports them; written with the next flush.
   */
  heartbeat(): number {
    const nowSec = Math.floor(this.now() / 1000);
    let queued = 0;
    for (const series of this.store.allSeries()) {
      if (series.kind !== 'number') continue;
      const mapped = this.mappedEntity(series.entityId);
      if (!mapped) continue;
      if (!this.lastNumber.has(series.id)) this.loadLast(series);
      const last = this.lastNumber.get(series.id);
      if (!last || nowSec - last.ts < HEARTBEAT || this.pendingNumbers.has(series.id)) continue;
      const entity = this.home.currentState(series.entityId);
      const spec = entity && FIELDS[mapped.role](entity).find((f) => f.field === series.field);
      const value = spec ? spec.read(entity) : null;
      if (typeof value !== 'number' || Math.round(value * 1000) / 1000 !== last.value) continue;
      this.heartbeats.push({ series: series.id, ts: nowSec, value: last.value });
      this.lastNumber.set(series.id, { ts: nowSec, value: last.value });
      queued++;
    }
    return queued;
  }

  /** Writes what is pending in one transaction; unchanged numbers are skipped. */
  flush(): number {
    const samples: SampleRow[] = this.heartbeats;
    this.heartbeats = [];
    for (const [id, pending] of this.pendingNumbers) {
      if (!this.lastNumber.has(id)) {
        const series = this.store.allSeries().find((s) => s.id === id);
        if (series) this.loadLast(series);
      }
      const last = this.lastNumber.get(id);
      if (last && last.value === pending.value) continue;
      const ts = last ? Math.max(pending.ts, last.ts) : pending.ts;
      samples.push({ series: id, ts, value: pending.value });
      this.lastNumber.set(id, { ts, value: pending.value });
    }
    const events = this.pendingEvents;
    this.pendingNumbers.clear();
    this.pendingEvents = [];
    this.store.write(samples, events);
    this.written += samples.length + events.length;
    this.lastFlush = new Date(this.now());
    return samples.length + events.length;
  }

  /** Hourly summaries for every complete hour not done yet. */
  rollup(): number {
    const nowSec = Math.floor(this.now() / 1000);
    const upTo = Math.floor((nowSec - ROLLUP_DELAY) / HOUR) * HOUR;
    const done = Number(this.store.meta('rolledUpTo') ?? 0);
    const since = this.store.counts().since;
    if (since === null) return 0;
    const from = Math.max(done, Math.floor(since / HOUR) * HOUR);
    if (upTo <= from) return 0;
    const rows = this.store.rollup(from, upTo);
    this.store.setMeta('rolledUpTo', String(upTo));
    this.store.checkpoint();
    return rows;
  }

  private safely(what: string, fn: () => unknown): void {
    try {
      fn();
    } catch (error) {
      this.logger.error({ err: (error as Error).message }, `History ${what} failed`);
    }
  }
}
