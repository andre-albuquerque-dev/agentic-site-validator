/**
 * The runtime of the lead agent (docs/ARCHITECTURE.md, Life of a run): URL
 * intake, reconnaissance, plan, dispatch, and the report. Browser work arrives
 * in stage 4; here reconnaissance and the agents are injected, so the whole
 * flow is testable with stubs.
 */
import { randomUUID } from 'node:crypto';
import { systemClock, type Clock } from '../core/clock.ts';
import { compact } from '../core/compact.ts';
import { errorMessage } from '../core/errors.ts';
import { EventBus } from '../messaging/event-bus.ts';
import { EvidenceBoard } from '../messaging/evidence-board.ts';
import { buildReport, type RunOutcome } from '../report/build-report.ts';
import type { RetryPolicy } from '../resilience/retry.ts';
import { ResourceGuard, type ResourceLimits } from '../safety/resource-guard.ts';
import { ensurePublicHost, IntakeError, parseTarget, type Lookup } from '../safety/url-intake.ts';
import type { AgentResult, Budget, SiteProfile, SpecialistId } from '../schemas/contract.ts';
import type { RunOptions, RunPlan } from '../schemas/messages.ts';
import type { Report } from '../schemas/report.ts';
import { runAgent, type RunContext, type SpecialistAgent } from './agent-runner.ts';
import { createPlan } from './plan.ts';
import { Supervisor } from './supervisor.ts';

export type Reconnaissance = (url: URL, signal: AbortSignal) => Promise<SiteProfile>;

export interface EngineDependencies {
  agents: readonly SpecialistAgent[];
  recon: Reconnaissance;
  clock?: Clock;
  random?: () => number;
  runId?: string;
  lookup?: Lookup;
  limits?: Partial<ResourceLimits>;
  /** Reads this process's memory use; injectable for tests. */
  readMemory?: () => number;
  budgets?: Partial<Record<SpecialistId, Budget>>;
  /** Delays between an agent's attempts; the count comes from its budget. */
  backoff?: Pick<RetryPolicy, 'baseDelayMs' | 'maxDelayMs'>;
}

export interface RunRequest {
  url: string;
  options?: Partial<RunOptions>;
}

/** Reconnaissance loads the page once; the navigation itself has its own, shorter timeout (ADR-0010). */
export const RECON_TIMEOUT_MS = 60_000;

export async function runValidation(request: RunRequest, deps: EngineDependencies): Promise<Report> {
  const clock = deps.clock ?? systemClock;
  const options: RunOptions = { allowLocal: false, claude: false, ...request.options };
  const bus = new EventBus(deps.runId ?? randomUUID(), { clock });
  const startedAt = clock.now();

  const finish = (outcome: RunOutcome): Report => {
    bus.publish('run.completed', 'lead', compact({ status: outcome.status, reason: outcome.reason }));
    return buildReport({ ...outcome, bus, url: request.url, options, startedAt, finishedAt: clock.now() });
  };

  bus.publish('run.started', 'lead', { url: request.url, options });

  // 1. URL intake: public addresses only (ADR-0010).
  const target = await intake(request.url, options, deps.lookup);
  if ('reason' in target) return finish({ status: 'failed', reason: target.reason });

  // 2. Reconnaissance.
  const recon = await reconnoiter(deps.recon, target.url);
  if ('reason' in recon) return finish({ status: 'failed', reason: recon.reason });
  const { profile } = bus.publish('recon.completed', 'lead', recon).payload;

  // 3. Plan.
  const agents = new Map(deps.agents.map((a) => [a.id, a]));
  const { plan } = bus.publish('plan.created', 'lead', {
    plan: createPlan([...agents.keys()], profile),
  }).payload;
  if (profile.blocked) {
    const reason = `${profile.blocked.kind}: ${profile.blocked.reason}`;
    return finish({ status: 'blocked', reason, profile, plan });
  }

  // 4. Dispatch.
  const guard = new ResourceGuard(deps.limits, deps.readMemory);
  const run: RunContext = compact({
    bus,
    board: new EvidenceBoard(bus),
    guard,
    supervisor: new Supervisor(),
    clock,
    profile,
    budgets: deps.budgets,
    backoff: deps.backoff,
    random: deps.random,
  });
  const results = await dispatch(plan, guard, (agentId) => {
    const agent = agents.get(agentId);
    if (!agent) throw new Error(`planned agent ${agentId} is not registered`);
    return runAgent(agent, run);
  });
  return finish({ status: 'completed', profile, plan, agents: results });
}

/** Parses what the user typed and requires a public address, or says why not. */
async function intake(
  input: string,
  options: RunOptions,
  lookup: Lookup | undefined,
): Promise<{ url: URL } | { reason: string }> {
  try {
    const { url } = parseTarget(input);
    await ensurePublicHost(url, compact({ allowLocal: options.allowLocal, lookup }));
    return { url };
  } catch (error) {
    if (error instanceof IntakeError) return { reason: error.message };
    throw error;
  }
}

async function reconnoiter(
  recon: Reconnaissance,
  url: URL,
): Promise<{ profile: SiteProfile } | { reason: string }> {
  try {
    return { profile: await recon(url, AbortSignal.timeout(RECON_TIMEOUT_MS)) };
  } catch (error) {
    return { reason: `reconnaissance failed: ${errorMessage(error)}` };
  }
}

/**
 * Scheduling by concurrency mode (ADR-0015). Agents that can share the machine
 * start in plan order as soon as the guard frees a slot, with no barrier
 * between them, so a slow agent holds back no one. Exclusive agents then run
 * alone. Results keep plan order, not finishing order.
 */
async function dispatch(
  plan: RunPlan,
  guard: ResourceGuard,
  run: (agentId: SpecialistId) => Promise<AgentResult>,
): Promise<AgentResult[]> {
  const results = new Map<SpecialistId, AgentResult>();
  const start = async (agentId: SpecialistId): Promise<void> => {
    results.set(agentId, await guard.run(() => run(agentId)));
  };
  const shared = plan.agents.filter((p) => p.concurrency !== 'exclusive');
  const exclusive = plan.agents.filter((p) => p.concurrency === 'exclusive');
  await Promise.all(shared.map((p) => start(p.agentId)));
  for (const p of exclusive) await start(p.agentId);
  return plan.agents.flatMap((p) => results.get(p.agentId) ?? []);
}
