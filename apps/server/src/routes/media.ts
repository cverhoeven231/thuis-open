/**
 * Image proxies for approved entities. The app never sees Home Assistant
 * URLs or tokens; it only gets these paths (see relay/sanitize.ts).
 */
import type { FastifyInstance, FastifyReply } from 'fastify';
import { ServiceError } from '../errors';
import { ImageFetchError } from '../media/images';
import type { ImageData } from '../providers/types';
import type { RouteContext } from './context';

/** Proxied images (possibly SVG from third parties) must never run as documents. */
const IMAGE_CSP = "default-src 'none'; img-src data:; style-src 'unsafe-inline'; sandbox";

export function mediaRoutes(app: FastifyInstance, { home }: RouteContext): void {
  const sendImage = async (reply: FastifyReply, source: string | null | undefined) => {
    if (!source) return reply.code(404).send({ error: 'No image' });
    let image: ImageData;
    try {
      image = await home.fetchPicture(source);
    } catch (error) {
      if (error instanceof ImageFetchError) return reply.code(error.statusCode).send({ error: error.message });
      if (error instanceof ServiceError && error.code === 'not_connected') return reply.code(503).send({ error: error.message });
      reply.log.warn({ err: (error as Error).message }, 'Image proxy failed');
      return reply.code(502).send({ error: 'Image not available' });
    }
    return reply
      .header('cache-control', 'private, max-age=300')
      .header('content-security-policy', IMAGE_CSP)
      .type(image.contentType)
      .send(image.body);
  };

  app.get<{ Params: { entityId: string } }>('/api/media/artwork/:entityId', (request, reply) =>
    sendImage(reply, home.pictureSource(request.params.entityId, 'media_player')),
  );

  app.get<{ Params: { entityId: string } }>('/api/image/:entityId', (request, reply) =>
    sendImage(reply, home.pictureSource(request.params.entityId, 'map')),
  );

  app.get<{ Querystring: { entity?: string; key?: string } }>('/api/media/thumbnail', (request, reply) => {
    const { entity, key } = request.query;
    return sendImage(reply, entity && key ? home.favoriteThumbnail(entity, key) : null);
  });
}
