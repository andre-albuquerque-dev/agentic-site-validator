/**
 * The responsive agent with real browsers on the fixture site (ROADMAP,
 * stage 6): it finds the seeded overflow, zoom block, small targets, small
 * text and covering bar on every device that shows them, joins each defect
 * into one finding that names those devices, confirms it in a fresh live
 * session, and scans the widths to say where the overflow starts. In live
 * sessions (stage 6c), it opens the phone menu to compare its destinations
 * with the desktop's, and turns the page to landscape.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICES, type DeviceId } from '../browser/devices.ts';
import type { LiveView } from '../capture/captures.ts';
import type { SafeActionExecutor } from '../scenarios/executor.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentResult, Budget } from '../schemas/contract.ts';
import { runOnPage } from '../testing/agent-harness.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { engineNote, type Outcome } from './across-devices.ts';
import { MAX_SCAN_STEPS, responsiveAgent, scanOf, scanWidths } from './responsive.ts';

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

const SCENARIOS = ['responsive.core', 'responsive.sticky-coverage'];
const PHONES = ['galaxy-s25', 'galaxy-s25-ultra', 'iphone-17', 'iphone-16-pro-max'];
const TOUCH = ['galaxy-s25', 'galaxy-s25-ultra', 'ipad-air-5', 'iphone-17', 'iphone-16-pro-max'];
const WIDE = ['ipad-air-5', 'desktop-19', 'desktop-24', 'desktop-32'];

const loads = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path).length;

const runResponsive = async (
  path: string,
  scenarios: readonly string[] = SCENARIOS,
  budget?: Budget,
): Promise<AgentResult> => {
  const result = await runOnPage({
    pool,
    agent: responsiveAgent,
    url: site.url(path),
    scenarios,
    ...(budget ? { budget } : {}),
  });
  // An agent that stopped says why, instead of leaving its checks missing.
  expect({ status: result.status, reason: result.reason }).toEqual({ status: result.status });
  return result;
};

/** Each check's devices by status, the devices in catalog order. */
function byStatus(result: AgentResult): Record<string, Record<string, string[]>> {
  const out: Record<string, Record<string, string[]>> = {};
  for (const c of result.checks) {
    const statuses = (out[c.checkId] ??= {});
    (statuses[c.status] ??= []).push(c.device ?? '');
  }
  for (const statuses of Object.values(out)) {
    for (const devices of Object.values(statuses)) devices.sort();
  }
  return out;
}

const sorted = (devices: readonly string[]) => [...devices].sort();
const titles = (result: AgentResult) =>
  result.findings.map((f) => `${f.checkId ?? ''}: ${f.severity}: ${f.confidence}: ${f.title}`);
const devicesOf = (result: AgentResult, checkId: string) =>
  sorted(result.findings.find((f) => f.checkId === checkId)?.devices ?? []);

