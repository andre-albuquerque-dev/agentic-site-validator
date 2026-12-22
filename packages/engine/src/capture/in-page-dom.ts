/**
 * What a capture reads inside the page for the dom agent: the interactive
 * elements with what a test could find them by (testability-selectors), the
 * ids used more than once, and the document's head, headings, structured data
 * and links within the page (semantic-html-aria, seo).
 *
 * The roles and names read here are an approximation of what the browser
 * computes. They only propose locators: testability.ts tries each one with
 * Playwright's own engine, so a wrong guess costs a candidate, never a claim.
 *
 * Probes and helpers follow in-page-layout.ts: each helper is self-contained
 * and calls only the helpers passed to it.
 */
import { LAYOUT_HELPERS, type Helpers } from './in-page-layout.ts';

/** What a locator is built from, in the order testability-selectors ranks them. */
export interface Candidates {
  role?: string;
  name: string;
  label?: string;
  placeholder?: string;
  testId?: string;
  title?: string;
  /** An id that is not generated, for a CSS locator. */
  id?: string;
  /** The landmark the element sits in, as a role, to tell apart elements with the same name. */
  landmark?: string;
}

export interface InventoryElement extends Candidates {
  tag: string;
  selector: string;
  /** Its id looks generated, such as `:r1:` or `ember123`. */
  generatedId?: true;
  /** The list item it belongs to, as an index into `groups`. */
  group?: number;
  /** The text that tells its item apart from the others, for a filter. */
  itemText?: string;
}

export interface RepeatedGroup {
  /** The items, as a selector for one of them within the list. */
  selector: string;
  count: number;
  /** The test ID every item shares, when they do. */
  testId?: string;
}

export interface DuplicateId {
  id: string;
  count: number;
  /** A label, an ARIA attribute or a link points at it, so the duplicate changes what it means. */
  referenced: boolean;
}

export interface Inventory {
  elements: InventoryElement[];
  /** Shown interactive elements, before the cap. */
  total: number;
  /** Interactive elements not shown, such as a closed menu's links: stage 7c opens them. */
  hidden: number;
  groups: RepeatedGroup[];
  duplicateIds: DuplicateId[];
  duplicateIdsTotal: number;
}

export interface InventoryArgs {
  max: number;
  maxGroups: number;
  maxIds: number;
  textMax: number;
  /** Source of the regular expression that tells a generated id. */
  generated: string;
  /** The global key under which the elements are kept for testability.ts. */
  key: string;
  /** The global key of the elements shown before (markShown): only the others are read, then marked. */
  seen?: string;
}

export interface DomHelpers extends Helpers {
  roleOf(element: Element, h: DomHelpers): string | undefined;
  fieldRole(element: Element): string | undefined;
  nameOf(element: Element, h: DomHelpers): string;
  fieldNames(input: HTMLInputElement, h: DomHelpers): string[];
  contentName(element: Element, h: DomHelpers): string;
  partName(part: Element, h: DomHelpers): string;
  labelOf(element: Element): string | undefined;
  landmarkOf(element: Element): string | undefined;
  signOf(element: Element): string;
  itemOf(element: Element, h: DomHelpers): Element | undefined;
  itemLike(element: Element): boolean;
  groupOf(item: Element, groups: FoundGroup[], max: number, h: DomHelpers): number;
  candidatesOf(element: Element, args: InventoryArgs, h: DomHelpers): InventoryElement;
  duplicateIds(max: number): { list: DuplicateId[]; total: number };
  unseen(shown: Element[], key: string | undefined): Element[];
}

/** A list of repeated items while the probe reads it, with the element that holds them. */
export interface FoundGroup extends RepeatedGroup {
  parent: Element;
}

/** The element's role: its `role` attribute, or the one HTML gives its tag (HTML-AAM), for the elements read here. */
export function roleOf(element: Element, h: DomHelpers): string | undefined {
  const explicit = element.getAttribute('role')?.trim().split(/\s+/)[0];
  if (explicit) return explicit;
  switch (element.tagName) {
    case 'A':
      return element.hasAttribute('href') ? 'link' : undefined;
    case 'BUTTON':
      return 'button';
    case 'TEXTAREA':
      return 'textbox';
    default:
      return h.fieldRole(element);
  }
}

