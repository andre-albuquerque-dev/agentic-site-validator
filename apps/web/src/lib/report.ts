/**
 * What the report shows, worked out from the report alone, so the page and its
 * HTML export read the same (ADR-0044): each problem with what it cost and its
 * proof, the design by facet, and the order to fix things in. No words here:
 * they come from `i18n`, by the IDs these views carry.
 */
import {
  CHECKS,
  type CheckDefinition,
  type QualityCharacteristic,
} from '@agentic-site-validator/engine/catalog';
import {
  ceilingOf,
  DESIGN_REVIEW_SHARE,
  LIMITED_GRADE,
  MIN_COVERAGE,
} from '@agentic-site-validator/engine/rubric';
import type {
  CheckResult,
  CheckStatus,
  Evidence,
  Finding,
  Report,
  Severity,
  SpecialistId,
} from '@agentic-site-validator/engine';
import type { Language } from '../i18n/types.ts';
import type { ReportSummary } from './api.ts';
import { SCREENS } from './screens.ts';

export type Verdict = NonNullable<Report['verdict']>;
export type TechnicalGrade = Verdict['technical'];
export type DesignGrade = Verdict['design'];
export type Facet = DesignGrade['facets'][number]['facet'];

const CATALOG = new Map(CHECKS.map((c) => [c.id, c]));
export const definition = (checkId: string): CheckDefinition | undefined => CATALOG.get(checkId);

/** Every criterion the tool knows, and how many each specialist looks after. */
export const CRITERIA = CHECKS.length;
export const criteriaOf = (agentId: SpecialistId): number =>
  CHECKS.filter((c) => c.agentId === agentId).length;

/** Points from which a design criterion needs no work (checks/design.ts, DESIGN_PASS). */
export const DESIGN_GOOD = 80;

function groupBy<T, K>(items: readonly T[], keyOf: (item: T) => K): Map<K, T[]> {
  const groups = new Map<K, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return groups;
}

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);

/** A criterion over all its devices, as the engine counts it: failed on one of them is failed. */
export interface Outcome {
  checkId: string;
  agentId: SpecialistId;
  status: CheckStatus;
  results: CheckResult[];
}

export const STATUS_ORDER: readonly CheckStatus[] = [
  'failed',
  'review',
  'passed',
  'inconclusive',
  'not-applicable',
];

export const worst = (statuses: readonly CheckStatus[]): CheckStatus =>
  STATUS_ORDER.find((s) => statuses.includes(s)) ?? 'not-applicable';

/** One per criterion, in the catalog's order. */
export function outcomesOf(report: Report): Outcome[] {
  const results = groupBy(
    report.agents.flatMap((a) => a.checks),
    (r) => r.checkId,
  );
  const order = new Map(CHECKS.map((c, i) => [c.id, i]));
  return [...results]
    .flatMap(([checkId, own]): Outcome[] =>
      own[0]
        ? [{ checkId, agentId: own[0].agentId, status: worst(own.map((r) => r.status)), results: own }]
        : [],
    )
    .sort((a, b) => (order.get(a.checkId) ?? CRITERIA) - (order.get(b.checkId) ?? CRITERIA));
}

const isDesign = (checkId: string) => definition(checkId)?.design !== undefined;
const concluded = (r: Pick<CheckResult, 'status'>) =>
  r.status !== 'inconclusive' && r.status !== 'not-applicable';

/** How many criteria ended each way; `evaluated` leaves out those that do not apply or reached no result. */
export function tally(outcomes: readonly Outcome[]) {
  const count = (status: CheckStatus) => outcomes.filter((o) => o.status === status).length;
  return {
    passed: count('passed'),
    failed: count('failed'),
    review: count('review'),
    evaluated: outcomes.filter(concluded).length,
    all: outcomes.length,
  };
}

/** The same count over the technical criteria alone: the design has its own part. */
export const tallyOf = (report: Report) => tally(outcomesOf(report).filter((o) => !isDesign(o.checkId)));

