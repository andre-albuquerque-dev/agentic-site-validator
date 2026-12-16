/**
 * What a capture keeps for the dom agent (schemas/capture.ts, `testability`
 * and `document`): every shown interactive element with the best locator a
 * test could use, tried against the page with Playwright's own engine, so a
 * locator the report suggests resolves to exactly that element.
 *
 * Candidates follow testability-selectors: role and name, the same within
 * its landmark or list item, label, placeholder, test ID, title and a stable
 * id. A name that holds a price, a date or a count still finds the element
 * today, but breaks when the content changes: it is kept as `volatile`.
 *
 * Nothing in the page is changed: the elements are kept in a global under a
 * private symbol while the locators are tried, and removed after.
 */
import type { Locator, Page, Response } from 'playwright';
import { CAPTURE_LIMITS, type Capture } from '../schemas/capture.ts';
import { runProbeWith } from './in-page-layout.ts';
import {
  DOCUMENT_HELPERS,
  DOM_HELPERS,
  FORM_HELPERS,
  INTERACTIVE_SELECTOR,
  readDocument,
  readForms,
  readInventory,
  type Inventory,
  type InventoryElement,
  type RepeatedGroup,
} from './in-page-dom.ts';

/** Generated ids (testability-selectors): React's `:r1:`, Ember, MUI, Radix and Headless UI ids, long hex or digit runs. */
export const GENERATED_ID =
  /^:r[0-9a-z]*:$|^(ember|mui-|react-|radix-|headlessui-|uid-|rc_|__next)[\w:-]*\d|[0-9a-f]{8,}|\d{4,}/i;
/** Text that changes with content: prices, dates, counts and times. */
export const VOLATILE_TEXT =
  /[$€£¥₹]|R\$|\b\d+[.,]\d{2}\b|\b\d{1,2}[/.-]\d{1,2}([/.-]\d{2,4})?\b|\(\d+\)|\b\d{1,2}:\d{2}\b|^\d+$/;

const KEY = 'asv.testability';
/** Locators tried at once: Playwright pipelines them over one connection. */
const AT_ONCE = 16;
/** The time the locators may take on a huge page; elements past it stay unchecked, and the cap is recorded. */
const BUDGET_MS = 4_000;

export type LocatorKind = 'role' | 'landmark' | 'item' | 'label' | 'placeholder' | 'testId' | 'title' | 'id';
export type Weakness = 'no-name' | 'not-unique' | 'volatile';

interface Candidate {
  kind: LocatorKind;
  code: string;
  build: (page: Page) => Locator;
}

const quote = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
type Role = Parameters<Page['getByRole']>[0];

function roleCode(role: string, name: string): string {
  return `getByRole(${quote(role)}, { name: ${quote(name)}, exact: true })`;
}

/** The candidates for one element, best first; `volatile` names come last, as a fallback. */
export function candidates(
  el: InventoryElement,
  group: RepeatedGroup | undefined,
): { stable: Candidate[]; volatile?: Candidate } {
  const list: Candidate[] = [];
  const { role, name } = el;
  const named = role !== undefined && name !== '';
  const volatile = named && VOLATILE_TEXT.test(name);
  const byRole = (p: Page | Locator) => p.getByRole(role as Role, { name, exact: true });
  if (named && !volatile) {
    list.push({ kind: 'role', code: `page.${roleCode(role, name)}`, build: (p) => byRole(p) });
    const landmark = el.landmark;
    if (landmark) {
      const scope = (p: Page) => p.getByRole(landmark as Role);
      const code = `page.getByRole(${quote(landmark)}).${roleCode(role, name)}`;
      list.push({ kind: 'landmark', code, build: (p) => byRole(scope(p)) });
    }
    const { testId } = group ?? {};
    const itemText = el.itemText;
    if (testId && itemText) {
      const item = (p: Page) => p.getByTestId(testId).filter({ hasText: itemText });
      const code = `page.getByTestId(${quote(testId)}).filter({ hasText: ${quote(itemText)} }).${roleCode(role, name)}`;
      list.push({ kind: 'item', code, build: (p) => byRole(item(p)) });
    }
  }
  pushAttributes(list, el);
  if (!volatile) return { stable: list };
  return {
    stable: list,
    volatile: { kind: 'role', code: `page.${roleCode(role, name)}`, build: (p) => byRole(p) },
  };
}

