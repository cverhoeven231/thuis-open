import type { RadarFrames } from '@thuis/shared';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../../components/Icon';
import { Segmented } from '../../components/ui';
import { useT } from '../../i18n';
import { useReducedMotionPref } from '../../lib/environment';
import { formatTime } from '../../lib/format';
import { api, ApiError } from '../settings/api';

const TILE = 256;
const REFRESH_MS = 5 * 60_000;
/** One frame per step while playing; the latest frames linger a little before it starts over. */
const STEP_MS = 420;
const HOLD_MS = 1400;
/** The tile zooms the server serves (see weather/radar.ts). */
const ZOOM = { min: 6, max: 11 };

type View = 'nearby' | 'country';
/** How much of the land the map shows across its width, and where it's centred (the house, or the Netherlands). */
const VIEWS: Record<View, { km: number; center?: { latitude: number; longitude: number } }> = {
  nearby: { km: 70 },
  country: { km: 330, center: { latitude: 52.15, longitude: 5.3 } },
};

// Web Mercator in pixels at a (fractional) zoom level, as map tiles use it.
const worldX = (lon: number, z: number) => ((lon + 180) / 360) * TILE * 2 ** z;
function worldY(lat: number, z: number) {
  const r = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * TILE * 2 ** z;
}

/**
 * Buienradar's rain radar around the house: the past hour and their forecast
 * for the next, in 5-minute frames over the Kadaster's grey map (darkened in
 * the dark theme), with the house marked. Plays by itself (not with reduced motion);
 * the slider picks a moment. "Netherlands" zooms out to the whole country.
 */