/** A technical criterion that failed, or that a person should look at. */
export interface Problem {
  checkId: string;
  status: 'failed' | 'review';
  severity: Severity;
  /** What it took from the technical grade; none when its cause is counted in another problem. */
  points: number;
  /** The problem that holds the points of a cause they share. */
  countedWith?: string;
  /** It failed, but not again when it was checked once more. */
  unsure: boolean;
  /** The results that failed or went to review, and on how many of the eight screens it was evaluated. */
  results: CheckResult[];
  evaluatedOn: number;
  findings: Finding[];
}

const SEVERITIES: readonly Severity[] = ['critical', 'major', 'minor', 'info'];

export function findingsById(report: Report): Map<string, Finding> {
  return new Map(report.agents.flatMap((a) => a.findings).map((f) => [f.id, f]));
}

const lossesOf = (report: Report): TechnicalGrade['losses'] => report.verdict?.technical.losses ?? [];

/** The problem another one's points are counted in: the root of an incident they share. */
function holderOf(report: Report, losses: TechnicalGrade['losses'], findings: readonly Finding[]) {
  const ids = new Set(findings.map((f) => f.id));
  const shared = report.incidents.filter((i) => i.findingIds.some((id) => ids.has(id))).map((i) => i.id);
  return losses.find((l) => l.incidentIds.some((id) => shared.includes(id)))?.checkId;
}

/** The gravest thing found, or how grave the criterion is when nothing was written down. */
const severityOf = (checkId: string, findings: readonly Finding[]): Severity =>
  SEVERITIES.find((s) => findings.some((f) => f.severity === s)) ?? definition(checkId)?.severity ?? 'info';

const everConfirmed = (findings: readonly Finding[]) =>
  findings.length === 0 || findings.some((f) => f.confidence === 'confirmed');

const isScreen = (id: string) => SCREENS.some((s) => s.id === id);

/** On how many of the eight screens a criterion reached a result; Lighthouse's own devices are not among them. */
const screensEvaluated = (results: readonly CheckResult[]) =>
  new Set(results.filter(concluded).flatMap((r) => (r.device && isScreen(r.device) ? [r.device] : []))).size;

const isTelling = ({ status }: Pick<CheckResult, 'status'>) => status === 'failed' || status === 'review';

function problemOf(report: Report, outcome: Outcome, known: ReadonlyMap<string, Finding>): Problem {
  const { checkId, results } = outcome;
  const status = outcome.status === 'failed' ? 'failed' : 'review';
  const telling = results.filter(isTelling);
  const findings = [...new Set(telling.flatMap((r) => r.findingIds))].flatMap((id) => known.get(id) ?? []);
  const losses = lossesOf(report);
  const loss = losses.find((l) => l.checkId === checkId);
  const holder = loss ? undefined : holderOf(report, losses, findings);
  return {
    checkId,
    status,
    severity: loss?.severity ?? severityOf(checkId, findings),
    points: loss?.points ?? 0,
    ...(holder ? { countedWith: holder } : {}),
    unsure: status === 'failed' && !everConfirmed(findings),
    results: telling,
    evaluatedOn: screensEvaluated(results),
    findings,
  };
}

export interface Problems {
  /** What failed, costliest first. */
  failed: Problem[];
  /** What a person should look at, costliest first: it costs fewer points. */
  toCheck: Problem[];
  /** What took no points: improvements to make some day. */
  free: Problem[];
}

export function problemsOf(report: Report): Problems {
  const known = findingsById(report);
  const all = outcomesOf(report)
    .filter((o) => !isDesign(o.checkId) && isTelling(o))
    .map((o) => problemOf(report, o, known));
  const costs = (p: Problem) => p.points > 0 || p.countedWith !== undefined;
  const costly = all.filter(costs).sort((a, b) => b.points - a.points);
  return {
    failed: costly.filter((p) => p.status === 'failed'),
    toCheck: costly.filter((p) => p.status === 'review'),
    free: all.filter((p) => !costs(p)),
  };
}

export interface Measured {
  value: number;
  unit: string;
  device?: string;
}

/** The measurement a criterion's limit is about, where it is farthest from that limit. */
export function measuredOf(problem: Problem): Measured | undefined {
  const threshold = definition(problem.checkId)?.threshold;
  if (!threshold) return undefined;
  const values = problem.results.flatMap(({ device, measurements }) => {
    const found = measurements.find((m) => m.name === threshold.metric);
    return found ? [{ value: found.value, unit: found.unit, ...(device ? { device } : {}) }] : [];
  });
  const sign = threshold.direction === 'at-most' ? 1 : -1;
  return values.sort((a, b) => sign * (b.value - a.value))[0];
}

