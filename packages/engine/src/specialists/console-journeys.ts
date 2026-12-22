/**
 * The console agent's `console.proposed-journeys` scenario (ADR-0031): runs the
 * journeys of its brief on a live desktop page, through the safe action
 * executor, and reports `console.no-journey-errors`. A journey that raised
 * errors runs again on a fresh load, one follow-up of the agent's budget, so
 * an error seen twice is confirmed and one seen once stays possible.
 */
import { markReproduction } from '../analyzers/confirm.ts';
import { analyzeJourneys } from '../analyzers/journey-errors.ts';
import type { DeviceId } from '../browser/devices.ts';
import type { LiveView } from '../capture/captures.ts';
import { contextShare } from '../orchestrator/plan.ts';
import type { AgentContext } from '../orchestrator/agent-runner.ts';
import { runJourney, type JourneyRun } from '../scenarios/journey.ts';
import type { Finding, Journey } from '../schemas/contract.ts';

/** Journeys run on the desktop: hover and the mouse wheel act there as a visitor's would. */
export const JOURNEY_DEVICE: DeviceId = 'desktop-24';

/** Runs one journey on its own fresh load, so one journey's state never explains another's errors. */
async function runOne(ctx: AgentContext, journey: Journey): Promise<JourneyRun | string> {
  const live = await ctx.captures.live(
    JOURNEY_DEVICE,
    (view: LiveView) => runJourney(view, journey, ctx.signal),
    {
      signal: ctx.signal,
      holder: contextShare(ctx.brief.agentId),
    },
  );
  return 'unavailable' in live ? live.unavailable : live.value;
}

async function runAll(ctx: AgentContext, journeys: readonly Journey[]): Promise<JourneyRun[] | string> {
  const runs: JourneyRun[] = [];
  for (const journey of journeys) {
    ctx.signal.throwIfAborted();
    const run = await runOne(ctx, journey);
    if (typeof run === 'string') return run;
    runs.push(run);
  }
  return runs;
}

export async function proposedJourneys(ctx: AgentContext): Promise<Finding[]> {
  const journeys = ctx.brief.journeys ?? [];
  const source = { id: `live:${JOURNEY_DEVICE}`, device: JOURNEY_DEVICE };
  const first = await runAll(ctx, journeys);
  if (typeof first === 'string') {
    ctx.check({
      checkId: 'console.no-journey-errors',
      status: 'inconclusive',
      reason: first,
      device: JOURNEY_DEVICE,
    });
    return [];
  }
  let analysis = analyzeJourneys(first, source);
  const failing = first.filter((run) => run.errors.length > 0).map((run) => run.journey);
  if (
    analysis.findings.length > 0 &&
    ctx.followUp('run the journeys that raised errors again to confirm them')
  ) {
    const again = await runAll(ctx, failing);
    if (typeof again !== 'string') analysis = markReproduction(analysis, analyzeJourneys(again, source));
  }
  ctx.check(analysis.report, analysis.findings);
  return analysis.findings;
}