describe('the responsive agent', { timeout: 120_000 }, () => {
  it('finds each seeded defect on the devices that show it, as one confirmed finding per defect', async () => {
    const result = await runResponsive('/responsive-defects.html');

    expect(byStatus(result)).toEqual({
      'responsive.no-horizontal-scroll': { failed: sorted(PHONES), passed: sorted(WIDE) },
      'responsive.viewport-meta': { passed: sorted(TOUCH) },
      'responsive.zoom-allowed': { failed: sorted(TOUCH) },
      'responsive.touch-targets': { failed: sorted(TOUCH) },
      'responsive.legible-text': { review: sorted(TOUCH) },
      'responsive.sticky-coverage': { review: sorted(TOUCH) },
    });
    expect(titles(result)).toEqual([
      'responsive.no-horizontal-scroll: major: confirmed: The page scrolls sideways: body > main > div.promo is wider than the screen',
      'responsive.zoom-allowed: major: confirmed: The viewport meta tag stops visitors from zooming',
      'responsive.touch-targets: minor: confirmed: Touch target too small: body > main > div.tools > button:nth-of-type(1)',
      'responsive.touch-targets: minor: confirmed: Touch target too small: body > main > div.tools > button:nth-of-type(2)',
      'responsive.touch-targets: minor: confirmed: Touch target too small: body > main > div.tools > button:nth-of-type(3)',
      'responsive.legible-text: minor: confirmed: Most of the text is smaller than 12 px',
      'responsive.sticky-coverage: major: confirmed: Fixed and sticky elements cover much of the screen while scrolling',
    ]);
    expect(devicesOf(result, 'responsive.no-horizontal-scroll')).toEqual(sorted(PHONES));
    expect(devicesOf(result, 'responsive.zoom-allowed')).toEqual(sorted(TOUCH));
    expect(result.coverage.scenariosSkipped).toEqual([]);
    // Capture A doubles as the 1920 px desktop: seven more devices, and one live session to re-check.
    expect(loads('/responsive-defects.html')).toBe(9);
  });

  it('re-checks the failing device next to a passing one in a live session, and scans where the overflow starts', async () => {
    const result = await runResponsive('/responsive-defects.html', ['responsive.core']);
    const overflow = result.checks.filter((c) => c.checkId === 'responsive.no-horizontal-scroll');
    const scanned = overflow.find((c) => c.device === 'iphone-16-pro-max');
    const width = scanned?.measurements.find((m) => m.name === 'first failing width');

    // The 520 px promo with the body's 8 px margin ends at 528 px: it overflows below 527 px.
    expect(width?.value).toBeGreaterThanOrEqual(527 - 10);
    expect(width?.value).toBeLessThan(527);
    expect(width).toMatchObject({ unit: 'px', capture: 'live:iphone-16-pro-max' });
    expect(result.findings[0]?.description).toMatch(
      new RegExp(`It starts at ${String(width?.value)} px wide and narrower\\.$`),
    );
    // The re-checked device is confirmed; on the others, the same defect was seen again there.
    const confidence = Object.fromEntries(overflow.map((c) => [c.device ?? '', c.confidence ?? '']));
    expect(confidence).toMatchObject({
      'iphone-16-pro-max': 'confirmed',
      'galaxy-s25': 'likely',
      'iphone-17': 'likely',
    });
  });

  it('passes a page built for every screen, with no re-check', async () => {
    const result = await runResponsive('/responsive-clean.html');
    expect(byStatus(result)).toEqual({
      'responsive.no-horizontal-scroll': { passed: sorted([...PHONES, ...WIDE]) },
      'responsive.viewport-meta': { passed: sorted(TOUCH) },
      'responsive.zoom-allowed': { passed: sorted(TOUCH) },
      'responsive.touch-targets': { passed: sorted(TOUCH) },
      'responsive.legible-text': { passed: sorted(TOUCH) },
      'responsive.sticky-coverage': { passed: sorted(TOUCH) },
    });
    expect(result.findings).toEqual([]);
    expect(result.status).toBe('passed');
    expect(loads('/responsive-clean.html')).toBe(8);
  });

  it('flags a page without a mobile viewport, and the text it shrinks on phones', async () => {
    const result = await runResponsive('/responsive-no-viewport.html', ['responsive.core']);
    expect(byStatus(result)['responsive.viewport-meta']).toEqual({ review: sorted(TOUCH) });
    // The iPad shrinks it to 84%: its 16 px text still shows at 13 px.
    expect(byStatus(result)['responsive.legible-text']).toEqual({
      review: sorted(PHONES),
      passed: ['ipad-air-5'],
    });
    expect(titles(result)).toEqual([
      'responsive.viewport-meta: major: confirmed: The page has no viewport meta tag',
      'responsive.legible-text: minor: confirmed: Most of the text is smaller than 12 px',
    ]);
    expect(result.findings[1]?.description).toMatch(/The page is shrunk to \d+% to fit the screen\./);
  });

  it('names the engine when only WebKit shows a defect, and scans where it starts in WebKit', async () => {
    const result = await runResponsive('/responsive-webkit-only.html', ['responsive.core']);
    expect(byStatus(result)['responsive.no-horizontal-scroll']).toEqual({
      failed: ['iphone-16-pro-max', 'iphone-17'],
      passed: sorted([
        'galaxy-s25',
        'galaxy-s25-ultra',
        'ipad-air-5',
        'desktop-19',
        'desktop-24',
        'desktop-32',
      ]),
    });
    const [finding] = result.findings;
    expect(finding?.description).toContain('Only WebKit shows it, on the Apple devices');
    // The 600 px banner ends at 608 px: WebKit overflows below 607 px, scanned between 440 and 820.
    const start = /It starts at (\d+) px wide and narrower\.$/.exec(finding?.description ?? '')?.[1];
    expect(Number(start)).toBeGreaterThanOrEqual(607 - 10);
    expect(Number(start)).toBeLessThan(607);
  });

  it('keeps the defects possible, and scans nothing, when the budget allows no follow-up', async () => {
    const before = loads('/responsive-defects.html');
    const result = await runResponsive('/responsive-defects.html', ['responsive.core'], {
      timeMs: 60_000,
      maxAttempts: 1,
      maxFollowUps: 0,
    });
    expect(result.findings.length).toBe(6);
    expect(result.findings.every((f) => f.confidence === 'possible')).toBe(true);
    expect(result.checks.flatMap((c) => c.measurements).map((m) => m.name)).not.toContain(
      'first failing width',
    );
    expect(loads('/responsive-defects.html') - before).toBe(8);
  });
});

