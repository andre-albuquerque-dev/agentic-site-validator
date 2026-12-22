import Fastify, {
  type FastifyInstance,
  type FastifyReply,
  type FastifyRequest,
  type FastifyServerOptions,
} from 'fastify';
import { toJUnit, type RunRequest } from '@agentic-site-validator/engine';
import { z } from 'zod';
import { RunBusyError, type LiveMessage, type Runs } from './runs.ts';
import { delivery } from './delivery.ts';
import { serveUi } from './static.ts';
import { RUN_ID, type ReportStore } from './store.ts';

export interface AppOptions extends FastifyServerOptions {
  runs: Runs;
  store: ReportStore;
  /** The port the server listens on, for the Host and Origin checks. */
  port: number;
  /** Lets a run ask for loopback and private addresses (ADR-0010); off unless the server was started with it. */
  allowLocal?: boolean;
  /** Lets a run ask for the Claude layer (ADR-0040); off unless the server was started with it. */
  claude?: boolean;
  /** Between SSE keep-alive comments. */
  heartbeatMs?: number;
  /** The built UI's folder, served on every path outside `/api/`; none in tests of the API alone. */
  webDir?: string;
}

const StartBody = z.strictObject({
  url: z.string().trim().min(1).max(2048),
  options: z
    .strictObject({
      allowLocal: z.boolean().optional(),
      claude: z.boolean().optional(),
      loadTest: z.boolean().optional(),
      ownershipToken: z
        .string()
        .regex(/^[0-9a-f]{32}$/)
        .optional(),
    })
    .optional(),
});

const ConfirmBody = z.strictObject({ accept: z.boolean() });
const RunParams = z.strictObject({ runId: z.string().regex(RUN_ID) });

/** Builds the HTTP application without listening, so tests can call it in memory. */
export function buildApp({
  runs,
  store,
  port,
  allowLocal = false,
  claude = false,
  heartbeatMs = 15_000,
  webDir,
  ...fastify
}: AppOptions): FastifyInstance {
  const app = Fastify(fastify);
  app.addHook('onRequest', localOnly(port));
  delivery(app);
  app.get('/api/health', () => ({ status: 'ok' as const }));
  app.get('/api/config', () => ({ allowLocal, claude }));
  runRoutes(app, runs, { allowLocal, claude });
  followRoutes(app, runs, heartbeatMs);
  reportRoutes(app, store);
  if (webDir) serveUi(app, webDir);
  return app;
}

function runRoutes(app: FastifyInstance, runs: Runs, allows: { allowLocal: boolean; claude: boolean }): void {
  app.post('/api/runs', async (request, reply) => {
    const body = StartBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: z.prettifyError(body.error) });
    const options = body.data.options ?? {};
    if (options.allowLocal && !allows.allowLocal) {
      return reply
        .code(403)
        .send({ error: 'local addresses are off; start the server with ASV_ALLOW_LOCAL=1' });
    }
    if (options.claude && !allows.claude) {
      return reply
        .code(403)
        .send({ error: 'Claude is off; start the server with ASV_CLAUDE=1. Every check runs without it' });
    }
    try {
      const run = runs.start({ url: body.data.url, options: runOptions(options) });
      return await reply.code(202).send(run);
    } catch (error) {
      if (error instanceof RunBusyError)
        return reply.code(409).send({ error: error.message, runId: error.runId });
      throw error;
    }
  });

  app.get('/api/runs/active', (_request, reply) => {
    const active = runs.active;
    // No run is a normal state, not a missing resource: 204, so the browser logs no error.
    return active ? reply.send(active) : reply.code(204).send();
  });

  app.get('/api/runs/:runId', (request, reply) => {
    const runId = runParam(request);
    const view = runId ? runs.get(runId) : undefined;
    return view ? reply.send(view) : reply.code(404).send({ error: 'no such run' });
  });
}

function followRoutes(app: FastifyInstance, runs: Runs, heartbeatMs: number): void {
  app.get('/api/runs/:runId/events', (request, reply) => {
    const runId = runParam(request);
    if (!runId || !runs.get(runId)) return reply.code(404).send({ error: 'no such run' });
    stream(request, reply, (send) => runs.follow(runId, lastEventId(request), send), heartbeatMs);
    return reply;
  });

  app.post('/api/runs/:runId/cancel', (request, reply) => {
    const runId = runParam(request);
    return runId && runs.cancel(runId)
      ? reply.code(202).send({ cancelled: true })
      : reply.code(404).send({ error: 'no run going with that id' });
  });

  app.post('/api/runs/:runId/confirm-load-test', (request, reply) => {
    const runId = runParam(request);
    const body = ConfirmBody.safeParse(request.body);
    if (!body.success) return reply.code(400).send({ error: z.prettifyError(body.error) });
    return runId && runs.confirm(runId, body.data.accept)
      ? reply.code(202).send({ accepted: body.data.accept })
      : reply.code(404).send({ error: 'nothing waits for a confirmation' });
  });
}

