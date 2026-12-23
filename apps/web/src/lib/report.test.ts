/** What the report shows, on a real report and on the cases it does not hold. */
import type { BusEvent } from '@agentic-site-validator/engine';
import { describe, expect, it } from 'vitest';
import { report, verdict, withResults, withVerdict } from '../testing/sample.ts';
import type { ReportSummary } from './api.ts';
import {
  anchorOf,
  citedChecks,
  definition,
  facetsOf,
  goodOf,
  measuredOf,
  movedSince,
  outcomesOf,
  previousOf,
  prioritiesOf,
  problemsOf,
  scoreAfter,
  screenGroups,
  screenResults,
  screensOf,
  screensReached,
  sourcesOf,
  subjectsOf,
  tally,
  tallyOf,
  worst,
  writtenIn,
} from './report.ts';

const sum = (values: readonly number[]) => values.reduce((a, b) => a + b, 0);
/** A score is a whole number, rounded down (judge/score.ts). */
const scoreLess = (lost: readonly { points: number }[]) => Math.floor(100 - sum(lost.map((l) => l.points)));
const allOf = (r: typeof report) =>
  Object.values(problemsOf(r)).flat() as ReturnType<typeof problemsOf>['failed'];

describe('the criteria of a report', () => {
  it('count once over their screens, failed on one is failed, in the catalog’s order', () => {
    const outcomes = outcomesOf(report);
    const ids = outcomes.map((o) => o.checkId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(outcomes.flatMap((o) => o.results)).toHaveLength(report.agents.flatMap((a) => a.checks).length);
    expect(worst(['passed', 'not-applicable', 'failed', 'review'])).toBe('failed');
    expect(worst(['not-applicable', 'inconclusive'])).toBe('inconclusive');
    expect(worst([])).toBe('not-applicable');
  });

  it('are evaluated when they reached a result, and the technical ones have their own count', () => {
    const all = tally(outcomesOf(report));
    const technical = tallyOf(report);
    expect(all.passed + all.failed + all.review).toBe(all.evaluated);
    expect(all.evaluated).toBeLessThan(all.all);
    const design = verdict.design.facets.flatMap((f) => f.criteria);
    expect(all.evaluated - technical.evaluated).toBe(design.length);
  });
});

describe('the problems', () => {
  const { failed, toCheck, free } = problemsOf(report);

  it('come costliest first, what failed apart from what to check and from what cost nothing', () => {
    for (const list of [failed, toCheck]) {
      const points = list.map((p) => p.points);
      expect(points).toEqual([...points].sort((a, b) => b - a));
    }
    expect(failed.every((p) => p.status === 'failed')).toBe(true);
    expect(toCheck.every((p) => p.status === 'review')).toBe(true);
    expect(free.map((p) => p.checkId)).toEqual(['performance.savings']);
    expect([...failed, ...toCheck, ...free].every((p) => !definition(p.checkId)?.design)).toBe(true);
  });

  it('hold every point the technical grade lost', () => {
    expect(scoreLess(allOf(report))).toBe(verdict.technical.score);
  });

  it('say where the points of a shared cause were counted', () => {
    const images = failed.find((p) => p.checkId === 'visual.images-load');
    expect(images).toMatchObject({ points: 0, countedWith: 'network.no-failed-requests', evaluatedOn: 8 });
    expect(failed.find((p) => p.checkId === 'network.no-failed-requests')?.countedWith).toBeUndefined();
  });

  it('name their screens only when there was more than one to compare', () => {
    const on = (devices: [string, 'failed' | 'passed'][]) =>
      allOf(
        withResults(
          devices.map(([device, status]) => ({ checkId: 'responsive.no-overflow', device, status })),
        ),
      ).map(screensOf);
    expect(on([['desktop-24', 'failed']])).toEqual([{ ids: [], all: false }]);
    expect(
      on([
        ['desktop-24', 'passed'],
        ['iphone-17', 'failed'],
        ['galaxy-s25', 'failed'],
      ]),
    ).toEqual([{ ids: ['galaxy-s25', 'iphone-17'], all: false }]);
    expect(
      on([
        ['desktop-24', 'failed'],
        ['galaxy-s25', 'failed'],
      ]),
    ).toEqual([{ ids: ['galaxy-s25', 'desktop-24'], all: true }]);
  });

  it('are measured where they are farthest from their limit', () => {
    const metric = definition('performance.lcp')?.threshold?.metric ?? '';
    const measured = (value: number) => [{ name: metric, value, unit: 'ms' }];
    const slow = withResults([
      {
        checkId: 'performance.lcp',
        status: 'review',
        device: 'lighthouse:desktop',
        measurements: measured(2600),
      },
      {
        checkId: 'performance.lcp',
        status: 'failed',
        device: 'lighthouse:mobile',
        measurements: measured(5200),
      },
    ]);
    expect(allOf(slow).map(measuredOf)).toEqual([{ value: 5200, unit: 'ms', device: 'lighthouse:mobile' }]);
  });
});

describe('the design', () => {
  it('splits its lost points among the four facets, and its criteria by whether they need work', () => {
    const facets = facetsOf(report);
    expect(facets.map((f) => f.facet)).toEqual(['simplicity', 'variety', 'color', 'craft']);
    expect(scoreLess(facets)).toBe(verdict.design.score);
    expect(facets.flatMap((f) => f.improve).every((p) => p.score < 80)).toBe(true);
    expect(facets.flatMap((f) => f.good).every((p) => p.score >= 80)).toBe(true);
  });

  it('brings what was measured on each device, and words of the page that show it', () => {
    const agents = report.agents.map((a) => ({
      ...a,
      checks: a.checks.map((c) => (c.checkId === 'visual.typeface' ? { ...c, examples: ['Order now'] } : c)),
    }));
    const typeface = facetsOf({ ...report, agents })
      .flatMap((f) => f.improve)
      .find((p) => p.checkId === 'visual.typeface');
    expect(typeface?.examples).toEqual(['Order now']);
    expect(typeface?.measures).toEqual([
      { device: 'desktop-24', score: 0, value: 100 },
      { device: 'galaxy-s25', score: 0, value: 100 },
    ]);
  });

  it('praises only what has nothing left to fix', () => {
    const { facets, characteristics } = goodOf(report);
    expect(facets).toEqual(['simplicity', 'color']);
    const met = report.quality.characteristics.filter((c) => c.rating === 'meets' && c.checks.passed >= 3);
    expect(characteristics).toEqual(met.map((c) => c.characteristic));
  });
});

describe('where to start', () => {
  const { steps, totals } = prioritiesOf(report);

  it('takes the five that cost the most, some of each grade, and says what each fix is worth', () => {
    expect(steps).toHaveLength(5);
    expect(new Set(steps.map((s) => s.grade))).toEqual(new Set(['technical', 'design']));
    for (const grade of ['technical', 'design'] as const) {
      const own = steps.filter((s) => s.grade === grade);
      expect(own[0]?.before).toBe(verdict[grade].score);
      own.slice(1).forEach((s, i) => {
        expect(s.before).toBe(own[i]?.after);
      });
      expect(totals).toContainEqual({ grade, from: verdict[grade].score, to: own.at(-1)?.after });
    }
  });

  it('gives back all of a grade when everything in it is fixed, and nothing when nothing is', () => {
    expect(scoreAfter(36, 36)).toBe(100);
    expect(scoreAfter(36, 0)).toBe(64);
    expect(scoreAfter(0, 0)).toBe(100);
    expect(scoreAfter(36, 18)).toBe(80);
  });

  it('promises no more than a B to a run that did not see the whole page', () => {
    const thin = withVerdict({ technical: { coverage: { numerator: 50, denominator: 100, value: 0.5 } } });
    const reached = prioritiesOf(thin).totals.find((t) => t.grade === 'technical');
    expect(totals.find((t) => t.grade === 'technical')?.to).toBeGreaterThan(89);
    expect(reached?.to).toBe(89);
  });

  it('counts Claude’s half of the design as it is: fixes move the measured half', () => {
    const reviewed = prioritiesOf(withVerdict({ design: { score: 52, reviewed: 50 } }));
    const measured = totals.find((t) => t.grade === 'design')?.to ?? 0;
    expect(reviewed.totals.find((t) => t.grade === 'design')?.to).toBe(Math.floor((measured + 50) / 2));
  });

  it('has nothing to say without grades, or when nothing cost points', () => {
    expect(prioritiesOf({ ...report, verdict: null })).toEqual({ steps: [], totals: [] });
    const clean = withVerdict({
      technical: { score: 100, grade: 'A', losses: [] },
      design: { score: 100, grade: 'A', facets: [] },
    });
    expect(prioritiesOf(clean).steps).toEqual([]);
  });
});

describe('the screens', () => {
  const on = (device: string, status: 'passed' | 'failed' | 'inconclusive') => ({
    checkId: 'responsive.no-overflow',
    device,
    status,
  });
  const partial = withResults([
    on('desktop-24', 'passed'),
    on('desktop-19', 'inconclusive'),
    on('iphone-17', 'failed'),
    on('galaxy-s25', 'failed'),
  ]);

  it('tell those the page opened on from those it did not', () => {
    const { reached, missed } = screensReached(partial);
    expect(reached.map((s) => s.id)).toEqual(['galaxy-s25', 'iphone-17', 'desktop-24']);
    expect(missed.map((s) => s.id)).toEqual(['desktop-19']);
  });

  it('gather by how many problems showed, the most first', () => {
    expect(screenGroups(screenResults(partial, allOf(partial)))).toEqual([
      { problems: 1, screens: ['galaxy-s25', 'iphone-17'] },
      { problems: 0, screens: ['desktop-24'] },
    ]);
  });

  it('leave out what was looked at on two of them alone: it says nothing about the others', () => {
    const pair = withResults([on('desktop-24', 'passed'), on('galaxy-s25', 'failed')]);
    expect(screenGroups(screenResults(pair, allOf(pair)))).toEqual([
      { problems: 0, screens: ['galaxy-s25', 'desktop-24'] },
    ]);
  });
});

describe('the basis', () => {
  it('grades every ISO/IEC 25010 characteristic by its technical criteria alone', () => {
    const subjects = subjectsOf(report);
    expect(subjects).toHaveLength(9);
    expect(subjects.find((s) => s.characteristic === 'safety')).toMatchObject({ evaluated: 0 });
    expect(sum(subjects.map((s) => s.evaluated))).toBe(tallyOf(report).evaluated);
  });

  it('cites each source once, the most used first', () => {
    const sources = sourcesOf(outcomesOf(report).map((o) => o.checkId));
    expect(new Set(sources.map((s) => s.source)).size).toBe(sources.length);
    const counts = sources.map((s) => s.criteria);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
    expect(sourcesOf(['no.such-check'])).toEqual([]);
  });

  it('finds the criteria behind what a letter cites: a finding, a shared cause or a criterion', () => {
    const [shared] = report.incidents.filter((i) => i.findingIds.length > 1);
    expect(citedChecks(report, [shared?.id ?? ''])).toEqual([
      'network.no-failed-requests',
      'visual.images-load',
    ]);
    expect(citedChecks(report, ['visual.images-load#1', 'visual.typeface', 'nothing'])).toEqual([
      'visual.images-load',
      'visual.typeface',
    ]);
    expect(anchorOf('visual.typeface')).toBe('design-visual.typeface');
    expect(anchorOf('visual.images-load')).toBe('problem-visual.images-load');
  });
});

describe('two evaluations of the same page', () => {
  const summary = (change: Partial<ReportSummary>): ReportSummary => ({
    runId: '1',
    url: report.url,
    status: 'completed',
    technical: { grade: 'F', score: 41 },
    design: { grade: 'F', score: 54 },
    startedAt: '2026-12-01T10:00:00.000Z',
    finishedAt: '2026-12-01T10:01:00.000Z',
    deletesAt: '2026-12-31T10:00:00.000Z',
    ...change,
  });

  it('compare with the last one before it that finished under the same rules', () => {
    const list = [
      summary({ runId: 'older' }),
      summary({ runId: 'last', startedAt: '2026-12-02T10:00:00.000Z' }),
      summary({ runId: 'later', startedAt: '2999-01-01T10:00:00.000Z' }),
      summary({ runId: 'other page', url: 'https://other.example/', startedAt: '2026-12-03T10:00:00.000Z' }),
      summary({ runId: 'cancelled', status: 'cancelled', startedAt: '2026-12-03T10:00:00.000Z' }),
      summary({
        runId: 'before the design had a grade',
        design: { grade: null, score: null },
        startedAt: '2026-12-03T10:00:00.000Z',
      }),
    ];
    expect(previousOf(report, list)?.runId).toBe('last');
    expect(previousOf(report, [])).toBeUndefined();
  });

  it('say how far each grade moved, and nothing of a grade one of them lacks', () => {
    expect(movedSince(summary({}), verdict)).toEqual([
      { grade: 'design', then: 54, now: verdict.design.score },
      { grade: 'technical', then: 41, now: verdict.technical.score },
    ]);
    expect(movedSince(summary({ design: { grade: null, score: null } }), verdict)).toHaveLength(1);
    expect(movedSince(summary({ earlierScales: true }), verdict).map((m) => m.grade)).toEqual(['technical']);
    expect(movedSince(summary({}), null)).toEqual([]);
  });
});

it('knows the language Claude was asked to write in, English when none was', () => {
  const ask = (language?: 'pt') =>
    writtenIn({
      ...report,
      events: report.events.map((e): BusEvent =>
        e.type === 'run.started'
          ? {
              ...e,
              payload: {
                ...e.payload,
                options: { allowLocal: true, claude: true, ...(language ? { language } : {}) },
              },
            }
          : e,
      ),
    });
  expect(ask('pt')).toBe('pt');
  expect(ask()).toBe('en');
  expect(writtenIn({ ...report, events: [] })).toBe('en');
});
