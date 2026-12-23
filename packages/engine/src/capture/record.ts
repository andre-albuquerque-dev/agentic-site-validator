/**
 * Records one load of the page as a capture (ADR-0018). Start recording before
 * the navigation, so the request log and the console cover the whole load;
 * finish after readiness, which reads the rest from the settled page. Mark the
 * tool's own phases as they begin, and make the consent choice through the
 * recording, so the capture tells what each phase caused and which cookies
 * were there before any choice.
 */
import type { BrowserContext, Page, Request, Response } from 'playwright';
import { handleConsent, type ConsentOutcome } from '../browser/consent.ts';
import { measure } from '../browser/natives.ts';
import { DESKTOP, SHOWCASE, type DeviceId } from '../browser/devices.ts';
import { firstScreen, maskedScreenshot } from '../browser/screenshot.ts';
import type { BrowserSession } from '../browser/session.ts';
import { iso, systemClock } from '../core/clock.ts';
import { errorMessage } from '../core/errors.ts';
import { obstacleOf } from '../profile/classify.ts';
import { readSignals, type PageSignals } from '../profile/signals.ts';
import {
  CAPTURE_LIMITS,
  DELIVERY_HEADERS,
  type Capture,
  type CapturedCookie,
  type CapturedRequest,
} from '../schemas/capture.ts';
import { readScripts, readTiming, serializeDom } from './in-page.ts';
import { measureDesign } from './design.ts';
import { measureLayout } from './layout.ts';
import { failuresOf, measureVisual } from './visual.ts';
import { measureAxe } from './axe.ts';
import { measureTestability, type TestabilityReading } from './testability.ts';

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
  /** What the interactions opened (capture/opened.ts), with the caps its reading reached. */
  opened?: { opened?: Capture['opened']; capsReached: string[] };
  /** The hosts the egress proxy refused so far (BrowserPool.refusals), to say why a request to one failed. */
  refusals?: readonly { host: string; reason: string }[];
  /** Whether to take images of the page, for the designer's review (ADR-0043). */
  pictures?: boolean | undefined;
}

/** Where a recording stands: the console, page errors and requests recorded so far. */
export type RecordingMark = Omit<NonNullable<Capture['interactions']>, 'actions'>;

/** A phase of the tool's own that the capture marks: the scroll through the page or the typing in search. */
export type Phase = 'scroll' | 'search';

export interface PageRecorder {
  /** Where the recording stands now, to tell what happens next from what came before. */
  mark(): RecordingMark;
  /** Marks where the request log stands as one of the tool's phases begins. */
  markPhase(phase: Phase): void;
  /**
   * Reads the cookies set so far, marks the request log, then handles the
   * consent banner (browser/consent.ts): the privacy signals of the capture.
   */
  chooseConsent(): Promise<ConsentOutcome>;
  finish(session: BrowserSession, args: FinishArgs): Promise<Capture>;
}

