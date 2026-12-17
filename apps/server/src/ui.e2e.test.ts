/**
 * End-to-end through the UI (ADR-0036): the built screens, served by the real
 * server, driven in Chromium. Runs are scripted, so each test controls when a
 * run ends; the report page is checked on a real report from the fixture site.
 */
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Report } from '@agentic-site-validator/engine';
import type { FastifyInstance } from 'fastify';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { Runs } from './runs.ts';
import type { ReportStore } from './store.ts';
import { FIXTURE_REPORT_ID, freePort, scriptedRun, uiUnderTest, type ScriptedRun } from './testing.ts';

const FIXTURE_ID = FIXTURE_REPORT_ID;
const TARGET = 'https://shop.example/product';

let dir: string;
let store: ReportStore;
let scripted: ScriptedRun;
let app: FastifyInstance;
let browser: Browser;
let page: Page;
let base: string;
let errors: string[] = [];

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'asv-ui-'));
  const ui = await uiUnderTest(dir);
  store = ui.store;
  scripted = scriptedRun();
  const port = await freePort();
  app = buildApp({
    runs: new Runs(scripted.execute, (report) => store.save(report)),
    store,
    port,
    webDir: ui.webDir,
    allowLocal: false,
  });
  await app.listen({ host: '127.0.0.1', port });
  base = `http://127.0.0.1:${port}`;
  browser = await chromium.launch();
}, 120_000);

afterEach(async () => {
  await page.close();
  expect(errors, 'the browser console stays clean').toEqual([]);
});

afterAll(async () => {
  await browser.close();
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

async function open(hash = '#/'): Promise<Page> {
  page = await browser.newPage({ acceptDownloads: true });
  errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.text()} ${message.location().url}`);
  });
  await page.goto(`${base}/${hash}`);
  return page;
}

async function start(url = TARGET): Promise<string> {
  await page.getByLabel('Page address').fill(url);
  await page.getByRole('button', { name: 'Start validation' }).click();
  await page.waitForURL(/#\/runs\//);
  return page.url().split('#/runs/')[1] ?? '';
}

describe('a run through the UI', () => {
  it('starts, follows live, opens the report and exports it three ways', async () => {
    await open();
    await page.getByRole('button', { name: 'Start validation' }).click();
    await expect
      .poll(() => page.locator('#url-help').textContent())
      .toBe('Type the address of the page to validate.');
    const runId = await start();
    await expect
      .poll(() => page.getByRole('heading', { level: 1 }).textContent())
      .toBe('shop.example/product');
    await expect.poll(() => page.getByText(/^Running, /).count()).toBe(1);

    scripted.finish();
    await page.waitForURL(new RegExp(`#/reports/${runId}$`));
    await page.getByTestId('grade').waitFor();

    const json = await page.request.get(`${base}/api/reports/${runId}?download=1`);
    expect(Report.parse(await json.json()).runId).toBe(runId);
    const junit = await page.request.get(`${base}/api/reports/${runId}/junit.xml`);
    expect(await junit.text()).toContain('<testsuites');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      page.getByRole('button', { name: 'Export HTML' }).click(),
    ]);
    const html = await readFile(await download.path(), 'utf8');
    expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"`);
    expect(html).toContain('shop.example/product');
  });

  it('asks before the load test, and passes the answer to the run', async () => {
    await open();
    await page.getByLabel('Page address').fill(TARGET);
    await page.getByLabel(/Also run the load test/).check();
    await page.getByRole('button', { name: 'Create an ownership token' }).click();
    await expect.poll(() => page.getByText(/agentic-site-validator-[0-9a-f]{32}\.txt/).count()).toBe(1);
    await start();
    await page.getByRole('alertdialog').waitFor();
    await page.getByRole('button', { name: 'Start the load test' }).click();
    await expect.poll(() => scripted.answer()).toBe(true);
    expect(scripted.request()?.options?.ownershipToken).toMatch(/^[0-9a-f]{32}$/);
    scripted.finish();
    await page.waitForURL(/#\/reports\//);
  });

  it('cancels a run, and keeps its report as cancelled', async () => {
    await open();
    const runId = await start();
    await page.getByRole('button', { name: 'Cancel run' }).click();
    await page.waitForURL(new RegExp(`#/reports/${runId}$`));
    await expect
      .poll(() =>
        page
          .getByRole('listitem')
          .filter({ hasText: /^Cancelled$/ })
          .count(),
      )
      .toBe(1);
  });

  it('sends a second start to the run already going', async () => {
    await open();
    const first = await start();
    await page.goto(`${base}/#/`);
    await expect.poll(() => page.getByRole('status').textContent()).toContain('A run is going');
    expect(await start('https://other.example/')).toBe(first);
    scripted.finish();
    await page.waitForURL(/#\/reports\//);
  });
});

describe('reach', () => {
  it('keeps a long address inside its title on a phone, and the skip link focuses the content without changing screen', async () => {
    await open();
    await page.setViewportSize({ width: 375, height: 800 });
    const runId = await start(`https://shop.example/p-${'a'.repeat(160)}`);
    await page.getByRole('heading', { level: 1 }).waitFor();
    // The page clips sideways overflow, so measure the title itself: its text fits its box.
    const title = await page
      .getByRole('heading', { level: 1 })
      .evaluate((h) => [h.scrollWidth, h.clientWidth]);
    expect(title[0]).toBeLessThanOrEqual(title[1] ?? 0);
    await page.keyboard.press('Tab');
    await expect.poll(() => page.evaluate(() => document.activeElement?.textContent)).toBe('Skip to content');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main');
    expect(page.url()).toContain(`#/runs/${runId}`);
    scripted.finish();
    await page.waitForURL(/#\/reports\//);
  });
});

describe('the stored report', () => {
  it('opens a real report, and its links move within the page', async () => {
    await open(`#/reports/${FIXTURE_ID}`);
    await page.getByTestId('fix-first').getByRole('link').first().click();
    expect(page.url()).toMatch(/#incident-\d+$/);
    await expect.poll(() => page.getByTestId('incidents').isVisible()).toBe(true);
    expect(await page.getByTestId('incident').count()).toBeGreaterThan(0);
    expect(await page.getByTestId('area').count()).toBe(6);
  });

  it('deletes a report only after a second click', async () => {
    await open();
    const row = page.getByRole('row').filter({ hasText: '127.0.0.1:4173/defects.html' });
    await row.getByRole('button', { name: /^Delete the report of/ }).click();
    expect(await store.get(FIXTURE_ID)).toBeDefined();
    await row.getByRole('button', { name: /^Confirm delete/ }).click();
    await expect.poll(() => store.get(FIXTURE_ID)).toBeUndefined();
    await expect.poll(() => row.count()).toBe(0);
  });
});
