/**
 * The runtime of the lead agent (docs/ARCHITECTURE.md, Life of a run): URL
 * intake, reconnaissance, plan, dispatch within the resource limits,
 * supervision, consolidation and the report. Browser work arrives in stage 4;
 * here reconnaissance and the agents are injected, so the whole flow is
 * testable with stubs.
 */
import { randomUUID } from 'node:crypto';
import { EvidenceBoard } from '../messaging/evidence-board.ts';
import { EventBus } from '../messaging/event-bus.ts';
import { iso, systemClock, type Clock } from '../core/clock.ts';
import {
  CircuitBreaker,
  CircuitOpenError,
  describe,
  retry,
  RetryExhaustedError,
} from '../resilience/retry.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import { ResourceGuard, type ResourceLimits } from '../safety/resource-guard.ts';
import { ensurePublicHost, IntakeError, parseTarget, type Lookup } from '../safety/url-intake.ts';
import {
  AgentOutput,
  type AgentBrief,
  type AgentResult,
  type Budget,
  type Directive,
  type SiteProfile,
  type SpecialistId,
} from '../schemas/contract.ts';
import type { PlannedAgent, RunOptions, RunPlan } from '../schemas/messages.ts';
import { Report, REPORT_SCHEMA_VERSION } from '../schemas/report.ts';
import { timelineFromLog } from '../report/timeline.ts';
import { consolidate } from '../report/incidents.ts';
import { createPlan, DEFAULT_BUDGET, DEFAULT_BUDGETS, OBJECTIVES } from './plan.ts';
import { Supervisor } from './supervisor.ts';

/** What an agent can use while it works. */
export interface AgentContext {
  readonly brief: AgentBrief;
  readonly board: EvidenceBoard;
  readonly steps: StepRecorder;
  /** Aborted when the agent's time budget runs out. */
  readonly signal: AbortSignal;
  /** 1 for the first attempt. */
  readonly attempt: number;
  /** The lead's latest directive, if the agent asked for help. */
  readonly directive: Directive | undefined;
  /**
   * Asks the lead for another strategy; resolves with its directive. After a
   * `retry-alternative` directive, end the attempt by throwing: the next
   * attempt receives the directive in `directive`. After `mark-inconclusive`,
   * return an inconclusive output with the directive's reason.
   */
  askHelp(reason: string): Promise<Directive>;
}

export interface SpecialistAgent {
  readonly id: SpecialistId;
  run(context: AgentContext): Promise<AgentOutput>;
}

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
  backoff?: { baseDelayMs: number; maxDelayMs: number };
}

export interface RunRequest {
  url: string;
  options?: Partial<RunOptions>;
}

/** Reconnaissance loads the page once; the navigation itself has its own, shorter timeout (ADR-0010). */
export const RECON_TIMEOUT_MS = 60_000;

/** Thrown for output that breaks the agent contract: a bug, so it is not retried. */
class ContractError extends Error {}

class TimeBudgetError extends Error {}

