/**
 * Runs one specialist agent (docs/ARCHITECTURE.md, Troubleshooting before a
 * verdict): its brief, its attempts within the time and retry budget, its
 * requests for help, and its result. Whatever happens, the agent ends with a
 * result that says why, so one agent never breaks the run.
 */
import { abortable } from '../core/abortable.ts';
import { escalate, formatDuration } from '../core/capacity.ts';
import type { Clock } from '../core/clock.ts';
import { iso } from '../core/clock.ts';
import { compact } from '../core/compact.ts';
import { errorMessage } from '../core/errors.ts';
import type { EventBus } from '../messaging/event-bus.ts';
import type { EvidenceBoard } from '../messaging/evidence-board.ts';
import { DEFAULT_RETRY, retry, RetryExhaustedError, type RetryPolicy } from '../resilience/retry.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import type { ResourceGuard } from '../safety/resource-guard.ts';
import {
  AgentOutput,
  type AgentBrief,
  type AgentResult,
  type Budget,
  type Directive,
  type ResultStatus,
  type ScenarioRef,
  type SiteProfile,
  type SpecialistId,
} from '../schemas/contract.ts';
import { briefFor, budgetFor } from './plan.ts';
import type { RunPlan } from '../schemas/messages.ts';
import type { Supervisor } from './supervisor.ts';

/** What an agent can use while it works. */
export interface AgentContext {
  readonly brief: AgentBrief;
  readonly board: EvidenceBoard;
  readonly steps: StepRecorder;
  /** Aborted when this attempt's time budget runs out, or when the run is cancelled or reaches its deadline. */
  readonly signal: AbortSignal;
  /** 1 for the first attempt. */
  readonly attempt: number;
  /**
   * How many times this agent's capacity grew by 30% after an attempt ran out
   * of time (ADR-0017). Scale internal waits with `escalate(wait, escalation)`.
   */
  readonly escalation: number;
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

/** What one run shares with every agent it runs. */
export interface RunContext {
  readonly bus: EventBus;
  readonly board: EvidenceBoard;
  readonly guard: ResourceGuard;
  readonly supervisor: Supervisor;
  readonly clock: Clock;
  readonly profile: SiteProfile;
  /** The run plan; each agent's brief takes its scenarios from it. */
  readonly plan?: RunPlan;
  /** Aborted when the run is cancelled or reaches its deadline: every agent stops. */
  readonly signal?: AbortSignal;
  readonly budgets?: Partial<Record<SpecialistId, Budget>>;
  /** Delays between attempts; the number of attempts comes from the agent's budget. */
  readonly backoff?: Pick<RetryPolicy, 'baseDelayMs' | 'maxDelayMs'>;
  readonly random?: () => number;
}

/** How an agent ended: its own output, or a status and reason set by the runner. */
type Outcome = { status: ResultStatus; reason?: string | undefined } & Partial<
  Pick<AgentOutput, 'findings' | 'metrics' | 'coverage' | 'llm'>
>;

const NO_COVERAGE = { scenariosRun: [], scenariosSkipped: [], capsReached: [] };

/** Output that breaks the agent contract: a bug, so it is not retried. */
class ContractError extends Error {}

/** The agent's time budget ran out while it was working. */
class TimeBudgetError extends Error {}

/** The run stopped, cancelled or at its deadline, while the agent was working: not the agent's failure. */
const RUN_STOPPED = 'the run stopped before this agent finished';

export function runAgent(agent: SpecialistAgent, run: RunContext): Promise<AgentResult> {
  return new AgentRun(agent, run).execute();
}

/** The state of one agent's run: attempts so far, the latest directive and the steps. */
class AgentRun {
  readonly #agent: SpecialistAgent;
  readonly #run: RunContext;
  readonly #budget: Budget;
  readonly #steps: StepRecorder;
  readonly #startedAt: number;
  #attempts = 0;
  /** Attempts that ran out of time so far; each one raises the next budget by 30%. */
  #escalation = 0;
  readonly #timeBudgets: number[] = [];
  #directive: Directive | undefined;

  constructor(agent: SpecialistAgent, run: RunContext) {
    this.#agent = agent;
    this.#run = run;
    this.#budget = budgetFor(agent.id, run.budgets);
    this.#startedAt = run.clock.now();
    this.#steps = new StepRecorder(
      (step) => run.bus.publish('agent.step', agent.id, { agentId: agent.id, step }),
      run.clock,
    );
  }

