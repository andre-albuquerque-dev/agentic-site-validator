/**
 * The design analyzers (docs/CHECKS.md, Design; ADR-0043): each criterion
 * turns one fact of a capture (capture/design.ts) into points on its scale.
 * A plain or dated look is not a defect, so they report no finding: a
 * criterion under DESIGN_PASS goes to review with what was measured, and the
 * design grade says what it cost (judge/score.ts).
 */
import { PHONE } from '../browser/devices.ts';
import {
  DESIGN_PASS,
  DESIGN_SCORE,
  pointsFor,
  type DesignCheck,
  type DesignCriterion,
} from '../checks/design.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Analysis } from './confirm.ts';
import { inconclusive, notApplicable, obstructed } from './conclude.ts';

/** Under both, the page shows too little to have a design to judge. */
const SOMETHING_TO_SEE = { textChars: 50, imagery: 0.05 };

/** The value as the report shows it: shares as percentages, the rest with one decimal at most. */
function shown(value: number, unit: DesignCriterion['unit']): number {
  const digits = unit === 'x' ? 100 : 10;
  return Math.round((unit === '%' ? value * 100 : value) * digits) / digits;
}

export function analyzeDesign(check: DesignCheck, capture: CaptureData): Analysis {
  const blocked = obstructed(check, capture);
  if (blocked) return blocked;
  const facts = capture.design;
  if (!facts) return inconclusive(check, capture, `capture ${capture.id} could not read how the page looks`);
  if (facts.textChars < SOMETHING_TO_SEE.textChars && facts.imagery < SOMETHING_TO_SEE.imagery)
    return notApplicable(check, capture, 'the page shows almost nothing to judge its design by');
  const { metric, label, unit } = check.design;
  const value = facts[metric];
  if (value === null)
    return notApplicable(check, capture, 'the page has nothing to measure for this criterion');
  const points = pointsFor(value, check.design, capture.device === PHONE.id);
  const measured = { device: capture.device, capture: capture.id };
  const examples = facts.examples.filter((e) => e.fact === metric).map((e) => e.text);
  return {
    report: {
      checkId: check.id,
      device: capture.device,
      ...(points >= DESIGN_PASS
        ? { status: 'passed' as const }
        : {
            status: 'review' as const,
            reason: `${label}: ${String(shown(value, unit))} ${unit}`,
            ...(examples.length > 0 ? { examples } : {}),
          }),
      measurements: [
        { name: label, value: shown(value, unit), unit, ...measured },
        { name: DESIGN_SCORE, value: points, unit: 'points', ...measured },
      ],
    },
    findings: [],
  };
}
