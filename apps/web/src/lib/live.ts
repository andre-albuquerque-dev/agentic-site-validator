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
  attempt: number;
  checks: number;
  startedAt?: string;
  result?: AgentResult;
}

export interface LiveState {
  url?: string;
  startedAt?: string;
  profile?: SiteProfile;
  plan?: RunPlan;
  agents: LiveAgent[];
  /** Each criterion that failed or needs a look, once, newest first. */
  problems: { checkId: string; status: 'failed' | 'review' }[];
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
  problems: [],
  counts: { passed: 0, failed: 0, review: 0, inconclusive: 0, 'not-applicable': 0 },
  stages: { intake: 'waiting', recon: 'waiting', plan: 'waiting', specialists: 'waiting', report: 'waiting' },
};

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
        startedAt: a.startedAt ?? event.at,
      }));
    case 'agent.step':
      return stepped(state, event);
    case 'agent.help':
      return updateAgent(state, event.payload.help.agentId, (a) => ({ ...a, phase: 'retrying' }));
    case 'check.result':
      return checked(state, event.payload.result);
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
    attempt: 0,
    checks: 0,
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
    startedAt: a.startedAt ?? event.at,
  }));
}

/** A criterion found on several screens shows once; failing on one of them outweighs a review on another. */
function withProblem(problems: LiveState['problems'], { checkId, status }: CheckResult) {
  if (status !== 'failed' && status !== 'review') return problems;
  const known = problems.find((p) => p.checkId === checkId);
  if (!known) return [{ checkId, status }, ...problems];
  if (known.status === status || status === 'review') return problems;
  return problems.map((p) => (p === known ? { checkId, status } : p));
}

function checked(state: LiveState, result: CheckResult): LiveState {
  const counts = { ...state.counts, [result.status]: state.counts[result.status] + 1 };
  const next = updateAgent(state, result.agentId, (a) => ({ ...a, checks: a.checks + 1 }));
  return { ...next, counts, problems: withProblem(state.problems, result) };
}

function finished(state: LiveState, result: AgentResult): LiveState {
  const next = updateAgent(state, result.agentId, (a) => ({
    ...a,
    phase: 'done',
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