function reportRoutes(app: FastifyInstance, store: ReportStore): void {
  app.get('/api/reports', async () => store.list());

  app.get('/api/reports/:runId', async (request, reply) => {
    const report = await store.get(runParam(request) ?? '');
    if (!report) return reply.code(404).send({ error: 'no such report' });
    if (wantsDownload(request))
      reply.header('content-disposition', `attachment; filename="report-${report.runId}.json"`);
    return reply.send(report);
  });

  app.get('/api/reports/:runId/junit.xml', async (request, reply) => {
    const report = await store.get(runParam(request) ?? '');
    if (!report) return reply.code(404).send({ error: 'no such report' });
    const failOnReview = (request.query as Record<string, string | undefined>).failOnReview === '1';
    return reply
      .type('application/xml; charset=utf-8')
      .header('content-disposition', `attachment; filename="junit-${report.runId}.xml"`)
      .send(toJUnit(report, { failOnReview }));
  });

  app.delete('/api/reports/:runId', async (request, reply) => {
    const deleted = await store.delete(runParam(request) ?? '');
    return deleted ? reply.code(204).send() : reply.code(404).send({ error: 'no such report' });
  });

  app.delete('/api/reports', async () => ({ deleted: await store.deleteAll() }));
}

/**
 * Loopback alone does not stop a web page in the user's browser from calling
 * the server: DNS rebinding gives it a loopback address under its own name,
 * and a plain form posts across sites. Only this server's own names pass the
 * Host check, and a request that changes something must come from this
 * server's own pages, as JSON.
 */
function localOnly(port: number) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const origins = new Set([...hosts].map((h) => `http://${h}`));
  return async (request: FastifyRequest, reply: FastifyReply) => {
    if (!hosts.has(request.headers.host ?? '')) return reply.code(421).send({ error: 'unknown host' });
    if (request.method === 'GET' || request.method === 'HEAD') return;
    const origin = request.headers.origin;
    if (origin !== undefined && !origins.has(origin))
      return reply.code(403).send({ error: 'cross-site request' });
    const hasBody = request.method === 'POST';
    if (hasBody && !(request.headers['content-type'] ?? '').startsWith('application/json')) {
      return reply.code(415).send({ error: 'send JSON' });
    }
  };
}

/** The request's options with their defaults; Claude is off unless the run asks (ADR-0002). */
function runOptions(
  options: NonNullable<z.infer<typeof StartBody>['options']>,
): NonNullable<RunRequest['options']> {
  return {
    allowLocal: options.allowLocal ?? false,
    claude: options.claude ?? false,
    ...(options.loadTest === undefined ? {} : { loadTest: options.loadTest }),
    ...(options.ownershipToken === undefined ? {} : { ownershipToken: options.ownershipToken }),
  };
}

function runParam(request: FastifyRequest): string | undefined {
  const parsed = RunParams.safeParse(request.params);
  return parsed.success ? parsed.data.runId : undefined;
}

function wantsDownload(request: FastifyRequest): boolean {
  return (request.query as Record<string, string | undefined>).download === '1';
}

function lastEventId(request: FastifyRequest): number {
  const header = request.headers['last-event-id'];
  const value = Number(Array.isArray(header) ? header[0] : header);
  return Number.isInteger(value) && value > 0 ? value : 0;
}

/** Server-Sent Events: one message per line group, a comment as keep-alive, closed after `done`. */
function stream(
  request: FastifyRequest,
  reply: FastifyReply,
  follow: (send: (message: LiveMessage) => void) => (() => void) | undefined,
  heartbeatMs: number,
): void {
  reply.hijack();
  const raw = reply.raw;
  raw.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
    'x-accel-buffering': 'no',
  });
  const subscription: { stop?: () => void } = {};
  const heartbeat = setInterval(() => raw.write(': keep-alive\n\n'), heartbeatMs);
  const close = () => {
    clearInterval(heartbeat);
    subscription.stop?.();
    if (!raw.writableEnded) raw.end();
  };
  request.raw.on('close', close);
  const stop = follow((message) => {
    raw.write(`id: ${message.id}\nevent: ${message.kind}\ndata: ${JSON.stringify(message.data)}\n\n`);
    if (message.kind === 'done') queueMicrotask(close);
  });
  if (stop) subscription.stop = stop;
}
