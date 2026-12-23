/**
 * Claude prices per million tokens (ADR-0014), for the cost each agent reports.
 * Cache writes use the five-minute cache, billed at 1.25 times the input price.
 * The table is a copy: when Anthropic changes a price, change it here and in ADR-0014.
 */
export const MODELS = [
  'claude-opus-5-6',
  'claude-opus-5-5',
  'claude-sonnet-5-5',
  'claude-haiku-5-5',
] as const;
export type Model = (typeof MODELS)[number];

interface Price {
  input: number;
  output: number;
  cacheRead: number;
}

/** US dollars per million tokens. Haiku 5.5's cache read is 10% of its input price. */
export const PRICES: Readonly<Record<Model, Price>> = {
  'claude-opus-5-6': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-opus-5-5': { input: 4, output: 20, cacheRead: 0.2 },
  'claude-sonnet-5-5': { input: 2, output: 10, cacheRead: 0.1 },
  'claude-haiku-5-5': { input: 0.1, output: 0.5, cacheRead: 0.01 },
};

const CACHE_WRITE_FACTOR = 1.25;

export interface TokenUse {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export const isModel = (model: string): model is Model => (MODELS as readonly string[]).includes(model);

/** What one reply cost, in US dollars. */
export function costOf(model: Model, use: TokenUse): number {
  const price = PRICES[model];
  const dollars =
    use.inputTokens * price.input +
    use.outputTokens * price.output +
    use.cacheReadTokens * price.cacheRead +
    use.cacheWriteTokens * price.input * CACHE_WRITE_FACTOR;
  return dollars / 1_000_000;
}
