/**
 * Runs CPU-heavy analyzers, such as image analysis or a large snapshot, in
 * worker threads (ADR-0020), so the event loop that carries the egress proxy
 * stays free. At most `min(2, cores − 1)` run at once, each in a fresh worker:
 * a crash or a cancelled analysis ends only its own thread. With an admission
 * gate, an analysis also waits for the machine, like any new work.
 *
 * An analyzer is a named export of a module, a pure function of its input
 * (ADR-0018); input and result cross the thread by structured clone.
 */
import { availableParallelism } from 'node:os';
import { Worker } from 'node:worker_threads';
import type { AdmissionGate } from '../safety/admission-gate.ts';
import { Semaphore } from './semaphore.ts';

export interface AnalyzerRef {
  /** The module's URL, such as `new URL('./images.ts', import.meta.url)`. */
  module: URL;
  /** The export to call. */
  name: string;
}

/** Threads at once: two at most, and always one core left for the engine. */
export function analyzerThreads(cores = availableParallelism()): number {
  return Math.max(1, Math.min(2, cores - 1));
}

// The worker sits next to this file: .ts when run from source, .js once built.
const WORKER = new URL(
  `./analyzer-worker${import.meta.url.endsWith('.ts') ? '.ts' : '.js'}`,
  import.meta.url,
);

const abortReason = (signal: AbortSignal): Error =>
  signal.reason instanceof Error ? signal.reason : new Error('the analysis was aborted');

export class AnalyzerPool {
  readonly #slots: Semaphore;
  readonly #gate: AdmissionGate | undefined;

  constructor({ threads = analyzerThreads(), gate }: { threads?: number; gate?: AdmissionGate } = {}) {
    this.#slots = new Semaphore(threads);
    this.#gate = gate;
  }

  get active(): number {
    return this.#slots.active;
  }

  /** Runs the analyzer on the input in a worker thread; the signal ends the thread at once. */
  run<O>(analyzer: AnalyzerRef, input: unknown, signal?: AbortSignal): Promise<O> {
    const work = () => inWorker<O>(analyzer, input, signal);
    const gate = this.#gate;
    const admitted = gate ? () => gate.run(work, signal) : work;
    return this.#slots.run(admitted, signal);
  }
}

function inWorker<O>({ module, name }: AnalyzerRef, input: unknown, signal?: AbortSignal): Promise<O> {
  signal?.throwIfAborted();
  return new Promise<O>((resolve, reject) => {
    const worker = new Worker(WORKER, { workerData: { module: module.href, name, input } });
    let settled = false;
    const settle = (finish: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', onAbort);
      void worker.terminate();
      finish();
    };
    const onAbort = () => {
      settle(() => {
        if (signal) reject(abortReason(signal));
      });
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    worker.once('message', (result: O) => {
      settle(() => {
        resolve(result);
      });
    });
    worker.once('error', (error: Error) => {
      settle(() => {
        reject(error);
      });
    });
    worker.once('exit', (code) => {
      settle(() => {
        reject(new Error(`the analyzer ${name} exited with code ${String(code)} before answering`));
      });
    });
  });
}
