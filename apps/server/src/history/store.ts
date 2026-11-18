/**
 * Long-term history of the mapped devices, in one SQLite file next to the
 * mapping (so Home Assistant's backups of the app include it).
 *
 * - series: one row per entity + field ("climate.radiator_office" + "hvac_action")
 * - sample: numbers (temperatures, humidity, brightness, …), at most one per minute per series
 * - event:  states (on/off, heating/idle, playing/paused, cleaning/docked, scene activations)
 * - hourly: time-weighted mean, min and max per hour of every number series, kept forever,
 *           so charts over months and years stay quick
 *
 * Writes are batched (one transaction a minute, from the recorder) in WAL mode
 * with synchronous=NORMAL: little wear on an SD card, and a crash loses at most
 * the last minute.
 */
import { mkdirSync, statSync } from 'node:fs';
import path from 'node:path';
import type { DatabaseSync, StatementSync } from 'node:sqlite';

export type FieldKind = 'number' | 'text';

export interface SeriesInfo {
  id: number;
  entityId: string;
  field: string;
  kind: FieldKind;
  role: string | null;
  room: string | null;
}

export interface SampleRow {
  series: number;
  /** Unix seconds. */
  ts: number;
  value: number;
}

export interface EventRow {
  series: number;
  ts: number;
  value: string;
}

export interface HourlyRow {
  series: number;
  /** Unix seconds at the start of the (UTC) hour. */
  hour: number;
  mean: number;
  min: number;
  max: number;
  n: number;
}

const SCHEMA = `
CREATE TABLE IF NOT EXISTS series (
  id INTEGER PRIMARY KEY,
  entity_id TEXT NOT NULL,
  field TEXT NOT NULL,
  kind TEXT NOT NULL,
  role TEXT,
  room TEXT,
  UNIQUE (entity_id, field)
);
CREATE TABLE IF NOT EXISTS sample (series INTEGER NOT NULL, ts INTEGER NOT NULL, value REAL NOT NULL);
CREATE INDEX IF NOT EXISTS sample_series_ts ON sample (series, ts);
CREATE TABLE IF NOT EXISTS event (series INTEGER NOT NULL, ts INTEGER NOT NULL, value TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS event_series_ts ON event (series, ts);
CREATE TABLE IF NOT EXISTS hourly (
  series INTEGER NOT NULL,
  hour INTEGER NOT NULL,
  mean REAL NOT NULL,
  min REAL NOT NULL,
  max REAL NOT NULL,
  n INTEGER NOT NULL,
  PRIMARY KEY (series, hour)
) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT NOT NULL);
`;

const HOUR = 3600;
/** A value older than this is not carried into the next hour (the device was probably silent or gone). */
const CARRY_LIMIT = 6 * HOUR;

export class HistoryStore {
  private readonly stmt: Record<string, StatementSync>;
  private readonly seriesByKey = new Map<string, SeriesInfo>();

  constructor(
    private readonly db: DatabaseSync,
    readonly file: string,
  ) {
    this.db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 2000;');
    this.db.exec(SCHEMA);
    this.stmt = {
      insertSeries: this.db.prepare('INSERT INTO series (entity_id, field, kind, role, room) VALUES (?, ?, ?, ?, ?)'),
      updateSeries: this.db.prepare('UPDATE series SET role = ?, room = ? WHERE id = ?'),
      insertSample: this.db.prepare('INSERT INTO sample (series, ts, value) VALUES (?, ?, ?)'),
      insertEvent: this.db.prepare('INSERT INTO event (series, ts, value) VALUES (?, ?, ?)'),
      lastSample: this.db.prepare('SELECT ts, value FROM sample WHERE series = ? ORDER BY ts DESC LIMIT 1'),
      lastEvent: this.db.prepare('SELECT ts, value FROM event WHERE series = ? ORDER BY ts DESC LIMIT 1'),
      upsertHourly: this.db.prepare(
        'INSERT INTO hourly (series, hour, mean, min, max, n) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (series, hour) DO UPDATE SET mean = excluded.mean, min = excluded.min, max = excluded.max, n = excluded.n',
      ),
      getMeta: this.db.prepare('SELECT v FROM meta WHERE k = ?'),
      setMeta: this.db.prepare('INSERT INTO meta (k, v) VALUES (?, ?) ON CONFLICT (k) DO UPDATE SET v = excluded.v'),
    };
    for (const row of this.db.prepare('SELECT id, entity_id, field, kind, role, room FROM series').all() as unknown as Array<Record<string, unknown>>) {
      const info: SeriesInfo = {
        id: Number(row.id),
        entityId: String(row.entity_id),
        field: String(row.field),
        kind: row.kind === 'number' ? 'number' : 'text',
        role: row.role === null ? null : String(row.role),
        room: row.room === null ? null : String(row.room),
      };
      this.seriesByKey.set(`${info.entityId}|${info.field}`, info);
    }
  }