function pushAttributes(list: Candidate[], el: InventoryElement): void {
  const exact = { exact: true };
  const { label, placeholder, testId, title, id } = el;
  if (label)
    list.push({
      kind: 'label',
      code: `page.getByLabel(${quote(label)}, { exact: true })`,
      build: (p) => p.getByLabel(label, exact),
    });
  if (placeholder) {
    const code = `page.getByPlaceholder(${quote(placeholder)}, { exact: true })`;
    list.push({ kind: 'placeholder', code, build: (p) => p.getByPlaceholder(placeholder, exact) });
  }
  if (testId)
    list.push({
      kind: 'testId',
      code: `page.getByTestId(${quote(testId)})`,
      build: (p) => p.getByTestId(testId),
    });
  if (title)
    list.push({
      kind: 'title',
      code: `page.getByTitle(${quote(title)}, { exact: true })`,
      build: (p) => p.getByTitle(title, exact),
    });
  if (id) {
    const css = `#${cssEscape(id)}`;
    list.push({ kind: 'id', code: `page.locator(${quote(css)})`, build: (p) => p.locator(css) });
  }
}

/** CSS.escape for an id, outside the page. */
export function cssEscape(id: string): string {
  return id.replace(/[^\w-]/g, (c) => `\\${c}`).replace(/^(\d)/, '\\3$1 ');
}

/** Whether the locator finds exactly the element at `index`, and nothing else. */
async function findsOnly(locator: Locator, index: number): Promise<boolean> {
  const hits = await locator
    .evaluateAll((els, key) => {
      const kept = (globalThis as unknown as Record<symbol, Element[] | undefined>)[Symbol.for(key)] ?? [];
      return els.map((e) => kept.indexOf(e));
    }, KEY)
    .catch(() => []);
  return hits.length === 1 && hits[0] === index;
}

export type TestedElement = NonNullable<Capture['testability']>['elements'][number];

async function testElement(
  page: Page,
  el: InventoryElement,
  index: number,
  groups: readonly RepeatedGroup[],
): Promise<TestedElement> {
  const { stable, volatile } = candidates(el, el.group === undefined ? undefined : groups[el.group]);
  const facts = summary(el);
  for (const c of stable) {
    if (await findsOnly(c.build(page), index)) return { ...facts, locator: c.code, via: c.kind };
  }
  if (volatile && (await findsOnly(volatile.build(page), index))) {
    return { ...facts, locator: volatile.code, via: volatile.kind, weakness: 'volatile' };
  }
  return { ...facts, weakness: el.role !== undefined && el.name === '' ? 'no-name' : 'not-unique' };
}

/** What the capture keeps of an element, before its locator. */
function summary(el: InventoryElement): TestedElement {
  const { tag, selector, role, name, landmark, group, itemText, testId, id, generatedId } = el;
  return {
    tag,
    selector,
    name,
    ...defined({ role, landmark, group, itemText, testId, id }),
    ...(generatedId ? { generatedId } : {}),
  };
}

function defined<T extends Record<string, unknown>>(values: T): Partial<T> {
  return Object.fromEntries(Object.entries(values).filter(([, v]) => v !== undefined)) as Partial<T>;
}

export interface TestabilityReading {
  testability: NonNullable<Capture['testability']>;
  document: NonNullable<Capture['document']>;
  forms: NonNullable<Capture['forms']>;
  capsReached: string[];
}

/** The server's HTML larger than this is not read for its text: the page is not a thin shell. */
const SERVER_HTML_MAX = 5 * 1024 ** 2;

/**
 * The characters of text an HTML document holds outside its head, scripts,
 * styles and templates: what a crawler that runs no script reads. Counting
 * needs no parser; tags and entities are only counted out.
 */
