/**
 * Retries with exponential backoff and full jitter (ARCHITECTURE.md,
 * Troubleshooting before a verdict). Jitter spreads retries out so they do not
 * hit a struggling site in lockstep.
 */
import { systemClock, type Clock } from '../core/clock.ts';
import { errorMessage } from '../core/errors.ts';

export interface RetryPolicy {
  maxAttempts: number;
  /** Delay cap before the first retry; it doubles on each later retry. */
  baseDelayMs: number;
  maxDelayMs: number;
}

export const DEFAULT_RETRY: RetryPolicy = { maxAttempts: 3, baseDelayMs: 500, maxDelayMs: 8_000 };

/**
 * Full jitter: a random delay between 0 and min(max, base × 2^(retry - 1)).
 * `retry` is 1 for the wait before the second attempt.
 */
export function backoffDelay(retry: number, policy: RetryPolicy, random: () => number = Math.random): number {
  const cap = Math.min(policy.maxDelayMs, policy.baseDelayMs * 2 ** (retry - 1));
  return Math.floor(random() * cap);
}

export class RetryExhaustedError extends Error {
  readonly attempts: number;
  readonly lastError: unknown;
  constructor(attempts: number, lastError: unknown) {
    super(`gave up after ${attempts} attempt${attempts === 1 ? '' : 's'}: ${errorMessage(lastError)}`);
    this.name = 'RetryExhaustedError';
    this.attempts = attempts;
    this.lastError = lastError;
  }
}

export interface RetryOptions {
  clock?: Clock;
  random?: () => number;
  signal?: AbortSignal;
  /** Return false for errors that retrying cannot fix. */
  shouldRetry?: (error: unknown) => boolean;
  /** Called before each wait, for logging. */
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
}

/**
 * Calls `fn` until it succeeds or the policy runs out. Throws RetryExhaustedError,
 * the abort reason, or a non-retryable error unchanged.
 */
export async function retry<T>(
  fn: (attempt: number) => Promise<T>,
  policy: RetryPolicy = DEFAULT_RETRY,
  options: RetryOptions = {},
): Promise<T> {
  const { signal, shouldRetry = () => true } = options;
  let lastError: unknown;
  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    signal?.throwIfAborted();
    try {
      return await fn(attempt);
    } catch (error) {
      signal?.throwIfAborted();
      if (!shouldRetry(error)) throw error;
      lastError = error;
    }
    if (attempt < policy.maxAttempts) await pause(attempt, lastError, policy, options);
  }
  throw new RetryExhaustedError(policy.maxAttempts, lastError);
}

/** Waits the backoff delay before the next attempt, unless the signal aborts first. */
function pause(attempt: number, error: unknown, policy: RetryPolicy, options: RetryOptions): Promise<void> {
  const delayMs = backoffDelay(attempt, policy, options.random);
  options.onRetry?.({ attempt, delayMs, error });
  return (options.clock ?? systemClock).sleep(delayMs, options.signal);
}
