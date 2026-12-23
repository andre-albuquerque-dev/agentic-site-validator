/**
 * Runs one specialist agent (docs/ARCHITECTURE.md, Troubleshooting before a
 * verdict): its brief, its attempts within the time and retry budget, its
 * requests for help, and its result. Whatever happens, the agent ends with a
 * result that says why, so one agent never breaks the run.
 */
import type { CaptureReader } from '../capture/captures.ts';
import type { Explain } from '../claude/explain.ts';
import type { LoadTest } from '../capture/load.ts';
import { UNREADABLE } from '../analyzers/conclude.ts';
import { checkById, CHECKS, type CheckDefinition } from '../checks/catalog.ts';
import { fingerprint } from '../checks/fingerprint.ts';
import { statusFromChecks } from '../checks/status.ts';
import { abortable } from '../core/abortable.ts';
import { escalate, formatDuration } from '../core/capacity.ts';
import type { Clock } from '../core/clock.ts';
import { iso } from '../core/clock.ts';
import { compact } from '../core/compact.ts';
import { errorMessage } from '../core/errors.ts';
import { clip } from '../core/text.ts';
import type { EventBus } from '../messaging/event-bus.ts';
import type { EvidenceBoard } from '../messaging/evidence-board.ts';
import { DEFAULT_RETRY, retry, RetryExhaustedError, type RetryPolicy } from '../resilience/retry.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import type { ResourceGuard } from '../safety/resource-guard.ts';
import {
  AgentOutput,
  CheckResult,
  Finding,
  type AgentBrief,
  type AgentResult,
  type Budget,
  type Directive,
  type HelpRequest,
  type ResultStatus,
  type ScenarioRef,
  type SiteProfile,
  type SkillRef,
  type SpecialistId,
} from '../schemas/contract.ts';
import { briefFor, budgetFor } from './plan.ts';
import type { RunPlan } from '../schemas/messages.ts';
import { KeptCaptures } from './kept-captures.ts';
import type { Supervisor } from './supervisor.ts';

/** What an agent can use while it works. */
export interface AgentContext {
  readonly brief: AgentBrief;
  readonly board: EvidenceBoard;
  /** The run's captures: every agent reads the same page states (ADR-0018). */
  readonly captures: CaptureReader;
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
   * The run's load test, present only when the target is local or verified
   * and the user confirmed it (ADR-0004). It runs once per run.
   */
  readonly loadTest?: LoadTest;
  /**
   * Asks the lead for another strategy; resolves with its directive. Say what
   * blocked you (`kind`) and in which scenario, so the lead answers with the
   * matching strategy and a dead end costs one scenario, not the agent. After
   * `retry-alternative`, end the attempt by throwing: the next attempt receives
   * the directive in `directive`. After `skip-scenario`, list the scenario as
   * skipped with the reason and go on. After `accept-partial` or
   * `mark-inconclusive`, return what you have with the directive's reason.
   */
  askHelp(reason: string, about?: HelpAbout): Promise<Directive>;
  /**
   * Spends one follow-up of the budget (`maxFollowUps`), such as reloading the
   * page to confirm a candidate defect, and records it as a step. A follow-up
   * that takes a load names it in `load`, such as `B`: confirming several
   * checks on the same load spends one follow-up, since captures are taken
   * once (ADR-0018). False when none is left: then report what you have, with
   * the confidence it supports.
   */
  followUp(what: string, load?: string): boolean;
  /**
   * Reports one check's result on one device as soon as it concludes
   * (ADR-0019): validated against the catalog, fingerprinted from `evidence`
   * (URLs, selectors) and published as `check.result` for the live view. A
   * later report for the same check and device replaces the earlier one. Pass
   * the findings it cites, so an agent that fails later keeps what it had
   * already proved. A check of another agent, an unknown check, or a heuristic
   * check reported as failed breaks the contract; a value the contract refuses,
   * such as a measurement that is not a number, makes the check inconclusive.
   */
  check(report: CheckReport, findings?: readonly Finding[]): CheckResult;
}

/** What blocked the agent, for a request for help. */
export type HelpAbout = Pick<HelpRequest, 'kind' | 'scenarioId'>;

