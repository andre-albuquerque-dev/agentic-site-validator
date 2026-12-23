/**
 * End-to-end through the UI (ADR-0036): the built screens, served by the real
 * server, driven in Chromium. Runs are scripted, so each test controls when a
 * run ends; the report page is checked on a real report from the fixture site.
 */
import { randomUUID } from 'node:crypto';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Report } from '@agentic-site-validator/engine';
import type { FastifyInstance } from 'fastify';
import { chromium, type Browser, type Page } from 'playwright';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.ts';
import { Runs } from './runs.ts';
import type { ReportStore } from './store.ts';
import {
  FIXTURE_REPORT_ID,
  FIXTURE_REPORT_SITE,
  freePort,
  reportFor,
  scriptedRun,
  uiUnderTest,
  type ScriptedRun,
} from './testing.ts';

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
    claude: true,
  });
  await app.listen({ host: '127.0.0.1', port });
  base = `http://127.0.0.1:${port}`;
  browser = await chromium.launch();
}, 120_000);

afterEach(async () => {
  await page.context().close();
  expect(errors, 'the browser console stays clean').toEqual([]);
});

afterAll(async () => {
  await browser.close();
  await app.close();
  await rm(dir, { recursive: true, force: true });
});

async function open(hash = '#/', locale = 'en-US'): Promise<Page> {
  const context = await browser.newContext({ acceptDownloads: true, locale });
  // Sooner than the test's own limit, so that a failure says which element never came.
  context.setDefaultTimeout(15_000);
  page = await context.newPage();
  errors = [];
  page.on('pageerror', (error) => errors.push(String(error)));
  page.on('console', (message) => {
    if (message.type() === 'error') errors.push(`${message.text()} ${message.location().url}`);
  });
  await page.goto(`${base}/${hash}`);
  return page;
}

const title = () => page.getByRole('heading', { level: 1 }).textContent();
const focused = () => page.evaluate(() => document.activeElement?.textContent);

