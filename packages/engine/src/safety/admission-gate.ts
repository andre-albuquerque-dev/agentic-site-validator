/**
 * Admission by what the machine can take (ADR-0020). New work, such as an
 * agent or a browser context, starts only while every gate admits it: the
 * operating system reports at least the reserve of free memory, machine-wide
 * CPU use over the last 2 s is at most 90%, and the p99 delay of this
 * process's event loop over the last second is at most 100 ms. An agent also
 * waits while this process holds more memory than its ceiling
 * (resource-guard.ts).
 *
 * Work never waits for itself: when no admitted work is running, the next one
 * starts anyway, so a busy machine slows a run down but never stalls it. The
 * check and the count happen in the same turn of the event loop, so two
 * waiting tasks cannot both see an idle machine. A measurement not taken yet
 * admits, so the gates never delay the first work of a run.
 *
 * On macOS the operating system counts only completely free pages, not the
 * cache it would give back, so the memory gate is cautious there: agents may
 * take turns on a machine with memory to spare.
 */
import { freemem } from 'node:os';
import { abortableSleep } from '../core/abortable.ts';
import { formatDuration } from '../core/capacity.ts';
import { machineLoad } from './machine-load.ts';

export type GateId = 'ceiling' | 'memory' | 'cpu' | 'event-loop';

export interface MachineProbes {
  /** Free memory the operating system reports. */
  free: () => number;
  /** Machine-wide CPU use, in percent; undefined while not measured yet. */
  cpuPercent: () => number | undefined;
  /** This process's p99 event-loop delay, in ms; undefined while not measured yet. */
  eventLoopP99Ms: () => number | undefined;
  /** How far this process is past a memory ceiling of its own, in words; undefined within it. */
  overCeiling?: () => string | undefined;
}

export interface GateThresholds {
  /** Free memory the machine keeps: new work waits below it (ADR-0017 keeps the same reserve). */
  reserveBytes: number;
  maxCpuPercent: number;
  maxEventLoopP99Ms: number;
}

export const DEFAULT_THRESHOLDS: GateThresholds = {
  reserveBytes: 1024 ** 3,
  maxCpuPercent: 90,
  maxEventLoopP99Ms: 100,
};

export const MEMORY_RESERVE_BYTES = DEFAULT_THRESHOLDS.reserveBytes;
/** How often the machine is read again while work waits. */
export const ADMISSION_POLL_MS = 250;

export interface AdmissionGateOptions extends Partial<MachineProbes>, Partial<GateThresholds> {
  pollMs?: number;
}

export interface Readings {
  freeBytes: number;
  cpuPercent: number | undefined;
  eventLoopP99Ms: number | undefined;
  overCeiling?: string | undefined;
}

export interface Admission {
  waitedMs: number;
  /** The machine when the work was admitted. */
  readings: Readings;
  /** The gates that held the work back for at least one poll. */
  waitedFor: GateId[];
  /** The gates past their threshold when the work started, because no other admitted work was running. */
  over: GateId[];
}

/** A step for the run's record: which gate, and what it cost. */
export interface GateNote {
  gate: GateId;
  note: string;
}

const mib = (bytes: number) => `${String(Math.round(bytes / 1024 ** 2))} MiB`;
const percent = (value: number | undefined) =>
  value === undefined ? 'not measured' : `${String(Math.round(value))}%`;
const ms = (value: number | undefined) =>
  value === undefined ? 'not measured' : `${String(Math.round(value))} ms`;

interface Gate {
  id: GateId;
  isOver: (r: Readings, t: GateThresholds) => boolean;
  /** The measurement and the threshold, as a step note reads them. */
  waited: (r: Readings, t: GateThresholds) => string;
  started: (r: Readings, t: GateThresholds) => string;
}

