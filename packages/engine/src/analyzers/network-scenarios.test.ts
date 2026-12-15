/**
 * Golden tests: the network analyzers of the API, privacy, search, scroll and
 * third-party scenarios, on captures and without a browser (ADR-0018). Real
 * service domains stand in for what the fixture site cannot serve: the Third
 * Party Web dataset names and classifies them.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData, type CapturedCookie, type CapturedRequest } from '../schemas/capture.ts';
import { analyzeApiErrors, analyzeApiLatency, endpointOf } from './network-api.ts';
import {
  analyzeLazyRequests,
  analyzeSearchDebounce,
  analyzeSearchLatency,
  analyzeSearchRequests,
} from './network-interaction.ts';
import { analyzeFailedRequests, analyzeIncompleteRequests } from './network-load.ts';
import {
  analyzeRejectionHonored,
  analyzeRejectOption,
  analyzeTrackingBeforeConsent,
} from './network-privacy.ts';
import { scrollWindow } from './network-shared.ts';
import { analyzeThirdPartyMainThread } from './network-third-party.ts';

const clean = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

const PAGE = 'https://shop.example/clean.html';

const page = (parts: Partial<CaptureData>): CaptureData => ({ ...clean, ...parts });

const get = (url: string, parts: Partial<CapturedRequest> = {}): CapturedRequest => ({
  method: 'GET',
  url,
  resourceType: 'fetch',
  status: 200,
  durationMs: 80,
  ...parts,
});

const documentRequest = get(PAGE, { resourceType: 'document' });

const withRequests = (...requests: CapturedRequest[]) => page({ requests: [documentRequest, ...requests] });

const titles = (analysis: { findings: { title: string; severity: string }[] }) =>
  analysis.findings.map((f) => [f.title, f.severity]);

describe('endpointOf', () => {
  it.each([
    ['https://shop.example/api/products/42?ref=home', 'GET https://shop.example/api/products/:id'],
    [
      'https://shop.example/api/orders/3f2b8c1e-9a4d-4c2e-8f1a-2b3c4d5e6f70/items',
      'GET https://shop.example/api/orders/:id/items',
    ],
    ['https://shop.example/api/carts/9f86d081884c7d659a2feaa0', 'GET https://shop.example/api/carts/:id'],
    ['https://shop.example/api/users/[REDACTED:email]', 'GET https://shop.example/api/users/:id'],
    [
      'https://shop.example/api/product-recommendations',
      'GET https://shop.example/api/product-recommendations',
    ],
    ['https://shop.example', 'GET https://shop.example/'],
  ])('groups %s as %s', (url, endpoint) => {
    expect(endpointOf(get(url))).toBe(endpoint);
  });

  it("names a GraphQL call by its operation, so one endpoint's operations are told apart", () => {
    const call = get('https://shop.example/graphql', {
      method: 'POST',
      api: { graphql: { operation: 'Cart' } },
    });
    expect(endpointOf(call)).toBe('POST https://shop.example/graphql (Cart)');
  });
});

describe('network.api-errors', () => {
  const calls = withRequests(
    get('https://shop.example/api/products/42'),
    get('https://shop.example/api/products/7', { status: 500, api: { snippet: '{"error":"boom"}' } }),
    get('https://shop.example/api/products/9', { status: 500 }),
    get('https://shop.example/graphql', {
      method: 'POST',
      api: { graphql: { operation: 'CartSummary' }, graphqlErrors: 2, snippet: '{"errors":[…]}' },
    }),
    get('https://shop.example/api/recommendations', {
      api: { invalidJson: true, snippet: '<!doctype html>' },
    }),
    get('https://rates.vendor.example/v1/rates', { resourceType: 'xhr', status: 503 }),
    get('https://shop.example/api/me', { status: 401 }),
    get('https://shop.example/assets/missing.png', { resourceType: 'image', status: 404 }),
  );

  it('reports each failing endpoint once: an error status, GraphQL errors behind a 200, JSON that does not parse', () => {
    const analysis = analyzeApiErrors(calls);
    expect(titles(analysis)).toEqual([
      ['API endpoint answers with an error status: GET https://shop.example/api/products/:id', 'major'],
      ['GraphQL operation returns errors: POST https://shop.example/graphql (CartSummary)', 'major'],
      [
        'API endpoint returns JSON that does not parse: GET https://shop.example/api/recommendations',
        'major',
      ],
      ['API endpoint answers with an error status: GET https://rates.vendor.example/v1/rates', 'minor'],
    ]);
    expect(analysis.report).toMatchObject({
      status: 'failed',
      measurements: [
        { name: 'failing endpoints', value: 4, unit: 'count' },
        { name: 'API calls', value: 7, unit: 'count' },
        { name: 'API endpoints', value: 5, unit: 'count' },
        { name: 'failed API calls', value: 5, unit: 'count' },
      ],
    });
    expect(analysis.findings[0]?.description).toContain('2 call(s) answered 500');
    // The start of the body, redacted with the capture, is the evidence a developer needs.
    expect(analysis.findings[0]?.evidence).toContainEqual({
      kind: 'note',
      text: 'The body starts: {"error":"boom"}',
    });
    expect(analysis.findings[0]?.references).toEqual([
      { source: 'RFC 9110', clause: 'section 15', url: 'https://www.rfc-editor.org/rfc/rfc9110#section-15' },
    ]);
  });

  it('does not apply without API calls, and leaves to another check the calls it is given', () => {
    expect(analyzeApiErrors(withRequests()).report).toMatchObject({
      status: 'not-applicable',
      reason: 'the page made no fetch or XHR call that got an answer while it loaded',
    });
    const leftToScroll = analyzeApiErrors(calls, (r) => r.url.includes('/products/'));
    expect(titles(leftToScroll)).not.toContainEqual(
      expect.arrayContaining([expect.stringContaining('products')]),
    );
  });

  it('takes its API statuses from network.no-failed-requests when both run', () => {
    const isApi = (r: CapturedRequest) => r.resourceType === 'fetch' || r.resourceType === 'xhr';
    const { findings } = analyzeFailedRequests(calls, isApi);
    expect(findings.map((f) => f.title)).toEqual([
      'Request failed with 404: GET https://shop.example/assets/missing.png',
    ]);
  });
});

describe('network.api-latency', () => {
  it('flags for review an endpoint whose slowest call takes more than a second, with a stable title', () => {
    const analysis = analyzeApiLatency(
      withRequests(
        get('https://shop.example/api/stock/1', { durationMs: 1_250 }),
        get('https://shop.example/api/stock/2', { durationMs: 300 }),
        get('https://shop.example/api/products', { durationMs: 120 }),
      ),
    );
    expect(analysis.report).toMatchObject({
      status: 'review',
      measurements: [
        { name: 'slowest call', value: 1_250, unit: 'ms' },
        { name: 'median API call', value: 300, unit: 'ms' },
      ],
    });
    expect(titles(analysis)).toEqual([
      ['API endpoint is slow: GET https://shop.example/api/stock/:id', 'minor'],
    ]);
    expect(analysis.findings[0]?.description).toContain('slowest call took 1250 ms (median 775 ms over 2)');
  });

  it('passes within a second, and is inconclusive when the browser reported no timing', () => {
    expect(analyzeApiLatency(withRequests(get('https://shop.example/api/a'))).report.status).toBe('passed');
    expect(
      analyzeApiLatency(withRequests(get('https://shop.example/api/a', { durationMs: undefined }))).report,
    ).toMatchObject({ status: 'inconclusive' });
  });
});

describe('the search checks', () => {
  const SUGGEST = 'https://shop.example/api/suggest';
  const typing = (
    requests: CapturedRequest[],
    actions?: NonNullable<CaptureData['interactions']>['actions'],
  ) =>
    page({
      id: 'I',
      requests: [documentRequest, get('https://shop.example/api/menu'), ...requests],
      marks: { search: 2 },
      interactions: {
        actions: actions ?? [{ action: 'type', outcome: 'done', detail: 'produtos' }],
        consoleFrom: 0,
        pageErrorsFrom: 0,
        requestsFrom: 1,
      },
    });
  const keystrokes = ['p', 'pr', 'pro', 'prod', 'produ', 'produt', 'produto', 'produtos'];
  const everyKeystroke = typing(
    keystrokes.map((q) =>
      get(`${SUGGEST}?q=${q}`, {
        ...(q === 'prod' ? { status: 503 } : {}),
        ...(q === 'produt' ? { durationMs: 1_100 } : {}),
        ...(q === 'pro' ? { status: undefined, failure: 'net::ERR_ABORTED' } : {}),
      }),
    ),
  );

  it('reports a failing suggestions endpoint once, and never a request the page cancelled for a newer one', () => {
    const analysis = analyzeSearchRequests(everyKeystroke);
    expect(titles(analysis)).toEqual([[`Search request fails: GET ${SUGGEST}`, 'major']]);
    expect(analysis.findings[0]?.description).toBe(
      '1 of the 8 requests made while typing "produtos" failed (status 503): the suggestions they feed do not appear.',
    );
    expect(analysis.report).toMatchObject({ status: 'failed', measurements: [{ value: 1 }, { value: 8 }] });
  });

  it('flags a request per keystroke for review, and passes a search that waits for a pause', () => {
    expect(analyzeSearchDebounce(everyKeystroke)).toMatchObject({
      report: {
        status: 'review',
        measurements: [{ name: 'requests per character typed', value: 1 }, {}, {}],
      },
      findings: [{ title: `The search asks the server on almost every keystroke: GET ${SUGGEST}` }],
    });
    const debounced = typing([get(`${SUGGEST}?q=produtos`)]);
    expect(analyzeSearchDebounce(debounced).report).toMatchObject({
      status: 'passed',
      measurements: [
        { value: 0.13 },
        { name: 'search requests', value: 1 },
        { name: 'characters typed', value: 8 },
      ],
    });
    expect(analyzeSearchRequests(debounced).report.status).toBe('passed');
  });

  it('flags suggestions slower than a second for review', () => {
    expect(titles(analyzeSearchLatency(everyKeystroke))).toEqual([
      [`Search suggestions are slow: GET ${SUGGEST}`, 'minor'],
    ]);
    expect(analyzeSearchLatency(everyKeystroke).report.status).toBe('review');
  });

  it('cannot judge a search it did not type into, or whose requests the safety policy blocked', () => {
    const refused = typing(
      [],
      [{ action: 'type', outcome: 'refused', detail: 'produtos', reason: 'a login form' }],
    );
    expect(analyzeSearchRequests(refused).report).toMatchObject({
      status: 'inconclusive',
      reason: 'the executor did not type into the search field: a login form',
    });
    expect(analyzeSearchDebounce(typing([], [])).report.reason).toBe(
      'no field the executor recognizes as search was found on the page',
    );
    const policy = typing([
      get(`${SUGGEST}?q=p`, { status: undefined, failure: 'net::ERR_BLOCKED_BY_CLIENT' }),
    ]);
    expect(analyzeSearchLatency(policy).report.reason).toBe(
      'the safety policy blocked every request the search made (ADR-0011)',
    );
  });

  it('does not apply to a search that asks the server nothing while typing, which the tool never submits', () => {
    expect(analyzeSearchRequests(typing([])).report).toMatchObject({ status: 'not-applicable' });
  });
});

describe('network.lazy-requests', () => {
  const scrolled = page({
    requests: [
      documentRequest,
      get('https://shop.example/assets/hero.png', { resourceType: 'image', status: 404 }),
      // From here, the tool scrolled.
      get('https://shop.example/assets/photo-9.png', { resourceType: 'image', status: 404 }),
      get('https://shop.example/api/stories?page=2', { status: 500 }),
      get('https://shop.example/api/stories?page=3', { api: { invalidJson: true } }),
      get('https://cdn.gone.example/pixel.gif', {
        resourceType: 'image',
        status: undefined,
        failure: 'net::ERR_NAME_NOT_RESOLVED',
      }),
      get('https://shop.example/assets/photo-10.png', { resourceType: 'image' }),
      // From here, the consent choice.
      get('https://shop.example/assets/late.png', { resourceType: 'image', status: 404 }),
    ],
    marks: { scroll: 2, choice: 7 },
  });

  it('reports what failed to arrive while scrolling, minor for another site, and nothing outside the scroll', () => {
    const analysis = analyzeLazyRequests(scrolled);
    expect(titles(analysis)).toEqual([
      [
        'Request made while scrolling fails (status 404): GET https://shop.example/assets/photo-9.png',
        'major',
      ],
      [
        'Request made while scrolling fails (status 500): GET https://shop.example/api/stories?page=2',
        'major',
      ],
      [
        'Request made while scrolling fails (dns lookup failed): GET https://cdn.gone.example/pixel.gif',
        'minor',
      ],
    ]);
    expect(analysis.report).toMatchObject({
      status: 'failed',
      measurements: [{ value: 3 }, { name: 'requests while scrolling', value: 5 }],
    });
  });

  it('takes the scroll requests from the load checks when both run, so each defect is reported once', () => {
    const window = scrollWindow(scrolled);
    const inScroll = (_: CapturedRequest, i: number) =>
      window !== undefined && i >= window.from && i < window.to;
    expect(analyzeFailedRequests(scrolled, inScroll).findings.map((f) => f.title)).toEqual([
      'Request failed with 404: GET https://shop.example/assets/hero.png',
      'Request failed with 404: GET https://shop.example/assets/late.png',
    ]);
    expect(analyzeIncompleteRequests(scrolled, inScroll).report.status).toBe('passed');
  });

  it('is inconclusive when the capture did not scroll', () => {
    expect(analyzeLazyRequests(clean).report).toMatchObject({
      status: 'inconclusive',
      reason: 'the capture did not scroll through the page',
    });
  });
});

describe('the privacy signals', () => {
  const cookie = (name: string, domain: string, parts: Partial<CapturedCookie> = {}): CapturedCookie => ({
    name,
    domain,
    secure: true,
    httpOnly: false,
    sameSite: 'None',
    expiresInDays: 390,
    ...parts,
  });
  const offered = ['Aceitar todos', 'Rejeitar todos'];
  const consented = (parts: Partial<NonNullable<CaptureData['privacy']>>, requests: CapturedRequest[] = []) =>
    page({
      requests: [documentRequest, ...requests],
      marks: { scroll: 1, choice: 3 },
      privacy: {
        cookiesBefore: [],
        consent: { action: 'rejected', banner: 'generic', control: 'Rejeitar todos', offered },
        ...parts,
      },
    });
  const tracked = [
    get('https://www.google-analytics.com/g/collect?v=2', { resourceType: 'ping', status: 204 }),
    get('https://connect.facebook.net/en_US/fbevents.js', { resourceType: 'script' }),
    // After the choice.
    get('https://googleads.g.doubleclick.net/pagead/id', { resourceType: 'image' }),
  ];

  it('passes a banner whose reject control worked, and does not apply without a banner', () => {
    expect(analyzeRejectOption(consented({})).report.status).toBe('passed');
    const none = consented({ consent: { action: 'none', offered: [] } });
    expect(analyzeRejectOption(none).report).toMatchObject({
      status: 'not-applicable',
      reason: 'no consent banner was found on the page',
    });
    expect(analyzeRejectOption(page({})).report).toMatchObject({ status: 'inconclusive' });
  });

  it('flags for review a banner with no reject control, or one whose reject control does not close it', () => {
    const acceptOnly = consented({
      consent: {
        action: 'hidden',
        banner: 'generic',
        reason: 'the banner offers no reject or necessary-only control',
        offered: ['Accept', 'Got it'],
      },
    });
    expect(analyzeRejectOption(acceptOnly)).toMatchObject({
      report: { status: 'review' },
      findings: [
        {
          title: 'The consent banner offers no way to reject cookies on its first level',
          severity: 'minor',
          evidence: [{ kind: 'note', text: 'The banner (generic) offers: Accept, Got it.' }],
        },
      ],
    });
    const stuck = consented({
      consent: {
        action: 'hidden',
        banner: 'OneTrust',
        reason: '"Reject All" did not close the banner',
        offered,
      },
    });
    expect(titles(analyzeRejectOption(stuck))).toEqual([
      ["The consent banner's reject control does not close it", 'minor'],
    ]);
  });

  it('flags third-party cookies and tracking services before any choice, by site and by service', () => {
    const before = consented(
      {
        cookiesBefore: [
          cookie('IDE', '.ads.vendor.example'),
          cookie('_uid', 'ads.vendor.example', { expiresInDays: undefined }),
          cookie('cart', 'shop.example', { sameSite: 'Lax' }),
        ],
      },
      tracked,
    );
    const analysis = analyzeTrackingBeforeConsent(before);
    expect(titles(analysis)).toEqual([
      ['Cookie set by another site before any consent choice: vendor.example', 'minor'],
      ['Analytics service contacted before any consent choice: Google Analytics', 'minor'],
      ['Social media service contacted before any consent choice: Facebook', 'minor'],
    ]);
    expect(analysis.findings[0]?.evidence).toEqual([
      {
        kind: 'note',
        text: 'Cookies, by name and flags (never values): IDE (Secure, SameSite=None, 390 days); _uid (Secure, SameSite=None, session).',
      },
    ]);
    expect(analysis.report).toMatchObject({
      status: 'review',
      measurements: [
        { name: 'tracking signals before the choice', value: 3 },
        { name: 'cookies before the choice', value: 3 },
        { name: 'third-party cookies before the choice', value: 2 },
        { name: 'third-party sites before the choice', value: 2 },
      ],
    });
  });

  it('says when the page shows no banner at all, so the visitor had no choice to make', () => {
    const noBanner = consented({ consent: { action: 'none', offered: [] } }, tracked);
    expect(analyzeTrackingBeforeConsent(noBanner).findings[0]?.description).toContain(
      'The page shows no consent banner',
    );
  });

  it('flags new third-party cookies and tracking services after a rejection as major, and not before one', () => {
    const after = consented(
      {
        cookiesBefore: [cookie('IDE', '.ads.vendor.example')],
        cookiesAfter: [
          cookie('IDE', '.ads.vendor.example'),
          cookie('test_cookie', '.doubleclick.net'),
          cookie('consent', 'shop.example', { secure: false, sameSite: 'Lax' }),
        ],
      },
      tracked,
    );
    expect(titles(analyzeRejectionHonored(after))).toEqual([
      ['Cookie set by another site after the visitor rejected cookies: doubleclick.net', 'major'],
      ['Advertising service contacted after the visitor rejected cookies: Google/Doubleclick Ads', 'major'],
    ]);
    const hidden = consented({
      consent: {
        action: 'hidden',
        banner: 'generic',
        reason: 'the banner offers no reject or necessary-only control',
        offered,
      },
    });
    expect(analyzeRejectionHonored(hidden).report).toMatchObject({ status: 'not-applicable' });
    expect(analyzeRejectionHonored(consented({})).report).toMatchObject({
      status: 'inconclusive',
      reason: 'the capture did not read the cookies after the rejection',
    });
  });
});

describe('network.third-party-main-thread', () => {
  it("flags each third-party service whose script ran 50 ms or more at once, never the page's own", () => {
    const analysis = analyzeThirdPartyMainThread({
      ...withRequests(
        get('https://widget.vendor.example/w.js', { resourceType: 'script', bodyBytes: 40_000 }),
        get('https://www.googletagmanager.com/gtm.js', { resourceType: 'script', bodyBytes: 90_000 }),
      ),
      scripts: [
        { url: 'https://shop.example/assets/app.js', totalMs: 400, longestMs: 300 },
        { url: 'https://widget.vendor.example/w.js', totalMs: 150, longestMs: 120 },
        { url: 'https://www.googletagmanager.com/gtm.js', totalMs: 70, longestMs: 60 },
        { url: 'https://cdn.vendor.example/small.js', totalMs: 30, longestMs: 30 },
      ],
    });
    expect(titles(analysis)).toEqual([
      ['Third-party script holds the main thread for 50 ms or more at once: vendor.example', 'minor'],
      ['Third-party script holds the main thread for 50 ms or more at once: Google Tag Manager', 'minor'],
    ]);
    expect(analysis.report).toMatchObject({
      status: 'review',
      measurements: [
        { name: 'third-party scripts with a long run', value: 2 },
        { name: 'third-party main-thread time', value: 250, unit: 'ms' },
        { name: 'third-party requests', value: 2 },
        { name: 'third-party bytes', value: 130_000, unit: 'bytes' },
        { name: 'third-party services', value: 2 },
      ],
    });
  });

  it('is inconclusive where the browser does not report script time', () => {
    expect(analyzeThirdPartyMainThread(clean).report).toMatchObject({
      status: 'inconclusive',
      reason: 'the browser did not report script time: only Chromium does',
    });
  });
});
