/**
 * Records every step an agent takes, with its status, attempt and duration,
 * so the report can show exactly what happened and how long it took.
 */
import { iso, systemClock, type Clock } from '../core/clock.ts';
import { compact } from '../core/compact.ts';
import { errorMessage } from '../core/errors.ts';
import type { Step, StepStatus } from '../schemas/contract.ts';

/** Thrown inside a step to end it as skipped or inconclusive instead of failed. */
export class StepOutcome extends Error {
  readonly status: Exclude<StepStatus, 'passed' | 'failed'>;
  constructor(status: Exclude<StepStatus, 'passed' | 'failed'>, note: string) {
    super(note);
    this.name = 'StepOutcome';
    this.status = status;
  }
}

export class StepRecorder {
  readonly #steps: Step[] = [];
  readonly #clock: Clock;
  readonly #onStep: (step: Step) => void;
  attempt = 1;

  constructor(onStep: (step: Step) => void = () => undefined, clock: Clock = systemClock) {
    this.#onStep = onStep;
    this.#clock = clock;
  }

  get steps(): readonly Step[] {
    return this.#steps;
  }

  #push(step: Step): void {
    this.#steps.push(step);
    this.#onStep(step);
  }

  /** Runs `fn` as a named step and records it; errors are recorded and rethrown. */
  async run<T>(name: string, fn: () => Promise<T>): Promise<T> {
    const started = this.#clock.now();
    const finish = (status: StepStatus, note?: string) => {
      this.#push(
        compact({
          name,
          status,
          attempt: this.attempt,
          startedAt: iso(started),
          durationMs: Math.max(0, this.#clock.now() - started),
          note,
        }),
      );
    };
    try {
      const value = await fn();
      finish('passed');
      return value;
    } catch (error) {
      if (error instanceof StepOutcome) finish(error.status, error.message);
      else finish('failed', errorMessage(error));
      throw error;
    }
  }

  /** Records a step that did not run, with the reason. */
  skip(name: string, note: string): void {
    this.record(name, 'skipped', note);
  }

  /** Records a step that already happened, from `startedAt` until now; without `startedAt`, an instant. */
  record(name: string, status: StepStatus, note: string, startedAt = this.#clock.now()): void {
    this.#push({
      name,
      status,
      attempt: this.attempt,
      startedAt: iso(startedAt),
      durationMs: Math.max(0, this.#clock.now() - startedAt),
      note,
    });
  }
}
