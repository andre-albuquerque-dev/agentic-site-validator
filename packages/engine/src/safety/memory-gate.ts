/**
 * Admission by the machine's free memory (docs/ARCHITECTURE.md, Safety and
 * privacy). The resource guard's ceiling watches this process, but browsers
 * take most of the memory a run uses, so new work also waits for the machine:
 * an agent or a browser context starts only while the operating system reports
 * at least the reserve free. Work never waits for itself: when no admitted work
 * is running, the next one starts anyway, so a busy machine slows a run down
 * but never stalls it. Waiting work is not counted, so two pieces of work
 * never wait for each other.
 *
 * On macOS the operating system counts only completely free pages, not the
 * cache it would give back, so the gate is cautious there: agents may take
 * turns on a machine with memory to spare.
 */
import { freemem } from 'node:os';

/** Free memory the machine keeps: new work waits below it (ADR-0017 keeps the same reserve). */
export const MEMORY_RESERVE_BYTES = 1024 ** 3;
/** How often free memory is read again while work waits. */
export const MEMORY_POLL_MS = 250;

export interface MemoryGateOptions {
  /** Free memory the operating system reports. */
  free?: () => number;
  reserveBytes?: number;
  pollMs?: number;
}

export interface Admission {
  waitedMs: number;
  freeBytes: number;
  /** Started below the reserve, because no other admitted work was running. */
  belowReserve: boolean;
}

const mib = (bytes: number) => `${Math.round(bytes / 1024 ** 2)} MiB`;

export class MemoryGate {
  readonly reserveBytes: number;
  readonly #free: () => number;
  readonly #pollMs: number;
  #admitted = 0;

  constructor({
    free = freemem,
    reserveBytes = MEMORY_RESERVE_BYTES,
    pollMs = MEMORY_POLL_MS,
  }: MemoryGateOptions = {}) {
    this.#free = free;
    this.reserveBytes = reserveBytes;
    this.#pollMs = pollMs;
  }

  /** Admitted work that has not been released yet. */
  get admitted(): number {
    return this.#admitted;
  }

  /**
   * Resolves when one more piece of work may start, the reserve being free or
   * no admitted work running, and counts it as running until `release` is
   * called. Rejects with the signal's reason when it aborts while waiting.
   */
  async admit(signal?: AbortSignal): Promise<Admission & { release: () => void }> {
    const startedAt = Date.now();
    for (let polls = 0; ; polls++) {
      signal?.throwIfAborted();
      const freeBytes = this.#free();
      const belowReserve = freeBytes < this.reserveBytes;
      // Elapsed time counts only after a real wait, not a clock tick between two lines.
      const waitedMs = polls > 0 ? Date.now() - startedAt : 0;
      // Checked and counted in the same turn, so two waiting tasks cannot both see an idle machine.
      if (!belowReserve || this.#admitted === 0) {
        this.#admitted++;
        let released = false;
        const release = () => {
          if (!released) {
            released = true;
            this.#admitted--;
          }
        };
        return { waitedMs, freeBytes, belowReserve, release };
      }
      await sleep(this.#pollMs, signal);
    }
  }

  /** Runs the task once admitted, and releases the admission when the task settles. */
  async run<T>(task: (admission: Admission) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const { release, ...admission } = await this.admit(signal);
    try {
      return await task(admission);
    } finally {
      release();
    }
  }

  /** What an admission cost, for a step note; undefined when the work started at once with memory to spare. */
  describe({ waitedMs, freeBytes, belowReserve }: Admission, work: string): string | undefined {
    const keeps = `keeps ${mib(this.reserveBytes)}`;
    if (belowReserve) {
      return `started with ${mib(freeBytes)} free, below the reserve (${keeps}), because no other ${work} was running`;
    }
    return waitedMs > 0
      ? `waited ${(waitedMs / 1000).toFixed(1)} s for free memory: ${mib(freeBytes)} free, ${keeps}`
      : undefined;
  }
}

function sleep(ms: number, signal: AbortSignal | undefined): Promise<void> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal?.reason instanceof Error ? signal.reason : new Error('aborted while waiting for memory'));
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}
