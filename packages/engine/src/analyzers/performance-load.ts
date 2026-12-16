/**
 * The load test's rules (ADR-0004, ADR-0027), as pure functions: the limits a
 * configuration may lower, each step's summary, the safety stop, and the
 * check's result. The ramp itself runs in specialists/performance-load.ts.
 */
import { requireCheck } from '../checks/catalog.ts';
import { MAX_MEASUREMENTS } from '../schemas/contract.ts';
import type { LoadLimits, LoadRun, LoadStep, LoadStop, StepSamples } from '../schemas/load.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, note, type Problem, type Source } from './conclude.ts';

const check = requireCheck('performance.load-capacity');

/** The default ramp and the hard ceilings (ADR-0004). */
export const LOAD_LIMITS: LoadLimits = {
  steps: [1, 5, 10, 25, 50],
  stepMs: 10_000,
  maxConnections: 100,
  maxDurationMs: 120_000,
};

/** A step whose errors exceed this share stops the test. */
export const MAX_ERROR_RATE = 0.05;
/** A step whose p95 exceeds this many times the baseline's stops the test. */
export const MAX_P95_GROWTH = 5;
/**
 * The smallest baseline p95 the growth is measured against. Below it, a few
 * milliseconds of the client's own queueing would read as a fivefold slowdown
 * of a server that is still fast.
 */
export const P95_FLOOR_MS = 20;

/** Where a load test's result comes from: the machine that sent the load, not a device. */
export const LOAD_SOURCE: Source = { id: 'load', device: 'load' };

const atMost = (value: number | undefined, ceiling: number) =>
  value !== undefined && Number.isFinite(value) && value >= 1 ? Math.min(value, ceiling) : ceiling;

/**
 * The limits a test runs with: the configuration's, never above the defaults.
 * The ramp starts with a single connection, the baseline, and keeps only the
 * steps within the ceilings.
 */
export function clampLimits(config: Partial<LoadLimits> = {}): LoadLimits {
  const maxConnections = atMost(config.maxConnections, LOAD_LIMITS.maxConnections);
  const maxDurationMs = atMost(config.maxDurationMs, LOAD_LIMITS.maxDurationMs);
  const stepMs = atMost(config.stepMs, LOAD_LIMITS.stepMs);
  const wanted = [...new Set([1, ...(config.steps ?? LOAD_LIMITS.steps)])]
    .filter((c) => Number.isInteger(c) && c >= 1 && c <= maxConnections)
    .sort((a, b) => a - b);
  return {
    steps: wanted.slice(0, Math.max(1, Math.floor(maxDurationMs / stepMs))),
    stepMs,
    maxConnections,
    maxDurationMs,
  };
}

/** The nearest-rank percentile of sorted values; 0 when there are none. */
export function percentile(sorted: readonly number[], p: number): number {
  if (sorted.length === 0) return 0;
  return sorted[Math.min(sorted.length, Math.max(1, Math.ceil(p * sorted.length))) - 1] ?? 0;
}

/** Requests that failed: no response, or a status of 400 or more. */
function failedOf({ statuses, errors }: StepSamples): number {
  return (
    errors +
    Object.entries(statuses)
      .filter(([status]) => Number(status) >= 400)
      .reduce((sum, [, count]) => sum + count, 0)
  );
}

/** Requests a step must have before its errors can end it early: one early error is not a trend. */
export const EARLY_STOP_MIN_REQUESTS = 20;

/** Whether a step under way already fails too often to go on (the safety stop, at once). */
export function failingNow(samples: StepSamples): boolean {
  const requests = samples.latenciesMs.length + samples.errors;
  return requests >= EARLY_STOP_MIN_REQUESTS && failedOf(samples) / requests > MAX_ERROR_RATE;
}

export function summarizeStep(samples: StepSamples): LoadStep {
  const { connections, durationMs, latenciesMs, statuses, errors } = samples;
  const sorted = [...latenciesMs].sort((a, b) => a - b);
  const requests = sorted.length + errors;
  const failed = failedOf(samples);
  const round = (ms: number) => Math.round(ms * 10) / 10;
  return {
    connections,
    durationMs,
    requests,
    errorRate: requests === 0 ? 1 : failed / requests,
    statuses,
    errors,
    p50Ms: round(percentile(sorted, 0.5)),
    p95Ms: round(percentile(sorted, 0.95)),
    p99Ms: round(percentile(sorted, 0.99)),
    throughput: durationMs > 0 ? round((requests * 1000) / durationMs) : 0,
  };
}

const percent = (rate: number) => `${(rate * 100).toFixed(1)}%`;

