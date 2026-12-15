/** Tests for the check catalog, its sync with docs/CHECKS.md, judging, fingerprints and status (ADR-0019). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conditionProblem } from '../profile/conditions.ts';
import { CATALOG as SCENARIOS } from '../scenarios/catalog.ts';
import type { CheckResult, Finding } from '../schemas/contract.ts';
import { CHECKS, checkById, type CheckDefinition } from './catalog.ts';
import { fingerprint, normalizeEvidenceKey } from './fingerprint.ts';
import { allowedStatus, judgeCheck, judgeValue } from './judge.ts';
import { statusFromChecks } from './status.ts';

const doc = readFileSync(new URL('../../../../docs/CHECKS.md', import.meta.url), 'utf8');

const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** The row docs/CHECKS.md must show for a check. */
function row(check: CheckDefinition): string {
  const { oracle, quality, threshold } = check;
  const oracleCell =
    oracle.kind === 'standard'
      ? `standard: [${oracle.reference.source} ${oracle.reference.clause ?? ''}](${oracle.reference.url})`
      : oracle.kind;
  const limit = threshold
    ? `${threshold.metric} ${threshold.direction === 'at-most' ? '≤' : '≥'} ${String(threshold.pass)} ${threshold.unit}` +
      (threshold.review === undefined
        ? ''
        : `; review ${threshold.direction === 'at-most' ? '≤' : '≥'} ${String(threshold.review)} ${threshold.unit}`)
    : 'none';
  const cells = [
    `\`${check.id}\``,
    check.verifies,
    oracleCell,
    `${capitalized(quality.characteristic)}: ${quality.subcharacteristic}`,
    limit,
    check.severity,
    check.devices,
    `\`${check.scenarioId}\``,
  ];
  return `| ${cells.join(' | ')} |`;
}

describe('check catalog', () => {
  it('matches docs/CHECKS.md row for row', () => {
    const documented = doc.split('\n').filter((line) => /^\| `[a-z]+\.[a-z0-9-]+` \|/.test(line));
    expect(documented).toEqual(CHECKS.map(row));
  });

  it('gives every check a unique ID that starts with its agent', () => {
    expect(new Set(CHECKS.map((c) => c.id)).size).toBe(CHECKS.length);
    for (const check of CHECKS) expect(check.id.startsWith(`${check.agentId}.`)).toBe(true);
  });

  it('runs every check in a catalog scenario of the same agent, under valid conditions', () => {
    const scenarios = new Map(SCENARIOS.map((s) => [s.id, s]));
    for (const check of CHECKS) {
      expect(scenarios.get(check.scenarioId)?.agentId, check.id).toBe(check.agentId);
      for (const condition of check.appliesWhen ?? []) expect(conditionProblem(condition)).toBeUndefined();
    }
  });

  it('puts the review band past the pass limit, in the direction of the threshold', () => {
    for (const { id, threshold } of CHECKS) {
      if (threshold?.review === undefined) continue;
      const past =
        threshold.direction === 'at-most'
          ? threshold.review > threshold.pass
          : threshold.review < threshold.pass;
      expect(past, id).toBe(true);
    }
  });

  it('finds a check by its ID', () => {
    expect(checkById('performance.lcp')?.agentId).toBe('performance');
    expect(checkById('performance.nothing')).toBeUndefined();
  });
});

describe('judging', () => {
  const get = (id: string): CheckDefinition => {
    const check = checkById(id);
    if (!check) throw new Error(`${id} is not in the catalog`);
    return check;
  };
  const lcp = get('performance.lcp');
  const sticky = get('responsive.sticky-coverage');

  it('passes up to the limit, reviews within the band and fails past it', () => {
    expect([2_500, 2_501, 4_000, 4_001].map((v) => judgeCheck(lcp, v))).toEqual([
      'passed',
      'review',
      'review',
      'failed',
    ]);
  });

  it('mirrors the bands for an at-least threshold, and fails at once without a band', () => {
    const atLeast = { metric: 'contrast', unit: ':1', direction: 'at-least', pass: 4.5, review: 3 } as const;
    expect([5, 4, 2].map((v) => judgeValue(atLeast, v))).toEqual(['passed', 'review', 'failed']);
    expect(judgeValue({ metric: 'contrast', unit: ':1', direction: 'at-least', pass: 4.5 }, 4)).toBe(
      'failed',
    );
  });

  it('never fails a check with a heuristic oracle: it goes to review', () => {
    expect(judgeCheck(sticky, 45)).toBe('review');
    expect(allowedStatus(sticky, 'failed')).toBe('review');
    expect(allowedStatus(lcp, 'failed')).toBe('failed');
  });
});

describe('fingerprints', () => {
  it('ignores the query, the fragment, the host case and the order of the evidence', () => {
    expect(normalizeEvidenceKey('https://Shop.example/a.png?v=3#x')).toBe('https://shop.example/a.png');
    expect(normalizeEvidenceKey('  main  > img ')).toBe('main > img');
    expect(
      fingerprint('visual.images-load', 'iphone-15', ['https://shop.example/a.png?v=1', 'main img']),
    ).toBe(fingerprint('visual.images-load', 'iphone-15', ['main img', 'https://shop.example/a.png?v=2']));
  });

  it('changes with the check, the device or what the evidence points at', () => {
    const base = fingerprint('visual.images-load', 'iphone-15', ['main img']);
    expect(base).toMatch(/^[0-9a-f]{16}$/);
    expect(fingerprint('visual.images-load', 'desktop-24', ['main img'])).not.toBe(base);
    expect(fingerprint('console.no-errors', 'iphone-15', ['main img'])).not.toBe(base);
    expect(fingerprint('visual.images-load', 'iphone-15', ['footer img'])).not.toBe(base);
  });
});

describe('agent status from checks', () => {
  const result = (status: CheckResult['status'], reason?: string): CheckResult => ({
    checkId: 'performance.lcp',
    agentId: 'performance',
    status,
    ...(reason ? { reason } : {}),
    measurements: [],
    findingIds: [],
    fingerprint: '0123456789abcdef',
  });
  const finding = { id: 'f1' } as Finding;

  it('has issues with a failed or review check, or any finding', () => {
    expect(statusFromChecks([result('passed'), result('review', 'look at the hero')], [])).toEqual({
      status: 'issues',
    });
    expect(statusFromChecks([result('passed')], [finding])).toEqual({ status: 'issues' });
  });

  it('is inconclusive only when every applicable check is', () => {
    expect(
      statusFromChecks([result('inconclusive', 'blocked capture'), result('not-applicable', 'no forms')], []),
    ).toEqual({
      status: 'inconclusive',
      reason: 'every applicable check was inconclusive: blocked capture',
    });
    expect(statusFromChecks([result('inconclusive', 'blocked capture'), result('passed')], [])).toEqual({
      status: 'passed',
    });
    expect(statusFromChecks([result('not-applicable', 'no forms')], [])).toEqual({ status: 'passed' });
  });
});
