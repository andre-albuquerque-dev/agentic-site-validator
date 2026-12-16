/**
 * Golden tests: the dom agent's core analyzers on captures, without a browser
 * (ADR-0018). The elements are what the capture read on the fixture pages,
 * so every rule is checked at its edges: the ARIA snapshot that has the last
 * word on names, referenced and unreferenced duplicate ids, the share of
 * resilient locators and the suggestions, lists with and without a test ID,
 * and links within the page.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData } from '../schemas/capture.ts';
import {
  analyzeAccessibleNames,
  analyzeFragments,
  analyzeLocators,
  analyzeRepeatedItems,
  analyzeUniqueIds,
  itemTestId,
  locatorProblems,
  suggestTestId,
  unnamedInSnapshot,
} from './dom.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type Testability = NonNullable<CaptureData['testability']>;
type Element = Testability['elements'][number];
type DocumentFacts = NonNullable<CaptureData['document']>;

const DOCUMENT: DocumentFacts = {
  lang: 'en',
  title: 'Mugs',
  canonical: [],
  hreflang: [],
  headings: [],
  headingsTotal: 0,
  structuredData: [],
  missingTargets: [],
  fragmentLinks: 0,
};

const role = (r: string, name: string, locator: string): Element => ({
  tag: r === 'link' ? 'a' : 'button',
  selector: `#${name.toLowerCase().replace(/\W+/g, '-')}`,
  role: r,
  name,
  locator,
  via: 'role',
});

/** What the capture read on dom-defects.html, cut to the cases that matter. */
const ELEMENTS: Element[] = [
  role('link', 'Home', "page.getByRole('link', { name: 'Home', exact: true })"),
  {
    tag: 'button',
    selector: 'body > header > nav > button.icon-search',
    role: 'button',
    name: '',
    landmark: 'navigation',
    weakness: 'no-name',
  },
  {
    tag: 'a',
    selector: 'main > ul.cards > li.card:nth-of-type(1) > a',
    role: 'link',
    name: 'R$ 19,90',
    group: 0,
    itemText: 'Blue mug',
    locator: "page.getByRole('link', { name: 'R$ 19,90', exact: true })",
    via: 'role',
    weakness: 'volatile',
  },
  {
    tag: 'button',
    selector: 'main > ul.cards > li.card:nth-of-type(1) > button',
    role: 'button',
    name: 'Add to cart',
    group: 0,
    itemText: 'Blue mug',
    weakness: 'not-unique',
  },
  { tag: 'input', selector: '#specs > input.qty', role: 'textbox', name: '', weakness: 'no-name' },
  {
    tag: 'a',
    selector: '#\\:r1\\:',
    role: 'link',
    name: 'Learn more',
    generatedId: true,
    weakness: 'not-unique',
  },
];

const TESTABILITY: Testability = {
  elements: ELEMENTS,
  total: ELEMENTS.length,
  checked: ELEMENTS.length,
  hidden: 0,
  groups: [{ selector: 'body > main > ul.cards > li.card', count: 3 }],
  duplicateIds: [],
  duplicateIdsTotal: 0,
};

/** The stored capture with the dom agent's facts and the ARIA snapshot replaced. */
const capture = ({
  testability = TESTABILITY,
  document = DOCUMENT,
  aria = '- button\n- textbox',
  blocked,
}: {
  /** `null`: the capture could not read them. */
  testability?: Testability | null;
  document?: DocumentFacts | null;
  aria?: string;
  blocked?: CaptureData['blocked'];
} = {}): CaptureData => ({
  // The stored capture predates stage 7: it has no dom facts of its own.
  ...stored,
  dom: { ...stored.dom, aria },
  ...(testability ? { testability } : {}),
  ...(document ? { document } : {}),
  ...(blocked ? { blocked } : {}),
});

