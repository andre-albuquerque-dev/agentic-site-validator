/**
 * How the server's responses travel (ADR-0036): text over 1 KB is gzipped when
 * the browser accepts it, the API is never cached, and the UI's hashed assets
 * are cached for a year. The tool's own network checks asked for each of these
 * when it validated its own report page.
 */
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import type { FastifyInstance } from 'fastify';

const gzipAsync = promisify(gzip);

/** Below this, gzip's header costs about what it saves (network.text-compression uses the same bound). */
export const MIN_COMPRESSED_BYTES = 1024;
const TEXT = /^(text\/|application\/(json|javascript)|image\/svg\+xml)/;

/** `gzip` listed in Accept-Encoding, without `q=0` (RFC 9110, 12.5.3). */
export function acceptsGzip(header: string | string[] | undefined): boolean {
  return String(header ?? '')
    .split(',')
    .some((part) => {
      const [name, ...params] = part.split(';').map((p) => p.trim().toLowerCase());
      const q = params.find((p) => p.startsWith('q='));
      return name === 'gzip' && (q === undefined || Number(q.slice(2)) > 0);
    });
}

export function delivery(app: FastifyInstance): void {
  app.addHook('onSend', async (request, reply, payload) => {
    if (request.url.startsWith('/api/') && !reply.hasHeader('cache-control')) {
      // Reports hold what a run saw: no cache keeps a copy.
      reply.header('cache-control', 'no-store');
    }
    if (typeof payload !== 'string' && !Buffer.isBuffer(payload)) return payload;
    if (Buffer.byteLength(payload) < MIN_COMPRESSED_BYTES) return payload;
    if (!TEXT.test(String(reply.getHeader('content-type') ?? ''))) return payload;
    reply.header('vary', 'accept-encoding');
    if (!acceptsGzip(request.headers['accept-encoding'])) return payload;
    reply.header('content-encoding', 'gzip');
    reply.removeHeader('content-length');
    return gzipAsync(payload);
  });
}
