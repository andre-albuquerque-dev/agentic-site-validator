import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance, InjectOptions } from 'fastify';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { HOST, parseCount, parsePort, readConfig } from './main.ts';
import { Runs } from './runs.ts';
import { ReportStore } from './store.ts';
import { reportFor, scriptedRun, type ScriptedRun } from './testing.ts';

const PORT = 5170;
const LOCAL = { host: `127.0.0.1:${PORT}` };
const JSON_POST = { ...LOCAL, 'content-type': 'application/json' };

let dir: string;
let store: ReportStore;
let script: ScriptedRun;
let runs: Runs;
let app: FastifyInstance;

const call = (options: InjectOptions) =>
  app.inject({ ...options, headers: { ...LOCAL, ...options.headers } });
const post = (url: string, payload: unknown) =>
  app.inject({ method: 'POST', url, headers: JSON_POST, payload: JSON.stringify(payload) });

/** Parses an SSE body into its messages. */
function messages(body: string): { id: number; event: string; data: unknown }[] {
  return body
    .split('\n\n')
    .filter((block) => block.startsWith('id:'))
    .map((block) => {
      const field = (name: string) =>
        block
          .split('\n')
          .find((l) => l.startsWith(`${name}: `))
          ?.slice(name.length + 2) ?? '';
      return { id: Number(field('id')), event: field('event'), data: JSON.parse(field('data')) as unknown };
    });
}

async function startRun(options: Record<string, unknown> = {}): Promise<string> {
  const response = await post('/api/runs', { url: 'https://shop.example/', options });
  expect(response.statusCode).toBe(202);
  return response.json<{ runId: string }>().runId;
}

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'asv-server-'));
  store = new ReportStore({ dir, retentionDays: 30, quotaBytes: 10 * 2 ** 20 });
  script = scriptedRun();
  runs = new Runs(script.execute, (report) => store.save(report));
  app = buildApp({ runs, store, port: PORT, heartbeatMs: 60_000 });
});

