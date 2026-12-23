/**
 * Politeness toward the target (ADR-0018, sections 3 and 4): at most two
 * loads of the page at once, at least 250 ms between the starts of two loads,
 * and the site can slow the run down. A 429 or 503 to a page load makes the
 * next load wait for its Retry-After, or 5 s without one, never more than
 * 30 s; a second one stops new loads. Two blocked loads in a row stop them
 * too, and the run keeps what it has.
 *
 * A load lasts until the page has settled, scroll included. Reading a settled
 * page asks the site for nothing new, so the load gives its turn to the next
 * one then, and the reading goes on beside it (ADR-0047). How many pages stay
 * open is the browser pool's limit.
 */
import { abortableSleep } from '../core/abortable.ts';
import { Semaphore } from '../core/semaphore.ts';

export const MAX_PARALLEL_LOADS = 2;
export const LOAD_SPACING_MS = 250;
export const DEFAULT_RETRY_AFTER_MS = 5_000;
export const MAX_RETRY_AFTER_MS = 30_000;
export const SLOWED_DOWN = 'the site asked us to slow down';

/** What politeness reads from a finished load. */
export interface LoadOutcome {
  status?: number | undefined;
  /** The main document's Retry-After, as sent. */
  retryAfter?: string | undefined;
  blocked?: { kind: string; reason: string } | undefined;
}

/** Ends a load's turn: its page settled, with this answer. */
export type Settled = (outcome: LoadOutcome) => void;

/** New loads stopped: the reason says why, for the checks that become inconclusive. */
export class LoadsStoppedError extends Error {}

export interface PolitenessOptions {
  now?: () => number;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
}

/** Milliseconds to wait for a Retry-After header: delay-seconds or an HTTP date (RFC 9110, 10.2.3). */
export function retryAfterMs(header: string | undefined, now: number): number {
  const value = header?.trim() ?? '';
  const ms = /^\d+$/.test(value) ? Number(value) * 1_000 : Date.parse(value) - now;
  return Math.min(Math.max(Number.isNaN(ms) ? DEFAULT_RETRY_AFTER_MS : ms, 0), MAX_RETRY_AFTER_MS);
}

export class TargetLoads {
  readonly #slots = new Semaphore(MAX_PARALLEL_LOADS);
  readonly #now: () => number;
  readonly #sleep: (ms: number, signal?: AbortSignal) => Promise<void>;
  #nextStartAt = 0;
  #slowDowns = 0;
  #blockedInRow = 0;
  #stopped: string | undefined;
  #loads = 0;

  constructor({ now = Date.now, sleep = abortableSleep }: PolitenessOptions = {}) {
    this.#now = now;
    this.#sleep = sleep;
  }

  /** Why new loads stopped, if they did. */
  get stopped(): string | undefined {
    return this.#stopped;
  }

  /** Loads started through this gate, and loads recorded from elsewhere, such as reconnaissance. */
  get loads(): number {
    return this.#loads;
  }

  /**
   * Runs one load when politeness allows it; throws LoadsStoppedError once new
   * loads stopped. A load that calls `settled` with its answer ends its turn
   * there; one that never does holds it to the end.
   */
  async run<T extends LoadOutcome>(load: (settled: Settled) => Promise<T>, signal?: AbortSignal): Promise<T> {
    const { finished } = await this.#slots.run(async () => {
      this.#throwIfStopped();
      const startAt = Math.max(this.#now(), this.#nextStartAt);
      this.#nextStartAt = startAt + LOAD_SPACING_MS;
      const wait = startAt - this.#now();
      if (wait > 0) await this.#sleep(wait, signal);
      this.#throwIfStopped();
      this.#loads++;
      return this.#turn(load);
    }, signal);
    return finished;
  }

  /** Starts the load and resolves once its turn is over, with the promise of its own end. */
  #turn<T extends LoadOutcome>(load: (settled: Settled) => Promise<T>): Promise<{ finished: Promise<T> }> {
    return new Promise((resolve) => {
      let recorded = false;
      const settled: Settled = (outcome) => {
        if (recorded) return;
        recorded = true;
        this.#record(outcome);
        resolve({ finished });
      };
      const finished = Promise.resolve()
        .then(() => load(settled))
        .then((outcome) => {
          settled(outcome);
          return outcome;
        });
      finished.catch(() => {
        resolve({ finished });
      });
    });
  }

  /** Records a load made outside the gate, such as reconnaissance's, so its answer counts. */
  record<T extends LoadOutcome>(outcome: T): T {
    this.#loads++;
    this.#nextStartAt = Math.max(this.#nextStartAt, this.#now() + LOAD_SPACING_MS);
    return this.#record(outcome);
  }

  #record<T extends LoadOutcome>(outcome: T): T {
    if (outcome.status === 429 || outcome.status === 503) {
      this.#slowDowns++;
      if (this.#slowDowns >= 2) this.#stopped ??= SLOWED_DOWN;
      const waitMs = retryAfterMs(outcome.retryAfter, this.#now());
      this.#nextStartAt = Math.max(this.#nextStartAt, this.#now() + waitMs);
    }
    this.#blockedInRow = outcome.blocked ? this.#blockedInRow + 1 : 0;
    if (this.#blockedInRow >= 2 && outcome.blocked) {
      this.#stopped ??= `two loads in a row met an obstacle (${outcome.blocked.kind}: ${outcome.blocked.reason})`;
    }
    return outcome;
  }

  #throwIfStopped(): void {
    if (this.#stopped) throw new LoadsStoppedError(this.#stopped);
  }
}
