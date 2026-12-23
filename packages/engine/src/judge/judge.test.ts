import { describe, expect, it } from 'vitest';
import { DESIGN_CHECKS, DESIGN_SCORE, FACETS } from '../checks/design.ts';
import { consolidate } from '../report/incidents.ts';
import type {
  AgentResult,
  CheckResult,
  CheckStatus,
  Confidence,
  Finding,
  Severity,
  SpecialistId,
} from '../schemas/contract.ts';
import { SPECIALIST_IDS } from '../schemas/contract.ts';
import { JudgeVerdict, type DesignReview } from '../schemas/report.ts';
import type { DesignReviewOutcome } from './design-review.ts';
import { aheadOfPopular, bandOf, ceilingOf, POPULAR_SITES, SEVERITY_SHARE } from './rubric.ts';
import { judgeIncidents, lossesOf } from './score.ts';
import { judgeRun } from './verdict.ts';

const DESKTOP = 'desktop-24';
const PHONE = 'galaxy-s25';

/** A finding its check reported. */
const finding = (
  checkId: string,
  severity: Severity,
  confidence: Confidence = 'confirmed',
  { n = 1, selector = `${checkId}-${String(n)}` }: { n?: number; selector?: string } = {},
): Finding => ({
  id: `${checkId}#${String(n)}`,
  agentId: checkId.split('.')[0] as SpecialistId,
  checkId,
  severity,
  confidence,
  title: `Defect ${checkId}`,
  description: 'd',
  evidence: [{ kind: 'selector', selector }],
  recommendation: 'r',
  references: [],
  devices: [DESKTOP],
});

const check = (checkId: string, status: CheckStatus, extra: Partial<CheckResult> = {}): CheckResult => ({
  checkId,
  agentId: checkId.split('.')[0] as SpecialistId,
  status,
  device: DESKTOP,
  measurements: [],
  findingIds: [],
  fingerprint: '0123456789abcdef',
  ...extra,
});

const result = (
  agentId: SpecialistId,
  findings: Finding[] = [],
  extra: Partial<AgentResult> = {},
): AgentResult => ({
  agentId,
  status: findings.length > 0 ? 'issues' : 'passed',
  findings,
  metrics: {},
  coverage: { scenariosRun: [], scenariosSkipped: [], capsReached: [] },
  startedAt: '2026-12-17T00:00:00.000Z',
  durationMs: 1,
  attempts: 1,
  steps: [],
  checks: [],
  ...extra,
});

/** Every agent's result, each with the findings that are its own. */
const run = (findings: Finding[] = [], extra: Partial<Record<SpecialistId, Partial<AgentResult>>> = {}) =>
  SPECIALIST_IDS.map((id) =>
    result(
      id,
      findings.filter((f) => f.agentId === id),
      extra[id],
    ),
  );

const verdictOf = (agents: AgentResult[], reviewed?: DesignReviewOutcome) => {
  const verdict = judgeRun(agents, consolidate(agents.flatMap((a) => a.findings)), reviewed);
  if (!verdict) throw new Error('no verdict');
  return JudgeVerdict.parse(verdict);
};
const technical = (agents: AgentResult[]) => verdictOf(agents).technical;

