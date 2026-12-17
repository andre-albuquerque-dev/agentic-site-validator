/**
 * Runs one specialist agent on a fixture page the way a run does: reconnaissance
 * records capture A, captures are taken once on demand, and the agent gets
 * the scenarios given as its plan. Test support, left out of the built engine.
 */
import type { BrowserPool } from '../browser/browser-pool.ts';
import { Captures, createCapturer, createDriver } from '../capture/captures.ts';
import { createLab } from '../capture/lab.ts';
import { TargetLoads } from '../capture/politeness.ts';
import { systemClock } from '../core/clock.ts';
import { EventBus } from '../messaging/event-bus.ts';
import { EvidenceBoard } from '../messaging/evidence-board.ts';
import { runAgent, type SpecialistAgent } from '../orchestrator/agent-runner.ts';
import { Supervisor } from '../orchestrator/supervisor.ts';
import { createReconnaissance } from '../profile/reconnaissance.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import { ResourceGuard } from '../safety/resource-guard.ts';
import type { Capture } from '../schemas/capture.ts';
import type { AgentResult, Budget, Journey } from '../schemas/contract.ts';
import { IDLE_MACHINE } from './idle-machine.ts';

export interface AgentRun {
  pool: BrowserPool;
  agent: SpecialistAgent;
  /** The page's full URL. */
  url: string;
  scenarios: readonly string[];
  budget?: Budget;
  /** Journeys the lead would have composed (ADR-0031). */
  journeys?: Journey[];
}

/** Reconnaissance, then the agent alone, with the scenarios given as its plan. */
export async function runOnPage({
  pool,
  agent,
  url,
  scenarios,
  budget,
  journeys,
}: AgentRun): Promise<AgentResult> {
  let captureA: Capture | undefined;
  const profile = await createReconnaissance(pool)(new URL(url), {
    signal: AbortSignal.timeout(30_000),
    escalation: 0,
    steps: new StepRecorder(),
    capture: (capture) => (captureA = capture),
  });
  const bus = new EventBus(`run-${agent.id}`);
  const captures = new Captures({
    url,
    loads: new TargetLoads(),
    redactor: bus.redactor,
    take: createCapturer(pool),
    drive: createDriver(pool),
    lab: createLab(pool),
  });
  if (captureA) captures.setA(captureA);
  return runAgent(agent, {
    bus,
    board: new EvidenceBoard(bus),
    guard: new ResourceGuard(undefined, IDLE_MACHINE),
    supervisor: new Supervisor(),
    clock: systemClock,
    profile,
    captures,
    plan: {
      agents: [
        {
          agentId: agent.id,
          concurrency: 'shared-load',
          reason: 'test',
          scenarios: scenarios.map((id) => ({ id, reason: 'test' })),
          skippedScenarios: [],
          ...(journeys ? { journeys } : {}),
        },
      ],
      skipped: [],
    },
    ...(budget ? { budgets: { [agent.id]: budget } } : {}),
  });
}
