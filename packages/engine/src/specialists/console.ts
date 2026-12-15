/**
 * The console agent (agents/console.md): runs the scenarios of its brief, in
 * the brief's order of risk, over the run's captures (ADR-0018). Each check
 * that finds errors is confirmed on another load before its findings are
 * called confirmed (ADR-0022): capture B for the page load, capture R for the
 * interactions.
 */
import { confirmByReproduction, type Analysis } from '../analyzers/confirm.ts';
import {
  analyzeConsoleErrors,
  analyzeHydration,
  analyzeInteractionErrors,
  analyzeThirdPartyErrors,
  consoleErrors,
} from '../analyzers/console-errors.ts';
import { unavailableReason, type CaptureOutcome } from '../capture/captures.ts';
import type { AgentContext, SpecialistAgent } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { AgentOutput, Finding, ScenarioRef } from '../schemas/contract.ts';

type Analyze = (capture: CaptureData) => Analysis;

interface Plan {
  checkId: string;
  analyze: Analyze;
  first: (ctx: AgentContext) => Promise<CaptureOutcome>;
  again: (ctx: AgentContext) => Promise<CaptureOutcome>;
  /** The load `again` takes: checks confirmed on the same load share its one follow-up. */
  againId: 'B' | 'R';
}

const loadA = (ctx: AgentContext): Promise<CaptureOutcome> =>
  Promise.resolve(
    ctx.captures.a ? { capture: ctx.captures.a } : { unavailable: 'capture A was not recorded' },
  );
// Without capture A, B would be the first load: there would be nothing to confirm it against.
const loadB = (ctx: AgentContext): Promise<CaptureOutcome> =>
  ctx.captures.a
    ? ctx.captures.reproduction()
    : Promise.resolve({ unavailable: 'capture A was not recorded' });

function plans(planned: ReadonlySet<string>): Readonly<Record<string, Plan>> {
  const separate = {
    hydration: planned.has('console.hydration'),
    thirdParty: planned.has('console.third-party'),
  };
  return {
    'console.core': {
      checkId: 'console.no-errors',
      analyze: (capture) => analyzeConsoleErrors(capture, separate),
      first: loadA,
      again: loadB,
      againId: 'B',
    },
    'console.hydration': {
      checkId: 'console.no-hydration-errors',
      analyze: analyzeHydration,
      first: loadA,
      again: loadB,
      againId: 'B',
    },
    'console.third-party': {
      checkId: 'console.third-party-errors',
      analyze: analyzeThirdPartyErrors,
      first: loadA,
      again: loadB,
      againId: 'B',
    },
    'console.interaction-smoke': {
      checkId: 'console.no-interaction-errors',
      analyze: analyzeInteractionErrors,
      first: (ctx) => ctx.captures.interaction(),
      again: (ctx) => ctx.captures.interactionReplay(),
      againId: 'R',
    },
  };
}

export const consoleAgent: SpecialistAgent = {
  id: 'console',
  async run(ctx: AgentContext): Promise<AgentOutput> {
    const scenarios = ctx.brief.scenarios;
    const byScenario = plans(new Set(scenarios.map((s) => s.id)));
    const findings: Finding[] = [];
    // One follow-up per load taken to confirm, however many checks read it.
    const followUps = new Map<string, boolean>();
    const followUp = (plan: Plan) => (what: string) => {
      const granted = followUps.get(plan.againId) ?? ctx.followUp(`${what} (capture ${plan.againId})`);
      followUps.set(plan.againId, granted);
      return granted;
    };
    const scenariosRun: string[] = [];
    const scenariosSkipped: ScenarioRef[] = [];
    for (const { id } of scenarios) {
      const plan = byScenario[id];
      if (!plan) {
        scenariosSkipped.push({ id, reason: 'this version of the console agent does not run it' });
        continue;
      }
      ctx.signal.throwIfAborted();
      findings.push(...(await runScenario(ctx, plan, followUp(plan))));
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

async function runScenario(
  ctx: AgentContext,
  plan: Plan,
  followUp: (what: string) => boolean,
): Promise<Finding[]> {
  const outcome = await plan.first(ctx);
  if (!('capture' in outcome)) {
    const reason = unavailableReason(outcome) ?? 'no capture';
    ctx.check({ checkId: plan.checkId, status: 'inconclusive', reason });
    return [];
  }
  const analysis = await confirmByReproduction(plan.analyze(outcome.capture), plan.analyze, {
    reproduce: () => plan.again(ctx),
    followUp,
  });
  ctx.check(analysis.report);
  return analysis.findings;
}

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
