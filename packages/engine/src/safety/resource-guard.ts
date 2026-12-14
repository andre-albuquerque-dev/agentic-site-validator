/**
 * Protects the user's machine (ARCHITECTURE.md, Safety and privacy): bounds how
 * many agents run at once and refuses to start an agent when memory is above
 * the ceiling. Browser contexts get their own bound in the browser layer.
 */
import { Semaphore } from '../core/semaphore.ts';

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
  readonly #slots: Semaphore;

  constructor(
    limits: Partial<ResourceLimits> = {},
    readMemory: () => number = () => process.memoryUsage().rss,
  ) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    if (!Number.isInteger(this.limits.maxParallelAgents) || this.limits.maxParallelAgents < 1) {
      throw new RangeError('maxParallelAgents must be a positive integer');
    }
    this.#readMemory = readMemory;
    this.#slots = new Semaphore(this.limits.maxParallelAgents);
  }

  get active(): number {
    return this.#slots.active;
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

  /** Runs the task when a slot is free; at most `maxParallelAgents` run at once. */
  run<T>(task: () => Promise<T>): Promise<T> {
    return this.#slots.run(task);
  }
}