/** The role of a `select` or an `input`, by its kind. */
export function fieldRole(element: Element): string | undefined {
  if (element instanceof HTMLSelectElement)
    return element.multiple || element.size > 1 ? 'listbox' : 'combobox';
  if (!(element instanceof HTMLInputElement)) return undefined;
  // Inside the probe: the page has no module constants.
  const byType: Record<string, string | undefined> = {
    button: 'button',
    submit: 'button',
    reset: 'button',
    image: 'button',
    checkbox: 'checkbox',
    radio: 'radio',
    range: 'slider',
    number: 'spinbutton',
    search: 'searchbox',
  };
  return byType[element.type] ?? (element.hasAttribute('list') ? 'combobox' : 'textbox');
}

/** The name a part of the content gives: its `aria-label`, an image's `alt`, or its own content; nothing when hidden. */
export function partName(part: Element, h: DomHelpers): string {
  if (part.getAttribute('aria-hidden') === 'true') return '';
  if (part instanceof HTMLElement && part.hidden) return '';
  const own = part.getAttribute('aria-label') ?? (part.tagName === 'IMG' ? part.getAttribute('alt') : null);
  return ` ${own ?? h.contentName(part, h)} `;
}

/** The text of an element's content, as an accessible name. */
export function contentName(element: Element, h: DomHelpers): string {
  let text = '';
  for (const node of element.childNodes) {
    if (node.nodeType === Node.TEXT_NODE) text += node.textContent ?? '';
    else if (node instanceof Element) text += h.partName(node, h);
  }
  return text;
}

/** The text of the labels a form field has. */
export function labelOf(element: Element): string | undefined {
  const labels = (element as HTMLInputElement).labels;
  if (!labels || labels.length === 0) return undefined;
  return [...labels].map((l) => l.textContent).join(' ');
}

/** A field's names, in accname's order after ARIA: its labels, a button's value, an image's `alt`, `title` and `placeholder`. */
export function fieldNames(input: HTMLInputElement, h: DomHelpers): string[] {
  const value = /^(button|submit|reset)$/.test(input.type) ? input.value : '';
  const alt = input.type === 'image' ? (input.getAttribute('alt') ?? '') : '';
  const title = input.getAttribute('title') ?? '';
  return [h.labelOf(input) ?? '', value, alt, title, input.getAttribute('placeholder') ?? ''];
}

/**
 * An approximation of the accessible name (accname): `aria-labelledby`,
 * `aria-label`, then a field's own names, or the content and `title` of
 * other elements.
 */
export function nameOf(element: Element, h: DomHelpers): string {
  const ids = element.getAttribute('aria-labelledby')?.trim().split(/\s+/) ?? [];
  const byIds = ids.map((id) => document.getElementById(id)?.textContent ?? '').join(' ');
  const field = /^(INPUT|SELECT|TEXTAREA)$/.test(element.tagName);
  const rest = field
    ? h.fieldNames(element as HTMLInputElement, h)
    : [h.contentName(element, h), element.getAttribute('title') ?? ''];
  const name = [byIds, element.getAttribute('aria-label') ?? '', ...rest].find((s) => s.trim() !== '') ?? '';
  return name.replace(/\s+/g, ' ').trim();
}

/** The nearest landmark around the element, as a role. */
export function landmarkOf(element: Element): string | undefined {
  const roles: Record<string, string | undefined> = {
    NAV: 'navigation',
    HEADER: 'banner',
    FOOTER: 'contentinfo',
    MAIN: 'main',
    ASIDE: 'complementary',
    DIALOG: 'dialog',
  };
  const explicit = /^(navigation|banner|contentinfo|main|complementary|dialog|region|search)$/;
  for (let el = element.parentElement; el && el !== document.body; el = el.parentElement) {
    const role = el.getAttribute('role') ?? '';
    if (explicit.test(role)) return role;
    const implicit = roles[el.tagName];
    if (implicit) return implicit;
  }
  return undefined;
}

/** What tells items of one list apart from other children: the tag and the first class. */
export function signOf(element: Element): string {
  return `${element.tagName}.${element.classList[0] ?? ''}`;
}

/**
 * The repeated item the element belongs to, such as a product card: an
 * ancestor with at least two siblings alike, that holds a heading, or an
 * image and text. Links in a navigation are a menu, not items.
 */