export function RadarMap({ site }: { site: { latitude: number; longitude: number } }) {
  const t = useT();
  const reduced = useReducedMotionPref();
  const [view, setView] = useState<View>('nearby');
  const [data, setData] = useState<RadarFrames | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [index, setIndex] = useState<number | null>(null);
  const [playing, setPlaying] = useState(!reduced);
  const [loaded, setLoaded] = useState<ReadonlySet<string>>(() => new Set());
  const box = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => setSize({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api.radarFrames().then(
        (d) => {
          if (!alive) return;
          setData(d);
          setError(null);
        },
        (e: unknown) => alive && setError(e instanceof ApiError ? e.message : t('weather.panel.unavailable')),
      );
    void load();
    const timer = window.setInterval(load, REFRESH_MS);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, []);

  const frames = data?.frames ?? [];
  const nowIndex = Math.max(
    0,
    frames.findIndex((f) => f.time === data?.observedAt),
  );
  const current = Math.min(index ?? nowIndex, frames.length - 1);
  const ready = frames.length > 0 && frames.every((f) => loaded.has(f.id));

  // Play: step through the frames, linger on the last one, start over.
  useEffect(() => {
    if (!playing || !ready || frames.length < 2) return;
    const last = current >= frames.length - 1;
    const timer = window.setTimeout(() => setIndex(last ? 0 : current + 1), last ? HOLD_MS : current === nowIndex ? STEP_MS * 2 : STEP_MS);
    return () => window.clearTimeout(timer);
  }, [playing, ready, current, frames.length, nowIndex]);

  const layout = useMemo(() => {
    if (!size.w || !data) return null;
    const { km, center = site } = VIEWS[view];
    const metersPerPixel = (km * 1000) / size.w;
    // The nearest whole zoom level, so the map's lettering is at its own size.
    const zoom = Math.min(
      ZOOM.max,
      Math.max(ZOOM.min, Math.round(Math.log2((156_543.034 * Math.cos((center.latitude * Math.PI) / 180)) / metersPerPixel))),
    );
    const tileZoom = zoom;
    const tileSize = TILE;
    const left = worldX(center.longitude, zoom) - size.w / 2;
    const top = worldY(center.latitude, zoom) - size.h / 2;
    const b = data.bounds;
    // Only tiles over the radar's area exist on the server.
    const n = 2 ** tileZoom;
    const minX = Math.max(Math.floor(left / tileSize), Math.floor(((b.west + 180) / 360) * n));
    const maxX = Math.min(Math.floor((left + size.w) / tileSize), Math.floor(((b.east + 180) / 360) * n));
    const minY = Math.max(Math.floor(top / tileSize), Math.floor(worldY(b.north, tileZoom) / TILE));
    const maxY = Math.min(Math.floor((top + size.h) / tileSize), Math.floor(worldY(b.south, tileZoom) / TILE));
    const tiles: Array<{ key: string; x: number; y: number; src: string }> = [];
    for (let x = minX; x <= maxX; x++)
      for (let y = minY; y <= maxY; y++)
        tiles.push({
          key: `${tileZoom}/${x}/${y}`,
          x: x * tileSize - left,
          y: y * tileSize - top,
          src: `api/weather/map/${tileZoom}/${x}/${y}`,
        });
    return {
      tiles,
      tileSize,
      radar: {
        left: worldX(b.west, zoom) - left,
        top: worldY(b.north, zoom) - top,
        width: worldX(b.east, zoom) - worldX(b.west, zoom),
        height: worldY(b.south, zoom) - worldY(b.north, zoom),
      },
      home: { x: worldX(site.longitude, zoom) - left, y: worldY(site.latitude, zoom) - top },
    };
  }, [size, data, view, site.latitude, site.longitude]); // eslint-disable-line react-hooks/exhaustive-deps

  const frame = frames[current];
  const label = frame ? formatTime(new Date(frame.time)) : '';
  const when = !frame ? '' : frame.time === data?.observedAt ? t('weather.radar.now') : frame.forecast ? t('weather.radar.forecast') : t('weather.radar.observed');

  return (
    <figure className="radar">
      <div className="radar__map" ref={box} aria-label={t('weather.radar.label', { time: label, when: when.toLowerCase() })} role="img">
        {layout && (
          <>
            <div className="radar__tiles" aria-hidden="true">
              {layout.tiles.map((tile) => (
                <img
                  key={tile.key}
                  src={tile.src}
                  alt=""
                  draggable={false}
                  style={{ left: tile.x, top: tile.y, width: layout.tileSize, height: layout.tileSize }}
                />
              ))}
            </div>
            <div className="radar__rain" aria-hidden="true">
              {frames.map((f, i) => (
                <img
                  key={f.id}
                  src={`api/weather/radar/frames/${f.id}`}
                  alt=""
                  draggable={false}
                  className={i === current ? 'is-current' : undefined}
                  style={layout.radar}
                  onLoad={() => setLoaded((s) => new Set(s).add(f.id))}
                  onError={() => setLoaded((s) => new Set(s).add(f.id))}
                />
              ))}
            </div>
            <span className="radar__home" style={{ left: layout.home.x, top: layout.home.y }} aria-hidden="true" />
          </>
        )}
        {frame && (
          <span className={`radar__time${frame.forecast ? ' is-forecast' : ''}`} aria-hidden="true">
            <strong className="tabular">{label}</strong>
            {when}
          </span>
        )}
        <div className="radar__view">
          <Segmented
            label={t('weather.radar.map')}
            size="sm"
            value={view}
            options={[
              { value: 'nearby', label: t('weather.radar.nearby') },
              { value: 'country', label: t('weather.radar.country') },
            ]}
            onChange={setView}
          />
        </div>
        {error && !data && <p className="radar__state">{error}</p>}
        {!error && !ready && <span className="radar__loading" aria-hidden="true" />}
      </div>

      {frames.length > 1 && (
        <div className="radar__controls">
          <button
            type="button"
            className="radar__play"
            aria-label={playing ? t('weather.radar.pause') : t('weather.radar.play')}
            onClick={() => setPlaying((p) => !p)}
          >
            <Icon name={playing ? 'pause' : 'play'} size={18} />
          </button>
          <div className="radar__track" style={{ '--now': nowIndex / (frames.length - 1) } as React.CSSProperties}>
            <input
              type="range"
              min={0}
              max={frames.length - 1}
              step={1}
              value={current}
              aria-label={t('weather.radar.moment')}
              aria-valuetext={`${label}, ${when.toLowerCase()}`}
              onChange={(e) => {
                setPlaying(false);
                setIndex(Number(e.target.value));
              }}
            />
          </div>
        </div>
      )}
      <figcaption>{t('weather.radar.caption')}</figcaption>
    </figure>
  );
}
