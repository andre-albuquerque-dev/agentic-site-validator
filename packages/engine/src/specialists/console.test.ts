/**
 * The console agent with a real browser on the fixture site (ROADMAP, stage 5):
 * it finds every seeded console defect, reports nothing on the clean page,
 * confirms a defect only after it happens again on another load, catches an
 * error that appears only after a click, and lists what it skipped.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { Captures, createCapturer } from '../capture/captures.ts';
import { TargetLoads } from '../capture/politeness.ts';
import { systemClock } from '../core/clock.ts';
import { EventBus } from '../messaging/event-bus.ts';
import { EvidenceBoard } from '../messaging/evidence-board.ts';
import { runAgent } from '../orchestrator/agent-runner.ts';
import { Supervisor } from '../orchestrator/supervisor.ts';
import { createReconnaissance } from '../profile/reconnaissance.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import { ResourceGuard } from '../safety/resource-guard.ts';
import type { Capture } from '../schemas/capture.ts';
import type { AgentResult, Budget } from '../schemas/contract.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { consoleAgent } from './console.ts';

let site: FixtureSite;
let pool: BrowserPool;

beforeAll(async () => {
  site = await FixtureSite.start();
  pool = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
  await pool.warmUp('chromium');
});
afterAll(async () => {
  await pool.close();
  await site.close();
});

const ALL = ['console.core', 'console.interaction-smoke', 'console.hydration', 'console.third-party'];
const loads = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path).length;

/** Reconnaissance, then the console agent alone, with the scenarios given as its plan. */
async function runConsole(path: string, scenarios = ALL, budget?: Budget): Promise<AgentResult> {
  const url = site.url(path);
  let captureA: Capture | undefined;
  const profile = await createReconnaissance(pool)(new URL(url), {
    signal: AbortSignal.timeout(30_000),
    escalation: 0,
    steps: new StepRecorder(),
    capture: (capture) => (captureA = capture),
  });
  const bus = new EventBus('run-console');
  const captures = new Captures({
    url,
    loads: new TargetLoads(),
    redactor: bus.redactor,
    take: createCapturer(pool),
  });
  if (captureA) captures.setA(captureA);
  return runAgent(consoleAgent, {
    bus,
    board: new EvidenceBoard(bus),
    guard: new ResourceGuard(undefined, IDLE_MACHINE),
    supervisor: new Supervisor(),
    clock: systemClock,
    profile,
    captures,
    plan: {
      agents: [
        {
          agentId: 'console',
          concurrency: 'shared-load',
          reason: 'test',
          scenarios: scenarios.map((id) => ({ id, reason: 'test' })),
          skippedScenarios: [],
        },
      ],
      skipped: [],
    },
    ...(budget ? { budgets: { console: budget } } : {}),
  });
}

const statusOf = (result: AgentResult) => Object.fromEntries(result.checks.map((c) => [c.checkId, c.status]));
const titles = (result: AgentResult) =>
  result.findings.map((f) => `${f.checkId ?? ''}: ${f.confidence}: ${f.title}`);

describe('the console agent', { timeout: 120_000 }, () => {
  it('finds every seeded defect, each in one check, and confirms each on a second load', async () => {
    const result = await runConsole('/defects.html');

    expect(statusOf(result)).toEqual({
      'console.no-errors': 'failed',
      'console.no-interaction-errors': 'failed',
      'console.no-hydration-errors': 'failed',
      'console.third-party-errors': 'review',
    });
    expect(titles(result)).toEqual([
      'console.no-errors: confirmed: Uncaught exception while the page loads: Uncaught widget failure',
      'console.no-errors: confirmed: Console error while the page loads: Failed to render widget: missing config',
      expect.stringMatching(
        /^console\.no-interaction-errors: confirmed: Uncaught exception after using the page controls \(.*Details.*\): Uncaught Error: Details panel failed to open$|^console\.no-interaction-errors: confirmed: Uncaught exception after using the page controls \(.*Details.*\): Details panel failed to open$/,
      ),
      expect.stringMatching(
        /^console\.no-hydration-errors: confirmed: Console error while the page hydrates: Hydration failed/,
      ),
      'console.third-party-errors: confirmed: Uncaught exception from a third-party script: Vendor widget crashed',
      'console.third-party-errors: confirmed: Console error from a third-party script: Vendor widget: invalid API key',
    ]);
    expect(result.checks.every((c) => c.status === 'passed' || c.confidence === 'confirmed')).toBe(true);
    expect(result.metrics['console.errors']).toBeGreaterThanOrEqual(4);
    expect(result.coverage.scenariosRun).toEqual(ALL);
  });

  it('reports nothing on the clean page, after opening its disclosure without errors', async () => {
    const before = loads('/clean.html');
    const result = await runConsole('/clean.html');

    expect(result.findings).toEqual([]);
    expect(statusOf(result)).toEqual({
      'console.no-errors': 'passed',
      'console.no-interaction-errors': 'passed',
      'console.no-hydration-errors': 'passed',
      'console.third-party-errors': 'passed',
    });
    // Reconnaissance and the interaction capture: a clean check takes no second load.
    expect(loads('/clean.html') - before).toBe(2);
  });

  it('keeps a defect possible when the follow-up budget allows no second load, and lists what it skipped', async () => {
    const result = await runConsole('/defects.html', ['console.core', 'dom.seo'], {
      timeMs: 60_000,
      maxAttempts: 1,
      maxFollowUps: 0,
    });

    // Without the third-party scenario, the vendor's errors stay in console.no-errors.
    expect(result.findings.map((f) => f.confidence)).toEqual(Array(5).fill('possible'));
    expect(result.coverage).toMatchObject({
      scenariosRun: ['console.core'],
      scenariosSkipped: [{ id: 'dom.seo', reason: 'this version of the console agent does not run it' }],
    });
  });
});
