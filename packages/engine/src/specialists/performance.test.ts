/**
 * The performance agent with real Lighthouse on the fixture site (ROADMAP,
 * stage 8a): the seeded defects are found and confirmed by every run, the LCP
 * element and the chain it waits on are named, the clean twin passes with one
 * run per preset, and every run is one load of the page.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import type { AgentResult } from '../schemas/contract.ts';
import { runOnPage } from '../testing/agent-harness.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { performanceAgent } from './performance.ts';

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

const loads = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path).length;

const runPerformance = (path: string, scenarios = ['performance.core']): Promise<AgentResult> =>
  runOnPage({ pool, agent: performanceAgent, url: site.url(path), scenarios });

const status = (result: AgentResult, checkId: string, preset: 'mobile' | 'desktop') =>
  result.checks.find((c) => c.checkId === checkId && c.device === `lighthouse:${preset}`)?.status;

const runs = (result: AgentResult) =>
  (result.metrics['performance.mobile.runs'] ?? 0) + (result.metrics['performance.desktop.runs'] ?? 0);

describe('the performance agent', { timeout: 240_000 }, () => {
  it('finds the seeded defects, confirmed by every run, and names the LCP element and its chain', async () => {
    // The page's own delay makes its LCP slow on mobile, so the LCP finding has something to name.
    const result = await runPerformance('/performance-defects.html?delay=1500');
    const mobile = (checkId: string) => status(result, checkId, 'mobile');

    expect(result.status).toBe('issues');
    expect(mobile('performance.lcp')).not.toBe('passed');
    expect(mobile('performance.cls')).toBe('review');
    expect(mobile('performance.tbt')).not.toBe('passed');
    expect(mobile('performance.lcp-request')).not.toBe('passed');
    expect(status(result, 'performance.cls', 'desktop')).toBe('review');

    const lcp = result.findings.find((f) => f.checkId === 'performance.lcp' && f.title.includes('mobile'));
    expect(lcp?.title).toBe(
      'The largest content renders slowly on the mobile preset: body > main > img.hero',
    );
    expect(lcp?.evidence).toContainEqual(
      expect.objectContaining({ kind: 'selector', selector: 'body > main > img.hero' }),
    );
    const chain = lcp?.evidence.find((e) => e.kind === 'note' && e.text.startsWith('It waits on:'));
    expect(chain).toMatchObject({ text: expect.stringContaining('render-blocking.js') as string });

    const titles = result.findings.map((f) => `${f.confidence}: ${f.title}`);
    expect(titles).toEqual(
      expect.arrayContaining([
        'confirmed: The largest image is lazy-loaded: body > main > img.hero',
        'confirmed: The content shifts as the page loads on the mobile preset',
        'confirmed: Render-blocking requests on the mobile preset',
      ]),
    );
    // A preset with a failing metric gets a second run, and never more than three.
    expect(result.metrics['performance.mobile.runs']).toBeGreaterThanOrEqual(2);
    expect(result.metrics['performance.mobile.runs']).toBeLessThanOrEqual(3);
    // Reconnaissance's load and one load per Lighthouse run, nothing more.
    expect(loads('/performance-defects.html')).toBe(1 + runs(result));
  });

  it('passes the clean twin with one run per preset', async () => {
    const result = await runPerformance('/performance-clean.html', [
      'performance.core',
      'performance.interaction',
      'performance.load-test',
    ]);

    expect(result.status).toBe('passed');
    expect(result.findings).toEqual([]);
    expect(result.checks.every((c) => c.status === 'passed')).toBe(true);
    expect(result.metrics).toMatchObject({ 'performance.mobile.runs': 1, 'performance.desktop.runs': 1 });
    expect(result.metrics['performance.mobile.score']).toBeGreaterThanOrEqual(90);
    expect(loads('/performance-clean.html')).toBe(3);
    expect(result.coverage.scenariosRun).toEqual(['performance.core']);
    expect(result.coverage.scenariosSkipped).toEqual([
      {
        id: 'performance.interaction',
        reason: 'this version of the performance agent does not run it yet (stage 8b)',
      },
      {
        id: 'performance.load-test',
        reason: 'this version of the performance agent does not run it yet (stage 8c)',
      },
    ]);
  });
});
