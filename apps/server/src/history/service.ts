/**
 * The history as the routes see it: status (including Home Assistant's own
 * backups), summaries and a full export. Disabled (with a reason) when the
 * database could not be opened; the rest of the server is unaffected.
 */
import { Readable } from 'node:stream';
import { createGzip } from 'node:zlib';
import { emptyMapping, energyKwh, type HaBackupStatus, type HistoryInsights, type HistoryStatus, type HistorySummary, type InsightStep, type Mapping, type SolarProduction } from '@thuis/shared';
import type { HomeService } from '../home';
import type { Logger } from '../logger';
import type { HomeProvider } from '../providers/types';
import { seedDemoHistory } from './demoSeed';
import { buildInsights, type SeriesLabel } from './insights';
import { HistoryRecorder } from './recorder';
import { solarProduction } from './solar';
import { openHistoryStore, type HistoryStore } from './store';
import { summarize } from './summary';
import { Zone } from './zone';

const HOUR = 3600;
/** How far back the demo's made-up history goes. */
const DEMO_DAYS = 400;

export interface InsightsRequest {
  from: number;
  to: number;
  bucket: InsightStep;
  resolution: InsightStep;
  timeZone: string;
}

const isoOrNull = (state: string | undefined) => (state && !Number.isNaN(Date.parse(state)) ? new Date(state).toISOString() : null);

/** Home Assistant's backup sensors (`sensor.backup_*`), the only entities read outside the mapping, and only these. */
export function haBackupStatus(states: ReadonlyMap<string, { state: string }>): HaBackupStatus {
  const find = (suffix: string) => {
    for (const [id, entity] of states) if (id.startsWith('sensor.backup_') && id.endsWith(suffix)) return entity.state;
    return undefined;
  };
  const lastSuccessful = find('last_successful_automatic_backup');
  const next = find('next_scheduled_automatic_backup');
  const state = find('backup_manager_state');
  return {
    available: lastSuccessful !== undefined || next !== undefined || state !== undefined,
    scheduled: isoOrNull(next) !== null,
    lastSuccessful: isoOrNull(lastSuccessful),
    lastAttempted: isoOrNull(find('last_attempted_automatic_backup')),
    next: isoOrNull(next),
    state: state ?? null,
  };
}

export class HistoryService {
  private readonly startedAt = Math.floor(Date.now() / 1000);
  private demoSeed: { timer: NodeJS.Timeout; mapping: () => Mapping } | null = null;
  private readonly zones = new Map<string, Zone>();

  private constructor(
    private readonly provider: HomeProvider,
    private readonly store: HistoryStore | null,
    private readonly recorder: HistoryRecorder | null,
    private readonly reason: string | null,
    private readonly logger: Logger | null = null,
    private readonly mapping: () => Mapping = emptyMapping,
  ) {}

  static async open(file: string, provider: HomeProvider, home: HomeService, logger: Logger): Promise<HistoryService> {
    try {
      const store = await openHistoryStore(file);
      const recorder = new HistoryRecorder(store, home, logger);
      recorder.start();
      logger.info({ file }, 'History recording');
      return new HistoryService(provider, store, recorder, null, logger, () => home.currentMapping());
    } catch (error) {
      logger.error({ err: (error as Error).message }, 'History unavailable');
      return new HistoryService(provider, null, null, `Could not open the history: ${(error as Error).message}`);
    }
  }

  status(): HistoryStatus {
    const backup = haBackupStatus(this.provider.states());
    if (!this.store || !this.recorder) {
      return { enabled: false, reason: this.reason, sizeBytes: 0, since: null, samples: 0, events: 0, series: 0, lastFlush: null, backup };
    }
    const counts = this.store.counts();
    return {
      enabled: true,
      reason: null,
      sizeBytes: this.store.sizeBytes(),
      since: counts.since === null ? null : new Date(counts.since * 1000).toISOString(),
      samples: counts.samples,
      events: counts.events,
      series: counts.series,
      lastFlush: this.recorder.status().lastFlush,
      backup,
    };
  }

  summary(days: number): HistorySummary | null {
    this.seedDemoNow();
    return this.store ? summarize(this.store, days, Math.floor(Date.now() / 1000)) : null;
  }

  /** The numbers for the Insights screen over one period. */
  insights(request: InsightsRequest): HistoryInsights | null {
    if (!this.store) return null;
    this.seedDemoNow();
    const zone = this.zone(request.timeZone);
    return buildInsights(
      this.store,
      { ...request, zone, now: Math.floor(Date.now() / 1000), simulated: this.provider.mode === 'demo' },
      this.label,
    );
  }

