/**
 * Supervision (docs/AGENTS.md, lead agent): a blocked agent asks for help and
 * the lead answers with a directive instead of letting the agent guess. Without
 * Claude, the answer follows the table in agents/lead.md (Supervise): each kind
 * of blocker has its own ladder of strategies, and no strategy is offered twice
 * for the same scenario. When the ladder runs out, or the agent has no attempt
 * left to use a strategy, the lead skips the scenario, keeps the partial result,
 * or marks the area inconclusive, in that order of preference.
 */
import type { Directive, HelpKind, HelpRequest } from '../schemas/contract.ts';

export interface Strategy {
  readonly strategy: string;
  readonly why: string;
}

const LONGER_READINESS = { strategy: 'longer-readiness', why: 'wait longer for the page to settle' };
const FRESH_CONTEXT = { strategy: 'fresh-context', why: 'retry once in a fresh browser context' };

/** The strategies for each kind of blocker, in the order the lead offers them. */
export const STRATEGIES: Readonly<Record<HelpKind, readonly Strategy[]>> = {
  overlay: [
    { strategy: 'dismiss-overlay', why: 'reject the consent banner or close the dialog by its own control' },
  ],
  unsettled: [
    {
      strategy: 'dom-stability',
      why: 'move to the next readiness rung, DOM stability, instead of waiting for the network',
    },
    LONGER_READINESS,
  ],
  detached: [
    { strategy: 'wait-dom-stable', why: 'retry once after the DOM is stable; a repeat is at most possible' },
  ],
  'repeated-failure': [FRESH_CONTEXT],
  // Never retry a site that blocked or slowed the run (ADR-0010): retrying adds load.
  blocked: [],
  budget: [],
  other: [LONGER_READINESS, FRESH_CONTEXT],
};

/** Kept for callers of stage 3: the ladder of a blocker of no known kind. */
export const ALTERNATIVE_STRATEGIES = STRATEGIES.other;

interface History {
  reasons: string[];
  tried: Set<string>;
}

export class Supervisor {
  /** Per agent and scenario: a dead end in one scenario leaves the agent's others untouched. */
  readonly #history = new Map<string, History>();

  decide(help: HelpRequest): Directive {
    const kind = help.kind ?? 'other';
    const key = `${help.agentId}|${help.scenarioId ?? ''}`;
    const history = this.#history.get(key) ?? { reasons: [], tried: new Set<string>() };
    this.#history.set(key, history);
    history.reasons.push(help.reason);

    const next = STRATEGIES[kind].find((s) => !history.tried.has(s.strategy));
    // A strategy needs an attempt to use it: offering one on the last attempt would waste the answer.
    const noAttemptLeft = next !== undefined && help.attemptsLeft === 0;
    if (next && !noAttemptLeft) {
      history.tried.add(next.strategy);
      return {
        agentId: help.agentId,
        action: 'retry-alternative',
        strategy: next.strategy,
        reason: `${next.why}, because: ${help.reason}`,
      };
    }
    return giveUp(help, kind, history.reasons, noAttemptLeft);
  }
}

/** The directive once no strategy is left: the narrowest loss first. */
function giveUp(
  help: HelpRequest,
  kind: HelpKind,
  reasons: readonly string[],
  noAttemptLeft: boolean,
): Directive {
  const { agentId, scenarioId } = help;
  const why = explain(kind, reasons, noAttemptLeft);
  if (scenarioId) {
    return { agentId, action: 'skip-scenario', scenarioId, reason: `${why}; go on with the other scenarios` };
  }
  if ((help.checksReported ?? 0) > 0) {
    return { agentId, action: 'accept-partial', reason: `${why}; keep the checks already reported` };
  }
  return { agentId, action: 'mark-inconclusive', reason: why };
}

function explain(kind: HelpKind, reasons: readonly string[], noAttemptLeft: boolean): string {
  const list = reasons.join('; ');
  if (kind === 'blocked') return `the site blocked or slowed the run, so it is not retried: ${list}`;
  if (kind === 'budget') return `the budget ran out: ${list}`;
  if (noAttemptLeft) return `no attempt left to try another strategy: ${list}`;
  return `no alternative strategy left after ${String(reasons.length)} requests for help: ${list}`;
}
