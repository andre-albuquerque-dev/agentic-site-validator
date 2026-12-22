/**
 * How a specialist runs its checks over the run's captures (ADR-0018): each
 * check reads its first capture, and one that finds defects is confirmed on
 * another load before its findings are called confirmed (ADR-0022). Checks
 * confirmed on the same load share its one follow-up.
 */
import { UNREADABLE } from '../analyzers/conclude.ts';
import { confirmByReproduction, type Analysis } from '../analyzers/confirm.ts';
import { unavailableReason, type CaptureOutcome } from '../capture/captures.ts';
import { errorMessage } from '../core/errors.ts';
import type { AgentContext } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import type { Finding } from '../schemas/contract.ts';

export type Analyze = (capture: CaptureData) => Analysis;

/** Which capture a check reads first, and the load that confirms what it finds. */
export interface Loads {
  first: (ctx: AgentContext) => Promise<CaptureOutcome>;
  again: (ctx: AgentContext) => Promise<CaptureOutcome>;
  againId: 'B' | 'R';
}

const NO_A = 'capture A was not recorded';

/** The page load: capture A, confirmed on capture B. */
export const ON_LOAD: Loads = {
  first: (ctx) => Promise.resolve(ctx.captures.a ? { capture: ctx.captures.a } : { unavailable: NO_A }),
  // Without capture A, B would be the first load: there would be nothing to confirm it against.
  again: (ctx) => (ctx.captures.a ? ctx.captures.reproduction() : Promise.resolve({ unavailable: NO_A })),
  againId: 'B',
};

/** The safe interactions: capture I, confirmed on capture R, the interactions replayed. */
export const ON_INTERACTIONS: Loads = {
  first: (ctx) => ctx.captures.interaction(),
  again: (ctx) => ctx.captures.interactionReplay(),
  againId: 'R',
};

export interface CheckRun {
  checkId: string;
  analyze: Analyze;
}

/**
 * A check's analysis whose own error costs that check on that capture, not the
 * agent and everything else it saw (ADR-0042): the result is inconclusive, and
 * a step keeps the error.
 */
export function guarded(ctx: Pick<AgentContext, 'steps'>, { checkId, analyze }: CheckRun): Analyze {
  return (capture) => {
    try {
      return analyze(capture);
    } catch (error) {
      ctx.steps.record(checkId, 'failed', `on capture ${capture.id}: ${errorMessage(error)}`);
      const report = { checkId, status: 'inconclusive' as const, reason: UNREADABLE, device: capture.device };
      return { report, findings: [] };
    }
  };
}

/** Reports one analysis and returns the findings it adds; by default, as they are. */
export type Report = (analysis: Analysis) => Finding[];

/**
 * Runs checks that read the same capture, reports each as it concludes, and
 * returns their findings. When the capture cannot be had, every check is
 * inconclusive with the reason, never a finding.
 */
export async function runChecks(
  ctx: AgentContext,
  loads: Loads,
  checks: readonly CheckRun[],
  report: Report = (analysis) => {
    ctx.check(analysis.report, analysis.findings);
    return analysis.findings;
  },
): Promise<Finding[]> {
  const outcome = await loads.first(ctx);
  if (!('capture' in outcome)) {
    const reason = unavailableReason(outcome) ?? 'no capture';
    for (const { checkId } of checks) ctx.check({ checkId, status: 'inconclusive', reason });
    return [];
  }
  const findings: Finding[] = [];
  for (const check of checks) {
    ctx.signal.throwIfAborted();
    const analyze = guarded(ctx, check);
    const analysis = await confirmByReproduction(analyze(outcome.capture), analyze, {
      reproduce: () => loads.again(ctx),
      // One follow-up per load taken to confirm, however many checks read it.
      followUp: (what) => ctx.followUp(what, loads.againId),
    });
    findings.push(...report(analysis));
  }
  return findings;
}
