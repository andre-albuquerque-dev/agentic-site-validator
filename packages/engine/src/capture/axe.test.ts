/**
 * axe-core in a capture, with real browsers on the fixture site: it finds the
 * seeded WCAG A and AA failures in Chromium and WebKit, nothing on the clean
 * twin, leaves no global behind, and skips the rules other checks judge.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICES } from '../browser/devices.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { AXE_RULES_OFF, measureAxe } from './axe.ts';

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

const ENGINES = ['desktop-24', 'ipad-air-5'] as const;

function read(path: string, device: (typeof ENGINES)[number]) {
  return pool.withSession(DEVICES[device], async ({ page }) => {
    await page.goto(site.url(path));
    const reading = await measureAxe(page);
    return { ...reading, left: await page.evaluate(() => 'axe' in globalThis) };
  });
}

describe('axe-core in a capture', { timeout: 120_000 }, () => {
  it('finds the seeded failures, with their success criteria and elements, in both engines', async () => {
    for (const device of ENGINES) {
      const { axe, capsReached, left } = await read('/dom-defects.html', device);
      expect(capsReached).toEqual([]);
      expect(left, device).toBe(false);
      expect(
        axe?.violations.map((v) => [v.rule, v.impact, v.criteria, v.count, v.targets[0]?.selector]),
      ).toEqual([
        ['color-contrast', 'serious', ['wcag143'], 1, '.faint'],
        ['image-alt', 'critical', ['wcag111'], 1, 'img[src$="photo.svg"]'],
        ['list', 'serious', ['wcag131'], 1, '.perks'],
      ]);
      expect(axe?.violations[0]?.helpUrl).toMatch(
        /^https:\/\/dequeuniversity\.com\/rules\/axe\/4\.14\/color-contrast$/,
      );
    }
  });

  it('finds nothing on the clean twin, and skips the rules other checks judge', async () => {
    for (const device of ENGINES) {
      const { axe } = await read('/dom-clean.html', device);
      expect(axe?.violations, device).toEqual([]);
    }
    // The page with defects has unnamed controls, no title and small targets: none of them comes from axe.
    const { axe } = await read('/dom-defects.html', 'desktop-24');
    const rules = new Set(axe?.violations.map((v) => v.rule));
    expect(AXE_RULES_OFF.filter((rule) => rules.has(rule))).toEqual([]);
  });
});