/**
 * The screens a problem showed on, in the usual order. A criterion looked at
 * on a single screen names none: naming it would say the others were fine.
 */
export function screensOf(problem: Problem): { ids: string[]; all: boolean } {
  if (problem.evaluatedOn < 2) return { ids: [], all: false };
  const on = new Set(problem.results.flatMap((r) => r.device ?? []));
  const ids = SCREENS.map((s) => s.id).filter((id) => on.has(id));
  return { ids, all: ids.length === problem.evaluatedOn };
}

/** A piece of evidence as whoever fixes it reads it. */
export function evidenceLine(e: Evidence): string {
  switch (e.kind) {
    case 'selector':
      return e.snippet ? `${e.selector}\n${e.snippet}` : e.selector;
    case 'request':
      return e.status === undefined ? `${e.method} ${e.url}` : `${e.method} ${e.url} (${String(e.status)})`;
    case 'console':
      return e.source ? `${e.level}: ${e.text} (${e.source})` : `${e.level}: ${e.text}`;
    case 'note':
      return e.text;
  }
}

/** One design criterion: its points out of 100 and what was measured on each device. */
export interface DesignPoint {
  checkId: string;
  score: number;
  /** What it took from the design grade. */
  points: number;
  measures: { device: string; score: number; value?: number }[];
  /** What some elements that show it say on the page. */
  examples: string[];
}

export interface FacetView {
  facet: Facet;
  points: number;
  /** Claude's score, when its review was asked for. */
  reviewed?: number;
  improve: DesignPoint[];
  good: DesignPoint[];
}

export function facetsOf(report: Report): FacetView[] {
  const results = report.agents.flatMap((a) => a.checks);
  const valueOn = (checkId: string, device: string) => {
    const label = definition(checkId)?.design?.label;
    const own = results.find((r) => r.checkId === checkId && r.device === device);
    return own?.measurements.find((m) => m.name === label)?.value;
  };
  // The computer's results come first: its words are the easiest to find.
  const examplesOf = (checkId: string) =>
    results.find((r) => r.checkId === checkId && r.examples)?.examples ?? [];
  return (report.verdict?.design.facets ?? []).map(({ facet, points, reviewed, criteria }) => {
    const all = criteria.map(({ checkId, score, points: lost, devices }): DesignPoint => ({
      checkId,
      score,
      points: lost,
      measures: devices.map((d) => {
        const value = valueOn(checkId, d.device);
        return value === undefined ? d : { ...d, value };
      }),
      examples: examplesOf(checkId),
    }));
    return {
      facet,
      points,
      ...(reviewed === undefined ? {} : { reviewed }),
      improve: all.filter((c) => c.score < DESIGN_GOOD),
      good: all.filter((c) => c.score >= DESIGN_GOOD),
    };
  });
}

/** One thing to fix, and what its grade becomes once it and everything above it are fixed. */
export interface Step {
  checkId: string;
  grade: 'technical' | 'design';
  before: number;
  after: number;
}

export interface Priorities {
  steps: Step[];
  /** Each grade now, and with every step taken. */
  totals: { grade: Step['grade']; from: number; to: number }[];
}

interface Candidate {
  checkId: string;
  points: number;
}
const MOST_STEPS = 5;
const TECHNICAL_FIRST = 3;

/**
 * A score with some of its losses fixed. Every loss takes a share of what is
 * left, so the points of a loss are its part of the logarithm (judge/score.ts).
 */
export function scoreAfter(lost: number, fixed: number): number {
  if (lost <= 0) return 100;
  const kept = Math.max(0.001, 1 - lost / 100);
  return Math.floor(100 * kept ** (1 - Math.min(1, fixed / lost)) + 1e-9);
}

/** A run that did not see enough holds the technical grade back, whatever is fixed. */
const technicalCeiling = ({ missing, coverage }: TechnicalGrade) =>
  missing.length > 0 || (coverage.value ?? 1) < MIN_COVERAGE ? ceilingOf(LIMITED_GRADE) : 100;

