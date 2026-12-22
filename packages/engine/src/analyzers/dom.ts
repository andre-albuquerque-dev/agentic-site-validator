/**
 * The analyzers of the dom agent's core (docs/CHECKS.md, DOM;
 * testability-selectors, semantic-html-aria). Each reads capture A's
 * `testability` and `document`, never a live page; the agent confirms what
 * they find on capture B, the reload, so a locator kept on both survives one.
 *
 * A defect is titled by the element it is in, never by a count, so the same
 * defect on the reload is one finding.
 */
import { requireCheck, type CheckDefinition } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Evidence } from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, obstructed, type Problem } from './conclude.ts';

const checks = {
  names: requireCheck('dom.accessible-names'),
  ids: requireCheck('dom.unique-ids'),
  locators: requireCheck('dom.testable-locators'),
  items: requireCheck('dom.repeated-items'),
  fragments: requireCheck('dom.fragment-targets'),
};

type Testability = NonNullable<CaptureData['testability']>;
type Element = Testability['elements'][number];
type Group = Testability['groups'][number];

const selector = (css: string, snippet?: string): Evidence => ({
  kind: 'selector',
  selector: css,
  ...(snippet ? { snippet } : {}),
});

/** The capture's testability facts, or the result when the check cannot be judged without them. */
function factsOf(check: CheckDefinition, capture: CaptureData): Testability | Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  return (
    capture.testability ??
    inconclusive(check, capture, `capture ${capture.id} could not read the interactive elements`)
  );
}

const isAnalysis = (value: Testability | Analysis): value is Analysis => 'report' in value;

/** How a report names an element: its role and name, or its tag. */
export function describe(el: Element): string {
  const what = el.role ?? el.tag;
  return el.name ? `${what} "${el.name}"` : `${what} without a name`;
}

/**
 * The roles the ARIA snapshot shows without a name, with how many. Playwright
 * computes names as the browser does, so an element the capture's
 * approximation calls unnamed is a defect only if the snapshot agrees.
 */
export function unnamedInSnapshot(aria: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (const [, role] of aria.matchAll(/^\s*- ([a-z]+)(?: \[[^\]]*\])*:?\s*$/gm)) {
    if (role) counts.set(role, (counts.get(role) ?? 0) + 1);
  }
  return counts;
}

const NAME_FIX: Record<string, string> = {
  textbox: 'a visible <label> tied to the field',
  searchbox: 'a visible <label> tied to the field',
  combobox: 'a visible <label> tied to the field',
  link: 'link text, or an aria-label when it shows only an icon',
  button: 'text, or an aria-label when it shows only an icon',
};

export function analyzeAccessibleNames(capture: CaptureData): Analysis {
  const check = checks.names;
  const facts = factsOf(check, capture);
  if (isAnalysis(facts)) return facts;
  const snapshot = capture.dom.aria === '' ? undefined : unnamedInSnapshot(capture.dom.aria);
  const left = new Map(snapshot);
  const unnamed = facts.elements.filter((el) => {
    if (el.weakness !== 'no-name' || el.role === undefined) return false;
    if (!snapshot) return true;
    const n = left.get(el.role) ?? 0;
    left.set(el.role, n - 1);
    return n > 0;
  });
  const problems = unnamed.map((el): Problem => {
    const role = el.role ?? el.tag;
    return {
      title: `A ${role} has no accessible name: ${el.selector}`,
      description: `Screen readers announce this ${role} without saying what it is or does, and voice control cannot reach it by name.`,
      recommendation: `Give it ${NAME_FIX[role] ?? 'an accessible name, such as an aria-label'}. The same name lets tests find it with getByRole.`,
      evidence: [selector(el.selector)],
    };
  });
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'interactive elements without a name', value: unnamed.length, unit: 'count' },
      { name: 'interactive elements', value: facts.total, unit: 'count' },
    ],
  });
}

export function analyzeUniqueIds(capture: CaptureData): Analysis {
  const check = checks.ids;
  const facts = factsOf(check, capture);
  if (isAnalysis(facts)) return facts;
  const problems = facts.duplicateIds.map(({ id, referenced }): Problem => ({
    title: `The id "${id}" is used by more than one element`,
    description: referenced
      ? 'A label, an ARIA attribute or a link points at this id, and only the first element answers: the others lose their name or description, and a test that uses the id finds the wrong one.'
      : 'Nothing points at it yet, but a script or a test that looks it up gets only the first element.',
    recommendation: `Give each element its own id${referenced ? ', and point each label or ARIA attribute at the right one' : ''}.`,
    evidence: [selector(`[id="${id}"]`)],
    ...(referenced ? {} : { severity: 'minor' as const }),
  }));
  return conclude(check, capture, {
    problems,
    measurements: [{ name: 'duplicate ids', value: facts.duplicateIdsTotal, unit: 'count' }],
  });
}

