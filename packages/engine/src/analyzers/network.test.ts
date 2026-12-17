/**
 * Golden tests: the network analyzers on captures, without a browser
 * (ADR-0018). They also cover what the fixture site cannot serve, since it is
 * plain HTTP on a loopback address: HSTS, mixed content and a page served
 * over HTTP from a public host.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData, type CapturedRequest } from '../schemas/capture.ts';
import { analyzeConsoleErrors } from './console-errors.ts';
import {
  analyzeHttps,
  analyzeRedirects,
  analyzeSecurityHeaders,
  analyzeVersionDisclosure,
  revealsVersion,
} from './network-document.ts';
import {
  analyzeCachePolicy,
  analyzeCompression,
  analyzeFailedRequests,
  analyzeIncompleteRequests,
  analyzeMixedContent,
  analyzeTimeToFirstByte,
  failureOf,
  isContentHashed,
  networkMetrics,
} from './network-load.ts';

const clean = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

const PAGE = 'https://shop.example/clean.html';

/** The stored clean capture, an HTTPS page, with some parts replaced. */
const page = (parts: Partial<CaptureData>): CaptureData => ({ ...clean, ...parts });

const get = (url: string, parts: Partial<CapturedRequest> = {}): CapturedRequest => ({
  method: 'GET',
  url,
  resourceType: 'script',
  status: 200,
  ...parts,
});

const documentRequest = get(PAGE, { resourceType: 'document', headers: { 'content-type': 'text/html' } });

/** Requests after the page's own document. */
const withRequests = (...requests: CapturedRequest[]) => page({ requests: [documentRequest, ...requests] });

const blocked = page({ blocked: { kind: 'bot-challenge', reason: 'a challenge page' } });

const SOUND_HEADERS = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains',
  'content-security-policy': "default-src 'self'; object-src 'none'; frame-ancestors 'none'",
  'x-content-type-options': 'nosniff',
  'referrer-policy': 'no-referrer',
};

describe('network.no-failed-requests', () => {
  it("fails on the page's own 4xx and 5xx, once per request, and counts other sites' apart", () => {
    const { report, findings } = analyzeFailedRequests(
      withRequests(
        get('https://shop.example/assets/missing.png', { resourceType: 'image', status: 404 }),
        get('https://shop.example/assets/missing.png', { resourceType: 'image', status: 404 }),
        get('https://api.shop.example/cart', { resourceType: 'fetch', status: 500 }),
        get('https://cdn.vendor.example/widget.js', { status: 404 }),
      ),
    );
    expect(report).toMatchObject({
      status: 'failed',
      measurements: [
        { name: 'failed first-party requests', value: 3, unit: 'count', device: 'desktop-24', capture: 'A' },
        { name: 'failed third-party requests', value: 1, unit: 'count' },
      ],
      findingIds: ['network.no-failed-requests#1', 'network.no-failed-requests#2'],
    });
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['Request failed with 404: GET https://shop.example/assets/missing.png', 'major'],
      ['Request failed with 500: GET https://api.shop.example/cart', 'major'],
    ]);
    expect(findings[0]?.references).toEqual([
      { source: 'RFC 9110', clause: '15', url: 'https://www.rfc-editor.org/rfc/rfc9110#section-15' },
    ]);
  });

  it('excuses a missing favicon and a 401 from a script call, as network-triage does', () => {
    const { report } = analyzeFailedRequests(
      withRequests(
        get('https://shop.example/favicon.ico', { resourceType: 'image', status: 404 }),
        get('https://shop.example/api/me', { resourceType: 'fetch', status: 401 }),
      ),
    );
    expect(report.status).toBe('passed');
  });

  it('is critical when the page itself fails', () => {
    const failing = page({ requests: [{ ...documentRequest, status: 500 }] });
    const { findings } = analyzeFailedRequests(failing);
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      [`The page itself failed with 500: ${PAGE}`, 'critical'],
    ]);
  });

  it('passes on the clean page, and is inconclusive on a capture that met an obstacle', () => {
    expect(analyzeFailedRequests(clean)).toMatchObject({ report: { status: 'passed' }, findings: [] });
    expect(analyzeFailedRequests(blocked)).toEqual({
      report: {
        checkId: 'network.no-failed-requests',
        status: 'inconclusive',
        reason: 'capture A met an obstacle (bot-challenge: a challenge page)',
        device: 'desktop-24',
      },
      findings: [],
    });
  });
});

