/**
 * The axe-core analyzer of the dom agent (docs/CHECKS.md, DOM;
 * accessibility): each WCAG A or AA rule axe failed on capture A is one
 * finding, with the elements it names and the success criteria it tests.
 * What axe could not decide is a count for manual review, never a finding.
 */
import { requireCheck } from '../checks/catalog.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Evidence, Reference, Severity } from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, note, obstructed, type Problem } from './conclude.ts';

const check = requireCheck('dom.automated-accessibility');

type Violation = NonNullable<CaptureData['axe']>['violations'][number];

/** axe's `wcag143` as WCAG writes it: 1.4.3. */
export function criterionOf(tag: string): string {
  const digits = tag.replace(/^wcag/, '');
  return `${digits[0] ?? ''}.${digits[1] ?? ''}.${digits.slice(2)}`;
}

/** Critical and serious barriers stop some users; moderate and minor ones slow them. */
export function severityOf(impact: Violation['impact']): Severity {
  return impact === 'critical' || impact === 'serious' ? 'major' : 'minor';
}

function problemOf(v: Violation): Problem {
  const criteria = v.criteria.map(criterionOf);
  const references: Reference[] = criteria.map((clause) => ({ source: 'WCAG 2.2', clause }));
  const evidence: Evidence[] = v.targets.map((t) => ({
    kind: 'selector',
    selector: t.selector,
    snippet: t.snippet,
  }));
  if (v.summary) evidence.push(note(v.summary));
  return {
    title: `${v.help} (WCAG ${criteria.join(', ')})`,
    description: `axe-core rule ${v.rule}, ${v.impact}: ${String(v.count)} element${v.count === 1 ? '' : 's'} on the page fail it.`,
    recommendation: `Fix each element listed, as ${v.helpUrl} explains for this rule.`,
    evidence,
    severity: severityOf(v.impact),
    references,
  };
}

export function analyzeAxe(capture: CaptureData): Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const axe = capture.axe;
  if (!axe) return inconclusive(check, capture, `axe-core could not run on capture ${capture.id}`);
  const count = (impact: Violation['impact']) => axe.violations.filter((v) => v.impact === impact).length;
  return conclude(check, capture, {
    problems: axe.violations.map(problemOf),
    measurements: [
      { name: 'rules failed', value: axe.violations.length, unit: 'count' },
      {
        name: 'critical or serious rules failed',
        value: count('critical') + count('serious'),
        unit: 'count',
      },
      { name: 'rules for manual review', value: axe.incomplete, unit: 'count' },
    ],
  });
}
