/**
 * The runtime of the lead agent (docs/ARCHITECTURE.md, Life of a run): URL
 * intake, reconnaissance, plan, dispatch, and the report. Browser work arrives
 * in stage 4; here reconnaissance and the agents are injected, so the whole
 * flow is testable with stubs.
 */
import { randomUUID } from 'node:crypto';
import { abortable } from '../core/abortable.ts';
import { escalate, formatDuration } from '../core/capacity.ts';
import { systemClock, type Clock } from '../core/clock.ts';
import { compact } from '../core/compact.ts';
import { errorMessage } from '../core/errors.ts';
import { EventBus, type Listener } from '../messaging/event-bus.ts';
import { EvidenceBoard } from '../messaging/evidence-board.ts';
import { buildReport, type RunOutcome } from '../report/build-report.ts';
import { consolidate } from '../report/incidents.ts';
import { createVerdictWriter } from '../judge/claude-verdict.ts';
import { pageContext, techniquesFor } from '../scenarios/test-basis.ts';
import { createDesignReviewer, type DesignReviewOutcome } from '../judge/design-review.ts';
import { judgeRun } from '../judge/verdict.ts';
import { runEnvironment } from '../report/environment.ts';
import type { RetryPolicy } from '../resilience/retry.ts';
import type { ReconContext, Reconnaissance } from '../profile/reconnaissance.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import { Captures, type Drive, type TakeCapture } from '../capture/captures.ts';
import type { RunLab } from '../capture/lab.ts';
import type { LoadTest } from '../capture/load.ts';
import { TargetLoads } from '../capture/politeness.ts';
import type { Capture } from '../schemas/capture.ts';
import { ResourceGuard, type ResourceLimits, type ResourceProbes } from '../safety/resource-guard.ts';
import {
  ensurePublicHost,
  IntakeError,
  parseTarget,
  type Lookup,
  type Target,
} from '../safety/url-intake.ts';
import type { AgentResult, Budget, SiteProfile, SpecialistId } from '../schemas/contract.ts';
import type { Language, RunOptions, RunPlan } from '../schemas/messages.ts';
import type { JudgeVerdict, Report } from '../schemas/report.ts';
import { createExplainer, type Explain } from '../claude/explain.ts';
import { createLeadReview, textsIn, type ReviewOutcome } from '../claude/lead-review.ts';
import { AGENTS_DIR, loadDefinitions, loadRoles, SKILLS_DIR } from '../claude/roles.ts';
import { SkillLibrary } from '../claude/skills.ts';
import type { ConditionFacts } from '../profile/conditions.ts';
import { assignSkills, loadSkillRules, vendoredSkills } from '../skills/assignment.ts';
import type { SendMessage } from '../claude/transport.ts';
import type { Redactor } from '../safety/redaction.ts';
import { runAgent, type RunContext, type SpecialistAgent } from './agent-runner.ts';
import { openLoadTest, withLoadTime, type ConfirmLoadTest, type LoadDependencies } from './load-gate.ts';
import { budgetFor, createPlan } from './plan.ts';
import { Supervisor } from './supervisor.ts';

export type { ReconContext, Reconnaissance } from '../profile/reconnaissance.ts';