describe('network.requests-complete', () => {
  it.each([
    [{ failure: 'net::ERR_EMPTY_RESPONSE', refusal: 'cdn.gone.example could not be resolved' }, 'dns'],
    [
      { failure: 'net::ERR_EMPTY_RESPONSE', refusal: 'intranet.example is not a public website: 10.0.0.5' },
      'policy',
    ],
    [{ failure: 'net::ERR_NAME_NOT_RESOLVED' }, 'dns'],
    [{ failure: 'A server with the specified hostname could not be found.' }, 'dns'],
    [{ failure: 'net::ERR_CERT_DATE_INVALID' }, 'tls'],
    [{ failure: 'net::ERR_CONNECTION_REFUSED' }, 'connection'],
    [{ failure: 'net::ERR_UNSAFE_PORT' }, 'bad-port'],
    [{ failure: 'net::ERR_BLOCKED_BY_CLIENT' }, 'policy'],
    [{ failure: 'net::ERR_ABORTED', refusal: 'cdn.gone.example could not be resolved' }, 'cancelled'],
    [{ failure: 'mixed-content' }, 'mixed-content'],
  ])('classifies %o as %s', (parts, kind) => {
    expect(failureOf(get('https://x.example/a.js', { status: undefined, ...parts }))).toBe(kind);
  });

  it("fails on requests with no answer, minor for another site's, and leaves out policy blocks and cancellations", () => {
    const failed = (url: string, parts: Partial<CapturedRequest>) =>
      get(url, { status: undefined, ...parts });
    const { report, findings } = analyzeIncompleteRequests(
      withRequests(
        failed('https://shop.example/offline.js', { failure: 'net::ERR_CONNECTION_REFUSED' }),
        failed('https://cdn.gone.example/pixel.png', {
          resourceType: 'image',
          failure: 'net::ERR_EMPTY_RESPONSE',
          refusal: 'cdn.gone.example could not be resolved',
        }),
        failed('https://tracker.example/b', { failure: 'net::ERR_BLOCKED_BY_CLIENT' }),
        failed('https://shop.example/superseded', { resourceType: 'fetch', failure: 'net::ERR_ABORTED' }),
      ),
    );
    expect(report).toMatchObject({
      status: 'failed',
      measurements: [
        { name: 'failed connections', value: 2 },
        { name: 'blocked by the safety policy', value: 1 },
        { name: 'cancelled by the page', value: 1 },
      ],
    });
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['Connection failed: GET https://shop.example/offline.js', 'major'],
      ['DNS lookup failed: GET https://cdn.gone.example/pixel.png', 'minor'],
    ]);
    expect(findings[1]?.description).toContain('cdn.gone.example could not be resolved');
  });
});

describe('network.no-mixed-content', () => {
  const blockedScript =
    "Mixed Content: The page at 'https://shop.example/clean.html' was loaded over HTTPS, but requested an insecure script 'http://shop.example/a.js'. This request has been blocked; the content must be served over HTTPS.";
  const upgradedImage =
    "Mixed Content: The page at 'https://shop.example/clean.html' was loaded over HTTPS, but requested an insecure element 'http://shop.example/a.png'. This request was automatically upgraded to HTTPS, For more information see https://blog.chromium.org/2019/10/no-more-mixed-messages-about-https.html";

  it("reports what Chromium blocked as major and what it upgraded as minor, once each (Chromium's own messages)", () => {
    const { report, findings } = analyzeMixedContent(
      page({
        requests: [
          documentRequest,
          get('http://shop.example/a.js', { status: undefined, failure: 'mixed-content' }),
          get('https://shop.example/a.png', { resourceType: 'image' }),
        ],
        console: [
          { level: 'error', text: blockedScript },
          { level: 'warning', text: upgradedImage },
        ],
      }),
    );
    expect(report).toMatchObject({
      status: 'failed',
      measurements: [{ name: 'insecure subresources', value: 2 }],
    });
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['Insecure script blocked on an HTTPS page: http://shop.example/a.js', 'major'],
      ['Insecure element upgraded to HTTPS by the browser: http://shop.example/a.png', 'minor'],
    ]);
  });

  it('reports an HTTP request that loaded, with no message, as loaded insecurely', () => {
    const { findings } = analyzeMixedContent(withRequests(get('http://cdn.example/lib.js')));
    expect(findings.map((f) => f.title)).toEqual([
      'Insecure script loaded on an HTTPS page: http://cdn.example/lib.js',
    ]);
  });

  it('does not apply to an HTTP page, and passes on the clean HTTPS page', () => {
    expect(analyzeMixedContent(page({ finalUrl: 'http://shop.example/' })).report).toMatchObject({
      status: 'not-applicable',
      reason: 'mixed content exists only on an HTTPS page',
    });
    expect(analyzeMixedContent(clean).report.status).toBe('passed');
  });

  it('leaves the messages out of console.no-errors, so one defect is reported once', () => {
    const { report } = analyzeConsoleErrors(page({ console: [{ level: 'error', text: blockedScript }] }));
    expect(report.status).toBe('passed');
  });
});