describe('the technical grade (ADR-0042)', () => {
  it('is 100 when nothing failed', () => {
    expect(technical(run())).toMatchObject({ score: 100, grade: 'A', losses: [] });
  });

  it.each([
    ['critical', 65, 'D'],
    ['major', 89, 'B'],
    ['minor', 96, 'A'],
  ] as const)('one confirmed %s failure brings it to %d (%s)', (severity, score, grade) => {
    expect(technical(run([finding('dom.unique-ids', severity)]))).toMatchObject({ score, grade });
  });

  it('falls with every failure of every severity, whatever came before', () => {
    const failures = [
      finding('dom.unique-ids', 'minor'),
      finding('dom.page-title', 'major'),
      finding('console.no-errors', 'critical'),
      finding('network.https', 'minor'),
      finding('visual.images-load', 'major'),
    ];
    const scores = failures.map((_, i) => technical(run(failures.slice(0, i + 1))).score ?? NaN);
    expect(scores).toEqual([96, 85, 55, 53, 47]);
  });

  it('never gives an A to a page with a serious failure, nor better than D with a critical one', () => {
    expect(bandOf(100 * (1 - SEVERITY_SHARE.major))).toBe('B');
    expect(bandOf(100 * (1 - SEVERITY_SHARE.critical))).toBe('D');
  });

  it('takes less when the evidence is less sure, and about a third from a check sent to review', () => {
    expect(technical(run([finding('dom.unique-ids', 'major', 'likely')])).score).toBe(93);
    expect(technical(run([finding('dom.unique-ids', 'major', 'possible')])).score).toBe(96);
    const review = technical(
      run([finding('dom.heading-outline', 'major')], {
        dom: { checks: [check('dom.heading-outline', 'review', { findingIds: ['dom.heading-outline#1'] })] },
      }),
    );
    expect(review).toMatchObject({ score: 96, losses: [{ review: true, severity: 'major' }] });
  });

  it('counts a check that failed on one device and went to review on another as failed', () => {
    const { score, losses } = technical(
      run([finding('dom.unique-ids', 'minor')], {
        dom: {
          checks: [
            check('dom.unique-ids', 'review', { reason: 'look', device: PHONE }),
            check('dom.unique-ids', 'failed', { findingIds: ['dom.unique-ids#1'] }),
          ],
        },
      }),
    );
    expect(score).toBe(96);
    expect(losses[0]).not.toHaveProperty('review');
  });

  it('takes nothing for a suggestion', () => {
    expect(technical(run([finding('dom.testable-locators', 'info')]))).toMatchObject({
      score: 100,
      losses: [],
    });
  });

  it('takes a little more for each further defect of a check, and counts where it shows', () => {
    const three = [1, 2, 3].map((n) => finding('dom.unique-ids', 'major', 'confirmed', { n }));
    const { score, losses } = technical(run(three));
    // 0.89 × 0.9725 × 0.9725
    expect(score).toBe(84);
    expect(losses).toEqual([
      {
        checkId: 'dom.unique-ids',
        severity: 'major',
        confidence: 'confirmed',
        points: 15.8,
        scoreIfFixed: 100,
        incidentIds: ['incident-1', 'incident-2', 'incident-3'],
        occurrences: 3,
      },
    ]);
  });

  it('counts a defect several agents saw once, in the check of its root cause', () => {
    const seen = [
      finding('visual.images-load', 'minor', 'confirmed', { selector: 'img.hero' }),
      finding('dom.accessible-names', 'major', 'likely', { selector: 'img.hero' }),
    ];
    // Rooted in the DOM finding, the more severe, and as sure as the visual one: 11 points.
    expect(technical(run(seen))).toMatchObject({
      score: 89,
      losses: [{ checkId: 'dom.accessible-names', confidence: 'confirmed', incidentIds: ['incident-1'] }],
    });
  });

  it('roots an incident in its most confident finding when the severities tie', () => {
    const tie = [
      finding('dom.unique-ids', 'major', 'possible', { selector: 'same' }),
      finding('visual.images-load', 'major', 'confirmed', { selector: 'same' }),
    ];
    expect(judgeIncidents(consolidate(tie), tie).map((j) => j.checkId)).toEqual(['visual.images-load']);
  });

  it('shares the missing points among the failures and says what fixing each one brings', () => {
    const { score, losses } = technical(
      run([
        finding('dom.page-title', 'major'),
        finding('console.no-errors', 'critical'),
        finding('dom.unique-ids', 'minor'),
      ]),
    );
    expect(score).toBe(55);
    expect(losses.map((l) => l.checkId)).toEqual(['console.no-errors', 'dom.page-title', 'dom.unique-ids']);
    const points = losses.reduce((sum, l) => sum + l.points, 0);
    expect(Math.abs(points - (100 - 100 * 0.65 * 0.89 * 0.96))).toBeLessThan(0.2);
    expect(losses.map((l) => l.scoreIfFixed)).toEqual([85, 62, 57]);
  });

  it('gives the same grade to the same results', () => {
    const agents = run([finding('dom.unique-ids', 'minor'), finding('network.https', 'major')]);
    expect(verdictOf(agents)).toEqual(verdictOf(agents));
  });

  it.each([
    [90, 'A'],
    [89, 'B'],
    [80, 'B'],
    [70, 'C'],
    [60, 'D'],
    [59, 'F'],
    [0, 'F'],
  ] as const)('puts %d in band %s', (score, grade) => {
    expect(bandOf(score)).toBe(grade);
  });

  it('knows the highest score of a grade', () => {
    expect((['A', 'B', 'C', 'D', 'F'] as const).map(ceilingOf)).toEqual([100, 89, 79, 69, 59]);
  });
});

