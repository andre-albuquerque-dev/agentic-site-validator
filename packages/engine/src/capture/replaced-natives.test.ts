/**
 * Pages that replace the browser's built-ins, as Prototype.js and MooTools do
 * (ADR-0042), with real browsers on the fixture site: what a capture and a
 * live session measure is the same as on a page that leaves them alone, and
 * the page keeps its own versions afterwards.
 */
import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICES, SHOWCASE, type DeviceId } from '../browser/devices.ts';
import { Redactor } from '../safety/redaction.ts';
import type { Capture } from '../schemas/capture.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { Captures, createCapturer } from './captures.ts';
import {
  carouselShows,
  contentOf,
  findAccordions,
  findCarousels,
  findDialogOpeners,
  findMenuToggle,
  findTabs,
  openDialog,
} from './in-page-interactive.ts';
import { runProbeWith } from './in-page-layout.ts';
import { VISUAL_HELPERS, type VisualHelpers } from './in-page-visual.ts';
import { measureLayout } from './layout.ts';
import { TargetLoads } from './politeness.ts';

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

const storeOf = (path: string) =>
  new Captures({
    url: site.url(path),
    loads: new TargetLoads(),
    redactor: new Redactor(),
    take: createCapturer(pool),
  });

async function capture(path: string, take: (store: Captures) => ReturnType<Captures['device']>) {
  const outcome = await take(storeOf(path));
  if ('unavailable' in outcome) throw new Error(outcome.unavailable);
  return outcome.capture;
}

/** What the page's own markup and layout decide: the same on both variants. */
const measured = ({
  layout,
  visual,
  design,
  testability,
  forms,
  document,
  axe,
  dom,
  capsReached,
}: Capture) => ({
  layout,
  visual: { ...visual, media: visual?.media.map((m) => ({ ...m, url: undefined })) },
  design,
  testability,
  forms,
  document,
  axe,
  aria: dom.aria,
  capsReached,
});

/** The fixture's library as a script of its own, to put it on another page. */
const LIBRARY = /<script>([\s\S]*?)<\/script>/.exec(
  readFileSync(new URL('../../../../fixtures/site/replaced-natives.html', import.meta.url), 'utf8'),
)?.[1];

/** What a live session reads on a page with controls to open, before and after it opens them. */
const openedWith = (library = '') =>
  pool.withSession(DEVICES['desktop-24'], async ({ page }) => {
    await page.addInitScript(`(() => {${library}})()`);
    await page.goto(site.url('/interactive-clean.html'));
    const read = <A, R>(probe: (arg: A, h: VisualHelpers) => R, arg: A) =>
      runProbeWith<VisualHelpers, A, R>(page, VISUAL_HELPERS, probe, arg);
    const carousels = await read(findCarousels, { selector: '.carousel', next: 'next', max: 3 });
    const tabs = await read(findTabs, { max: 12 });
    const found = {
      carousels,
      tabs,
      sections: await read(findAccordions, { max: 12 }),
      dialogs: await read(findDialogOpeners, { max: 3 }),
      shows: await read(carouselShows, { path: carousels[0]?.path ?? 'none' }),
    };
    await page.click(tabs[1]?.control ?? 'none');
    const panel = await read(contentOf, { path: tabs[1]?.opens ?? 'none' });
    await page.click(found.dialogs[1]?.control ?? 'none');
    const dialog = await read(openDialog, { close: 'close' });
    await page.setViewportSize({ width: 390, height: 800 });
    return { ...found, panel, dialog, menu: await read(findMenuToggle, null) };
  });

const REPLACED = '/replaced-natives.html';
const PLAIN = '/replaced-natives.html?plain';
const PHONES: readonly DeviceId[] = ['galaxy-s25', 'iphone-17'];

describe('a page that replaces the built-ins', { timeout: 90_000 }, () => {
  it.each(PHONES)('is measured on %s as if it had not', async (device) => {
    const [replaced, plain] = await Promise.all(
      [REPLACED, PLAIN].map((path) => capture(path, (store) => store.device(device))),
    );
    if (!replaced || !plain) throw new Error('both captures are taken');
    expect(measured(replaced)).toEqual(measured(plain));
    // The page is not empty of facts: each kind of reading found something.
    expect(replaced.layout.textSizes?.smallChars).toBeGreaterThan(40);
    expect(replaced.layout.overflow?.length).toBeGreaterThan(0);
    expect(replaced.layout.sticky?.maxCoveragePct).toBeGreaterThan(5);
    expect(replaced.design !== undefined).toBe(SHOWCASE.includes(device));
    expect(replaced.timing.cumulativeLayoutShift).toEqual(plain.timing.cumulativeLayoutShift);
  });

  it('gives the dom agent, axe-core included, the same facts on the desktop', async () => {
    const [replaced, plain] = await Promise.all(
      [REPLACED, PLAIN].map((path) => capture(path, (store) => store.reproduction())),
    );
    if (!replaced || !plain) throw new Error('both captures are taken');
    expect(measured(replaced)).toEqual(measured(plain));
    expect(replaced.axe).toBeDefined();
    expect(replaced.testability?.duplicateIdsTotal).toBe(1);
    expect(replaced.document?.headings.length).toBe(2);
    expect(replaced.pageErrors).toEqual([]);
  });

  it('and breaks the names Playwright needs is measured too, but no locator can be tried on it', async () => {
    const [harsh, plain] = await Promise.all(
      [`${REPLACED}?harsh`, PLAIN].map((path) => capture(path, (store) => store.reproduction())),
    );
    if (!harsh || !plain) throw new Error('both captures are taken');
    expect(harsh.layout).toEqual(plain.layout);
    expect(harsh.document).toEqual(plain.document);
    expect(harsh.forms).toEqual(plain.forms);
    expect(harsh.axe).toEqual(plain.axe);
    expect(harsh.testability).toMatchObject({ total: plain.testability?.total, checked: 0 });
    expect(harsh.testability?.elements.some((el) => el.weakness === 'not-unique')).toBe(false);
  });

  it('shows a live session the same slides, tabs, sections, dialogs and menu', async () => {
    const [replaced, plain] = await Promise.all([openedWith(LIBRARY), openedWith('')]);
    expect(replaced).toEqual(plain);
    expect(plain).toMatchObject({
      carousels: [{ next: expect.any(String) as string }],
      shows: expect.stringMatching(/\S/) as string,
      panel: { chars: expect.any(Number) as number },
      dialog: { close: expect.any(String) as string, outsidePx: 0 },
      menu: { control: '#menu-toggle' },
    });
    expect([plain.tabs.length, plain.sections.length, plain.dialogs.length]).toEqual([3, 2, 3]);
  });

  it('has its own versions back when it runs', async () => {
    const kept = await pool.withSession(DEVICES['desktop-24'], async ({ page }) => {
      await page.goto(site.url(`${REPLACED}?harsh`));
      await measureLayout(page, { sweep: true });
      // Text, because Playwright cannot read an object back from this page.
      return page.evaluate(() => {
        const w = globalThis as unknown as { legacyReduce: unknown };
        const reduce = Array.prototype.reduce === w.legacyReduce;
        const map = !String(Map).includes('native');
        let listed = '';
        for (const key in globalThis) if (key.includes('asv')) listed += key;
        return `reduce: ${String(reduce)}, map: ${String(map)}, listed: ${listed || 'nothing'}`;
      });
    });
    expect(kept).toBe('reduce: true, map: true, listed: nothing');
  });
});