describe('network.text-compression', () => {
  const text = (url: string, type: string, headers: Record<string, string> = {}, bodyBytes = 2048) =>
    get(url, { bodyBytes, headers: { 'content-type': type, ...headers } });

  it("flags the page's own uncompressed text over 1 KB for review, since the oracle is a heuristic", () => {
    const { report, findings } = analyzeCompression(
      withRequests(
        text('https://shop.example/legacy.js', 'text/javascript'),
        text('https://shop.example/data.json', 'application/ld+json'),
        text('https://shop.example/app.js', 'text/javascript', { 'content-encoding': 'br' }),
        text('https://shop.example/tiny.css', 'text/css', {}, 900),
        text('https://shop.example/photo.png', 'image/png'),
        text('https://cdn.vendor.example/w.js', 'text/javascript'),
      ),
    );
    expect(report).toMatchObject({
      status: 'review',
      measurements: [
        { name: 'uncompressed text responses', value: 2 },
        { name: 'uncompressed text', value: 4096, unit: 'bytes' },
      ],
    });
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['Text sent without compression: https://shop.example/legacy.js', 'minor'],
      ['Text sent without compression: https://shop.example/data.json', 'minor'],
    ]);
  });

  it('reads the size from Content-Length when the browser did not report it', () => {
    const { report } = analyzeCompression(
      withRequests(
        get('https://shop.example/s.css', {
          headers: { 'content-type': 'text/css', 'content-length': '5000' },
        }),
      ),
    );
    expect(report.status).toBe('review');
  });
});

describe('network.cache-policy', () => {
  it.each([
    ['https://shop.example/app.3f9a1c7e.js', true],
    ['https://shop.example/assets/index-B9Ok3Ar4.js?v=1', true],
    ['https://shop.example/bootstrap.min.js', false],
    ['https://shop.example/MainMenu.js', false],
    ['https://shop.example/main.20240115.js', false],
    ['https://shop.example/chunk.abcdefgh.js', false],
    ['https://shop.example/api/reports/0f3a7c2e-1b4d-4e8a-9c6f-2d5b8a1e7f30', false],
    ['https://shop.example/files/0f3a7c2e1b4d', false],
  ])('%s is content-hashed: %s', (url, hashed) => {
    expect(isContentHashed(url)).toBe(hashed);
  });

  const asset = (url: string, cacheControl?: string) =>
    get(url, { headers: cacheControl === undefined ? {} : { 'cache-control': cacheControl } });

  it('flags content-hashed files kept under a day and counts those kept under a year', () => {
    const { report, findings } = analyzeCachePolicy(
      withRequests(
        asset('https://shop.example/vendor.5c7d9e1a.js', 'no-store'),
        asset('https://shop.example/app.3f9a1c7e.js', 'public, max-age=31536000, immutable'),
        asset('https://shop.example/chunk.7b1e9f04.js', 'max-age=604800'),
        asset('https://shop.example/font.9a8b7c6d.woff2'),
        asset('https://shop.example/legacy.js', 'no-store'),
      ),
    );
    expect(report).toMatchObject({
      status: 'review',
      measurements: [
        { name: 'weak cache policies', value: 2 },
        { name: 'content-hashed files', value: 4 },
        { name: 'hashed files kept under a year', value: 1 },
      ],
    });
    expect(findings.map((f) => f.title)).toEqual([
      'Content-hashed file with a short cache policy: https://shop.example/vendor.5c7d9e1a.js',
      'Content-hashed file with a short cache policy: https://shop.example/font.9a8b7c6d.woff2',
    ]);
  });

  it('flags an HTML document browsers keep an hour or more, and accepts one they revalidate', () => {
    const html = (cacheControl: string) =>
      page({ requests: [{ ...documentRequest, headers: { 'cache-control': cacheControl } }] });
    expect(analyzeCachePolicy(html('public, max-age=86400')).findings.map((f) => f.title)).toEqual([
      'The HTML document is kept by browsers for an hour or more',
    ]);
    expect(analyzeCachePolicy(html('no-cache')).report.status).toBe('passed');
    expect(analyzeCachePolicy(html('max-age=300')).report.status).toBe('passed');
  });
});

