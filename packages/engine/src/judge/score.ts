/**
 * The judge's two grades (agents/judge.md, skills/site-rating-rubric,
 * ADR-0042, ADR-0043), computed by code from the agents' results and the
 * incidents, so the same evidence always gets the same grades.
 *
 * Technical, what works:
 * - It starts at 100, and every check that failed takes a share of what is
 *   left: critical, serious and moderate defects alike, each by its severity
 *   and by how sure the evidence is. More defects of the same check take a
 *   little more.
 * - A check sent to review may be a false alarm: it takes about a third.
 *   Suggestions (`info`) take nothing.
 * - A defect several checks saw is one incident and counts once, in the check
 *   of its root cause.
 * - What was not checked takes no points, so it holds the grade back instead:
 *   a result that did not conclude, or an agent without a result.
 *
 * Design, how it looks: it starts at 100 too, and every criterion
 * (checks/design.ts) that falls short of its ideal, on the desktop or on the
 * phone, takes a share of what is left. Claude's rating is half of the score
 * when the user asked for it.
 */
import { checkById } from '../checks/catalog.ts';
import { DESIGN_CHECKS, DESIGN_SCORE, FACETS, type DesignCheck } from '../checks/design.ts';
import { checkOutcomes, resultCoverage } from '../report/quality-measures.ts';
import {
  Confidence,
  Severity,
  SPECIALIST_IDS,
  type AgentResult,
  type CheckResult,
  type Finding,
  type SpecialistId,
} from '../schemas/contract.ts';
import type {
  DesignGrade,
  DesignReview,
  FacetScore,
  Incident,
  Loss,
  TechnicalGrade,
} from '../schemas/report.ts';
import {
  bandOf,
  ceilingOf,
  CONFIDENCE_MULTIPLIER,
  DESIGN_REVIEW_SHARE,
  DESIGN_SHARE,
  LIMITED_GRADE,
  MIN_COVERAGE,
  MIN_DESIGN_CRITERIA,
  MIN_GRADED_COVERAGE,
  MISSING_AGENTS_WITHOUT_GRADE,
  REPEAT_MULTIPLIER,
  REVIEW_MULTIPLIER,
  SEVERITY_SHARE,
} from './rubric.ts';

const rank = <T extends string>(order: readonly T[], value: T) => order.indexOf(value);
const mean = (values: readonly number[]) => values.reduce((a, b) => a + b, 0) / values.length;
const tenth = (value: number) => Math.round(value * 10) / 10;

/**
 * What one part took from a score, out of all that is missing. Shares
 * multiply, so each part of the total follows its logarithm.
 */
const pointsOf = (left: number, kept: number) =>
  kept === 1 ? 0 : tenth(((1 - kept) * 100 * Math.log(left)) / Math.log(kept));

/** An incident's evidence as strong as its best finding. */
export interface JudgedIncident {
  incident: Incident;
  confidence: Confidence;
  /** Its root cause: the most severe, then most confident, finding. */
  root: Finding;
  /** The root finding's check; its own ID for a finding no check reported. */
  checkId: string;
  /** That check went to review and failed nowhere. */
  review: boolean;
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
    if (!root) return [];
    const confidence = Confidence.options.find((c) => members.some((f) => f.confidence === c)) ?? 'possible';
    const checkId = root.checkId ?? root.id;
    return [{ incident, confidence, root, checkId, review: reviewed.has(checkId) }];
  });
}

const shareOf = ({ incident, confidence, review }: JudgedIncident) =>
  SEVERITY_SHARE[incident.severity] * CONFIDENCE_MULTIPLIER[confidence] * (review ? REVIEW_MULTIPLIER : 1);

/** What one check leaves of the score, from 0 to 1: its worst defect whole, the others in part. */
function keptBy(judged: readonly JudgedIncident[]): number {
  const [worst = 0, ...others] = judged.map(shareOf).sort((a, b) => b - a);
  return others.reduce((kept, share) => kept * (1 - share * REPEAT_MULTIPLIER), 1 - worst);
}

/** The score a run's incidents leave, and what each check took from it, largest first. */
export function lossesOf(judged: readonly JudgedIncident[]): { score: number; losses: Loss[] } {
  const checks = [...Map.groupBy(judged, (j) => j.checkId)]
    .map(([checkId, own]) => ({ checkId, own, kept: keptBy(own) }))
    .filter(({ kept }) => kept < 1);
  const kept = checks.reduce((all, c) => all * c.kept, 1);
  // Rounded down: a score never rounds up to a better grade than the evidence gives.
  const score = Math.floor(kept * 100);
  const losses = checks.map(({ checkId, own, kept: left }): Loss => {
    const [worst] = [...own].sort((a, b) => shareOf(b) - shareOf(a));
    return {
      checkId,
      severity: worst?.incident.severity ?? 'info',
      confidence: worst?.confidence ?? 'possible',
      ...(worst?.review ? { review: true as const } : {}),
      points: pointsOf(left, kept),
      scoreIfFixed: Math.floor((kept / left) * 100),
      incidentIds: own.map((j) => j.incident.id),
      occurrences: own.reduce((sum, j) => sum + j.incident.findingIds.length, 0),
    };
  });
  return {
    score,
    losses: losses.sort((a, b) => b.points - a.points || a.checkId.localeCompare(b.checkId)),
  };
}

