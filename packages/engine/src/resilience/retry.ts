/**
 * Retries with exponential backoff and full jitter, and a circuit breaker
 * (ARCHITECTURE.md, Troubleshooting before a verdict). Jitter spreads retries
 * out so they do not hit a struggling site in lockstep.
 */
import { systemClock, type Clock } from '../core/clock.ts';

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

export class CircuitOpenError extends Error {
  constructor(name: string) {
    super(`circuit breaker for ${name} is open after repeated failures`);
    this.name = 'CircuitOpenError';
  }
}

export class RetryExhaustedError extends Error {
  readonly attempts: number;
  readonly lastError: unknown;
  constructor(attempts: number, lastError: unknown) {
    super(`gave up after ${attempts} attempt${attempts === 1 ? '' : 's'}: ${describe(lastError)}`);
    this.name = 'RetryExhaustedError';
    this.attempts = attempts;
    this.lastError = lastError;
  }
}

export const describe = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export interface CircuitBreakerOptions {
  /** Consecutive failures that open the circuit. */
  failureThreshold: number;
  /** How long the circuit stays open before one trial call is allowed. */
  resetAfterMs: number;
}

/** Stops calling something that keeps failing; after a pause, one trial call decides. */
export class CircuitBreaker {
  readonly name: string;
  readonly #options: CircuitBreakerOptions;
  readonly #clock: Clock;
  #failures = 0;
  #openedAt: number | undefined;

  constructor(name: string, options: CircuitBreakerOptions, clock: Clock = systemClock) {
    this.name = name;
    this.#options = options;
    this.#clock = clock;
  }

  get state(): 'closed' | 'open' | 'half-open' {
    if (this.#openedAt === undefined) return 'closed';
    return this.#clock.now() - this.#openedAt >= this.#options.resetAfterMs ? 'half-open' : 'open';
  }

  canAttempt(): boolean {
    return this.state !== 'open';
  }

  onSuccess(): void {
    this.#failures = 0;
    this.#openedAt = undefined;
  }

  onFailure(): void {
    this.#failures++;
    if (this.state === 'half-open' || this.#failures >= this.#options.failureThreshold) {
      this.#openedAt = this.#clock.now();
    }
  }
}

export interface RetryOptions {
  clock?: Clock;
  random?: () => number;
  signal?: AbortSignal;
  breaker?: CircuitBreaker;
  /** Return false for errors that retrying cannot fix. */
  shouldRetry?: (error: unknown) => boolean;
  /** Called before each wait, for logging. */
  onRetry?: (info: { attempt: number; delayMs: number; error: unknown }) => void;
}

/**
 * Calls `fn` until it succeeds or the policy runs out. Throws RetryExhaustedError,
 * CircuitOpenError, the abort reason, or a non-retryable error unchanged.
 */
export async function retry<T>(
  fn: (attempt: number) => Promise<T>,
  policy: RetryPolicy = DEFAULT_RETRY,
  options: RetryOptions = {},
): Promise<T> {
  const clock = options.clock ?? systemClock;
  let lastError: unknown;
  for (let attempt = 1; attempt <= policy.maxAttempts; attempt++) {
    options.signal?.throwIfAborted();
    if (options.breaker && !options.breaker.canAttempt()) throw new CircuitOpenError(options.breaker.name);
    try {
      const value = await fn(attempt);
      options.breaker?.onSuccess();
      return value;
    } catch (error) {
      options.breaker?.onFailure();
      if (options.signal?.aborted) throw options.signal.reason;
      if (options.shouldRetry && !options.shouldRetry(error)) throw error;
      lastError = error;
      if (attempt < policy.maxAttempts) {
        const delayMs = backoffDelay(attempt, policy, options.random);
        options.onRetry?.({ attempt, delayMs, error });
        await clock.sleep(delayMs, options.signal);
      }
    }
  }
  throw new RetryExhaustedError(policy.maxAttempts, lastError);
}
