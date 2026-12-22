/** The medals follow the results: each one says what was proved, or what is left. */
import { describe, expect, it } from 'vitest';
import { report, verdict, withVerdict } from '../testing/sample.ts';
import type { ReportSummary } from './api.ts';
import { medalsOf, SPECIALIST_MEDALS, type MedalId } from './medals.ts';
import { definition, problemsOf } from './report.ts';

const medal = (id: MedalId, of = report, previous?: ReportSummary) =>
  medalsOf(of, previous).find((m) => m.id === id);

const before = (design: number, technical: number) =>
  ({ startedAt: '2026-01-01', design: { score: design }, technical: { score: technical } }) as ReportSummary;

describe('the medals', () => {
  it('give a grade its metal, and say how far the next one is', () => {
    const grade = (score: number, letter: 'A' | 'B' | 'C' | 'D' | 'F') =>
      medal('technical', withVerdict({ technical: { score, grade: letter } }));
    expect(grade(95, 'A')).toEqual({ id: 'technical', earned: true, tier: 'gold' });
    expect(grade(84, 'B')).toMatchObject({ tier: 'silver', next: { tier: 'gold', points: 6 } });
    expect(grade(70, 'C')).toMatchObject({ tier: 'bronze', next: { tier: 'silver', points: 10 } });
    expect(grade(47, 'F')).toEqual({
      id: 'technical',
      earned: false,
      next: { tier: 'bronze', points: 23 },
    });
    expect(medal('design', withVerdict({ design: { score: null, grade: null } }))).toMatchObject({
      earned: false,
      unknown: true,
    });
  });

  it('are not won in an area with a problem that costs points', () => {
    const { failed, toCheck } = problemsOf(report);
    for (const id of SPECIALIST_MEDALS) {
      const problems = [...failed, ...toCheck].filter((p) => definition(p.checkId)?.agentId === id).length;
      const own = medal(id);
      if (problems > 0) expect(own).toEqual({ id, earned: false, problems });
      else expect(own?.earned).toBe(own?.unknown !== true);
    }
    expect(medalsOf(report).some((m) => m.problems)).toBe(true);
  });

  it('are never won by an agent that did not finish', () => {
    const won = SPECIALIST_MEDALS.filter((id) => medal(id)?.earned);
    expect(won.length).toBeGreaterThan(0);
    const none = withVerdict({ technical: { missing: [...SPECIALIST_MEDALS] } });
    for (const id of won) expect(medal(id, none)).toEqual({ id, earned: false, unknown: true });
  });

  it('reward progress only when a grade went up and none went down', () => {
    const [design, technical] = [verdict.design.score ?? 0, verdict.technical.score ?? 0];
    expect(medal('progress')).toMatchObject({ earned: false, unknown: true });
    expect(medal('progress', report, before(design, technical - 1))?.earned).toBe(true);
    expect(medal('progress', report, before(design, technical))?.earned).toBe(false);
    expect(medal('progress', report, before(design + 1, technical - 1))?.earned).toBe(false);
  });

  it('need a verdict', () => {
    expect(medalsOf({ ...report, verdict: null })).toEqual([]);
  });
});
