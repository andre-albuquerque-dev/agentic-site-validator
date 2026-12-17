/**
 * The server's runs: one at a time, since a run already sizes its browsers to
 * the whole machine (ADR-0020). Every event is kept for the run's life, so a
 * live view that connects late, or reconnects, replays what it missed
 * (ADR-0008). The last finished runs stay for a view that connects after the
 * end.
 */
import { randomUUID } from 'node:crypto';
import type { BusEvent, LoadTestSummary, Report, RunRequest } from '@agentic-site-validator/engine';

export type Execute = (
  request: RunRequest,
  hooks: { runId: string; onEvent: (event: BusEvent) => void },
) => Promise<Report>;

/** What the live view receives, in order; `id` lets it resume after a reconnection. */
export type LiveMessage =
  | { id: number; kind: 'event'; data: BusEvent }
  | { id: number; kind: 'confirm'; data: LoadTestSummary }
  | { id: number; kind: 'done'; data: RunEnd };

export interface RunEnd {
  status: Report['status'] | 'error';
  reason?: string;
}

export type Listener = (message: LiveMessage) => void;

export interface RunView {
  runId: string;
  url: string;
  startedAt: string;
  /** Present once the run ended. */
  end?: RunEnd;
  /** The load test's plan, while it waits for an answer (ADR-0004). */
  awaitingConfirmation?: LoadTestSummary;
}

const KEEP_FINISHED = 5;
const NOOP = (): void => undefined;

class LiveRun {
  readonly messages: LiveMessage[] = [];
  readonly listeners = new Set<Listener>();
  readonly controller = new AbortController();
  end: RunEnd | undefined;
  pending: { summary: LoadTestSummary; answer: (accepted: boolean) => void } | undefined;

  readonly runId: string;
  readonly url: string;
  readonly startedAt: string;

  constructor(runId: string, url: string, startedAt: string) {
    this.runId = runId;
    this.url = url;
    this.startedAt = startedAt;
  }

  push(message: Omit<LiveMessage, 'id'>): void {
    const full = { ...message, id: this.messages.length + 1 } as LiveMessage;
    this.messages.push(full);
    for (const listener of this.listeners) listener(full);
  }

  view(): RunView {
    return {
      runId: this.runId,
      url: this.url,
      startedAt: this.startedAt,
      ...(this.end ? { end: this.end } : {}),
      ...(this.pending ? { awaitingConfirmation: this.pending.summary } : {}),
    };
  }
}

export class RunBusyError extends Error {
  readonly runId: string;

  constructor(runId: string) {
    super(`run ${runId} is still going; one run at a time`);
    this.runId = runId;
  }
}

export class Runs {
  readonly #execute: Execute;
  readonly #onReport: (report: Report) => Promise<void>;
  readonly #runs = new Map<string, LiveRun>();
  #active: LiveRun | undefined;

  constructor(execute: Execute, onReport: (report: Report) => Promise<void>) {
    this.#execute = execute;
    this.#onReport = onReport;
  }

  get active(): RunView | undefined {
    return this.#active?.view();
  }

  get(runId: string): RunView | undefined {
    return this.#runs.get(runId)?.view();
  }

  /** Starts a run; throws RunBusyError while another is going. Resolves when it is under way, not when it ends. */
  start(request: Omit<RunRequest, 'signal' | 'confirmLoadTest'>): RunView {
    if (this.#active) throw new RunBusyError(this.#active.runId);
    const run = new LiveRun(randomUUID(), request.url, new Date().toISOString());
    this.#active = run;
    this.#runs.set(run.runId, run);
    this.#forgetOld();
    void this.#go(run, request);
    return run.view();
  }

  /** Replays every message after `afterId`, then follows the run until it ends; returns the unsubscribe. */
  follow(runId: string, afterId: number, listener: Listener): (() => void) | undefined {
    const run = this.#runs.get(runId);
    if (!run) return undefined;
    for (const message of run.messages) if (message.id > afterId) listener(message);
    if (run.end) return NOOP;
    run.listeners.add(listener);
    return () => run.listeners.delete(listener);
  }

  cancel(runId: string): boolean {
    const run = this.#runs.get(runId);
    if (!run || run.end) return false;
    run.pending?.answer(false);
    run.controller.abort(new Error('cancelled by the user'));
    return true;
  }

  /** Answers the load test's confirmation; false when nothing waits for one. */
  confirm(runId: string, accepted: boolean): boolean {
    const pending = this.#runs.get(runId)?.pending;
    if (!pending) return false;
    pending.answer(accepted);
    return true;
  }

  /** Resolves when the active run, if any, has ended. */
  async idle(): Promise<void> {
    const run = this.#active;
    if (!run || run.end) return;
    await new Promise<void>((resolve) => {
      run.listeners.add((m) => {
        if (m.kind === 'done') resolve();
      });
    });
  }

  async #go(run: LiveRun, request: Omit<RunRequest, 'signal' | 'confirmLoadTest'>): Promise<void> {
    let end: RunEnd;
    try {
      const report = await this.#execute(
        {
          ...request,
          signal: run.controller.signal,
          confirmLoadTest: (summary) => this.#ask(run, summary),
        },
        {
          runId: run.runId,
          onEvent: (event) => {
            run.push({ kind: 'event', data: event });
          },
        },
      );
      await this.#onReport(report);
      end = report.reason ? { status: report.status, reason: report.reason } : { status: report.status };
    } catch (error) {
      end = { status: 'error', reason: error instanceof Error ? error.message : String(error) };
    }
    run.end = end;
    run.pending = undefined;
    if (this.#active === run) this.#active = undefined;
    run.push({ kind: 'done', data: end });
    run.listeners.clear();
  }

  #ask(run: LiveRun, summary: LoadTestSummary): Promise<boolean> {
    return new Promise((resolve) => {
      run.pending = {
        summary,
        answer: (accepted) => {
          run.pending = undefined;
          resolve(accepted);
        },
      };
      run.push({ kind: 'confirm', data: summary });
    });
  }

  #forgetOld(): void {
    const finished = [...this.#runs.values()].filter((r) => r.end);
    for (const run of finished.slice(0, Math.max(0, finished.length - KEEP_FINISHED)))
      this.#runs.delete(run.runId);
  }
}
