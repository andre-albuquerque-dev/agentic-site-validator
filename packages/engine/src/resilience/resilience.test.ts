import { describe, expect, it } from 'vitest';
import { manualClock } from '../core/clock.ts';
import {
  backoffDelay,
  CircuitBreaker,
  CircuitOpenError,
  retry,
  RetryExhaustedError,
  type RetryPolicy,
} from './retry.ts';
import { StepOutcome, StepRecorder } from './step-recorder.ts';

const policy: RetryPolicy = { maxAttempts: 4, baseDelayMs: 100, maxDelayMs: 300 };

describe('backoffDelay', () => {
  it('grows exponentially up to the cap, before jitter', () => {
    const top = () => 0.999999;
    expect([1, 2, 3, 4].map((n) => backoffDelay(n, policy, top))).toEqual([99, 199, 299, 299]);
  });

  it('applies full jitter between zero and the cap', () => {
    expect(backoffDelay(3, policy, () => 0)).toBe(0);
    expect(backoffDelay(3, policy, () => 0.5)).toBe(150);
  });
});

describe('retry', () => {
  it('returns as soon as an attempt succeeds, waiting with backoff in between', async () => {
    const clock = manualClock();
    const start = clock.now();
    const waits: number[] = [];
    const value = await retry(
      (attempt) => (attempt < 3 ? Promise.reject(new Error(`fail ${attempt}`)) : Promise.resolve('ok')),
      policy,
      { clock, random: () => 0.5, onRetry: ({ delayMs }) => waits.push(delayMs) },
    );
    expect(value).toBe('ok');
    expect(waits).toEqual([50, 100]);
    expect(clock.now() - start).toBe(150);
  });

  it('gives up after the last attempt with the last error', async () => {
    const error = await retry(() => Promise.reject(new Error('still down')), policy, {
      clock: manualClock(),
    }).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(RetryExhaustedError);
    expect((error as RetryExhaustedError).attempts).toBe(4);
    expect((error as Error).message).toBe('gave up after 4 attempts: still down');
  });

  it('does not retry errors that retrying cannot fix', async () => {
    let calls = 0;
    const fatal = new Error('invalid input');
    await expect(
      retry(
        () => {
          calls++;
          return Promise.reject(fatal);
        },
        policy,
        { clock: manualClock(), shouldRetry: (e) => e !== fatal },
      ),
    ).rejects.toBe(fatal);
    expect(calls).toBe(1);
  });

  it('stops when aborted', async () => {
    const controller = new AbortController();
    controller.abort(new Error('time budget exhausted'));
    await expect(
      retry(() => Promise.resolve(1), policy, { clock: manualClock(), signal: controller.signal }),
    ).rejects.toThrow('time budget exhausted');
  });
});

describe('CircuitBreaker', () => {
  it('opens after consecutive failures and allows one trial call after the pause', async () => {
    const clock = manualClock();
    const breaker = new CircuitBreaker('visual', { failureThreshold: 2, resetAfterMs: 1_000 }, clock);
    const fail = () => Promise.reject(new Error('down'));

    await expect(
      retry(fail, { ...policy, maxAttempts: 5 }, { clock, random: () => 0, breaker }),
    ).rejects.toBeInstanceOf(CircuitOpenError);
    expect(breaker.state).toBe('open');

    clock.advance(1_000);
    expect(breaker.state).toBe('half-open');
    breaker.onFailure();
    expect(breaker.state).toBe('open');

    clock.advance(1_000);
    breaker.onSuccess();
    expect(breaker.state).toBe('closed');
  });

  it('resets the failure count after a success', () => {
    const breaker = new CircuitBreaker('dom', { failureThreshold: 2, resetAfterMs: 1_000 }, manualClock());
    breaker.onFailure();
    breaker.onSuccess();
    breaker.onFailure();
    expect(breaker.state).toBe('closed');
  });
});

describe('StepRecorder', () => {
  it('records status, attempt, start and duration of each step', async () => {
    const clock = manualClock();
    const seen: string[] = [];
    const recorder = new StepRecorder((step) => seen.push(step.name), clock);

    await recorder.run('load page', async () => {
      clock.advance(1_200);
      return Promise.resolve();
    });
    recorder.attempt = 2;
    await expect(
      recorder.run('find hero image', () => {
        clock.advance(300);
        return Promise.reject(new Error('selector not found'));
      }),
    ).rejects.toThrow('selector not found');
    await expect(
      recorder.run('scroll', () => Promise.reject(new StepOutcome('inconclusive', 'page kept loading'))),
    ).rejects.toBeInstanceOf(StepOutcome);
    recorder.skip('carousel slides', 'no carousel on this page');

    expect(seen).toEqual(['load page', 'find hero image', 'scroll', 'carousel slides']);
    expect(
      recorder.steps.map(({ name, status, attempt, durationMs, note }) => ({
        name,
        status,
        attempt,
        durationMs,
        note,
      })),
    ).toEqual([
      { name: 'load page', status: 'passed', attempt: 1, durationMs: 1_200, note: undefined },
      { name: 'find hero image', status: 'failed', attempt: 2, durationMs: 300, note: 'selector not found' },
      { name: 'scroll', status: 'inconclusive', attempt: 2, durationMs: 0, note: 'page kept loading' },
      {
        name: 'carousel slides',
        status: 'skipped',
        attempt: 2,
        durationMs: 0,
        note: 'no carousel on this page',
      },
    ]);
    expect(recorder.steps[0]?.startedAt).toBe('2026-12-13T10:00:00.000Z');
  });
});
