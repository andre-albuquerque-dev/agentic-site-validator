/**
 * performance.load-test against the local fixture site (ROADMAP, stage 8): the
 * safety stop triggers on a server that slows down as visitors queue and on
 * one that answers 503 when busy, a slow but steady server completes the ramp
 * and passes, and a run whose gate did not open sends the target nothing.
 * Steps are short here; a run uses the 10 s of ADR-0004.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { systemClock } from '../core/clock.ts';
import { EventBus } from '../messaging/event-bus.ts';
import { EvidenceBoard } from '../messaging/evidence-board.ts';
import { runAgent } from '../orchestrator/agent-runner.ts';
import { openLoadTest } from '../orchestrator/load-gate.ts';
import { Supervisor } from '../orchestrator/supervisor.ts';
import { ResourceGuard } from '../safety/resource-guard.ts';
import type { AgentResult, SiteProfile } from '../schemas/contract.ts';
import type { LoadLimits } from '../schemas/load.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { performanceAgent } from './performance.ts';
import { NOT_CLEARED } from './performance-load.ts';

let site: FixtureSite;
beforeAll(async () => {
  site = await FixtureSite.start();
});
afterAll(async () => {
  await site.close();
});

const profile = (url: string): SiteProfile => ({
  url,
  finalUrl: url,
  status: 200,
  redirects: [],
  pageType: 'app',
  rendering: 'server',
  language: { alternates: [] },
  technologies: [],
  features: [],
  inventory: {
    links: 0,
    buttons: 0,
    forms: 0,
    fields: 0,
    images: 0,
    iframes: 0,
    videos: 0,
    headings: 0,
    requests: 0,
    thirdPartyRequests: 0,
  },
  evidence: [],
});

const SHORT: Partial<LoadLimits> = { steps: [1, 4, 12], stepMs: 700 };

/** The gate as the lead opens it for a local target, then the agent with the load test alone. */
async function runLoad(path: string, limits = SHORT, cleared = true): Promise<AgentResult> {
  const url = new URL(site.url(path));
  const gate = cleared
    ? await openLoadTest(
        {
          url,
          token: undefined,
          allowLocal: true,
          confirm: () => Promise.resolve(true),
          signal: AbortSignal.timeout(10_000),
        },
        { limits },
      )
    : undefined;
  if (gate && 'refused' in gate) throw new Error(gate.refused);
  const bus = new EventBus('run-load');
  return runAgent(performanceAgent, {
    bus,
    board: new EvidenceBoard(bus),
    guard: new ResourceGuard(undefined, IDLE_MACHINE),
    supervisor: new Supervisor(),
    clock: systemClock,
    profile: profile(url.href),
    plan: {
      agents: [
        {
          agentId: 'performance',
          concurrency: 'exclusive',
          reason: 'test',
          scenarios: [{ id: 'performance.load-test', reason: 'test' }],
          skippedScenarios: [],
        },
      ],
      skipped: [],
    },
    ...(gate ? { loadTest: gate } : {}),
  });
}

const capacity = (result: AgentResult) =>
  result.checks.find((c) => c.checkId === 'performance.load-capacity');
const hits = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path);

describe('performance.load-test', { timeout: 60_000 }, () => {
  it('stops at the knee of a server whose latency grows with every visitor', async () => {
    // At 60 connections the queue holds each request about 2.4 s: five times a baseline would
    // need the one-connection request to take 480 ms, which even a machine busy with the whole
    // suite does not reach (at 30 connections, 1.2 s, it did once).
    const result = await runLoad('/api/queue?ms=40', { steps: [1, 60], stepMs: 3_000 });

    expect(capacity(result)).toMatchObject({ status: 'review', device: 'load' });
    expect(result.metrics['performance.load.knee-connections']).toBe(60);
    expect(result.findings).toEqual([
      expect.objectContaining({
        title: 'The server degrades at 60 concurrent connections',
        checkId: 'performance.load-capacity',
        confidence: 'possible',
      }),
    ]);
    expect(capacity(result)?.reason).toContain('The safety stop ended it: the p95 latency reached');
    expect(hits('/api/queue').every((h) => h.method === 'GET')).toBe(true);
  });

  it('stops at once on a server that answers 503 when busy, before the next step', async () => {
    const result = await runLoad('/api/busy?max=2&ms=30');

    expect(capacity(result)?.status).toBe('review');
    expect(result.metrics['performance.load.knee-connections']).toBe(4);
    expect(result.metrics['performance.load.steps']).toBe(2);
    expect(capacity(result)?.reason).toMatch(/of requests failed at 4 concurrent connections \(.*503: \d+/);
  });

  it('passes a slow but steady server, which completes every step', async () => {
    const result = await runLoad('/api/slow?ms=60');

    expect(capacity(result)).toMatchObject({ status: 'passed', findingIds: [] });
    expect(result.findings).toEqual([]);
    expect(result.metrics['performance.load.steps']).toBe(3);
    expect(result.metrics['performance.load.knee-connections']).toBeUndefined();
    expect(capacity(result)?.reason).toContain('Verified by a loopback address, with local targets allowed');
    expect(capacity(result)?.reason).toContain('It completed all 3 steps without degrading.');
  });

  it('refuses without a cleared gate and sends the target nothing', async () => {
    const before = site.hits.length;
    const result = await runLoad('/api/slow?ms=1&untouched', SHORT, false);

    expect(capacity(result)).toMatchObject({ status: 'inconclusive', reason: NOT_CLEARED });
    expect(result.coverage.scenariosRun).toEqual(['performance.load-test']);
    expect(site.hits.length).toBe(before);
  });
});
