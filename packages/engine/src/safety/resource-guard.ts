/**
 * Protects the user's machine (ARCHITECTURE.md, Safety and privacy): bounds how
 * many agents run at once, makes a new agent wait while the machine is short of
 * free memory (memory-gate.ts), and refuses to start an agent when this
 * process's memory is above the ceiling. Browser contexts get their own bound
 * and the same memory gate in the browser layer.
 *
 * When memory reaches the ceiling, the ceiling grows by 30% (ADR-0017), at most
 * twice per run, and only when the operating system reports enough free memory
 * to cover the increase and still keep a reserve. Concurrency never grows:
 * when the machine is the bottleneck, more parallel work slows every agent.
 */
import { freemem } from 'node:os';
import { escalate } from '../core/capacity.ts';
import { Semaphore } from '../core/semaphore.ts';
import { MEMORY_POLL_MS, MEMORY_RESERVE_BYTES, MemoryGate } from './memory-gate.ts';

export { MEMORY_RESERVE_BYTES } from './memory-gate.ts';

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

export const MAX_MEMORY_ESCALATIONS = 2;

/** `raised` says why the ceiling grew, for the agent's steps. */
export type MemoryCheck = { ok: true; raised?: string } | { ok: false; reason: string };

export interface MemoryProbes {
  /** This process's resident memory. */
  used: () => number;
  /** Free memory the operating system reports. */
  free: () => number;
  /** How often free memory is read again while an agent waits for it. */
  pollMs: number;
}

const mib = (bytes: number) => `${Math.round(bytes / 1024 ** 2)} MiB`;

export class ResourceGuard {
  readonly limits: ResourceLimits;
  readonly #probes: MemoryProbes;
  readonly #slots: Semaphore;
  readonly #gate: MemoryGate;
  #escalations = 0;

  constructor(limits: Partial<ResourceLimits> = {}, probes: Partial<MemoryProbes> = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    if (!Number.isInteger(this.limits.maxParallelAgents) || this.limits.maxParallelAgents < 1) {
      throw new RangeError('maxParallelAgents must be a positive integer');
    }
    this.#probes = {
      used: () => process.memoryUsage().rss,
      free: freemem,
      pollMs: MEMORY_POLL_MS,
      ...probes,
    };
    this.#slots = new Semaphore(this.limits.maxParallelAgents);
    this.#gate = new MemoryGate({ free: this.#probes.free, pollMs: this.#probes.pollMs });
  }

  get active(): number {
    return this.#slots.active;
  }

  /** The ceiling now, after any escalation. */
  get memoryCeilingBytes(): number {
    return escalate(this.limits.memoryCeilingBytes, this.#escalations);
  }

  checkMemory(): MemoryCheck {
    const used = this.#probes.used();
    const ceiling = this.memoryCeilingBytes;
    if (used <= ceiling) return { ok: true };
    const raised = this.#raise(used);
    if (raised) return { ok: true, raised };
    return { ok: false, reason: `memory ceiling reached: ${mib(used)} used, limit ${mib(ceiling)}` };
  }

  /**
   * Waits until the machine has memory for one more agent: the reserve is
   * free, or no other admitted agent is running. Call it inside `run`, and
   * `release` when the agent ends. `note` says, for the agent's steps, when it
   * waited or started below the reserve.
   */
  async admit(signal?: AbortSignal): Promise<{ note: string | undefined; release: () => void }> {
    const { release, ...admission } = await this.#gate.admit(signal);
    return { note: this.#gate.describe(admission, 'agent'), release };
  }

  /**
   * Runs the task when a slot is free; at most `maxParallelAgents` run at once.
   * A task whose signal aborts while it waits never starts.
   */
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return this.#slots.run(task, signal);
  }

  /** Raises the ceiling by 30% if the machine can afford it; says why, or undefined. */
  #raise(used: number): string | undefined {
    if (this.#escalations >= MAX_MEMORY_ESCALATIONS) return undefined;
    const next = escalate(this.limits.memoryCeilingBytes, this.#escalations + 1);
    const free = this.#probes.free();
    if (used > next || free - (next - used) < MEMORY_RESERVE_BYTES) return undefined;
    this.#escalations++;
    return `memory ceiling raised by 30% to ${mib(next)}: ${mib(used)} used, ${mib(free)} free on this machine`;
  }
}
