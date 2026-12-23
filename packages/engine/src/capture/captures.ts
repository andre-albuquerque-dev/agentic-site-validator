/**
 * The run's captures (ADR-0018): capture A from reconnaissance, capture B for
 * reproduction, and one capture per device. Each is taken at most once, on
 * first request, and every agent reads the same copy, redacted before any
 * agent sees it. Every load goes through politeness toward the target.
 *
 * A capture that cannot be taken, because loads stopped or the load failed,
 * resolves to the reason instead: the checks that need it become
 * inconclusive with it, never findings.
 *
 * A live session answers what a capture cannot, such as the width where an
 * overflow starts: an agent drives the page through the safe action executor
 * and reads its layout as a capture would. It is a load of its own, under the
 * same politeness, and what it returns is redacted too.
 */
import type { Locator, Page, Response } from 'playwright';
import type { BrowserPool, ContextHolder } from '../browser/browser-pool.ts';
import { handleConsent } from '../browser/consent.ts';
import { DESKTOP, DEVICES, SHOWCASE, type DeviceId, type DeviceProfile } from '../browser/devices.ts';
import type { Steps } from '../browser/natives.ts';
import { escalateReadiness, waitForReady } from '../browser/readiness.ts';
import { compact } from '../core/compact.ts';
import { errorMessage } from '../core/errors.ts';
import { obstacleOf } from '../profile/classify.ts';
import { readSignals } from '../profile/signals.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import type { Redactor } from '../safety/redaction.ts';
import type { Capture } from '../schemas/capture.ts';
import { SafeActionExecutor, type ActionRecord, type TermCounter } from '../scenarios/executor.ts';
import type { BrowserSession } from '../browser/session.ts';
import { runProbeWith } from './in-page-layout.ts';
import { VISUAL_HELPERS, type VisualHelpers } from './in-page-visual.ts';
import { interact } from './interact.ts';
import { OpenedReader } from './opened.ts';
import type { RunLab } from './lab.ts';
import type { LabPreset, LabRun } from '../schemas/lab.ts';
import { measureLayout } from './layout.ts';
import { LoadsStoppedError, type LoadOutcome, type Settled, type TargetLoads } from './politeness.ts';
import { recordPage } from './record.ts';
import { measureVisual } from './visual.ts';

export type CaptureOutcome = { capture: Capture } | { unavailable: string };

/** A live page on a device, settled and with the consent banner handled. */
export interface LiveView {
  readonly device: DeviceProfile;
  /** The only way to act on the page (ADR-0009): resize, scroll, click and type, within its limits. */
  readonly executor: SafeActionExecutor;
  /** A fresh executor for one scenario: its own interactions, sharing the load's and the run's search terms. */
  scenario(): SafeActionExecutor;
  /** The first visible element a selector matches, for the executor to act on: locating never acts. */
  locate(selector: string): Locator;
  /** Reads the page with a probe that gets the capture's helpers (in-page-visual.ts); a probe never acts. */
  read<A, R>(probe: (arg: A, h: VisualHelpers) => Steps<R> | R, arg: A): Promise<R>;
  /** The page's layout now, read as a capture reads it; `sweep` scrolls through it to measure sticky coverage. */
  layout(options?: { sweep?: boolean }): Promise<Capture['layout']>;
  /**
   * What the page shows now, read as a capture reads it (capture/visual.ts);
   * without `cover`, it does not scroll, for a state that scrolling would close.
   */
  visual(options?: { cover?: boolean }): Promise<NonNullable<Capture['visual']>>;
  /** Clicks the page's first controls as capture I does (capture/interact.ts), and types no search. */
  interactions(): Promise<readonly ActionRecord[]>;
  /** The first visible element with this role and accessible name, for the executor to act on (ADR-0031). */
  locateRole(role: string, name: string): Locator;
  /** Console errors and uncaught exceptions since the page loaded, oldest first; reading never acts. */
  errors(): readonly PageError[];
  /** Chromium's DevTools protocol, for what the page cannot measure itself; undefined in WebKit. */
  readonly chromium: ChromiumTools | undefined;
}

/** An error the page raised during a live session. */
export interface PageError {
  kind: 'console' | 'exception';
  /** The message, clipped; it is redacted before it reaches a finding. */
  text: string;
}