const GATES: readonly Gate[] = [
  {
    id: 'ceiling',
    isOver: (r) => r.overCeiling !== undefined,
    waited: () => 'this process to release memory',
    started: (r) => `started above the memory ceiling (${r.overCeiling ?? ''})`,
  },
  {
    id: 'memory',
    isOver: (r, t) => r.freeBytes < t.reserveBytes,
    waited: (r, t) => `free memory: ${mib(r.freeBytes)} free, keeps ${mib(t.reserveBytes)}`,
    started: (r, t) =>
      `started with ${mib(r.freeBytes)} free, below the reserve (keeps ${mib(t.reserveBytes)})`,
  },
  {
    id: 'cpu',
    isOver: (r, t) => (r.cpuPercent ?? 0) > t.maxCpuPercent,
    waited: (r, t) =>
      `the CPU: ${percent(r.cpuPercent)} used over the last 2 s, limit ${percent(t.maxCpuPercent)}`,
    started: (r, t) =>
      `started with the CPU at ${percent(r.cpuPercent)} over the last 2 s, above the limit of ${percent(t.maxCpuPercent)}`,
  },
  {
    id: 'event-loop',
    isOver: (r, t) => (r.eventLoopP99Ms ?? 0) > t.maxEventLoopP99Ms,
    waited: (r, t) =>
      `the engine's event loop: p99 delay ${ms(r.eventLoopP99Ms)} over the last second, limit ${ms(t.maxEventLoopP99Ms)}`,
    started: (r, t) =>
      `started with the engine's event loop at a p99 delay of ${ms(r.eventLoopP99Ms)}, above the limit of ${ms(t.maxEventLoopP99Ms)}`,
  },
];

export class AdmissionGate {
  readonly thresholds: GateThresholds;
  readonly #probes: MachineProbes;
  readonly #pollMs: number;
  #admitted = 0;

  constructor({ pollMs = ADMISSION_POLL_MS, ...options }: AdmissionGateOptions = {}) {
    this.#probes = {
      free: options.free ?? freemem,
      cpuPercent: options.cpuPercent ?? (() => machineLoad().cpuPercent()),
      eventLoopP99Ms: options.eventLoopP99Ms ?? (() => machineLoad().eventLoopP99Ms()),
      ...(options.overCeiling ? { overCeiling: options.overCeiling } : {}),
    };
    this.thresholds = {
      reserveBytes: options.reserveBytes ?? DEFAULT_THRESHOLDS.reserveBytes,
      maxCpuPercent: options.maxCpuPercent ?? DEFAULT_THRESHOLDS.maxCpuPercent,
      maxEventLoopP99Ms: options.maxEventLoopP99Ms ?? DEFAULT_THRESHOLDS.maxEventLoopP99Ms,
    };
    this.#pollMs = pollMs;
  }

  /** Admitted work that has not been released yet. */
  get admitted(): number {
    return this.#admitted;
  }

  /**
   * Resolves when one more piece of work may start, every gate admitting it or
   * no admitted work running, and counts it as running until `release` is
   * called. Rejects with the signal's reason when it aborts while waiting, and
   * the work never starts.
   */
  async admit(signal?: AbortSignal): Promise<Admission & { release: () => void }> {
    const startedAt = Date.now();
    const waitedFor = new Set<GateId>();
    for (let polls = 0; ; polls++) {
      signal?.throwIfAborted();
      const readings = this.#read();
      const over = GATES.filter((g) => g.isOver(readings, this.thresholds)).map((g) => g.id);
      if (over.length === 0 || this.#admitted === 0) {
        this.#admitted++;
        // Elapsed time counts only after a real wait, not a clock tick between two lines.
        const waitedMs = polls > 0 ? Date.now() - startedAt : 0;
        return { waitedMs, readings, waitedFor: [...waitedFor], over, release: this.#releaser() };
      }
      for (const id of over) waitedFor.add(id);
      await abortableSleep(this.#pollMs, signal);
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

  /** What an admission cost, one note per gate; empty when the work started at once with room to spare. */
  describe({ waitedMs, readings, waitedFor, over }: Admission, work: string): GateNote[] {
    return GATES.flatMap((gate): GateNote[] => {
      if (over.includes(gate.id)) {
        const note = `${gate.started(readings, this.thresholds)}, because no other ${work} was running`;
        return [{ gate: gate.id, note }];
      }
      if (waitedFor.includes(gate.id)) {
        const note = `waited ${formatDuration(waitedMs)} for ${gate.waited(readings, this.thresholds)}`;
        return [{ gate: gate.id, note }];
      }
      return [];
    });
  }

  #read(): Readings {
    return {
      freeBytes: this.#probes.free(),
      cpuPercent: this.#probes.cpuPercent(),
      eventLoopP99Ms: this.#probes.eventLoopP99Ms(),
      overCeiling: this.#probes.overCeiling?.(),
    };
  }

  #releaser(): () => void {
    let released = false;
    return () => {
      if (!released) {
        released = true;
        this.#admitted--;
      }
    };
  }
}