describe('network.ttfb', () => {
  const at = (ms: number | undefined) => page({ timing: ms === undefined ? {} : { timeToFirstByteMs: ms } });

  it('passes up to 800 ms, and goes to review above it, never failing, since web.dev calls its limits a rough guide', () => {
    expect(analyzeTimeToFirstByte(at(450)).report).toMatchObject({
      status: 'passed',
      measurements: [{ name: 'TTFB', value: 450, unit: 'ms' }],
    });
    for (const ms of [1200, 2500]) {
      const { report, findings } = analyzeTimeToFirstByte(at(ms));
      expect(report.status).toBe('review');
      expect(findings.map((f) => f.title)).toEqual(['The server is slow to start answering the page']);
    }
  });

  it('is inconclusive when the browser reported no timing', () => {
    expect(analyzeTimeToFirstByte(at(undefined)).report.status).toBe('inconclusive');
  });
});

describe('network.https', () => {
  it('passes on HTTPS, and does not apply to a loopback origin, which is a secure context', () => {
    expect(analyzeHttps(clean).report.status).toBe('passed');
    const loopback = page({ finalUrl: 'http://[REDACTED:ip]:5173/', secureContext: true });
    expect(analyzeHttps(loopback).report.status).toBe('not-applicable');
  });

  it('fails on plain HTTP, and is critical when the page asks for a password', () => {
    const http = page({ finalUrl: 'http://shop.example/', secureContext: false });
    expect(analyzeHttps(http).findings.map((f) => [f.title, f.severity])).toEqual([
      ['The page is served over plain HTTP', 'major'],
    ]);
    const login = { ...http, dom: { ...http.dom, html: '<form><input type="password" name="p"></form>' } };
    expect(analyzeHttps(login).findings.map((f) => [f.title, f.severity])).toEqual([
      ['The page asks for a password over plain HTTP', 'critical'],
    ]);
  });
});

describe('network.security-headers', () => {
  const sending = (headers: Record<string, string>, parts: Partial<CaptureData> = {}) =>
    analyzeSecurityHeaders(page({ headers, ...parts }));

  it('fails on an HTTPS page that sends none of the recommended headers, one finding per header', () => {
    const { report, findings } = sending({});
    expect(report.status).toBe('failed');
    expect(findings.map((f) => f.title)).toEqual([
      'Missing security header: Strict-Transport-Security',
      'Missing security header: Content-Security-Policy',
      'Missing security header: X-Content-Type-Options',
      'Missing security header: X-Frame-Options',
      'Missing security header: Referrer-Policy',
    ]);
  });

  it('passes with sound values, where CSP frame-ancestors stands in for X-Frame-Options', () => {
    const { report } = sending(SOUND_HEADERS);
    expect(report).toMatchObject({
      status: 'passed',
      measurements: [
        { name: 'missing or weak headers', value: 0 },
        { name: 'optional headers missing', value: 4 },
      ],
    });
  });

  it('flags weak values: HSTS under a year, inline scripts without a nonce, unsafe-url', () => {
    const { findings } = sending({
      ...SOUND_HEADERS,
      'strict-transport-security': 'max-age=86400',
      'content-security-policy': "script-src 'self' 'unsafe-inline'; frame-ancestors 'none'",
      'referrer-policy': 'unsafe-url',
    });
    expect(findings.map((f) => f.title)).toEqual([
      'Weak security header: Strict-Transport-Security max-age is under one year (86400 s)',
      "Weak security header: Content-Security-Policy allows 'unsafe-inline' scripts without a nonce or hash",
      'Weak security header: Referrer-Policy set to unsafe-url',
    ]);
  });

  it("accepts 'unsafe-inline' next to a nonce, which browsers then ignore, and a CSP in a meta tag", () => {
    const nonce = sending({
      ...SOUND_HEADERS,
      'content-security-policy': "script-src 'nonce-r4nd0m' 'unsafe-inline'; frame-ancestors 'none'",
    });
    expect(nonce.report.status).toBe('passed');
    const withoutCsp = Object.fromEntries(
      Object.entries(SOUND_HEADERS).filter(([name]) => name !== 'content-security-policy'),
    );
    const meta = sending(
      { ...withoutCsp, 'x-frame-options': 'DENY' },
      {
        dom: {
          ...clean.dom,
          html: `<meta http-equiv="Content-Security-Policy" content="default-src 'self'">`,
        },
      },
    );
    expect(meta.report.status).toBe('passed');
  });

  it('does not ask an HTTP page for HSTS', () => {
    const { findings } = sending({}, { finalUrl: 'http://shop.example/' });
    expect(findings.map((f) => f.title)).not.toContain('Missing security header: Strict-Transport-Security');
  });
});