export interface EngineDependencies {
  agents: readonly SpecialistAgent[];
  recon: Reconnaissance;
  clock?: Clock;
  random?: () => number;
  runId?: string;
  lookup?: Lookup;
  limits?: Partial<ResourceLimits>;
  /** Reads this process's memory and the machine's free memory, CPU and event loop; injectable for tests. */
  machine?: Partial<ResourceProbes>;
  /** Reconnaissance's first time budget; injectable for tests. */
  reconTimeoutMs?: number;
  budgets?: Partial<Record<SpecialistId, Budget>>;
  /** Delays between an agent's attempts; the count comes from its budget. */
  backoff?: Pick<RetryPolicy, 'baseDelayMs' | 'maxDelayMs'>;
  /** Called with every event as it is published, so a live view can stream the run (ADR-0008). */
  onEvent?: Listener;
  /** The run's deadline; injectable for tests. */
  deadlineMs?: number;
  /** Takes the run's captures with a browser (createCapturer); without it, agents get none past capture A. */
  capture?: TakeCapture;
  /** Opens live sessions with a browser (createDriver), for what a capture cannot answer. */
  drive?: Drive;
  /** Runs Lighthouse in the lab browser (createLab), for the performance agent (ADR-0025). */
  lab?: RunLab;
  /** The version of each browser engine the run opened, for the report's environment (BrowserPool.versions). */
  browserVersions?: () => Readonly<Record<string, string>>;
  /** The load test's generator, ownership fetch and lower limits; real ones by default (ADR-0004). */
  load?: LoadDependencies;
  /**
   * Sends requests to Claude (anthropicSend). Used only when the run's `claude`
   * option is on; without it every check still runs (ADR-0002, ADR-0029).
   */
  claude?: SendMessage;
}

export interface RunRequest {
  url: string;
  options?: Partial<RunOptions>;
  /** Cancels the run: agents stop, and the report keeps what finished. */
  signal?: AbortSignal;
  /** Asks the user to confirm the load test's summary; without it, a requested load test does not run (ADR-0004). */
  confirmLoadTest?: ConfirmLoadTest;
}

/**
 * A run ends within 15 minutes whatever its agents do. Past it, the run stops
 * as if cancelled, and the report keeps what finished. Every budget used to
 * the end, with its retries and escalations, takes about ten minutes.
 */
export const RUN_DEADLINE_MS = 15 * 60_000;

/** Reconnaissance loads the page once; the navigation itself has its own, shorter timeout (ADR-0010). */
export const RECON_TIMEOUT_MS = 60_000;
/** Reconnaissance gets one more try, 30% longer, when it runs out of time (ADR-0017). */
export const RECON_ATTEMPTS = 2;

/** What a run carries from stage to stage. */
interface RunState {
  readonly bus: EventBus;
  readonly clock: Clock;
  readonly options: RunOptions;
  /** Fires when the requester cancels the run or its deadline passes. */
  readonly signal: AbortSignal;
  /** What the run reached, for the report of a run that stops early. */
  readonly reached: Pick<RunOutcome, 'profile' | 'plan'>;
  /** The outcome of a run that stopped early: it keeps what the run reached. */
  stopped(agents?: AgentResult[]): RunOutcome;
}

export async function runValidation(request: RunRequest, deps: EngineDependencies): Promise<Report> {
  const clock = deps.clock ?? systemClock;
  const options: RunOptions = { allowLocal: false, claude: false, ...request.options };
  const bus = new EventBus(deps.runId ?? randomUUID(), { clock });
  if (deps.onEvent) bus.subscribe(deps.onEvent);
  const startedAt = clock.now();
  const deadlineMs = deps.deadlineMs ?? RUN_DEADLINE_MS;
  const deadline = AbortSignal.timeout(deadlineMs);
  const signal = request.signal ? AbortSignal.any([request.signal, deadline]) : deadline;
  const run: RunState = {
    bus,
    clock,
    options,
    signal,
    reached: {},
    stopped: (agents) =>
      compact({
        status: 'cancelled' as const,
        reason: stopReason(request.signal, deadlineMs),
        ...run.reached,
        agents,
      }),
  };

  bus.publish('run.started', 'lead', { url: request.url, options });
  let outcome: RunOutcome;
  try {
    outcome = await stages(request, deps, run);
  } catch (error) {
    if (!signal.aborted) throw error;
    outcome = run.stopped();
  }
  bus.publish('run.completed', 'lead', compact({ status: outcome.status, reason: outcome.reason }));
  const environment = runEnvironment(deps.browserVersions?.());
  const finishedAt = clock.now();
  return buildReport({ ...outcome, bus, environment, url: request.url, options, startedAt, finishedAt });
}