/** The overflow check's result on each device: failing on those given, passing on the rest. */
function overflowOn(failing: readonly DeviceId[]): Outcome[] {
  return (Object.keys(DEVICES) as DeviceId[]).map(
    (device) =>
      ({
        device,
        check: { checkId: 'responsive.no-horizontal-scroll' },
        analysis: { report: { status: failing.includes(device) ? 'failed' : 'passed' }, findings: [] },
      }) as unknown as Outcome,
  );
}

describe('the responsive agent in live sessions', { timeout: 120_000 }, () => {
  const LIVE = ['responsive.mobile-navigation', 'responsive.orientation'];

  it('finds the destinations the phone menu lacks, and the overflow in landscape, on both engines', async () => {
    const result = await runResponsive('/interactive-defects.html', LIVE);
    expect(byStatus(result)).toEqual({
      'responsive.navigation-parity': { failed: ['galaxy-s25', 'iphone-17'] },
      'responsive.landscape-fits': { failed: ['galaxy-s25', 'iphone-17'], passed: ['ipad-air-5'] },
    });
    expect(titles(result)).toEqual([
      'responsive.navigation-parity: major: confirmed: The navigation on phones does not reach "Pricing"',
      'responsive.navigation-parity: major: confirmed: The navigation on phones does not reach "Blog"',
      'responsive.landscape-fits: major: confirmed: In landscape, the page scrolls sideways: body > main > div.promo-strip is wider than the screen',
    ]);
    for (const finding of result.findings)
      expect(sorted(finding.devices ?? [])).toEqual(['galaxy-s25', 'iphone-17']);
    expect(result.metrics).toMatchObject({
      'responsive.navigation-parity-pct': 60,
      'responsive.landscape-overflow-devices': 2,
    });
  });

  it('reaches destinations through a tab bar without links, and sends the one it lacks to review', async () => {
    const result = await runResponsive('/responsive-tabbar.html', ['responsive.mobile-navigation']);
    expect(byStatus(result)['responsive.navigation-parity']).toEqual({ review: ['galaxy-s25', 'iphone-17'] });
    expect(titles(result)).toEqual([
      'responsive.navigation-parity: major: confirmed: The navigation on phones does not reach "History"',
    ]);
    expect(result.metrics['responsive.navigation-parity-pct']).toBe(75);
  });

  it('passes the clean twin, whose menu offers every destination', async () => {
    const result = await runResponsive('/interactive-clean.html', LIVE);
    expect(result.findings).toEqual([]);
    expect(byStatus(result)).toEqual({
      'responsive.navigation-parity': { passed: ['galaxy-s25', 'iphone-17'] },
      'responsive.landscape-fits': { passed: ['galaxy-s25', 'ipad-air-5', 'iphone-17'] },
    });
    expect(result.metrics['responsive.navigation-parity-pct']).toBe(100);
  });
});