describe('network.no-version-disclosure', () => {
  it.each([
    ['Server', 'Apache/2.4.41 (Ubuntu)', true],
    ['Server', 'Microsoft-IIS/10.0', true],
    ['X-Powered-By', 'PHP/7.4.3', true],
    ['X-Generator', 'Drupal 10 (https://www.drupal.org)', true],
    ['X-Page-Speed', '1.13.35.2-0', true],
    ['X-AspNet-Version', '4.0.30319', true],
    ['Server', 'nginx', false],
    ['Server', 'cloudflare', false],
    ['Server', 'ECS (dcb/7F84)', false],
    ['X-Powered-By', 'Next.js', false],
    ['X-Kong-Upstream-Latency', '12', false],
    ['X-B3-TraceId', '80f198ee56343ba864fe8b2a57d3eff7', false],
  ])('%s: %s reveals a version: %s', (name, value, reveals) => {
    expect(revealsVersion(name, value)).toBe(reveals);
  });

  it('fails on each listed header that names a version, and only counts those that name software alone', () => {
    const { report, findings } = analyzeVersionDisclosure(
      page({
        headers: {
          server: 'Apache/2.4.41 (Ubuntu)',
          'x-powered-by': 'PHP/7.4.3',
          'x-turbo-charged-by': 'LiteSpeed',
        },
      }),
    );
    expect(report).toMatchObject({
      status: 'failed',
      measurements: [
        { name: 'headers revealing a version', value: 2 },
        { name: 'headers naming software', value: 1 },
      ],
    });
    expect(findings.map((f) => f.title)).toEqual([
      'The Server header reveals a software version',
      'The X-Powered-By header reveals a software version',
    ]);
  });
});

describe('network.redirect-chain', () => {
  const via = (...redirects: CaptureData['redirects']) => analyzeRedirects(page({ redirects }));

  it('passes up to two redirects, and does not count the upgrades the browser makes itself', () => {
    expect(via().report.status).toBe('passed');
    const { report } = via(
      { url: 'http://shop.example/clean.html', status: 307, internal: true },
      { url: 'https://shop.example/', status: 301 },
      { url: 'https://www.shop.example/', status: 301 },
    );
    expect(report).toMatchObject({
      status: 'passed',
      measurements: [
        { name: 'redirects', value: 2 },
        { name: 'redirects the browser made itself', value: 1 },
        { name: 'temporary upgrade to HTTPS', value: 0 },
      ],
    });
  });

  it('flags a longer chain and a hop over plain HTTP after HTTPS for review', () => {
    const long = via(
      { url: 'http://a.example/', status: 302 },
      { url: 'https://b.example/', status: 301 },
      { url: 'http://c.example/', status: 301 },
    );
    expect(long.report).toMatchObject({
      status: 'review',
      measurements: [
        expect.objectContaining({ value: 3 }),
        expect.anything(),
        { name: 'temporary upgrade to HTTPS', value: 1, unit: 'count', device: 'desktop-24', capture: 'A' },
      ],
    });
    expect(long.findings.map((f) => f.title)).toEqual([
      'The page is reached through 3 redirects',
      'A redirect passes through plain HTTP after HTTPS',
    ]);
  });
});

describe('networkMetrics', () => {
  it("counts the load's requests, failures, bytes and third-party sites", () => {
    const metrics = networkMetrics(
      withRequests(
        get('https://shop.example/a.js', { bodyBytes: 2000, headers: { 'content-type': 'text/javascript' } }),
        get('https://shop.example/missing.png', { status: 404, bodyBytes: 100 }),
        get('https://cdn.vendor.example/w.js', { status: undefined, failure: 'net::ERR_CONNECTION_RESET' }),
        get('https://static.vendor.example/x.css'),
        get('https://ads.tracker.example/p', { status: undefined, failure: 'net::ERR_BLOCKED_BY_CLIENT' }),
      ),
    );
    expect(metrics).toEqual({
      'network.requests': 6,
      'network.failed-requests': 2,
      'network.transferred-bytes': 2100,
      'network.uncompressed-text-bytes': 2000,
      'network.third-party-sites': 2,
    });
    expect(networkMetrics(undefined)).toEqual({});
  });
});
