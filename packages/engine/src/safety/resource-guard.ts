/**
 * Protects the user's machine (ARCHITECTURE.md, Safety and privacy): bounds how
 * many agents run at once and refuses to start an agent when memory is above
 * the ceiling. Browser contexts get their own bound in the browser layer.
 */

export interface ResourceLimits {
  /** Agents that may run at the same time. */
  maxParallelAgents: number;
  /** Resident memory of this process above which no new agent starts. */
  memoryCeilingBytes: number;
}

export const DEFAULT_LIMITS: ResourceLimits = {
  maxParallelAgents: 3,
  memoryCeilingBytes: 1.5 * 1024 ** 3,
};

export type MemoryCheck = { ok: true } | { ok: false; reason: string };

export class ResourceGuard {
  readonly limits: ResourceLimits;
  readonly #readMemory: () => number;
  #active = 0;
  readonly #waiting: (() => void)[] = [];

  constructor(
    limits: Partial<ResourceLimits> = {},
    readMemory: () => number = () => process.memoryUsage().rss,
  ) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    if (!Number.isInteger(this.limits.maxParallelAgents) || this.limits.maxParallelAgents < 1) {
      throw new RangeError('maxParallelAgents must be a positive integer');
    }
    this.#readMemory = readMemory;
  }

  get active(): number {
    return this.#active;
  }

  checkMemory(): MemoryCheck {
    const used = this.#readMemory();
    if (used <= this.limits.memoryCeilingBytes) return { ok: true };
    const mib = (bytes: number) => Math.round(bytes / 1024 ** 2);
    return {
      ok: false,
      reason: `memory ceiling reached: ${mib(used)} MiB used, limit ${mib(this.limits.memoryCeilingBytes)} MiB`,
    };
  }

  /**
   * Runs the task when a slot is free; at most `maxParallelAgents` run at once.
   * A finishing task hands its slot straight to the next waiting task, so a
   * task arriving in between can never take it and exceed the limit.
   */
  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.#active < this.limits.maxParallelAgents) {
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
