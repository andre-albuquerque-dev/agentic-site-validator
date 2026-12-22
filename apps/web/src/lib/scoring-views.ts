/**
 * How the report shows its grade (site-rating-rubric, ADR-0037): for each
 * area, what was tested and against which standards, what each failed check
 * cost and what went to review; then how the areas add up to the grade. Pure
 * and derived from the report alone, so the page and its HTML export agree.
 */
import type { CheckStatus, Report, SpecialistId } from '@agentic-site-validator/engine';
import { BANDS } from '@agentic-site-validator/engine/rubric';
import { AREA_LABEL } from './format.ts';
import { anchorsOf, definition } from './report-views.ts';

type Verdict = NonNullable<Report['verdict']>;
type AreaScore = Verdict['areas'][number];

/** A check counted once over its devices, as the quality measures count it (QUALITY-MODEL.md). */
const OUTCOME_ORDER: readonly CheckStatus[] = [
  'failed',
  'review',
  'passed',
  'inconclusive',
  'not-applicable',
];

export const AREA_CHARACTERISTIC: Readonly<Record<SpecialistId, string>> = {
  visual: 'Interaction capability',
  responsive: 'Flexibility: adaptability',
  dom: 'Maintainability: testability',
  console: 'Reliability: faultlessness',
  network: 'Reliability and security',
  performance: 'Performance efficiency',
};

/** What each area's agent tests, in one line. */
export const AREA_TESTS: Readonly<Record<SpecialistId, string>> = {
  visual: 'Content that fails to show, broken images and media, dialogs and contrast',
  responsive: 'Layout, zoom and navigation on every phone, tablet and desktop',
  dom: 'Accessibility, semantics, forms and how a test finds each control',
  console: 'Errors and warnings on load and after interactions',
  network: 'Failed requests, caching, compression, security headers and consent',
  performance: 'Core Web Vitals in the lab, weight and long tasks',
};

export interface Deduction {
  checkId: string;
  title: string;
  severity: string;
  confidence: string;
  points: number;
  occurrences: number;
  /** Where the page shows its first incident. */
  anchor?: string;
}

export interface AreaView {
  area: SpecialistId;
  label: string;
  characteristic: string;
  tests: string;
  weight: number;
  score: number | null;
  reason: string;
  /** Checks counted once over their devices. */
  checks: Record<CheckStatus, number>;
  /** The standards and oracles its checks apply, most used first. */
  oracles: string[];
  deductions: Deduction[];
  /** The points the deductions add up to. */
  lost: number;
  /** Incidents of checks sent to review: listed, never subtracted. */
  review: { id: string; anchor?: string }[];
  /**
   * Checks that failed here but whose incident is rooted in another area,
   * where it counts once (site-rating-rubric, Count once).
   */
  elsewhere: { checkId: string; title: string; area: string; anchor?: string }[];
  /** The lab scores behind performance, per preset. */
  lighthouse?: { mobile?: number; desktop?: number };
}

const emptyCounts = (): Record<CheckStatus, number> => ({
  passed: 0,
  failed: 0,
  review: 0,
  inconclusive: 0,
  'not-applicable': 0,
});

function checkOutcomes(report: Report, area: SpecialistId): Map<string, CheckStatus> {
  const results = report.agents.find((a) => a.agentId === area)?.checks ?? [];
  const outcomes = new Map<string, CheckStatus>();
  for (const { checkId, status } of results) {
    const known = outcomes.get(checkId);
    if (known === undefined || OUTCOME_ORDER.indexOf(status) < OUTCOME_ORDER.indexOf(known))
      outcomes.set(checkId, status);
  }
  return outcomes;
}

/** A check's oracle by its short name: the standard's source, or the kind of rule. */
function oracleName(checkId: string): string {
  const oracle = definition(checkId)?.oracle;
  if (!oracle) return 'Unlisted';
  if (oracle.kind === 'standard') return oracle.reference.source;
  if (oracle.kind === 'heuristic') return oracle.reference?.source ?? 'Heuristic';
  return 'Consistency';
}

function oraclesOf(checkIds: readonly string[]): string[] {
  const uses = new Map<string, number>();
  for (const id of checkIds) uses.set(oracleName(id), (uses.get(oracleName(id)) ?? 0) + 1);
  return [...uses].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([name]) => name);
}

function lighthouseOf(report: Report): AreaView['lighthouse'] {
  const metrics = report.agents.find((a) => a.agentId === 'performance')?.metrics ?? {};
  const mobile = metrics['performance.mobile.score'];
  const desktop = metrics['performance.desktop.score'];
  if (mobile === undefined && desktop === undefined) return undefined;
  return {
    ...(mobile === undefined ? {} : { mobile }),
    ...(desktop === undefined ? {} : { desktop }),
  };
}

