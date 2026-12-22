/**
 * The rubric's numbers (skills/site-rating-rubric, ADR-0033, ADR-0037), in a
 * module with no runtime import, so the report page shows the same weights
 * the judge applies.
 */
import type { Confidence, Severity, SpecialistId } from '../schemas/contract.ts';
import type { JudgeVerdict } from '../schemas/report.ts';

export const SEVERITY_WEIGHT: Readonly<Record<Severity, number>> = {
  critical: 40,
  major: 15,
  minor: 5,
  info: 0,
};
export const CONFIDENCE_MULTIPLIER: Readonly<Record<Confidence, number>> = {
  confirmed: 1,
  likely: 0.6,
  possible: 0.3,
};
export const AREA_WEIGHT: Readonly<Record<SpecialistId, number>> = {
  performance: 20,
  visual: 20,
  responsive: 20,
  network: 15,
  dom: 15,
  console: 10,
};
/**
 * The share of check results, one per check and device, that must conclude for
 * a grade to stand on its own (ADR-0040): below the first, the grade is capped
 * at LOW_COVERAGE_CAP; below the second, there is none.
 */
export const MIN_COVERAGE = 0.8;
export const MIN_GRADED_COVERAGE = 0.5;
export const LOW_COVERAGE_CAP = 'B';
export const BANDS: readonly (readonly [number, NonNullable<JudgeVerdict['grade']>])[] = [
  [90, 'A'],
  [80, 'B'],
  [70, 'C'],
  [60, 'D'],
  [0, 'F'],
];
