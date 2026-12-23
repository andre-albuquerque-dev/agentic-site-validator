/**
 * One page in its own browser context, with the network and navigation guards
 * (ADR-0009, ADR-0011). The guard phase only moves forward: the initial load,
 * then interactions, with search typing as a bounded window inside them.
 *
 * The guards let everything in the initial load through, so the load runs
 * without request interception, which would cost every request a round trip
 * to the tool (about 6% of a 150-request load, measured) and turn off the
 * browser's HTTP cache. Interception starts when the load ends, before the
 * tool does anything on the page.
 */
import type { BrowserContext, Frame, Page, Request, Route, WebSocketRoute } from 'playwright';
import { systemClock } from '../core/clock.ts';
import { errorMessage } from '../core/errors.ts';
import { decide, type GuardPhase, type RequestFacts } from '../safety/request-guard.ts';
import type { DeviceProfile } from './devices.ts';
import { keepNativesIn } from './natives.ts';

/** A request the safety policy stopped: reported as blocked, never as a failure. */
export interface BlockedRequest {
  method: string;
  url: string;
  rule: string;
  reason: string;
}

/** Blocked requests kept for the report; past this, only the count grows. */
export const MAX_BLOCKED_KEPT = 100;

/** Which document a request would replace, if it is a navigation. */
type Navigation = 'none' | 'subframe' | 'this-page' | 'popup';

function navigationOf(request: Request, page: Page): Navigation {
  if (!request.isNavigationRequest()) return 'none';
  let frame: Frame;
  try {
    frame = request.frame();
  } catch {
    // A popup's first navigation starts before its frame exists, and
    // `frame()` throws (Playwright: request.frame).
    return 'popup';
  }
  if (frame.parentFrame()) return 'subframe';
  return frame.page() === page ? 'this-page' : 'popup';
}

function requestFacts(request: Request, navigation: Navigation): RequestFacts {
  return {
    method: request.method(),
    url: request.url(),
    mainFrameNavigation: navigation === 'this-page' || navigation === 'popup',
    body: request.postData() ?? undefined,
  };
}

/**
 * Stops a navigation and keeps the current document. Aborting the request would
 * replace the page with the browser's error page; a navigation answered with
 * 204 No Content is abandoned instead (HTML Standard, navigation and session
 * history), in Chromium and WebKit alike.
 */
function keepPage(route: Route): Promise<void> {
  return route.fulfill({ status: 204 });
}

export class BrowserSession {
  readonly page: Page;
  readonly device: DeviceProfile;
  #phase: GuardPhase = 'load';
  #guarded: Promise<void> | undefined;
  readonly #blocked: BlockedRequest[] = [];
  #blockedCount = 0;
  #popupsClosed = 0;
  /** When the page last started a request, in any of its frames. */
  #lastRequestAt = systemClock.now();

  private constructor(page: Page, device: DeviceProfile) {
    this.page = page;
    this.device = device;
  }

  static async open(context: BrowserContext, device: DeviceProfile): Promise<BrowserSession> {
    await keepNativesIn(context);
    const session = new BrowserSession(await context.newPage(), device);
    session.page.on('request', () => {
      session.#lastRequestAt = systemClock.now();
    });
    context.on('page', (page) => {
      session.#closePopup(page);
    });
    return session;
  }

  get phase(): GuardPhase {
    return this.#phase;
  }

  /** Requests the guards stopped, in order, up to MAX_BLOCKED_KEPT. */
  get blocked(): readonly BlockedRequest[] {
    return this.#blocked;
  }

  /** Every request the guards stopped, including those past the list's limit. */
  get blockedCount(): number {
    return this.#blockedCount;
  }

  /** Windows the page opened; each is closed at once. */
  get popupsClosed(): number {
    return this.#popupsClosed;
  }

  /**
   * Ends the initial load: from now on only safe requests go out, and the page
   * may not navigate. Resolves once the guards see every request.
   */
  endInitialLoad(): Promise<void> {
    if (this.#phase === 'load') this.#phase = 'interactive';
    return (this.#guarded ??= this.#installGuards());
  }

  async #installGuards(): Promise<void> {
    const context = this.page.context();
    await Promise.all([
      context.route('**/*', (route) => this.#guard(route)),
      context.routeWebSocket(/.*/, (socket) => {
        this.#holdSocket(socket);
      }),
    ]);
  }

  /**
   * A WebSocket opened after the load never reaches its server: `route` does
   * not see sockets, and a message can change data as a POST can (ADR-0039).
   * The page is left with a socket that stays silent. Sockets opened during
   * the load go on, as for any visitor.
   */
  #holdSocket(socket: WebSocketRoute): void {
    this.#block({
      method: 'WEBSOCKET',
      url: socket.url(),
      rule: 'network-guard',
      reason: 'WebSocket connections are not opened after the initial load',
    });
  }

  #block(request: BlockedRequest): void {
    this.#blockedCount++;
    if (this.#blocked.length < MAX_BLOCKED_KEPT) this.#blocked.push(request);
  }

  /**
   * Resolves true once no request has started for `quietMs`, or false at
   * `maxMs`. With `fromNow`, the quiet is counted from this call at the
   * earliest: what the page does next may not have asked for anything yet,
   * like a search that waits for a pause in typing.
   */
  async quiet(quietMs: number, maxMs: number, { fromNow = false } = {}): Promise<boolean> {
    const start = systemClock.now();
    const deadline = start + maxMs;
    for (;;) {
      const now = systemClock.now();
      const idle = now - (fromNow ? Math.max(start, this.#lastRequestAt) : this.#lastRequestAt);
      if (idle >= quietMs) return true;
      if (now >= deadline) return false;
      await systemClock.sleep(Math.min(quietMs - idle, deadline - now));
    }
  }

  /** Runs search typing with the documented search endpoints allowed (ADR-0011), then closes that window. */
  async whileSearching<T>(type: () => Promise<T>): Promise<T> {
    await this.endInitialLoad();
    this.#phase = 'search';
    try {
      return await type();
    } finally {
      this.#phase = 'interactive';
    }
  }

  async #guard(route: Route): Promise<void> {
    try {
      const navigation = navigationOf(route.request(), this.page);
      const facts = requestFacts(route.request(), navigation);
      const decision = decide(this.#phase, facts);
      if (decision.allow) {
        await route.fallback();
        return;
      }
      const { rule, reason } = decision;
      this.#block({ method: facts.method, url: facts.url, rule, reason });
      // A popup is closed anyway; only this page's document must survive.
      await (navigation === 'this-page' ? keepPage(route) : route.abort('blockedbyclient'));
    } catch (error) {
      // The page closed while the request waited: nothing is left to guard.
      if (/closed/i.test(errorMessage(error))) return;
      // Fail closed: a request the guard cannot judge does not go out, and never hangs.
      await route.abort('blockedbyclient').catch(() => undefined);
    }
  }

  #closePopup(page: Page): void {
    if (page === this.page) return;
    this.#popupsClosed++;
    // The context may be closing too; a popup that is already gone needs nothing.
    void page.close().catch(() => undefined);
  }
}
