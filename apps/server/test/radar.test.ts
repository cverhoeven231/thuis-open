import { mkdtemp, readdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { silentLogger } from '../src/logger';
import { DemoProvider } from '../src/providers/demo/demoProvider';
import type { HomeProvider } from '../src/providers/types';
import { RADAR_META_URL, RadarService, tileRange, tileUrl } from '../src/weather/radar';

const live = { mode: 'live' } as unknown as HomeProvider;
const frameUrl = (stamp: string) =>
  `https://image.buienradar.nl/2.0/image/single/RadarMapRainWebmercatorNL?extension=png&width=1058&height=915&runTimestamp=202610112120&timestamp=${stamp}`;
const meta = {
  timestamp: '2026-10-11T21:20:00',
  times: [
    { timestamp: '2026-10-11T21:15:00', url: frameUrl('202610112115') },
    { timestamp: '2026-10-11T21:20:00', url: frameUrl('202610112120') },
    { timestamp: '2026-10-11T21:25:00', url: frameUrl('202610112125') },
    { timestamp: '2026-10-11T21:30:00', url: 'https://example.com/elsewhere.png' },
  ],
};
const png = () => new Response(Buffer.from([0x89, 0x50, 0x4e, 0x47]), { status: 200, headers: { 'content-type': 'image/png' } });

function service(dir = tmpdir()) {
  const fetchImpl = vi.fn(async (url: string) => (url === RADAR_META_URL ? Response.json(meta) : png()));
  return { fetchImpl, radar: new RadarService(live, dir, silentLogger, fetchImpl as unknown as typeof fetch) };
}

describe('rain radar', () => {
  it("lists Buienradar's frames in UTC, marks the forecast, and ignores other hosts", async () => {
    const { radar } = service();
    const list = await radar.list(Date.parse('2026-10-11T21:22:00Z'));
    expect(list.observedAt).toBe('2026-10-11T21:20:00.000Z');
    expect(list.frames).toEqual([
      { id: '202610112120-202610112115', time: '2026-10-11T21:15:00.000Z', forecast: false },
      { id: '202610112120-202610112120', time: '2026-10-11T21:20:00.000Z', forecast: false },
      { id: '202610112120-202610112125', time: '2026-10-11T21:25:00.000Z', forecast: true },
    ]);
    expect(list.bounds).toEqual({ north: 54.8, south: 49.5, west: 0, east: 10 });
  });

  it('serves frames only by the ids it listed, and caches them', async () => {
    const { radar, fetchImpl } = service();
    await radar.list();
    await radar.frame('202610112120-202610112120');
    await radar.frame('202610112120-202610112120');
    expect(fetchImpl).toHaveBeenCalledTimes(2);
    expect(fetchImpl).toHaveBeenLastCalledWith(frameUrl('202610112120'), expect.anything());
    await expect(radar.frame('202610112120-209912312355')).rejects.toMatchObject({ statusCode: 404 });
  });

  it('serves map tiles over the radar area only, and keeps them on disk', async () => {
    const dir = await mkdtemp(path.join(tmpdir(), 'thuis-map-'));
    const { radar, fetchImpl } = service(dir);
    const range = tileRange(9);
    // Amsterdam (52.37 N, 4.90 E) at zoom 9 is tile 262/168.
    expect(range.x[0]).toBeLessThanOrEqual(262);
    expect(range.x[1]).toBeGreaterThanOrEqual(262);
    expect(range.y[0]).toBeLessThanOrEqual(168);
    expect(range.y[1]).toBeGreaterThanOrEqual(168);
    await radar.tile(9, 262, 168);
    expect(fetchImpl).toHaveBeenCalledWith(tileUrl(9, 262, 168), expect.anything());
    expect(await readdir(path.join(dir, '9', '262'))).toEqual(['168.png']);
    // A second service (a restart) reads it from disk.
    const again = service(dir);
    await again.radar.tile(9, 262, 168);
    expect(again.fetchImpl).not.toHaveBeenCalled();
    await expect(radar.tile(9, 0, 0)).rejects.toMatchObject({ statusCode: 404 });
    await expect(radar.tile(14, 8400, 5460)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('keeps real radar images out of the demo', async () => {
    const radar = new RadarService(new DemoProvider({ tickMs: 0 }), tmpdir(), silentLogger);
    await expect(radar.list()).rejects.toMatchObject({ statusCode: 404 });
  });

  it('reports Buienradar being down instead of making something up', async () => {
    const fetchImpl = vi.fn(async () => {
      throw new Error('ENOTFOUND');
    });
    const radar = new RadarService(live, tmpdir(), silentLogger, fetchImpl as unknown as typeof fetch);
    await expect(radar.list()).rejects.toMatchObject({ statusCode: 502 });
  });
});
