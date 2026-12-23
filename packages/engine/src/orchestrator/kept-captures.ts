/**
 * What an agent already measured, kept across its attempts (ADR-0047). The
 * run's captures are taken once and shared; a lab run or a live session is the
 * agent's own, and an attempt that ran out of time used to pay for all of them
 * again. Here the next attempt gets the finished ones back and goes on from
 * where the last one stopped, on the same measurements: nothing is estimated.
 *
 * - A lab run is kept by its place in the attempt: the first on a preset is
 *   the first again. One still running when the attempt ends goes on, and the
 *   next attempt waits for it instead of starting another beside it, which
 *   would also distort both.
 * - A live session is kept only once it finished, by the name in `keep`.
 *
 * What could not be had is never kept, so it is tried again.
 */
import type { CaptureReader, LabOutcome, LiveOptions, LiveOutcome } from '../capture/captures.ts';
import type { DeviceId } from '../browser/devices.ts';
import type { LabPreset } from '../schemas/lab.ts';

export class KeptCaptures {
  readonly #captures: CaptureReader;
  readonly #labs = new Map<string, Promise<LabOutcome>>();
  readonly #live = new Map<string, LiveOutcome<unknown>>();

  constructor(captures: CaptureReader) {
    this.#captures = captures;
  }

  /** The reader for one attempt. */
  attempt(): CaptureReader {
    const captures = this.#captures;
    const asked = new Map<LabPreset, number>();
    return {
      // Capture A may be set after the reader is made.
      get a() {
        return captures.a;
      },
      device: (id) => captures.device(id),
      reproduction: () => captures.reproduction(),
      interaction: () => captures.interaction(),
      interactionReplay: () => captures.interactionReplay(),
      lab: (preset) => {
        const nth = (asked.get(preset) ?? 0) + 1;
        asked.set(preset, nth);
        return this.#lab(preset, nth);
      },
      live: (id, use, options) => this.#session(id, use, options),
    };
  }

  /** Bound to the run, not to the attempt: the runner ends an attempt that is out of time by itself. */
  #lab(preset: LabPreset, nth: number): Promise<LabOutcome> {
    const key = `${preset}:${String(nth)}`;
    const known = this.#labs.get(key);
    if (known) return known;
    const running = this.#captures.lab(preset).then(
      (outcome) => {
        if ('unavailable' in outcome) this.#labs.delete(key);
        return outcome;
      },
      (error: unknown) => {
        this.#labs.delete(key);
        throw error;
      },
    );
    // The attempt that asked may be gone when it fails.
    running.catch(() => undefined);
    this.#labs.set(key, running);
    return running;
  }

  async #session<T>(
    id: DeviceId,
    use: Parameters<CaptureReader['live']>[1],
    options: LiveOptions = {},
  ): Promise<LiveOutcome<T>> {
    const { keep } = options;
    const key = keep === undefined ? undefined : `${id}:${keep}`;
    const known = key === undefined ? undefined : this.#live.get(key);
    if (known) return known as LiveOutcome<T>;
    const outcome = await this.#captures.live(id, use, options);
    if (key !== undefined && 'value' in outcome) this.#live.set(key, outcome);
    return outcome as LiveOutcome<T>;
  }
}
