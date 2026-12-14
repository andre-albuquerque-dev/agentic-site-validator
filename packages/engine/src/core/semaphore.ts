/** Runs at most `limit` tasks at once; the others wait in first-in, first-out order. */
export class Semaphore {
  readonly limit: number;
  #active = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(limit: number) {
    if (!Number.isInteger(limit) || limit < 1) throw new RangeError('the limit must be a positive integer');
    this.limit = limit;
  }

  get active(): number {
    return this.#active;
  }

  /**
   * Runs the task when a slot is free. A finishing task hands its slot straight
   * to the next waiting task, so a task arriving in between can never take it
   * and exceed the limit. A task whose signal has aborted never starts, and one
   * whose signal aborts while it waits leaves the queue without taking a slot.
   */
  async run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    if (this.#active < this.limit) {
      this.#active++;
    } else {
      await this.#wait(signal);
    }
    try {
      return await task();
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#active--;
    }
  }

  #wait(signal: AbortSignal | undefined): Promise<void> {
    return new Promise<void>((resolve, reject) => {
      const onAbort = () => {
        this.#waiting.splice(this.#waiting.indexOf(handOff), 1);
        reject(signal?.reason as Error);
      };
      const handOff = () => {
        signal?.removeEventListener('abort', onAbort);
        resolve();
      };
      this.#waiting.push(handOff);
      signal?.addEventListener('abort', onAbort, { once: true });
    });
  }
}
