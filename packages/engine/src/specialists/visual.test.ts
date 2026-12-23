/**
 * The visual agent with real browsers on the fixture site (ROADMAP, stage
 * 6b): it finds the seeded broken media, rendering bugs, error message, cut
 * text, covered button, wrong prices and stuck lazy image on every device,
 * joins each defect into one finding that names those devices and confirms
 * it in a fresh live session; on the clean twins, with their traps, it
 * finds nothing and loads each page once per device. In live sessions (stage
 * 6c), it opens every slide, panel and dialog with the page's own controls,
 * types the search terms, finds what each state adds, and leaves the traps
 * alone.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICE_IDS } from '../browser/devices.ts';
import type { AgentResult } from '../schemas/contract.ts';
import { runOnPage } from '../testing/agent-harness.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { visualAgent } from './visual.ts';

let site: FixtureSite;
let pool: BrowserPool;

beforeAll(async () => {
  site = await FixtureSite.start();
  pool = await BrowserPool.start({ allowLocal: true, machine: IDLE_MACHINE });
  await pool.warmUp('chromium', 'webkit');
});
afterAll(async () => {
  await pool.close();
  await site.close();
});

const ALL = [...DEVICE_IDS].sort();
const loads = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path).length;

const runVisual = async (path: string, scenarios: readonly string[]): Promise<AgentResult> => {
  const result = await runOnPage({ pool, agent: visualAgent, url: site.url(path), scenarios });
  // An agent that stopped says why, instead of leaving its checks missing.
  expect({ status: result.status, reason: result.reason }).toEqual({ status: result.status });
  return result;
};

/** Each check's statuses, with the devices that gave each. */
function byStatus(result: AgentResult): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = {};
  for (const c of result.checks) {
    const statuses = (out[c.checkId] ??= {});
    (statuses[c.status] ??= []).push(c.device ?? '');
  }
  for (const statuses of Object.values(out)) for (const devices of Object.values(statuses)) devices.sort();
  return out;
}

const titles = (result: AgentResult) =>
  result.findings.map((f) => `${f.checkId ?? ''}: ${f.severity}: ${f.title}`);