describe('accessible names', () => {
  it('fails on each shown control without a name, as the ARIA snapshot confirms', () => {
    const { report, findings } = analyzeAccessibleNames(capture());
    expect(report.status).toBe('failed');
    expect(findings.map((f) => f.title)).toEqual([
      'A button has no accessible name: body > header > nav > button.icon-search',
      'A textbox has no accessible name: #specs > input.qty',
    ]);
    expect(findings[1]?.recommendation).toContain('a visible <label> tied to the field');
  });

  it('trusts the snapshot when it names what the approximation could not', () => {
    // The browser named the button (say, by an svg title); only the field is unnamed.
    const { findings } = analyzeAccessibleNames(capture({ aria: '- button "Search"\n- textbox' }));
    expect(findings.map((f) => f.title)).toEqual(['A textbox has no accessible name: #specs > input.qty']);
  });

  it('reads unnamed roles from the snapshot, with or without states', () => {
    const counts = unnamedInSnapshot(
      '- button\n- button "Cart"\n  - textbox [disabled]\n- link "Home":\n- checkbox [checked]:',
    );
    expect(Object.fromEntries(counts)).toEqual({ button: 1, textbox: 1, checkbox: 1 });
  });

  it('keeps the approximation when the snapshot is missing', () => {
    expect(analyzeAccessibleNames(capture({ aria: '' })).findings).toHaveLength(2);
  });

  it('is inconclusive without the facts, or when the capture met an obstacle', () => {
    expect(analyzeAccessibleNames(capture({ testability: null })).report.status).toBe('inconclusive');
    const blocked = { kind: 'challenge', reason: 'a bot check' };
    expect(analyzeAccessibleNames(capture({ blocked })).report).toMatchObject({ status: 'inconclusive' });
  });
});

describe('unique ids', () => {
  it('is major when something points at the duplicate, minor otherwise', () => {
    const testability = {
      ...TESTABILITY,
      duplicateIds: [
        { id: 'email', count: 2, referenced: true },
        { id: 'promo', count: 2, referenced: false },
      ],
      duplicateIdsTotal: 2,
    };
    const { report, findings } = analyzeUniqueIds(capture({ testability }));
    expect(report.status).toBe('failed');
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['The id "email" is used by more than one element', 'major'],
      ['The id "promo" is used by more than one element', 'minor'],
    ]);
    expect(findings[0]?.evidence).toEqual([{ kind: 'selector', selector: '[id="email"]' }]);
  });

  it('passes with every id unique', () => {
    expect(analyzeUniqueIds(capture()).report.status).toBe('passed');
  });
});

describe('testable locators', () => {
  it('goes to review below 100 %, with a test ID and a locator for each weak element', () => {
    const { report, findings } = analyzeLocators(capture());
    expect(report.status).toBe('review');
    expect(report.measurements?.[0]).toMatchObject({ name: 'resilient locators', value: 16.7, unit: '%' });
    expect(findings.map((f) => f.title)).toEqual([
      'No resilient locator for the button without a name: body > header > nav > button.icon-search',
      'No resilient locator for the link "R$ 19,90": main > ul.cards > li.card:nth-of-type(1) > a',
      'No resilient locator for the button "Add to cart": main > ul.cards > li.card:nth-of-type(1) > button',
      'No resilient locator for the textbox without a name: #specs > input.qty',
      'No resilient locator for the link "Learn more": #\\:r1\\:',
    ]);
    expect(findings.map((f) => f.severity)).toEqual(['info', 'info', 'info', 'info', 'info']);
    expect(findings[0]?.recommendation).toBe(
      'Add data-testid="nav-unnamed-button" and find it with page.getByTestId(\'nav-unnamed-button\'). Give it an accessible name first: it fixes the experience and makes a role locator possible.',
    );
    expect(findings[1]?.description).toContain("page.getByRole('link', { name: 'R$ 19,90', exact: true })");
    expect(findings[4]?.description).toContain('Its id is generated by a framework');
    // In a list without a test ID, the fix is the list's one test ID, filtered by the item: never the price.
    expect(findings[1]?.recommendation).toBe(
      "Its list repeats it in every item. Add data-testid=\"card\" to every item of body > main > ul.cards > li.card, the same on all, and find it within its item: page.getByTestId('card').filter({ hasText: 'Blue mug' }).getByRole('link').",
    );
    expect(findings[2]?.evidence[1]).toEqual({
      kind: 'note',
      text: "Suggested locator: page.getByTestId('card').filter({ hasText: 'Blue mug' }).getByRole('button', { name: 'Add to cart' })",
    });
  });

  it("leaves a list's controls to the repeated items check when it runs", () => {
    const { findings } = analyzeLocators(capture(), { itemsChecked: true });
    expect(findings.map((f) => f.title)).not.toContain(
      'No resilient locator for the button "Add to cart": main > ul.cards > li.card:nth-of-type(1) > button',
    );
    expect(findings).toHaveLength(3);
  });

  it('gives an element its own test ID when its list already has one', () => {
    // The item's test ID is there, yet the element is weak within it, say for lack of a heading to filter by.
    const inTagged: Element = {
      tag: 'button',
      selector: 'li.card > button',
      role: 'button',
      name: 'Save',
      group: 0,
      weakness: 'not-unique',
    };
    const testability = {
      ...TESTABILITY,
      elements: [inTagged],
      total: 1,
      checked: 1,
      groups: [{ selector: 'ul > li.card', count: 3, testId: 'card' }],
    };
    const { findings } = analyzeLocators(capture({ testability }), { itemsChecked: true });
    expect(findings.map((f) => f.recommendation)).toEqual([
      'Add data-testid="save-button" and find it with page.getByTestId(\'save-button\').',
    ]);
  });

  it('passes when every element has one, and does not apply to a page without controls', () => {
    const resilient = { ...TESTABILITY, elements: ELEMENTS.slice(0, 1), total: 1, checked: 1 };
    expect(analyzeLocators(capture({ testability: resilient })).report.status).toBe('passed');
    const none = { ...TESTABILITY, elements: [], total: 0, checked: 0, groups: [] };
    expect(analyzeLocators(capture({ testability: none })).report.status).toBe('not-applicable');
  });

  it('asks for distinct names instead of a test ID two elements would share, or the page already uses', () => {
    const learn = (selector: string): Element => ({
      tag: 'a',
      selector,
      role: 'link',
      name: 'Learn more',
      weakness: 'not-unique',
    });
    const [first, second] = locatorProblems([learn('#a'), learn('#b')], { elements: [], groups: [] });
    expect(first?.recommendation).toBe(
      'Other elements share the name "Learn more": give each a name that tells them apart, such as where each link leads (WCAG 2.2 2.4.4), then find it with page.getByRole(\'link\', { name }).',
    );
    expect(second?.evidence).toEqual([{ kind: 'selector', selector: '#b' }]);
    const taken = { ...learn('#c'), weakness: undefined, testId: 'learn-more-link' };
    expect(locatorProblems([learn('#a')], { elements: [taken], groups: [] })[0]?.recommendation).toContain(
      'give each a name',
    );
    expect(locatorProblems([learn('#a')], { elements: [], groups: [] })[0]?.recommendation).toBe(
      'Add data-testid="learn-more-link" and find it with page.getByTestId(\'learn-more-link\').',
    );
  });

  it('builds test IDs from context, purpose and type, never from a price', () => {
    const [, icon, price] = ELEMENTS as [Element, Element, Element];
    expect(suggestTestId(icon)).toBe('nav-unnamed-button');
    expect(suggestTestId(price)).toBe('unnamed-link');
    expect(
      suggestTestId({ ...price, weakness: 'not-unique', name: 'Fale conosco já', landmark: 'contentinfo' }),
    ).toBe('footer-fale-conosco-ja-link');
  });
});

