/**
 * Protects the user's machine (ARCHITECTURE.md, Safety and privacy): bounds how
 * many agents run at once, and makes a new agent wait while the machine is
 * short of free memory, its CPU or event loop is saturated (admission-gate.ts,
 * ADR-0020), or this process holds more memory than its ceiling. Browser
 * contexts get their own bound and the same machine gates in the browser layer.
 *
 * When memory reaches the ceiling, the ceiling grows by 30% (ADR-0017), at most
 * twice per run, and only when the operating system reports enough free memory
 * to cover the increase and still keep a reserve. Concurrency never grows:
 * when the machine is the bottleneck, more parallel work slows every agent.
 *
 * Above a ceiling that cannot grow, an agent waits for the others to end, and
 * the last one starts all the same: an area is not left out of the report over
 * memory this process is about to give back (ADR-0042). Only past the highest
 * ceiling, both raises included, does no agent start.
 */
import { freemem } from 'node:os';
import { escalate } from '../core/capacity.ts';
import { Semaphore } from '../core/semaphore.ts';
import {
  ADMISSION_POLL_MS,
  AdmissionGate,
  MEMORY_RESERVE_BYTES,
  type GateNote,
  type MachineProbes,
} from './admission-gate.ts';

export { MEMORY_RESERVE_BYTES } from './admission-gate.ts';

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

/** What the guard reads about this process and the machine; injectable for tests. */
export interface ResourceProbes extends Partial<MachineProbes> {
  /** This process's resident memory. */
  used: () => number;
  /** Free memory the operating system reports. */
  free: () => number;
  /** How often the machine is read again while an agent waits for it. */
  pollMs: number;
}

const mib = (bytes: number) => `${Math.round(bytes / 1024 ** 2)} MiB`;

export class ResourceGuard {
  readonly limits: ResourceLimits;
  readonly #probes: ResourceProbes;
  readonly #slots: Semaphore;
  readonly #gate: AdmissionGate;
  #escalations = 0;
  /** Why the ceiling grew, until an admitted agent records it. */
  #raises: string[] = [];

  constructor(limits: Partial<ResourceLimits> = {}, probes: Partial<ResourceProbes> = {}) {
    this.limits = { ...DEFAULT_LIMITS, ...limits };
    if (!Number.isInteger(this.limits.maxParallelAgents) || this.limits.maxParallelAgents < 1) {
      throw new RangeError('maxParallelAgents must be a positive integer');
    }
    this.#probes = {
      used: () => process.memoryUsage().rss,
      free: freemem,
      pollMs: ADMISSION_POLL_MS,
      ...probes,
    };
    this.#slots = new Semaphore(this.limits.maxParallelAgents);
    this.#gate = new AdmissionGate({ ...this.#probes, overCeiling: () => this.#overCeiling() });
  }

  get active(): number {
    return this.#slots.active;
  }

  /** The ceiling now, after any escalation. */
  get memoryCeilingBytes(): number {
    return escalate(this.limits.memoryCeilingBytes, this.#escalations);
  }

  /** Why no agent may start, not even alone: this process is past the highest ceiling it may ever have. */
  refusal(): string | undefined {
    const used = this.#probes.used();
    const highest = escalate(this.limits.memoryCeilingBytes, MAX_MEMORY_ESCALATIONS);
    return used > highest ? `memory ceiling reached: ${mib(used)} used, limit ${mib(highest)}` : undefined;
  }

  /**
   * Waits until the machine can take one more agent: every gate admits it, or
   * no other admitted agent is running. Call it inside `run`, and `release`
   * when the agent ends. `notes` say, for the agent's steps, which gate made
   * it wait or let it start past a threshold, and when the ceiling grew.
   */
  async admit(signal?: AbortSignal): Promise<{ notes: GateNote[]; release: () => void }> {
    const { release, ...admission } = await this.#gate.admit(signal);
    const raises = this.#raises.map((note): GateNote => ({ gate: 'ceiling', note }));
    this.#raises = [];
    return { notes: [...raises, ...this.#gate.describe(admission, 'agent')], release };
  }

  /**
   * Runs the task when a slot is free; at most `maxParallelAgents` run at once.
   * A task whose signal aborts while it waits never starts.
   */
  run<T>(task: () => Promise<T>, signal?: AbortSignal): Promise<T> {
    return this.#slots.run(task, signal);
  }

  /** Past the ceiling, raises it when it can; when it cannot, says what is held and allowed. */
  #overCeiling(): string | undefined {
    const used = this.#probes.used();
    const ceiling = this.memoryCeilingBytes;
    return used <= ceiling || this.#raise(used) ? undefined : `${mib(used)} used, limit ${mib(ceiling)}`;
  }

  /** Raises the ceiling by 30% if the machine can afford it. */
  #raise(used: number): boolean {
    if (this.#escalations >= MAX_MEMORY_ESCALATIONS) return false;
    const next = escalate(this.limits.memoryCeilingBytes, this.#escalations + 1);
    const free = this.#probes.free();
    if (used > next || free - (next - used) < MEMORY_RESERVE_BYTES) return false;
    this.#escalations++;
    this.#raises.push(
      `memory ceiling raised by 30% to ${mib(next)}: ${mib(used)} used, ${mib(free)} free on this machine`,
    );
    return true;
  }
}