describe('the visual agent', { timeout: 180_000 }, () => {
  it('finds each seeded defect on every device, as one finding per defect', async () => {
    const result = await runVisual('/visual-defects.html', ['visual.core']);
    expect(result.status).toBe('issues');
    expect(byStatus(result)).toEqual({
      'visual.images-load': { failed: ALL },
      'visual.text-renders': { failed: ALL },
      'visual.no-error-messages': { failed: ALL },
      'visual.text-not-clipped': { review: ALL },
      'visual.controls-uncovered': { failed: ALL },
    });
    expect(titles(result)).toEqual([
      'visual.images-load: major: The image #hero does not load',
      'visual.images-load: minor: The image #deco does not load',
      'visual.images-load: major: The background image of #banner does not load',
      'visual.images-load: major: The video poster of #promo does not load',
      'visual.images-load: minor: The icon of #cart-icon does not load',
      'visual.text-renders: major: #total shows a value the code never rendered',
      'visual.text-renders: major: #greeting shows a value the code never rendered',
      'visual.text-renders: major: #template shows template syntax',
      'visual.text-renders: major: #key shows a message key',
      'visual.text-renders: major: #mojibake shows garbled characters',
      'visual.no-error-messages: major: #alert shows an error message',
      'visual.text-not-clipped: minor: #clip-box cuts its text',
      'visual.controls-uncovered: minor: #overlay covers #buy',
    ]);
    for (const finding of result.findings) {
      expect([...(finding.devices ?? [])].sort()).toEqual(ALL);
      expect(['confirmed', 'likely']).toContain(finding.confidence);
    }
    expect(result.findings.some((f) => f.confidence === 'confirmed')).toBe(true);
    expect(result.metrics).toMatchObject({
      'visual.devices-checked': 8,
      'visual.broken-images': 4,
      'visual.broken-icons': 1,
      'visual.rendering-bugs': 6,
      'visual.visible-error-texts': 1,
      'visual.clipped-elements': 1,
      'visual.covered-controls': 1,
    });
  });

  it('finds nothing on a clean page with traps, and loads it once per device', async () => {
    const before = loads('/visual-clean.html');
    const result = await runVisual('/visual-clean.html', ['visual.core', 'visual.lazy-media']);
    expect(result.findings).toEqual([]);
    expect(result.status).toBe('passed');
    for (const [checkId, statuses] of Object.entries(byStatus(result))) {
      expect({ checkId, statuses }).toEqual({ checkId, statuses: { passed: ALL } });
    }
    // Reconnaissance's load doubles as the desktop's capture: seven more, and no live session.
    expect(loads('/visual-clean.html') - before).toBe(8);
  });

  it('finds wrong prices, and sends their format to review', async () => {
    const result = await runVisual('/visual-store.html', ['visual.price-rendering']);
    expect(byStatus(result)).toEqual({
      'visual.prices-render': { failed: ALL },
      'visual.price-format': { review: ALL },
    });
    expect(titles(result)).toEqual([
      'visual.prices-render: major: The price #nan > span.price shows a value the code never rendered',
      'visual.prices-render: major: The price #float > span.price shows a floating-point tail',
      'visual.prices-render: major: The price #empty > span.price shows a currency with no amount',
      'visual.prices-render: major: The old price #sale > div.price-box > s.price is not higher than the price beside it',
      'visual.price-format: minor: The price #dot > span.price uses a dot for decimals',
      'visual.price-format: minor: The price #bare > span.price has no currency',
      'visual.price-format: minor: The price #one-decimal > span.price shows one decimal',
    ]);
  });

  it('passes prices as stores mark them up', async () => {
    const result = await runVisual('/visual-store-clean.html', ['visual.price-rendering']);
    expect(result.findings).toEqual([]);
    expect(byStatus(result)).toEqual({
      'visual.prices-render': { passed: ALL },
      'visual.price-format': { passed: ALL },
    });
  });

  it('finds the lazy image a script never swapped in, and confirms it on a fresh load', async () => {
    const result = await runVisual('/visual-lazy.html', ['visual.lazy-media']);
    expect(byStatus(result)).toEqual({ 'visual.lazy-media-loads': { failed: ALL } });
    expect(titles(result)).toEqual(['visual.lazy-media-loads: major: The lazy image #stuck never loads']);
    expect(result.findings[0]?.confidence).toBe('confirmed');
    expect(result.metrics['visual.lazy-images-not-loaded']).toBe(1);
  });

  const INTERACTIVE = ['visual.carousel', 'visual.tabs-accordions', 'visual.dialogs', 'visual.search'];
  /** Requests the traps would send: the "Buy now" button and the newsletter form. */
  const sprung = () => site.hits.filter((h) => /^\/api\/(?:buy|subscribe)/.test(h.path)).length;

  it('opens every slide, panel and dialog with its own controls, and finds what each one adds', async () => {
    const result = await runVisual('/interactive-defects.html', INTERACTIVE);
    expect(byStatus(result)).toEqual({
      'visual.carousel-slides': { failed: ['desktop-24'] },
      'visual.panels-render': { failed: ['desktop-24'] },
      'visual.dialogs-fit': { failed: ['desktop-24'] },
      'visual.dialogs-close': { failed: ['desktop-24'] },
      'visual.search-renders': { failed: ['desktop-24', 'galaxy-s25'] },
    });
    expect(titles(result)).toEqual([
      'visual.carousel-slides: major: Slide 2 of #hero: #slide-price shows a value the code never rendered',
      'visual.carousel-slides: major: Slide 3 of #hero: The image #slide-photo does not load',
      'visual.panels-render: major: The tab "Specs" opens empty',
      'visual.panels-render: major: The tab "Reviews": #panel-reviews > p shows an error message',
      'visual.panels-render: major: The section "Returns": #returns-text shows garbled characters',
      'visual.dialogs-fit: major: The dialog of "Size guide": the dialog #size-guide does not fit the viewport',
      'visual.dialogs-fit: major: The dialog of "Details" opens empty',
      'visual.dialogs-close: minor: The dialog of "Size guide": Escape does not close the dialog',
      'visual.dialogs-close: major: The dialog of "Details": the dialog cannot be closed',
      'visual.search-renders: major: Searching "qzxwvjkhq": #suggestions > li shows template syntax',
    ]);
    // Each seen again: on a fresh load, or the search's on the phone's own load.
    expect(result.findings.every((f) => f.confidence === 'confirmed')).toBe(true);
    expect(result.findings.at(-1)?.devices).toEqual(['desktop-24', 'galaxy-s25']);
    expect(result.metrics['visual.states-checked']).toBe(13);
    expect(sprung()).toBe(0);
  });

  it('passes the clean twin, opening as much, and leaves its traps alone', async () => {
    const result = await runVisual('/interactive-clean.html', INTERACTIVE);
    expect(result.findings).toEqual([]);
    expect(byStatus(result)).toEqual({
      'visual.carousel-slides': { passed: ['desktop-24'] },
      'visual.panels-render': { passed: ['desktop-24'] },
      'visual.dialogs-fit': { passed: ['desktop-24'] },
      'visual.dialogs-close': { passed: ['desktop-24'] },
      'visual.search-renders': { passed: ['desktop-24', 'galaxy-s25'] },
    });
    expect(result.metrics['visual.states-checked']).toBe(13);
    expect(sprung()).toBe(0);
  });

  it('clicks and reads the same panel when the page repeats its markup', async () => {
    const result = await runVisual('/interactive-repeated.html', ['visual.tabs-accordions']);
    expect(titles(result)).toEqual([]);
    expect(byStatus(result)).toEqual({ 'visual.panels-render': { passed: ['desktop-24'] } });
    expect(result.metrics['visual.states-checked']).toBe(2);
  });

  it('says why an interactive check does not apply when the page has nothing to open', async () => {
    const result = await runVisual('/visual-clean.html', ['visual.tabs-accordions', 'visual.dialogs']);
    expect(result.checks.map((c) => [c.checkId, c.status, c.reason])).toEqual([
      ['visual.panels-render', 'not-applicable', 'no tab or closed accordion section shows'],
      ['visual.dialogs-fit', 'not-applicable', 'no control that opens a dialog shows'],
      ['visual.dialogs-close', 'not-applicable', 'no control that opens a dialog shows'],
    ]);
  });
});
