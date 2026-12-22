/**
 * The judge's scores and grade (agents/judge.md, skills/site-rating-rubric,
 * ADR-0033, ADR-0037), computed by code from the agents' results and the
 * incidents, so the same report always gets the same grade, with or without
 * Claude.
 *
 * - Each area but performance starts at 100 and loses points once per check
 *   that failed there: the severity weight times the confidence multiplier of
 *   its worst incident. How many places show the defect ranks the fixes; it
 *   does not multiply the loss, as Lighthouse scores an audit, not its items.
 * - A check sent to review (a heuristic, or a value in a threshold's review
 *   band) takes no points: a heuristic never fails (ADR-0019). Its incidents
 *   are listed for review.
 * - Performance is the mean of the median Lighthouse scores of the presets;
 *   its findings explain the score and do not subtract again.
 * - The grade is the weighted mean of the areas with coverage, capped by
 *   confirmed critical incidents of failed checks, and withheld when the areas
 *   without coverage hold more than half of the weight.
 * - Too many inconclusive results cap the grade, or withhold it: what could not
 *   be checked takes no points, so a high grade would promise more than was seen
 *   (ADR-0040).
 */
import {
  Confidence,
  Severity,
  SPECIALIST_IDS,
  SpecialistId,
  type AgentResult,
  type Finding,
} from '../schemas/contract.ts';
import type { Incident, JudgeVerdict, Ratio } from '../schemas/report.ts';
import { checkOutcomes } from '../report/quality-measures.ts';
import {
  AREA_WEIGHT,
  BANDS,
  CONFIDENCE_MULTIPLIER,
  LOW_COVERAGE_CAP,
  MIN_COVERAGE,
  MIN_GRADED_COVERAGE,
  SEVERITY_WEIGHT,
} from './rubric.ts';

export { AREA_WEIGHT, BANDS, CONFIDENCE_MULTIPLIER, SEVERITY_WEIGHT } from './rubric.ts';

const GRADE_ORDER = BANDS.map(([, grade]) => grade);
const LAB_SCORES = ['performance.mobile.score', 'performance.desktop.score'];

const rank = <T extends string>(order: readonly T[], value: T) => order.indexOf(value);

/** An incident's evidence as strong as its best finding. */
export interface JudgedIncident {
  incident: Incident;
  confidence: Confidence;
  /** The area of its root cause: the agent of its most severe, then most confident, finding. */
  area: SpecialistId;
  /** The root finding's title. */
  title: string;
  /** The root finding's check; its own ID for a finding no check reported. */
  checkId: string;
  /** False when that check went to review and failed nowhere: the incident takes no points. */
  deducts: boolean;
}

/** The checks that went to review and failed on no device, over all agents. */
export function reviewedChecks(agents: readonly AgentResult[]): Set<string> {
  return new Set(
    checkOutcomes(agents)
      .filter((o) => o.status === 'review')
      .map((o) => o.check.id),
  );
}

export function judgeIncidents(
  incidents: readonly Incident[],
  findings: readonly Finding[],
  reviewed: ReadonlySet<string> = new Set(),
): JudgedIncident[] {
  const byId = new Map(findings.map((f) => [f.id, f]));
  return incidents.flatMap((incident) => {
    const members = incident.findingIds.map((id) => byId.get(id)).filter((f) => f !== undefined);
    const [root] = [...members].sort(
      (a, b) =>
        rank(Severity.options, a.severity) - rank(Severity.options, b.severity) ||
        rank(Confidence.options, a.confidence) - rank(Confidence.options, b.confidence),
    );
    // Only a specialist's area takes points; a finding of the lead or the judge has none.
    const area = SpecialistId.safeParse(root?.agentId);
    if (!root || !area.success) return [];
    const confidence = Confidence.options.find((c) => members.some((f) => f.confidence === c)) ?? 'possible';
    const checkId = root.checkId ?? root.id;
    return [
      { incident, confidence, area: area.data, title: root.title, checkId, deducts: !reviewed.has(checkId) },
    ];
  });
}

