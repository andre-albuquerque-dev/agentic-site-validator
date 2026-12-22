/**
 * The rubric's numbers (skills/site-rating-rubric, ADR-0042), in a module with
 * no runtime import, so the report page shows the same numbers the judge applies.
 */
import type { Confidence, Severity } from '../schemas/contract.ts';
import type { Grade } from '../schemas/report.ts';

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
 * as in the technical score. Calibrated on 73 sites rated by eye (ADR-0043).
 */
export const DESIGN_SHARE: Readonly<Record<'major' | 'minor', number>> = { major: 0.34, minor: 0.15 };
/** The share of the design criteria the page must let us measure for a design grade. */
export const MIN_DESIGN_CRITERIA = 0.5;
/** Claude's share of the design score, when the user asked for its review; the measured score keeps the rest. */
export const DESIGN_REVIEW_SHARE = 0.5;