describe('what was not checked (ADR-0040, ADR-0042)', () => {
  /** A clean run whose DOM agent reports this many results of each kind. */
  const covering = (concluded: number, inconclusive: number, findings: Finding[] = []) =>
    run(findings, {
      dom: {
        checks: [
          ...Array.from({ length: concluded }, () => check('dom.unique-ids', 'passed')),
          ...Array.from({ length: inconclusive }, () =>
            check('dom.unique-ids', 'inconclusive', { reason: 'the page never settled', device: PHONE }),
          ),
          check('dom.structured-data', 'not-applicable', { reason: 'none' }),
        ],
      },
    });

  it('holds the grade at B when over a fifth of the results did not conclude', () => {
    expect(technical(covering(72, 38))).toMatchObject({
      score: 89,
      grade: 'B',
      coverage: { numerator: 72, denominator: 110 },
      missing: [],
      held: 'coverage',
    });
  });

  it('holds nothing at exactly the threshold, nor a grade already lower', () => {
    expect(technical(covering(80, 20))).toMatchObject({ score: 100, grade: 'A' });
    const poor = technical(covering(70, 30, [finding('dom.page-title', 'critical')]));
    expect(poor).toMatchObject({ score: 65, grade: 'D' });
    expect(poor).not.toHaveProperty('held');
  });

  it('gives no grade when under half of the results concluded', () => {
    expect(technical(covering(50, 50)).grade).toBe('B');
    expect(technical(covering(49, 51))).toMatchObject({
      score: null,
      grade: null,
      missing: [],
      held: 'coverage',
    });
  });

  it('holds the grade at B when an agent has no result, and names it', () => {
    const failed = run([], { responsive: { status: 'failed', reason: 'the browser crashed' } });
    expect(technical(failed)).toMatchObject({
      score: 89,
      grade: 'B',
      missing: ['responsive'],
      held: 'agents',
    });
    expect(technical(run().filter((a) => a.agentId !== 'responsive'))).toMatchObject({ grade: 'B' });
  });

  it('names an agent without a result even when the grade is already lower', () => {
    const poor = technical(
      run([finding('dom.page-title', 'critical')], { performance: { status: 'inconclusive' } }),
    );
    expect(poor).toMatchObject({ score: 65, grade: 'D', missing: ['performance'] });
    expect(poor).not.toHaveProperty('held');
  });

  it('promises no more than the held grade for a fix', () => {
    const failed = run([finding('dom.unique-ids', 'minor')], { responsive: { status: 'inconclusive' } });
    expect(technical(failed)).toMatchObject({ score: 89, losses: [{ scoreIfFixed: 89 }] });
  });

  it('gives no grade when most agents have no result, and no verdict when none ran', () => {
    expect(technical([result('dom'), result('console')])).toMatchObject({
      score: null,
      grade: null,
      missing: ['visual', 'responsive', 'network', 'performance'],
      held: 'agents',
    });
    expect(judgeRun([], [])).toBeNull();
  });
});

