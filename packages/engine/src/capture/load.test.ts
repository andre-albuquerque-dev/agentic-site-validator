/**
 * The load generator against the local fixture site (ADR-0027): only GET, at
 * the step's concurrency, on the approved address alone, ending at its time
 * or as soon as its errors pile up. A run's LoadTest checks ownership again
 * right before it starts and never runs twice.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { failingNow, LOAD_LIMITS } from '../analyzers/performance-load.ts';
import { OWNERSHIP_VALIDITY_MS, type Ownership } from '../safety/ownership.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { LoadTest, runLoadStep, type RunLoadStep } from './load.ts';

let site: FixtureSite;
beforeAll(async () => {
  site = await FixtureSite.start();
});
afterAll(async () => {
  await site.close();
});

const hitsOf = (path: string) => site.hits.filter((h) => h.path.startsWith(path));

/** The site under a name with no DNS entry: only the approved address answers for it. */
const at = (path: string) => new URL(`http://load.invalid:${String(site.port)}${path}`);

describe('runLoadStep', () => {
  it('sends only GET, at the step concurrency, until its time is up', async () => {
    const samples = await runLoadStep({
      url: at('/api/slow?ms=50'),
      addresses: ['127.0.0.1'],
      connections: 3,
      durationMs: 600,
      signal: AbortSignal.timeout(10_000),
    });

    expect(samples.connections).toBe(3);
    expect(samples.errors).toBe(0);
    // No count tied to the machine's speed: every response is a 200, at least one per connection.
    expect(Object.keys(samples.statuses)).toEqual(['200']);
    expect(samples.statuses['200']).toBeGreaterThanOrEqual(3);
    expect(samples.latenciesMs.every((ms) => ms >= 45)).toBe(true);
    expect(samples.durationMs).toBeGreaterThanOrEqual(590);
    expect(hitsOf('/api/slow').every((h) => h.method === 'GET')).toBe(true);
  });

  it('ends the step at once when its errors pile up', async () => {
    const samples = await runLoadStep({
      url: at('/api/busy?max=1&ms=40'),
      addresses: ['127.0.0.1'],
      connections: 4,
      durationMs: 5_000,
      signal: AbortSignal.timeout(10_000),
      stopEarly: failingNow,
    });

    expect(samples.statuses['503']).toBeGreaterThan(1);
    expect(samples.durationMs).toBeLessThan(2_000);
  });

  it('counts connections that get no response as errors', async () => {
    const samples = await runLoadStep({
      url: at('/drop/now'),
      addresses: ['127.0.0.1'],
      connections: 1,
      durationMs: 300,
      signal: AbortSignal.timeout(10_000),
      stopEarly: failingNow,
    });
    expect(samples.errors).toBeGreaterThanOrEqual(1);
    expect(samples.latenciesMs).toEqual([]);
  });

  it('stops when the run is cancelled', async () => {
    const cancel = new AbortController();
    const step = runLoadStep({
      url: at('/api/slow?ms=20'),
      addresses: ['127.0.0.1'],
      connections: 1,
      durationMs: 10_000,
      signal: cancel.signal,
    });
    setTimeout(() => {
      cancel.abort();
    }, 100);
    await expect(step).rejects.toThrow();
  });
});

describe('LoadTest', () => {
  const ownership: Ownership = {
    method: 'local',
    origin: 'http://load.invalid',
    addresses: ['127.0.0.1'],
    verifiedAt: 0,
  };
  const samples = { connections: 1, durationMs: 1, latenciesMs: [1], statuses: { '200': 1 }, errors: 0 };
  type Verify = () => Promise<Ownership | { reason: string }>;
  const loadTest = (verify = vi.fn<Verify>(() => Promise.resolve(ownership)), now = () => 1) => {
    const step = vi.fn<RunLoadStep>(() => Promise.resolve(samples));
    const test = new LoadTest({ url: at('/'), limits: LOAD_LIMITS, ownership, verify, step, now });
    return { test, step, verify };
  };
  const ramp = vi.fn(async (step: (c: number) => Promise<unknown>) => {
    await step(1);
    return {
      url: 'x',
      method: 'local' as const,
      verifiedAt: 0,
      limits: LOAD_LIMITS,
      steps: [],
      stop: { kind: 'completed' as const },
    };
  });

  it('checks ownership again right before the ramp, and runs once', async () => {
    const { test, step, verify } = loadTest();
    const first = await test.run(ramp, AbortSignal.timeout(1_000));
    const again = await test.run(ramp, AbortSignal.timeout(1_000));

    expect(first).toEqual(again);
    expect('run' in first).toBe(true);
    expect(verify).toHaveBeenCalledTimes(1);
    expect(step).toHaveBeenCalledTimes(1);
    expect(step.mock.calls[0]?.[0]).toMatchObject({ connections: 1, durationMs: LOAD_LIMITS.stepMs });
  });

  it('refuses when the target is no longer verified, and sends nothing', async () => {
    const { test, step } = loadTest(vi.fn<Verify>(() => Promise.resolve({ reason: 'the file is gone' })));
    expect(await test.run(ramp, AbortSignal.timeout(1_000))).toEqual({
      refused: 'the target is no longer verified: the file is gone',
    });
    expect(step).not.toHaveBeenCalled();
  });

  it('refuses a verification more than 24 hours old', async () => {
    const { test, verify } = loadTest(undefined, () => OWNERSHIP_VALIDITY_MS + 1);
    expect(await test.run(ramp, AbortSignal.timeout(1_000))).toEqual({
      refused: 'the verification is more than 24 hours old',
    });
    expect(verify).not.toHaveBeenCalled();
  });
});
