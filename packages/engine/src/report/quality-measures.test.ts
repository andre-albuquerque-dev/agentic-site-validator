/** Unit tests for the report's quality measures (docs/QUALITY-MODEL.md). */
import { describe, expect, it } from 'vitest';
import type { AgentResult, CheckResult, Confidence, Finding, Severity } from '../schemas/contract.ts';
import type { RunPlan } from '../schemas/messages.ts';
import { Quality } from '../schemas/report.ts';
import { consolidate } from './incidents.ts';
import { checkOutcomes, qualityMeasures, rate, ratio } from './quality-measures.ts';

const finding = (
  id: string,
  severity: Severity = 'major',
  confidence: Confidence = 'confirmed',
): Finding => ({
  id,
  agentId: 'console',
  severity,
  confidence,
  title: id,
  description: 'd',
  evidence: [{ kind: 'note', text: id }],
  recommendation: 'r',
  references: [],
});

const result = (
  checkId: string,
  status: CheckResult['status'],
  extra: Partial<CheckResult> = {},
): CheckResult => ({
  checkId,
  agentId: (checkId.split('.')[0] ?? 'console') as CheckResult['agentId'],
  status,
  measurements: [],
  findingIds: [],
  fingerprint: '0123456789abcdef',
  ...(status === 'inconclusive' || status === 'not-applicable' ? { reason: 'why' } : {}),
  ...extra,
});

const agent = (
  checks: CheckResult[],
  findings: Finding[] = [],
  scenariosRun: string[] = [],
): AgentResult => ({
  agentId: 'console',
  status: 'issues',
  findings,
  metrics: {},
  coverage: { scenariosRun, scenariosSkipped: [], capsReached: [] },
  startedAt: '2026-12-15T00:00:00.000Z',
  durationMs: 1,
  attempts: 1,
  steps: [],
  checks,
});

const measure = (agents: AgentResult[], status: 'completed' | 'blocked' = 'completed', plan?: RunPlan) =>
  Quality.parse(
    qualityMeasures({ status, agents, plan, incidents: consolidate(agents.flatMap((a) => a.findings)) }),
  );

describe('checkOutcomes', () => {
  it('counts a check once over its devices, the most telling status first', () => {
    const outcomes = checkOutcomes([
      agent([
        result('responsive.no-horizontal-scroll', 'passed', { device: 'a' }),
        result('responsive.no-horizontal-scroll', 'failed', { device: 'b', findingIds: ['f'] }),
        result('responsive.sticky-coverage', 'passed', { device: 'a' }),
        result('responsive.sticky-coverage', 'inconclusive', { device: 'b' }),
        result('console.no-errors', 'inconclusive'),
        result('console.no-hydration-errors', 'not-applicable'),
      ]),
    ]);
    expect(outcomes.map((o) => [o.check.id, o.status])).toEqual([
      ['responsive.no-horizontal-scroll', 'failed'],
      ['responsive.sticky-coverage', 'passed'],
      ['console.no-errors', 'inconclusive'],
      ['console.no-hydration-errors', 'not-applicable'],
    ]);
  });

  it("takes a failure's severity from the findings it cites and its confidence from the result", () => {
    const [blank] = checkOutcomes([
      agent(
        [result('console.no-errors', 'failed', { findingIds: ['f'], confidence: 'likely' })],
        [finding('f', 'critical', 'confirmed')],
      ),
    ]);
    expect(blank).toMatchObject({ severity: 'critical', confidence: 'likely' });
    const [plain] = checkOutcomes([agent([result('console.no-errors', 'failed', { findingIds: ['x'] })])]);
    expect(plain).toMatchObject({ severity: 'major' });
    expect(plain?.confidence).toBeUndefined();
  });
});

describe('rate', () => {
  const one = (checks: CheckResult[], findings: Finding[] = []) =>
    rate(checkOutcomes([agent(checks, findings)]));
  const failed = (confidence: Confidence, severity: Severity = 'major') =>
    one(
      [result('console.no-errors', 'failed', { findingIds: ['f'], confidence })],
      [finding('f', severity, confidence)],
    );

  it('does not meet with a critical failure, or a major one that is confirmed', () => {
    expect(failed('confirmed')).toBe('does-not-meet');
    expect(failed('possible', 'critical')).toBe('does-not-meet');
  });

  it('partly meets with any other failure or a check for review', () => {
    expect(failed('possible')).toBe('partly-meets');
    expect(failed('confirmed', 'minor')).toBe('partly-meets');
    expect(one([result('console.third-party-errors', 'review', { reason: 'look' })])).toBe('partly-meets');
  });

  it('meets when every decided check passed, and is not assessed when none concluded', () => {
    expect(
      one([result('console.no-errors', 'passed'), result('console.no-hydration-errors', 'inconclusive')]),
    ).toBe('meets');
    expect(one([result('console.no-errors', 'inconclusive')])).toBe('not-assessed');
    expect(one([])).toBe('not-assessed');
  });
});