/** What an agent reports for a check; the runner adds its ID and the fingerprint. */
export type CheckReport = Omit<CheckResult, 'agentId' | 'fingerprint' | 'measurements' | 'findingIds'> &
  Partial<Pick<CheckResult, 'measurements' | 'findingIds'>> & {
    /** What the result points at, such as URLs and selectors, for the fingerprint. */
    evidence?: readonly string[];
  };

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
  /** The run's captures; a run without a browser has an empty reader. */
  readonly captures?: CaptureReader;
  /** The run plan; each agent's brief takes its scenarios from it. */
  readonly plan?: RunPlan;
  /** Aborted when the run is cancelled or reaches its deadline: every agent stops. */
  readonly signal?: AbortSignal;
  readonly budgets?: Partial<Record<SpecialistId, Budget>>;
  /** Delays between attempts; the number of attempts comes from the agent's budget. */
  readonly backoff?: Pick<RetryPolicy, 'baseDelayMs' | 'maxDelayMs'>;
  readonly random?: () => number;
  /** The confirmed load test on a local or verified target (ADR-0004); absent otherwise. */
  readonly loadTest?: LoadTest;
  /** Claude's explanations of each agent's findings, when Claude is on (ADR-0029). */
  readonly explain?: Explain;
}

/** How an agent ended: its own output, or a status and reason set by the runner. */
type Outcome = { status: ResultStatus; reason?: string | undefined } & Partial<
  Pick<AgentOutput, 'findings' | 'metrics' | 'coverage' | 'llm'>
>;

/** The reader of a run with no captures, as in tests that run agents alone. */
const NO_CAPTURES: CaptureReader = {
  a: undefined,
  device: () => Promise.resolve({ unavailable: 'this run has no captures' }),
  reproduction: () => Promise.resolve({ unavailable: 'this run has no captures' }),
  interaction: () => Promise.resolve({ unavailable: 'this run has no captures' }),
  interactionReplay: () => Promise.resolve({ unavailable: 'this run has no captures' }),
  lab: () => Promise.resolve({ unavailable: 'this run has no captures' }),
  live: () => Promise.resolve({ unavailable: 'this run has no captures' }),
};

const NO_COVERAGE = { scenariosRun: [], scenariosSkipped: [], capsReached: [] };

/** Output that breaks the agent contract: a bug, so it is not retried. `detail` is for a developer. */
class ContractError extends Error {
  readonly detail: string | undefined;
  constructor(message: string, detail?: string) {
    super(message);
    this.detail = detail;
  }
}

