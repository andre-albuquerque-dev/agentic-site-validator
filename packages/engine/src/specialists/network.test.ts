/**
 * The network agent with a real browser on the fixture site (ROADMAP, stage 5):
 * it finds every seeded network defect, each in one check, reports nothing on
 * the pages that are delivered well, and confirms a defect only after it
 * happens again on another load.
 *
 * The fixture site is plain HTTP on a loopback address, a secure context: HSTS,
 * mixed content and a page served over HTTP from a public host are covered by
 * the golden tests in analyzers/network.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import type { AgentResult, Budget } from '../schemas/contract.ts';
import { runOnPage } from '../testing/agent-harness.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { networkAgent } from './network.ts';

let site: FixtureSite;
let pool: BrowserPool;

beforeAll(async () => {
  site = await FixtureSite.start();
  pool = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
  await pool.warmUp('chromium');
});
afterAll(async () => {
  await pool.close();
  await site.close();
});

/** The scenarios over the page load and its main document. */
const LOAD = ['network.core', 'network.security-headers', 'network.redirects'];
const loads = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path).length;

const runNetwork = async (
  path: string,
  scenarios: readonly string[] = LOAD,
  budget?: Budget,
): Promise<AgentResult> => {
  const result = await runOnPage({
    pool,
    agent: networkAgent,
    url: site.url(path),
    scenarios,
    ...(budget ? { budget } : {}),
  });
  // An agent that stopped says why, instead of leaving its checks missing.
  expect({ status: result.status, reason: result.reason }).toEqual({ status: result.status });
  return result;
};

const statusOf = (result: AgentResult) => Object.fromEntries(result.checks.map((c) => [c.checkId, c.status]));
const titles = (result: AgentResult) =>
  result.findings.map((f) => `${f.checkId ?? ''}: ${f.severity}: ${f.confidence}: ${f.title}`);

/** The redacted address of the fixture site in a title, such as `http://[REDACTED:ip]:51234`. */
const SITE = String.raw`http://\[REDACTED:ip\]:\d+`;

