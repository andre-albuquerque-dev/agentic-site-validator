/**
 * The load test's rules without a server (ADR-0004, ADR-0027): limits that a
 * configuration lowers and never raises, each step's summary, the safety stop
 * on errors and on p95 growth, and the check's result.
 */
import { describe, expect, it } from 'vitest';
import type { LoadRun, LoadStep, StepSamples } from '../schemas/load.ts';
import {
  analyzeLoad,
  clampLimits,
  EARLY_STOP_MIN_REQUESTS,
  failingNow,
  LOAD_LIMITS,
  percentile,
  safetyStop,
  summarizeStep,
} from './performance-load.ts';

const samples = (overrides: Partial<StepSamples> = {}): StepSamples => ({
  connections: 1,
  durationMs: 1_000,
  latenciesMs: [10, 20, 30, 40],
  statuses: { '200': 4 },
  errors: 0,
  ...overrides,
});

const step = (connections: number, p95Ms: number, errorRate = 0): LoadStep => ({
  connections,
  durationMs: 1_000,
  requests: 100,
  errorRate,
  statuses: errorRate > 0 ? { '200': 90, '503': 10 } : { '200': 100 },
  errors: 0,
  p50Ms: p95Ms / 2,
  p95Ms,
  p99Ms: p95Ms,
  throughput: 100,
});

const run = (steps: LoadStep[], stop: LoadRun['stop'] = { kind: 'completed' }): LoadRun => ({
  url: 'https://shop.example/',
  method: 'file',
  verifiedAt: Date.UTC(2026, 11, 16, 12),
  limits: LOAD_LIMITS,
  steps,
  stop,
});

describe('clampLimits', () => {
  it('keeps the defaults of ADR-0004 without a configuration', () => {
    expect(clampLimits()).toEqual({
      steps: [1, 5, 10, 25, 50],
      stepMs: 10_000,
      maxConnections: 100,
      maxDurationMs: 120_000,
    });
  });

  it('lowers the ceilings, never raises them', () => {
    expect(clampLimits({ maxConnections: 500, maxDurationMs: 600_000, stepMs: 60_000 })).toEqual(LOAD_LIMITS);
    const lower = clampLimits({ maxConnections: 10, stepMs: 500, steps: [5, 10, 25, 200] });
    expect(lower).toMatchObject({ steps: [1, 5, 10], stepMs: 500, maxConnections: 10 });
  });

  it('always starts with the single-connection baseline and orders the steps', () => {
    expect(clampLimits({ steps: [10, 5, 5] }).steps).toEqual([1, 5, 10]);
  });

  it('drops the steps the duration ceiling cannot hold', () => {
    expect(clampLimits({ stepMs: 10_000, maxDurationMs: 30_000 }).steps).toEqual([1, 5, 10]);
    expect(clampLimits({ stepMs: 10_000, maxDurationMs: 35_000 }).steps).toEqual([1, 5, 10]);
  });

  it('ignores values that are not positive numbers', () => {
    expect(clampLimits({ stepMs: 0, maxConnections: Number.NaN, steps: [0, 2.5, -3, 4] })).toEqual({
      ...LOAD_LIMITS,
      steps: [1, 4],
    });
  });
});

describe('summarizeStep', () => {
  it('reads the nearest-rank percentiles', () => {
    const sorted = Array.from({ length: 100 }, (_, i) => i + 1);
    expect([percentile(sorted, 0.5), percentile(sorted, 0.95), percentile(sorted, 0.99)]).toEqual([
      50, 95, 99,
    ]);
    expect(percentile([], 0.95)).toBe(0);
    expect(percentile([7], 0.95)).toBe(7);
    // Nearest rank rounds the rank up: the 95th percentile of 11 values is the 11th.
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], 0.95)).toBe(11);
  });

  it('counts responses of 400 or more and connections with no response as errors', () => {
    const summary = summarizeStep(
      samples({ latenciesMs: [40, 10, 30, 20], statuses: { '200': 2, '302': 1, '400': 1 }, errors: 1 }),
    );
    expect(summary).toMatchObject({ requests: 5, errorRate: 0.4, p50Ms: 20, p95Ms: 40, throughput: 5 });
  });

  it('treats a step where nothing answered as all errors', () => {
    expect(summarizeStep(samples({ latenciesMs: [], statuses: {} }))).toMatchObject({
      requests: 0,
      errorRate: 1,
      throughput: 0,
    });
  });
});