describe('the design grade (ADR-0043)', () => {
  const criterion = (checkId: string, score: number, device = DESKTOP) =>
    check(checkId, score >= 80 ? 'passed' : 'review', {
      device,
      reason: 'measured',
      measurements: [{ name: DESIGN_SCORE, value: score, unit: 'points' }],
    });
  const designed = (checks: CheckResult[]) => run([], { visual: { checks } });

  /** Every criterion at full points on both devices, except those given. */
  const all = (scores: Record<string, number> = {}) =>
    DESIGN_CHECKS.flatMap(({ id }) =>
      [DESKTOP, PHONE].map((device) => criterion(id, scores[id] ?? 100, device)),
    );

  it('is 100 when every criterion is at its ideal', () => {
    const { design } = verdictOf(designed(all()));
    expect(design).toMatchObject({ score: 100, grade: 'A', measured: 100 });
    expect(design.facets.map((f) => [f.facet, f.points])).toEqual(FACETS.map((facet) => [facet, 0]));
  });

  it('loses a share of what is left with every criterion that falls short, more for a heavier one', () => {
    const { design, technical: works } = verdictOf(
      designed(all({ 'visual.text-size': 0, 'visual.palette': 50, 'visual.link-color': 0 })),
    );
    // 0.75 and 0.75 for two heavy ones at zero, 0.925 for a light one at half.
    expect(design).toMatchObject({ score: 52, grade: 'F', measured: 52 });
    const [simplicity, , color, craft] = design.facets;
    expect(simplicity?.points).toBe(0);
    expect(color?.criteria.slice(0, 2).map((c) => c.checkId)).toEqual([
      'visual.link-color',
      'visual.palette',
    ]);
    expect(craft?.criteria[0]).toMatchObject({ checkId: 'visual.text-size', score: 0 });
    const lost = design.facets.reduce((sum, f) => sum + f.points, 0);
    expect(Math.abs(lost - (100 - 100 * 0.75 * 0.75 * 0.925))).toBeLessThan(0.3);
    // How it looks takes nothing from how it works.
    expect(works.score).toBe(100);
    expect(works.coverage.denominator).toBe(0);
  });

  it('places a score among the popular sites the scales were set on', () => {
    const { deciles } = POPULAR_SITES;
    expect(deciles).toHaveLength(9);
    expect([...deciles]).toEqual([...deciles].sort((x, y) => x - y));
    expect([0, deciles[0], deciles[4], 100].map(aheadOfPopular)).toEqual([0, 1, 5, 9]);
  });

  it('takes each criterion as its mean over the computer and the phone', () => {
    const checks = all().filter((c) => c.checkId !== 'visual.density');
    const { design } = verdictOf(
      designed([...checks, criterion('visual.density', 100), criterion('visual.density', 40, PHONE)]),
    );
    expect(design.facets[0]?.criteria[0]).toMatchObject({
      checkId: 'visual.density',
      score: 70,
      devices: [
        { device: DESKTOP, score: 100 },
        { device: PHONE, score: 40 },
      ],
    });
  });

  it('has no score when the page let too few criteria be measured', () => {
    expect(verdictOf(designed([criterion('visual.density', 80)])).design).toMatchObject({
      score: null,
      grade: null,
      measured: null,
    });
  });

  it("averages what was measured with Claude's rating when the user asked for it", () => {
    const review: DesignReview = {
      language: 'en',
      impression: 'i',
      facets: FACETS.map((facet) => ({ facet, score: 40, comment: 'c' })),
      strengths: [],
      problems: [],
      model: 'claude-opus-5-6',
    };
    const { design } = verdictOf(designed(all()), { review });
    expect(design.facets[0]).toMatchObject({ points: 0, reviewed: 40 });
    expect(design).toMatchObject({ score: 70, grade: 'C', measured: 100, reviewed: 40 });
    expect(design.review).toEqual(review);
    // A page with nothing to measure keeps Claude's rating alone.
    expect(verdictOf(designed([]), { review }).design).toMatchObject({ score: 40, measured: null });
  });

  it('says why the review the user asked for is missing', () => {
    const { design } = verdictOf(designed(all()), { note: 'Claude did not review it (budget)' });
    expect(design).toMatchObject({ score: 100, reviewNote: 'Claude did not review it (budget)' });
    expect(design.reviewed).toBeUndefined();
  });
});

describe('lossesOf', () => {
  it('has nothing to share when nothing was lost', () => {
    expect(lossesOf([])).toEqual({ score: 100, losses: [] });
  });
});