describe('the network agent', { timeout: 120_000 }, () => {
  it('finds every seeded defect of the page load, each in one check, and confirms each on a second load', async () => {
    const result = await runNetwork('/network-defects.html');

    expect(statusOf(result)).toEqual({
      'network.no-failed-requests': 'failed',
      'network.requests-complete': 'failed',
      'network.no-mixed-content': 'not-applicable',
      'network.text-compression': 'review',
      'network.cache-policy': 'review',
      'network.ttfb': 'passed',
      'network.https': 'not-applicable',
      'network.security-headers': 'failed',
      'network.no-version-disclosure': 'failed',
      'network.redirect-chain': 'passed',
    });
    // Within a check, findings follow the order of the requests, which the browser may vary.
    const found = (checkId: string) =>
      result.findings
        .filter((f) => f.checkId === checkId)
        .map((f) => `${f.severity}: ${f.confidence}: ${f.title}`)
        .sort();
    expect(found('network.no-failed-requests')).toEqual([
      expect.stringMatching(
        new RegExp(`^major: confirmed: Request failed with 404: GET ${SITE}/assets/missing-photo\\.png$`),
      ),
    ]);
    expect(found('network.requests-complete')).toEqual([
      expect.stringMatching(
        new RegExp(`^major: confirmed: Connection failed: GET ${SITE}/drop/widget\\.js$`),
      ),
      'major: confirmed: Port blocked by browsers: GET http://[REDACTED:ip]:1/offline.js',
      'minor: confirmed: DNS lookup failed: GET http://cdn.nowhere.invalid/pixel.png',
    ]);
    expect(found('network.text-compression')).toEqual([
      expect.stringMatching(
        new RegExp(`^minor: confirmed: Text sent without compression: ${SITE}/assets/legacy\\.js$`),
      ),
    ]);
    expect(found('network.cache-policy')).toEqual([
      expect.stringMatching(
        new RegExp(
          `^minor: confirmed: Content-hashed file with a short cache policy: ${SITE}/assets/vendor\\.5c7d9e1a\\.js$`,
        ),
      ),
    ]);
    expect(found('network.security-headers')).toEqual([
      'minor: confirmed: Missing security header: Content-Security-Policy',
      'minor: confirmed: Missing security header: Referrer-Policy',
      'minor: confirmed: Missing security header: X-Content-Type-Options',
      'minor: confirmed: Missing security header: X-Frame-Options',
    ]);
    expect(found('network.no-version-disclosure')).toEqual([
      'minor: confirmed: The Server header reveals a software version',
      'minor: confirmed: The X-Powered-By header reveals a software version',
    ]);
    expect(result.findings).toHaveLength(12);
    expect(result.metrics).toMatchObject({ 'network.failed-requests': 4, 'network.third-party-sites': 1 });
    expect(result.coverage).toMatchObject({ scenariosRun: LOAD, scenariosSkipped: [] });
  });

  it('reports nothing on the page delivered well, in every scenario of the page load, and loads it once', async () => {
    const before = loads('/network-clean.html');
    const result = await runNetwork('/network-clean.html', [
      ...LOAD,
      'network.api-health',
      'network.privacy-signals',
      'network.lazy-requests',
      'network.third-party-budget',
    ]);

    expect(result.findings).toEqual([]);
    expect(result.checks.every((c) => c.status === 'passed' || c.status === 'not-applicable')).toBe(true);
    // Reconnaissance only: a check that passes takes no second load.
    expect(loads('/network-clean.html') - before).toBe(1);
  });

  it('flags a chain of three redirects for review, and a slow first byte, on both loads', async () => {
    const hop = (to: string) => `/go?to=${encodeURIComponent(to)}`;
    const redirected = await runNetwork(hop(hop(hop('/network-clean.html'))), ['network.redirects']);
    expect(titles(redirected)).toEqual([
      'network.redirect-chain: minor: confirmed: The page is reached through 3 redirects',
    ]);

    const slow = await runNetwork('/network-clean.html?delay=900', ['network.core']);
    expect(statusOf(slow)['network.ttfb']).toBe('review');
    expect(titles(slow)).toEqual([
      'network.ttfb: minor: confirmed: The server is slow to start answering the page',
    ]);
  });

  it("reports each failing API endpoint once, takes API statuses from the load's check, and flags a slow call", async () => {
    const result = await runNetwork('/network-api.html', ['network.core', 'network.api-health']);
    expect(statusOf(result)).toMatchObject({
      'network.no-failed-requests': 'passed',
      'network.api-errors': 'failed',
      'network.api-latency': 'review',
    });
    expect(titles(result).sort()).toEqual(
      [
        `network.api-errors: major: confirmed: API endpoint answers with an error status: GET ${SITE}/api/cart`,
        `network.api-errors: major: confirmed: API endpoint returns JSON that does not parse: GET ${SITE}/api/recommendations`,
        `network.api-errors: major: confirmed: GraphQL operation returns errors: POST ${SITE}/graphql (CartSummary)`,
        `network.api-latency: minor: confirmed: API endpoint is slow: GET ${SITE}/api/stock`,
      ].map(
        (title) =>
          expect.stringMatching(
            new RegExp(`^${title.replaceAll('(', '\\(').replaceAll(')', '\\)')}$`),
          ) as string,
      ),
    );
    expect(result.metrics).toMatchObject({ 'network.api-calls': 7, 'network.failed-api-calls': 3 });
  });

  it('flags cookies another site sets before any choice, and again after a rejection, as signals for review', async () => {
    const result = await runNetwork('/network-privacy.html', ['network.privacy-signals']);
    expect(statusOf(result)).toEqual({
      'network.consent-reject-option': 'passed',
      'network.no-tracking-before-consent': 'review',
      'network.rejection-honored': 'review',
    });
    expect(titles(result)).toEqual([
      'network.no-tracking-before-consent: minor: confirmed: Cookie set by another site before any consent choice: localhost',
      'network.rejection-honored: major: confirmed: Cookie set by another site after the visitor rejected cookies: localhost',
    ]);
    expect(result.findings[1]?.evidence).toEqual([
      {
        kind: 'note',
        text: 'Cookies, by name and flags (never values): ad_after_reject (Secure, SameSite=None, 1 days).',
      },
    ]);

    const acceptOnly = await runNetwork('/consent-accept-only.html', ['network.privacy-signals']);
    expect(titles(acceptOnly)).toEqual([
      'network.consent-reject-option: minor: confirmed: The consent banner offers no way to reject cookies on its first level',
    ]);
  });

  it('judges the requests the search makes while typing, confirmed on the replayed typing', async () => {
    const result = await runNetwork('/network-search.html', ['network.search']);
    expect(statusOf(result)).toEqual({
      'network.search-requests': 'failed',
      'network.search-debounce': 'review',
      'network.search-latency': 'review',
    });
    expect(titles(result)).toEqual(
      [
        'network.search-requests: major: confirmed: Search request fails',
        'network.search-debounce: minor: confirmed: The search asks the server on almost every keystroke',
        'network.search-latency: minor: confirmed: Search suggestions are slow',
      ].map((title) => expect.stringMatching(new RegExp(`^${title}: GET ${SITE}/api/suggest$`)) as string),
    );

    const debounced = await runNetwork('/network-search.html?debounce=250', ['network.search']);
    expect(debounced.findings).toEqual([]);
    expect(debounced.checks.map((c) => c.status)).toEqual(['passed', 'passed', 'passed']);
  });

  it('reports what fails to arrive as the page scrolls in its own check, and nothing when it arrives', async () => {
    const result = await runNetwork('/network-lazy.html', ['network.core', 'network.lazy-requests']);
    expect(statusOf(result)).toMatchObject({
      'network.no-failed-requests': 'passed',
      'network.lazy-requests': 'failed',
    });
    expect(titles(result).sort()).toEqual([
      expect.stringMatching(
        new RegExp(
          `^network.lazy-requests: major: confirmed: Request made while scrolling fails \\(status 404\\): GET ${SITE}/assets/missing-lazy-photo\\.png$`,
        ),
      ),
      expect.stringMatching(
        new RegExp(
          `^network.lazy-requests: major: confirmed: Request made while scrolling fails \\(status 500\\): GET ${SITE}/api/stories\\?page=2&status=500$`,
        ),
      ),
    ]);
    const clean = await runNetwork('/network-lazy.html?clean', ['network.core', 'network.lazy-requests']);
    expect(clean.findings).toEqual([]);
  });

  it("flags a third party's script that holds the main thread for 120 ms", async () => {
    const result = await runNetwork('/network-third-party.html', ['network.third-party-budget']);
    expect(titles(result)).toEqual([
      'network.third-party-main-thread: minor: confirmed: Third-party script holds the main thread for 50 ms or more at once: localhost',
    ]);
  });

  it('keeps a defect possible when the follow-up budget allows no second load', async () => {
    const result = await runNetwork('/network-defects.html', ['network.security-headers'], {
      timeMs: 60_000,
      maxAttempts: 1,
      maxFollowUps: 0,
    });
    expect(result.findings.length).toBe(6);
    expect(result.findings.every((f) => f.confidence === 'possible')).toBe(true);
  });
});