/** URL intake, reconnaissance, plan and dispatch (docs/ARCHITECTURE.md, Life of a run). */
async function stages(request: RunRequest, deps: EngineDependencies, run: RunState): Promise<RunOutcome> {
  const { bus, signal, reached } = run;
  // 1. URL intake: public addresses only (ADR-0010).
  signal.throwIfAborted();
  const target = await abortable(intake(request.url, run.options, deps.lookup), signal, runStopped);
  if ('reason' in target) return { status: 'failed', reason: target.reason };

  // 2. Reconnaissance.
  const timeoutMs = deps.reconTimeoutMs ?? RECON_TIMEOUT_MS;
  let captureA: Capture | undefined;
  const recon = await reconnoiter(deps.recon, target, bus, {
    timeoutMs,
    stop: signal,
    capture: (capture) => (captureA = capture),
    pictures: picturesFor(run),
  });
  if ('reason' in recon) return { status: 'failed', reason: recon.reason };
  const { profile } = bus.publish('recon.completed', 'lead', recon).payload;
  reached.profile = profile;

  // 3. The load test's gate, when the run asks for one (ADR-0004), then the plan.
  const loadTest = run.options.loadTest
    ? await gateLoadTest(request, deps, run, new URL(recon.profile.finalUrl))
    : undefined;
  const facts = { profile, targetVerified: loadTest !== undefined };
  const deterministic = createPlan(
    deps.agents.map((a) => a.id),
    profile,
    facts,
  );
  // With Claude on, skills are assigned and the lead reviews the plan before dispatch (ADR-0012, ADR-0030).
  const planned = await planWithClaude(deps.claude, run, { plan: deterministic, facts, captureA });
  const { plan } = bus.publish('plan.created', 'lead', { plan: planned }).payload;
  reached.plan = plan;
  if (profile.blocked) {
    const reason = `${profile.blocked.kind}: ${profile.blocked.reason}`;
    return { status: 'blocked', reason, profile, plan };
  }

  // 4. Dispatch. Agents read the run's captures (ADR-0018), taken once each and politely.
  const captures = new Captures({
    // The URL reconnaissance reached, before redaction: the published profile may hide parts of it.
    url: recon.profile.finalUrl,
    loads: new TargetLoads(),
    redactor: bus.redactor,
    take: deps.capture,
    drive: deps.drive,
    lab: deps.lab,
    signal,
    pictures: picturesFor(run),
  });
  if (captureA) captures.setA(captureA);
  const agents = await runAgents(run, deps, { plan, profile, captures, loadTest });
  if (signal.aborted) return run.stopped(agents);
  // 5. The judge: both grades by code. With Claude on, it may review the design and write the letter (ADR-0033, ADR-0043).
  const showcase = await captures.showcase();
  const verdict = await verdictWithClaude(deps.claude, run, { agents, showcase, profile });
  return { status: 'completed', profile, plan, agents, ...(verdict ? { verdict } : {}) };
}

/** The first screens are kept as images only for the designer's review, which the user asks for on top of Claude. */
const picturesFor = ({ options }: RunState) => options.claude && options.designReview === true;

interface Judged {
  agents: readonly AgentResult[];
  showcase: readonly Capture[];
  profile: SiteProfile;
}

/** The code's verdict with Claude's letter and, when the user asked for it, its design review. */
async function verdictWithClaude(
  send: SendMessage | undefined,
  run: RunState,
  judged: Judged,
): Promise<JudgeVerdict | undefined> {
  const { bus, options, signal } = run;
  if (!options.claude || !send) return undefined;
  const findings = judged.agents.flatMap((a) => a.findings);
  const incidents = consolidate(findings);
  const reviewed = options.designReview ? await reviewDesign(send, run, judged) : undefined;
  const verdict = judgeRun(judged.agents, incidents, reviewed);
  const role = loadRoles(AGENTS_DIR).get('judge');
  if (!verdict || !role) return undefined;
  const { shared, definitions } = loadDefinitions(AGENTS_DIR);
  const library = new SkillLibrary(SKILLS_DIR);
  const write = createVerdictWriter({
    send,
    role,
    system: [
      shared,
      definitions.get('judge') ?? '',
      library.body('site-rating-rubric'),
      library.body('results-communication'),
    ],
    redactor: bus.redactor,
  });
  return write({ verdict, incidents, findings, signal, ...compact({ language: options.language }) });
}