const covered = (result: AgentResult | undefined) =>
  result !== undefined && (result.status === 'passed' || result.status === 'issues');

function uncoveredReason(area: SpecialistId, result: AgentResult | undefined): string {
  if (!result) return `the ${area} agent did not run`;
  return `the ${area} agent ended ${result.status}${result.reason ? `: ${result.reason}` : ''}`;
}

type Area = JudgeVerdict['areas'][number];
type Deduction = Area['deductions'][number];

const pointsOf = (j: JudgedIncident) =>
  SEVERITY_WEIGHT[j.incident.severity] * CONFIDENCE_MULTIPLIER[j.confidence];

/** One deduction per failed check, from its worst incident, largest first. */
export function deductionsOf(own: readonly JudgedIncident[]): Deduction[] {
  const byCheck = Map.groupBy(
    own.filter((j) => j.deducts),
    (j) => j.checkId,
  );
  return [...byCheck]
    .map(([checkId, judged]): Deduction => {
      const worst = judged.reduce((a, b) => (pointsOf(b) > pointsOf(a) ? b : a));
      return {
        checkId,
        severity: worst.incident.severity,
        confidence: worst.confidence,
        points: Math.round(pointsOf(worst) * 10) / 10,
        incidentIds: judged.map((j) => j.incident.id),
        occurrences: judged.reduce((sum, j) => sum + j.incident.findingIds.length, 0),
      };
    })
    .filter((d) => d.points > 0)
    .sort((a, b) => b.points - a.points || a.checkId.localeCompare(b.checkId));
}

const toReview = (own: readonly JudgedIncident[]) =>
  own.filter((j) => !j.deducts && j.incident.severity !== 'info').map((j) => j.incident.id);

function performanceArea(result: AgentResult | undefined, incidentIds: string[]): Area {
  const scores = LAB_SCORES.flatMap((name) => {
    const value = result?.metrics[name];
    return value === undefined ? [] : [value];
  });
  const base = {
    area: 'performance' as const,
    weight: AREA_WEIGHT.performance,
    incidentIds,
    deductions: [],
    reviewIds: [],
  };
  if (!covered(result)) return { ...base, score: null, reason: uncoveredReason('performance', result) };
  if (scores.length === 0) return { ...base, score: null, reason: 'no Lighthouse score was measured' };
  const score = Math.round(scores.reduce((a, b) => a + b, 0) / scores.length);
  return { ...base, score, reason: `the mean of ${String(scores.length)} Lighthouse preset scores` };
}

export function scoreAreas(agents: readonly AgentResult[], judged: readonly JudgedIncident[]): Area[] {
  return SPECIALIST_IDS.map((area): Area => {
    const result = agents.find((a) => a.agentId === area);
    const own = judged.filter((j) => j.area === area);
    const incidentIds = own.map((j) => j.incident.id);
    if (area === 'performance') return performanceArea(result, incidentIds);
    const deductions = deductionsOf(own);
    const base = { area, weight: AREA_WEIGHT[area], incidentIds, deductions, reviewIds: toReview(own) };
    if (!covered(result))
      return { ...base, deductions: [], score: null, reason: uncoveredReason(area, result) };
    const lost = Math.round(deductions.reduce((sum, d) => sum + d.points, 0) * 10) / 10;
    return {
      ...base,
      score: Math.max(0, Math.round(100 - lost)),
      reason:
        deductions.length === 0
          ? 'no failed check'
          : `${String(deductions.length)} failed ${deductions.length === 1 ? 'check subtracts' : 'checks subtract'} ${String(lost)}`,
    };
  });
}

export const bandOf = (score: number): NonNullable<JudgeVerdict['grade']> =>
  (BANDS.find(([min]) => score >= min) ?? BANDS[BANDS.length - 1])?.[1] ?? 'F';

