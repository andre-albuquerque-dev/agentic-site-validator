/**
 * Records one load of the page as a capture (ADR-0018). Start recording before
 * the navigation, so the request log and the console cover the whole load;
 * finish after readiness, which reads the rest from the settled page.
 */
import type { Page, Request, Response } from 'playwright';
import { maskedScreenshot } from '../browser/screenshot.ts';
import type { BrowserSession } from '../browser/session.ts';
import { iso, systemClock } from '../core/clock.ts';
import { errorMessage } from '../core/errors.ts';
import { obstacleOf } from '../profile/classify.ts';
import { readSignals, type PageSignals } from '../profile/signals.ts';
import { CAPTURE_LIMITS, type Capture, type CapturedRequest } from '../schemas/capture.ts';
import { readLayout, readTiming, serializeDom } from './in-page.ts';

export interface FinishArgs {
  id: Capture['id'];
  /** The URL the load asked for. */
  url: string;
  /** The main document's response; null when the navigation produced none. */
  response: Response | null;
  /** The page's signals, when reconnaissance already read them. */
  signals?: PageSignals;
  /** The safe actions taken after the page settled, with where the recording stood before them. */
  interactions?: Capture['interactions'];
}

/** Where a recording stands: the console, page errors and requests recorded so far. */
export type RecordingMark = Omit<NonNullable<Capture['interactions']>, 'actions'>;

export interface PageRecorder {
  /** Where the recording stands now, to tell what happens next from what came before. */
  mark(): RecordingMark;
  finish(session: BrowserSession, args: FinishArgs): Promise<Capture>;
}

/** Headers a capture never keeps: they carry session state. */
const PRIVATE_HEADERS = new Set(['cookie', 'set-cookie', 'authorization', 'proxy-authorization']);

const clip = (text: string) => text.slice(0, CAPTURE_LIMITS.text);

/** Starts recording the page's requests, console and errors; call before navigating. */
export function recordPage(page: Page): PageRecorder {
  return new PageRecording(page);
}

class PageRecording implements PageRecorder {
  readonly #page: Page;
  readonly #startedAt = systemClock.now();
  readonly #caps = new Set<string>();
  readonly #requests: Request[] = [];
  readonly #console: Capture['console'] = [];
  readonly #pageErrors: Capture['pageErrors'] = [];

  constructor(page: Page) {
    this.#page = page;
    // Every request from its start: Chromium never finishes one whose body the page does not read.
    page.on('request', (request) => {
      this.#keep(this.#requests, CAPTURE_LIMITS.requests, 'requests', request);
    });
    page.on('console', (message) => {
      const level = message.type();
      if (level !== 'error' && level !== 'warning') return;
      const { url } = message.location();
      const entry = { level, text: clip(message.text()), ...(url ? { source: url } : {}) };
      this.#keep(this.#console, CAPTURE_LIMITS.console, 'console', entry);
    });
    page.on('pageerror', (error) => {
      const source = scriptOf(error.stack);
      this.#keep(this.#pageErrors, CAPTURE_LIMITS.pageErrors, 'page-errors', {
        message: clip(error.message),
        ...(source ? { source } : {}),
      });
    });
  }

  mark(): RecordingMark {
    return {
      consoleFrom: this.#console.length,
      pageErrorsFrom: this.#pageErrors.length,
      requestsFrom: this.#requests.length,
    };
  }

  async finish(
    session: BrowserSession,
    { id, url, response, signals, interactions }: FinishArgs,
  ): Promise<Capture> {
    const page = this.#page;
    const headers = await mainHeaders(response);
    const status = response?.status();
    const blocked = obstacleOf({
      status,
      redirects: redirectsOf(response),
      signals: signals ?? (await readSignals(page)),
    });
    const [layout, dom, screenshot] = [
      await this.#layout(),
      await this.#dom(),
      await screenshotOf(page, this.#caps),
    ];
    return {
      id,
      device: session.device.id,
      url,
      finalUrl: page.url(),
      ...optional({ status, retryAfter: headers['retry-after'], blocked }),
      headers,
      takenAt: iso(this.#startedAt),
      durationMs: systemClock.now() - this.#startedAt,
      requests: await Promise.all(this.#requests.map(describeRequest)),
      console: this.#console,
      pageErrors: this.#pageErrors,
      dom,
      layout,
      timing: await page.evaluate(readTiming).catch(() => ({})),
      capsReached: [...this.#caps],
      ...optional({ screenshot, interactions }),
    };
  }

  async #layout(): Promise<Capture['layout']> {
    const limits = {
      images: CAPTURE_LIMITS.images,
      interactive: CAPTURE_LIMITS.interactive,
      text: CAPTURE_LIMITS.text,
    };
    const { imagesTotal, interactiveTotal, ...layout } = await this.#page.evaluate(readLayout, limits);
    if (imagesTotal > limits.images) this.#caps.add('images');
    if (interactiveTotal > limits.interactive) this.#caps.add('interactive');
    return layout;
  }

  async #dom(): Promise<Capture['dom']> {
    const { html, capped } = await this.#page.evaluate(serializeDom, CAPTURE_LIMITS.html);
    if (capped) this.#caps.add('html');
    const aria = await this.#page
      .locator('body')
      .ariaSnapshot({ timeout: 5_000 })
      .catch(() => '');
    if (aria.length > CAPTURE_LIMITS.aria) this.#caps.add('aria');
    return { html, aria: aria.slice(0, CAPTURE_LIMITS.aria) };
  }

  #keep<T>(list: T[], limit: number, cap: string, item: T): void {
    if (list.length < limit) list.push(item);
    else this.#caps.add(cap);
  }
}

