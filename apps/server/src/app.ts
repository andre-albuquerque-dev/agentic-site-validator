import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';

/** Builds the HTTP application without listening, so tests can call it in memory. */
export function buildApp(options: FastifyServerOptions = {}): FastifyInstance {
  const app = Fastify(options);

  app.get('/api/health', () => ({ status: 'ok' as const }));

  return app;
}
