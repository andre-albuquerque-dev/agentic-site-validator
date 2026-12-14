/**
 * The readiness ladder (docs/ARCHITECTURE.md, Troubleshooting before a
 * verdict): the `load` event, then a quiet period with no new requests, then a
 * stable DOM, then a scroll through the page for lazy content. Each rung is a
 * recorded step. A rung that runs out of time is inconclusive and the ladder
 * goes on: a busy page is still a page to validate.
 *
 * Quiet means no new request for a while, not zero requests in flight, which
 * is why Playwright's own `networkidle` is not used: a page that never reads a
 * response body keeps that request open forever.
 */
import type { Page } from 'playwright';
import { errors } from 'playwright';
import { escalate } from '../core/capacity.ts';
import { systemClock } from '../core/clock.ts';
import { StepOutcome, type StepRecorder } from '../resilience/step-recorder.ts';
import type { BrowserSession } from './session.ts';

export interface ReadinessOptions {
  /** The navigation timeout (ADR-0010). */
  loadTimeoutMs: number;
  /** How long no new request must start for the network to count as quiet. */
  quietMs: number;
  networkMaxMs: number;
  /** How long the DOM must go without mutations to count as stable. */
  stableMs: number;
  domMaxMs: number;
  /** Screens scrolled at most, so an infinite scroll ends. */
  maxScreens: number;
  scrollPauseMs: number;
}

export const DEFAULT_READINESS: ReadinessOptions = {
  loadTimeoutMs: 30_000,
  quietMs: 500,
  networkMaxMs: 5_000,
  stableMs: 300,
  domMaxMs: 3_000,
  maxScreens: 20,
  scrollPauseMs: 150,
};

/**
 * The waits for an attempt whose time budget grew `level` times (ADR-0017):
 * each limit that can run out grows by the same 30% steps. What counts as
 * quiet or stable does not change.
 */
export function escalateReadiness(
  level: number,
  base: ReadinessOptions = DEFAULT_READINESS,
): ReadinessOptions {
  return {
    ...base,
    loadTimeoutMs: escalate(base.loadTimeoutMs, level),
    networkMaxMs: escalate(base.networkMaxMs, level),
    domMaxMs: escalate(base.domMaxMs, level),
    maxScreens: escalate(base.maxScreens, level),
  };
}

/**
 * Climbs the ladder on a freshly navigated session. The initial load ends
 * before the scroll: scrolling is the tool's own action, so the guards apply
 * to whatever it triggers.
 */
export async function waitForReady(
  session: BrowserSession,
  steps: StepRecorder,
  options: Partial<ReadinessOptions> = {},
): Promise<void> {
  const o = { ...DEFAULT_READINESS, ...options };
  const { page } = session;
  const activity = new RequestActivity(page);
  try {
    await rung(steps, 'readiness.load', () => loaded(page, o.loadTimeoutMs), 'the load event did not fire');
    const busy = `requests kept starting for ${o.networkMaxMs} ms`;
    await rung(steps, 'readiness.network-quiet', () => activity.quiet(o.quietMs, o.networkMaxMs), busy);
    const changing = `the DOM kept changing for ${o.domMaxMs} ms`;
    await rung(steps, 'readiness.dom-stable', () => domStable(page, o.stableMs, o.domMaxMs), changing);
    session.endInitialLoad();
    const growing = `the page kept growing after ${o.maxScreens} screens`;
    await rung(steps, 'readiness.lazy-content', () => scrollThrough(page, activity, o), growing);
  } finally {
    activity.stop();
  }
}

/** Records one rung; a rung that did not settle is inconclusive and does not stop the ladder. */
async function rung(steps: StepRecorder, name: string, settle: () => Promise<boolean>, unsettled: string) {
  try {
    await steps.run(name, async () => {
      if (!(await settle())) throw new StepOutcome('inconclusive', unsettled);
    });
  } catch (error) {
    if (!(error instanceof StepOutcome)) throw error;
  }
}

function loaded(page: Page, timeout: number): Promise<boolean> {
  return page.waitForLoadState('load', { timeout }).then(
    () => true,
    (error: unknown) => {
      if (error instanceof errors.TimeoutError) return false;
      throw error;
    },
  );
}

/** When the page last started a request. */
class RequestActivity {
  readonly #page: Page;
  #last = systemClock.now();
  readonly #onRequest = () => {
    this.#last = systemClock.now();
  };

  constructor(page: Page) {
    this.#page = page;
    page.on('request', this.#onRequest);
  }

  /** Resolves true once no request has started for `quietMs`, or false at `maxMs`. */
  async quiet(quietMs: number, maxMs: number): Promise<boolean> {
    const deadline = systemClock.now() + maxMs;
    for (;;) {
      const now = systemClock.now();
      const idle = now - this.#last;
      if (idle >= quietMs) return true;
      if (now >= deadline) return false;
      await systemClock.sleep(Math.min(quietMs - idle, deadline - now));
    }
  }

  stop(): void {
    this.#page.off('request', this.#onRequest);
  }
}

/** Resolves true once the DOM goes `stableMs` without a mutation, or false at `maxMs`. Runs in the page. */
function domStable(page: Page, stableMs: number, maxMs: number): Promise<boolean> {
  return page.evaluate(
    ({ stableMs, maxMs }) =>
      new Promise<boolean>((resolve) => {
        const done = (settled: boolean) => {
          observer.disconnect();
          clearTimeout(quiet);
          clearTimeout(cap);
          resolve(settled);
        };
        let quiet = setTimeout(done, stableMs, true);
        const cap = setTimeout(done, maxMs, false);
        const observer = new MutationObserver(() => {
          clearTimeout(quiet);
          quiet = setTimeout(done, stableMs, true);
        });
        observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
      }),
    { stableMs, maxMs },
  );
}

/**
 * Scrolls one screen at a time to the bottom, so lazy media and content load,
 * then back to the top and waits for the requests that started. True when the
 * bottom was reached within the screen limit.
 */
async function scrollThrough(page: Page, activity: RequestActivity, o: ReadinessOptions): Promise<boolean> {
  const reachedBottom = await page.evaluate(
    async ({ maxScreens, pauseMs }) => {
      for (let screen = 0; screen < maxScreens; screen++) {
        const before = window.scrollY;
        window.scrollBy(0, window.innerHeight);
        await new Promise((resolve) => setTimeout(resolve, pauseMs));
        if (window.scrollY === before) return true;
      }
      return false;
    },
    { maxScreens: o.maxScreens, pauseMs: o.scrollPauseMs },
  );
  await page.evaluate(() => {
    window.scrollTo(0, 0);
  });
  await activity.quiet(o.quietMs, o.networkMaxMs);
  return reachedBottom;
}
