/**
 * The dom agent with a real browser on the fixture site (ROADMAP, stage 7):
 * every seeded element without a stable locator gets a suggestion, every
 * locator it reports finds exactly one element, the SEO defects are found and
 * confirmed on the reload, and the clean twin, traps included, gives nothing.
 * Stage 7c: forms read by markup, and what capture I's safe interactions
 * opened, never sending the form.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BrowserPool } from '../browser/browser-pool.ts';
import { DEVICES } from '../browser/devices.ts';
import type { AgentResult } from '../schemas/contract.ts';
import { technicalGrade } from '../judge/score.ts';
import { consolidate } from '../report/incidents.ts';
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

/** What this result alone takes from the technical grade (ADR-0042). */
const lossesOf = (result: AgentResult) => technicalGrade([result], consolidate(result.findings)).losses;

const statusOf = (result: AgentResult) => Object.fromEntries(result.checks.map((c) => [c.checkId, c.status]));
const titles = (result: AgentResult) =>
  result.findings.map((f) => `${f.checkId ?? ''}: ${f.confidence}: ${f.title}`);

describe('the dom agent', { timeout: 120_000 }, () => {
  it('finds every seeded defect, confirmed on the reload, with a locator suggestion for each weak element', async () => {
    const result = await runDom('/dom-defects.html');

    // What the judge takes for it (ADR-0042): each check once, however many places show it, more for
    // a serious one, fixed by the seeded defects whatever the machine.
    expect(lossesOf(result).map((l) => `${l.checkId} ${l.severity} ${String(l.occurrences)}`)).toEqual([
      'dom.accessible-names major 6',
      'dom.automated-accessibility major 3',
      'dom.unique-ids major 2',
      'dom.page-language major 1',
      'dom.page-title major 1',
      'dom.fragment-targets minor 1',
      'dom.structured-data minor 1',
      // Sent to review, so they take about a third.
      'dom.search-metadata minor 4',
      'dom.heading-outline minor 2',
      'dom.share-preview minor 1',
    ]);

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
    expect(lossesOf(result)).toEqual([]);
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

  const INTERACTIVE = ['dom.forms', 'dom.dynamic-content', 'dom.search'];
  const sent = () => site.hits.filter((h) => h.path === '/never-submitted').length;

  it('reads forms by their markup, and what the safe interactions open, without sending the form', async () => {
    const before = loads('/dom-interactive-defects.html');
    const result = await runDom('/dom-interactive-defects.html', INTERACTIVE);

    expect(statusOf(result)).toEqual({
      'dom.visible-labels': 'review',
      'dom.required-fields': 'failed',
      'dom.input-purpose': 'review',
      'dom.dynamic-locators': 'review',
      'dom.search-suggestions': 'failed',
    });
    expect(titles(result)).toEqual([
      'dom.visible-labels: confirmed: The field "Seu nome" has only a placeholder for a label: body > main > form > input:nth-of-type(1)',
      'dom.visible-labels: confirmed: The field "Cupom de desconto" has only a tooltip for a label: body > main > form > input:nth-of-type(5)',
      'dom.required-fields: confirmed: The field "E-mail *" is marked required only by its look: #email',
      'dom.input-purpose: confirmed: The field "Seu nome" does not say it asks for a full name: body > main > form > input:nth-of-type(1)',
      'dom.input-purpose: confirmed: The field "E-mail *" does not say it asks for an email address: #email',
      'dom.input-purpose: confirmed: The field "CEP" does not say it asks for a postal code: #cep',
      // The menu's links show only once its button opens it, and the tab's button once its tab does.
      'dom.dynamic-locators: confirmed: No resilient locator for the link "Ver mais": #menu > li:nth-of-type(1) > a',
      'dom.dynamic-locators: confirmed: No resilient locator for the link "Ver mais": #menu > li:nth-of-type(2) > a',
      'dom.dynamic-locators: confirmed: No resilient locator for the link without a name: #menu > li:nth-of-type(3) > a',
      'dom.dynamic-locators: confirmed: No resilient locator for the button without a name: #panel-2 > ul.favs > li.fav:nth-of-type(1) > button.remove',
      'dom.dynamic-locators: confirmed: No resilient locator for the button without a name: #panel-2 > ul.favs > li.fav:nth-of-type(2) > button.remove',
      'dom.search-suggestions: confirmed: The search field "Buscar produtos" shows suggestions screen readers are not told about: #q',
    ]);
    // The menu's three links, the three cards' buttons and the two suggestions; findings stop at five a check.
    expect(result.metrics).toMatchObject({ 'dom.unlabeled-fields': 2, 'dom.dynamic-elements': 8 });
    expect(result.coverage.scenariosRun).toEqual(INTERACTIVE);
    // Capture A, capture I, and the reload and the replay that confirm: no session of its own.
    expect(loads('/dom-interactive-defects.html') - before).toBe(4);
    expect(sent()).toBe(0);
  });

  it('reports nothing on the interactive clean twin, without a reload or a replay', async () => {
    const before = loads('/dom-interactive-clean.html');
    const result = await runDom('/dom-interactive-clean.html', INTERACTIVE);
    expect(result.findings).toEqual([]);
    expect(new Set(result.checks.map((c) => c.status))).toEqual(new Set(['passed']));
    expect(result.metrics).toMatchObject({ 'dom.unlabeled-fields': 0, 'dom.dynamic-elements': 4 });
    // Capture A and capture I, which console's smoke test reads too.
    expect(loads('/dom-interactive-clean.html') - before).toBe(2);
    expect(sent()).toBe(0);
  });

  it('skips a scenario that is not its own', async () => {
    const result = await runDom('/dom-clean.html', ['dom.seo', 'visual.search']);
    expect(result.coverage).toMatchObject({
      scenariosRun: ['dom.seo'],
      scenariosSkipped: [{ id: 'visual.search', reason: 'not a dom scenario' }],
    });
  });
});
