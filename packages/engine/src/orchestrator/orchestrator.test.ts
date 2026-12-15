/** Unit tests for the plan and the supervisor. */
import { describe, expect, it } from 'vitest';
import type { SiteProfile } from '../schemas/contract.ts';
import { createPlan } from './plan.ts';
import { ALTERNATIVE_STRATEGIES, Supervisor } from './supervisor.ts';

const profile: SiteProfile = {
  url: 'https://shop.example/',
  finalUrl: 'https://shop.example/',
  redirects: [],
  pageType: 'store',
  rendering: 'server',
  language: { declared: 'en', alternates: [] },
  technologies: [],
  features: [],
  inventory: {
    links: 0,
    buttons: 0,
    forms: 0,
    fields: 0,
    images: 0,
    iframes: 0,
    videos: 0,
    headings: 0,
    requests: 0,
    thirdPartyRequests: 0,
  },
  evidence: [],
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
