/** Tests for the check catalog, its sync with docs/CHECKS.md, judging, fingerprints and status (ADR-0019). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { conditionProblem } from '../profile/conditions.ts';
import { CATALOG as SCENARIOS } from '../scenarios/catalog.ts';
import type { CheckResult, Finding } from '../schemas/contract.ts';
import { CHECKS, checkById, type CheckDefinition } from './catalog.ts';
import { DESIGN_CHECKS, FACETS, pointsFor, type DesignCheck, type Scale } from './design.ts';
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

/** The row docs/CHECKS.md must show for a design criterion. */
function designRow({ id, verifies, oracle, severity, design }: DesignCheck): string {
  const { facet, metric, label, unit, scale, phone } = design;
  const shown = (value: number) =>
    unit === '%'
      ? `${String(Math.round(value * 100))}%`
      : unit === 'count'
        ? String(value)
        : `${String(value)} ${unit}`;
  const range = ({ good, poor }: Scale) => `${shown(good)} to ${shown(poor)}`;
  const source = 'reference' in oracle && oracle.reference;
  const cells = [
    `\`${id}\``,
    verifies,
    facet,
    `${label} (\`${metric}\`)`,
    range(scale) + (phone ? `; phone ${range(phone)}` : ''),
    severity,
    source ? `[${source.source}, ${source.clause ?? ''}](${source.url})` : 'rule of thumb',
  ];
  return `| ${cells.join(' | ')} |`;
}

const DESIGN_IDS = new Set(DESIGN_CHECKS.map((c) => c.id));

describe('check catalog', () => {
  it('matches docs/CHECKS.md row for row', () => {
    const documented = doc.split('\n').filter((line) => /^\| `[a-z]+\.[a-z0-9-]+` \|/.test(line));
    const defects = CHECKS.filter((c) => !DESIGN_IDS.has(c.id)).map(row);
    const designed = documented.filter((line) => DESIGN_IDS.has(/`([^`]+)`/.exec(line)?.[1] ?? ''));
    expect(documented.filter((line) => !designed.includes(line))).toEqual(defects);
    expect(designed).toEqual(DESIGN_CHECKS.map(designRow));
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

  it('judges design by every facet, with heuristics only: taste never fails a page', () => {
    expect(new Set(DESIGN_CHECKS.map((c) => c.design.facet))).toEqual(new Set(FACETS));
    expect(DESIGN_CHECKS.every((c) => c.oracle.kind === 'heuristic')).toBe(true);
    expect(CHECKS.filter((c) => c.design)).toEqual(DESIGN_CHECKS);
  });

  it('gives points in a straight line between the ideal and the worst, whichever is larger', () => {
    const criterion = (scale: Scale, phone?: Scale) =>
      ({
        facet: 'craft',
        metric: 'hues',
        label: 'x',
        unit: 'count',
        scale,
        ...(phone && { phone }),
      }) as const;
    const fewer = criterion({ good: 100, poor: 300 });
    expect([50, 100, 200, 300, 900].map((v) => pointsFor(v, fewer, false))).toEqual([100, 100, 50, 0, 0]);
    const more = criterion({ good: 30, poor: 10 }, { good: 20, poor: 10 });
    expect([40, 30, 15, 10, 0].map((v) => pointsFor(v, more, false))).toEqual([100, 100, 25, 0, 0]);
    expect([20, 15, 10].map((v) => pointsFor(v, more, true))).toEqual([100, 50, 0]);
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

  it('is no issue when only the looks fall short: the design grade tells that', () => {
    const plain = { ...result('review', "text in the browser's font: 100 %"), checkId: 'visual.typeface' };
    expect(statusFromChecks([result('passed'), plain], [])).toEqual({ status: 'passed' });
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
