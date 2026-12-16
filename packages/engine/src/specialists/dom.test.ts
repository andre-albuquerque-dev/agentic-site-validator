/**
 * The dom agent with a real browser on the fixture site (ROADMAP, stage 7):
 * every seeded element without a stable locator gets a suggestion, every
 * locator it reports finds exactly one element, the SEO defects are found and
 * confirmed on the reload, and the clean twin, traps included, gives nothing.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICES } from '../browser/devices.ts';
import type { AgentResult } from '../schemas/contract.ts';
import { runOnPage } from '../testing/agent-harness.ts';
import { FixtureSite } from '../testing/fixture-site.ts';
import { IDLE_MACHINE } from '../testing/idle-machine.ts';
import { domAgent } from './dom.ts';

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

const SCENARIOS = ['dom.core', 'dom.seo', 'dom.repeated-items', 'dom.in-page-links'];
const loads = (path: string) => site.hits.filter((h) => h.path.split('?')[0] === path).length;

const runDom = (path: string, scenarios = SCENARIOS): Promise<AgentResult> =>
  runOnPage({ pool, agent: domAgent, url: site.url(path), scenarios });

const statusOf = (result: AgentResult) => Object.fromEntries(result.checks.map((c) => [c.checkId, c.status]));
const titles = (result: AgentResult) =>
  result.findings.map((f) => `${f.checkId ?? ''}: ${f.confidence}: ${f.title}`);

describe('the dom agent', { timeout: 120_000 }, () => {
  it('finds every seeded defect, confirmed on the reload, with a locator suggestion for each weak element', async () => {
    const result = await runDom('/dom-defects.html');

    expect(statusOf(result)).toEqual({
      'dom.accessible-names': 'failed',
      'dom.unique-ids': 'failed',
      'dom.testable-locators': 'review',
      'dom.automated-accessibility': 'failed',
      'dom.page-language': 'failed',
      'dom.page-title': 'failed',
      'dom.heading-outline': 'review',
      'dom.structured-data': 'failed',
      'dom.search-metadata': 'review',
      'dom.share-preview': 'review',
      'dom.server-rendered': 'passed',
      'dom.repeated-items': 'review',
      'dom.fragment-targets': 'failed',
    });
    expect(titles(result)).toEqual([
      'dom.accessible-names: confirmed: A button has no accessible name: body > header > nav > button.icon-search',
      'dom.accessible-names: confirmed: A textbox has no accessible name: #specs > input.qty',
      'dom.accessible-names: confirmed: A textbox has no accessible name: #email',
      'dom.unique-ids: confirmed: The id "email" is used by more than one element',
      'dom.unique-ids: confirmed: The id "promo" is used by more than one element',
      'dom.testable-locators: confirmed: No resilient locator for the button without a name: body > header > nav > button.icon-search',
      // The cards' links and buttons are left to dom.repeated-items: one test ID on the card fixes them.
      'dom.testable-locators: confirmed: No resilient locator for the textbox without a name: #specs > input.qty',
      'dom.testable-locators: confirmed: No resilient locator for the textbox without a name: #email',
      'dom.testable-locators: confirmed: No resilient locator for the link "Learn more": #\\:r1\\:',
      'dom.testable-locators: confirmed: No resilient locator for the link "Learn more": #specs > a:nth-of-type(3)',
      'dom.automated-accessibility: confirmed: Elements must meet minimum color contrast ratio thresholds (WCAG 1.4.3)',
      'dom.automated-accessibility: confirmed: Images must have alternative text (WCAG 1.1.1)',
      'dom.automated-accessibility: confirmed: <ul> and <ol> must only directly contain <li>, <script> or <template> elements (WCAG 1.3.1)',
      'dom.page-language: confirmed: The document does not declare its language',
      'dom.page-title: confirmed: The page has no title',
      'dom.heading-outline: confirmed: The page has more than one level-1 heading',
      'dom.heading-outline: confirmed: The heading "Best sellers" skips from level 1 to 3',
      'dom.structured-data: confirmed: JSON-LD block 1 does not parse',
      'dom.search-metadata: confirmed: The page asks search engines not to index it',
      'dom.search-metadata: confirmed: The page has no meta description',
      'dom.search-metadata: confirmed: The page names more than one canonical URL',
      'dom.search-metadata: confirmed: The language alternate "pt_BR" has an invalid hreflang code',
      'dom.share-preview: confirmed: The preview image is given by a relative URL',
      'dom.repeated-items: confirmed: The items of the list body > main > ul.cards > li.card share no test ID',
      'dom.fragment-targets: confirmed: The link "reviews" points to #reviews, which the page lacks',
    ]);
    expect(result.metrics).toMatchObject({
      'dom.interactive-elements': 26,
      'dom.resilient-locators': 15,
      'dom.testability-score': 58,
      'dom.duplicate-ids': 2,
      'dom.axe-violations': 3,
    });
    expect(result.coverage.scenariosRun).toEqual(SCENARIOS);
  });

  it('suggests test IDs that, once added, each find exactly the element they were made for', async () => {
    const result = await runDom('/dom-defects.html', ['dom.core', 'dom.repeated-items']);
    const suggested = result.findings.flatMap((f) => {
      const css = f.evidence.find((e) => e.kind === 'selector')?.selector;
      const testId = f.evidence.flatMap((e) =>
        e.kind === 'note' ? [/^Suggested locator: page\.getByTestId\('([^']+)'\)$/.exec(e.text)?.[1]] : [],
      )[0];
      return css && testId ? [{ css, testId }] : [];
    });
    expect(suggested.map((s) => s.testId)).toEqual(['nav-unnamed-button', 'unnamed-input', 'email-input']);
    const found = await pool.withSession(DEVICES['desktop-24'], async ({ page }) => {
      await page.goto(site.url('/dom-defects.html'));
      await page.evaluate((list) => {
        for (const { css, testId } of list) document.querySelector(css)?.setAttribute('data-testid', testId);
      }, suggested);
      return Promise.all(
        suggested.map(async ({ css, testId }) =>
          page
            .getByTestId(testId)
            .evaluateAll((els, sel) => els.length === 1 && els[0] === document.querySelector(sel), css),
        ),
      );
    });
    expect(found).toEqual([true, true, true]);
    // The two "Learn more" links would share a test ID: their shared name is what to fix.
    const renames = result.findings.filter((f) =>
      f.recommendation.startsWith('Other elements share the name'),
    );
    expect(renames).toHaveLength(2);
  });

  it('reports nothing on the clean twin, without a second load', async () => {
    const before = loads('/dom-clean.html');
    const result = await runDom('/dom-clean.html');

    expect(result.findings).toEqual([]);
    expect(new Set(result.checks.map((c) => c.status))).toEqual(new Set(['passed']));
    expect(result.metrics).toMatchObject({
      'dom.testability-score': 100,
      'dom.duplicate-ids': 0,
      'dom.axe-violations': 0,
    });
    // Capture A is the reconnaissance load: a clean page takes no reload.
    expect(loads('/dom-clean.html') - before).toBe(1);
  });

  it('finds that a client-rendered app sends its content only through scripts', async () => {
    const result = await runDom('/app.html', ['dom.seo']);
    expect(statusOf(result)['dom.server-rendered']).toBe('review');
    expect(titles(result)).toContain(
      'dom.server-rendered: confirmed: The main content appears only after scripts run',
    );
  });

  it('lists the scenarios that come with stage 7c as skipped', async () => {
    const result = await runDom('/dom-clean.html', ['dom.seo', 'dom.forms', 'dom.search']);
    expect(result.coverage).toMatchObject({
      scenariosRun: ['dom.seo'],
      scenariosSkipped: [
        { id: 'dom.forms', reason: 'this version of the dom agent does not run it yet (stage 7c)' },
        { id: 'dom.search', reason: 'this version of the dom agent does not run it yet (stage 7c)' },
      ],
    });
  });
});
