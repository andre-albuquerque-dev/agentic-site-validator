/**
 * The report page passes the tool's own validation (ROADMAP stage 11, ADR-0036):
 * the real engine, its six agents and Lighthouse, run against the built UI
 * showing a real report. No check may fail; heuristics may still ask for a
 * review, and each one left is explained in ADR-0036.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { executeWithEngine } from './main.ts';
import { Runs } from './runs.ts';
import { FIXTURE_REPORT_ID, freePort, scriptedRun, uiUnderTest } from './testing.ts';

const FIXTURE_ID = FIXTURE_REPORT_ID;

let dir: string;
let app: FastifyInstance;
let base: string;

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'asv-self-'));
  const ui = await uiUnderTest(dir);
  const port = await freePort();
  // The page under test only needs the server to serve the UI and the stored report.
  app = buildApp({
    runs: new Runs(scriptedRun().execute, () => Promise.resolve()),
    store: ui.store,
    port,
    webDir: ui.webDir,
  });
  await app.listen({ host: '127.0.0.1', port });
  base = `http://127.0.0.1:${port}`;
}, 120_000);

afterAll(async () => {
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

// Lab metrics such as Lighthouse's depend on the CPU: on a machine busy with the
// other browser tests one can cross its limit once. A second try tells that
// from a regression, which fails both times (ADR-0036).
it('validates its own report page with no failed check', { retry: 1, timeout: 300_000 }, async () => {
  const url = `${base}/#/reports/${FIXTURE_ID}`;
  const report = await executeWithEngine()(
    { url, options: { allowLocal: true, claude: false } },
    { runId: '7c1d2e3f-4a5b-4c6d-8e7f-9a0b1c2d3e4f', onEvent: () => undefined },
  );
  expect(report.status).toBe('completed');
  // The report is kept only when a path is given, for a reviewer to read it.
  if (process.env.ASV_DUMP)
    (await import('node:fs')).writeFileSync(process.env.ASV_DUMP, JSON.stringify(report));
  const failed = report.agents.flatMap((a) => a.checks).filter((c) => c.status === 'failed');
  // Each failure with what was measured, so a CI log says which check and why.
  expect(
    failed.map(
      (c) => `${c.checkId} ${c.device ?? ''} ${JSON.stringify(c.measurements.slice(0, 3))} ${c.reason ?? ''}`,
    ),
  ).toEqual([]);
  expect(['A', 'B']).toContain(report.verdict?.technical.grade);
  // The page that judges how others look keeps its own looks up (ADR-0043). It is words only by
  // choice (ADR-0044), which the scales of ADR-0048 hold at a C.
  expect(['A', 'B', 'C']).toContain(report.verdict?.design.grade);
});