/** The safety stop on the last step of the ramp, or undefined when the test can go on. */
export function safetyStop(steps: readonly LoadStep[]): LoadStop | undefined {
  const index = steps.length - 1;
  const step = steps[index];
  const baseline = steps[0];
  if (!step || !baseline) return undefined;
  const at = `at ${String(step.connections)} concurrent connection${step.connections === 1 ? '' : 's'}`;
  if (step.errorRate > MAX_ERROR_RATE) {
    const reason =
      step.requests === 0
        ? `nothing answered ${at}`
        : `${percent(step.errorRate)} of requests failed ${at} (${statusList(step)})`;
    return { kind: 'safety', step: index, reason };
  }
  const limit = MAX_P95_GROWTH * Math.max(baseline.p95Ms, P95_FLOOR_MS);
  if (step.p95Ms > limit) {
    const times = (step.p95Ms / Math.max(baseline.p95Ms, P95_FLOOR_MS)).toFixed(1);
    const reason = `the p95 latency reached ${String(step.p95Ms)} ms ${at}, ${times} times the single-connection p95 of ${String(baseline.p95Ms)} ms`;
    return { kind: 'safety', step: index, reason };
  }
  return undefined;
}

function statusList({ statuses, errors }: LoadStep): string {
  const parts = Object.entries(statuses).map(([status, count]) => `${status}: ${String(count)}`);
  if (errors > 0) parts.push(`no response: ${String(errors)}`);
  return parts.join(', ');
}

const stepLine = (s: LoadStep) =>
  `${String(s.connections)} conn: p50 ${String(s.p50Ms)} ms, p95 ${String(s.p95Ms)} ms, p99 ${String(s.p99Ms)} ms, ${String(s.throughput)} req/s, errors ${percent(s.errorRate)} (${statusList(s) || 'no requests'})`;

const CAVEATS =
  'Caveats: one client machine, whose own CPU or network can be the limit; warm caches; one URL, not the real mix of traffic. An indication, not a capacity guarantee.';

/** How the target was verified, the parameters, why the test ended and its caveats, for the report. */
export function describeRun({ method, verifiedAt, limits, steps, stop }: LoadRun): string {
  const how =
    method === 'local'
      ? 'a loopback address, with local targets allowed'
      : 'the ownership file on the origin, over HTTPS';
  const ended =
    stop.kind === 'completed'
      ? `It completed all ${String(steps.length)} steps without degrading.`
      : `The safety stop ended it: ${stop.reason}.`;
  return [
    `Verified by ${how} at ${new Date(verifiedAt).toISOString()}.`,
    `Ramp: ${limits.steps.join(', ')} concurrent connections, ${String(limits.stepMs / 1000)} s each, GET only; ceilings: ${String(limits.maxConnections)} connections, ${String(limits.maxDurationMs / 1000)} s.`,
    ended,
    CAVEATS,
  ].join(' ');
}

function measurementsOf(steps: readonly LoadStep[]) {
  return steps
    .flatMap((s) => {
      const at = `at ${String(s.connections)} conn`;
      return [
        { name: `p95 ${at}`, value: s.p95Ms, unit: 'ms' },
        { name: `throughput ${at}`, value: s.throughput, unit: 'req/s' },
        { name: `errors ${at}`, value: Math.round(s.errorRate * 1000) / 10, unit: '%' },
      ];
    })
    .slice(0, MAX_MEASUREMENTS);
}

/** performance.load-capacity: passed when the ramp ends without degrading, for review at the knee. */
export function analyzeLoad(run: LoadRun): Analysis {
  const { steps, stop, url } = run;
  if (steps.length === 0) return inconclusive(check, LOAD_SOURCE, 'the load test measured no step');
  const problems: Problem[] = [];
  if (stop.kind === 'safety') {
    const knee = steps[stop.step];
    const connections = String(knee?.connections ?? 0);
    problems.push({
      title: `The server degrades at ${connections} concurrent connection${connections === '1' ? '' : 's'}`,
      description: `The ramp stopped at ${connections} connections: ${stop.reason}. That is where this page, alone, starts to slow down or fail under concurrent visits.`,
      recommendation:
        "Find what limits the server at that concurrency with the server's own monitoring (CPU, worker or connection pools, database, rate limits), then run the test again.",
      evidence: [{ kind: 'request', method: 'GET', url }, note(steps.map(stepLine).join('; '))],
    });
  }
  const analysis = conclude(check, LOAD_SOURCE, { problems, measurements: measurementsOf(steps) });
  return { ...analysis, report: { ...analysis.report, reason: describeRun(run) } };
}
