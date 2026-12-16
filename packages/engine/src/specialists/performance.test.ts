/**
 * The performance agent with real Lighthouse on the fixture site (ROADMAP,
 * stage 8a): the seeded defects are found and confirmed by every run, the LCP
 * element and the chain it waits on are named, the clean twin passes with one
 * run per preset, and every run is one load of the page. Stage 8b: images
 * weighed on the captures with no load of their own, the slow tab confirmed
 * by a second tap, and a feed that keeps everything, each beside its twin.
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
    // Both presets find layout shifts: two findings, each with its own ID.
    expect(new Set(result.findings.map((f) => f.id)).size).toBe(result.findings.length);
  });

  it('passes the clean twin with one run per preset', async () => {
    const result = await runPerformance('/performance-clean.html', [
      'performance.core',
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
        id: 'performance.load-test',
        reason: 'this version of the performance agent does not run it yet (stage 8c)',
      },
    ]);
  });
});

const findingsOf = (result: AgentResult) =>
  result.findings.map(
    (f) => `${f.checkId ?? ''}: ${f.confidence}: ${f.title} [${(f.devices ?? []).join(', ')}]`,
  );
const statusOn = (result: AgentResult) =>
  Object.fromEntries(result.checks.map((c) => [`${c.checkId} ${c.device ?? ''}`, c.status]));

describe('the performance agent, stage 8b', { timeout: 240_000 }, () => {
  it('weighs the images of capture A, confirmed on B, and the phone capture, each image once', async () => {
    const result = await runPerformance('/performance-media-defects.html', ['performance.media-weight']);
    const at = (img: string) => `body > main > img.${img}`;
    expect(findingsOf(result)).toEqual([
      `performance.image-size: confirmed: An image is sent far larger than it shows: ${at('oversized')} [desktop-24, galaxy-s25]`,
      `performance.image-format: confirmed: A heavy image is sent as PNG: ${at('oversized')} [desktop-24, galaxy-s25]`,
      `performance.image-format: confirmed: A heavy image is sent as PNG: ${at('footer-photo')} [desktop-24, galaxy-s25]`,
      `performance.image-format: confirmed: A heavy image is sent as PNG: ${at('photo')} [desktop-24, galaxy-s25]`,
      `performance.offscreen-images: confirmed: A heavy image far below the fold loads with the page: ${at('footer-photo')} [desktop-24, galaxy-s25]`,
    ]);
    expect(new Set(result.findings.map((f) => f.id)).size).toBe(result.findings.length);
    // Capture A and its reload B on the desktop, and the phone's capture: no load of the agent's own.
    expect(loads('/performance-media-defects.html')).toBe(3);
  });

  it('passes the light, lazy-loaded twin', async () => {
    const result = await runPerformance('/performance-media-clean.html', ['performance.media-weight']);
    expect(result.findings).toEqual([]);
    expect(Object.values(statusOn(result)).every((s) => s === 'passed')).toBe(true);
  });

  it('finds the slow tab, confirmed by a second tap, and the feed that keeps everything', async () => {
    const result = await runPerformance('/performance-live-defects.html', [
      'performance.interaction',
      'performance.infinite-scroll',
    ]);
    expect(statusOn(result)).toEqual({
      'performance.inp galaxy-s25': 'review',
      'performance.scroll-growth desktop-24': 'review',
    });
    expect(findingsOf(result)).toEqual([
      'performance.inp: confirmed: The page is slow to answer a tap on #tab-reviews on the galaxy-s25 [galaxy-s25]',
      'performance.scroll-growth: possible: The feed keeps every item it has shown as it scrolls [desktop-24]',
      'performance.scroll-growth: possible: Memory grows at every scroll and is never released [desktop-24]',
    ]);
    const [inp] = result.findings;
    expect(inp?.description).toContain('Most of the wait is the processing.');
    expect(inp?.evidence).toContainEqual(
      expect.objectContaining({ kind: 'note', text: expect.stringContaining('Longest script:') as string }),
    );
    // Reconnaissance, then one session for the taps and one for the scroll.
    expect(loads('/performance-live-defects.html')).toBe(3);
  });

  it('passes the twin whose tab answers at once and whose feed keeps a window', async () => {
    const result = await runPerformance('/performance-live-clean.html', [
      'performance.interaction',
      'performance.infinite-scroll',
    ]);
    expect(statusOn(result)).toEqual({
      'performance.inp galaxy-s25': 'passed',
      'performance.scroll-growth desktop-24': 'passed',
    });
    expect(result.findings).toEqual([]);
    expect(result.metrics['performance.inp-ms']).toBeLessThan(200);
  });
});