/** What a live session in Chromium can ask the browser itself. */
export interface ChromiumTools {
  /** Runs the page's CPU this many times slower, as Lighthouse's mobile preset simulates (ADR-0025). */
  slowCpu(rate: number): Promise<void>;
  /** The page's DOM nodes and its JavaScript heap in use, after a garbage collection. */
  memory(): Promise<{ domNodes: number; heapBytes: number }>;
}

export type LiveOutcome<T> = { value: T } | { unavailable: string };

/** A lab run (ADR-0025), or why it could not be had. */
export type LabOutcome = { run: LabRun } | { unavailable: string };

export interface LiveOptions {
  /** Ends the session when it aborts, such as the agent's attempt; the run's signal by default. */
  signal?: AbortSignal | undefined;
  /** The agent whose share of browser contexts the session counts against (ADR-0020). */
  holder?: ContextHolder | undefined;
  /**
   * A name for the session within the agent and device: once it finished, the
   * agent's next attempt gets its value back (orchestrator/kept-captures.ts).
   */
  keep?: string | undefined;
}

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
  /** A live session on a device: one more load of the page, for what a capture cannot answer. */
  live<T>(id: DeviceId, use: (view: LiveView) => Promise<T>, options?: LiveOptions): Promise<LiveOutcome<T>>;
  /** One Lighthouse run on a preset: one more load of the page, for the performance agent. */
  lab(preset: LabPreset, options?: { signal?: AbortSignal | undefined }): Promise<LabOutcome>;
}

export interface TakeRequest {
  id: Capture['id'];
  device: DeviceProfile;
  url: string;
  signal: AbortSignal | undefined;
  /** Search terms typed so far in the run (ADR-0011: four), shared by every load that types. */
  terms?: TermCounter | undefined;
  /** Whether to take images of the page, for the designer's review (ADR-0043). */
  pictures?: boolean | undefined;
  /** Called once the page settled without an obstacle, so the next load may start (politeness.ts). */
  settled?: Settled | undefined;
}

/** Takes one capture with a browser: injected, so a run without a browser has none. */
export type TakeCapture = (request: TakeRequest) => Promise<Capture>;

export interface DriveRequest extends Omit<TakeRequest, 'id' | 'pictures'> {
  holder?: ContextHolder | undefined;
}

/** What a live session's load answered, and what the agent read from it; nothing when it met an obstacle. */
export type Driven<T> = LoadOutcome & { value?: T };

/** Opens a live session with a browser: injected, like TakeCapture. */
export type Drive = <T>(request: DriveRequest, use: (view: LiveView) => Promise<T>) => Promise<Driven<T>>;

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
  drive?: Drive | undefined;
  lab?: RunLab | undefined;
  signal?: AbortSignal | undefined;
  pictures?: boolean | undefined;
}

export class Captures implements CaptureReader {
  readonly #options: CapturesOptions;
  readonly #taken = new Map<string, Promise<CaptureOutcome>>();
  /** Every load of the run types from the same four terms. */
  readonly #terms: TermCounter = { used: 0 };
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
    // Capture A is a load on the desktop profile already: one load less.
    if (id === DESKTOP.id && this.#a) return Promise.resolve({ capture: this.#a });
    return this.#once(`device:${id}`, DEVICES[id]);
  }