export function itemOf(element: Element, h: DomHelpers): Element | undefined {
  if (element.closest('nav, [role="navigation"]')) return undefined;
  let el = element;
  for (let depth = 0; depth < 6 && el.parentElement && el !== document.body; depth++) {
    const parent: Element = el.parentElement;
    const sign = h.signOf(el);
    const alike = [...parent.children].filter((s) => h.signOf(s) === sign).length;
    if (alike >= 3 && h.itemLike(el)) return el;
    el = parent;
  }
  return undefined;
}

/** Whether an element looks like a card: a heading, or an image with text beside it, not an icon link alone. */
export function itemLike(element: Element): boolean {
  if (element.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]')) return true;
  return element.querySelector('img') !== null && element.textContent.trim() !== '';
}

/** The index of the item's list in `groups`, adding it while there is room; -1 past the cap. */
export function groupOf(item: Element, groups: FoundGroup[], max: number, h: DomHelpers): number {
  const parent = item.parentElement;
  if (!parent) return -1;
  const known = groups.findIndex((g) => g.parent === parent);
  if (known >= 0 || groups.length >= max) return known;
  const sign = h.signOf(item);
  const items = [...parent.children].filter((s) => h.signOf(s) === sign);
  const ids = new Set(items.map((s) => s.getAttribute('data-testid')));
  const shared = ids.size === 1 ? [...ids][0] : null;
  const cls = item.classList[0];
  const selector = `${h.selectorOf(parent)} > ${item.tagName.toLowerCase()}${cls ? `.${CSS.escape(cls)}` : ''}`;
  groups.push({ parent, selector, count: items.length, ...(shared ? { testId: shared } : {}) });
  return groups.length - 1;
}

/** What a test could find the element by. */
export function candidatesOf(element: Element, args: InventoryArgs, h: DomHelpers): InventoryElement {
  const clip = (s: string | null | undefined) =>
    s ? s.replace(/\s+/g, ' ').trim().slice(0, args.textMax) : '';
  const role = h.roleOf(element, h);
  const id = element.id;
  const generated = id !== '' && new RegExp(args.generated, 'i').test(id);
  const entries: [string, string | undefined][] = [
    ['role', role],
    ['label', clip(h.labelOf(element))],
    ['placeholder', clip(element.getAttribute('placeholder'))],
    ['testId', clip(element.getAttribute('data-testid'))],
    ['title', clip(element.getAttribute('title'))],
    ['id', generated ? '' : id],
    ['landmark', h.landmarkOf(element)],
  ];
  return {
    tag: element.tagName.toLowerCase(),
    selector: h.selectorOf(element),
    name: clip(h.nameOf(element, h)),
    ...Object.fromEntries(entries.filter(([, v]) => v !== undefined && v !== '')),
    ...(generated ? { generatedId: true as const } : {}),
  };
}

/** The elements not marked as seen under `key`, which are marked now; all of them without a key. */
export function unseen(shown: Element[], key: string | undefined): Element[] {
  if (key === undefined) return shown;
  const seen = (globalThis as Record<symbol, WeakSet<Element> | undefined>)[Symbol.for(key)];
  if (!seen) return shown;
  const fresh = shown.filter((el) => !seen.has(el));
  for (const el of fresh) seen.add(el);
  return fresh;
}

/** Marks the shown interactive elements as seen, under `key`, before the interactions open anything. */
export function markShown(args: { interactive: string; key: string }, h: DomHelpers): void {
  const seen = new WeakSet<Element>();
  for (const el of document.querySelectorAll(args.interactive)) if (h.isShown(el)) seen.add(el);
  (globalThis as Record<symbol, unknown>)[Symbol.for(args.key)] = seen;
}

/** Ids that more than one element has, and whether anything refers to them. */
export function duplicateIds(max: number): { list: DuplicateId[]; total: number } {
  const counts = new Map<string, number>();
  for (const el of document.querySelectorAll('[id]')) counts.set(el.id, (counts.get(el.id) ?? 0) + 1);
  const refs = new Set<string>();
  const attrs = [
    'for',
    'aria-labelledby',
    'aria-describedby',
    'aria-controls',
    'aria-owns',
    'aria-activedescendant',
  ];
  for (const el of document.querySelectorAll(attrs.map((a) => `[${a}]`).join(', '))) {
    for (const attr of attrs) for (const ref of (el.getAttribute(attr) ?? '').split(/\s+/)) refs.add(ref);
  }
  for (const a of document.querySelectorAll('a[href^="#"]'))
    refs.add((a.getAttribute('href') ?? '').slice(1));
  const list = [...counts].filter(([id, n]) => id !== '' && n > 1);
  return {
    list: list
      .slice(0, max)
      .map(([id, count]) => ({ id: id.slice(0, 100), count, referenced: refs.has(id) })),
    total: list.length,
  };
}

