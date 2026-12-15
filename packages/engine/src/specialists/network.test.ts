/**
 * The network agent with a real browser on the fixture site (ROADMAP, stage 5):
 * it finds every seeded network defect, reports nothing on the page delivered
 * well, confirms a defect only after it happens again on another load, and
 * lists the scenarios it does not run yet.
 *
 * The fixture site is plain HTTP on a loopback address, a secure context: HSTS,
 * mixed content and a page served over HTTP from a public host are covered by
 * the golden tests in analyzers/network.test.ts.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { CATALOG } from '../scenarios/catalog.ts';
import type { AgentResult, Budget } from '../schemas/contract.ts';
import { runOnPage } from '../testing/agent-harness.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { NOT_YET, networkAgent } from './network.ts';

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

/** Every network scenario, in the catalog's order. */
const ALL = CATALOG.filter((s) => s.agentId === 'network').map((s) => s.id);
const RUN_NOW = ['network.core', 'network.security-headers', 'network.redirects'];
const loads = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path).length;

const runNetwork = (
  path: string,
  scenarios: readonly string[] = ALL,
  budget?: Budget,
): Promise<AgentResult> =>
  runOnPage({ pool, agent: networkAgent, url: site.url(path), scenarios, ...(budget ? { budget } : {}) });

const statusOf = (result: AgentResult) => Object.fromEntries(result.checks.map((c) => [c.checkId, c.status]));
const titles = (result: AgentResult) =>
  result.findings.map((f) => `${f.checkId ?? ''}: ${f.severity}: ${f.confidence}: ${f.title}`);

/** The redacted address of the fixture site in a title, such as `http://[REDACTED:ip]:51234`. */
const SITE = String.raw`http://\[REDACTED:ip\]:\d+`;

describe('the network agent', { timeout: 120_000 }, () => {
  it('finds every seeded defect, each in one check, confirms each on a second load, and lists what waits for 5c', async () => {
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
    expect(result.coverage.scenariosRun).toEqual(RUN_NOW);
    expect(result.coverage.scenariosSkipped).toEqual(
      ALL.filter((id) => !RUN_NOW.includes(id)).map((id) => ({ id, reason: NOT_YET })),
    );
  });

  it('reports nothing on the page delivered well, and loads it once', async () => {
    const before = loads('/network-clean.html');
    const result = await runNetwork('/network-clean.html', RUN_NOW);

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
