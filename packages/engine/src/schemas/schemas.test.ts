import { describe, expect, it } from 'vitest';
import { AgentOutput, AgentResult, Finding, Observation } from './contract.ts';
import { BusEvent } from './messages.ts';

const finding = {
  id: 'visual-1',
  agentId: 'visual',
  severity: 'major',
  confidence: 'confirmed',
  title: 'Hero image does not load',
  description: 'The image request returns 404.',
  evidence: [{ kind: 'selector', selector: 'img.hero' }],
  recommendation: 'Fix the image URL.',
  references: [],
};

const result = {
  agentId: 'visual',
  status: 'issues',
  startedAt: '2026-12-13T10:00:00.000Z',
  durationMs: 1200,
  attempts: 1,
  steps: [
    { name: 'load', status: 'passed', attempt: 1, startedAt: '2026-12-13T10:00:00.000Z', durationMs: 900 },
  ],
  findings: [finding],
  metrics: { images: 12 },
  coverage: { scenariosRun: ['visual.core'], scenariosSkipped: [], capsReached: [] },
  checks: [],
};

describe('agent contract', () => {
  it('accepts a valid finding and result', () => {
    expect(Finding.parse(finding)).toEqual(finding);
    expect(AgentResult.parse(result)).toEqual(result);
  });

  it('takes references as source, clause and an HTTPS link, at most five', () => {
    const wcag = { source: 'WCAG 2.2', clause: '1.4.10', url: 'https://www.w3.org/TR/WCAG22/#reflow' };
    expect(Finding.parse({ ...finding, references: [wcag, { source: 'RFC 9110' }] }).references).toEqual([
      wcag,
      { source: 'RFC 9110' },
    ]);
    const invalid = [
      ['WCAG 2.2 SC 1.4.10'],
      [{ source: '' }],
      [{ ...wcag, url: 'http://www.w3.org/TR/WCAG22/' }],
      [{ ...wcag, url: 'javascript:alert(1)' }],
      [{ ...wcag, note: 'extra' }],
      Array.from({ length: 6 }, () => wcag),
    ];
    for (const references of invalid)
      expect(Finding.safeParse({ ...finding, references }).success).toBe(false);
  });

  it('requires evidence for every finding', () => {
    expect(Finding.safeParse({ ...finding, evidence: [] }).success).toBe(false);
  });

  it('rejects unknown fields, so typos cannot hide data', () => {
    expect(Finding.safeParse({ ...finding, severty: 'minor' }).success).toBe(false);
  });

  it('requires a reason for inconclusive and failed results', () => {
    expect(AgentResult.safeParse({ ...result, status: 'inconclusive' }).success).toBe(false);
    expect(AgentResult.safeParse({ ...result, status: 'failed', reason: 'crashed' }).success).toBe(true);
    const output = { status: 'inconclusive', findings: [], metrics: {}, coverage: result.coverage };
    expect(AgentOutput.safeParse(output).success).toBe(false);
    expect(AgentOutput.safeParse({ ...output, reason: '  ' }).success).toBe(false);
  });

  it('rejects an agent that does not exist', () => {
    expect(AgentResult.safeParse({ ...result, agentId: 'seo' }).success).toBe(false);
  });

  it('accepts only dotted observation types', () => {
    const obs = {
      id: 'o1',
      type: 'network.request.failed',
      source: 'network',
      data: {},
      at: '2026-12-13T10:00:00.000Z',
    };
    expect(Observation.safeParse(obs).success).toBe(true);
    expect(Observation.safeParse({ ...obs, type: 'Failed' }).success).toBe(false);
  });
});

describe('bus events', () => {
  const envelope = { runId: 'r1', seq: 0, at: '2026-12-13T10:00:00.000Z', sender: 'lead' };

  it('validates the payload against the schema of its type', () => {
    const ok = { ...envelope, type: 'run.completed', payload: { status: 'completed' } };
    expect(BusEvent.safeParse(ok).success).toBe(true);
    expect(BusEvent.safeParse({ ...ok, payload: { status: 'done' } }).success).toBe(false);
  });

  it('rejects an unknown message type', () => {
    expect(BusEvent.safeParse({ ...envelope, type: 'agent.chat', payload: {} }).success).toBe(false);
  });
});