describe('qualityMeasures', () => {
  it('keeps A and B for every ratio, with no value when B is 0', () => {
    expect(ratio(2, 3)).toEqual({ numerator: 2, denominator: 3, value: 0.667 });
    expect(ratio(0, 0)).toEqual({ numerator: 0, denominator: 0, value: null });
  });

  it('computes pass rate, evaluation coverage and the confirmation rate', () => {
    const q = measure([
      agent(
        [
          result('console.no-errors', 'passed'),
          result('console.no-interaction-errors', 'failed', { findingIds: ['f'], confidence: 'possible' }),
          result('console.third-party-errors', 'review', { findingIds: ['g'] }),
          result('console.no-hydration-errors', 'inconclusive'),
          result('network.no-failed-requests', 'not-applicable'),
        ],
        [finding('f', 'major', 'possible'), finding('g', 'minor', 'confirmed')],
      ),
    ]);
    expect(q.checks).toEqual({ passed: 1, failed: 1, review: 1, inconclusive: 1, 'not-applicable': 1 });
    expect(q.passRate).toEqual({ numerator: 1, denominator: 2, value: 0.5 });
    expect(q.evaluationCoverage).toEqual({ numerator: 3, denominator: 4, value: 0.75 });
    expect(q.confirmationRate).toEqual({ numerator: 1, denominator: 2, value: 0.5 });
    expect(q.findings.major).toEqual({ confirmed: 0, likely: 0, possible: 1 });
    expect(q.findings.minor.confirmed).toBe(1);
    expect(q.incidents).toEqual({ count: 2, findingsPerIncident: 1 });
  });

  it('rates every characteristic of ISO/IEC 25010:2023, in the model order', () => {
    const q = measure([
      agent(
        [
          result('console.no-errors', 'failed', { findingIds: ['f'], confidence: 'confirmed' }),
          result('console.third-party-errors', 'passed'),
        ],
        [finding('f')],
      ),
    ]);
    expect(q.characteristics.map((c) => c.characteristic)).toEqual([
      'functional suitability',
      'performance efficiency',
      'compatibility',
      'interaction capability',
      'reliability',
      'security',
      'maintainability',
      'flexibility',
      'safety',
    ]);
    const rating = Object.fromEntries(q.characteristics.map((c) => [c.characteristic, c.rating]));
    expect(rating).toMatchObject({
      reliability: 'does-not-meet',
      compatibility: 'meets',
      security: 'not-assessed',
    });
  });

  it('lists conformance gaps per standard and clause, leaving out other oracles', () => {
    const q = measure([
      agent(
        [
          result('responsive.no-horizontal-scroll', 'failed', { findingIds: ['f'] }),
          result('network.no-failed-requests', 'failed', { findingIds: ['f'] }),
          result('console.no-errors', 'failed', { findingIds: ['f'] }),
          result('performance.lcp', 'passed'),
        ],
        [finding('f')],
      ),
    ]);
    expect(q.conformanceGaps).toEqual([
      {
        source: 'WCAG 2.2',
        clause: '1.4.10',
        url: 'https://www.w3.org/TR/WCAG22/#reflow',
        checkIds: ['responsive.no-horizontal-scroll'],
      },
      expect.objectContaining({ source: 'RFC 9110', clause: '15', checkIds: ['network.no-failed-requests'] }),
    ]);
  });

  it('measures scenario coverage over the applicable scenarios', () => {
    const plan: RunPlan = {
      agents: [
        {
          agentId: 'console',
          concurrency: 'shared-load',
          reason: 'r',
          scenarios: [
            { id: 'console.a', reason: 'r' },
            { id: 'console.b', reason: 'r' },
            { id: 'console.c', reason: 'r' },
          ],
          skippedScenarios: [
            { id: 'console.d', reason: 'out of budget: more than 3 scenarios' },
            { id: 'console.e', reason: 'not applicable: no forms' },
          ],
        },
      ],
      skipped: [],
    };
    const q = measure([agent([], [], ['console.a', 'console.b'])], 'completed', plan);
    expect(q.scenarioCoverage).toEqual({ numerator: 2, denominator: 4, value: 0.5 });
    expect(measure([agent([])]).scenarioCoverage.value).toBeNull();
  });
});

describe('release recommendation', () => {
  const release = (checks: CheckResult[], findings: Finding[] = [], status?: 'completed' | 'blocked') =>
    measure([agent(checks, findings)], status).release;

  it('is not ready with a blocking failure, and names it', () => {
    expect(
      release(
        [result('console.no-errors', 'failed', { findingIds: ['f'], confidence: 'confirmed' })],
        [finding('f')],
      ),
    ).toEqual({ recommendation: 'not-ready', reasons: ['console.no-errors failed (major, confirmed)'] });
  });

  it('is ready with risks for other failures, reviews and low coverage', () => {
    const { recommendation, reasons } = release(
      [
        result('console.no-errors', 'failed', { findingIds: ['f'], confidence: 'possible' }),
        result('console.third-party-errors', 'review', { reason: 'look' }),
        result('console.no-hydration-errors', 'inconclusive'),
        result('console.no-interaction-errors', 'inconclusive'),
      ],
      [finding('f', 'major', 'possible')],
    );
    expect(recommendation).toBe('ready-with-risks');
    expect(reasons).toEqual([
      'console.no-errors failed (major, possible)',
      'console.third-party-errors needs review',
      'evaluation coverage is 0.5: 2 of 4 checks concluded, below 0.8',
    ]);
  });

  it('is ready when every decided check passed with enough coverage', () => {
    expect(release([result('console.no-errors', 'passed'), result('performance.lcp', 'passed')])).toEqual({
      recommendation: 'ready',
      reasons: ['every decided check passed; 2 of 2 checks concluded'],
    });
  });

  it('is not assessed when the run did not complete or no check concluded', () => {
    expect(release([result('console.no-errors', 'passed')], [], 'blocked')).toEqual({
      recommendation: 'not-assessed',
      reasons: ['the run did not complete: it ended blocked'],
    });
    expect(release([result('console.no-errors', 'inconclusive')]).recommendation).toBe('not-assessed');
  });
});
