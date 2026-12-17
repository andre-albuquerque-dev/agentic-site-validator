/**
 * Journeys the lead composes with Claude (ADR-0009, section 7; ADR-0031): short
 * sequences of safe actions on this page's controls, which the console agent
 * runs while it watches for errors. Code validates each one before it reaches
 * a brief, as it validates catalog scenarios:
 *
 * - the steps come from the safe action vocabulary only, and typing is not in it;
 * - a click or a hover points at an interface control by role and accessible name,
 *   never at a link or a form field, and never at a name on the deny list;
 * - at most twenty steps, at most three journeys a run.
 *
 * At run time the safe action executor checks every element again, so a name
 * that passes here still cannot reach a link, a submit button or a purchase.
 */
import { z } from 'zod';
import { deniedWord } from '../scenarios/click-classifier.ts';
import { MAX_SCENARIOS } from '../scenarios/planner.ts';
import { Journey, JourneyStep, MAX_JOURNEY_STEPS, type SkillRef } from '../schemas/contract.ts';
import type { PlannedAgent } from '../schemas/messages.ts';

export const MAX_JOURNEYS = 3;
/** The catalog scenario that runs the journeys. */
export const JOURNEY_SCENARIO = 'console.proposed-journeys';

export const JourneySuggestion = z.strictObject({
  /** The journey's topic in kebab case, such as `open-size-guide`. */
  name: z.string(),
  reason: z.string().min(1).max(200),
  steps: z.array(JourneyStep).max(MAX_JOURNEY_STEPS),
});
export type JourneySuggestion = z.infer<typeof JourneySuggestion>;

type Agent = PlannedAgent & { skills: SkillRef[] };

/** Why a suggested journey cannot run, or the journey. */
export function checkJourney(suggestion: JourneySuggestion): { journey: Journey } | { problems: string[] } {
  const parsed = Journey.safeParse({
    id: `journey.${suggestion.name}`,
    reason: suggestion.reason,
    steps: suggestion.steps,
  });
  if (!parsed.success)
    return { problems: [`not a valid journey: ${z.prettifyError(parsed.error).split('\n')[0] ?? ''}`] };
  const denied = parsed.data.steps.flatMap((step) => {
    if (step.action !== 'click' && step.action !== 'hover') return [];
    const word = deniedWord(step.name);
    return word
      ? [`step "${step.action} ${step.name}" names "${word}", which the executor never clicks`]
      : [];
  });
  return denied.length > 0 ? { problems: denied } : { journey: parsed.data };
}

/** Adds the journeys that pass to the console agent; returns how many, and why the others were dropped. */
export function applyJourneys(
  agents: ReadonlyMap<string, Agent>,
  suggestions: readonly JourneySuggestion[],
): { accepted: number; dropped: string[] } {
  const console = agents.get('console');
  const dropped: string[] = [];
  let accepted = 0;
  for (const suggestion of suggestions.slice(0, MAX_JOURNEYS)) {
    const checked = admit(console, suggestion);
    if ('problems' in checked) {
      dropped.push(`journey.${suggestion.name}: ${checked.problems.join('; ')}`);
      continue;
    }
    checked.agent.journeys = [...(checked.agent.journeys ?? []), checked.journey];
    accepted++;
  }
  if (console && accepted > 0) planScenario(console, accepted);
  return { accepted, dropped };
}

/** The journey and the agent it joins, or why it cannot. */
function admit(
  agent: Agent | undefined,
  suggestion: JourneySuggestion,
): { agent: Agent; journey: Journey } | { problems: string[] } {
  if (!agent) return { problems: ['the console agent is not in the plan'] };
  if (agent.journeys?.some((j) => j.id === `journey.${suggestion.name}`))
    return { problems: ['a journey with this name exists'] };
  const checked = checkJourney(suggestion);
  return 'journey' in checked ? { agent, journey: checked.journey } : checked;
}

/** Puts the journeys scenario in the console agent's plan; the lowest-risk one leaves if the plan is full. */
function planScenario(agent: Agent, count: number): void {
  agent.skippedScenarios = agent.skippedScenarios.filter((s) => s.id !== JOURNEY_SCENARIO);
  if (agent.scenarios.some((s) => s.id === JOURNEY_SCENARIO)) return;
  if (agent.scenarios.length >= MAX_SCENARIOS) {
    const last = agent.scenarios.pop();
    if (last)
      agent.skippedScenarios.push({ id: last.id, reason: `out of budget: the lead proposed journeys` });
  }
  agent.scenarios.push({
    id: JOURNEY_SCENARIO,
    reason: `the lead proposed ${String(count)} journeys for this page`,
  });
}
