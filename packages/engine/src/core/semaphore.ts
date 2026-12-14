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
   * and exceed the limit.
   */
  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#active < this.limit) {
      this.#active++;
    } else {
      await new Promise<void>((resolve) => this.#waiting.push(resolve));
    }
    try {
      return await task();
    } finally {
      const next = this.#waiting.shift();
      if (next) next();
      else this.#active--;
    }
  }
}
