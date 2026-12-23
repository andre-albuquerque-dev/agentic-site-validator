/**
 * The report's quality measures (docs/QUALITY-MODEL.md, ADR-0023), computed
 * from what the run produced and never estimated. Each ratio keeps the
 * ISO/IEC 25023 form X = A / B, with A and B, so a reader can redo the
 * arithmetic. The ratings and the release recommendation are the tool's
 * published criteria, after the ISTQB exit criteria; a reader can apply their own.
 *
 * A check counts once, over all its devices: it failed if it failed on any
 * device, went to review if no device failed it, passed if it passed where it
 * concluded, and is inconclusive or not applicable only when it was on every device.
 * Design criteria are left out: they build a grade of their own (ADR-0043).
 */
import {
  checkById,
  CHECKS,
  QUALITY_CHARACTERISTICS,
  type CheckDefinition,
  type QualityCharacteristic,
} from '../checks/catalog.ts';
import type {
  AgentResult,
  CheckResult,
  CheckStatus,
  Confidence,
  Finding,
  Severity,
} from '../schemas/contract.ts';
import { MIN_COVERAGE } from '../judge/rubric.ts';
import type { RunPlan, RunStatus } from '../schemas/messages.ts';
import type { Incident, Quality, Ratio } from '../schemas/report.ts';

/** Below this evaluation coverage, a run that found nothing still reports a risk. */
export const MIN_EVALUATION_COVERAGE = MIN_COVERAGE;

const STATUS_ORDER: readonly CheckStatus[] = ['failed', 'review', 'passed', 'inconclusive', 'not-applicable'];
const SEVERITY_ORDER: readonly Severity[] = ['critical', 'major', 'minor', 'info'];
const CONFIDENCE_ORDER: readonly Confidence[] = ['confirmed', 'likely', 'possible'];
const OUT_OF_BUDGET = 'out of budget';

const firstOf = <T>(order: readonly T[], values: readonly T[]): T | undefined =>
  order.find((v) => values.includes(v));

/** One check over all its devices. */
export interface CheckOutcome {
  check: CheckDefinition;
  status: CheckStatus;
  /** For a failure: the highest severity among the findings it cites, else the catalog's. */
  severity: Severity;
  confidence?: Confidence;
}

export interface QualityInput {
  status: RunStatus;
  agents: readonly AgentResult[];
  plan?: RunPlan | undefined;
  incidents: readonly Incident[];
}

export function ratio(numerator: number, denominator: number): Ratio {
  return {
    numerator,
    denominator,
    value: denominator === 0 ? null : Math.round((numerator / denominator) * 1000) / 1000,
  };
}

/**
 * Results that concluded over results that applied, one per check and device.
 * Evaluation coverage counts a check once, so a check lost on three devices of
 * seven still counts as concluded there; here it does not (ADR-0040).
 */
export function resultCoverage(agents: readonly AgentResult[]): Ratio {
  const applied = agents
    .flatMap((a) => a.checks)
    .filter((r) => r.status !== 'not-applicable' && !checkById(r.checkId)?.design);
  return ratio(applied.filter((r) => r.status !== 'inconclusive').length, applied.length);
}

/** Each technical check with results, in catalog order. The runner refuses ids outside the catalog. */
export function checkOutcomes(agents: readonly AgentResult[]): CheckOutcome[] {
  const findings = new Map<string, Finding>(agents.flatMap((a) => a.findings.map((f) => [f.id, f])));
  const results = Map.groupBy(
    agents.flatMap((a) => a.checks),
    (r) => r.checkId,
  );
  return CHECKS.filter((check) => !check.design).flatMap((check) => {
    const mine = results.get(check.id);
    return mine ? [outcome(check, mine, findings)] : [];
  });
}

function outcome(
  check: CheckDefinition,
  results: readonly CheckResult[],
  findings: ReadonlyMap<string, Finding>,
): CheckOutcome {
  const status =
    firstOf(
      STATUS_ORDER,
      results.map((r) => r.status),
    ) ?? 'inconclusive';
  const telling = results.filter((r) => r.status === status);
  const cited = telling.flatMap((r) => r.findingIds.flatMap((id) => findings.get(id) ?? []));
  const severity =
    status === 'failed'
      ? (firstOf(
          SEVERITY_ORDER,
          cited.map((f) => f.severity),
        ) ?? check.severity)
      : check.severity;
  const confidence =
    firstOf(
      CONFIDENCE_ORDER,
      telling.flatMap((r) => r.confidence ?? []),
    ) ??
    firstOf(
      CONFIDENCE_ORDER,
      cited.map((f) => f.confidence),
    );
  return confidence === undefined ? { check, status, severity } : { check, status, severity, confidence };
}

const countStatuses = (outcomes: readonly CheckOutcome[]): Record<CheckStatus, number> => {
  const counts: Record<CheckStatus, number> = {
    passed: 0,
    failed: 0,
    review: 0,
    inconclusive: 0,
    'not-applicable': 0,
  };
  for (const o of outcomes) counts[o.status] += 1;
  return counts;
};

const concluded = (o: CheckOutcome) =>
  o.status === 'passed' || o.status === 'failed' || o.status === 'review';

/** A failure that blocks: critical, or major and confirmed. */
export const isBlocking = (o: CheckOutcome): boolean =>
  o.status === 'failed' &&
  (o.severity === 'critical' || (o.severity === 'major' && o.confidence === 'confirmed'));