describe('failingNow', () => {
  const failing = (ok: number, failed: number) =>
    samples({ latenciesMs: Array<number>(ok + failed).fill(5), statuses: { '200': ok, '500': failed } });

  it('ends a step at once when more than 5% fail, after enough requests to tell', () => {
    expect(failingNow(failing(18, 2))).toBe(true);
    expect(failingNow(failing(19, 1))).toBe(false);
    expect(failingNow(failing(0, EARLY_STOP_MIN_REQUESTS - 1))).toBe(false);
    expect(failingNow(samples({ latenciesMs: [], statuses: {}, errors: EARLY_STOP_MIN_REQUESTS }))).toBe(
      true,
    );
  });
});

describe('safetyStop', () => {
  it('stops at the step whose errors exceed 5%, the baseline included', () => {
    expect(safetyStop([step(1, 30, 0.06)])).toEqual({
      kind: 'safety',
      step: 0,
      reason: '6.0% of requests failed at 1 concurrent connection (200: 90, 503: 10)',
    });
    expect(safetyStop([step(1, 30), step(5, 30, 0.05)])).toBeUndefined();
  });

  it('says when nothing answered', () => {
    expect(safetyStop([step(1, 30), { ...step(5, 0, 1), requests: 0 }])?.kind).toBe('safety');
    expect(safetyStop([step(1, 30), { ...step(5, 0, 1), requests: 0 }])).toMatchObject({
      reason: 'nothing answered at 5 concurrent connections',
    });
  });

  it('stops when the p95 exceeds five times the baseline p95', () => {
    expect(safetyStop([step(1, 40), step(5, 200)])).toBeUndefined();
    expect(safetyStop([step(1, 40), step(5, 120), step(10, 201)])).toEqual({
      kind: 'safety',
      step: 2,
      reason:
        'the p95 latency reached 201 ms at 10 concurrent connections, 5.0 times the single-connection p95 of 40 ms',
    });
  });

  it('measures the growth against at least 20 ms, so a fast server is not stopped by client noise', () => {
    expect(safetyStop([step(1, 2), step(50, 100)])).toBeUndefined();
    expect(safetyStop([step(1, 2), step(50, 101)])?.kind).toBe('safety');
  });

  it('never stops on nothing', () => {
    expect(safetyStop([])).toBeUndefined();
  });
});

describe('analyzeLoad', () => {
  it('passes a ramp that completes, stating how the target was verified, the parameters and the caveats', () => {
    const { report, findings } = analyzeLoad(run([step(1, 30), step(5, 32)]));
    expect(findings).toEqual([]);
    expect(report).toMatchObject({ checkId: 'performance.load-capacity', status: 'passed', device: 'load' });
    expect(report.reason).toBe(
      'Verified by the ownership file on the origin, over HTTPS at 2026-12-16T12:00:00.000Z. Ramp: 1, 5, 10, 25, 50 concurrent connections, 10 s each, GET only; ceilings: 100 connections, 120 s. It completed all 2 steps without degrading. Caveats: one client machine, whose own CPU or network can be the limit; warm caches; one URL, not the real mix of traffic. An indication, not a capacity guarantee.',
    );
    expect(report.measurements).toContainEqual({
      name: 'p95 at 5 conn',
      value: 32,
      unit: 'ms',
      device: 'load',
      capture: 'load',
    });
  });

  it('sends the knee to review, never to failed: the oracle is a heuristic', () => {
    const stop = { kind: 'safety' as const, step: 1, reason: 'the p95 latency reached 300 ms' };
    const { report, findings } = analyzeLoad({ ...run([step(1, 30), step(10, 300)], stop), method: 'local' });
    expect(report.status).toBe('review');
    expect(report.reason).toContain('Verified by a loopback address, with local targets allowed');
    expect(report.reason).toContain('The safety stop ended it: the p95 latency reached 300 ms.');
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      title: 'The server degrades at 10 concurrent connections',
      checkId: 'performance.load-capacity',
      confidence: 'possible',
      devices: ['load'],
    });
    expect(findings[0]?.evidence[0]).toEqual({
      kind: 'request',
      method: 'GET',
      url: 'https://shop.example/',
    });
    expect(findings[0]?.evidence[1]).toMatchObject({
      text: expect.stringContaining('10 conn: p50 150 ms, p95 300 ms') as string,
    });
  });

  it('names a single connection in the singular', () => {
    const stop = { kind: 'safety' as const, step: 0, reason: 'errors' };
    expect(analyzeLoad(run([step(1, 30, 0.5)], stop)).findings[0]?.title).toBe(
      'The server degrades at 1 concurrent connection',
    );
  });

  it('is inconclusive when no step was measured', () => {
    expect(analyzeLoad(run([])).report).toMatchObject({ status: 'inconclusive' });
  });

  it('keeps the measurements within the limit of a check', () => {
    const many = Array.from({ length: 10 }, (_, i) => step(i + 1, 30));
    expect(analyzeLoad(run(many)).report.measurements).toHaveLength(20);
  });
});