/** Claude's look at the page's images (agents/designer.md), logged as a step whether it worked or not. */
async function reviewDesign(
  send: SendMessage,
  { bus, options, signal }: RunState,
  { showcase, profile }: Judged,
): Promise<DesignReviewOutcome> {
  const role = loadRoles(AGENTS_DIR).get('designer');
  if (!role) throw new Error('agents/designer.md has no claude block');
  const { shared, definitions } = loadDefinitions(AGENTS_DIR);
  const system = [shared, definitions.get('designer') ?? ''];
  const steps = new StepRecorder(
    (step) => bus.publish('agent.step', 'lead', { agentId: 'lead', step }),
    bus.clock,
  );
  const startedAt = bus.clock.now();
  const review = createDesignReviewer({ send, role, system, redactor: bus.redactor });
  const outcome = await review({
    captures: showcase,
    profile,
    signal,
    ...compact({ language: options.language }),
  });
  const note = outcome.review ? "Claude reviewed the page's images" : outcome.note;
  steps.record('claude.design-review', outcome.review ? 'passed' : 'inconclusive', note, startedAt);
  return outcome;
}

const runStopped = () => new Error('the run stopped');

/** Verifies the target and asks the user; records why the gate stayed closed as a step of the lead. */
async function gateLoadTest(
  request: RunRequest,
  deps: EngineDependencies,
  { bus, options, signal }: RunState,
  url: URL,
): Promise<LoadTest | undefined> {
  const steps = new StepRecorder(
    (step) => bus.publish('agent.step', 'lead', { agentId: 'lead', step }),
    bus.clock,
  );
  const startedAt = bus.clock.now();
  const gate = await openLoadTest(
    {
      url,
      token: options.ownershipToken,
      allowLocal: options.allowLocal,
      confirm: request.confirmLoadTest,
      signal,
    },
    { ...deps.load, lookup: deps.lookup, now: () => bus.clock.now() },
  );
  if ('refused' in gate) {
    steps.record('load-test.gate', 'skipped', `the load test will not run: ${gate.refused}`, startedAt);
    return undefined;
  }
  steps.record('load-test.gate', 'passed', `the load test is cleared for ${url.origin}`, startedAt);
  return gate;
}

/** Runs the plan's agents, which share one evidence board, guard and supervisor. */
/** Skills by rule, then the lead's review; every assignment, draft and rejection is logged. */
async function planWithClaude(
  send: SendMessage | undefined,
  { bus, signal, options }: RunState,
  { plan, facts, captureA }: { plan: RunPlan; facts: ConditionFacts; captureA: Capture | undefined },
): Promise<RunPlan> {
  if (!options.claude || !send || facts.profile.blocked) return plan;
  const vendored = vendoredSkills(SKILLS_DIR);
  const steps = new StepRecorder(
    (step) => bus.publish('agent.step', 'lead', { agentId: 'lead', step }),
    bus.clock,
  );
  const startedAt = bus.clock.now();
  const outcome = await leadReviewFor(
    send,
    vendored,
    bus.redactor,
  )({
    plan: withAssignedSkills(plan, facts, vendored),
    profile: facts.profile,
    pageTexts: [...textsIn(facts.profile), ...textsIn(captureA)],
    signal,
  });
  const note = outcome.plan.review?.note ?? 'not reviewed';
  steps.record(
    'claude.plan-review',
    note.startsWith('not reviewed') ? 'inconclusive' : 'passed',
    note,
    startedAt,
  );
  publishSkills(bus, outcome);
  return outcome.plan;
}

