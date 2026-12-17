/**
 * The console agent (agents/console.md): runs the scenarios of its brief, in
 * the brief's order of risk, over the run's captures (ADR-0018). Each check
 * that finds errors is confirmed on another load before its findings are
 * called confirmed (ADR-0022): capture B for the page load, capture R for the
 * interactions.
 */
import {
  analyzeConsoleErrors,
  analyzeHydration,
  analyzeInteractionErrors,
  analyzeThirdPartyErrors,
  consoleErrors,
} from '../analyzers/console-errors.ts';
import { proposedJourneys } from './console-journeys.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput, Finding, ScenarioRef } from '../schemas/contract.ts';
import { ON_INTERACTIONS, ON_LOAD, runChecks, type CheckRun, type Loads } from './checks-on-captures.ts';

/** One check per scenario, and the loads it reads. */
type Plan = CheckRun & { loads: Loads };

function plans(planned: ReadonlySet<string>): Readonly<Record<string, Plan>> {
  const separate = {
    hydration: planned.has('console.hydration'),
    thirdParty: planned.has('console.third-party'),
  };
  return {
    'console.core': {
      checkId: 'console.no-errors',
      analyze: (capture) => analyzeConsoleErrors(capture, separate),
      loads: ON_LOAD,
    },
    'console.hydration': {
      checkId: 'console.no-hydration-errors',
      analyze: analyzeHydration,
      loads: ON_LOAD,
    },
    'console.third-party': {
      checkId: 'console.third-party-errors',
      analyze: analyzeThirdPartyErrors,
      loads: ON_LOAD,
    },
    'console.interaction-smoke': {
      checkId: 'console.no-interaction-errors',
      analyze: analyzeInteractionErrors,
      loads: ON_INTERACTIONS,
    },
  };
}

export const consoleAgent: SpecialistAgent = {
  id: 'console',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const scenarios = ctx.brief.scenarios;
    const byScenario = plans(new Set(scenarios.map((s) => s.id)));
    const findings: Finding[] = [];
    const scenariosRun: string[] = [];
    const scenariosSkipped: ScenarioRef[] = [];
    for (const { id } of scenarios) {
      if (id === 'console.proposed-journeys') {
        findings.push(...(await proposedJourneys(ctx)));
        scenariosRun.push(id);
        continue;
      }
      const plan = byScenario[id];
      if (!plan) {
        scenariosSkipped.push({ id, reason: 'this version of the console agent does not run it' });
        continue;
      }
      ctx.signal.throwIfAborted();
      findings.push(...(await runChecks(ctx, plan.loads, [plan])));
      scenariosRun.push(id);
    }
    return {
      status: findings.length > 0 ? 'issues' : 'passed',
      findings,
      metrics: loadMetrics(ctx.captures.a),
      coverage: { scenariosRun, scenariosSkipped, capsReached: ctx.captures.a?.capsReached ?? [] },
    };
  },
};

/** The console's totals on the page load: a noisy console is a maintainability signal for the judge. */
function loadMetrics(capture: CaptureData | undefined): Record<string, number> {
  if (!capture) return {};
  const errors = consoleErrors(capture);
  return {
    'console.errors': errors.length,
    'console.third-party-errors': errors.filter((e) => e.thirdParty).length,
    'console.warnings': capture.console.filter((c) => c.level === 'warning').length,
    'console.uncaught-exceptions': capture.pageErrors.length,
  };
}
