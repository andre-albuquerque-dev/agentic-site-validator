/**
 * One agent's token budget for a run (ADR-0014). Every token counts against it:
 * uncached input, cache reads, cache writes and output. A call is sent only when
 * the budget still holds its estimated input plus its whole output limit, so a
 * run never overspends by more than the estimate's error.
 */
import type { LlmUsage } from '../schemas/contract.ts';
import { costOf, type Model, type TokenUse } from './pricing.ts';

export type CallEnd = 'answered' | 'escalated' | 'refused' | 'other';

export class TokenAccount {
  readonly #budget: number;
  #spent = 0;
  #usage: LlmUsage = {
    calls: 0,
    inputTokens: 0,
    outputTokens: 0,
    cacheReadTokens: 0,
    cacheWriteTokens: 0,
    costUsd: 0,
    escalations: 0,
    refusals: 0,
  };

  constructor(budget: number) {
    this.#budget = budget;
  }

  get remaining(): number {
    return Math.max(0, this.#budget - this.#spent);
  }

  canAfford(tokens: number): boolean {
    return tokens <= this.remaining;
  }

  /** Records one reply: its tokens, its cost at the model that answered, and how it ended. */
  record(model: Model, use: TokenUse, end: CallEnd): void {
    const u = this.#usage;
    this.#spent += use.inputTokens + use.outputTokens + use.cacheReadTokens + use.cacheWriteTokens;
    this.#usage = {
      calls: u.calls + 1,
      inputTokens: u.inputTokens + use.inputTokens,
      outputTokens: u.outputTokens + use.outputTokens,
      cacheReadTokens: u.cacheReadTokens + use.cacheReadTokens,
      cacheWriteTokens: u.cacheWriteTokens + use.cacheWriteTokens,
      costUsd: u.costUsd + costOf(model, use),
      escalations: u.escalations + (end === 'escalated' ? 1 : 0),
      refusals: u.refusals + (end === 'refused' ? 1 : 0),
    };
  }

  /** The agent's usage for its result, or undefined when it never called Claude. */
  usage(): LlmUsage | undefined {
    return this.#usage.calls > 0 ? { ...this.#usage } : undefined;
  }
}
