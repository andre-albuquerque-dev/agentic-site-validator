/**
 * Supervision (docs/AGENTS.md, lead agent): a blocked agent asks for help and
 * the lead answers with a directive instead of letting the agent guess. Without
 * Claude, the answer follows rules: try each alternative strategy once, then
 * mark the area inconclusive with the reasons.
 */
import type { Directive, HelpRequest, SpecialistId } from '../schemas/contract.ts';

export const ALTERNATIVE_STRATEGIES = [
  { strategy: 'longer-readiness', why: 'wait longer for the page to settle before checking again' },
  { strategy: 'fresh-context', why: 'retry in a fresh browser context' },
] as const;

export class Supervisor {
  readonly #history = new Map<SpecialistId, string[]>();

  decide(help: HelpRequest): Directive {
    const reasons = this.#history.get(help.agentId) ?? [];
    reasons.push(help.reason);
    this.#history.set(help.agentId, reasons);

    const next = ALTERNATIVE_STRATEGIES[reasons.length - 1];
    if (next) {
      return {
        agentId: help.agentId,
        action: 'retry-alternative',
        strategy: next.strategy,
        reason: `${next.why}, because: ${help.reason}`,
      };
    }
    return {
      agentId: help.agentId,
      action: 'mark-inconclusive',
      reason: `no alternative strategy left after ${String(reasons.length)} requests for help: ${reasons.join('; ')}`,
    };
  }
}
