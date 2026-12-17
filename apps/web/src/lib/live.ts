/**
 * The live view's state, folded from the run's events in order (ADR-0008): the
 * same log the report's timeline comes from, so the two never disagree. Pure,
 * so a reconnection that replays events rebuilds the same state.
 */
import type {
  AgentResult,
  BusEvent,
  CheckResult,
  CheckStatus,
  Concurrency,
  RunPlan,
  SiteProfile,
  SpecialistId,
} from '@agentic-site-validator/engine';

export type StageState = 'waiting' | 'running' | 'done' | 'failed';
export type AgentPhase = 'queued' | 'running' | 'retrying' | 'done';

export interface LiveAgent {
  agentId: SpecialistId;
  concurrency: Concurrency;
  phase: AgentPhase;
  /** The last step the agent reported, or why it waits. */
  now: string;
  attempt: number;
  checks: number;
  failed: number;
  startedAt?: string;
  result?: AgentResult;
}

export interface LiveState {
  url?: string;
  startedAt?: string;
  profile?: SiteProfile;
  plan?: RunPlan;
  agents: LiveAgent[];
  /** Newest first. */
  checks: { at: string; result: CheckResult }[];
  counts: Record<CheckStatus, number>;
  stages: {
    intake: StageState;
    recon: StageState;
    plan: StageState;
    specialists: StageState;
    report: StageState;
  };
  ended?: { status: string; reason?: string };
}

export const EMPTY: LiveState = {
  agents: [],
  checks: [],
  counts: { passed: 0, failed: 0, review: 0, inconclusive: 0, 'not-applicable': 0 },
  stages: { intake: 'waiting', recon: 'waiting', plan: 'waiting', specialists: 'waiting', report: 'waiting' },
};

/** Keeps the latest checkpoints list short; the report has them all. */
export const MAX_RECENT_CHECKS = 15;

export function fold(state: LiveState, event: BusEvent): LiveState {
  switch (event.type) {
    case 'run.started':
      return {
        ...state,
        url: event.payload.url,
        startedAt: event.at,
        stages: { ...state.stages, intake: 'running' },
      };
    case 'recon.completed':
      return {
        ...state,
        profile: event.payload.profile,
        stages: { ...state.stages, intake: 'done', recon: 'done', plan: 'running' },
      };
    case 'plan.created':
      return planned(state, event.payload.plan);
    case 'agent.brief':
      return updateAgent(state, event.payload.brief.agentId, (a) => ({
        ...a,
        phase: 'running',
        now: 'Started',
        startedAt: a.startedAt ?? event.at,
      }));
    case 'agent.step':
      return stepped(state, event);
    case 'agent.help':
      return updateAgent(state, event.payload.help.agentId, (a) => ({
        ...a,
        phase: 'retrying',
        now: event.payload.help.reason,
      }));
    case 'check.result':
      return checked(state, event.at, event.payload.result);
    case 'agent.result':
      return finished(state, event.payload.result);
    case 'run.completed':
      return ended(state, event.payload);
    default:
      return state;
  }
}

export function foldAll(events: readonly BusEvent[]): LiveState {
  return events.reduce(fold, EMPTY);
}

function planned(state: LiveState, plan: RunPlan): LiveState {
  const agents = plan.agents.map<LiveAgent>((p) => ({
    agentId: p.agentId,
    concurrency: p.concurrency,
    phase: 'queued',
    now: p.concurrency === 'exclusive' ? 'Waits to run alone, so other agents cannot distort it' : 'Queued',
    attempt: 0,
    checks: 0,
    failed: 0,
  }));
  return {
    ...state,
    plan,
    agents,
    stages: {
      ...state.stages,
      intake: 'done',
      recon: 'done',
      plan: 'done',
      specialists: agents.length ? 'running' : 'done',
    },
  };
}

function stepped(state: LiveState, event: Extract<BusEvent, { type: 'agent.step' }>): LiveState {
  const { agentId, step } = event.payload;
  if (agentId === 'lead') return state;
  return updateAgent(state, agentId, (a) => ({
    ...a,
    phase: a.phase === 'done' ? 'done' : step.attempt > a.attempt && a.attempt > 0 ? 'retrying' : 'running',
    attempt: Math.max(a.attempt, step.attempt),
    now: step.note ? `${step.name}: ${step.note}` : step.name,
    startedAt: a.startedAt ?? event.at,
  }));
}

function checked(state: LiveState, at: string, result: CheckResult): LiveState {
  const counts = { ...state.counts, [result.status]: state.counts[result.status] + 1 };
  const checks = [{ at, result }, ...state.checks].slice(0, MAX_RECENT_CHECKS);
  const next = updateAgent(state, result.agentId, (a) => ({
    ...a,
    checks: a.checks + 1,
    failed: a.failed + (result.status === 'failed' ? 1 : 0),
  }));
  return { ...next, counts, checks };
}

function finished(state: LiveState, result: AgentResult): LiveState {
  const next = updateAgent(state, result.agentId, (a) => ({
    ...a,
    phase: 'done',
    now: result.reason ?? `${result.findings.length} findings`,
    attempt: result.attempts,
    result,
  }));
  const allDone = next.agents.length > 0 && next.agents.every((a) => a.phase === 'done');
  return allDone ? { ...next, stages: { ...next.stages, specialists: 'done', report: 'running' } } : next;
}

function ended(state: LiveState, payload: { status: string; reason?: string | undefined }): LiveState {
  const failed: StageState = payload.status === 'completed' ? 'done' : 'failed';
  const stages = Object.fromEntries(
    Object.entries(state.stages).map(([k, v]) => [
      k,
      v === 'done' ? 'done' : v === 'waiting' ? 'waiting' : failed,
    ]),
  ) as LiveState['stages'];
  return {
    ...state,
    stages: { ...stages, report: failed },
    ended: payload.reason ? { status: payload.status, reason: payload.reason } : { status: payload.status },
  };
}

function updateAgent(state: LiveState, agentId: string, change: (a: LiveAgent) => LiveAgent): LiveState {
  if (!state.agents.some((a) => a.agentId === agentId)) return state;
  return { ...state, agents: state.agents.map((a) => (a.agentId === agentId ? change(a) : a)) };
}