export function rate(outcomes: readonly CheckOutcome[]): Quality['characteristics'][number]['rating'] {
  if (!outcomes.some(concluded)) return 'not-assessed';
  if (outcomes.some(isBlocking)) return 'does-not-meet';
  if (outcomes.some((o) => o.status === 'failed' || o.status === 'review')) return 'partly-meets';
  return 'meets';
}

const describeFailure = (o: CheckOutcome) =>
  `${o.check.id} failed (${o.severity}, ${o.confidence ?? 'unconfirmed'})`;

function release(
  status: RunStatus,
  outcomes: readonly CheckOutcome[],
  coverage: Ratio,
  results: Ratio,
): Quality['release'] {
  if (status !== 'completed') {
    return { recommendation: 'not-assessed', reasons: [`the run did not complete: it ended ${status}`] };
  }
  if (!outcomes.some(concluded)) return { recommendation: 'not-assessed', reasons: ['no check concluded'] };
  const blocking = outcomes.filter(isBlocking);
  if (blocking.length > 0) return { recommendation: 'not-ready', reasons: blocking.map(describeFailure) };
  const risks = [
    ...outcomes.filter((o) => o.status === 'failed').map(describeFailure),
    ...outcomes.filter((o) => o.status === 'review').map((o) => `${o.check.id} needs review`),
  ];
  if (coverage.value !== null && coverage.value < MIN_EVALUATION_COVERAGE) {
    risks.push(
      `evaluation coverage is ${String(coverage.value)}: ${String(coverage.numerator)} of ${String(coverage.denominator)} checks concluded, below ${String(MIN_EVALUATION_COVERAGE)}`,
    );
  }
  // Lost on some devices only, which counting each check once hides.
  else if (results.value !== null && results.value < MIN_COVERAGE) {
    risks.push(
      `${String(results.denominator - results.numerator)} of ${String(results.denominator)} check results, counted per device, are inconclusive`,
    );
  }
  if (risks.length > 0) return { recommendation: 'ready-with-risks', reasons: risks };
  return {
    recommendation: 'ready',
    reasons: [
      `every decided check passed; ${String(coverage.numerator)} of ${String(coverage.denominator)} checks concluded`,
    ],
  };
}

/** Planned scenarios that ran, over the applicable ones: planned, or left out for budget. */
function scenarioCoverage(agents: readonly AgentResult[], plan: RunPlan | undefined): Ratio {
  if (!plan) return ratio(0, 0);
  const ran = new Set(agents.flatMap((a) => a.coverage.scenariosRun));
  const planned = plan.agents.flatMap((a) => a.scenarios.map((s) => s.id));
  const leftOut = plan.agents
    .flatMap((a) => a.skippedScenarios)
    .filter((s) => s.reason.startsWith(OUT_OF_BUDGET));
  return ratio(planned.filter((id) => ran.has(id)).length, planned.length + leftOut.length);
}

function conformanceGaps(outcomes: readonly CheckOutcome[]): Quality['conformanceGaps'] {
  const gaps = new Map<string, Quality['conformanceGaps'][number]>();
  for (const { check, status } of outcomes) {
    if (status !== 'failed' || check.oracle.kind !== 'standard') continue;
    const { source, clause, url } = check.oracle.reference;
    const key = `${source}\u0000${clause ?? ''}`;
    const gap = gaps.get(key) ?? { source, ...(clause === undefined ? {} : { clause }), url, checkIds: [] };
    gap.checkIds.push(check.id);
    gaps.set(key, gap);
  }
  return [...gaps.values()];
}

function findingsMatrix(findings: readonly Finding[]): Quality['findings'] {
  const matrix = Object.fromEntries(
    SEVERITY_ORDER.map((s) => [s, Object.fromEntries(CONFIDENCE_ORDER.map((c) => [c, 0]))]),
  ) as Quality['findings'];
  for (const f of findings) matrix[f.severity][f.confidence] += 1;
  return matrix;
}

export function qualityMeasures({ status, agents, plan, incidents }: QualityInput): Quality {
  const outcomes = checkOutcomes(agents);
  const findings = agents.flatMap((a) => a.findings);
  const checks = countStatuses(outcomes);
  const evaluationCoverage = ratio(
    checks.passed + checks.failed + checks.review,
    outcomes.length - checks['not-applicable'],
  );
  const inIncidents = incidents.reduce((n, i) => n + i.findingIds.length, 0);
  const byCharacteristic = (c: QualityCharacteristic) =>
    outcomes.filter((o) => o.check.quality.characteristic === c);
  return {
    checks,
    passRate: ratio(checks.passed, checks.passed + checks.failed),
    evaluationCoverage,
    scenarioCoverage: scenarioCoverage(agents, plan),
    confirmationRate: ratio(findings.filter((f) => f.confidence === 'confirmed').length, findings.length),
    findings: findingsMatrix(findings),
    incidents: {
      count: incidents.length,
      findingsPerIncident:
        incidents.length === 0 ? null : Math.round((inIncidents / incidents.length) * 100) / 100,
    },
    conformanceGaps: conformanceGaps(outcomes),
    characteristics: QUALITY_CHARACTERISTICS.map((characteristic) => {
      const mine = byCharacteristic(characteristic);
      const counts = countStatuses(mine);
      return {
        characteristic,
        checks: counts,
        passRate: ratio(counts.passed, counts.passed + counts.failed),
        rating: rate(mine),
      };
    }),
    release: release(status, outcomes, evaluationCoverage, resultCoverage(agents)),
  };
}
