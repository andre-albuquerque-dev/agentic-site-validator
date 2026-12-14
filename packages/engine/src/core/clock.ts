/** Time source, injectable so that tests are deterministic and do not wait. */
export interface Clock {
  /** Milliseconds since the epoch. */
  now(): number;
  /** Waits, unless the signal aborts first. */
  sleep(ms: number, signal?: AbortSignal): Promise<void>;
}

export const systemClock: Clock = {
  now: () => Date.now(),
  sleep: (ms, signal) =>
    new Promise((resolve, reject) => {
      if (signal?.aborted) {
        reject(signal.reason as Error);
        return;
      }
      const timer = setTimeout(() => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      }, ms);
      const onAbort = () => {
        clearTimeout(timer);
        reject(signal?.reason as Error);
      };
      signal?.addEventListener('abort', onAbort, { once: true });
    }),
};

/** A clock that only moves when told to, for tests: sleeping advances time instantly. */
export function manualClock(
  start = Date.parse('2026-12-13T10:00:00.000Z'),
): Clock & { advance(ms: number): void } {
  let current = start;
  return {
    now: () => current,
    advance: (ms) => {
      current += ms;
    },
    sleep: (ms, signal) => {
      if (signal?.aborted) return Promise.reject(signal.reason as Error);
      current += ms;
      return Promise.resolve();
    },
  };
}

export const iso = (ms: number): string => new Date(ms).toISOString();
