/**
 * The explanation evaluation's summary and its decision, fixed before any run
 * (ADR-0032): the specialists move from Haiku to Opus at low effort only when
 * Opus passes some criterion at least ten points more often, with at least ten
 * explanations graded on each model. Anything less keeps the cheaper default.
 */
import { CRITERIA, type CallRecord, type Criterion, type VariantResult } from './explain-eval.ts';

export const MIN_EXPLAINED = 10;
export const MARGIN = 0.1;

export interface VariantSummary {
  label: string;
  model: string;
  explained: number;
  passRate: Record<Criterion, number>;
  calls: number;
  costUsd: number;
  meanMs: number;
  /** Characters sent per input token billed or cached: the caller assumes 3. */
  charsPerToken: number;
  /** Share of input tokens read from the cache. */
  cacheReadShare: number;
}

export interface EvalSummary {
  date: string;
  dryRun: boolean;
  variants: VariantSummary[];
  decision: string;
}

const sum = (calls: readonly CallRecord[], pick: (c: CallRecord) => number) =>
  calls.reduce((total, c) => total + pick(c), 0);

export function summarizeVariant({ variant, explained, passRate, calls }: VariantResult): VariantSummary {
  const input = sum(calls, (c) => c.inputTokens + c.cacheReadTokens + c.cacheWriteTokens);
  return {
    label: variant.label,
    model: variant.model,
    explained,
    passRate,
    calls: calls.length,
    costUsd: sum(calls, (c) => c.costUsd),
    meanMs: calls.length === 0 ? 0 : Math.round(sum(calls, (c) => c.ms) / calls.length),
    charsPerToken: input === 0 ? 0 : sum(calls, (c) => c.chars) / input,
    cacheReadShare: input === 0 ? 0 : sum(calls, (c) => c.cacheReadTokens) / input,
  };
}

/** The rule above, applied to the default (first) and the challenger (second). */
export function decide([base, challenger]: readonly VariantSummary[]): string {
  if (!base || !challenger) return 'no decision: two variants are needed';
  if (base.explained < MIN_EXPLAINED || challenger.explained < MIN_EXPLAINED)
    return `no decision: fewer than ${String(MIN_EXPLAINED)} explanations graded on a variant`;
  // In whole points per thousand, so 0.9 - 0.8 counts as ten points despite floating point.
  const points = (rate: number) => Math.round(rate * 1000);
  const better = CRITERIA.filter(
    (c) => points(challenger.passRate[c]) - points(base.passRate[c]) >= points(MARGIN),
  );
  return better.length > 0
    ? `move the specialists to ${challenger.label}: it is better on ${better.join(', ')}`
    : `keep ${base.label}: ${challenger.label} is not ${String(MARGIN * 100)} points better on any criterion`;
}

const percent = (rate: number) => `${(rate * 100).toFixed(0)}%`;

export function toMarkdown(summary: EvalSummary): string {
  const header = `| Variant | Graded | ${CRITERIA.join(' | ')} | Calls | Cost (USD) | Mean ms | Chars/token | Cache read |`;
  const rows = summary.variants.map(
    (v) =>
      `| ${v.label} | ${String(v.explained)} | ${CRITERIA.map((c) => percent(v.passRate[c])).join(' | ')} | ${String(v.calls)} | ${v.costUsd.toFixed(4)} | ${String(v.meanMs)} | ${v.charsPerToken.toFixed(2)} | ${percent(v.cacheReadShare)} |`,
  );
  return [
    `# Explanation evaluation, ${summary.date}${summary.dryRun ? ' (dry run: projected upper bounds, no model called)' : ''}`,
    '',
    header,
    `|${' --- |'.repeat(CRITERIA.length + 7)}`,
    ...rows,
    '',
    `**Decision (ADR-0032):** ${summary.decision}`,
    '',
  ].join('\n');
}
