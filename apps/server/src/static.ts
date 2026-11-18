/**
 * Serves the built PWA. Paths are relative so the app also works behind Home
 * Assistant ingress, which strips its own URL prefix before forwarding.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { FastifyInstance } from 'fastify';

/** Must be revalidated on every load so a new deploy (and service worker) is picked up. */
const NO_CACHE = new Set(['index.html', 'sw.js', 'registerSW.js', 'manifest.webmanifest']);

const NOT_BUILT = [
  'The Thuis server is running, but the web app has not been built yet.',
  '',
  'Build it with:  npm run build -w apps/web',
  'Or, during development, use the Vite server at http://localhost:5173 (it forwards /api to this server).',
  '',
].join('\n');

function cacheControl(root: string, file: string): string {
  const relative = path.relative(root, file).split(path.sep).join('/');
  if (NO_CACHE.has(relative)) return 'no-cache';
  if (relative.startsWith('assets/')) return 'public, max-age=31536000, immutable';
  return 'public, max-age=86400';
}

function notFound(app: FastifyInstance): void {
  app.setNotFoundHandler((_request, reply) => reply.code(404).send({ error: 'Not found' }));
}

export async function registerStatic(app: FastifyInstance, webDist: string): Promise<void> {
  if (!existsSync(path.join(webDist, 'index.html'))) {
    app.log.warn({ webDist }, 'Web frontend not found; serving a placeholder page');
    app.get('/', (_request, reply) => reply.header('cache-control', 'no-store').type('text/plain; charset=utf-8').send(NOT_BUILT));
    notFound(app);
    return;
  }

  await app.register(fastifyStatic, {
    root: webDist,
    cacheControl: false,
    serveDotFiles: false,
    setHeaders: (reply, file) => {
      reply.header('cache-control', cacheControl(webDist, file));
    },
  });

  app.setNotFoundHandler((request, reply) => {
    const pathname = request.url.split('?', 1)[0] ?? '/';
    const isPage = (request.method === 'GET' || request.method === 'HEAD') && !pathname.startsWith('/api/');
    // Client-side routes (no file extension) get the app shell; missing files stay 404.
    if (isPage && !path.extname(pathname)) return reply.sendFile('index.html');
    return reply.code(404).send({ error: 'Not found' });
  });
}
