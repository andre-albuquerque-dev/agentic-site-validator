/**
 * Risk-based scenario planning (ADR-0009, section 3): the applicable
 * scenarios of one agent, ranked by risk, the impact of a defect on this type
 * of page times the likelihood the profile suggests, with the reason for every
 * scenario chosen or skipped. Deterministic: the same profile gives the same
 * plan, so the report can show why each scenario ran.
 */
import type { ConditionFacts } from '../profile/conditions.ts';
import type { SpecialistId } from '../schemas/contract.ts';
import { CATALOG, PRIORITIES, type ScenarioDefinition } from './catalog.ts';

export interface PlannedScenario {
  id: string;
  reason: string;
  /** Impact times likelihood; higher runs first. */
  risk: number;
}

export interface ScenarioPlan {
  scenarios: PlannedScenario[];
  skipped: { id: string; reason: string }[];
}

/** Scenarios per agent and run (ADR-0009, section 8; `max-scenarios` in agents/). */
export const MAX_SCENARIOS = 10;

const PRIORITY_IMPACT = 3;
const CORE_IMPACT = 2;
const OTHER_IMPACT = 1;
/** Likelihood when reconnaissance cannot see the signal. */
const UNKNOWN_LIKELIHOOD = 0.5;

function impact(scenario: ScenarioDefinition, facts: ConditionFacts): { value: number; note?: string } {
  const { pageType } = facts.profile;
  const rank = PRIORITIES[pageType]?.indexOf(scenario.id) ?? -1;
  // Earlier in the page type's list ranks higher, and every listed one outranks the rest.
  if (rank >= 0) return { value: PRIORITY_IMPACT - rank / 10, note: `ranked first for ${pageType} pages` };
  return { value: scenario.core ? CORE_IMPACT : OTHER_IMPACT };
}

/** The scenarios one agent runs on this page, highest risk first, and those it skips. */
export function planScenarios(
  agentId: SpecialistId,
  facts: ConditionFacts,
  max = MAX_SCENARIOS,
): ScenarioPlan {
  const plan: ScenarioPlan = { scenarios: [], skipped: [] };
  for (const scenario of CATALOG.filter((s) => s.agentId === agentId)) {
    const { applies, reason } = scenario.rule(facts);
    if (applies === false) {
      plan.skipped.push({ id: scenario.id, reason: `not applicable: ${reason}` });
      continue;
    }
    const { value, note } = impact(scenario, facts);
    const likelihood = applies === true ? 1 : UNKNOWN_LIKELIHOOD;
    const notes = [reason, note, applies === 'unknown' ? 'the agent confirms it applies' : undefined];
    plan.scenarios.push({
      id: scenario.id,
      reason: notes.filter(Boolean).join('; '),
      risk: Math.round(value * likelihood * 100) / 100,
    });
  }
  // A stable sort keeps the catalog order between equal risks.
  plan.scenarios.sort((a, b) => b.risk - a.risk);
  for (const extra of plan.scenarios.splice(max)) {
    plan.skipped.push({ id: extra.id, reason: `out of budget: more than ${String(max)} scenarios` });
  }
  return plan;
}
