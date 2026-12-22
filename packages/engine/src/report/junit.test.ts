import { describe, expect, it } from 'vitest';
import type { AgentResult, CheckResult, Finding } from '../schemas/contract.ts';
import { escapeXml, toJUnit } from './junit.ts';

const check = (status: CheckResult['status'], extra: Partial<CheckResult> = {}): CheckResult => ({
  checkId: 'dom.unique-ids',
  agentId: 'dom',
  status,
  measurements: [],
  findingIds: [],
  fingerprint: '0123456789abcdef',
  ...extra,
});

const finding = (id: string, title: string): Finding => ({
  id,
  agentId: 'dom',
  severity: 'major',
  confidence: 'confirmed',
  title,
  description: 'd',
  evidence: [{ kind: 'selector', selector: '#a' }],
  recommendation: 'r',
  references: [],
});

const agent = (checks: CheckResult[], extra: Partial<AgentResult> = {}): AgentResult => ({
  agentId: 'dom',
  status: 'passed',
  findings: [],
  metrics: {},
  coverage: { scenariosRun: [], scenariosSkipped: [], capsReached: [] },
  startedAt: '2026-12-17T10:00:00.000Z',
  durationMs: 1500,
  attempts: 1,
  steps: [],
  checks,
  ...extra,
});

describe('toJUnit', () => {
  it('writes one suite per agent and one case per check and device, with the totals', () => {
    const xml = toJUnit({
      durationMs: 2000,
      agents: [
        agent(
          [
            check('passed', { device: 'desktop-24' }),
            check('failed', { device: 'mobile-6', findingIds: ['f1'] }),
            check('inconclusive', { checkId: 'dom.alt-text', reason: 'no images' }),
            check('not-applicable', { checkId: 'dom.forms', reason: 'no form' }),
          ],
          { status: 'issues', findings: [finding('f1', 'Duplicate id "main"')] },
        ),
      ],
    });
    expect(xml).toContain(
      '<testsuites name="agentic-site-validator" tests="4" failures="1" errors="0" skipped="2" time="2.000">',
    );
    expect(xml).toContain('<testsuite name="dom" tests="4" failures="1" errors="0" skipped="2" time="1.500"');
    expect(xml).toContain('<testcase classname="dom" name="dom.unique-ids [desktop-24]"/>');
    expect(xml).toContain('<failure type="failed" message="Duplicate id &quot;main&quot;"/>');
    expect(xml).toContain('<skipped message="inconclusive: no images"/>');
    expect(xml).toContain('<skipped message="not-applicable: no form"/>');
  });

  it('never fails a build for how the page looks, even when review fails it', () => {
    const plain = check('review', { checkId: 'visual.typeface', reason: 'plain' });
    const report = { durationMs: 0, agents: [agent([plain])] };
    expect(toJUnit(report, { failOnReview: true })).toContain('failures="0"');
  });

  it('passes a check for review with a marker, and fails it only on request', () => {
    const report = { durationMs: 0, agents: [agent([check('review', { reason: 'look at the hero' })])] };
    const lenient = toJUnit(report);
    expect(lenient).toContain('failures="0"');
    expect(lenient).toContain('<system-out>review: look at the hero</system-out>');
    const strict = toJUnit(report, { failOnReview: true });
    expect(strict).toContain('failures="1"');
    expect(strict).toContain('<failure type="review" message="look at the hero"/>');
  });

  it('falls back to what the check verifies when it has no reason and cites no finding', () => {
    const xml = toJUnit({ durationMs: 0, agents: [agent([check('review', { findingIds: ['gone'] })])] });
    expect(xml).toMatch(/review: [A-Z]/);
    expect(xml).not.toContain('review: dom.unique-ids');
  });

  it('reports an agent that failed before any check as an error, never as an empty pass', () => {
    const xml = toJUnit({
      durationMs: 0,
      agents: [agent([], { status: 'failed', reason: 'browser <crashed>' })],
    });
    expect(xml).toContain('tests="1" failures="0" errors="1" skipped="0"');
    expect(xml).toContain('<error message="browser &lt;crashed&gt;"/>');
  });

  it('counts the error in the run totals, and never for an agent that passed without checks', () => {
    const xml = toJUnit({
      durationMs: 0,
      agents: [agent([], { status: 'failed', reason: 'x' }), agent([], { agentId: 'console' })],
    });
    expect(xml).toContain('<testsuites name="agentic-site-validator" tests="1" failures="0" errors="1"');
    expect(xml).toContain('<testsuite name="console" tests="0" failures="0" errors="0"');
  });

  it('keeps an agent that failed after its checks to the checks alone', () => {
    const xml = toJUnit({
      durationMs: 0,
      agents: [agent([check('passed')], { status: 'failed', reason: 'x' })],
    });
    expect(xml).toContain('errors="0"');
  });
});

describe('escapeXml', () => {
  it('escapes markup and drops characters XML cannot hold', () => {
    expect(escapeXml(`a&b<c>"d"'e'\u0000\u0008f\u{1F600}`)).toBe(
      'a&amp;b&lt;c&gt;&quot;d&quot;&apos;e&apos;f\u{1F600}',
    );
  });
});
