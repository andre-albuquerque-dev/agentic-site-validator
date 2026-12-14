/**
 * One page in its own browser context, with the network and navigation guards
 * installed before anything loads (ADR-0009, ADR-0011). The guard phase only
 * moves forward: the initial load, then interactions, with search typing as a
 * bounded window inside them.
 */
import type { BrowserContext, Frame, Page, Request, Route } from 'playwright';
import { errorMessage } from '../core/errors.ts';
import { decide, type GuardPhase, type RequestFacts } from '../safety/request-guard.ts';
import type { DeviceProfile } from './devices.ts';

/** A request the safety policy stopped: reported as blocked, never as a failure. */
export interface BlockedRequest {
  method: string;
  url: string;
  rule: string;
  reason: string;
}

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
  readonly #blocked: BlockedRequest[] = [];
  #popupsClosed = 0;

  private constructor(page: Page, device: DeviceProfile) {
    this.page = page;
    this.device = device;
  }

  static async open(context: BrowserContext, device: DeviceProfile): Promise<BrowserSession> {
    const session = new BrowserSession(await context.newPage(), device);
    await context.route('**/*', (route) => session.#guard(route));
    context.on('page', (page) => {
      session.#closePopup(page);
    });
    return session;
  }

  get phase(): GuardPhase {
    return this.#phase;
  }

  /** Requests the guards aborted, in order. */
  get blocked(): readonly BlockedRequest[] {
    return this.#blocked;
  }

  /** Windows the page opened; each is closed at once. */
  get popupsClosed(): number {
    return this.#popupsClosed;
  }

  /** Ends the initial load: from now on only safe requests go out, and the page may not navigate. */
  endInitialLoad(): void {
    if (this.#phase === 'load') this.#phase = 'interactive';
  }

  /** Runs search typing with the documented search endpoints allowed (ADR-0011), then closes that window. */
  async whileSearching<T>(type: () => Promise<T>): Promise<T> {
    this.endInitialLoad();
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
      this.#blocked.push({ method: facts.method, url: facts.url, rule, reason });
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
    void page.close();
  }
}
