/**
 * Runs one specialist agent (docs/ARCHITECTURE.md, Troubleshooting before a
 * verdict): its brief, its attempts within the time and retry budget, its
 * requests for help, and its result. Whatever happens, the agent ends with a
 * result that says why, so one agent never breaks the run.
 */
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
  type SiteProfile,
  type SpecialistId,
} from '../schemas/contract.ts';
import { briefFor, budgetFor } from './plan.ts';
import type { Supervisor } from './supervisor.ts';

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

/** What one run shares with every agent it runs. */
export interface RunContext {
  readonly bus: EventBus;
  readonly board: EvidenceBoard;
  readonly guard: ResourceGuard;
  readonly supervisor: Supervisor;
  readonly clock: Clock;
  readonly profile: SiteProfile;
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

  async execute(): Promise<AgentResult> {
    const { bus, guard, profile } = this.#run;
    const brief = bus.publish('agent.brief', 'lead', {
      brief: briefFor(this.#agent.id, this.#budget, profile),
    }).payload.brief;

    const memory = guard.checkMemory();
    if (!memory.ok) return this.#conclude({ status: 'inconclusive', reason: memory.reason });

    const timeout = AbortSignal.timeout(this.#budget.timeMs);
    try {
      const output = await retry(
        (attempt) => this.#attempt(attempt, brief, timeout),
        { maxAttempts: this.#budget.maxAttempts, ...(this.#run.backoff ?? DEFAULT_RETRY) },
        compact({
          clock: this.#run.clock,
          random: this.#run.random,
          signal: timeout,
          shouldRetry: (error: unknown) =>
            !(error instanceof ContractError || error instanceof TimeBudgetError),
        }),
      );
      return this.#conclude(output);
    } catch (error) {
      return this.#conclude(failureOutcome(error, this.#budget, timeout.aborted));
    }
  }

  async #attempt(attempt: number, brief: AgentBrief, timeout: AbortSignal): Promise<AgentOutput> {
    this.#attempts = attempt;
    this.#steps.attempt = attempt;
    const context: AgentContext = {
      brief,
      board: this.#run.board,
      steps: this.#steps,
      signal: timeout,
      attempt,
      directive: this.#directive,
      askHelp: (reason) => Promise.resolve(this.#askHelp(reason, attempt)),
    };
    const output = await abortable(this.#agent.run(context), timeout, this.#budget.timeMs);
    return checkOutput(output, this.#agent.id);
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
export function failureOutcome(error: unknown, budget: Budget, timedOut: boolean): Outcome {
  if (error instanceof ContractError) return { status: 'failed', reason: error.message };
  if (error instanceof TimeBudgetError || timedOut) {
    return { status: 'inconclusive', reason: `time budget of ${String(budget.timeMs)} ms exhausted` };
  }
  if (error instanceof RetryExhaustedError) {
    return { status: 'inconclusive', reason: `retry budget exhausted: ${error.message}` };
  }
  return { status: 'failed', reason: `unexpected error: ${errorMessage(error)}` };
}

/** Rejects when the signal aborts, so a hung agent cannot hold the run. */
function abortable<T>(promise: Promise<T>, signal: AbortSignal, timeMs: number): Promise<T> {
  const timeUp = () => new TimeBudgetError(`time budget of ${String(timeMs)} ms exhausted`);
  if (signal.aborted) return Promise.reject(timeUp());
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => {
      reject(timeUp());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    promise
      .then(resolve, (error: unknown) => {
        reject(error instanceof Error ? error : new Error(String(error)));
      })
      .finally(() => {
        signal.removeEventListener('abort', onAbort);
      });
  });
}