/** The specialists without a result to grade: not run, stopped, or with nothing concluded. */
export function missingAgents(agents: readonly AgentResult[]): SpecialistId[] {
  const measured = new Set(
    agents.filter((a) => a.status === 'passed' || a.status === 'issues').map((a) => a.agentId),
  );
  return SPECIALIST_IDS.filter((id) => !measured.has(id));
}

/** The technical grade; `agents` are the run's results, and `incidents` what they found. */
export function technicalGrade(
  agents: readonly AgentResult[],
  incidents: readonly Incident[],
): TechnicalGrade {
  const findings = agents.flatMap((a) => a.findings);
  const { score, losses } = lossesOf(judgeIncidents(incidents, findings, reviewedChecks(agents)));
  const coverage = resultCoverage(agents);
  const missing = missingAgents(agents);
  const share = coverage.value ?? 1;
  const base = { losses, coverage, missing };
  if (missing.length >= MISSING_AGENTS_WITHOUT_GRADE)
    return { ...base, score: null, grade: null, held: 'agents' };
  if (share < MIN_GRADED_COVERAGE) return { ...base, score: null, grade: null, held: 'coverage' };
  const ceiling = missing.length > 0 || share < MIN_COVERAGE ? ceilingOf(LIMITED_GRADE) : 100;
  if (score <= ceiling) return { ...base, score, grade: bandOf(score) };
  return {
    ...base,
    score: ceiling,
    grade: bandOf(ceiling),
    losses: losses.map((l) => ({ ...l, scoreIfFixed: Math.min(l.scoreIfFixed, ceiling) })),
    held: missing.length > 0 ? 'agents' : 'coverage',
  };
}

type Criterion = FacetScore['criteria'][number];

/** One design criterion's points on each device that measured it, and what it leaves of the score. */
function measuredBy(check: DesignCheck, results: readonly CheckResult[]) {
  const devices = results.flatMap(({ checkId, device, measurements }) => {
    const score = measurements.find((m) => m.name === DESIGN_SCORE)?.value;
    return checkId === check.id && device !== undefined && score !== undefined ? [{ device, score }] : [];
  });
  if (devices.length === 0) return undefined;
  const score = Math.round(mean(devices.map((d) => d.score)));
  return { check, devices, score, kept: 1 - DESIGN_SHARE[check.severity] * (1 - score / 100) };
}

/** The design grade: null when the page let too few criteria be measured and Claude did not review it. */
export function designGrade(agents: readonly AgentResult[], review?: DesignReview): DesignGrade {
  const results = agents.flatMap((a) => a.checks);
  const criteria = DESIGN_CHECKS.flatMap((check) => measuredBy(check, results) ?? []);
  const kept = criteria.reduce((all, c) => all * c.kept, 1);
  const enough = criteria.length >= DESIGN_CHECKS.length * MIN_DESIGN_CRITERIA;
  const measured = enough ? Math.floor(kept * 100) : null;
  const reviewed = review ? Math.round(mean(review.facets.map((f) => f.score))) : undefined;
  const score =
    measured !== null && reviewed !== undefined
      ? Math.floor(measured * (1 - DESIGN_REVIEW_SHARE) + reviewed * DESIGN_REVIEW_SHARE)
      : (reviewed ?? measured);
  const facets = FACETS.map((facet): FacetScore => {
    const own = criteria
      .filter((c) => c.check.design.facet === facet)
      .map((c): Criterion => ({
        checkId: c.check.id,
        score: c.score,
        points: pointsOf(c.kept, kept),
        devices: c.devices,
      }));
    const rated = review?.facets.find((f) => f.facet === facet)?.score;
    return {
      facet,
      points: tenth(own.reduce((sum, c) => sum + c.points, 0)),
      ...(rated === undefined ? {} : { reviewed: rated }),
      criteria: own.sort((a, b) => b.points - a.points || a.checkId.localeCompare(b.checkId)),
    };
  });
  return {
    score,
    grade: score === null ? null : bandOf(score),
    measured,
    ...(reviewed === undefined ? {} : { reviewed }),
    facets,
    ...(review ? { review } : {}),
  };
}

/** Whether a check builds the design grade instead of the technical one. */
export const isDesign = (checkId: string): boolean => checkById(checkId)?.design !== undefined;