const withAnchor = <T extends object>(value: T, anchor: string | undefined): T & { anchor?: string } =>
  anchor ? { ...value, anchor } : value;

/** Where a failed check's incident took its points, when another area holds it. */
function countedElsewhere(
  report: Report,
  area: SpecialistId,
  failed: readonly string[],
  anchor: (id: string) => string | undefined,
): AreaView['elsewhere'] {
  const areas = report.verdict?.areas ?? [];
  const checkOf = new Map(report.agents.flatMap((a) => a.findings).map((f) => [f.id, f.checkId]));
  return failed.flatMap((checkId) => {
    const incident = report.incidents.find((i) => i.findingIds.some((id) => checkOf.get(id) === checkId));
    const holder = incident && areas.find((a) => a.area !== area && a.incidentIds.includes(incident.id));
    if (!incident || !holder) return [];
    return [
      withAnchor(
        { checkId, title: definition(checkId)?.verifies ?? checkId, area: AREA_LABEL[holder.area] },
        anchor(incident.id),
      ),
    ];
  });
}

function areaView(report: Report, score: AreaScore, anchor: (id: string) => string | undefined): AreaView {
  const outcomes = checkOutcomes(report, score.area);
  const deducted = new Set(score.deductions.map((d) => d.checkId));
  const failed = [...outcomes].filter(([id, s]) => s === 'failed' && !deducted.has(id)).map(([id]) => id);
  const checks = emptyCounts();
  for (const status of outcomes.values()) checks[status] += 1;
  const deductions = score.deductions.map((d) =>
    withAnchor(
      {
        checkId: d.checkId,
        title: definition(d.checkId)?.verifies ?? d.checkId,
        severity: d.severity,
        confidence: d.confidence,
        points: d.points,
        occurrences: d.occurrences,
      },
      d.incidentIds[0] === undefined ? undefined : anchor(d.incidentIds[0]),
    ),
  );
  const lighthouse = score.area === 'performance' ? lighthouseOf(report) : undefined;
  return {
    area: score.area,
    label: AREA_LABEL[score.area],
    characteristic: AREA_CHARACTERISTIC[score.area],
    tests: AREA_TESTS[score.area],
    weight: score.weight,
    score: score.score,
    reason: score.reason,
    checks,
    oracles: oraclesOf([...outcomes.keys()]),
    deductions,
    lost: Math.round(deductions.reduce((sum, d) => sum + d.points, 0) * 10) / 10,
    review: score.reviewIds.map((id) => withAnchor({ id }, anchor(id))),
    elsewhere: score.area === 'performance' ? [] : countedElsewhere(report, score.area, failed, anchor),
    ...(lighthouse ? { lighthouse } : {}),
  };
}

export function areaViews(report: Report): AreaView[] {
  const anchor = anchorsOf(report);
  return (report.verdict?.areas ?? []).map((a) => areaView(report, a, anchor));
}

export interface Contribution {
  area: SpecialistId;
  label: string;
  weight: number;
  score: number | null;
  /** The area's part of the weight that counted: its most possible points toward the grade. */
  share: number | null;
  /** Its score times that share: what it adds to the grade. */
  points: number | null;
}

/** How the areas add up to the grade: the weighted mean of the areas with a score. */
export function contributions(verdict: Verdict): { rows: Contribution[]; counted: number; total: number } {
  const counted = verdict.areas.filter((a) => a.score !== null).reduce((sum, a) => sum + a.weight, 0);
  const total = verdict.areas.reduce((sum, a) => sum + a.weight, 0);
  const rows = verdict.areas.map((a): Contribution => {
    const share = a.score === null || counted === 0 ? null : (a.weight / counted) * 100;
    return {
      area: a.area,
      label: AREA_LABEL[a.area],
      weight: a.weight,
      score: a.score,
      share,
      points: share === null || a.score === null ? null : (a.score * share) / 100,
    };
  });
  return { rows, counted, total };
}

export interface Band {
  grade: string;
  from: number;
  to: number;
}

/** The grade bands, lowest first, each with its range of scores. */
export function bands(): Band[] {
  const ascending = [...BANDS].sort((a, b) => a[0] - b[0]);
  return ascending.map(([from, grade], i) => ({
    grade,
    from,
    to: (ascending[i + 1]?.[0] ?? 101) - 1,
  }));
}
