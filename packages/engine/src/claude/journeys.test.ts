import { describe, expect, it } from 'vitest';
import { MAX_SCENARIOS } from '../scenarios/planner.ts';
import type { SkillRef } from '../schemas/contract.ts';
import type { PlannedAgent } from '../schemas/messages.ts';
import {
  applyJourneys,
  checkJourney,
  JOURNEY_SCENARIO,
  MAX_JOURNEYS,
  type JourneySuggestion,
} from './journeys.ts';

type Agent = PlannedAgent & { skills: SkillRef[] };

const consoleAgent = (scenarios = 1): Agent => ({
  agentId: 'console',
  concurrency: 'shared-load',
  reason: 'planned',
  scenarios: Array.from({ length: scenarios }, (_, i) => ({
    id: `console.s${String(i)}`,
    reason: 'planned',
  })),
  skippedScenarios: [
    { id: JOURNEY_SCENARIO, reason: 'not applicable: it runs only the journeys the lead composes' },
  ],
  skills: [],
});

const openSpecs: JourneySuggestion = {
  name: 'open-specs',
  reason: 'the Specs tab sits inside the details accordion',
  steps: [
    { action: 'click', role: 'button', name: 'Product details' },
    { action: 'click', role: 'tab', name: 'Specs' },
    { action: 'wait', ms: 500 },
  ],
};

describe('checkJourney', () => {
  it('accepts a journey of safe steps on controls', () => {
    const checked = checkJourney(openSpecs);
    expect(checked).toEqual({
      journey: { id: 'journey.open-specs', reason: openSpecs.reason, steps: openSpecs.steps },
    });
  });

  it('refuses a control named on the deny list, as the executor would', () => {
    const checked = checkJourney({
      ...openSpecs,
      steps: [{ action: 'click', role: 'button', name: 'Buy now' }],
    });
    expect(checked).toEqual({
      problems: ['step "click Buy now" names "buy", which the executor never clicks'],
    });
  });

  it('refuses a hover on a denied name too', () => {
    const checked = checkJourney({
      ...openSpecs,
      steps: [{ action: 'hover', role: 'menuitem', name: 'Delete account' }],
    });
    expect('problems' in checked).toBe(true);
  });

  it.each([
    ['a bad name', { ...openSpecs, name: 'Open Specs!' }],
    ['no steps', { ...openSpecs, steps: [] }],
    ['an empty reason', { ...openSpecs, reason: '' }],
  ])('refuses %s', (_, suggestion) => {
    expect(checkJourney(suggestion)).toHaveProperty('problems');
  });
});

describe('applyJourneys', () => {
  it('adds the journeys that pass to the console agent and plans their scenario', () => {
    const agent = consoleAgent();
    const unsafe = {
      ...openSpecs,
      name: 'checkout',
      steps: [{ action: 'click' as const, role: 'button' as const, name: 'Checkout' }],
    };
    const result = applyJourneys(new Map([['console', agent]]), [openSpecs, unsafe]);
    expect(result.accepted).toBe(1);
    expect(result.dropped).toEqual([
      'journey.checkout: step "click Checkout" names "checkout", which the executor never clicks',
    ]);
    expect(agent.journeys?.map((j) => j.id)).toEqual(['journey.open-specs']);
    expect(agent.scenarios.at(-1)).toEqual({
      id: JOURNEY_SCENARIO,
      reason: 'the lead proposed 1 journeys for this page',
    });
    expect(agent.skippedScenarios).toEqual([]);
  });

  it('swaps out the lowest-risk scenario when the plan is full', () => {
    const agent = consoleAgent(MAX_SCENARIOS);
    applyJourneys(new Map([['console', agent]]), [openSpecs]);
    expect(agent.scenarios).toHaveLength(MAX_SCENARIOS);
    expect(agent.scenarios.at(-1)?.id).toBe(JOURNEY_SCENARIO);
    expect(agent.skippedScenarios).toEqual([
      { id: `console.s${String(MAX_SCENARIOS - 1)}`, reason: 'out of budget: the lead proposed journeys' },
    ]);
  });

  it(`takes at most ${String(MAX_JOURNEYS)} journeys and refuses a repeated name`, () => {
    const agent = consoleAgent();
    const named = (name: string) => ({ ...openSpecs, name });
    const result = applyJourneys(new Map([['console', agent]]), [
      named('a'),
      named('a'),
      named('b'),
      named('c'),
    ]);
    expect(result.accepted).toBe(2);
    expect(result.dropped).toEqual(['journey.a: a journey with this name exists']);
  });

  it('drops every journey when the console agent is not in the plan, and changes nothing', () => {
    const result = applyJourneys(new Map(), [openSpecs]);
    expect(result).toEqual({
      accepted: 0,
      dropped: ['journey.open-specs: the console agent is not in the plan'],
    });
  });

  it('leaves the plan alone when no journey passes', () => {
    const agent = consoleAgent();
    const before = structuredClone(agent);
    applyJourneys(new Map([['console', agent]]), [{ ...openSpecs, steps: [] }]);
    expect(agent).toEqual(before);
  });
});
