/**
 * FindingJoiner: the same defect on two devices is one finding with both, a
 * confirmation anywhere holds, and every finding ID is unique, with each
 * check result citing the joined IDs.
 */
import { describe, expect, it } from 'vitest';
import type { Analysis } from '../analyzers/confirm.ts';
import type { CheckReport } from '../orchestrator/agent-runner.ts';
import type { CheckResult, Finding } from '../schemas/contract.ts';
import { FindingJoiner } from './joined-findings.ts';

const finding = (checkId: string, n: number, title: string, over: Partial<Finding> = {}): Finding => ({
  id: `${checkId}#${String(n)}`,
  agentId: 'performance',
  checkId,
  title,
  description: 'What happened.',
  severity: 'minor',
  confidence: 'possible',
  recommendation: 'What to do.',
  evidence: [{ kind: 'note', text: 'Seen.' }],
  references: [],
  ...over,
});

const analysis = (checkId: string, device: string, findings: Finding[]): Analysis => ({
  report: { checkId, status: 'review', device, findingIds: findings.map((f) => f.id) },
  findings,
});

function recorder() {
  const reports: CheckReport[] = [];
  const ctx = {
    check: (report: CheckReport): CheckResult => {
      reports.push(report);
      return {
        ...report,
        agentId: 'performance',
        fingerprint: 'f',
        measurements: [],
        findingIds: report.findingIds ?? [],
      };
    },
  };
  return { ctx, reports };
}

describe('FindingJoiner', () => {
  it('joins the same defect on two devices into one finding with both devices', () => {
    const { ctx, reports } = recorder();
    const joiner = new FindingJoiner();
    const desktop = joiner.report(ctx, [
      analysis('performance.image-format', 'desktop-24', [
        finding('performance.image-format', 1, 'A heavy PNG: img.a', { confidence: 'confirmed' }),
      ]),
    ]);
    const phone = joiner.report(ctx, [
      analysis('performance.image-format', 'galaxy-s25', [
        finding('performance.image-format', 1, 'A heavy PNG: img.a'),
        finding('performance.image-format', 2, 'A heavy PNG: img.b'),
      ]),
    ]);
    expect(desktop.map((f) => [f.id, f.devices, f.confidence])).toEqual([
      ['performance.image-format#1', ['desktop-24', 'galaxy-s25'], 'confirmed'],
    ]);
    expect(phone.map((f) => [f.id, f.devices])).toEqual([['performance.image-format#2', ['galaxy-s25']]]);
    expect(reports.map((r) => r.findingIds)).toEqual([
      ['performance.image-format#1'],
      ['performance.image-format#1', 'performance.image-format#2'],
    ]);
  });

  it('numbers different findings of one check uniquely across presets', () => {
    const { ctx } = recorder();
    const joiner = new FindingJoiner();
    const all = [
      ...joiner.report(ctx, [
        analysis('performance.cls', 'lighthouse:mobile', [finding('performance.cls', 1, 'Shifts on mobile')]),
      ]),
      ...joiner.report(ctx, [
        analysis('performance.cls', 'lighthouse:desktop', [
          finding('performance.cls', 1, 'Shifts on desktop'),
        ]),
      ]),
    ];
    expect(all.map((f) => f.id)).toEqual(['performance.cls#1', 'performance.cls#2']);
  });

  it('lists a device once when it shows the same finding again', () => {
    const { ctx } = recorder();
    const joiner = new FindingJoiner();
    const [first] = joiner.report(ctx, [analysis('x.check', 'a', [finding('x.check', 1, 'T')])]);
    joiner.report(ctx, [analysis('x.check', 'a', [finding('x.check', 1, 'T')])]);
    expect(first?.devices).toEqual(['a']);
  });

  it('confirms a joined finding when the later device confirmed it', () => {
    const { ctx } = recorder();
    const joiner = new FindingJoiner();
    const [first] = joiner.report(ctx, [analysis('x.check', 'a', [finding('x.check', 1, 'T')])]);
    joiner.report(ctx, [analysis('x.check', 'b', [finding('x.check', 1, 'T', { confidence: 'confirmed' })])]);
    expect(first?.confidence).toBe('confirmed');
  });
});