const INTERACTIVE =
  'a[href], button, input:not([type="hidden"]), select, textarea, [role="button"], [role="link"], [role="tab"], [role="menuitem"], [role="checkbox"], [role="switch"], [tabindex]:not([tabindex="-1"])';

/**
 * The shown interactive elements with their candidates and repeated items. The
 * elements are kept under `args.key` for testability.ts to try locators against.
 */
export function readInventory(args: InventoryArgs & { interactive: string }, h: DomHelpers): Inventory {
  const all = [...document.querySelectorAll(args.interactive)];
  const shown = h.unseen(
    all.filter((el) => h.isShown(el)),
    args.seen,
  );
  const kept = shown.slice(0, args.max);
  (globalThis as Record<symbol, unknown>)[Symbol.for(args.key)] = kept;
  const groups: FoundGroup[] = [];
  const elements = kept.map((el) => {
    const facts = h.candidatesOf(el, args, h);
    const item = h.itemOf(el, h);
    const index = item ? h.groupOf(item, groups, args.maxGroups, h) : -1;
    if (!item || index < 0) return facts;
    const heading = item.querySelector('h1, h2, h3, h4, h5, h6, [role="heading"]') ?? item;
    const itemText = heading.textContent.replace(/\s+/g, ' ').trim().slice(0, args.textMax);
    return { ...facts, group: index, ...(itemText ? { itemText } : {}) };
  });
  const ids = h.duplicateIds(args.maxIds);
  return {
    elements,
    total: shown.length,
    hidden: all.length - shown.length,
    groups: groups.map((g) => ({
      selector: g.selector,
      count: g.count,
      ...(g.testId ? { testId: g.testId } : {}),
    })),
    duplicateIds: ids.list,
    duplicateIdsTotal: ids.total,
  };
}

export const DOM_HELPERS: DomHelpers = {
  ...LAYOUT_HELPERS,
  roleOf,
  fieldRole,
  nameOf,
  fieldNames,
  contentName,
  partName,
  labelOf,
  landmarkOf,
  signOf,
  itemOf,
  itemLike,
  groupOf,
  candidatesOf,
  duplicateIds,
  unseen,
};

export const INTERACTIVE_SELECTOR = INTERACTIVE;

export interface DocumentFacts {
  lang?: string;
  title?: string;
  description?: string;
  canonical: string[];
  robots?: string;
  hreflang: { lang: string; href: string }[];
  /** Headings in document order, without the hidden ones. */
  headings: { level: number; text: string }[];
  headingsTotal: number;
  /** Each JSON-LD block: whether it parses, and the types it declares. Never its content. */
  structuredData: { valid: boolean; types: string[]; error?: string }[];
  /** Links within the page whose target does not exist. */
  missingTargets: { to: string; name: string }[];
  fragmentLinks: number;
  ogImage?: string;
}

export interface DocumentArgs {
  textMax: number;
  maxHeadings: number;
  maxBlocks: number;
  maxLinks: number;
}

/** The JSON-LD types a parsed block declares, in `@type` or in its `@graph`. */
function typesOf(value: unknown): string[] {
  const nodes: unknown[] = Array.isArray(value) ? value : [value];
  const graph = nodes.flatMap((n) =>
    n && typeof n === 'object' && Array.isArray((n as { '@graph'?: unknown })['@graph'])
      ? (n as { '@graph': unknown[] })['@graph']
      : [n],
  );
  return graph.flatMap((n) => {
    const type = n && typeof n === 'object' ? (n as { '@type'?: unknown })['@type'] : undefined;
    return (Array.isArray(type) ? type : [type]).filter((t): t is string => typeof t === 'string');
  });
}

