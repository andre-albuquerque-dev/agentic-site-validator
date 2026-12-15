/** Unit tests for the plan and the supervisor. */
import { describe, expect, it } from 'vitest';
import { createPlan } from './plan.ts';
import type { HelpKind, HelpRequest, SiteProfile } from '../schemas/contract.ts';
import { ALTERNATIVE_STRATEGIES, STRATEGIES, Supervisor } from './supervisor.ts';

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
  const help = (over: Partial<HelpRequest> = {}): HelpRequest => ({
    agentId: 'visual',
    reason: 'stuck',
    attempt: 1,
    ...over,
  });

  it('offers each alternative strategy once, per agent, then gives up', () => {
    const supervisor = new Supervisor();
    const ask = (attempt: number) => supervisor.decide(help({ attempt }));

    const strategies = ALTERNATIVE_STRATEGIES.map((_, i) => ask(i + 1).strategy);
    expect(strategies).toEqual(ALTERNATIVE_STRATEGIES.map((s) => s.strategy));
    expect(ask(3).action).toBe('mark-inconclusive');
    // Another agent's history is separate.
    expect(supervisor.decide(help({ agentId: 'dom' })).action).toBe('retry-alternative');
  });

  it.each([
    ['overlay', ['dismiss-overlay']],
    ['unsettled', ['dom-stability', 'longer-readiness']],
    ['detached', ['wait-dom-stable']],
    ['repeated-failure', ['fresh-context']],
    ['blocked', []],
    ['budget', []],
  ] satisfies [HelpKind, string[]][])(
    'answers %s with the strategies of the lead table, never twice',
    (kind, ladder) => {
      const supervisor = new Supervisor();
      const offered = ladder.map(() => supervisor.decide(help({ kind })).strategy);
      expect(offered).toEqual(ladder);
      expect(supervisor.decide(help({ kind })).action).toBe('mark-inconclusive');
      expect(STRATEGIES[kind].map((s) => s.strategy)).toEqual(ladder);
    },
  );

  it('never retries a site that blocked or slowed the run', () => {
    const directive = new Supervisor().decide(help({ kind: 'blocked', reason: 'HTTP 429 on reload' }));
    expect(directive).toMatchObject({ action: 'mark-inconclusive' });
    expect(directive.reason).toBe(
      'the site blocked or slowed the run, so it is not retried: HTTP 429 on reload',
    );
  });

  it('offers no strategy on the last attempt, which could not use it', () => {
    const directive = new Supervisor().decide(help({ attemptsLeft: 0 }));
    expect(directive.action).toBe('mark-inconclusive');
    expect(directive.reason).toBe('no attempt left to try another strategy: stuck');
  });

  it('skips a scenario at its dead end and keeps the agent going on the others', () => {
    const supervisor = new Supervisor();
    const ask = () => supervisor.decide(help({ kind: 'detached', scenarioId: 'visual.carousel' }));
    expect(ask().action).toBe('retry-alternative');
    expect(ask()).toMatchObject({ action: 'skip-scenario', scenarioId: 'visual.carousel' });
    // Another scenario of the same agent starts with its own ladder.
    expect(supervisor.decide(help({ kind: 'detached', scenarioId: 'visual.core' })).action).toBe(
      'retry-alternative',
    );
  });

  it('keeps a partial result when the agent already reported checks', () => {
    const directive = new Supervisor().decide(help({ kind: 'budget', checksReported: 4 }));
    expect(directive.action).toBe('accept-partial');
    expect(directive.reason).toMatch(/keep the checks already reported$/);
  });
});