export function textChars(html: string): number {
  return html
    .replace(/<head[\s\S]*?<\/head>/i, ' ')
    .replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&#?\w+;/g, 'x')
    .replace(/\s+/g, ' ')
    .trim().length;
}

/** The text in the server's HTML and on the page as it shows; nothing when the response cannot be read. */
export async function textFacts(
  page: Page,
  response: Response | null,
): Promise<{ serverTextChars?: number; renderedTextChars?: number }> {
  const html = await response
    ?.body()
    .then((body) => (body.length > SERVER_HTML_MAX ? undefined : body.toString('utf8')))
    .catch(() => undefined);
  if (html === undefined) return {};
  const rendered = await page.evaluate(() => document.body.innerText.replace(/\s+/g, ' ').trim().length);
  return { serverTextChars: textChars(html), renderedTextChars: rendered };
}

/**
 * The shown interactive elements, each with the best locator that finds only
 * it, until `deadline`; with `seen`, only the ones not shown before
 * (in-page-dom.ts, markShown). Returns the inventory and the elements tried.
 */
export async function testInventory(
  page: Page,
  { deadline, now = Date.now, seen, max = CAPTURE_LIMITS.interactive }: InventoryOptions,
): Promise<{ inventory: Inventory; elements: TestedElement[]; timedOut: boolean }> {
  const inventory = await runProbeWith(page, DOM_HELPERS, readInventory, {
    interactive: INTERACTIVE_SELECTOR,
    max,
    maxGroups: CAPTURE_LIMITS.groups,
    maxIds: CAPTURE_LIMITS.duplicateIds,
    textMax: CAPTURE_LIMITS.text,
    generated: GENERATED_ID.source,
    key: KEY,
    ...(seen ? { seen } : {}),
  });
  const elements: TestedElement[] = [];
  try {
    for (let i = 0; i < inventory.elements.length; i += AT_ONCE) {
      if (now() > deadline) return { inventory, elements, timedOut: true };
      const batch = inventory.elements.slice(i, i + AT_ONCE);
      elements.push(
        ...(await Promise.all(batch.map((el, j) => testElement(page, el, i + j, inventory.groups)))),
      );
    }
  } finally {
    await page
      .evaluate((key) => Reflect.deleteProperty(globalThis, Symbol.for(key)), KEY)
      .catch(() => undefined);
  }
  return { inventory, elements, timedOut: false };
}

interface InventoryOptions {
  deadline: number;
  now?: () => number;
  seen?: string;
  max?: number;
}

/** Reads the inventory, the document and the form fields, and tries each element's locators. */
export async function measureTestability(
  page: Page,
  response: Response | null = null,
  now: () => number = Date.now,
): Promise<TestabilityReading> {
  const caps: string[] = [];
  const { inventory, elements, timedOut } = await testInventory(page, { deadline: now() + BUDGET_MS, now });
  if (inventory.total > CAPTURE_LIMITS.interactive) caps.push('testability: interactive');
  if (timedOut) caps.push('testability: time');
  const forms = await runProbeWith(page, FORM_HELPERS, readForms, {
    max: CAPTURE_LIMITS.formFields,
    textMax: CAPTURE_LIMITS.text,
  });
  if (forms.total > CAPTURE_LIMITS.formFields) caps.push('forms: fields');
  const document = await runProbeWith(page, DOCUMENT_HELPERS, readDocument, {
    textMax: CAPTURE_LIMITS.text,
    maxHeadings: CAPTURE_LIMITS.headings,
    maxBlocks: CAPTURE_LIMITS.structuredData,
    maxLinks: CAPTURE_LIMITS.fragmentLinks,
  });
  return {
    testability: {
      elements,
      total: inventory.total,
      checked: elements.length,
      hidden: inventory.hidden,
      groups: inventory.groups,
      duplicateIds: inventory.duplicateIds,
      duplicateIdsTotal: inventory.duplicateIdsTotal,
    },
    document: { ...document, ...(await textFacts(page, response)) },
    forms,
    capsReached: caps,
  };
}