/** Whether a JSON-LD block parses, and the types it declares; never its content. */
function blockFacts(
  script: Element,
  textMax: number,
  h: DocumentHelpers,
): { valid: boolean; types: string[]; error?: string } {
  try {
    return { valid: true, types: h.typesOf(JSON.parse(script.textContent)).slice(0, 10) };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return { valid: false, types: [], error: message.replace(/\s+/g, ' ').trim().slice(0, textMax) };
  }
}

type DocumentHelpers = DomHelpers & { typesOf: typeof typesOf; blockFacts: typeof blockFacts };

/** The head's metadata, the heading outline, JSON-LD validity and links within the page (seo, semantic-html-aria). */
export function readDocument(args: DocumentArgs, h: DocumentHelpers): DocumentFacts {
  const clip = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim().slice(0, args.textMax);
  const meta = (name: string) =>
    document.querySelector(`meta[name="${name}" i]`)?.getAttribute('content') ?? undefined;
  const lang = document.documentElement.getAttribute('lang');
  const headingEls = [...document.querySelectorAll('h1, h2, h3, h4, h5, h6, [role="heading"]')].filter(
    (el) => el.closest('[aria-hidden="true"]') === null && el.checkVisibility(),
  );
  const blocks = [...document.querySelectorAll('script[type="application/ld+json"]')];
  const links = [...document.querySelectorAll<HTMLAnchorElement>('a[href*="#"]')].filter(
    (a) =>
      a.hash.length > 1 &&
      !/^#[!/]/.test(a.hash) &&
      a.pathname === location.pathname &&
      a.host === location.host,
  );
  const exists = (hash: string) => {
    const id = decodeURIComponent(hash.slice(1));
    return id === 'top' || document.getElementById(id) !== null || document.getElementsByName(id).length > 0;
  };
  const missing = links.filter((a) => !exists(a.hash));
  const title = clip(document.title);
  const description = meta('description');
  const robots = meta('robots');
  const ogImage = document.querySelector('meta[property="og:image" i]')?.getAttribute('content') ?? undefined;
  return {
    ...(lang === null ? {} : { lang: clip(lang) }),
    ...(title ? { title } : {}),
    ...(description === undefined ? {} : { description: clip(description) }),
    canonical: [...document.querySelectorAll('link[rel~="canonical" i]')].map((l) =>
      clip(l.getAttribute('href')),
    ),
    ...(robots === undefined ? {} : { robots: clip(robots) }),
    hreflang: [...document.querySelectorAll('link[rel~="alternate" i][hreflang]')]
      .slice(0, args.maxLinks)
      .map((l) => ({ lang: clip(l.getAttribute('hreflang')), href: clip(l.getAttribute('href')) })),
    headings: headingEls.slice(0, args.maxHeadings).map((el) => {
      const level = Number(el.getAttribute('aria-level') ?? /^H(\d)$/.exec(el.tagName)?.[1] ?? '2');
      // ARIA's default heading level is 2; a level outside 1 to 9 is invalid and falls back to it.
      return {
        level: Number.isInteger(level) && level >= 1 && level <= 9 ? level : 2,
        text: clip(el.textContent),
      };
    }),
    headingsTotal: headingEls.length,
    structuredData: blocks.slice(0, args.maxBlocks).map((script) => h.blockFacts(script, args.textMax, h)),
    missingTargets: missing
      .slice(0, args.maxLinks)
      .map((a) => ({ to: clip(a.hash), name: clip(h.nameOf(a, h)) })),
    fragmentLinks: links.length,
    ...(ogImage === undefined ? {} : { ogImage: clip(ogImage) }),
  };
}

export const DOCUMENT_HELPERS: DocumentHelpers = { ...DOM_HELPERS, typesOf, blockFacts };

/** A shown form field, by its markup only (schemas/capture.ts, FormField). */
export interface FormFieldFacts {
  selector: string;
  type: string;
  name: string;
  nameFrom: 'aria' | 'label' | 'title' | 'placeholder' | 'none';
  autocomplete?: string;
  required: boolean;
  markedRequired: boolean;
  hint: string;
}

export interface FormArgs {
  max: number;
  textMax: number;
}