afterEach(async () => {
  script.finish();
  await runs.idle();
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

describe('local-only guard', () => {
  it('answers the health check on its own names', async () => {
    for (const host of [`127.0.0.1:${PORT}`, `localhost:${PORT}`]) {
      const response = await call({ method: 'GET', url: '/api/health', headers: { host } });
      expect(response.json()).toEqual({ status: 'ok' });
    }
  });

  it('refuses another host name, as DNS rebinding would send', async () => {
    const response = await call({
      method: 'GET',
      url: '/api/health',
      headers: { host: `evil.example:${PORT}` },
    });
    expect(response.statusCode).toBe(421);
  });

  it('refuses a change from another site, and one that is not JSON', async () => {
    const cross = await app.inject({
      method: 'POST',
      url: '/api/runs',
      headers: { ...JSON_POST, origin: 'https://evil.example' },
      payload: '{"url":"https://shop.example/"}',
    });
    expect(cross.statusCode).toBe(403);
    const form = await app.inject({
      method: 'POST',
      url: '/api/runs',
      headers: { ...LOCAL, 'content-type': 'application/x-www-form-urlencoded' },
      payload: 'url=https://shop.example/',
    });
    expect(form.statusCode).toBe(415);
    const deletion = await call({
      method: 'DELETE',
      url: '/api/reports',
      headers: { origin: 'https://evil.example' },
    });
    expect(deletion.statusCode).toBe(403);
  });

  it('accepts a change from its own page', async () => {
    const response = await app.inject({
      method: 'POST',
      url: '/api/runs',
      headers: { ...JSON_POST, origin: `http://localhost:${PORT}` },
      payload: '{"url":"https://shop.example/"}',
    });
    expect(response.statusCode).toBe(202);
  });
});

describe('runs', () => {
  it('starts a run, one at a time', async () => {
    const runId = await startRun();
    expect(script.request()?.options).toEqual({ allowLocal: false, claude: false });
    const busy = await post('/api/runs', { url: 'https://other.example/' });
    expect(busy.statusCode).toBe(409);
    expect(busy.json()).toMatchObject({ runId });
    expect((await call({ method: 'GET', url: '/api/runs/active' })).json()).toMatchObject({ runId });
  });

  it.each([
    { why: 'no url', body: {} },
    { why: 'an empty url', body: { url: '' } },
    { why: 'an unknown field', body: { url: 'https://a.example/', extra: 1 } },
    { why: 'a malformed token', body: { url: 'https://a.example/', options: { ownershipToken: 'short' } } },
  ])('rejects a start with $why', async ({ body }: { body: object }) => {
    expect((await post('/api/runs', body)).statusCode).toBe(400);
  });

  it('refuses local addresses and Claude unless the server was started with them', async () => {
    expect(
      (await post('/api/runs', { url: 'http://127.0.0.1/', options: { allowLocal: true } })).statusCode,
    ).toBe(403);
    expect(
      (await post('/api/runs', { url: 'https://a.example/', options: { claude: true } })).statusCode,
    ).toBe(403);
    await app.close();
    app = buildApp({ runs, store, port: PORT, allowLocal: true });
    expect(
      (await post('/api/runs', { url: 'http://127.0.0.1/', options: { allowLocal: true } })).statusCode,
    ).toBe(202);
  });

  it('prints an exported report, and refuses a body that is not one', async () => {
    await app.close();
    const asked: unknown[] = [];
    const pdf = (...args: unknown[]) => {
      asked.push(args);
      return Promise.resolve(Buffer.from('%PDF-1.4'));
    };
    app = buildApp({ runs, store, port: PORT, pdf });
    const footer = { author: 'Created by someone', page: 'Page {n} of {total}' };
    // Larger than what the other routes accept: a report carries its fonts.
    const html = 'x'.repeat(2 * 2 ** 20);
    const response = await post('/api/pdf', { html, ...footer });
    expect(response.statusCode).toBe(200);
    expect(response.headers['content-type']).toBe('application/pdf');
    expect(response.body).toBe('%PDF-1.4');
    expect(asked).toEqual([[html, footer]]);
    for (const body of [{}, { html: '', ...footer }, { html, ...footer, path: '/etc' }])
      expect((await post('/api/pdf', body)).statusCode).toBe(400);
    expect(asked).toHaveLength(1);
  });

  it('turns Claude on only for a run that asks, on a server that allows it (ADR-0040)', async () => {
    const config = async () => (await call({ method: 'GET', url: '/api/config' })).json<unknown>();
    expect(await config()).toEqual({ allowLocal: false, claude: false });
    await app.close();
    app = buildApp({ runs, store, port: PORT, claude: true });
    expect(await config()).toEqual({ allowLocal: false, claude: true });
    await startRun({ claude: true, designReview: true, language: 'pt' });
    expect(script.request()?.options).toEqual({
      allowLocal: false,
      claude: true,
      designReview: true,
      language: 'pt',
    });
  });

  it('streams the events live, then the end, and stores the report', async () => {
    const runId = await startRun();
    const live = call({ method: 'GET', url: `/api/runs/${runId}/events` });
    await new Promise((resolve) => setTimeout(resolve, 20));
    script.finish();
    const response = await live;
    expect(response.headers['content-type']).toContain('text/event-stream');
    const received = messages(response.body);
    expect(received.map((m) => m.event)).toEqual(['event', 'event', 'done']);
    expect(received.map((m) => m.id)).toEqual([1, 2, 3]);
    expect(received[0]?.data).toMatchObject({ type: 'run.started', runId });
    expect(received[2]?.data).toEqual({ status: 'completed' });
    expect((await store.get(runId))?.runId).toBe(runId);
    expect((await call({ method: 'GET', url: '/api/runs/active' })).statusCode).toBe(204);
  });

  it('replays only what a reconnecting view missed', async () => {
    const runId = await startRun();
    script.finish();
    await runs.idle();
    const response = await call({
      method: 'GET',
      url: `/api/runs/${runId}/events`,
      headers: { 'last-event-id': '2' },
    });
    expect(messages(response.body).map((m) => m.event)).toEqual(['done']);
  });

  it('cancels a run, and the report keeps it as cancelled', async () => {
    const runId = await startRun();
    expect((await post(`/api/runs/${runId}/cancel`, {})).statusCode).toBe(202);
    await runs.idle();
    expect(runs.get(runId)?.end).toEqual({ status: 'cancelled', reason: 'cancelled by the user' });
    expect((await post(`/api/runs/${runId}/cancel`, {})).statusCode).toBe(404);
  });

  it('waits for the user to confirm the load test, and passes the answer on', async () => {
    const runId = await startRun({ loadTest: true });
    const view = (await call({ method: 'GET', url: `/api/runs/${runId}` })).json<{
      awaitingConfirmation?: unknown;
    }>();
    expect(view.awaitingConfirmation).toMatchObject({ steps: [1, 5] });
    expect((await post(`/api/runs/${runId}/confirm-load-test`, { accept: 'yes' })).statusCode).toBe(400);
    expect((await post(`/api/runs/${runId}/confirm-load-test`, { accept: true })).statusCode).toBe(202);
    expect(script.answer()).toBe(true);
    expect((await post(`/api/runs/${runId}/confirm-load-test`, { accept: true })).statusCode).toBe(404);
  });

  it('declines a pending load test when the run is cancelled', async () => {
    const runId = await startRun({ loadTest: true });
    await post(`/api/runs/${runId}/cancel`, {});
    await runs.idle();
    expect(script.answer()).toBe(false);
  });

  it('ends with an error the view can show when the run throws', async () => {
    const failing = scriptedRun({ fail: 'browser did not start' });
    runs = new Runs(failing.execute, (report) => store.save(report));
    await app.close();
    app = buildApp({ runs, store, port: PORT });
    const runId = await startRun();
    failing.finish();
    await runs.idle();
    const response = await call({ method: 'GET', url: `/api/runs/${runId}/events` });
    expect(messages(response.body).at(-1)?.data).toEqual({
      status: 'error',
      reason: 'browser did not start',
    });
    expect(await store.list()).toEqual([]);
  });

  it('answers 404 for an unknown or malformed run id', async () => {
    for (const url of ['/api/runs/00000000-0000-0000-0000-000000000000', '/api/runs/..%2F..%2Fetc/events']) {
      expect((await call({ method: 'GET', url })).statusCode).toBe(404);
    }
  });
});

describe('reports', () => {
  const runId = '11111111-2222-3333-4444-555555555555';

  it('lists, serves, exports and deletes a stored report', async () => {
    await store.save(reportFor(runId));
    const list = (await call({ method: 'GET', url: '/api/reports' })).json<
      { runId: string; deletesAt: string }[]
    >();
    expect(list.map((r) => r.runId)).toEqual([runId]);

    const json = await call({ method: 'GET', url: `/api/reports/${runId}?download=1` });
    expect(json.json()).toMatchObject({ runId, schemaVersion: expect.any(Number) as unknown });
    expect(json.headers['content-disposition']).toBe(`attachment; filename="report-${runId}.json"`);

    const junit = await call({ method: 'GET', url: `/api/reports/${runId}/junit.xml` });
    expect(junit.headers['content-type']).toContain('application/xml');
    expect(junit.body).toContain('<testsuites name="agentic-site-validator" tests="0"');

    expect((await call({ method: 'DELETE', url: `/api/reports/${runId}` })).statusCode).toBe(204);
    expect((await call({ method: 'GET', url: `/api/reports/${runId}` })).statusCode).toBe(404);
    expect((await call({ method: 'DELETE', url: `/api/reports/${runId}` })).statusCode).toBe(404);
  });

  it('deletes every report at once', async () => {
    await store.save(reportFor(runId));
    await store.save(reportFor('66666666-7777-8888-9999-000000000000'));
    expect((await call({ method: 'DELETE', url: '/api/reports' })).json()).toEqual({ deleted: 2 });
    expect(await store.list()).toEqual([]);
  });
});

describe('configuration', () => {
  it('listens on the loopback interface only', () => {
    expect(HOST).toBe('127.0.0.1');
  });

  it.each([
    [undefined, 5170],
    ['', 5170],
    ['8080', 8080],
  ])('reads PORT=%j as %i', (value, expected) => {
    expect(parsePort(value)).toBe(expected);
  });

  it.each(['0', '65536', '80.5', 'abc'])('rejects PORT=%j', (value) => {
    expect(() => parsePort(value)).toThrow(/PORT must be an integer/);
  });

  it('keeps reports 30 days in at most 500 MB, with local addresses off, by default', () => {
    expect(readConfig({})).toMatchObject({
      retentionDays: 30,
      quotaBytes: 500 * 2 ** 20,
      allowLocal: false,
      claude: false,
    });
    expect(readConfig({ ASV_RETENTION_DAYS: '7', ASV_ALLOW_LOCAL: '1', ASV_CLAUDE: '1' })).toMatchObject({
      retentionDays: 7,
      allowLocal: true,
      claude: true,
    });
    expect(() => parseCount('ASV_QUOTA_MB', '0', 500)).toThrow(/at least 1/);
  });
});
