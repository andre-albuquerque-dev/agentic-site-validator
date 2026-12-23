/**
 * The run plan (docs/AGENTS.md, lead agent): which agents run, in which order,
 * how each one shares the machine, and why (ADR-0015), and the scenarios each
 * one runs, ranked by risk (scenarios/planner.ts).
 */
import type { ConditionFacts } from '../profile/conditions.ts';
import { planScenarios } from '../scenarios/planner.ts';
import { techniquesFor } from '../scenarios/test-basis.ts';
import type {
  AgentBrief,
  Budget,
  Journey,
  ScenarioRef,
  SiteProfile,
  SkillRef,
  SpecialistId,
} from '../schemas/contract.ts';
import type { PlannedAgent, RunPlan } from '../schemas/messages.ts';

/** An agent's place in the dispatch order, before its scenarios are planned. */
type Dispatch = Omit<PlannedAgent, 'scenarios' | 'skippedScenarios'>;

/**
 * Dispatch order. Shared-load agents come first so that, within the default
 * limit of three, they start together on the same page load; `responsive`, the
 * longest of the rest, starts before `visual`.
 */
export const DISPATCH: readonly Dispatch[] = [
  {
    agentId: 'console',
    concurrency: 'shared-load',
    reason: 'observes the desktop page load shared with network and dom',
  },
  {
    agentId: 'network',
    concurrency: 'shared-load',
    reason: 'observes the desktop page load shared with console and dom',
  },
  {
    agentId: 'dom',
    concurrency: 'shared-load',
    reason: 'reads the desktop page load shared with console and network',
  },
  {
    agentId: 'responsive',
    concurrency: 'own-context',
    reason: 'uses its own browser contexts, one per device',
  },
  { agentId: 'visual', concurrency: 'own-context', reason: 'uses its own browser context' },
  {
    agentId: 'performance',
    concurrency: 'exclusive',
    reason: 'runs alone after the others, so parallel load does not distort its measurements',
  },
];

/**
 * Browser contexts an agent may hold at once (ADR-0020): two for the agents
 * that compare devices, one for the rest, so one agent cannot take every slot.
 */
export function contextShare(agentId: SpecialistId): { id: SpecialistId; maxContexts: number } {
  return { id: agentId, maxContexts: agentId === 'responsive' || agentId === 'visual' ? 2 : 1 };
}

export const OBJECTIVES: Readonly<Record<SpecialistId, string>> = {
  console: 'Find console errors and warnings and explain their likely cause.',
  network: 'Find failed or slow requests, API errors, missing security headers and privacy signals.',
  dom: 'Check the DOM for accessibility, metadata and testability, and suggest stable selectors.',
  responsive: 'Check the layout on every device of the device matrix.',
  visual:
    'Find broken images, clipped or covered elements and visible error messages, and judge the design as a whole.',
  performance: 'Measure loading and interaction performance and identify what slows the page down.',
};

export const DEFAULT_BUDGET: Budget = { timeMs: 60_000, maxAttempts: 3, maxFollowUps: 3 };
export const DEFAULT_BUDGETS: Readonly<Partial<Record<SpecialistId, Budget>>> = {
  performance: { timeMs: 120_000, maxAttempts: 2, maxFollowUps: 2 },
};

/** The agent's budget: an override from the caller, its own default, or the general default. */
export function budgetFor(
  agentId: SpecialistId,
  overrides: Partial<Record<SpecialistId, Budget>> = {},
): Budget {
  return overrides[agentId] ?? DEFAULT_BUDGETS[agentId] ?? DEFAULT_BUDGET;
}

/** The brief an agent receives: its planned scenarios with their test techniques (ADR-0046) and, with Claude on, its skills (ADR-0012). */
export function briefFor(
  agentId: SpecialistId,
  budget: Budget,
  profile: SiteProfile,
  {
    scenarios = [],
    skills = [],
    journeys = [],
  }: { scenarios?: readonly ScenarioRef[]; skills?: readonly SkillRef[]; journeys?: readonly Journey[] } = {},
): AgentBrief {
  return {
    agentId,
    objective: OBJECTIVES[agentId],
    scenarios: [...scenarios],
    techniques: techniquesFor(scenarios.map((s) => s.id)),
    skills: [...skills],
    ...(journeys.length > 0 ? { journeys: [...journeys] } : {}),
    expectedOutput: 'agent-result@1',
    budget,
    profile,
  };
}

const refs = (list: readonly ScenarioRef[]): ScenarioRef[] => list.map(({ id, reason }) => ({ id, reason }));

export function createPlan(
  available: readonly SpecialistId[],
  profile: SiteProfile,
  { targetVerified = false }: Partial<Pick<ConditionFacts, 'targetVerified'>> = {},
): RunPlan {
  const plan: RunPlan = { agents: [], skipped: [] };
  for (const planned of DISPATCH) {
    const { agentId } = planned;
    if (profile.blocked) {
      plan.skipped.push({
        agentId,
        reason: `the page is blocked (${profile.blocked.kind}): ${profile.blocked.reason}`,
      });
    } else if (!available.includes(agentId)) {
      plan.skipped.push({ agentId, reason: 'this agent is not available in this build' });
    } else {
      const { scenarios, skipped } = planScenarios(agentId, { profile, targetVerified });
      plan.agents.push({ ...planned, scenarios: refs(scenarios), skippedScenarios: refs(skipped) });
    }
  }
  return plan;
}
