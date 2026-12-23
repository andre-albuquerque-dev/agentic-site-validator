/**
 * The rubric's numbers (skills/site-rating-rubric, ADR-0042), in a module with
 * no runtime import, so the report page shows the same numbers the judge applies.
 */
import type { Confidence, Severity } from '../schemas/contract.ts';
import type { Grade, Report } from '../schemas/report.ts';

/**
 * The share of the technical score one failed check takes, by severity. Shares
 * multiply instead of adding up: every failure takes something, whatever came
 * before it, and no pile of small ones hides a serious one.
 */
export const SEVERITY_SHARE: Readonly<Record<Severity, number>> = {
  critical: 0.35,
  major: 0.11,
  minor: 0.04,
  info: 0,
};
/** How much of that share counts, by how sure the evidence is. */
export const CONFIDENCE_MULTIPLIER: Readonly<Record<Confidence, number>> = {
  confirmed: 1,
  likely: 0.6,
  possible: 0.3,
};
/** A check sent to review may be a false alarm, or sits between good and poor: it takes less, not nothing. */
export const REVIEW_MULTIPLIER = 0.3;
/** Each further defect of the same check, after its worst: the same cause again, not a new one. */
export const REPEAT_MULTIPLIER = 0.25;

/**
 * The share of check results, one per check and device, that must conclude for
 * a grade to stand on its own (ADR-0040): below the first, the grade is held at
 * LIMITED_GRADE; below the second, there is none.
 */
export const MIN_COVERAGE = 0.8;
export const MIN_GRADED_COVERAGE = 0.5;
export const LIMITED_GRADE = 'B' satisfies Grade;
/** With this many specialists missing, more than half, there is no technical grade. */
export const MISSING_AGENTS_WITHOUT_GRADE = 4;

/** Both grades use one scale: the lowest score of each. */
export const BANDS: readonly (readonly [number, Grade])[] = [
  [90, 'A'],
  [80, 'B'],
  [70, 'C'],
  [60, 'D'],
  [0, 'F'],
];

export const bandOf = (score: number): Grade => BANDS.find(([min]) => score >= min)?.[1] ?? 'F';

/** The highest score a grade can show: one held at B never reads 95. */
export const ceilingOf = (grade: Grade): number => {
  const above = BANDS[BANDS.findIndex(([, g]) => g === grade) - 1];
  return above ? above[0] - 1 : 100;
};

/**
 * The share of the design score a criterion takes when it earns no points, by
 * its weight; one that earns half of them takes half of that. Shares multiply,
 * as in the technical score. Calibrated on 273 sites (ADR-0048).
 */
export const DESIGN_SHARE: Readonly<Record<'major' | 'minor', number>> = { major: 0.25, minor: 0.15 };
/**
 * The measured design scores of 200 of the most accessed sites in Brazil, in December 2026: the
 * score that each tenth of them stays under, the last tenth left out (ADR-0048).
 */
export const POPULAR_SITES = { count: 200, deciles: [51, 56, 59, 63, 69, 72, 75, 81, 89] } as const;
/** How many in ten of those sites a measured design score is ahead of, from 0 to 9. */
export const aheadOfPopular = (measured: number): number =>
  POPULAR_SITES.deciles.filter((score) => measured >= score).length;
/**
 * Whether a report's design was measured on today's scales. One without the ads criterion comes
 * from before ADR-0048, and its design score does not compare with a new one.
 */
export const onCurrentScales = ({ agents }: Pick<Report, 'agents'>): boolean =>
  agents.some((agent) => agent.checks.some((check) => check.checkId === 'visual.ads'));
/** The share of the design criteria the page must let us measure for a design grade. */
export const MIN_DESIGN_CRITERIA = 0.5;
/** Claude's share of the design score, when the user asked for its review; the measured score keeps the rest. */
export const DESIGN_REVIEW_SHARE = 0.5;