  #plannedScenarios(): ScenarioRef[] {
    return this.#run.plan?.agents.find((a) => a.agentId === this.#agent.id)?.scenarios ?? [];
  }

  async execute(): Promise<AgentResult> {
    const { bus, guard, profile, clock } = this.#run;
    const brief = bus.publish('agent.brief', 'lead', {
      brief: briefFor(this.#agent.id, this.#budget, profile, this.#plannedScenarios()),
    }).payload.brief;

    const admittedAt = clock.now();
    const { notes, release } = await guard.admit(this.#run.signal);
    try {
      for (const { gate, note } of notes) this.#steps.record(`capacity.${gate}`, 'passed', note, admittedAt);
      return await this.#work(brief);
    } finally {
      release();
    }
  }

  /** The agent's attempts, once the machine has memory for it. */
  async #work(brief: AgentBrief): Promise<AgentResult> {
    const { guard } = this.#run;
    const memory = guard.checkMemory();
    if (!memory.ok) return this.#conclude({ status: 'inconclusive', reason: memory.reason });
    if (memory.raised) this.#steps.record('capacity.memory', 'passed', memory.raised);

    try {
      const output = await retry(
        (attempt) => this.#attempt(attempt, brief),
        { maxAttempts: this.#budget.maxAttempts, ...(this.#run.backoff ?? DEFAULT_RETRY) },
        compact({
          clock: this.#run.clock,
          random: this.#run.random,
          signal: this.#run.signal,
          // A broken contract is a bug; an attempt that ran out of time gets another, longer one.
          shouldRetry: (error: unknown) => !(error instanceof ContractError),
        }),
      );
      return this.#conclude(output);
    } catch (error) {
      if (this.#run.signal?.aborted) return this.#conclude({ status: 'inconclusive', reason: RUN_STOPPED });
      return this.#conclude(failureOutcome(error, this.#timeBudgets));
    }
  }

  async #attempt(attempt: number, brief: AgentBrief): Promise<AgentOutput> {
    this.#attempts = attempt;
    this.#steps.attempt = attempt;
    const timeMs = escalate(this.#budget.timeMs, this.#escalation);
    this.#timeBudgets.push(timeMs);
    const timeout = AbortSignal.timeout(timeMs);
    const stop = this.#run.signal;
    const signal = stop ? AbortSignal.any([stop, timeout]) : timeout;
    const context: AgentContext = {
      brief,
      board: this.#run.board,
      steps: this.#steps,
      signal,
      attempt,
      escalation: this.#escalation,
      directive: this.#directive,
      askHelp: (reason) => Promise.resolve(this.#askHelp(reason, attempt)),
    };
    const startedAt = this.#run.clock.now();
    const timeUp = () =>
      stop?.aborted
        ? new Error(RUN_STOPPED)
        : new TimeBudgetError(`time budget of ${formatDuration(timeMs)} exhausted`);
    try {
      return checkOutput(await abortable(this.#agent.run(context), signal, timeUp), this.#agent.id);
    } catch (error) {
      if (error instanceof TimeBudgetError) this.#escalateAfterTimeout(attempt, timeMs, startedAt);
      throw error;
    }
  }

  /** Records the attempt that ran out of time and raises the next attempt's budget by 30% (ADR-0017). */
  #escalateAfterTimeout(attempt: number, timeMs: number, startedAt: number): void {
    this.#escalation++;
    const next =
      attempt < this.#budget.maxAttempts
        ? `the next attempt gets ${formatDuration(escalate(this.#budget.timeMs, this.#escalation))} (+30%)`
        : 'no attempts left';
    this.#steps.record(
      'capacity.time',
      'inconclusive',
      `attempt ${attempt} ran out of its ${formatDuration(timeMs)} time budget; ${next}`,
      startedAt,
    );
  }

  /** Publishes the request for help and the lead's directive; the next attempt receives it. */
  #askHelp(reason: string, attempt: number): Directive {
    const { bus, supervisor } = this.#run;
    const help = { agentId: this.#agent.id, reason, attempt };
    bus.publish('agent.help', this.#agent.id, { help });
    this.#directive = bus.publish('lead.directive', 'lead', {
      directive: supervisor.decide(help),
    }).payload.directive;
    return this.#directive;
  }

  /** Publishes the agent's result. The report uses the published copy, which is redacted. */
  #conclude(outcome: Outcome): AgentResult {
    const { bus, clock } = this.#run;
    const result: AgentResult = compact({
      agentId: this.#agent.id,
      status: outcome.status,
      reason: outcome.reason,
      startedAt: iso(this.#startedAt),
      durationMs: clock.now() - this.#startedAt,
      attempts: Math.max(1, this.#attempts),
      steps: [...this.#steps.steps],
      findings: outcome.findings ?? [],
      metrics: outcome.metrics ?? {},
      coverage: outcome.coverage ?? NO_COVERAGE,
      llm: outcome.llm,
    });
    return bus.publish('agent.result', this.#agent.id, { result }).payload.result;
  }
}

/** Validates an agent's output: the contract, and that every finding is its own. */
function checkOutput(output: unknown, agentId: SpecialistId): AgentOutput {
  const parsed = AgentOutput.safeParse(output);
  if (!parsed.success) {
    throw new ContractError(`output does not match the agent contract: ${parsed.error.message}`);
  }
  const foreign = parsed.data.findings.find((f) => f.agentId !== agentId);
  if (foreign) throw new ContractError(`finding ${foreign.id} claims to come from ${foreign.agentId}`);
  return parsed.data;
}

/** Maps the error that ended an agent's attempts to its status and the reason the report shows. */
export function failureOutcome(error: unknown, timeBudgets: readonly number[]): Outcome {
  if (error instanceof ContractError) return { status: 'failed', reason: error.message };
  if (error instanceof RetryExhaustedError && error.lastError instanceof TimeBudgetError) {
    const budgets = timeBudgets.map(formatDuration).join(', ');
    return {
      status: 'inconclusive',
      reason: `time budget exhausted on the last attempt (budgets: ${budgets})`,
    };
  }
  if (error instanceof RetryExhaustedError) {
    return { status: 'inconclusive', reason: `retry budget exhausted: ${error.message}` };
  }
  return { status: 'failed', reason: `unexpected error: ${errorMessage(error)}` };
}
