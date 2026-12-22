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
export const BANDS: readonly (readonly [number, NonNullable<JudgeVerdict['grade']>])[] = [
  [90, 'A'],
  [80, 'B'],
  [70, 'C'],
  [60, 'D'],
  [0, 'F'],
];