async function start(url = TARGET): Promise<string> {
  await page.getByLabel('Page address').fill(url);
  await page.getByRole('button', { name: 'Grade this page' }).click();
  await page.waitForURL(/#\/runs\//);
  return page.url().split('#/runs/')[1] ?? '';
}

/** Saves the report the way a reader does, and returns the file's path. */
async function save(format: 'PDF' | 'HTML'): Promise<string> {
  await page.getByRole('button', { name: 'Download the report card' }).first().click();
  const question = page.getByRole('dialog', { name: 'Which format do you want?' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    question.getByRole('button', { name: new RegExp(`^${format}`) }).click(),
  ]);
  await question.waitFor({ state: 'hidden' });
  const path = join(dir, download.suggestedFilename());
  await download.saveAs(path);
  return path;
}

describe('an evaluation through the UI', () => {
  it('starts, follows live, opens the report card and hands it over three ways', async () => {
    await open();
    const help = () => page.locator('#url-help').textContent();
    await page.getByRole('button', { name: 'Grade this page' }).click();
    await expect.poll(help).toBe('Type the address of the page you want graded.');
    await page.getByLabel('Page address').fill('mysite');
    await page.keyboard.press('Enter');
    await expect.poll(help).toContain('does not look complete');
    const runId = await start('shop.example/product');
    await expect.poll(title).toBe('Grading shop.example/product');
    expect(scripted.request()?.options?.language).toBe('en');

    scripted.finish();
    await page.waitForURL(new RegExp(`#/reports/${runId}$`));
    await page.getByTestId('cover').waitFor();

    const json = await page.request.get(`${base}/api/reports/${runId}?download=1`);
    expect(Report.parse(await json.json()).runId).toBe(runId);
    const junit = await page.request.get(`${base}/api/reports/${runId}/junit.xml`);
    expect(await junit.text()).toContain('<testsuites');
    const path = await save('HTML');
    expect(path).toMatch(/report-card-shop\.example-\d{4}-\d{2}-\d{2}\.html$/);
    const html = await readFile(path, 'utf8');
    expect(html).toContain(`content="default-src 'none'; style-src 'unsafe-inline'; font-src data:"`);
    expect(html).toContain('shop.example/');
  });

  it('asks before the stamina test, and passes the answer on', async () => {
    await open();
    await page.getByLabel('Page address').fill(TARGET);
    await page.getByText('More options').click();
    await page.getByLabel(/Also test the server’s stamina/).check();
    await page.getByRole('button', { name: 'Create an ownership code' }).click();
    await expect.poll(() => page.getByText(/agentic-site-validator-[0-9a-f]{32}\.txt/).count()).toBe(1);
    await start();
    await page.getByRole('alertdialog').waitFor();
    await page.getByRole('button', { name: 'Start the test' }).click();
    await expect.poll(() => scripted.answer()).toBe(true);
    expect(scripted.request()?.options?.ownershipToken).toMatch(/^[0-9a-f]{32}$/);
    scripted.finish();
    await page.waitForURL(/#\/reports\//);
  });

  it('sends nothing to Claude unless asked, and offers its eye for design only along with it', async () => {
    await open();
    await page.getByText('More options').click();
    const review = page.getByLabel(/Also ask Claude for its opinion as a designer/);
    expect(await review.count()).toBe(0);
    await page.getByLabel(/Ask Claude to explain/).check();
    await review.check();
    await start();
    expect(scripted.request()?.options).toMatchObject({ claude: true, designReview: true });
    scripted.finish();
    await page.waitForURL(/#\/reports\//);
  });

  it('cancels, and keeps what could be recorded', async () => {
    await open();
    const runId = await start();
    await page.getByRole('button', { name: 'Cancel evaluation' }).click();
    await page.waitForURL(new RegExp(`#/reports/${runId}$`));
    const ended = page.getByRole('heading', { name: 'The evaluation was cancelled before the end.' });
    await expect.poll(() => ended.count()).toBe(1);
  });

  it('sends a second start to the evaluation already going', async () => {
    await open();
    const first = await start();
    await page.goto(`${base}/#/`);
    await page.getByRole('heading', { name: 'A site is being graded: shop.example/product' }).waitFor();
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
    // The page clips sideways overflow, so measure the title itself: its text fits its box.
    const past = await page.getByRole('heading', { level: 1 }).evaluate((h) => h.scrollWidth - h.clientWidth);
    expect(past).toBeLessThanOrEqual(0);
    await page.keyboard.press('Tab');
    await expect.poll(focused).toBe('Skip to content');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('main');
    expect(page.url()).toContain(`#/runs/${runId}`);
    scripted.finish();
    await page.waitForURL(/#\/reports\//);
  });

  it('speaks the browser’s language, changes it on request and remembers the choice', async () => {
    await open('#/', 'pt-BR');
    await expect.poll(title).toBe('Que nota a sua página tiraria?');
    expect(await page.locator('html').getAttribute('lang')).toBe('pt-BR');
    await page.getByRole('button', { name: 'Switch to English' }).click();
    await expect.poll(title).toBe('What grade would your page get?');
    await page.reload();
    await expect.poll(title).toBe('What grade would your page get?');
    expect(await page.locator('html').getAttribute('lang')).toBe('en');
  });
});

describe('the stored report card', () => {
  const PROBLEM = 'problem-visual.images-load';
  /** From the table of screens, a problem's name leads to its explanation, folded until then. */
  const follow = async () => {
    await page.getByText('See what showed on each screen').click();
    await page.locator(`a[href="#${PROBLEM}"]`).first().click();
  };

  it('opens on both grades, and its links open what they point at without leaving the screen', async () => {
    await open(`#/reports/${FIXTURE_REPORT_ID}`);
    for (const grade of ['design-grade', 'technical-grade'])
      expect(await page.getByTestId(grade).textContent()).toMatch(/\d+ of 100/);
    for (const part of ['medals', 'start', 'design', 'technical', 'method'])
      expect(await page.getByTestId(part).count()).toBe(1);

    const problem = page.locator(`details[id="${PROBLEM}"]`);
    expect(await problem.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(false);
    await follow();
    await expect.poll(() => problem.evaluate((d) => (d as HTMLDetailsElement).open)).toBe(true);
    await expect.poll(focused).toBe('Some images do not load');
    await problem.getByText('How to fix it.').waitFor();
    expect(page.url()).toContain(`#/reports/${FIXTURE_REPORT_ID}`);
  });

  it('is saved as a PDF, and says so when that fails', async () => {
    await open(`#/reports/${FIXTURE_REPORT_ID}`);
    const path = await save('PDF');
    expect(path).toMatch(/report-card-.+-\d{4}-\d{2}-\d{2}\.pdf$/);
    expect((await readFile(path)).subarray(0, 5).toString()).toBe('%PDF-');

    await page.route('**/api/pdf', (route) => route.abort());
    await page.getByRole('button', { name: 'Download the report card' }).first().click();
    const question = page.getByRole('dialog');
    await question.getByRole('button', { name: /^PDF/ }).click();
    await expect.poll(() => question.getByRole('status').textContent()).toContain('The PDF was not made.');
    await page.keyboard.press('Escape');
    await question.waitFor({ state: 'hidden' });
    errors = errors.filter((error) => !error.includes('ERR_FAILED'));
  });

  it('names its author at the foot of every screen, in both languages', async () => {
    for (const [hash, locale, by] of [
      ['#/', 'en-US', 'Created by'],
      ['#/', 'pt-BR', 'Criado por'],
      [`#/reports/${FIXTURE_REPORT_ID}`, 'en-US', 'Created by'],
      [`#/reports/${randomUUID()}`, 'pt-BR', 'Criado por'],
    ] as const) {
      if (page.url() !== 'about:blank') await page.context().close();
      await open(hash, locale);
      await expect
        .poll(() => page.locator('footer.footer').textContent())
        .toContain(`${by} Andre Albuquerque`);
    }
    // the last screen asked for a report that does not exist, and says so once the answer is in
    await page.waitForLoadState('networkidle');
    errors = errors.filter((error) => !error.includes('404'));
  });

  it('is saved as one file whose links work with no script and no network', async () => {
    await open(`#/reports/${FIXTURE_REPORT_ID}`);
    const path = await save('HTML');
    await page.context().close();
    const context = await browser.newContext({ javaScriptEnabled: false, offline: true });
    page = await context.newPage();
    const asked: string[] = [];
    page.on('request', (request) => asked.push(request.url()));
    await page.goto(pathToFileURL(path).href);
    const fix = page.locator(`[id="${PROBLEM}"]`).getByText('How to fix it.');
    expect(await fix.isVisible()).toBe(false);
    await follow();
    await expect.poll(() => fix.isVisible()).toBe(true);
    expect(await page.locator('footer.footer').textContent()).toContain('Andre Albuquerque');
    expect(await page.locator('.bar .logo').isVisible()).toBe(true);
    expect(asked.filter((url) => /^https?:/.test(url))).toEqual([]);
  });

  it('steps back when newer ones come, and is deleted only after a second click', async () => {
    const startedAt = new Date().toISOString();
    for (let newer = 0; newer < 4; newer++) await store.save({ ...reportFor(randomUUID()), startedAt });
    await open();
    await page.getByText(/^See .+ more report cards?$/).click();
    const row = page.getByRole('listitem').filter({ hasText: FIXTURE_REPORT_SITE });
    await row.getByRole('button', { name: `Delete the report card of ${FIXTURE_REPORT_SITE}` }).click();
    expect(await store.get(FIXTURE_REPORT_ID)).toBeDefined();
    await row.getByRole('button', { name: /^Confirm deletion of/ }).click();
    await expect.poll(() => store.get(FIXTURE_REPORT_ID)).toBeUndefined();
    await expect.poll(() => row.count()).toBe(0);
  });
});