describe('repeated items', () => {
  it('suggests one test ID for a list without one, filtered by an item it holds', () => {
    const { report, findings } = analyzeRepeatedItems(capture());
    expect(report.status).toBe('review');
    expect(findings).toHaveLength(1);
    expect(findings[0]).toMatchObject({
      title: 'The items of the list body > main > ul.cards > li.card share no test ID',
      recommendation:
        "Add data-testid=\"card\" to every item, the same on all, and pick one by its content: page.getByTestId('card').filter({ hasText: 'Blue mug' }).",
    });
  });

  it('passes when the items share one, and does not apply without lists', () => {
    const tagged = { ...TESTABILITY, groups: [{ selector: 'ul > li', count: 3, testId: 'product-card' }] };
    expect(analyzeRepeatedItems(capture({ testability: tagged })).report.status).toBe('passed');
    expect(analyzeRepeatedItems(capture({ testability: { ...TESTABILITY, groups: [] } })).report.status).toBe(
      'not-applicable',
    );
  });

  it('names the test ID after the class the team gave the items', () => {
    expect(itemTestId({ selector: 'main > ul.cards > li.product-tile', count: 3 })).toBe('product-tile');
    expect(itemTestId({ selector: 'main > ul > li', count: 3 })).toBe('list-item');
  });
});

describe('links to parts of the page', () => {
  it('fails on each link whose target is missing', () => {
    const document = { ...DOCUMENT, fragmentLinks: 3, missingTargets: [{ to: '#reviews', name: 'reviews' }] };
    const { report, findings } = analyzeFragments(capture({ document }));
    expect(report.status).toBe('failed');
    expect(findings[0]).toMatchObject({
      title: 'The link "reviews" points to #reviews, which the page lacks',
      recommendation: 'Give the section it means id="reviews", or point the link at the id the section has.',
    });
  });

  it('passes with every target present, and does not apply without such links', () => {
    expect(analyzeFragments(capture({ document: { ...DOCUMENT, fragmentLinks: 2 } })).report.status).toBe(
      'passed',
    );
    expect(analyzeFragments(capture()).report.status).toBe('not-applicable');
  });
});
