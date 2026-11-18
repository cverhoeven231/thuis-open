import type { FastifyInstance } from 'fastify';
import { PLAN_LIMITS } from '@thuis/shared';
import type { PlanImages } from '../plan/store';
import type { RouteContext } from './context';

const IMAGE_CONTENT_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

/**
 * The floor plan: read by every device (it also comes with the snapshot),
 * changed only at home in the plan editor. Tracing images are uploaded raw
 * (not as JSON), checked by their first bytes, and only kept while a floor
 * uses them.
 */
export function planRoutes(app: FastifyInstance, { home }: RouteContext, images: PlanImages): void {
  app.addContentTypeParser(IMAGE_CONTENT_TYPES, { parseAs: 'buffer', bodyLimit: PLAN_LIMITS.imageBytes }, (_request, body, done) => done(null, body));

  app.get('/api/plan', async () => home.currentPlan());

  app.put('/api/plan', { bodyLimit: 4 * 1024 * 1024 }, async (request, reply) => {
    const result = await home.updatePlan(request.body);
    if (!result.ok) {
      const { status, ...body } = result;
      return reply.code(status).send(body);
    }
    const used = new Set(result.plan.floors.flatMap((f) => (f.background ? [f.background.imageId] : [])));
    images.prune(used).catch((error: Error) => request.log.warn({ err: error.message }, 'Could not remove unused plan images'));
    return result.plan;
  });

  app.post('/api/plan/images', async (request, reply) => {
    const body = request.body;
    if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(415).send({ error: 'Send a PNG, JPEG or WebP image' });
    const saved = await images.save(body);
    if (!saved) return reply.code(415).send({ error: 'Send a PNG, JPEG or WebP image' });
    return saved;
  });

  app.get<{ Params: { id: string } }>('/api/plan/images/:id', async (request, reply) => {
    const image = await images.get(request.params.id);
    if (!image) return reply.code(404).send({ error: 'Image not found' });
    // Named by content: it never changes, so the browser may keep it.
    return reply.header('cache-control', 'private, max-age=31536000, immutable').type(image.contentType).send(image.body);
  });
}
