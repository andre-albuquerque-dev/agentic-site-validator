/** Unit tests for the plan, the supervisor and incident consolidation. */
import { describe, expect, it } from 'vitest';
import type { Finding, SiteProfile } from '../schemas/contract.ts';
import { consolidate, evidenceKey } from '../report/incidents.ts';
import { createPlan } from './plan.ts';
import { ALTERNATIVE_STRATEGIES, Supervisor } from './supervisor.ts';

const profile: SiteProfile = {
  url: 'https://shop.example/',
  finalUrl: 'https://shop.example/',
  pageType: 'store',
  technologies: [],
  features: [],
};

describe('createPlan', () => {
  it('keeps dispatch order and skips agents that are not available', () => {
    const plan = createPlan(['performance', 'console', 'visual'], profile);
    expect(plan.agents.map((a) => [a.agentId, a.concurrency])).toEqual([
      ['console', 'shared-load'],
      ['visual', 'own-context'],
      ['performance', 'exclusive'],
    ]);
    expect(plan.skipped.map((s) => s.agentId)).toEqual(['network', 'dom', 'responsive']);
    expect(plan.skipped[0]?.reason).toBe('this agent is not available in this build');
  });
});

describe('Supervisor', () => {
  it('offers each alternative strategy once, per agent, then gives up', () => {
    const supervisor = new Supervisor();
    const ask = (attempt: number) => supervisor.decide({ agentId: 'visual', reason: 'stuck', attempt });

    const strategies = ALTERNATIVE_STRATEGIES.map((_, i) => ask(i + 1).strategy);
    expect(strategies).toEqual(ALTERNATIVE_STRATEGIES.map((s) => s.strategy));
    expect(ask(3).action).toBe('mark-inconclusive');
    // Another agent's history is separate.
    expect(supervisor.decide({ agentId: 'dom', reason: 'stuck', attempt: 1 }).action).toBe(
      'retry-alternative',
    );
  });
});

describe('consolidate', () => {
  const base = (
    id: string,
    evidence: Finding['evidence'],
    severity: Finding['severity'] = 'minor',
  ): Finding => ({
    id,
    agentId: 'dom',
    severity,
    confidence: 'likely',
    title: 't',
    description: 'd',
    evidence,
    recommendation: 'r',
    references: [],
  });
  const sel = (selector: string) => ({ kind: 'selector' as const, selector });

  it('joins findings transitively through chains of shared evidence', () => {
    const incidents = consolidate([
      base('a', [sel('#x')]),
      base('b', [sel('#x'), sel('#y')], 'major'),
      base('c', [sel('#y')]),
      base('d', [sel('#z')]),
    ]);
    expect(incidents.map((i) => i.findingIds)).toEqual([['a', 'b', 'c'], ['d']]);
    expect(incidents[0]?.severity).toBe('major');
    expect(incidents[0]?.sharedEvidence).toEqual(['selector:#x', 'selector:#y']);
  });

  it('never joins findings through screenshots or notes', () => {
    const shot = { kind: 'screenshot' as const, path: 'shot.png' };
    expect(evidenceKey(shot)).toBeUndefined();
    expect(consolidate([base('a', [shot]), base('b', [shot])])).toHaveLength(2);
  });

  it('treats request methods case-insensitively', () => {
    const req = (method: string) => ({ kind: 'request' as const, method, url: 'https://shop.example/a' });
    expect(evidenceKey(req('get'))).toBe(evidenceKey(req('GET')));
  });
});