/**
 * The script an exception was thrown from: the first http(s) URL in its stack,
 * as Chromium (`at f (url:1:2)`) and WebKit (`f@url:1:2`) write it.
 */
export function scriptOf(stack: string | undefined): string | undefined {
  return /(https?:\/\/[^\s()]+?):\d+:\d+/.exec(stack ?? '')?.[1];
}

/** The entries whose value is defined, for optional properties. */
function optional<T extends Record<string, unknown>>(
  values: T,
): Partial<{ [K in keyof T]: Exclude<T[K], undefined> }> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) as Partial<{
    [K in keyof T]: Exclude<T[K], undefined>;
  }>;
}

/** How long a capture waits for a request's response or sizes before recording it without them. */
const SETTLE_MS = 1_000;

/** The promise's value, or `fallback` when it fails or takes longer than SETTLE_MS. */
async function within<T>(promise: Promise<T>, fallback: T): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const late = new Promise<T>((resolve) => {
    timer = setTimeout(() => {
      resolve(fallback);
    }, SETTLE_MS);
  });
  try {
    return await Promise.race([promise.catch(() => fallback), late]);
  } finally {
    clearTimeout(timer);
  }
}

async function describeRequest(request: Request): Promise<CapturedRequest> {
  const failed = request.failure()?.errorText;
  const response = failed === undefined ? await within(request.response(), null) : null;
  const { responseEnd } = request.timing();
  const sizes = response ? await within(request.sizes(), undefined) : undefined;
  return {
    method: request.method(),
    url: request.url(),
    resourceType: request.resourceType(),
    ...(response ? { status: response.status() } : {}),
    ...(failed === undefined ? {} : { failure: clip(failed) }),
    ...(responseEnd >= 0 ? { durationMs: responseEnd } : {}),
    // The browser reports -1 when it does not know the size.
    ...(sizes && sizes.responseBodySize >= 0 ? { bodyBytes: sizes.responseBodySize } : {}),
  };
}

async function mainHeaders(response: Response | null): Promise<Record<string, string>> {
  const all = (await response?.allHeaders().catch(() => undefined)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([name]) => !PRIVATE_HEADERS.has(name.toLowerCase())));
}

function redirectsOf(response: Response | null): string[] {
  const chain: string[] = [];
  for (let request = response?.request().redirectedFrom(); request; request = request.redirectedFrom()) {
    chain.unshift(request.url());
  }
  return chain;
}

async function screenshotOf(page: Page, caps: Set<string>): Promise<Capture['screenshot']> {
  try {
    const { image, capped } = await maskedScreenshot(page, { fullPage: true });
    if (capped) caps.add('screenshot-height');
    if (image.length <= CAPTURE_LIMITS.screenshotBytes) return { png: image, capped };
    caps.add('screenshot');
  } catch (error) {
    caps.add(`screenshot: ${errorMessage(error).split('\n')[0] ?? ''}`);
  }
  return undefined;
}