const TESTID_TYPE: Record<string, string> = {
  textbox: 'input',
  searchbox: 'search-input',
  combobox: 'select',
  spinbutton: 'input',
  checkbox: 'checkbox',
  radio: 'radio',
  link: 'link',
  button: 'button',
  tab: 'tab',
};
const CONTEXT: Record<string, string> = {
  navigation: 'nav',
  banner: 'header',
  contentinfo: 'footer',
  complementary: 'sidebar',
  dialog: 'dialog',
  search: 'search',
};

const slug = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s-]/g, ' ')
    .trim()
    .split(/[\s-]+/)
    .slice(0, 3)
    .join('-');

/** A test ID built from context, purpose and type (testability-selectors), such as `footer-contact-link`. */
export function suggestTestId(el: Element): string {
  const context = el.landmark ? CONTEXT[el.landmark] : undefined;
  const purpose = slug(el.weakness === 'volatile' ? '' : el.name) || slug(el.id ?? '') || 'unnamed';
  const type = TESTID_TYPE[el.role ?? ''] ?? el.tag;
  return [context, purpose, type].filter(Boolean).join('-');
}

const WEAKNESS: Record<NonNullable<Element['weakness']>, string> = {
  'no-name': 'It has no accessible name, so no role locator can find it.',
  'not-unique':
    'Its name is shared with other elements, even within its landmark, so a role locator finds more than one.',
  volatile:
    'Only its name finds it, and the name holds content that changes, such as a price, a date or a count.',
};