/** Each planned agent with the skills its definition assigns on this page (ADR-0012). */
function withAssignedSkills(plan: RunPlan, facts: ConditionFacts, vendored: ReadonlySet<string>): RunPlan {
  const rules = loadSkillRules(
    AGENTS_DIR,
    plan.agents.map((a) => a.agentId),
  );
  return {
    ...plan,
    agents: plan.agents.map((a) => {
      const own = rules.get(a.agentId);
      return own ? { ...a, skills: assignSkills(a.agentId, own, facts, vendored) } : a;
    }),
  };
}

/** Logs every skill each agent loads, every draft and every rejection (ADR-0012). */
function publishSkills(bus: EventBus, outcome: ReviewOutcome): void {
  for (const agent of outcome.plan.agents) {
    for (const skill of agent.skills ?? [])
      bus.publish('skill.assigned', 'lead', { agentId: agent.agentId, skill });
  }
  for (const draft of outcome.drafts) bus.publish('skill.drafted', 'lead', { draft });
  for (const r of outcome.rejected) bus.publish('skill.rejected', 'lead', r);
}

function leadReviewFor(send: SendMessage, vendored: ReadonlySet<string>, redactor: Redactor) {
  const role = loadRoles(AGENTS_DIR).get('lead');
  const { shared, definitions } = loadDefinitions(AGENTS_DIR);
  const library = new SkillLibrary(SKILLS_DIR);
  if (!role) throw new Error('agents/lead.md has no claude block');
  return createLeadReview({
    send,
    role,
    shared,
    definition: definitions.get('lead') ?? '',
    authoring: library.body('skill-authoring'),
    catalog: library.summaries(library.names()),
    vendored,
    redactor,
  });
}

/** The run's explainer, from the agents' definitions in the repository. */
function explainerFor(
  send: SendMessage,
  redactor: Redactor,
  { plan, profile }: { plan: RunPlan; profile: SiteProfile },
  language: Language | undefined,
): Explain {
  const drafts = new Map((plan.drafts ?? []).map((d) => [d.name, d]));
  return createExplainer({
    send,
    roles: loadRoles(AGENTS_DIR),
    ...loadDefinitions(AGENTS_DIR),
    redactor,
    context: (agentId) => {
      const planned = plan.agents.find((a) => a.agentId === agentId);
      return pageContext(profile, techniquesFor((planned?.scenarios ?? []).map((s) => s.id)));
    },
    skills: { library: new SkillLibrary(SKILLS_DIR), drafts },
    ...compact({ language }),
  });
}

async function runAgents(
  run: RunState,
  deps: EngineDependencies,
  {
    plan,
    profile,
    captures,
    loadTest,
  }: { plan: RunPlan; profile: SiteProfile; captures: Captures; loadTest: LoadTest | undefined },
): Promise<AgentResult[]> {
  const agents = new Map(deps.agents.map((a) => [a.id, a]));
  const guard = new ResourceGuard(deps.limits, deps.machine);
  const context: RunContext = compact({
    bus: run.bus,
    board: new EvidenceBoard(run.bus),
    guard,
    supervisor: new Supervisor(),
    clock: run.clock,
    profile,
    plan,
    captures,
    signal: run.signal,
    budgets: loadTest ? withLoadBudget(deps.budgets, loadTest) : deps.budgets,
    loadTest,
    backoff: deps.backoff,
    random: deps.random,
    explain:
      run.options.claude && deps.claude
        ? explainerFor(deps.claude, run.bus.redactor, { plan, profile }, run.options.language)
        : undefined,
  });
  return dispatch(plan, guard, run.signal, (agentId) => {
    const agent = agents.get(agentId);
    if (!agent) throw new Error(`planned agent ${agentId} is not registered`);
    return runAgent(agent, context);
  });
}

/** The budgets with room for the ramp in the performance agent's (ADR-0004). */
function withLoadBudget(
  budgets: Partial<Record<SpecialistId, Budget>> | undefined,
  { limits }: LoadTest,
): Partial<Record<SpecialistId, Budget>> {
  return { ...budgets, performance: withLoadTime(budgetFor('performance', budgets), limits) };
}

