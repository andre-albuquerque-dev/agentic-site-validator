/**
 * The dom agent's checks on what the safe interactions open (docs/CHECKS.md,
 * DOM): they read capture I, where the interactions of console's smoke test
 * already ran (ADR-0018), and the agent confirms what they find on capture R,
 * the interactions replayed. No load, click or search term is spent here.
 */
import { requireCheck, type CheckDefinition } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, obstructed, type Problem } from './conclude.ts';
import { locatorProblems } from './dom.ts';

const checks = {
  dynamic: requireCheck('dom.dynamic-locators'),
  search: requireCheck('dom.search-suggestions'),
};

type Opened = NonNullable<CaptureData['opened']>;

/** What the interactions opened, or the result when the check cannot be judged without it. */
function openedOf(check: CheckDefinition, capture: CaptureData): Opened | Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  return (
    capture.opened ??
    inconclusive(check, capture, `capture ${capture.id} could not read what the interactions opened`)
  );
}

const isAnalysis = (value: Opened | Analysis): value is Analysis => 'report' in value;

/** Every element that showed only after an interaction, with the state that showed it. */
export function appeared(
  opened: Opened,
): { label: string; element: Opened['states'][number]['elements'][number] }[] {
  return opened.states.flatMap(({ label, elements }) => elements.map((element) => ({ label, element })));
}

export function analyzeDynamicLocators(capture: CaptureData): Analysis {
  const check = checks.dynamic;
  const opened = openedOf(check, capture);
  if (isAnalysis(opened)) return opened;
  const all = appeared(opened);
  if (all.length === 0) {
    return notApplicable(check, capture, 'the safe interactions showed no control that was hidden before');
  }
  const weak = all.filter(({ element }) => element.weakness);
  const elements = all.map(({ element }) => element);
  const problems = locatorProblems(
    weak.map(({ element }) => element),
    { elements, groups: [] },
  ).map((problem, i): Problem => ({
    ...problem,
    evidence: [...problem.evidence, { kind: 'note', text: `It shows after: ${weak[i]?.label ?? ''}` }],
  }));
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'controls that showed after an interaction', value: all.length, unit: 'count' },
      {
        name: 'with a resilient locator',
        value: all.length - weak.length,
        unit: 'count',
      },
    ],
  });
}

/** What the field lacks to announce its suggestions (WAI-ARIA APG, Combobox Pattern). */
function missingPattern(search: NonNullable<Opened['search']>): string[] {
  const missing: string[] = [];
  if (search.role !== 'combobox') missing.push('role="combobox" on the field');
  if (search.expanded !== 'true') missing.push('aria-expanded="true" while the suggestions show');
  if (!search.controlsShown) missing.push('aria-controls naming the list of suggestions');
  else if (search.options === 0) missing.push('role="option" on each suggestion, inside a role="listbox"');
  return missing;
}

export function analyzeSearchSuggestions(capture: CaptureData): Analysis {
  const check = checks.search;
  const opened = openedOf(check, capture);
  if (isAnalysis(opened)) return opened;
  const search = opened.search;
  if (!search) {
    return inconclusive(check, capture, `capture ${capture.id} typed no term into a search field`);
  }
  if (search.appeared === 0 && !search.controlsShown) {
    return notApplicable(check, capture, 'the field showed no suggestions while the term was typed');
  }
  const missing = missingPattern(search);
  const field = search.name ? `"${search.name}"` : 'without a name';
  const problems: Problem[] =
    missing.length === 0
      ? []
      : [
          {
            title: `The search field ${field} shows suggestions screen readers are not told about: ${search.selector}`,
            description:
              'Suggestions appear as the person types, but the field does not expose them: a screen reader user does not know they are there, nor how to reach them with the arrow keys.',
            recommendation: `Follow the combobox pattern: add ${missing.join('; ')}.`,
            evidence: [{ kind: 'selector', selector: search.selector }],
          },
        ];
  return conclude(check, capture, {
    problems,
    measurements: [
      { name: 'controls that showed while typing', value: search.appeared, unit: 'count' },
      { name: 'suggestions with role option', value: search.options, unit: 'count' },
    ],
  });
}
