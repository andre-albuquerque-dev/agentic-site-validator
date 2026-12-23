/** Test helpers: a run that publishes real events and builds a real report, without a browser. */
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:net';
import { join } from 'node:path';
import { buildReport, EventBus, Report, type RunRequest } from '@agentic-site-validator/engine';
import { build } from 'vite';
import { ReportStore } from './store.ts';
import type { Execute } from './runs.ts';

export const ENVIRONMENT = {
  engine: '0.0.0',
  node: '24.2.0',
  os: 'test',
  playwright: '1.66.0',
  browsers: {},
};

export function reportFor(runId: string, url = 'https://shop.example/'): Report {
  const bus = new EventBus(runId);
  bus.publish('run.started', 'lead', { url, options: { allowLocal: false, claude: false } });
  bus.publish('run.completed', 'lead', { status: 'completed' });
  return buildReport({
    status: 'completed',
    bus,
    environment: ENVIRONMENT,
    url,
    options: { allowLocal: false, claude: false },
    startedAt: Date.parse('2026-12-17T10:00:00Z'),
    finishedAt: Date.parse('2026-12-17T10:01:00Z'),
  });
}

export interface ScriptedRun {
  execute: Execute;
  /** Lets the run finish. */
  finish(): void;
  /** The last request the run received. */
  request(): RunRequest | undefined;
  /** The answer to the load test's confirmation, once given. */
  answer(): boolean | undefined;
}

/**
 * A run that publishes `run.started`, asks to confirm a load test when the
 * request wants one, waits for `finish()` or a cancel, then publishes
 * `run.completed` and returns its report.
 */
export function scriptedRun({ fail }: { fail?: string } = {}): ScriptedRun {
  let release: (() => void) | undefined;
  let last: RunRequest | undefined;
  let answer: boolean | undefined;
  const execute: Execute = async (request, { runId, onEvent }) => {
    last = request;
    const bus = new EventBus(runId);
    bus.subscribe(onEvent);
    const options = { allowLocal: false, claude: false, ...request.options };
    bus.publish('run.started', 'lead', { url: request.url, options });
    if (options.loadTest && request.confirmLoadTest) {
      const summary = {
        url: request.url,
        method: 'local' as const,
        steps: [1, 5],
        stepMs: 10_000,
        durationMs: 20_000,
        maxConnections: 50,
        maxDurationMs: 60_000,
      };
      answer = await request.confirmLoadTest(summary);
    }
    await new Promise<void>((resolve) => {
      release = resolve;
      if (request.signal?.aborted) resolve();
      request.signal?.addEventListener('abort', () => {
        resolve();
      });
    });
    if (fail) throw new Error(fail);
    const status = request.signal?.aborted ? 'cancelled' : 'completed';
    bus.publish('run.completed', 'lead', { status });
    return buildReport({
      status,
      ...(status === 'cancelled' ? { reason: 'cancelled by the user' } : {}),
      bus,
      environment: ENVIRONMENT,
      url: request.url,
      options,
      startedAt: Date.now(),
      finishedAt: Date.now(),
    });
  };
  return {
    execute,
    finish: () => {
      release?.();
    },
    request: () => last,
    answer: () => answer,
  };
}

const WEB = join(import.meta.dirname, '../../web');
/** The real report the UI tests read: the fixture site's page of network defects, evaluated by the six agents. */
export const FIXTURE_REPORT_ID = '0f3a7c2e-1b4d-4e8a-9c6f-2d5b8a1e7f30';
/** Its address, as the list of reports shows it. */
export const FIXTURE_REPORT_SITE = '127.0.0.1:4173/network-defects.html';

/** A port free on the loopback interface, for a server under test. */
export async function freePort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const address = server.address();
  await new Promise<void>((resolve) => {
    server.close(() => {
      resolve();
    });
  });
  if (address === null || typeof address === 'string') throw new Error('no free port');
  return address.port;
}

/**
 * Builds the UI into `dir/web` and opens a store in `dir/runs` holding the
 * fixture report, so a test serves the screens as a user gets them.
 */
export async function uiUnderTest(dir: string): Promise<{ webDir: string; store: ReportStore }> {
  const webDir = join(dir, 'web');
  await build({ root: WEB, logLevel: 'silent', build: { outDir: webDir, emptyOutDir: true } });
  const store = new ReportStore({ dir: join(dir, 'runs'), retentionDays: 30, quotaBytes: 2 ** 26 });
  const text = await readFile(join(WEB, 'src/testing/report.fixture.json'), 'utf8');
  await store.save(Report.parse(JSON.parse(text)));
  return { webDir, store };
}