describe('where the width scan runs', () => {
  it('scans within one engine, the narrowest interval between a failing and a passing device', () => {
    // Phones fail: WebKit passes at 820 px, Chromium only at 1366 px.
    expect(scanOf(overflowOn(['galaxy-s25', 'galaxy-s25-ultra', 'iphone-17', 'iphone-16-pro-max']))).toEqual({
      device: 'iphone-16-pro-max',
      fails: 440,
      passes: 820,
    });
    // Only WebKit fails: the passing Galaxy at 360 px says nothing about WebKit.
    expect(scanOf(overflowOn(['iphone-17', 'iphone-16-pro-max']))).toEqual({
      device: 'iphone-16-pro-max',
      fails: 440,
      passes: 820,
    });
    // A wide desktop fails alone: scan down towards the 1920 px one.
    expect(scanOf(overflowOn(['desktop-32']))).toEqual({ device: 'desktop-32', fails: 2560, passes: 1920 });
    expect(scanOf(overflowOn([]))).toBeUndefined();
    expect(scanOf(overflowOn(Object.keys(DEVICES) as DeviceId[]))).toBeUndefined();
  });

  it('names the engine only when the other one, at the same widths, does not show the defect', () => {
    const all = Object.keys(DEVICES) as DeviceId[];
    expect(engineNote(['iphone-17', 'iphone-16-pro-max'], all)).toMatch(/^Only WebKit shows it/);
    expect(engineNote(['galaxy-s25', 'galaxy-s25-ultra'], all)).toMatch(/^Only Chromium shows it/);
    // The iPad alone is the only device at 820 px: its width may explain it.
    expect(engineNote(['ipad-air-5'], all)).toBeUndefined();
    expect(engineNote(['galaxy-s25', 'iphone-17'], all)).toBeUndefined();
    // Without a judged Chromium phone, there is nothing to compare with.
    expect(
      engineNote(['iphone-17', 'iphone-16-pro-max'], ['iphone-17', 'iphone-16-pro-max']),
    ).toBeUndefined();
  });
});

describe('the width scan', () => {
  /** A live view whose page overflows below `starts` px. */
  function view(starts: number): {
    view: Pick<LiveView, 'device' | 'executor' | 'layout'>;
    widths: number[];
  } {
    const widths: number[] = [];
    let width = 440;
    const executor = {
      resize: (w: number) => {
        width = w;
        widths.push(w);
        return Promise.resolve();
      },
    } as unknown as SafeActionExecutor;
    const layout = () =>
      Promise.resolve({
        documentWidth: Math.max(width, starts + 1),
        viewportWidth: width,
      } as CaptureData['layout']);
    return { view: { device: DEVICES['iphone-16-pro-max'], executor, layout }, widths };
  }

  it('halves the interval until it is under 10 px, and returns the failing side', async () => {
    const { view: live, widths } = view(527);
    expect(await scanWidths(live, { fails: 440, passes: 820 })).toBe(524);
    expect(widths).toEqual([630, 535, 488, 512, 524, 530]);
  });

  it('stops after six halvings however wide the interval', async () => {
    const { view: live, widths } = view(100_000);
    expect(await scanWidths(live, { fails: 360, passes: 10_000 })).toBeGreaterThan(9_000);
    expect(widths.length).toBe(MAX_SCAN_STEPS);
  });
});