function climb(
  { technical, design }: Verdict,
  steps: readonly (Candidate & Pick<Step, 'grade'>)[],
): Priorities {
  const lost = {
    technical: sum(technical.losses.map((l) => l.points)),
    design: sum(design.facets.map((f) => f.points)),
  };
  const now = { technical: technical.score ?? 0, design: design.score ?? 0 };
  const fixed = { technical: 0, design: 0 };
  const reach = (grade: Step['grade']) => {
    const score = scoreAfter(lost[grade], fixed[grade]);
    if (grade === 'technical') return Math.min(score, technicalCeiling(technical));
    const { reviewed } = design;
    return reviewed === undefined
      ? score
      : Math.floor(score * (1 - DESIGN_REVIEW_SHARE) + reviewed * DESIGN_REVIEW_SHARE);
  };
  const from = { ...now };
  const taken = steps.map(({ checkId, points, grade }): Step => {
    const before = now[grade];
    fixed[grade] += points;
    now[grade] = Math.max(before, reach(grade));
    return { checkId, grade, before, after: now[grade] };
  });
  const totals = (['technical', 'design'] as const)
    .filter((grade) => taken.some((s) => s.grade === grade))
    .map((grade) => ({ grade, from: from[grade], to: now[grade] }));
  return { steps: taken, totals };
}

/** Where to start: what costs the most in each grade, costliest first, and what fixing it is worth. */
export function prioritiesOf(report: Report): Priorities {
  const { verdict } = report;
  if (!verdict) return { steps: [], totals: [] };
  const { technical, design } = verdict;
  const failures =
    technical.score === null ? [] : technical.losses.map((l) => ({ ...l, grade: 'technical' as const }));
  const looks =
    design.measured === null
      ? []
      : design.facets
          .flatMap((f) => f.criteria)
          .filter((c) => c.score < DESIGN_GOOD)
          .map((c) => ({ ...c, grade: 'design' as const }))
          .sort((a, b) => b.points - a.points);
  const chosen = [...failures.slice(0, TECHNICAL_FIRST), ...looks.slice(0, MOST_STEPS - TECHNICAL_FIRST)];
  const others = [...failures.slice(TECHNICAL_FIRST), ...looks.slice(MOST_STEPS - TECHNICAL_FIRST)].sort(
    (a, b) => b.points - a.points,
  );
  const steps = [...chosen, ...others.slice(0, MOST_STEPS - chosen.length)].sort(
    (a, b) => b.points - a.points,
  );
  return climb(verdict, steps);
}

/** One ISO/IEC 25010 characteristic as a school subject, and how it did. */
export interface Subject {
  characteristic: QualityCharacteristic;
  rating: Report['quality']['characteristics'][number]['rating'];
  passed: number;
  evaluated: number;
}

export function subjectsOf(report: Report): Subject[] {
  return report.quality.characteristics.map(({ characteristic, rating, checks }) => ({
    characteristic,
    rating,
    passed: checks.passed,
    evaluated: checks.passed + checks.failed + checks.review,
  }));
}

/** Criteria looked at on the computer and the phone alone say nothing about the other screens. */
const COMPARED_FROM = 3;

/** The screens the page was evaluated on, and those it was meant to be and gave no result. */
export function screensReached(report: Report) {
  const results = report.agents.flatMap((a) => a.checks);
  const on = (own: readonly CheckResult[]) => new Set(own.map((r) => r.device));
  const [meant, reached] = [on(results), on(results.filter(concluded))];
  return {
    reached: SCREENS.filter((s) => reached.has(s.id)),
    missed: SCREENS.filter((s) => meant.has(s.id) && !reached.has(s.id)),
  };
}

/** What each screen showed, so they can be compared: only the criteria that depend on the screen count. */
export function screenResults(report: Report, problems: readonly Problem[]) {
  const compared = problems.filter((p) => p.evaluatedOn >= COMPARED_FROM);
  return screensReached(report).reached.map((screen) => ({
    screen,
    problems: compared.filter((p) => p.results.some((r) => r.device === screen.id)),
  }));
}