export async function runValidation(request: RunRequest, deps: EngineDependencies): Promise<Report> {
  const clock = deps.clock ?? systemClock;
  const options: RunOptions = { allowLocal: false, claude: false, ...request.options };
  const bus = new EventBus(deps.runId ?? randomUUID(), { clock });
  const board = new EvidenceBoard(bus, clock);
  const guard = new ResourceGuard(deps.limits, deps.readMemory);
  const supervisor = new Supervisor();
  const startedAt = clock.now();

  bus.publish('run.started', 'lead', { url: request.url, options });

  const finish = (
    status: Report['status'],
    extra: { reason?: string; profile?: SiteProfile; plan?: RunPlan; agents?: AgentResult[] },
  ): Report => {
    bus.publish('run.completed', 'lead', { status, ...(extra.reason ? { reason: extra.reason } : {}) });
    const agents = extra.agents ?? [];
    const finishedAt = clock.now();
    return Report.parse({
      schemaVersion: REPORT_SCHEMA_VERSION,
      runId: bus.runId,
      url: bus.redactor.url(request.url),
      status,
      ...(extra.reason ? { reason: bus.redactor.text(extra.reason) } : {}),
      startedAt: iso(startedAt),
      finishedAt: iso(finishedAt),
      durationMs: finishedAt - startedAt,
      ...(extra.profile ? { profile: extra.profile } : {}),
      ...(extra.plan ? { plan: extra.plan } : {}),
      agents,
      incidents: consolidate(agents.flatMap((a) => a.findings)),
      timeline: timelineFromLog(bus.log),
      privacy: { redactions: bus.redactor.summary(), claudeUsed: options.claude },
      verdict: null,
      events: bus.log,
    });
  };

  // 1. URL intake: public addresses only (ADR-0010).
  let url: URL;
  try {
    url = parseTarget(request.url).url;
    await ensurePublicHost(url, {
      allowLocal: options.allowLocal,
      ...(deps.lookup ? { lookup: deps.lookup } : {}),
    });
  } catch (error) {
    if (error instanceof IntakeError) return finish('failed', { reason: error.message });
    throw error;
  }

  // 2. Reconnaissance.
  let profile: SiteProfile;
  try {
    profile = await deps.recon(url, AbortSignal.timeout(RECON_TIMEOUT_MS));
  } catch (error) {
    return finish('failed', { reason: `reconnaissance failed: ${describe(error)}` });
  }
  profile = readPayload(bus.publish('recon.completed', 'lead', { profile })).profile;

  // 3. Plan.
  const agentsById = new Map(deps.agents.map((a) => [a.id, a]));
  const plan = readPayload(
    bus.publish('plan.created', 'lead', { plan: createPlan([...agentsById.keys()], profile) }),
  ).plan;
  if (profile.blocked) {
    return finish('blocked', { reason: `${profile.blocked.kind}: ${profile.blocked.reason}`, profile, plan });
  }

  // 4. Dispatch (ADR-0015). Agents that can share the machine start in plan order as soon
  // as a slot is free, with no barrier between them, so a slow agent holds back no one.
  // Exclusive agents then run alone. The report keeps plan order, not finishing order.
  const agentFor = (agentId: SpecialistId): SpecialistAgent => {
    const agent = agentsById.get(agentId);
    if (!agent) throw new Error(`planned agent ${agentId} is not registered`);
    return agent;
  };
  const byAgent = new Map<SpecialistId, AgentResult>();
  const dispatch = async ({ agentId }: PlannedAgent): Promise<void> => {
    byAgent.set(agentId, await guard.run(() => runAgent(agentFor(agentId))));
  };
  await Promise.all(plan.agents.filter((p) => p.concurrency !== 'exclusive').map(dispatch));
  for (const planned of plan.agents.filter((p) => p.concurrency === 'exclusive')) await dispatch(planned);
  const results = plan.agents.flatMap(({ agentId }) => byAgent.get(agentId) ?? []);
  return finish('completed', { profile, plan, agents: results });

  async function runAgent(agent: SpecialistAgent): Promise<AgentResult> {
    const budget = deps.budgets?.[agent.id] ?? DEFAULT_BUDGETS[agent.id] ?? DEFAULT_BUDGET;
    const brief = readPayload(
      bus.publish('agent.brief', 'lead', {
        brief: {
          agentId: agent.id,
          objective: OBJECTIVES[agent.id],
          scenarios: [],
          techniques: [],
          skills: [],
          expectedOutput: 'agent-result@1',
          budget,
          profile,
        },
      }),
    ).brief;
    const started = clock.now();
    const steps = new StepRecorder(
      (step) => bus.publish('agent.step', agent.id, { agentId: agent.id, step }),
      clock,
    );
    let attempts = 0;
    let directive: Directive | undefined;

    const conclude = (
      status: AgentResult['status'],
      output: Omit<AgentOutput, 'status'> | undefined,
      reason?: string,
    ): AgentResult => {
      const result: AgentResult = {
        agentId: agent.id,
        status,
        ...(reason ? { reason } : output?.reason ? { reason: output.reason } : {}),
        startedAt: iso(started),
        durationMs: clock.now() - started,
        attempts: Math.max(1, attempts),
        steps: [...steps.steps],
        findings: output?.findings ?? [],
        metrics: output?.metrics ?? {},
        coverage: output?.coverage ?? { scenariosRun: [], scenariosSkipped: [], capsReached: [] },
        ...(output?.llm ? { llm: output.llm } : {}),
      };
      return readPayload(bus.publish('agent.result', agent.id, { result })).result;
    };

    const memory = guard.checkMemory();
    if (!memory.ok) return conclude('inconclusive', undefined, memory.reason);

    const timeout = AbortSignal.timeout(budget.timeMs);
    const breaker = new CircuitBreaker(
      agent.id,
      { failureThreshold: budget.maxAttempts, resetAfterMs: budget.timeMs },
      clock,
    );
    try {
      const output = await retry(
        async (attempt) => {
          attempts = attempt;
          steps.attempt = attempt;
          const context: AgentContext = {
            brief,
            board,
            steps,
            signal: timeout,
            attempt,
            directive,
            askHelp: (reason) => {
              bus.publish('agent.help', agent.id, { help: { agentId: agent.id, reason, attempt } });
              directive = readPayload(
                bus.publish('lead.directive', 'lead', {
                  directive: supervisor.decide({ agentId: agent.id, reason, attempt }),
                }),
              ).directive;
              return Promise.resolve(directive);
            },
          };
          const raw = await abortable(agent.run(context), timeout, budget.timeMs);
          const parsed = AgentOutput.safeParse(raw);
          if (!parsed.success)
            throw new ContractError(`output does not match the agent contract: ${parsed.error.message}`);
          const foreign = parsed.data.findings.find((f) => f.agentId !== agent.id);
          if (foreign)
            throw new ContractError(`finding ${foreign.id} claims to come from ${foreign.agentId}`);
          return parsed.data;
        },
        { maxAttempts: budget.maxAttempts, ...(deps.backoff ?? { baseDelayMs: 500, maxDelayMs: 8_000 }) },
        {
          clock,
          ...(deps.random ? { random: deps.random } : {}),
          signal: timeout,
          breaker,
          shouldRetry: (error) => !(error instanceof ContractError || error instanceof TimeBudgetError),
        },
      );
      return conclude(output.status, output);
    } catch (error) {
      if (error instanceof ContractError) return conclude('failed', undefined, error.message);
      if (error instanceof TimeBudgetError || timeout.aborted) {
        return conclude('inconclusive', undefined, `time budget of ${String(budget.timeMs)} ms exhausted`);
      }
      if (error instanceof RetryExhaustedError) {
        return conclude('inconclusive', undefined, `retry budget exhausted: ${error.message}`);
      }
      if (error instanceof CircuitOpenError) return conclude('inconclusive', undefined, error.message);
      return conclude('failed', undefined, `unexpected error: ${describe(error)}`);
    }
  }
}

/** The redacted, validated payload as logged, which is what the report must contain. */
function readPayload<E extends { payload: unknown }>(event: E): E['payload'] {
  return event.payload;
}

/** Rejects when the signal aborts, so a hung agent cannot hold the run. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal, timeMs: number): Promise<T> {
  if (signal.aborted)
    return Promise.reject(new TimeBudgetError(`time budget of ${String(timeMs)} ms exhausted`));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(new TimeBudgetError(`time budget of ${String(timeMs)} ms exhausted`));
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort);
        reject(error instanceof Error ? error : new Error(String(error)));
      },
    );
  });
}
