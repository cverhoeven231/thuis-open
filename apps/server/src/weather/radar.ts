/**
 * The rain radar around the house. Buienradar's radar frames in Web Mercator
 * (every 5 minutes: the past hour and their forecast for the next) are laid
 * by the app over a map, centred on the house. The server fetches both: the
 * app never contacts Buienradar or the map server itself.
 *
 * Neither route is a general proxy: frames only by the ids of the current
 * list, map tiles only over the radar's area and for a few zoom levels. The
 * map is the Kadaster's grey BRT-Achtergrondkaart (PDOK, open data, no key);
 * tiles hardly change, so each is kept on disk for a month and asked for once.
 */
import type { RadarFrames } from '@thuis/shared';
import { mkdir, readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { Logger } from '../logger';
import type { HomeProvider } from '../providers/types';
import { WeatherError } from './service';

/** The area of Buienradar's Web Mercator radar image of the Netherlands (as their own site places it). */
export const RADAR_BOUNDS = { north: 54.8, south: 49.5, west: 0, east: 10 } as const;
export const RADAR_META_URL = 'https://image.buienradar.nl/2.0/metadata/sprite/RadarMapRainWebMercatorNL?history=12&forecast=12&skip=0';
/** Map tiles: the Kadaster's BRT-Achtergrondkaart in grey (the app darkens it for the dark theme). */
export const tileUrl = (z: number, x: number, y: number) =>
  `https://service.pdok.nl/kadaster/brt-achtergrondkaart/wmts/v2_0/grijs/EPSG:3857/${z}/${x}/${y}.png`;

export const MAP_ZOOMS = { min: 6, max: 11 } as const;

const META_TTL_MS = 2 * 60_000;
const FRAME_TTL_MS = 15 * 60_000;
const TILE_TTL_MS = 30 * 86_400_000;
const FETCH_TIMEOUT_MS = 8000;
const MAX_FRAME_BYTES = 2 * 1024 * 1024;
const MAX_TILE_BYTES = 1024 * 1024;
const MAX_FRAMES_CACHED = 60;
/** Frame ids stay valid a while after a newer list, so an app with the previous list still gets its frames. */
const MAX_KNOWN_FRAMES = 200;

/** Buienradar's timestamps are UTC without a zone: "2026-10-11T21:20:00". */
const utc = (s: string) => new Date(`${s.replace(/Z$/, '')}Z`);
const digits = (d: Date) => d.toISOString().replace(/\D/g, '').slice(0, 12);

/** The tiles at zoom z that overlap the radar's area. */
export function tileRange(z: number): { x: [number, number]; y: [number, number] } {
  const n = 2 ** z;
  const tx = (lon: number) => Math.floor(((lon + 180) / 360) * n);
  const ty = (lat: number) => {
    const r = (lat * Math.PI) / 180;
    return Math.floor(((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * n);
  };
  return { x: [tx(RADAR_BOUNDS.west), tx(RADAR_BOUNDS.east)], y: [ty(RADAR_BOUNDS.north), ty(RADAR_BOUNDS.south)] };
}

interface Meta {
  at: number;
  data: RadarFrames;
}

export class RadarService {
  private meta: Meta | null = null;
  private readonly urls = new Map<string, string>();
  private readonly frames = new Map<string, { at: number; body: Buffer }>();
  private readonly pendingTiles = new Map<string, Promise<Buffer>>();

  constructor(
    private readonly provider: HomeProvider,
    private readonly cacheDir: string,
    private readonly logger: Logger,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  /** The frames of the past hour and the coming hour, oldest first. */
  async list(now = Date.now()): Promise<RadarFrames> {
    if (this.provider.mode === 'demo') throw new WeatherError(404, 'The radar map is only available in live mode.');
    if (this.meta && now - this.meta.at < META_TTL_MS) return this.meta.data;
    const response = await this.get(RADAR_META_URL, 'Buienradar');
    let raw: { timestamp?: unknown; width?: unknown; height?: unknown; times?: unknown };
    try {
      raw = (await response.json()) as typeof raw;
    } catch {
      throw new WeatherError(502, 'Buienradar gave no usable radar list.');
    }
    const observed = typeof raw.timestamp === 'string' ? utc(raw.timestamp) : null;
    const times = Array.isArray(raw.times) ? raw.times : [];
    const frames: RadarFrames['frames'] = [];
    for (const t of times as Array<{ timestamp?: unknown; url?: unknown }>) {
      if (typeof t.timestamp !== 'string' || typeof t.url !== 'string') continue;
      const time = utc(t.timestamp);
      const url = new URL(t.url);
      if (Number.isNaN(time.getTime()) || url.protocol !== 'https:' || !url.hostname.endsWith('buienradar.nl')) continue;
      // The run is part of the id: a new run re-forecasts the same minutes.
      const id = `${url.searchParams.get('runTimestamp') ?? digits(observed ?? time)}-${digits(time)}`;
      this.urls.delete(id);
      this.urls.set(id, url.toString());
      frames.push({ id, time: time.toISOString(), forecast: observed !== null && time > observed });
    }
    if (!frames.length || !observed || Number.isNaN(observed.getTime())) throw new WeatherError(502, 'Buienradar gave no radar images.');
    const data: RadarFrames = {
      bounds: RADAR_BOUNDS,
      observedAt: observed.toISOString(),
      frames,
      fetchedAt: new Date(now).toISOString(),
    };
    this.meta = { at: now, data };
    while (this.urls.size > MAX_KNOWN_FRAMES) this.urls.delete(this.urls.keys().next().value!);
    return data;
  }

  /** One frame (a transparent PNG), only from the current list. */
  async frame(id: string, now = Date.now()): Promise<Buffer> {
    if (this.provider.mode === 'demo') throw new WeatherError(404, 'The radar map is only available in live mode.');
    const cached = this.frames.get(id);
    if (cached && now - cached.at < FRAME_TTL_MS) return cached.body;
    if (!this.meta) await this.list(now);
    const url = this.urls.get(id);
    if (!url) throw new WeatherError(404, 'This radar image is not available (any more).');
    const body = await this.png(await this.get(url, 'Buienradar'), MAX_FRAME_BYTES);
    for (const [key, value] of this.frames) if (now - value.at >= FRAME_TTL_MS) this.frames.delete(key);
    while (this.frames.size >= MAX_FRAMES_CACHED) this.frames.delete(this.frames.keys().next().value!);
    this.frames.set(id, { at: now, body });
    return body;
  }

  /** A map tile over the radar's area, from disk when it's there and less than a month old. */
  async tile(z: number, x: number, y: number, now = Date.now()): Promise<Buffer> {
    const range = tileRange(z);
    if (z < MAP_ZOOMS.min || z > MAP_ZOOMS.max || x < range.x[0] || x > range.x[1] || y < range.y[0] || y > range.y[1])
      throw new WeatherError(404, 'Outside the map.');
    const file = path.join(this.cacheDir, String(z), String(x), `${y}.png`);
    try {
      const info = await stat(file);
      if (now - info.mtimeMs < TILE_TTL_MS) return await readFile(file);
    } catch {
      // Not on disk yet.
    }
    const key = `${z}/${x}/${y}`;
    let pending = this.pendingTiles.get(key);
    if (!pending) {
      pending = (async () => {
        const body = await this.png(await this.get(tileUrl(z, x, y), 'De kaartserver (PDOK)'), MAX_TILE_BYTES);
        try {
          await mkdir(path.dirname(file), { recursive: true });
          await writeFile(`${file}.tmp`, body);
          await rename(`${file}.tmp`, file);
        } catch (error) {
          this.logger.debug({ err: (error as Error).message }, 'Map tile not cached');
        }
        return body;
      })().finally(() => this.pendingTiles.delete(key));
      this.pendingTiles.set(key, pending);
    }
    return pending;
  }

  private async png(response: Response, max: number): Promise<Buffer> {
    const type = (response.headers.get('content-type') ?? '').split(';')[0]!.trim();
    if (type !== 'image/png') throw new WeatherError(502, 'No image received.');
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length > max) throw new WeatherError(502, 'The image is too large.');
    return body;
  }

  private async get(url: string, who: string): Promise<Response> {
    let response: Response;
    try {
      response = await this.fetchImpl(url, {
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
        redirect: 'follow',
        headers: { 'user-agent': 'Thuis/1 (home dashboard)' },
      });
    } catch (error) {
      this.logger.warn({ err: (error as Error).message, host: new URL(url).host }, 'Radar source not reachable');
      throw new WeatherError(502, `${who} is not reachable.`);
    }
    if (!response.ok) throw new WeatherError(502, `${who} answered with ${response.status}.`);
    return response;
  }
}
