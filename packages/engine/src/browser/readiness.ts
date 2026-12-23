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
import { escalate, formatDuration } from '../core/capacity.ts';
import { StepOutcome, type StepRecorder } from '../resilience/step-recorder.ts';
import { measure, type Steps } from './natives.ts';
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
 * to whatever it triggers, and `beforeScroll` lets a recording mark it.
 */
export async function waitForReady(
  session: BrowserSession,
  steps: StepRecorder,
  options: Partial<ReadinessOptions> = {},
  { beforeScroll }: { beforeScroll?: () => void } = {},
): Promise<void> {
  const o = { ...DEFAULT_READINESS, ...options };
  const { page } = session;
  await rung(steps, 'readiness.load', () => loaded(page, o.loadTimeoutMs), 'the load event did not fire');
  const busy = `requests kept starting for ${formatDuration(o.networkMaxMs)}`;
  await rung(steps, 'readiness.network-quiet', () => session.quiet(o.quietMs, o.networkMaxMs), busy);
  const changing = `the DOM kept changing for ${formatDuration(o.domMaxMs)}`;
  const stable = () =>
    afterRedirects(page, o.loadTimeoutMs, () =>
      measure(page, domStable, { stableMs: o.stableMs, maxMs: o.domMaxMs }),
    );
  await rung(steps, 'readiness.dom-stable', stable, changing);
  await session.endInitialLoad();
  beforeScroll?.();
  const growing = `the page kept growing after ${o.maxScreens} screens`;
  await rung(steps, 'readiness.lazy-content', () => scrollThrough(session, o), growing);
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

/** Script redirects a page may make before its initial load ends; past them, the error stands. */
export const MAX_SCRIPT_REDIRECTS = 2;

const NAVIGATED = /Execution context was destroyed|navigation/i;

/**
 * Runs a wait inside the page, and again on the new document when a script
 * redirects the page while it runs, as a locale or consent redirect does.
 * The navigation guard only blocks navigations once the initial load ends.
 */
async function afterRedirects<T>(page: Page, loadTimeoutMs: number, settle: () => Promise<T>): Promise<T> {
  for (let redirects = 0; ; redirects++) {
    try {
      return await settle();
    } catch (error) {
      if (redirects >= MAX_SCRIPT_REDIRECTS || !(error instanceof Error) || !NAVIGATED.test(error.message)) {
        throw error;
      }
      await loaded(page, loadTimeoutMs);
    }
  }
}

/** Whether the DOM goes `stableMs` without a mutation before `maxMs` pass. Runs in the page. */
function* domStable({ stableMs, maxMs }: { stableMs: number; maxMs: number }): Steps<boolean> {
  const started = performance.now();
  let changed = started;
  const observer = new MutationObserver(() => {
    changed = performance.now();
  });
  observer.observe(document, { subtree: true, childList: true, attributes: true, characterData: true });
  for (;;) {
    const now = performance.now();
    const quietIn = changed + stableMs - now;
    const lateIn = started + maxMs - now;
    if (quietIn <= 0 || lateIn <= 0) {
      observer.disconnect();
      return quietIn <= 0;
    }
    yield Math.min(quietIn, lateIn);
  }
}

/**
 * Scrolls one screen at a time to the bottom, so lazy media and content load,
 * then back to the top and waits for the requests that started. True when the
 * bottom was reached within the screen limit. Scrolling is instant even when
 * the page asks for smooth scrolling, which would leave each pause short of a
 * full screen and the page away from the top afterwards.
 */
async function scrollThrough(session: BrowserSession, o: ReadinessOptions): Promise<boolean> {
  const { page } = session;
  const reachedBottom = await measure(page, scrollDown, {
    maxScreens: o.maxScreens,
    pauseMs: o.scrollPauseMs,
  });
  await measure(page, () => {
    window.scrollTo({ top: 0, behavior: 'instant' });
  });
  await session.quiet(o.quietMs, o.networkMaxMs);
  return reachedBottom;
}

/** Scrolls to the bottom, a screen at a time; whether it got there. Runs in the page. */
function* scrollDown({ maxScreens, pauseMs }: { maxScreens: number; pauseMs: number }): Steps<boolean> {
  const atBottom = () => window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
  for (let screen = 0; screen < maxScreens && !atBottom(); screen++) {
    window.scrollBy({ top: window.innerHeight, behavior: 'instant' });
    yield pauseMs;
  }
  return atBottom();
}
