/**
 * What every analyzer ends with (analyzers/conclude.ts): a result the contract
 * accepts whatever the page did not say. A failure without evidence would be
 * refused, and would not lower the grade (ADR-0042).
 */
import { describe, expect, it } from 'vitest';
import { CHECKS, requireCheck } from '../checks/catalog.ts';
import { Finding } from '../schemas/contract.ts';
import { conclude, type Problem } from './conclude.ts';

const SOURCE = { id: 'A', device: 'desktop-24' };
const unnamed: Problem = { title: 'T', description: 'D', recommendation: 'R', evidence: [] };

describe('concluding a check', () => {
  const measured = CHECKS.flatMap((check) =>
    check.threshold && !check.design ? [{ id: check.id, check, threshold: check.threshold }] : [],
  );

  it.each(measured)(
    '$id has a finding with evidence when nothing explains its value',
    ({ check, threshold }) => {
      const value = threshold.direction === 'at-most' ? (threshold.review ?? threshold.pass) * 2 + 1 : -1;
      const { report, findings } = conclude(check, SOURCE, { value, problems: [] });
      expect(report.status).toBe(check.oracle.kind === 'heuristic' ? 'review' : 'failed');
      expect(report.findingIds).toEqual(findings.map((f) => f.id));
      expect(findings).toHaveLength(1);
      expect(Finding.safeParse(findings[0]).error).toBeUndefined();
      expect(findings[0]?.evidence).toEqual([
        { kind: 'note', text: expect.stringContaining(`${threshold.metric}: ${String(value)}`) as string },
      ]);
    },
  );

  it('gives what was measured as the evidence of a problem that names nothing on the page', () => {
    const { findings } = conclude(requireCheck('performance.fcp'), SOURCE, {
      value: 5200,
      problems: [unnamed],
    });
    expect(findings.map((f) => f.evidence)).toEqual([
      [
        {
          kind: 'note',
          text: 'FCP: 5200 ms, and the limit is at most 1800 ms',
        },
      ],
    ]);
  });

  it('gives its own words when nothing was measured either, and keeps the evidence a problem has', () => {
    const check = requireCheck('performance.savings');
    const named: Problem = { ...unnamed, evidence: [{ kind: 'selector', selector: 'main' }] };
    const { findings } = conclude(check, SOURCE, { problems: [unnamed, named] });
    expect(findings.map((f) => f.evidence)).toEqual([[{ kind: 'note', text: 'D' }], named.evidence]);
  });

  it('has no finding when the value is within its limit', () => {
    const { report, findings } = conclude(requireCheck('performance.fcp'), SOURCE, {
      value: 900,
      problems: [],
    });
    expect([report.status, findings]).toEqual(['passed', []]);
  });
});
