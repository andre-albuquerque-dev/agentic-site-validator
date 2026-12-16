/**
 * The run's captures (ADR-0018): capture A from reconnaissance, capture B for
 * reproduction, and one capture per device. Each is taken at most once, on
 * first request, and every agent reads the same copy, redacted before any
 * agent sees it. Every load goes through politeness toward the target.
 *
 * A capture that cannot be taken, because loads stopped or the load failed,
 * resolves to the reason instead: the checks that need it become
 * inconclusive with it, never findings.
 */
import type { BrowserPool } from '../browser/browser-pool.ts';
import { DESKTOP, DEVICES, type DeviceId, type DeviceProfile } from '../browser/devices.ts';
import { escalateReadiness, waitForReady } from '../browser/readiness.ts';
import { errorMessage } from '../core/errors.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import type { Redactor } from '../safety/redaction.ts';
import type { Capture } from '../schemas/capture.ts';
import { LoadsStoppedError, type TargetLoads } from './politeness.ts';
import { interact } from './interact.ts';
import { recordPage } from './record.ts';

export type CaptureOutcome = { capture: Capture } | { unavailable: string };

/** What agents read. */
export interface CaptureReader {
  /** Capture A, from reconnaissance's load; undefined when it could not be recorded. */
  readonly a: Capture | undefined;
  /** The capture for a device, taken on first request. */
  device(id: DeviceId): Promise<CaptureOutcome>;
  /** Capture B: the desktop page loaded again, to confirm candidate defects. */
  reproduction(): Promise<CaptureOutcome>;
  /** Capture I: the desktop page after its safe interactions (capture/interact.ts). */
  interaction(): Promise<CaptureOutcome>;
  /** Capture R: the interactions replayed on a fresh load, to confirm what they caused. */
  interactionReplay(): Promise<CaptureOutcome>;
}

export interface TakeRequest {
  id: Capture['id'];
  device: DeviceProfile;
  url: string;
  signal: AbortSignal | undefined;
}

/** Takes one capture with a browser: injected, so a run without a browser has none. */
export type TakeCapture = (request: TakeRequest) => Promise<Capture>;

/** Why a check that needs a capture is inconclusive, when the capture met an obstacle or was not taken. */
export function unavailableReason(outcome: CaptureOutcome): string | undefined {
  if ('unavailable' in outcome) return outcome.unavailable;
  const { blocked, id } = outcome.capture;
  return blocked ? `capture ${id} met an obstacle (${blocked.kind}: ${blocked.reason})` : undefined;
}

export interface CapturesOptions {
  url: string;
  loads: TargetLoads;
  redactor: Redactor;
  take?: TakeCapture | undefined;
  signal?: AbortSignal | undefined;
}

export class Captures implements CaptureReader {
  readonly #options: CapturesOptions;
  readonly #taken = new Map<string, Promise<CaptureOutcome>>();
  #a: Capture | undefined;

  constructor(options: CapturesOptions) {
    this.#options = options;
  }

  get a(): Capture | undefined {
    return this.#a;
  }

  /** Keeps reconnaissance's capture as A; its load already happened, so politeness only records it. */
  setA(capture: Capture): void {
    this.#a = this.#redact(this.#options.loads.record(capture));
  }

  device(id: DeviceId): Promise<CaptureOutcome> {
    return this.#once(`device:${id}`, DEVICES[id]);
  }

  reproduction(): Promise<CaptureOutcome> {
    return this.#once('B', DESKTOP);
  }

  interaction(): Promise<CaptureOutcome> {
    return this.#once('I', DESKTOP);
  }

  interactionReplay(): Promise<CaptureOutcome> {
    return this.#once('R', DESKTOP);
  }

  #once(id: Capture['id'], device: DeviceProfile): Promise<CaptureOutcome> {
    let taken = this.#taken.get(id);
    if (!taken) {
      taken = this.#take(id, device);
      this.#taken.set(id, taken);
    }
    return taken;
  }

  async #take(id: Capture['id'], device: DeviceProfile): Promise<CaptureOutcome> {
    const { take, loads, url, signal } = this.#options;
    if (!take) return { unavailable: 'this run has no browser to take captures' };
    try {
      return { capture: this.#redact(await loads.run(() => take({ id, device, url, signal }), signal)) };
    } catch (error) {
      if (error instanceof LoadsStoppedError) return { unavailable: `no new loads: ${error.message}` };
      return { unavailable: `capture ${id} failed: ${errorMessage(error).split('\n')[0] ?? ''}` };
    }
  }

  /** Redacts everything an agent reads; the screenshot is masked already and stays as it is. */
  #redact({ screenshot, ...data }: Capture): Capture {
    const redacted = this.#options.redactor.deep(data);
    return screenshot ? { ...redacted, screenshot } : redacted;
  }
}

/**
 * Takes captures with the pool: loads the page on the device, climbs the
 * readiness ladder, rejects or hides the consent banner, and records the
 * settled page. `escalation` scales the waits as for reconnaissance (ADR-0017).
 */
export function createCapturer(pool: BrowserPool, { escalation = 0 } = {}): TakeCapture {
  const readiness = escalateReadiness(escalation);
  return ({ id, device, url, signal }) =>
    pool.withSession(
      device,
      async (session) => {
        const recorder = recordPage(session.page);
        const response = await session.page.goto(url, {
          waitUntil: 'commit',
          timeout: readiness.loadTimeoutMs,
        });
        await waitForReady(session, new StepRecorder(), readiness, {
          beforeScroll: () => {
            recorder.markPhase('scroll');
          },
        });
        await recorder.chooseConsent().catch(() => undefined);
        const refusals = pool.refusals;
        if (id !== 'I' && id !== 'R') return recorder.finish(session, { id, url, response, refusals });
        const mark = recorder.mark();
        const actions = await interact(session, {
          beforeSearch: () => {
            recorder.markPhase('search');
          },
        });
        return recorder.finish(session, {
          id,
          url,
          response,
          refusals,
          interactions: { actions, ...mark },
        });
      },
      signal,
    );
}
