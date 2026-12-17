/**
 * The explanation evaluation (ADR-0032): the specialists' explanations on one
 * model against another, on the same findings for every variant
 * (testing/eval-cases.ts collects them from the fixture site's defect pages). It also
 * measures what the budgets assume: characters per input token (the caller
 * estimates three), cache reads, and the cost of each call.
 *
 * Grading is by code, not by another model: four criteria a reader can check,
 * so the result is reproducible and costs nothing more than the calls.
 */
import { createExplainer } from '../claude/explain.ts';
import { costOf, isModel, type Model } from '../claude/pricing.ts';
import { AGENTS_DIR, loadDefinitions, loadRoles, type ClaudeRole, type Effort } from '../claude/roles.ts';
import type { ClaudeReply, MessageParams, SendMessage } from '../claude/transport.ts';
import { Redactor } from '../safety/redaction.ts';
import type { Finding, SpecialistId } from '../schemas/contract.ts';

export interface Variant {
  label: string;
  model: Model;
  effort: Effort;
}

/** ADR-0014: the specialists' default against Opus at low effort. */
export const VARIANTS: readonly Variant[] = [
  { label: 'haiku-5.5-low', model: 'claude-haiku-5-5', effort: 'low' },
  { label: 'opus-5.5-low', model: 'claude-opus-5-5', effort: 'low' },
];

export interface EvalCase {
  agentId: SpecialistId;
  findings: Finding[];
}

export const CRITERIA = ['answered', 'grounded', 'no-new-numbers', 'actionable'] as const;
export type Criterion = (typeof CRITERIA)[number];

const words = (text: string): Set<string> => new Set(text.toLowerCase().match(/[\p{L}]{5,}/gu) ?? []);
const numbers = (text: string): string[] => text.match(/\d+(?:[.,]\d+)*/g) ?? [];

/** Which criteria one explained finding meets, judged against what the model was given. */
export function grade(original: Finding, explained: Finding): Record<Criterion, boolean> {
  const given = JSON.stringify(original);
  const written = `${explained.description} ${explained.recommendation}`;
  const anchors = words(`${original.title} ${original.evidence.map((e) => JSON.stringify(e)).join(' ')}`);
  return {
    answered: explained.explanation === 'claude',
    // It speaks about this finding: at least two of its distinctive words.
    grounded: [...words(written)].filter((w) => anchors.has(w)).length >= 2,
    // Every number it writes was in what it was given: no invented measurement.
    'no-new-numbers': numbers(written).every((n) => given.includes(n)),
    actionable: explained.recommendation.length >= 40 && explained.recommendation !== original.recommendation,
  };
}

export interface CallRecord {
  model: string;
  /** Characters of the system prompt, messages and tools sent. */
  chars: number;
  inputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
  outputTokens: number;
  costUsd: number;
  ms: number;
}

/** A transport that records every call it passes on. */
export function recording(send: SendMessage, calls: CallRecord[]): SendMessage {
  return async (params: MessageParams, options) => {
    const started = Date.now();
    const reply: ClaudeReply = await send(params, options);
    const use = {
      inputTokens: reply.usage.input_tokens,
      outputTokens: reply.usage.output_tokens,
      cacheReadTokens: reply.usage.cache_read_input_tokens ?? 0,
      cacheWriteTokens: reply.usage.cache_creation_input_tokens ?? 0,
    };
    calls.push({
      model: reply.model,
      chars: JSON.stringify([params.system, params.messages, params.tools ?? []]).length,
      ...use,
      costUsd: isModel(reply.model) ? costOf(reply.model, use) : 0,
      ms: Date.now() - started,
    });
    return reply;
  };
}

export interface VariantResult {
  variant: Variant;
  explained: number;
  passRate: Record<Criterion, number>;
  calls: CallRecord[];
}

/** Grades the findings the call was asked to explain; one left out for the call's size says "budget". */
function gradeAll(
  originals: readonly Finding[],
  explained: readonly Finding[],
): Record<Criterion, boolean>[] {
  const byId = new Map(originals.map((f) => [f.id, f]));
  return explained.flatMap((f) => {
    const original = byId.get(f.id);
    return original && f.explanation !== undefined && f.explanation !== 'budget' ? [grade(original, f)] : [];
  });
}

const withVariant = (roles: ReadonlyMap<string, ClaudeRole>, { model, effort }: Variant) =>
  new Map([...roles].map(([id, role]) => [id, { ...role, model, effort, effortByTask: {} }]));

/** Explains every case `repeat` times on one variant and grades each explanation. */
export async function runVariant(
  send: SendMessage,
  variant: Variant,
  { cases, repeat, signal }: { cases: readonly EvalCase[]; repeat: number; signal?: AbortSignal },
): Promise<VariantResult> {
  const calls: CallRecord[] = [];
  const grades: Record<Criterion, boolean>[] = [];
  for (let round = 0; round < repeat; round++) {
    // A new explainer per round: each agent's budget starts again, as in a run.
    const explain = createExplainer({
      send: recording(send, calls),
      roles: withVariant(loadRoles(AGENTS_DIR), variant),
      ...loadDefinitions(AGENTS_DIR),
      redactor: new Redactor(),
    });
    for (const { agentId, findings } of cases) {
      const result = await explain(agentId, findings, signal);
      grades.push(...gradeAll(findings, result.findings));
    }
  }
  const rate = (c: Criterion) =>
    grades.length === 0 ? 0 : grades.filter((g) => g[c]).length / grades.length;
  return {
    variant,
    explained: grades.length,
    passRate: Object.fromEntries(CRITERIA.map((c) => [c, rate(c)])) as Record<Criterion, number>,
    calls,
  };
}
