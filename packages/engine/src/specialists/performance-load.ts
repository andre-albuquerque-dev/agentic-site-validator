/**
 * performance.load-test (stage 8c, ADR-0004, ADR-0027): the ramp on a local or
 * verified target the user confirmed. The run's LoadTest checks ownership
 * again right before it starts; each step then runs at its concurrency until
 * its time is up or its errors pile up, and the ramp ends at the first step
 * that degrades, the knee. Without a LoadTest the scenario is refused, and the
 * target gets no request.
 */
import {
  analyzeLoad,
  failingNow,
  LOAD_SOURCE,
  safetyStop,
  summarizeStep,
} from '../analyzers/performance-load.ts';
import type { LoadTest, Step } from '../capture/load.ts';
import { errorMessage } from '../core/errors.ts';
import type { AgentContext } from '../orchestrator/agent-runner.ts';
import type { Ownership } from '../safety/ownership.ts';
import type { LoadRun, LoadStep, LoadStop } from '../schemas/load.ts';
import type { ScenarioResult } from './performance-live.ts';

const CHECK_ID = 'performance.load-capacity';

/** Why a run without a LoadTest refuses the scenario. */
export const NOT_CLEARED =
  'refused: the load test runs only on a local or verified target, after the user confirms it (ADR-0004)';

/** The ramp: one step per concurrency, ended by the safety stop. */
async function ramp(step: Step, ownership: Ownership, { url, limits }: LoadTest): Promise<LoadRun> {
  const steps: LoadStep[] = [];
  let stop: LoadStop = { kind: 'completed' };
  for (const connections of limits.steps) {
    steps.push(summarizeStep(await step(connections, failingNow)));
    const stopped = safetyStop(steps);
    if (stopped) {
      stop = stopped;
      break;
    }
  }
  return { url: url.href, method: ownership.method, verifiedAt: ownership.verifiedAt, limits, steps, stop };
}

function metricsOf({ steps, stop }: LoadRun): Record<string, number> {
  const [baseline] = steps;
  const knee = stop.kind === 'safety' ? steps[stop.step] : undefined;
  return {
    'performance.load.steps': steps.length,
    'performance.load.max-throughput': Math.max(0, ...steps.map((s) => s.throughput)),
    ...(baseline ? { 'performance.load.baseline-p95-ms': baseline.p95Ms } : {}),
    ...(knee ? { 'performance.load.knee-connections': knee.connections } : {}),
  };
}

const inconclusive = (ctx: AgentContext, reason: string): ScenarioResult => {
  ctx.check({ checkId: CHECK_ID, status: 'inconclusive', reason, device: LOAD_SOURCE.device });
  return { findings: [], metrics: {} };
};

export async function loadTest(ctx: AgentContext): Promise<ScenarioResult> {
  const test = ctx.loadTest;
  if (!test) return inconclusive(ctx, NOT_CLEARED);
  let outcome;
  try {
    outcome = await test.run((step, ownership) => ramp(step, ownership, test), ctx.signal);
  } catch (error) {
    // The run's own stop ends the agent; anything else ended the test, which never runs twice.
    ctx.signal.throwIfAborted();
    return inconclusive(
      ctx,
      `the load test stopped before its end (${errorMessage(error)}); it runs once per run`,
    );
  }
  if ('refused' in outcome) return inconclusive(ctx, `refused: ${outcome.refused}`);
  const analysis = analyzeLoad(outcome.run);
  ctx.check(analysis.report, analysis.findings);
  return { findings: analysis.findings, metrics: metricsOf(outcome.run) };
}
