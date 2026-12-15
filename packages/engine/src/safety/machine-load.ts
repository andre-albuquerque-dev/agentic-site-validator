/**
 * What the admission gates read about the machine besides free memory
 * (ADR-0020): machine-wide CPU use over the last two seconds, from deltas of
 * `os.cpus()` times because the load average is always 0 on Windows, and the
 * p99 delay of this process's event loop over the last second, which every
 * byte through the egress proxy waits on.
 *
 * One sampler serves the whole process, since there is one machine and one
 * event loop. It starts on first use, and its timer never keeps the process
 * alive.
 */
import { cpus } from 'node:os';
import { monitorEventLoopDelay, type ELDHistogram } from 'node:perf_hooks';

export const SAMPLE_MS = 500;
export const CPU_WINDOW_MS = 2_000;
export const EVENT_LOOP_WINDOW_MS = 1_000;

export interface CpuTimes {
  busy: number;
  total: number;
}

export interface MachineLoad {
  /** Machine-wide CPU use over the last 2 s, in percent; undefined until two samples exist. */
  cpuPercent: () => number | undefined;
  /** This process's p99 event-loop delay over the last full second, in ms; undefined before the first. */
  eventLoopP99Ms: () => number | undefined;
}

/** The CPU time all cores spent so far, busy and in total. */
export function cpuTimes(): CpuTimes {
  let busy = 0;
  let total = 0;
  for (const { times } of cpus()) {
    const all = times.user + times.nice + times.sys + times.irq + times.idle;
    total += all;
    busy += all - times.idle;
  }
  return { busy, total };
}

/** Machine-wide CPU use between two readings, in percent; undefined when no CPU time passed. */
export function cpuPercentBetween(from: CpuTimes, to: CpuTimes): number | undefined {
  const total = to.total - from.total;
  return total > 0 ? (100 * (to.busy - from.busy)) / total : undefined;
}

class Sampler implements MachineLoad {
  readonly #cpu: CpuTimes[] = [cpuTimes()];
  readonly #delays: ELDHistogram = monitorEventLoopDelay({ resolution: 10 });
  #p99Ms: number | undefined;
  #sinceReset = 0;

  constructor() {
    this.#delays.enable();
    setInterval(() => {
      this.#sample();
    }, SAMPLE_MS).unref();
  }

  cpuPercent = (): number | undefined => {
    const first = this.#cpu[0];
    const last = this.#cpu.at(-1);
    return first && last && first !== last ? cpuPercentBetween(first, last) : undefined;
  };

  eventLoopP99Ms = (): number | undefined => this.#p99Ms;

  #sample(): void {
    this.#cpu.push(cpuTimes());
    if (this.#cpu.length > CPU_WINDOW_MS / SAMPLE_MS + 1) this.#cpu.shift();
    this.#sinceReset += SAMPLE_MS;
    if (this.#sinceReset >= EVENT_LOOP_WINDOW_MS) {
      this.#p99Ms = this.#delays.percentile(99) / 1e6;
      this.#delays.reset();
      this.#sinceReset = 0;
    }
  }
}

let shared: Sampler | undefined;

/** The process-wide sampler, started on first use. */
export function machineLoad(): MachineLoad {
  return (shared ??= new Sampler());
}