/** Where a field's accessible name comes from, in accname's order. */
function nameSource(field: Element, h: DomHelpers): FormFieldFacts['nameFrom'] {
  const has = (s: string | null | undefined) => (s ?? '').trim() !== '';
  const ids = field.getAttribute('aria-labelledby')?.trim().split(/\s+/) ?? [];
  const byIds = ids.some((id) => has(document.getElementById(id)?.textContent));
  if (byIds || has(field.getAttribute('aria-label'))) return 'aria';
  if (has(h.labelOf(field))) return 'label';
  if (has(field.getAttribute('title'))) return 'title';
  return has(field.getAttribute('placeholder')) ? 'placeholder' : 'none';
}

/** A field's facts: never its value. */
function formField(el: Element, args: FormArgs, h: FormHelpers): FormFieldFacts {
  const clip = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, args.textMax);
  const name = clip(h.nameOf(el, h));
  const label = h.labelOf(el) ?? '';
  const autocomplete = el.getAttribute('autocomplete')?.trim();
  const attr = (a: string) => el.getAttribute(a) ?? '';
  return {
    selector: h.selectorOf(el),
    type: el instanceof HTMLInputElement ? el.type : el.tagName.toLowerCase(),
    name,
    nameFrom: h.nameSource(el, h),
    ...(autocomplete ? { autocomplete: clip(autocomplete).slice(0, 100) } : {}),
    required: el.hasAttribute('required') || attr('aria-required') === 'true',
    markedRequired: /\*|\b(required|obrigat[óo]ri[oa]|obligatori[oa])\b/i.test(`${label} ${name}`),
    hint: clip([attr('name'), el.id, label, attr('placeholder')].join(' ').toLowerCase()),
  };
}

type FormHelpers = DomHelpers & { nameSource: typeof nameSource; formField: typeof formField };

/** The shown text fields, selects and text areas; search fields are the search scenario's. */
export function readForms(args: FormArgs, h: FormHelpers): { fields: FormFieldFacts[]; total: number } {
  const skip = /^(hidden|submit|button|reset|image|checkbox|radio|range|color|file|search)$/;
  const shown = [...document.querySelectorAll('input, select, textarea')].filter(
    (el) =>
      !(el instanceof HTMLInputElement && skip.test(el.type)) &&
      el.getAttribute('role') !== 'searchbox' &&
      h.isShown(el),
  );
  return { fields: shown.slice(0, args.max).map((el) => h.formField(el, args, h)), total: shown.length };
}

export const FORM_HELPERS: FormHelpers = { ...DOM_HELPERS, nameSource, formField };

/** The search field as the typed term left it (schemas/capture.ts, OpenedFacts). */
export interface SearchState {
  selector: string;
  role?: string;
  name: string;
  expanded?: string;
  controlsShown: boolean;
  options: number;
}

/** The focused search field, or the first shown one, with what it tells assistive technology. */
type SearchHelpers = DomHelpers & { popupOf: typeof popupOf };

export function readSearchState(
  args: { fields: string; textMax: number },
  h: SearchHelpers,
): SearchState | null {
  const active = document.activeElement;
  const field =
    active?.matches(args.fields) === true
      ? active
      : [...document.querySelectorAll(args.fields)].find((el) => h.isShown(el));
  if (!field) return null;
  const role = h.roleOf(field, h);
  const expanded = field.getAttribute('aria-expanded');
  return {
    selector: h.selectorOf(field),
    ...(role ? { role } : {}),
    name: h.nameOf(field, h).replace(/\s+/g, ' ').trim().slice(0, args.textMax),
    ...(expanded === null ? {} : { expanded: expanded.slice(0, 10) }),
    ...h.popupOf(field, h),
  };
}

/** Whether the element a field's `aria-controls` or `aria-owns` names shows, and its options. */
export function popupOf(field: Element, h: DomHelpers): { controlsShown: boolean; options: number } {
  const ref = (field.getAttribute('aria-controls') ?? field.getAttribute('aria-owns') ?? '')
    .trim()
    .split(/\s+/)[0];
  const popup = ref ? document.getElementById(ref) : null;
  if (popup === null || !h.isShown(popup)) return { controlsShown: false, options: 0 };
  return { controlsShown: true, options: popup.querySelectorAll('[role="option"]').length };
}

export const SEARCH_HELPERS: SearchHelpers = { ...DOM_HELPERS, popupOf };

/** Removes what a reading kept in the page under a private symbol. */
export function forget(key: string): boolean {
  return Reflect.deleteProperty(globalThis, Symbol.for(key));
}