type Grading = Pick<JudgeVerdict, 'score' | 'grade' | 'gradeNote'>;
interface Cap {
  at: NonNullable<JudgeVerdict['grade']>;
  why: string;
}

/** "38 of 110 check results are inconclusive". */
export const inconclusiveOf = ({ numerator, denominator }: Ratio): string =>
  `${String(denominator - numerator)} of ${String(denominator)} check results are inconclusive`;

/** Whether fewer results concluded than `min` asks; never when no check applied. */
export const isBelow = (coverage: Ratio | undefined, min: number): coverage is Ratio =>
  coverage !== undefined && coverage.value !== null && coverage.value < min;

/** Why there can be no grade: too little weight scored, or too few results concluded. */
function withheld(areas: readonly Area[], coverage: Ratio | undefined): string | undefined {
  const missing = areas.filter((a) => a.score === null);
  const missingWeight = missing.reduce((sum, a) => sum + a.weight, 0);
  const total = areas.reduce((sum, a) => sum + a.weight, 0);
  if (missing.length === areas.length || missingWeight * 2 > total) {
    const names = missing.map((a) => a.area).join(', ');
    return `the areas without a score (${names}) hold ${String(missingWeight)} of ${String(total)} of the weight`;
  }
  return isBelow(coverage, MIN_GRADED_COVERAGE) ? inconclusiveOf(coverage) : undefined;
}

/** The lowest grade cap that applies: confirmed critical incidents, then low coverage. */
function capOf(judged: readonly JudgedIncident[], coverage: Ratio | undefined): Cap | undefined {
  const critical = judged.filter(
    (j) => j.deducts && j.incident.severity === 'critical' && j.confidence === 'confirmed',
  ).length;
  // A critical incident's cap, C or D, is always below the one for coverage.
  if (critical > 0)
    return { at: critical >= 2 ? 'D' : 'C', why: `by ${String(critical)} confirmed critical incidents` };
  if (isBelow(coverage, MIN_COVERAGE))
    return { at: LOW_COVERAGE_CAP, why: `because ${inconclusiveOf(coverage)}` };
  return undefined;
}

/** The overall score and grade, or why there is none. */
export function gradeOf(
  areas: readonly Area[],
  judged: readonly JudgedIncident[],
  coverage?: Ratio,
): Grading {
  const reason = withheld(areas, coverage);
  if (reason !== undefined)
    return { score: null, grade: null, gradeNote: `no grade: coverage was insufficient, ${reason}` };
  const scored = areas.filter((a) => a.score !== null);
  const weight = scored.reduce((sum, a) => sum + a.weight, 0);
  const score = Math.round(scored.reduce((sum, a) => sum + (a.score ?? 0) * a.weight, 0) / weight);
  const band = bandOf(score);
  const cap = capOf(judged, coverage);
  if (!cap || rank(GRADE_ORDER, band) >= rank(GRADE_ORDER, cap.at))
    return { score, grade: band, gradeNote: '' };
  return { score, grade: cap.at, gradeNote: `capped at ${cap.at} ${cap.why}` };
}

/** The five incidents to fix first: failed checks before those for review, then severity, confidence and reach. */
export function topFixes(judged: readonly JudgedIncident[]): JudgeVerdict['topFixes'] {
  return [...judged]
    .filter((j) => j.incident.severity !== 'info')
    .sort(
      (a, b) =>
        Number(b.deducts) - Number(a.deducts) ||
        rank(Severity.options, a.incident.severity) - rank(Severity.options, b.incident.severity) ||
        rank(Confidence.options, a.confidence) - rank(Confidence.options, b.confidence) ||
        b.incident.findingIds.length - a.incident.findingIds.length ||
        b.incident.agents.length - a.incident.agents.length,
    )
    .slice(0, 5)
    .map((j) => ({
      incidentId: j.incident.id,
      severity: j.incident.severity,
      confidence: j.confidence,
      title: j.title,
      findingIds: j.incident.findingIds,
      ...(j.deducts ? {} : { review: true as const }),
    }));
}