/** Why a run stopped early: its requester cancelled it, or it reached its deadline. */
function stopReason(cancel: AbortSignal | undefined, deadlineMs: number): string {
  if (!cancel?.aborted) {
    const limit = deadlineMs % 60_000 === 0 ? `${deadlineMs / 60_000} min` : formatDuration(deadlineMs);
    return `the run reached its ${limit} deadline`;
  }
  const reason: unknown = cancel.reason;
  return reason instanceof Error && reason.name !== 'AbortError' && reason.message
    ? `the run was cancelled: ${reason.message}`
    : 'the run was cancelled';
}

/** Parses what the user typed and requires a public address, or says why not. */
async function intake(
  input: string,
  options: RunOptions,
  lookup: Lookup | undefined,
): Promise<Target | { reason: string }> {
  try {
    const target = parseTarget(input);
    await ensurePublicHost(target.url, compact({ allowLocal: options.allowLocal, lookup }));
    return target;
  } catch (error) {
    if (error instanceof IntakeError) return { reason: error.message };
    throw error;
  }
}

/**
 * Runs reconnaissance within its time budget, so a reconnaissance that stops
 * responding cannot hold the run. When it runs out of time, it gets one more
 * try with 30% more time (ADR-0017), recorded as a step of the lead.
 */
async function reconnoiter(
  recon: Reconnaissance,
  { url, fallback }: Target,
  bus: EventBus,
  {
    timeoutMs,
    stop,
    ...wanted
  }: { timeoutMs: number; stop: AbortSignal } & Pick<ReconContext, 'capture' | 'pictures'>,
): Promise<{ profile: SiteProfile } | { reason: string }> {
  const steps = new StepRecorder(
    (step) => bus.publish('agent.step', 'lead', { agentId: 'lead', step }),
    bus.clock,
  );
  for (let attempt = 1; ; attempt++) {
    const limit = escalate(timeoutMs, attempt - 1);
    const timeout = AbortSignal.timeout(limit);
    const signal = AbortSignal.any([stop, timeout]);
    const startedAt = bus.clock.now();
    const timeUp = () => new Error(`ran out of its ${formatDuration(limit)} time budget`);
    steps.attempt = attempt;
    try {
      const context = { signal, escalation: attempt - 1, steps, fallback, ...wanted };
      return { profile: await abortable(recon(url, context), signal, timeUp) };
    } catch (error) {
      // A stopped run is not reconnaissance's failure: the caller reports it.
      stop.throwIfAborted();
      if (!timeout.aborted || attempt >= RECON_ATTEMPTS) {
        return { reason: `reconnaissance failed: ${errorMessage(error)}` };
      }
      const next = formatDuration(escalate(timeoutMs, attempt));
      const note = `reconnaissance ran out of its ${formatDuration(limit)} time budget; the next attempt gets ${next} (+30%)`;
      steps.record('capacity.time', 'inconclusive', note, startedAt);
    }
  }
}

/**
 * Scheduling by concurrency mode (ADR-0015). Agents that can share the machine
 * start in plan order as soon as the guard frees a slot, with no barrier
 * between them, so a slow agent holds back no one. Exclusive agents then run
 * alone. Results keep plan order, not finishing order. When the run stops, an
 * agent that had not started gets no result: the plan still lists it.
 */
async function dispatch(
  plan: RunPlan,
  guard: ResourceGuard,
  stop: AbortSignal,
  run: (agentId: SpecialistId) => Promise<AgentResult>,
): Promise<AgentResult[]> {
  const results = new Map<SpecialistId, AgentResult>();
  const start = async (agentId: SpecialistId): Promise<void> => {
    try {
      results.set(agentId, await guard.run(() => run(agentId), stop));
    } catch (error) {
      if (!stop.aborted) throw error;
    }
  };
  const shared = plan.agents.filter((p) => p.concurrency !== 'exclusive');
  const exclusive = plan.agents.filter((p) => p.concurrency === 'exclusive');
  await Promise.all(shared.map((p) => start(p.agentId)));
  for (const p of exclusive) if (!stop.aborted) await start(p.agentId);
  return plan.agents.flatMap((p) => results.get(p.agentId) ?? []);
}