/** The captures the visual agent reads: A, which doubles as the desktop's, and one per device. */
const VISUAL_CAPTURE = /^(A|device:.+)$/;
/** The page load and its reload: the dom agent reads A and confirms on B. */
const DOM_CAPTURE = /^(A|B)$/;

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
  readonly #marks: NonNullable<Capture['marks']> = {};
  #consent: { outcome: ConsentOutcome; cookiesBefore: CapturedCookie[] } | undefined;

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

  markPhase(phase: Phase): void {
    this.#marks[phase] ??= this.#requests.length;
  }

  async chooseConsent(): Promise<ConsentOutcome> {
    const cookiesBefore = await readCookies(this.#page.context(), this.#caps);
    this.#marks.choice = this.#requests.length;
    const outcome = await handleConsent(this.#page);
    this.#consent = { outcome, cookiesBefore };
    return outcome;
  }

  async finish(
    session: BrowserSession,
    { id, url, response, signals, interactions, opened, refusals = [], pictures }: FinishArgs,
  ): Promise<Capture> {
    const page = this.#page;
    const openedFacts = this.#opened(opened);
    // The page's requests so far. An image of the whole page resizes the
    // viewport, and Chromium then asks again for images it could not load or
    // may not store: the tool's requests, not the page's.
    const requested = [...this.#requests];
    const headers = await mainHeaders(response);
    const status = response?.status();
    const redirects = await redirectHops(response, this.#caps);
    const blocked = obstacleOf({
      status,
      redirects: redirects.map((hop) => hop.url),
      signals: signals ?? (await readSignals(page)),
    });
    const secureContext = await measure(page, () => isSecureContext).catch(() => undefined);
    const refused = new Map(refusals.map((r) => [r.host, r.reason]));
    const described = await Promise.all(requested.map((request) => describeRequest(request, refused)));
    // On touch devices the layout scrolls through the page to measure sticky
    // coverage, and the visual facts scroll it to test controls for cover;
    // both return to the top before any image is taken.
    const [layout, visual, design, dom, tested, screenshot] = [
      await this.#layout(session.device.hasTouch),
      VISUAL_CAPTURE.test(id) ? await this.#visual(described) : undefined,
      await this.#design(id, session.device.id, pictures),
      await this.#dom(),
      await this.#testability(id, response),
      await this.#wholePage(id, session.device.id, pictures),
    ];
    const scripts = await measure(page, readScripts, CAPTURE_LIMITS.scripts).catch(() => null);
    if (scripts && scripts.total > CAPTURE_LIMITS.scripts) this.#caps.add('scripts');
    return {
      id,
      device: session.device.id,
      url,
      finalUrl: page.url(),
      ...optional({ status, retryAfter: headers['retry-after'], blocked }),
      headers,
      redirects,
      ...optional({ secureContext }),
      takenAt: iso(this.#startedAt),
      durationMs: systemClock.now() - this.#startedAt,
      requests: await withApiFacts(requested, described, this.#caps),
      console: this.#console,
      pageErrors: this.#pageErrors,
      dom,
      layout,
      ...optional({ visual }),
      ...design,
      ...tested,
      timing: await measure(page, readTiming).catch(() => ({})),
      ...(Object.keys(this.#marks).length > 0 ? { marks: { ...this.#marks } } : {}),
      // Read last, so trackers that ignore a rejection have had the whole capture to set their cookies.
      ...optional({ privacy: await this.#privacy(), scripts: scripts?.scripts }),
      capsReached: [...this.#caps],
      ...optional({ screenshot, interactions }),
      ...openedFacts,
    };
  }

  async #privacy(): Promise<Capture['privacy']> {
    if (!this.#consent) return undefined;
    const { outcome, cookiesBefore } = this.#consent;
    const rejected = outcome.action === 'rejected';
    return {
      cookiesBefore,
      consent: consentFacts(outcome),
      ...(rejected ? { cookiesAfter: await readCookies(this.#page.context(), this.#caps) } : {}),
    };
  }

  async #layout(sweep: boolean): Promise<Capture['layout']> {
    const { layout, capsReached } = await measureLayout(this.#page, { sweep });
    for (const cap of capsReached) this.#caps.add(cap);
    return layout;
  }

  async #visual(requests: readonly CapturedRequest[]): Promise<Capture['visual']> {
    try {
      const { visual, capsReached } = await measureVisual(this.#page, failuresOf(requests));
      for (const cap of capsReached) this.#caps.add(cap);
      return visual;
    } catch (error) {
      this.#caps.add(`visual: ${errorMessage(error).split('\n')[0] ?? ''}`);
      return undefined;
    }
  }

  /** What the design is judged by, and the first screen when a designer will look at it (ADR-0043). */
  async #design(
    id: string,
    device: DeviceId,
    pictures = false,
  ): Promise<Pick<Capture, 'design' | 'firstScreen'>> {
    if (!VISUAL_CAPTURE.test(id) || !SHOWCASE.includes(device)) return {};
    try {
      const design = await measureDesign(this.#page);
      return pictures ? { design, firstScreen: await firstScreen(this.#page) } : { design };
    } catch (error) {
      this.#caps.add(`design: ${errorMessage(error).split('\n')[0] ?? ''}`);
      return {};
    }
  }

  /** The whole page on the computer, only when a designer will look at it: taken last, since it resizes the viewport. */
  async #wholePage(id: string, device: DeviceId, pictures = false): Promise<Capture['screenshot']> {
    if (!pictures || !VISUAL_CAPTURE.test(id) || device !== DESKTOP.id) return undefined;
    return screenshotOf(this.#page, this.#caps);
  }

  /** What the interactions opened, keeping the caps its reading reached. */
  #opened(read: FinishArgs['opened']): Pick<Capture, 'opened'> {
    if (!read) return {};
    for (const cap of read.capsReached) this.#caps.add(cap);
    return read.opened ? { opened: read.opened } : {};
  }

  /** The dom agent's facts, on captures A and B only. */
  async #testability(
    id: string,
    response: Response | null,
  ): Promise<Partial<Omit<TestabilityReading, 'capsReached'>> & Pick<Capture, 'axe'>> {
    if (!DOM_CAPTURE.test(id)) return {};
    try {
      const { capsReached, ...reading } = await measureTestability(this.#page, response);
      for (const cap of capsReached) this.#caps.add(cap);
      return { ...reading, ...(await this.#axe()) };
    } catch (error) {
      this.#caps.add(`testability: ${errorMessage(error).split('\n')[0] ?? ''}`);
      return {};
    }
  }

  /** axe-core's results; a failure is a cap, never a lost capture. */
  async #axe(): Promise<Pick<Capture, 'axe'>> {
    try {
      const { axe, capsReached } = await measureAxe(this.#page);
      for (const cap of capsReached) this.#caps.add(cap);
      return axe ? { axe } : {};
    } catch (error) {
      this.#caps.add(`axe: ${errorMessage(error).split('\n')[0] ?? ''}`);
      return {};
    }
  }

  async #dom(): Promise<Capture['dom']> {
    const { html, capped } = await measure(this.#page, serializeDom, CAPTURE_LIMITS.html);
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

async function describeRequest(
  request: Request,
  refused: ReadonlyMap<string, string>,
): Promise<CapturedRequest> {
  const failed = request.failure()?.errorText;
  const refusal = failed === undefined ? undefined : refused.get(hostOf(request.url()));
  const facts = failed === undefined ? await responseFacts(request) : { failure: clip(failed) };
  // Read after the response's facts, which wait for it to end: a slow call may still be running at readiness.
  const { responseEnd } = request.timing();
  return {
    method: request.method(),
    url: request.url(),
    resourceType: request.resourceType(),
    ...facts,
    ...(refusal === undefined ? {} : { refusal: clip(refusal) }),
    ...(responseEnd >= 0 ? { durationMs: responseEnd } : {}),
  };
}

/** What a request that did not fail received: its status, size and delivery headers, once they arrive. */
async function responseFacts(request: Request): Promise<Partial<CapturedRequest>> {
  const response = await within(request.response(), null);
  if (!response) return {};
  const sizes = await within(request.sizes(), undefined);
  return {
    status: response.status(),
    // The browser reports -1 when it does not know the size.
    ...(sizes && sizes.responseBodySize >= 0 ? { bodyBytes: sizes.responseBodySize } : {}),
    ...optional({ headers: deliveryHeaders(response.headers()) }),
  };
}

/** The response's DELIVERY_HEADERS; `headers()` leaves cookies out and costs no round trip to the browser. */
function deliveryHeaders(all: Record<string, string>): Record<string, string> | undefined {
  const kept = DELIVERY_HEADERS.flatMap((name) => {
    const value = all[name];
    return value === undefined ? [] : [[name, clip(value)] as const];
  });
  return kept.length > 0 ? Object.fromEntries(kept) : undefined;
}

function hostOf(url: string): string {
  try {
    return new URL(url).hostname;
  } catch {
    return '';
  }
}

async function mainHeaders(response: Response | null): Promise<Record<string, string>> {
  const all = (await response?.allHeaders().catch(() => undefined)) ?? {};
  return Object.fromEntries(Object.entries(all).filter(([name]) => !PRIVATE_HEADERS.has(name.toLowerCase())));
}

/** The redirects before the main document, oldest first, with each one's status. */
async function redirectHops(response: Response | null, caps: Set<string>): Promise<Capture['redirects']> {
  const hops: Capture['redirects'] = [];
  for (let request = response?.request().redirectedFrom(); request; request = request.redirectedFrom()) {
    const redirect = await within(request.response(), null);
    // Chromium marks the redirects it makes itself, such as an HSTS upgrade, with this header.
    const headers = redirect ? await within(redirect.allHeaders(), {}) : {};
    hops.unshift({
      url: request.url(),
      ...(redirect ? { status: redirect.status() } : {}),
      ...('non-authoritative-reason' in headers ? { internal: true as const } : {}),
    });
  }
  if (hops.length > CAPTURE_LIMITS.redirects) caps.add('redirects');
  return hops.slice(-CAPTURE_LIMITS.redirects);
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

/** The context's cookies by name and flags; their values are never read into the capture. */
async function readCookies(context: BrowserContext, caps: Set<string>): Promise<CapturedCookie[]> {
  const all = await context.cookies().catch(() => []);
  if (all.length > CAPTURE_LIMITS.cookies) caps.add('cookies');
  const now = systemClock.now();
  return all.slice(0, CAPTURE_LIMITS.cookies).map((cookie) => ({
    name: clip(cookie.name),
    domain: cookie.domain,
    secure: cookie.secure,
    httpOnly: cookie.httpOnly,
    sameSite: cookie.sameSite,
    // Playwright gives -1 for a session cookie, otherwise seconds since the epoch.
    ...(cookie.expires > 0
      ? { expiresInDays: Math.round((cookie.expires * 1_000 - now) / 8_640_000) / 10 }
      : {}),
  }));
}

function consentFacts(outcome: ConsentOutcome): NonNullable<Capture['privacy']>['consent'] {
  if (outcome.action === 'none') return { action: 'none', offered: [] };
  const offered = outcome.offered.slice(0, CAPTURE_LIMITS.consentControls).map(clip);
  return outcome.action === 'rejected'
    ? { action: 'rejected', banner: outcome.banner, control: clip(outcome.control), offered }
    : { action: 'hidden', banner: outcome.banner, reason: clip(outcome.reason), offered };
}

/** API calls whose body is read, at most, and how many at once: bounded memory and time. */
const API_BODIES = 40;
const API_BODIES_AT_ONCE = 8;

/**
 * Adds what the bodies of the page's `fetch` and XHR calls showed: JSON that
 * does not parse, GraphQL errors behind a success status, and the start of a
 * failed call's body. Bodies are read in small batches and never kept.
 */
async function withApiFacts(
  requests: readonly Request[],
  described: CapturedRequest[],
  caps: Set<string>,
): Promise<CapturedRequest[]> {
  const calls = requests.flatMap((request, i) => {
    const facts = described[i];
    return facts && isApiCall(facts) ? [{ i, request, facts }] : [];
  });
  if (calls.length > API_BODIES) caps.add('api-bodies');
  const read = calls.slice(0, API_BODIES);
  for (let from = 0; from < read.length; from += API_BODIES_AT_ONCE) {
    await Promise.all(
      read.slice(from, from + API_BODIES_AT_ONCE).map(async ({ i, request, facts }) => {
        const api = await apiFacts(request, facts);
        if (api) described[i] = { ...facts, api };
      }),
    );
  }
  return described;
}

const isApiCall = (facts: CapturedRequest) =>
  (facts.resourceType === 'fetch' || facts.resourceType === 'xhr') && facts.status !== undefined;

const JSON_TYPE = /[/+]json\b/i;
const TEXT_TYPE = /^text\/|[/+](json|xml)\b/i;

async function apiFacts(request: Request, facts: CapturedRequest): Promise<CapturedRequest['api']> {
  const graphql = graphqlOf(request);
  const status = facts.status ?? 0;
  const json = JSON_TYPE.test(facts.headers?.['content-type'] ?? '');
  const body = worthReading(facts, graphql !== undefined) ? await bodyOf(request) : undefined;
  const api = {
    ...(graphql ? { graphql } : {}),
    ...(body === undefined ? {} : bodyFacts(body, { status, json, graphql: graphql !== undefined })),
  };
  return Object.keys(api).length > 0 ? api : undefined;
}

/** JSON and GraphQL bodies, and text bodies of failed calls, when small enough to read. */
function worthReading(facts: CapturedRequest, graphql: boolean): boolean {
  const type = facts.headers?.['content-type'] ?? '';
  const failed = (facts.status ?? 0) >= 400;
  const readable = graphql || JSON_TYPE.test(type) || (failed && TEXT_TYPE.test(type));
  return readable && (facts.bodyBytes ?? 0) <= CAPTURE_LIMITS.apiBodyBytes;
}

/** What a body shows: JSON that does not parse, GraphQL errors, and its start when the call failed. */
function bodyFacts(
  body: string,
  { status, json, graphql }: { status: number; json: boolean; graphql: boolean },
): Omit<NonNullable<CapturedRequest['api']>, 'graphql'> {
  const parsed = json || graphql ? parseJson(body) : undefined;
  const facts = {
    ...(json && parsed === INVALID ? { invalidJson: true as const } : {}),
    ...(graphql && graphqlErrors(parsed) > 0 ? { graphqlErrors: graphqlErrors(parsed) } : {}),
  };
  const failed = status >= 400 || Object.keys(facts).length > 0;
  return failed && body !== '' ? { ...facts, snippet: body.slice(0, CAPTURE_LIMITS.apiSnippet) } : facts;
}

async function bodyOf(request: Request): Promise<string | undefined> {
  const response = await within(request.response(), null);
  const body = response ? await within(response.body(), null) : null;
  if (!body || body.length > CAPTURE_LIMITS.apiBodyBytes) return undefined;
  return body.toString('utf8');
}

const INVALID = Symbol('invalid JSON');

/**
 * The guards a server puts before JSON so a page of another site cannot run it
 * as a script (cross-site script inclusion): Google's and Angular's `)]}'`,
 * and `while(1);` or `for(;;);`. The page's own code strips them before
 * parsing, so the body after them is what has to be valid.
 */
const XSSI_GUARD = /^\s*(?:\)\]\}',?|while\s*\(1\);|for\s*\(;;\);)/;

/** The parsed body; an empty body, as a 204 has, is not invalid JSON. */
export function parseJson(body: string): unknown {
  if (body.trim() === '') return undefined;
  try {
    return JSON.parse(body.replace(XSSI_GUARD, '')) as unknown;
  } catch {
    return INVALID;
  }
}

function graphqlErrors(parsed: unknown): number {
  if (typeof parsed !== 'object' || parsed === null || !('errors' in parsed)) return 0;
  return Array.isArray(parsed.errors) ? parsed.errors.length : 0;
}

/** A request body's top-level JSON fields; none when it is not a small JSON object. */
function jsonFields(body: string | null): { query?: unknown; operationName?: unknown } {
  if (!body || body.length > GRAPHQL_BODY_CHARS) return {};
  try {
    const parsed = JSON.parse(body) as unknown;
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
}

/** Request bodies larger than this are not inspected for a GraphQL query. */
const GRAPHQL_BODY_CHARS = 64 * 1024;

/**
 * A GraphQL call (GraphQL over HTTP): a `query` in the JSON body or the URL,
 * or a `/graphql` path. Only the operation's name is kept, never variables.
 */
export function graphqlOf(request: Pick<Request, 'url' | 'postData'>): { operation?: string } | undefined {
  const url = new URL(request.url());
  const fields = jsonFields(request.postData());
  const query = fields.query ?? url.searchParams.get('query');
  if (typeof query !== 'string' && !/\/graphql\b/i.test(url.pathname)) return undefined;
  const operation = fields.operationName ?? url.searchParams.get('operationName');
  return typeof operation === 'string' && operation !== '' ? { operation: clip(operation) } : {};
}
