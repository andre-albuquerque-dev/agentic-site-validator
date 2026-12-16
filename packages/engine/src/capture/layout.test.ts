/**
 * The layout a capture reads, with real browsers on the fixture site
 * (responsive-audit): the cause of each sideways overflow, the targets WCAG
 * exempts, small text, the viewport meta tag and what fixed and sticky
 * elements cover while the page scrolls. Chromium and WebKit agree.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import type { DeviceId } from '../browser/devices.ts';
import { Redactor } from '../safety/redaction.ts';
import type { Capture } from '../schemas/capture.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { Captures, createCapturer } from './captures.ts';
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

/** The layout of a page on each device, one capture each. */
async function layouts(path: string, devices: readonly DeviceId[]): Promise<Capture['layout'][]> {
  const store = new Captures({
    url: site.url(path),
    loads: new TargetLoads(),
    redactor: new Redactor(),
    take: createCapturer(pool),
  });
  const outcomes = await Promise.all(devices.map((id) => store.device(id)));
  return outcomes.map((outcome) => {
    if ('unavailable' in outcome) throw new Error(outcome.unavailable);
    return outcome.capture.layout;
  });
}

/** One phone per engine. */
const PHONES = ['galaxy-s25', 'iphone-17'] as const;

describe('what makes a page scroll sideways', () => {
  it('names each element that starts an overflow, with its likely cause', async () => {
    for (const layout of await layouts('/responsive-causes.html', PHONES)) {
      expect(layout.documentWidth).toBeGreaterThan(layout.viewportWidth);
      const causes = Object.fromEntries((layout.overflow ?? []).map((o) => [o.selector, o.cause]));
      expect(causes).toEqual({
        '#long-url': 'text',
        '#nowrap': 'no-wrap',
        '#wide-image': 'media',
        '#flex-item': 'flex-item',
        '#min-width': 'min-width',
        '#pushed': 'position',
      });
    }
  }, 60_000);

  it('finds the box that is wider than the phone, and nothing where the page fits', async () => {
    const [phone, tablet] = await layouts('/responsive-defects.html', ['galaxy-s25', 'ipad-air-5']);
    expect(phone?.overflow).toEqual([
      { selector: 'body > main > div.promo', tag: 'div', right: 528, width: 520, cause: 'width' },
    ]);
    expect(tablet?.overflow).toEqual([]);
  }, 60_000);

  it('leaves out what scrolls inside its own box and an off-canvas menu', async () => {
    for (const layout of await layouts('/responsive-clean.html', PHONES)) {
      expect(layout.documentWidth).toBe(layout.viewportWidth);
      expect(layout.overflow).toEqual([]);
    }
  }, 60_000);
});

describe('targets, text and the viewport', () => {
  it('marks the targets WCAG 2.2 SC 2.5.8 exempts: links in a sentence and controls the browser draws', async () => {
    const [clean, defects] = [
      ...(await layouts('/responsive-clean.html', ['galaxy-s25'])),
      ...(await layouts('/responsive-defects.html', ['galaxy-s25'])),
    ];
    const target = (layout: Capture['layout'] | undefined, selector: string) =>
      layout?.interactive.find((t) => t.selector === selector);
    expect(target(clean, 'body > main > p:nth-of-type(1) > a')).toMatchObject({ inline: true });
    expect(target(clean, 'body > main > label > input')).toMatchObject({ native: true });
    // The off-canvas menu's link is rendered, only moved out of view.
    expect(target(clean, 'body > nav.offcanvas > a')?.hidden).toBeUndefined();
    const buttons = defects?.interactive.filter((t) => t.tag === 'button') ?? [];
    expect(buttons.map((b) => [b.width, b.height, b.inline, b.native])).toEqual([
      [16, 16, undefined, undefined],
      [16, 16, undefined, undefined],
      [16, 16, undefined, undefined],
    ]);
  }, 60_000);

  it('measures how much of the visible text is below 12 px, and where', async () => {
    const [defects] = await layouts('/responsive-defects.html', ['iphone-17']);
    const [clean] = await layouts('/responsive-clean.html', ['iphone-17']);
    const sizes = defects?.textSizes;
    expect(sizes?.smallChars).toBeGreaterThan(0.8 * (sizes?.chars ?? 0));
    expect(sizes?.smallestPx).toBe(10);
    expect(sizes?.samples[0]?.selector).toBe('body > main > p.fine');
    expect(clean?.textSizes).toMatchObject({ smallChars: 0, samples: [] });
  }, 60_000);

  it('reads the viewport meta tag, and its absence', async () => {
    const [blocked] = await layouts('/responsive-defects.html', ['galaxy-s25']);
    const [missing] = await layouts('/responsive-no-viewport.html', ['galaxy-s25']);
    expect(blocked?.viewportMeta).toBe(
      'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no',
    );
    expect(missing?.viewportMeta).toBeUndefined();
    // Without the tag, a phone lays the page out at 980 px.
    expect(missing?.viewportWidth).toBe(980);
  }, 60_000);

  it('measures text at the size it shows: a page without the tag is shrunk to fit a phone', async () => {
    for (const layout of await layouts('/responsive-no-viewport.html', PHONES)) {
      // 360 / 980 on the Galaxy S25, 402 / 980 on the iPhone 17: 16 px body text shows at 6 to 7 px.
      expect(layout.textSizes?.scale).toBeGreaterThan(0.35);
      expect(layout.textSizes?.scale).toBeLessThan(0.42);
      // The 32 px heading shows at 11.8 px on the Galaxy and 13.1 px on the iPhone; the body text is small on both.
      const { chars = 0, smallChars = 0 } = layout.textSizes ?? {};
      expect(smallChars / chars).toBeGreaterThan(0.8);
      expect(layout.textSizes?.smallestPx).toBeLessThan(7);
    }
    const [desktop] = await layouts('/responsive-no-viewport.html', ['desktop-19']);
    expect(desktop?.textSizes).toMatchObject({ smallChars: 0 });
    expect(desktop?.textSizes?.scale).toBeUndefined();
  }, 60_000);
});

describe('sticky coverage', () => {
  it('measures what fixed and stuck sticky elements cover while a phone scrolls', async () => {
    const [defects] = await layouts('/responsive-defects.html', PHONES);
    const clean = await layouts('/responsive-clean.html', PHONES);
    // The fixed bar is 40% of the screen's height.
    expect(defects?.sticky?.maxCoveragePct).toBeGreaterThan(35);
    expect(defects?.sticky?.elements.map((e) => [e.selector, e.position])).toEqual([
      ['body > div.bar', 'fixed'],
    ]);
    // A sticky header of 56 px, measured where it sticks.
    for (const layout of clean) {
      expect(layout.sticky?.maxCoveragePct).toBeLessThan(10);
      expect(layout.sticky?.elements.map((e) => e.selector)).toEqual(['body > header']);
      expect(layout.sticky?.scrollY).toBeGreaterThan(0);
    }
  }, 60_000);

  it('is measured on touch devices only', async () => {
    const [desktop] = await layouts('/responsive-defects.html', ['desktop-19']);
    expect(desktop?.sticky).toBeUndefined();
  }, 60_000);
});