/** The most a step keeps of an error's own text. */
const DETAIL_LIMIT = 500;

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
  /** What the agent measured itself, kept for its next attempt. */
  readonly #captures: KeptCaptures;
  readonly #startedAt: number;
  #attempts = 0;
  /** Attempts that ran out of time so far; each one raises the next budget by 30%. */
  #escalation = 0;
  readonly #timeBudgets: number[] = [];
  #directive: Directive | undefined;
  /** Follow-ups spent so far, across attempts: the budget is the agent's, not the attempt's. */
  #followUps = 0;
  /** The follow-ups decided per load, granted or not, so one load costs one follow-up. */
  readonly #followUpLoads = new Map<string, boolean>();
  /** The latest result per check and device, across attempts. */
  readonly #checks = new Map<string, CheckResult>();
  /** The findings those results cite, by ID, for an agent that fails before it returns them. */
  readonly #cited = new Map<string, Finding>();

  constructor(agent: SpecialistAgent, run: RunContext) {
    this.#agent = agent;
    this.#run = run;
    this.#budget = budgetFor(agent.id, run.budgets);
    this.#startedAt = run.clock.now();
    this.#captures = new KeptCaptures(run.captures ?? NO_CAPTURES);
    this.#steps = new StepRecorder(
      (step) => run.bus.publish('agent.step', agent.id, { agentId: agent.id, step }),
      run.clock,
    );
  }

  #planned() {
    return this.#run.plan?.agents.find((a) => a.agentId === this.#agent.id);
  }

  #plannedScenarios(): ScenarioRef[] {
    return this.#planned()?.scenarios ?? [];
  }

  async execute(): Promise<AgentResult> {
    const { bus, guard, profile, clock } = this.#run;
    const brief = bus.publish('agent.brief', 'lead', {
      brief: briefFor(this.#agent.id, this.#budget, profile, {
        scenarios: this.#plannedScenarios(),
        skills: this.#planned()?.skills ?? [],
        journeys: this.#planned()?.journeys ?? [],
      }),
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

  /** The agent's attempts, unless this process already holds all the memory it may. */
  async #work(brief: AgentBrief): Promise<AgentResult> {
    const refused = this.#run.guard.refusal();
    if (refused) return this.#conclude({ status: 'inconclusive', reason: refused });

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
      return this.#conclude(await this.#explain(output, brief.skills));
    } catch (error) {
      if (this.#run.signal?.aborted) return this.#conclude({ status: 'inconclusive', reason: RUN_STOPPED });
      if (error instanceof ContractError && error.detail)
        this.#steps.record('contract', 'failed', clip(error.detail, DETAIL_LIMIT));
      return this.#conclude(failureOutcome(error, this.#timeBudgets));
    }
  }

  /** Asks Claude to explain the findings; whatever happens, the output keeps them (ADR-0029). */
  async #explain(output: AgentOutput, skills: readonly SkillRef[]): Promise<AgentOutput> {
    const { explain, clock, signal } = this.#run;
    if (!explain || output.findings.length === 0) return output;
    const startedAt = clock.now();
    let explained: Awaited<ReturnType<Explain>>;
    try {
      explained = await explain(this.#agent.id, output.findings, signal, skills);
    } catch (error) {
      // A Claude problem never fails the agent: its findings stay as code wrote them.
      this.#steps.record('claude.explain', 'failed', `not explained: ${errorMessage(error)}`, startedAt);
      return output;
    }
    const all = explained.findings.every((f) => f.explanation === 'claude');
    this.#steps.record('claude.explain', all ? 'passed' : 'inconclusive', explained.note, startedAt);
    return compact({ ...output, findings: explained.findings, llm: explained.llm });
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
      captures: this.#captures.attempt(),
      steps: this.#steps,
      signal,
      attempt,
      escalation: this.#escalation,
      directive: this.#directive,
      ...(this.#run.loadTest ? { loadTest: this.#run.loadTest } : {}),
      askHelp: (reason, about) => Promise.resolve(this.#askHelp(reason, attempt, about)),
      followUp: (what, load) => this.#followUp(what, load),
      check: (report, findings) => this.#check(report, findings),
    };
    const startedAt = this.#run.clock.now();
    const timeUp = () =>
      stop?.aborted
        ? new Error(RUN_STOPPED)
        : new TimeBudgetError(`time budget of ${formatDuration(timeMs)} exhausted`);
    try {
      const output = checkOutput(await abortable(this.#agent.run(context), signal, timeUp), this.#agent.id);
      checkCitations(output, [...this.#checks.values()]);
      return output;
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
  #askHelp(reason: string, attempt: number, about: HelpAbout = {}): Directive {
    const { bus, supervisor } = this.#run;
    const help: HelpRequest = compact({
      agentId: this.#agent.id,
      reason,
      attempt,
      ...about,
      attemptsLeft: this.#budget.maxAttempts - attempt,
      checksReported: this.#checks.size,
    });
    bus.publish('agent.help', this.#agent.id, { help });
    this.#directive = bus.publish('lead.directive', 'lead', {
      directive: supervisor.decide(help),
    }).payload.directive;
    return this.#directive;
  }

  #followUp(what: string, load?: string): boolean {
    const decided = load === undefined ? undefined : this.#followUpLoads.get(load);
    if (decided !== undefined) return decided;
    const granted = this.#spendFollowUp(load === undefined ? what : `${what} (capture ${load})`);
    if (load !== undefined) this.#followUpLoads.set(load, granted);
    return granted;
  }

  #spendFollowUp(what: string): boolean {
    const limit = this.#budget.maxFollowUps;
    if (this.#followUps >= limit) {
      this.#steps.record('follow-up', 'skipped', `${what}: no follow-up left (budget: ${String(limit)})`);
      return false;
    }
    this.#followUps++;
    this.#steps.record(
      'follow-up',
      'passed',
      `${what} (follow-up ${String(this.#followUps)} of ${String(limit)})`,
    );
    return true;
  }

  /** Validates, fingerprints and publishes one check result; the published copy is redacted. */
  #check(report: CheckReport, findings: readonly Finding[] = []): CheckResult {
    const check = this.#ownCheck(report);
    const { evidence = [], measurements = [], findingIds = [], ...rest } = report;
    const parsed = CheckResult.safeParse({
      ...rest,
      agentId: this.#agent.id,
      measurements,
      findingIds,
      fingerprint: fingerprint(check.id, report.device, evidence),
    });
    if (!parsed.success) return this.#unreadable(report, parsed.error.message);
    for (const f of findings) if (findingIds.includes(f.id)) this.#cited.set(f.id, f);
    const { result } = this.#run.bus.publish('check.result', this.#agent.id, { result: parsed.data }).payload;
    this.#checks.set(`${result.checkId}|${result.device ?? ''}`, result);
    return result;
  }

  /** The catalog's entry for a report, which must be this agent's and respect its oracle. */
  #ownCheck({ checkId, status }: CheckReport): CheckDefinition {
    const check = checkById(checkId);
    if (!check) throw new ContractError(`check ${checkId} is not in the catalog`);
    if (check.agentId !== this.#agent.id)
      throw new ContractError(`check ${check.id} belongs to ${check.agentId}`);
    if (check.oracle.kind === 'heuristic' && status === 'failed') {
      throw new ContractError(`check ${check.id} has a heuristic oracle: report review, not failed`);
    }
    return check;
  }

  /**
   * A report the contract refuses comes from what the page returned, such as a
   * measurement that is not a number: it costs this check, not the agent (ADR-0042).
   */
  #unreadable({ checkId, device }: CheckReport, why: string): CheckResult {
    this.#steps.record(checkId, 'failed', clip(why, DETAIL_LIMIT));
    return this.#check(compact({ checkId, status: 'inconclusive' as const, reason: UNREADABLE, device }));
  }

  /**
   * An agent that stopped before it finished: each planned check it never
   * reported is inconclusive with the agent's reason, so what nobody looked at
   * never reads as fine and the coverage says how much is missing (ADR-0042).
   */
  #reportMissing(reason: string): void {
    const planned = new Set(this.#plannedScenarios().map((s) => s.id));
    const reported = new Set([...this.#checks.values()].map((c) => c.checkId));
    for (const { id, agentId, scenarioId } of CHECKS) {
      if (agentId !== this.#agent.id || !planned.has(scenarioId) || reported.has(id)) continue;
      this.#check({ checkId: id, status: 'inconclusive', reason });
    }
  }

  /**
   * Publishes the agent's result. The report uses the published copy, which is
   * redacted. When the agent reported checks, its status derives from them.
   */
  #conclude(outcome: Outcome): AgentResult {
    const { bus, clock } = this.#run;
    const own = outcome.status === 'passed' || outcome.status === 'issues';
    if (!own) this.#reportMissing(outcome.reason ?? 'the agent did not finish');
    const checks = [...this.#checks.values()];
    const findings = outcome.findings ?? this.#provedFindings(checks);
    const derived = own && checks.length > 0 ? statusFromChecks(checks, findings) : outcome;
    const result: AgentResult = compact({
      agentId: this.#agent.id,
      status: derived.status,
      reason: derived.reason,
      startedAt: iso(this.#startedAt),
      durationMs: clock.now() - this.#startedAt,
      attempts: Math.max(1, this.#attempts),
      steps: [...this.#steps.steps],
      findings,
      metrics: outcome.metrics ?? {},
      coverage: outcome.coverage ?? NO_COVERAGE,
      llm: outcome.llm,
      checks,
    });
    return bus.publish('agent.result', this.#agent.id, { result }).payload.result;
  }

  /** What an agent that failed had already proved: the findings its results cite. */
  #provedFindings(checks: readonly CheckResult[]): Finding[] {
    const cited = new Set(checks.flatMap((c) => c.findingIds));
    return [...this.#cited.values()].filter((f) => cited.has(f.id) && Finding.safeParse(f).success);
  }
}

/** Validates an agent's output: the contract, and that every finding is its own. */
function checkOutput(output: unknown, agentId: SpecialistId): AgentOutput {
  const parsed = AgentOutput.safeParse(output);
  if (!parsed.success) {
    throw new ContractError(
      'an error in this tool, not in the site: the result does not match the agent contract',
      parsed.error.message,
    );
  }
  const foreign = parsed.data.findings.find((f) => f.agentId !== agentId);
  if (foreign) throw new ContractError(`finding ${foreign.id} claims to come from ${foreign.agentId}`);
  return parsed.data;
}

/**
 * Checks that findings and check results cite each other correctly: a finding
 * names a known check, and a check result cites findings the output contains.
 */
function checkCitations(output: AgentOutput, checks: readonly CheckResult[]): void {
  const unknown = output.findings.find((f) => f.checkId !== undefined && !checkById(f.checkId));
  if (unknown)
    throw new ContractError(
      `finding ${unknown.id} names check ${unknown.checkId ?? ''}, which is not in the catalog`,
    );
  const ids = new Set(output.findings.map((f) => f.id));
  for (const check of checks) {
    const missing = check.findingIds.find((id) => !ids.has(id));
    if (missing)
      throw new ContractError(
        `check ${check.checkId} cites finding ${missing}, which the output does not contain`,
      );
  }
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
