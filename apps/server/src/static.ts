/**
 * Serves the built UI from the same process and port as the API (ADR-0003),
 * without a dependency: a path resolves inside the UI's folder or not at all,
 * and a path that names no file gets the app's index, whose router reads the
 * hash.
 */
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import type { FastifyInstance } from 'fastify';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.json': 'application/json; charset=utf-8',
  '.woff2': 'font/woff2',
};

/**
 * The page loads only from this server. Inline styles stay allowed: React
 * sets the widths of bars and tracks through the `style` attribute.
 */
export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "connect-src 'self'",
  "base-uri 'none'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

/** The file a request path names inside `root`, or undefined when it would leave it. */
export function resolveInside(root: string, urlPath: string): string | undefined {
  let decoded: string;
  try {
    decoded = decodeURIComponent(urlPath.split('?')[0] ?? '');
  } catch {
    return undefined;
  }
  if (decoded.includes('\0')) return undefined;
  const target = normalize(join(root, decoded));
  const base = root.endsWith(sep) ? root : root + sep;
  return target.startsWith(base) ? target : undefined;
}

export function serveUi(app: FastifyInstance, root: string): void {
  app.addHook('onSend', async (request, reply) => {
    if (!request.url.startsWith('/api/')) {
      reply.header('content-security-policy', CONTENT_SECURITY_POLICY);
    }
    reply.header('x-content-type-options', 'nosniff');
    reply.header('referrer-policy', 'no-referrer');
  });
  app.get('/*', async (request, reply) => {
    if (request.url.startsWith('/api/')) return reply.code(404).send({ error: 'no such endpoint' });
    const path = resolveInside(root, request.url);
    if (path === undefined) return reply.code(404).send({ error: 'not found' });
    const file = await readFile(path).catch(() => undefined);
    if (file && extname(path) !== '') {
      // Vite names every file in assets/ by its content hash, so a new build gets new names.
      if (request.url.startsWith('/assets/'))
        reply.header('cache-control', 'public, max-age=31536000, immutable');
      return reply.type(TYPES[extname(path)] ?? 'application/octet-stream').send(file);
    }
    const index = await readFile(join(root, 'index.html')).catch(() => undefined);
    if (!index) return reply.code(404).send({ error: 'the UI is not built; run npm run build' });
    return reply
      .type(TYPES['.html'] ?? 'text/html')
      .header('cache-control', 'no-store')
      .send(index);
  });
}