/** A string as Playwright code writes it. */
const q = (s: string) => `'${s.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;

interface Advice {
  recommendation: string;
  /** The locator a test would use once the advice is followed. */
  locator?: string;
}

function locatorProblem(el: Element, advice: Advice): Problem {
  const today = `${el.weakness ? WEAKNESS[el.weakness] : ''} Today a test would need ${el.locator ?? `the CSS path ${el.selector}`}, which breaks when the ${el.locator ? 'content' : 'layout'} changes.`;
  const generated = el.generatedId ? ' Its id is generated by a framework and changes between builds.' : '';
  const evidence: Evidence[] = [selector(el.selector)];
  if (advice.locator) evidence.push({ kind: 'note', text: `Suggested locator: ${advice.locator}` });
  return {
    title: `No resilient locator for the ${describe(el)}: ${el.selector}`,
    description: `${today}${generated}`,
    recommendation: advice.recommendation,
    evidence,
  };
}

function testIdAdvice(el: Element, testId: string): Advice {
  const locator = `page.getByTestId(${q(testId)})`;
  const named =
    el.weakness === 'no-name'
      ? ' Give it an accessible name first: it fixes the experience and makes a role locator possible.'
      : '';
  return { recommendation: `Add data-testid="${testId}" and find it with ${locator}.${named}`, locator };
}

/** For an element of a list without a test ID: the list's one test ID, filtered by the item's content. */
function listAdvice(el: Element, group: Group): Advice {
  const testId = itemTestId(group);
  const byName = el.role && el.name && el.weakness !== 'volatile';
  const inner = el.role
    ? `getByRole(${q(el.role)}${byName ? `, { name: ${q(el.name)} }` : ''})`
    : `locator(${q(el.tag)})`;
  const filter = el.itemText ? `.filter({ hasText: ${q(el.itemText)} })` : '';
  const locator = `page.getByTestId(${q(testId)})${filter}.${inner}`;
  return {
    recommendation: `Its list repeats it in every item. Add data-testid="${testId}" to every item of ${group.selector}, the same on all, and find it within its item: ${locator}.`,
    locator,
  };
}

/** When a test ID would not tell the element apart from another weak one, what to fix instead. */
function distinctAdvice(el: Element): Advice {
  const role = el.role ?? el.tag;
  if (el.weakness === 'not-unique' && el.name) {
    const purpose = role === 'link' ? ', such as where each link leads (WCAG 2.2 2.4.4)' : '';
    return {
      recommendation: `Other elements share the name "${el.name}": give each a name that tells them apart${purpose}, then find it with page.getByRole(${q(role)}, { name }).`,
    };
  }
  if (el.weakness === 'no-name') {
    return {
      recommendation: `Give it an accessible name that says what it does, then find it with page.getByRole(${q(role)}, { name }).`,
    };
  }
  return {
    recommendation:
      'Add a data-testid that says what it is, not what it shows, and that no other element on the page has.',
  };
}

/**
 * The problems of the weak elements. An element of a list without a test ID
 * gets the list's; any other gets its own test ID, unless that ID would not
 * be unique: another weak element would get it, or the page already uses it.
 */
export function locatorProblems(
  weak: readonly Element[],
  facts: Pick<Testability, 'elements' | 'groups'>,
): Problem[] {
  const ids = weak.map(suggestTestId);
  const taken = new Set(facts.elements.flatMap((el) => (el.testId ? [el.testId] : [])));
  const shared = (id: string) => taken.has(id) || ids.filter((other) => other === id).length > 1;
  return weak.map((el, i) => {
    const group = el.group === undefined ? undefined : facts.groups[el.group];
    if (group && !group.testId) return locatorProblem(el, listAdvice(el, group));
    const id = ids[i] ?? '';
    return locatorProblem(el, shared(id) ? distinctAdvice(el) : testIdAdvice(el, id));
  });
}

/**
 * The share of shown interactive elements with a resilient locator. With the
 * repeated items check planned, elements of a list without a test ID are left
 * to it: one test ID for the list fixes them all.
 */
export function analyzeLocators(capture: CaptureData, { itemsChecked = false } = {}): Analysis {
  const check = checks.locators;
  const facts = factsOf(check, capture);
  if (isAnalysis(facts)) return facts;
  if (facts.checked === 0 && facts.total > 0)
    return inconclusive(
      check,
      capture,
      'no locator could be tried: the page replaces what the test tool needs',
    );
  if (facts.checked === 0) return notApplicable(check, capture, 'the page shows no interactive element');
  const resilient = facts.elements.slice(0, facts.checked).filter((el) => el.locator && !el.weakness).length;
  const pct = Math.round((resilient / facts.checked) * 1000) / 10;
  const listed = (el: Element) => itemsChecked && el.group !== undefined && !facts.groups[el.group]?.testId;
  const weak = facts.elements.filter((el) => el.weakness && !listed(el));
  return conclude(check, capture, {
    value: pct,
    problems: locatorProblems(weak, facts),
    measurements: [
      { name: 'interactive elements with a resilient locator', value: resilient, unit: 'count' },
      { name: 'interactive elements checked', value: facts.checked, unit: 'count' },
    ],
  });
}

/** The test ID a list's items could share: their first class, as the team named them, or `list-item`. */
export function itemTestId(group: Group): string {
  const cls = /> [a-z0-9]+\.([\w-]+)$/.exec(group.selector)?.[1];
  return slug(cls ?? '') || 'list-item';
}

export function analyzeRepeatedItems(capture: CaptureData): Analysis {
  const check = checks.items;
  const facts = factsOf(check, capture);
  if (isAnalysis(facts)) return facts;
  if (facts.groups.length === 0)
    return notApplicable(check, capture, 'the page shows no list of repeated items');
  const problems = facts.groups.flatMap((group, index): Problem[] => {
    if (group.testId) return [];
    const testId = itemTestId(group);
    const sample = facts.elements.find((el) => el.group === index && el.itemText)?.itemText;
    const filter = sample ? `.filter({ hasText: '${sample}' })` : '';
    return [
      {
        title: `The items of the list ${group.selector} share no test ID`,
        description: `Its controls repeat from item to item, so a test can only tell them apart by position, which breaks when the list changes order or length.`,
        recommendation: `Add data-testid="${testId}" to every item, the same on all, and pick one by its content: page.getByTestId('${testId}')${filter}.`,
        evidence: [selector(group.selector)],
      },
    ];
  });
  return conclude(check, capture, {
    problems,
    measurements: [{ name: 'repeated lists', value: facts.groups.length, unit: 'count' }],
  });
}

export function analyzeFragments(capture: CaptureData): Analysis {
  const check = checks.fragments;
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const doc = capture.document;
  if (!doc) return inconclusive(check, capture, `capture ${capture.id} could not read the document`);
  if (doc.fragmentLinks === 0)
    return notApplicable(check, capture, 'the page has no link to a part of itself');
  const problems = doc.missingTargets.map(({ to, name }): Problem => ({
    title: `The link "${name}" points to ${to}, which the page lacks`,
    description: 'Following it does nothing: the browser finds no element with that id or name to scroll to.',
    recommendation: `Give the section it means id="${to.slice(1)}", or point the link at the id the section has.`,
    evidence: [selector(`a[href$="${to}"]`)],
  }));
  return conclude(check, capture, {
    problems,
    measurements: [{ name: 'links to a part of the page', value: doc.fragmentLinks, unit: 'count' }],
  });
}