  /** What the solar panels produced per day, today last; null without a history. */
  solar(timeZone: string): SolarProduction | null {
    if (!this.store) return null;
    this.seedDemoNow();
    const states = this.provider.states();
    const meters = this.mapping()
      .entities.filter((e) => e.role === 'solar_energy')
      .map((e) => ({ entityId: e.entityId, kwh: energyKwh(states.get(e.entityId)) }));
    return solarProduction(this.store, meters, this.zone(timeZone), Math.floor(Date.now() / 1000));
  }

  private zone(timeZone: string): Zone {
    let zone = this.zones.get(timeZone);
    if (!zone) this.zones.set(timeZone, (zone = new Zone(timeZone)));
    return zone;
  }

  /** Name and unit of a recorded series, from Home Assistant's current state of the entity. */
  private readonly label: SeriesLabel = (entityId, field) => {
    const attributes = this.provider.states().get(entityId)?.attributes ?? {};
    const text = (v: unknown) => (typeof v === 'string' && v ? v : null);
    const name = text(attributes.friendly_name);
    if (field === 'state') return { name, unit: text(attributes.unit_of_measurement) };
    if (/temperature/.test(field)) return { name, unit: text(attributes.temperature_unit) ?? '°C' };
    if (field === 'humidity' || field === 'cloud_coverage' || field === 'battery_level') return { name, unit: '%' };
    if (field === 'wind_speed') return { name, unit: text(attributes.wind_speed_unit) };
    return { name, unit: null };
  };

  /**
   * Demo only: fill the history with a made-up past (up to the moment this
   * server started), a little after startup so it doesn't slow the start.
   */
  scheduleDemoHistory(mapping: () => Mapping, delayMs = 1500): void {
    if (this.provider.mode !== 'demo' || !this.store) return;
    const timer = setTimeout(() => this.seedDemoNow(), delayMs);
    timer.unref();
    this.demoSeed = { timer, mapping };
  }

  private seedDemoNow(): void {
    const pending = this.demoSeed;
    if (!pending || !this.store || !this.recorder) return;
    this.demoSeed = null;
    clearTimeout(pending.timer);
    try {
      const end = this.startedAt - 60;
      const start = Math.max(end - DEMO_DAYS * 24 * HOUR, this.store.latest(this.startedAt) ?? 0);
      if (end - start < HOUR) return;
      const zone = new Zone(Intl.DateTimeFormat().resolvedOptions().timeZone);
      const written = seedDemoHistory(this.store, pending.mapping().entities, start, end, zone);
      // Hours already summarised before the made-up past was added are summarised again.
      const done = Number(this.store.meta('rolledUpTo') ?? 0);
      if (done > start) this.store.rollup(Math.floor(start / HOUR) * HOUR, done);
      this.recorder.rollup();
      this.logger?.info({ ...written, days: Math.round((end - start) / 86_400) }, 'Demo history simulated');
    } catch (error) {
      this.logger?.error({ err: (error as Error).message }, 'Demo history failed');
    }
  }

  /**
   * Everything as gzipped NDJSON: a header line, the series, then all samples,
   * events and hourly rows. Read in pages, so memory stays flat however large.
   */
  export(): Readable | null {
    const store = this.store;
    if (!store) return null;
    async function* lines() {
      yield `${JSON.stringify({ type: 'thuis-history', version: 1, exportedAt: new Date().toISOString() })}\n`;
      for (const s of store!.allSeries()) yield `${JSON.stringify({ type: 'series', ...s })}\n`;
      for (const table of ['sample', 'event'] as const) {
        let after = 0;
        for (;;) {
          const rows = store!.page(table, after, 5000);
          if (!rows.length) break;
          after = Number(rows.at(-1)!.rowid);
          yield rows.map((r) => JSON.stringify({ type: table, series: Number(r.series), ts: Number(r.ts), value: r.value })).join('\n') + '\n';
        }
      }
      const series = store!.allSeries().filter((s) => s.kind === 'number');
      for (const s of series) {
        const rows = store!.hourly([s.id], 0, Number.MAX_SAFE_INTEGER);
        if (rows.length) yield rows.map((r) => JSON.stringify({ type: 'hourly', ...r })).join('\n') + '\n';
      }
    }
    return Readable.from(lines()).pipe(createGzip());
  }

  close(): void {
    if (this.demoSeed) clearTimeout(this.demoSeed.timer);
    this.demoSeed = null;
    this.recorder?.stop();
    this.store?.close();
  }
}
