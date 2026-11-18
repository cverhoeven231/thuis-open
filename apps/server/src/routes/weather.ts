/**
 * Weather details: forecast (Home Assistant), rain for the next two hours and
 * the radar frames and map tiles for the rain radar (Buienradar and the
 * Kadaster's map via PDOK, fetched by the server). Signed-in sessions only, like
 * every /api route.
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { ServiceError } from '../errors';
import { MAP_ZOOMS } from '../weather/radar';
import { WeatherError } from '../weather/service';
import type { RouteContext } from './context';

/** Proxied images must never run as documents. */
const IMAGE_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

function fail(reply: FastifyReply, error: unknown) {
  if (error instanceof WeatherError) return reply.code(error.statusCode).send({ error: error.message });
  if (error instanceof ServiceError) return reply.code(error.code === 'not_connected' ? 503 : 502).send({ error: error.message });
  reply.log.warn({ err: (error as Error).message }, 'Weather request failed');
  return reply.code(502).send({ error: 'Weather not available' });
}

const image = (reply: FastifyReply, body: Buffer, maxAge: number) =>
  reply.header('cache-control', `private, max-age=${maxAge}`).header('content-security-policy', IMAGE_CSP).type('image/png').send(body);

export function weatherRoutes(app: FastifyInstance, { weather, radar }: RouteContext): void {
  app.get('/api/weather/forecast', async (_request, reply) => {
    try {
      return await weather.forecast();
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/api/weather/rain', async (_request, reply) => {
    try {
      return await weather.rain();
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get('/api/weather/radar/frames', async (_request, reply) => {
    try {
      return await radar.list();
    } catch (error) {
      return fail(reply, error);
    }
  });

  // A frame's id includes Buienradar's run, so its image never changes.
  app.get<{ Params: { id: string } }>('/api/weather/radar/frames/:id', async (request, reply) => {
    if (!/^\d{12}-\d{12}$/.test(request.params.id)) return reply.code(400).send({ error: 'Invalid radar frame' });
    try {
      return image(reply, await radar.frame(request.params.id), 3600);
    } catch (error) {
      return fail(reply, error);
    }
  });

  app.get<{ Params: { z: string; x: string; y: string } }>('/api/weather/map/:z/:x/:y', async (request, reply) => {
    const [z, x, y] = [request.params.z, request.params.x, request.params.y].map((v) => (/^\d{1,5}$/.test(v) ? Number(v) : NaN));
    if ([z, x, y].some((v) => Number.isNaN(v)) || z! < MAP_ZOOMS.min || z! > MAP_ZOOMS.max) return reply.code(400).send({ error: 'Invalid map tile' });
    try {
      return image(reply, await radar.tile(z!, x!, y!), 7 * 86_400);
    } catch (error) {
      return fail(reply, error);
    }
  });
}