/** The screens by how many problems each showed, the most first. */
export function screenGroups(results: ReturnType<typeof screenResults>) {
  return [...groupBy(results, (r) => r.problems.length)]
    .map(([problems, own]) => ({ problems, screens: own.map((r) => r.screen.id) }))
    .sort((a, b) => b.problems - a.problems);
}

export interface CitedSource {
  source: string;
  url?: string;
  criteria: number;
}

/** The sources behind the criteria of this report, the most cited first. */
export function sourcesOf(checkIds: readonly string[]): CitedSource[] {
  const references = checkIds.flatMap((id) => {
    const oracle = definition(id)?.oracle;
    return oracle && 'reference' in oracle ? [oracle.reference] : [];
  });
  return [...groupBy(references, (r) => r.source)]
    .map(([source, own]) => {
      const url = own.map((r) => r.url).find((u) => u !== undefined);
      return { source, criteria: own.length, ...(url ? { url } : {}) };
    })
    .sort((a, b) => b.criteria - a.criteria || a.source.localeCompare(b.source));
}

/** The skills each agent was given, and the drafts agents proposed, from the event log (ADR-0012). */
export function skillsOf(report: Report) {
  return report.events.flatMap((event) => {
    if (event.type === 'skill.assigned') {
      const { agentId, skill } = event.payload;
      return [{ agentId, name: skill.name, note: skill.reason }];
    }
    if (event.type === 'skill.drafted') {
      const { draft } = event.payload;
      return [{ agentId: draft.agentId, name: draft.name, note: draft.reason }];
    }
    return [];
  });
}

/** Where a criterion is explained: every one that cost points, or that a person should look at, has a place. */
export const anchorOf = (checkId: string): string => `${isDesign(checkId) ? 'design' : 'problem'}-${checkId}`;

/** The criteria behind the results a sentence of Claude's letter cites: findings, incidents or criteria. */
export function citedChecks(report: Report, cites: readonly string[]): string[] {
  const findings = findingsById(report);
  const within = (id: string) => report.incidents.find((i) => i.id === id)?.findingIds ?? [];
  const checkOf = (id: string) => findings.get(id)?.checkId ?? (definition(id) ? id : undefined);
  return [...new Set(cites.flatMap((id) => [id, ...within(id)]).flatMap((id) => checkOf(id) ?? []))];
}

/** Fewer criteria than this say too little about a characteristic to praise it. */
const ENOUGH_TO_PRAISE = 3;

/** What needs no work: facets with every criterion in order, and characteristics the page meets. */
export function goodOf(report: Report) {
  return {
    facets: facetsOf(report)
      .filter((f) => f.improve.length === 0 && f.good.length > 0)
      .map((f) => f.facet),
    characteristics: report.quality.characteristics
      .filter((c) => c.rating === 'meets' && c.checks.passed >= ENOUGH_TO_PRAISE)
      .map((c) => c.characteristic),
  };
}

/**
 * The last finished evaluation of the same address before this one. One
 * without a design grade comes from a version with other rules: its technical
 * grade says little beside this one's.
 */
export function previousOf(report: Report, list: readonly ReportSummary[]): ReportSummary | undefined {
  return list
    .filter((r) => r.url === report.url && r.status === 'completed' && r.startedAt < report.startedAt)
    .filter((r) => r.design.score !== null)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
}

/** Each grade then and now, when both were given by the same rules. */
export function movedSince(previous: ReportSummary, verdict: Verdict | null) {
  return (['design', 'technical'] as const).flatMap((grade) => {
    const now = verdict?.[grade].score ?? null;
    const then = grade === 'design' && previous.earlierScales ? null : previous[grade].score;
    return now === null || then === null ? [] : [{ grade, then, now }];
  });
}

/** What Claude charged for this run, in US dollars; undefined when it was not called. */
export function claudeCost({ agents, verdict }: Report): number | undefined {
  const used = [...agents, verdict, verdict?.design].flatMap((part) => part?.llm ?? []);
  return used.length > 0 ? used.reduce((total, { costUsd }) => total + costUsd, 0) : undefined;
}

/** The language Claude's words in this report are in: the one its run asked for, or English. */
export function writtenIn(report: Report): Language {
  const started = report.events.find((e) => e.type === 'run.started');
  return (started?.type === 'run.started' ? started.payload.options.language : undefined) ?? 'en';
}