  /** The series for an entity's field, created on first use; role and room follow the mapping. */
  series(entityId: string, field: string, kind: FieldKind, role: string | null, room: string | null): SeriesInfo {
    const key = `${entityId}|${field}`;
    const existing = this.seriesByKey.get(key);
    if (existing) {
      if (existing.role !== role || existing.room !== room) {
        this.stmt.updateSeries!.run(role, room, existing.id);
        existing.role = role;
        existing.room = room;
      }
      return existing;
    }
    const result = this.stmt.insertSeries!.run(entityId, field, kind, role, room);
    const info: SeriesInfo = { id: Number(result.lastInsertRowid), entityId, field, kind, role, room };
    this.seriesByKey.set(key, info);
    return info;
  }

  allSeries(): SeriesInfo[] {
    return [...this.seriesByKey.values()];
  }

  /** The last stored value of a series (to avoid writing duplicates after a restart). */
  last(series: SeriesInfo): { ts: number; value: number | string } | null {
    const row = (series.kind === 'number' ? this.stmt.lastSample! : this.stmt.lastEvent!).get(series.id) as
      | { ts: number; value: number | string }
      | undefined;
    return row ? { ts: Number(row.ts), value: row.value } : null;
  }

  /** Everything in one transaction. */
  write(samples: SampleRow[], events: EventRow[]): void {
    if (!samples.length && !events.length) return;
    this.db.exec('BEGIN');
    try {
      for (const s of samples) this.stmt.insertSample!.run(s.series, s.ts, s.value);
      for (const e of events) this.stmt.insertEvent!.run(e.series, e.ts, e.value);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  meta(key: string): string | null {
    const row = this.stmt.getMeta!.get(key) as { v: string } | undefined;
    return row ? row.v : null;
  }

  setMeta(key: string, value: string): void {
    this.stmt.setMeta!.run(key, value);
  }

  /**
   * Hourly time-weighted mean, min and max for all number series, for the
   * complete hours in [fromHour, toHour), written to the hourly table.
   */
  rollup(fromHour: number, toHour: number): number {
    if (toHour <= fromHour) return 0;
    const rows = this.computeHourly([...this.seriesByKey.values()], fromHour, toHour);
    this.db.exec('BEGIN');
    try {
      for (const r of rows) this.stmt.upsertHourly!.run(r.series, r.hour, r.mean, r.min, r.max, r.n);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
    return rows.length;
  }

  /**
   * Time-weighted mean, min and max per hour in [fromHour, toHour) from the
   * samples, without storing them (also for the hour still running, up to
   * `until`). The value at the start of an hour is the last one before it (if
   * recent), so a sensor that reports only on change still counts for the
   * whole hour.
   */
  computeHourly(list: SeriesInfo[], fromHour: number, toHour: number, until = Number.POSITIVE_INFINITY): HourlyRow[] {
    const out: HourlyRow[] = [];
    if (toHour <= fromHour) return out;
    const samplesIn = this.db.prepare('SELECT ts, value FROM sample WHERE series = ? AND ts >= ? AND ts < ? ORDER BY ts');
    const before = this.db.prepare('SELECT ts, value FROM sample WHERE series = ? AND ts < ? ORDER BY ts DESC LIMIT 1');
    for (const series of list) {
      if (series.kind !== 'number') continue;
      const rows = samplesIn.all(series.id, fromHour, toHour) as Array<{ ts: number; value: number }>;
      const prior = before.get(series.id, fromHour) as { ts: number; value: number } | undefined;
      let current = prior && fromHour - Number(prior.ts) <= CARRY_LIMIT ? { ts: Number(prior.ts), value: Number(prior.value) } : null;
      let i = 0;
      for (let hour = fromHour; hour < toHour && hour < until; hour += HOUR) {
        const end = Math.min(hour + HOUR, until);
        let weighted = 0;
        let covered = 0;
        let min = Infinity;
        let max = -Infinity;
        let n = 0;
        let cursor = hour;
        if (current && hour - current.ts > CARRY_LIMIT) current = null;
        while (i < rows.length && Number(rows[i]!.ts) < hour + HOUR) {
          const row = rows[i]!;
          const ts = Number(row.ts);
          if (current) {
            weighted += current.value * (ts - cursor);
            covered += ts - cursor;
            min = Math.min(min, current.value);
            max = Math.max(max, current.value);
          }
          current = { ts, value: Number(row.value) };
          cursor = ts;
          n++;
          i++;
        }
        if (current) {
          weighted += current.value * Math.max(0, end - cursor);
          covered += Math.max(0, end - cursor);
          min = Math.min(min, current.value);
          max = Math.max(max, current.value);
        }
        if (covered > 0) out.push({ series: series.id, hour, mean: weighted / covered, min, max, n });
        else if (n > 0 && current) out.push({ series: series.id, hour, mean: current.value, min, max, n });
      }
    }
    return out;
  }

  hourly(seriesIds: number[], from: number, to: number): HourlyRow[] {
    if (!seriesIds.length) return [];
    const rows = this.db
      .prepare(`SELECT series, hour, mean, min, max, n FROM hourly WHERE series IN (${seriesIds.map(() => '?').join(',')}) AND hour >= ? AND hour < ? ORDER BY hour`)
      .all(...seriesIds, from, to) as unknown as HourlyRow[];
    return rows.map((r) => ({ series: Number(r.series), hour: Number(r.hour), mean: Number(r.mean), min: Number(r.min), max: Number(r.max), n: Number(r.n) }));
  }

  /** Samples of the series in [from, to), in time order. */
  samples(seriesIds: number[], from: number, to: number): SampleRow[] {
    if (!seriesIds.length) return [];
    const rows = this.db
      .prepare(`SELECT series, ts, value FROM sample WHERE series IN (${seriesIds.map(() => '?').join(',')}) AND ts >= ? AND ts < ? ORDER BY ts`)
      .all(...seriesIds, from, to) as unknown as SampleRow[];
    return rows.map((r) => ({ series: Number(r.series), ts: Number(r.ts), value: Number(r.value) }));
  }

  /** Events of the series in [from, to), plus the last one before `from` (the state at the start). */
  events(seriesIds: number[], from: number, to: number): EventRow[] {
    if (!seriesIds.length) return [];
    const marks = seriesIds.map(() => '?').join(',');
    const start = this.db
      .prepare(
        `SELECT e.series, e.ts, e.value FROM event e JOIN (SELECT series, MAX(ts) AS ts FROM event WHERE series IN (${marks}) AND ts < ? GROUP BY series) b ON b.series = e.series AND b.ts = e.ts`,
      )
      .all(...seriesIds, from) as unknown as EventRow[];
    const within = this.db
      .prepare(`SELECT series, ts, value FROM event WHERE series IN (${marks}) AND ts >= ? AND ts < ? ORDER BY ts`)
      .all(...seriesIds, from, to) as unknown as EventRow[];
    return [...start, ...within].map((r) => ({ series: Number(r.series), ts: Number(r.ts), value: String(r.value) }));
  }

  /** Rows of a table in id order, for the export (paged, so memory stays flat). */
  page(table: 'sample' | 'event', afterRowid: number, limit: number): Array<{ rowid: number; series: number; ts: number; value: number | string }> {
    return this.db
      .prepare(`SELECT rowid, series, ts, value FROM ${table} WHERE rowid > ? ORDER BY rowid LIMIT ?`)
      .all(afterRowid, limit) as unknown as Array<{ rowid: number; series: number; ts: number; value: number | string }>;
  }

  counts(): { samples: number; events: number; hourly: number; series: number; since: number | null } {
    const one = (sql: string) => Number((this.db.prepare(sql).get() as Record<string, unknown>).n ?? 0);
    const since = this.db.prepare('SELECT MIN(ts) AS ts FROM (SELECT MIN(ts) AS ts FROM sample UNION ALL SELECT MIN(ts) FROM event)').get() as {
      ts: number | null;
    };
    return {
      samples: one('SELECT COUNT(*) AS n FROM sample'),
      events: one('SELECT COUNT(*) AS n FROM event'),
      hourly: one('SELECT COUNT(*) AS n FROM hourly'),
      series: this.seriesByKey.size,
      since: since.ts === null ? null : Number(since.ts),
    };
  }

  /** The latest moment anything was recorded before `before` (unix seconds), or null. */
  latest(before = Number.MAX_SAFE_INTEGER): number | null {
    const row = this.db
      .prepare('SELECT MAX(ts) AS ts FROM (SELECT MAX(ts) AS ts FROM sample WHERE ts < ? UNION ALL SELECT MAX(ts) FROM event WHERE ts < ?)')
      .get(before, before) as { ts: number | null };
    return row.ts === null ? null : Number(row.ts);
  }

  /** Database plus write-ahead log, in bytes. */
  sizeBytes(): number {
    const size = (f: string) => {
      try {
        return statSync(f).size;
      } catch {
        return 0;
      }
    };
    return size(this.file) + size(`${this.file}-wal`);
  }

  /** Fold the write-ahead log into the database (e.g. hourly), so the WAL file stays small. */
  checkpoint(): void {
    this.db.exec('PRAGMA wal_checkpoint(TRUNCATE);');
  }

  close(): void {
    try {
      this.checkpoint();
    } finally {
      this.db.close();
    }
  }
}

/**
 * Opens (or creates) the history database. `node:sqlite` is loaded here and
 * not at startup: should a Node version lack it, only the history is off.
 */
export async function openHistoryStore(file: string): Promise<HistoryStore> {
  const { DatabaseSync } = await import('node:sqlite');
  mkdirSync(path.dirname(file), { recursive: true });
  return new HistoryStore(new DatabaseSync(file), file);
}