  /** The captures on the computer and the phone the design is judged on, among those already taken: no new load. */
  async showcase(): Promise<Capture[]> {
    const taken = SHOWCASE.flatMap((id) => {
      const own = id === DESKTOP.id && this.#a ? this.device(id) : this.#taken.get(`device:${id}`);
      return own ? [own] : [];
    });
    const outcomes = await Promise.all(taken);
    return outcomes.flatMap((o) => ('capture' in o && !o.capture.blocked ? [o.capture] : []));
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

  async live<T>(
    id: DeviceId,
    use: (view: LiveView) => Promise<T>,
    { signal = this.#options.signal, holder }: LiveOptions = {},
  ): Promise<LiveOutcome<T>> {
    const { drive, loads, url, redactor } = this.#options;
    if (!drive) return { unavailable: 'this run has no browser for live sessions' };
    try {
      const request = { device: DEVICES[id], url, signal, holder, terms: this.#terms };
      const driven = await loads.run((settled) => drive({ ...request, settled }, use), signal);
      if (driven.blocked) {
        return {
          unavailable: `the live session met an obstacle (${driven.blocked.kind}: ${driven.blocked.reason})`,
        };
      }
      return { value: redactor.deep(driven.value as T) };
    } catch (error) {
      // Out of time or cancelled: the agent's attempt ends, as with any other wait.
      if (signal?.aborted) throw error;
      if (error instanceof LoadsStoppedError) return { unavailable: `no new loads: ${error.message}` };
      return { unavailable: `the live session on ${id} failed: ${errorMessage(error).split('\n')[0] ?? ''}` };
    }
  }

  async lab(
    preset: LabPreset,
    { signal = this.#options.signal }: { signal?: AbortSignal | undefined } = {},
  ): Promise<LabOutcome> {
    const { lab, loads, url, redactor } = this.#options;
    if (!lab) return { unavailable: 'this run has no browser for lab runs' };
    try {
      const { run } = await loads.run(async () => {
        const measured = await lab({ url, preset, signal });
        // A document the server refused, such as a 429, slows the next loads down like any other.
        const status = /Status code: (\d{3})/.exec(measured.error ?? '')?.[1];
        return { run: measured, ...(status ? { status: Number(status) } : {}) };
      }, signal);
      return { run: redactor.deep(run) };
    } catch (error) {
      if (signal?.aborted) throw error;
      if (error instanceof LoadsStoppedError) return { unavailable: `no new loads: ${error.message}` };
      return { unavailable: `the lab run on ${preset} failed: ${errorMessage(error).split('\n')[0] ?? ''}` };
    }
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
    const { take, loads, url, signal, pictures } = this.#options;
    if (!take) return { unavailable: 'this run has no browser to take captures' };
    try {
      const request = { id, device, url, signal, terms: this.#terms, pictures };
      return { capture: this.#redact(await loads.run((settled) => take({ ...request, settled }), signal)) };
    } catch (error) {
      if (error instanceof LoadsStoppedError) return { unavailable: `no new loads: ${error.message}` };
      return { unavailable: `capture ${id} failed: ${errorMessage(error).split('\n')[0] ?? ''}` };
    }
  }

  /** Redacts everything an agent reads; the images are masked already and stay as they are. */
  #redact({ screenshot, firstScreen, ...data }: Capture): Capture {
    return { ...this.#options.redactor.deep(data), ...compact({ screenshot, firstScreen }) };
  }
}

/**
 * Takes captures with the pool: loads the page on the device, climbs the
 * readiness ladder, rejects or hides the consent banner, and records the
 * settled page. `escalation` scales the waits as for reconnaissance (ADR-0017).
 */
export function createCapturer(pool: BrowserPool, { escalation = 0 } = {}): TakeCapture {
  const readiness = escalateReadiness(escalation);
  return ({ id, device, url, signal, terms, pictures, settled }) =>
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
        await settle(session.page, response, settled);
        const refusals = pool.refusals;
        if (id !== 'I' && id !== 'R')
          return recorder.finish(session, { id, url, response, refusals, pictures });
        const mark = recorder.mark();
        const opened = new OpenedReader(session.page);
        await opened.start();
        const actions = await interact(session, {
          beforeSearch: () => {
            recorder.markPhase('search');
          },
          afterControl: (control) => opened.afterControl(control),
          afterSearch: (term) => opened.afterSearch(term),
          terms,
        });
        return recorder.finish(session, {
          id,
          url,
          response,
          refusals,
          interactions: { actions, ...mark },
          opened: await opened.end(),
        });
      },
      signal,
    );
}

/**
 * Opens live sessions with the pool: loads the page on the device, climbs the
 * readiness ladder, rejects or hides the consent banner, and hands the
 * settled page to the agent, unless the load met an obstacle.
 */
export function createDriver(pool: BrowserPool, { escalation = 0 } = {}): Drive {
  const readiness = escalateReadiness(escalation);
  return ({ device, url, signal, holder, terms, settled }, use) =>
    pool.withSession(
      device,
      async (session) => {
        const failures = recordFailures(session.page);
        const errors = recordErrors(session.page);
        const response = await session.page.goto(url, {
          waitUntil: 'commit',
          timeout: readiness.loadTimeoutMs,
        });
        await waitForReady(session, new StepRecorder(), readiness);
        await handleConsent(session.page).catch(() => undefined);
        const { status, retryAfter, blocked } = await settle(session.page, response, settled);
        if (blocked) return { status, retryAfter, blocked };
        const loadTerms: TermCounter = { used: 0 };
        const executor = () =>
          new SafeActionExecutor(session, { loadTerms, ...(terms ? { runTerms: terms } : {}) });
        const view: LiveView = {
          device,
          executor: executor(),
          scenario: executor,
          locate: (selector) => session.page.locator(selector).filter({ visible: true }).first(),
          read: (probe, arg) => runProbeWith(session.page, VISUAL_HELPERS, probe, arg),
          layout: async ({ sweep = false } = {}) => (await measureLayout(session.page, { sweep })).layout,
          visual: async (options) => {
            // As in a capture: a request the egress proxy refused is the tool's doing.
            const refused = new Set(pool.refusals.map((r) => r.host));
            const own = [...failures].filter(([at]) => !refused.has(hostOf(at)));
            return (await measureVisual(session.page, new Map(own), options)).visual;
          },
          interactions: () => interact(session, { search: false }),
          locateRole: (role, name) =>
            session.page
              .getByRole(role as Parameters<Page['getByRole']>[0], { name })
              .filter({ visible: true })
              .first(),
          errors: () => [...errors],
          chromium: device.engine === 'chromium' ? chromiumTools(session) : undefined,
        };
        return { status, retryAfter, value: await use(view) };
      },
      signal,
      holder,
    );
}

/** What the load answered; without an obstacle, its turn ends here and only reading is left. */
async function settle(page: Page, response: Response | null, settled?: Settled): Promise<LoadOutcome> {
  const status = response?.status();
  const retryAfter = (await response?.allHeaders())?.['retry-after'];
  const outcome = { status, retryAfter };
  const blocked = obstacleOf({ status, redirects: [], signals: await readSignals(page) });
  if (blocked) return { ...outcome, blocked };
  settled?.(outcome);
  return outcome;
}

/** The DevTools protocol on a Chromium session, opened on first use. */
function chromiumTools(session: BrowserSession): ChromiumTools {
  let opened: ReturnType<typeof open> | undefined;
  const open = async () => {
    const cdp = await session.page.context().newCDPSession(session.page);
    await cdp.send('Performance.enable');
    return cdp;
  };
  const cdp = () => (opened ??= open());
  return {
    slowCpu: async (rate) => {
      await (await cdp()).send('Emulation.setCPUThrottlingRate', { rate });
    },
    memory: async () => {
      const client = await cdp();
      // Garbage the page no longer holds is not growth: collect it first.
      await client.send('HeapProfiler.collectGarbage');
      const { metrics } = await client.send('Performance.getMetrics');
      const value = (name: string) => metrics.find((m) => m.name === name)?.value ?? 0;
      return { domNodes: value('Nodes'), heapBytes: value('JSHeapUsedSize') };
    },
  };
}

/** Why each request of the page did not load, by URL, as a capture records it (capture/visual.ts, failuresOf). */
/** Characters kept of an error message. */
const ERROR_CHARS = 300;

function recordErrors(page: Page): PageError[] {
  const errors: PageError[] = [];
  page.on('console', (message) => {
    if (message.type() === 'error')
      errors.push({ kind: 'console', text: message.text().slice(0, ERROR_CHARS) });
  });
  page.on('pageerror', (error) => {
    errors.push({ kind: 'exception', text: `${error.name}: ${error.message}`.slice(0, ERROR_CHARS) });
  });
  return errors;
}

function recordFailures(page: Page): Map<string, string> {
  const failures = new Map<string, string>();
  page.on('requestfailed', (request) => {
    failures.set(request.url(), request.failure()?.errorText ?? 'failed');
  });
  page.on('response', (response) => {
    if (response.status() >= 400) failures.set(response.url(), `HTTP ${String(response.status())}`);
  });
  return failures;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}
