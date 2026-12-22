/**
 * Asks Claude for one structured answer on behalf of one agent (ADR-0014, ADR-0028).
 *
 * The attempt policy, in order:
 * - the budget must hold the estimated input plus the whole output limit, or the call is not sent;
 * - a refusal ends the request: the caller keeps the deterministic finding;
 * - a reply cut at the output limit is retried once with a limit 30% higher;
 * - an answer that is not valid JSON for the schema is retried once on the same model,
 *   then, after the second failure, once more on the role's escalation model if it has one.
 * The caller never throws: every way a request can end is an outcome, so a Claude problem
 * never fails a run.
 */
import { z } from 'zod';
import type { CallEnd, TokenAccount } from './account.ts';
import { isModel, type Model, type TokenUse } from './pricing.ts';
import { effortFor, type ClaudeRole, type Effort } from './roles.ts';
import type { BetaMessageParam } from '@anthropic-ai/sdk/resources/beta/messages/messages';
import { outputFormat } from './output-format.ts';
import { assistantTurn, runTools, toolParams, type ClaudeTool } from './tools.ts';
import type { ClaudeReply, MessageParams, SendMessage } from './transport.ts';

/** The beta that lets an Opus or a Sonnet hand a refused request to another model. */
export const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
/** Haiku 5.5 has no server-side fallback. */
const HAS_FALLBACK: ReadonlySet<Model> = new Set(['claude-opus-5-6', 'claude-opus-5-5', 'claude-sonnet-5-5']);
export const TRUNCATION_GROWTH = 1.3;
export const SCHEMA_FAILURES_BEFORE_ESCALATION = 2;
/** A conservative estimate: English prose and JSON run near four characters per token. */
export const CHARS_PER_TOKEN = 3;
/** The most tokens one image can cost: larger ones are scaled down by the API. */
export const MAX_IMAGE_TOKENS = 4_784;

/** An image of the page, only for a review the user asked for (ADR-0043). */
export interface ClaudeImage {
  /** What it shows, told to Claude before it. */
  label: string;
  mediaType: 'image/webp' | 'image/png';
  data: Buffer;
}

export interface ClaudeRequest<T> {
  /** The lead's task (plan, consolidation, directive), which picks the effort. */
  task?: string;
  /** The stable prefix: shared instructions, agent definition, skill metadata. Cached. */
  system: readonly string[];
  /** The per-run part: evidence and the question. */
  prompt: string;
  /** Shown before the prompt, each after its label. */
  images?: readonly ClaudeImage[];
  schema: z.ZodType<T>;
  /** Start on the escalation model, for a task the lead reruns after a help request. */
  escalate?: boolean;
  /** Stops the request when the run stops. */
  signal?: AbortSignal;
  /** Tools Claude may call before it answers (ADR-0031); each round trip is one more call. */
  tools?: readonly ClaudeTool[];
}

/** Rounds of tool calls in one attempt; the next call must answer. */
export const MAX_TOOL_ROUNDS = 2;

export type ClaudeOutcome<T> =
  | { kind: 'answered'; value: T; model: string; escalated: boolean }
  | { kind: 'refused'; category: string | null }
  | { kind: 'budget' }
  | { kind: 'truncated' }
  | { kind: 'invalid'; reason: string }
  | { kind: 'error'; reason: string };

interface Attempt {
  model: Model;
  effort: Effort;
  maxTokens: number;
  escalated: boolean;
  schemaFailures: number;
  truncations: number;
}

export class ClaudeCaller {
  readonly #send: SendMessage;
  readonly #role: ClaudeRole;
  readonly #account: TokenAccount;

  constructor(send: SendMessage, role: ClaudeRole, account: TokenAccount) {
    this.#send = send;
    this.#role = role;
    this.#account = account;
  }

  async ask<T>(request: ClaudeRequest<T>): Promise<ClaudeOutcome<T>> {
    let attempt = this.#first(request);
    for (;;) {
      const next = await this.#converse(request, attempt);
      if ('kind' in next) return next;
      attempt = next;
    }
  }

  /** One attempt: the question, then at most MAX_TOOL_ROUNDS rounds of tool calls before the answer. */
  async #converse<T>(request: ClaudeRequest<T>, attempt: Attempt): Promise<ClaudeOutcome<T> | Attempt> {
    const turns = [question(request)];
    for (let round = 0; ; round++) {
      if (request.signal?.aborted) return { kind: 'error', reason: 'the run stopped' };
      if (!this.#account.canAfford(estimateInput(request, turns) + attempt.maxTokens))
        return { kind: 'budget' };
      const lastRound = round >= MAX_TOOL_ROUNDS;
      const reply = await this.#sendOnce(request, paramsFor(request, attempt, turns, lastRound));
      if ('kind' in reply) return reply;
      if (reply.stop_reason !== 'tool_use' || !request.tools || lastRound)
        return this.#judge(reply, request.schema, attempt);
      this.#account.record(
        this.#answered(reply, attempt),
        usageOf(reply),
        attempt.escalated ? 'escalated' : 'other',
      );
      turns.push(
        { role: 'assistant', content: assistantTurn(reply.content) },
        { role: 'user', content: await runTools(request.tools, reply.content) },
      );
    }
  }

  #answered(reply: ClaudeReply, attempt: Attempt): Model {
    return isModel(reply.model) ? reply.model : attempt.model;
  }

  #first(request: ClaudeRequest<unknown>): Attempt {
    const { escalation } = this.#role;
    const escalate = request.escalate === true && escalation !== undefined;
    return {
      model: escalate ? escalation.model : this.#role.model,
      effort: escalate ? escalation.effort : effortFor(this.#role, request.task),
      maxTokens: this.#role.maxOutputTokens,
      escalated: escalate,
      schemaFailures: 0,
      truncations: 0,
    };
  }

  async #sendOnce(
    request: ClaudeRequest<unknown>,
    params: MessageParams,
  ): Promise<ClaudeReply | ClaudeOutcome<never>> {
    try {
      const options = request.signal ? { signal: request.signal } : undefined;
      return await this.#send(params, options);
    } catch (e) {
      return { kind: 'error', reason: e instanceof Error ? e.message : String(e) };
    }
  }

  /** Records the reply and decides: an outcome, or the next attempt. */
  #judge<T>(reply: ClaudeReply, schema: z.ZodType<T>, attempt: Attempt): ClaudeOutcome<T> | Attempt {
    const answered = this.#answered(reply, attempt);
    const record = (end: CallEnd) => {
      this.#account.record(answered, usageOf(reply), end);
    };
    if (reply.stop_reason === 'refusal') {
      record('refused');
      return { kind: 'refused', category: reply.stop_details?.category ?? null };
    }
    record(attempt.escalated ? 'escalated' : 'other');
    if (reply.stop_reason === 'max_tokens') {
      if (attempt.truncations > 0) return { kind: 'truncated' };
      return { ...attempt, truncations: 1, maxTokens: Math.ceil(attempt.maxTokens * TRUNCATION_GROWTH) };
    }
    // Opus 5.6 says so when its answer left the schema: that text is not to be used.
    if (reply.stop_reason === 'schema_enforcement_failed')
      return this.#afterSchemaFailure(attempt, 'the answer left the schema');
    const parsed = parseAnswer(reply, schema);
    if (parsed.ok)
      return { kind: 'answered', value: parsed.value, model: answered, escalated: attempt.escalated };
    return this.#afterSchemaFailure(attempt, parsed.reason);
  }

  #afterSchemaFailure(attempt: Attempt, reason: string): ClaudeOutcome<never> | Attempt {
    const failures = attempt.schemaFailures + 1;
    if (failures < SCHEMA_FAILURES_BEFORE_ESCALATION) return { ...attempt, schemaFailures: failures };
    const { escalation } = this.#role;
    if (attempt.escalated || !escalation) return { kind: 'invalid', reason };
    return { ...attempt, ...escalation, escalated: true, schemaFailures: 0, truncations: 0 };
  }
}

/** The first turn: the images, each after its label, then the question. */
function question({ prompt, images = [] }: ClaudeRequest<unknown>): BetaMessageParam {
  if (images.length === 0) return { role: 'user', content: prompt };
  return {
    role: 'user',
    content: [
      ...images.flatMap(({ label, mediaType, data }, i) => [
        { type: 'text' as const, text: `Image ${String(i + 1)}: ${label}` },
        {
          type: 'image' as const,
          source: { type: 'base64' as const, media_type: mediaType, data: data.toString('base64') },
        },
      ]),
      { type: 'text', text: prompt },
    ],
  };
}

/** The request: adaptive thinking, explicit effort, a JSON schema, and the stable prefix cached. */
export function paramsFor(
  request: ClaudeRequest<unknown>,
  attempt: Attempt,
  turns: BetaMessageParam[] = [question(request)],
  lastRound = false,
): MessageParams {
  const last = request.system.length - 1;
  return {
    model: attempt.model,
    max_tokens: attempt.maxTokens,
    thinking: { type: 'adaptive' },
    output_config: {
      effort: attempt.effort,
      format: outputFormat(request.schema),
    },
    system: request.system.map((text, i) => ({
      type: 'text' as const,
      text,
      ...(i === last ? { cache_control: { type: 'ephemeral' as const } } : {}),
    })),
    messages: turns,
    ...(request.tools?.length
      ? { tools: toolParams(request.tools), ...(lastRound ? { tool_choice: { type: 'none' as const } } : {}) }
      : {}),
    ...(HAS_FALLBACK.has(attempt.model) ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {}),
  };
}

export { outputFormat } from './output-format.ts';

export const estimateInput = (
  request: ClaudeRequest<unknown>,
  turns: readonly BetaMessageParam[] = [],
): number =>
  Math.ceil(
    ([...request.system, request.prompt].join('').length +
      JSON.stringify(turns.slice(1)).length -
      2 +
      // The tool definitions are sent with every round, and count as input.
      (request.tools?.length ? JSON.stringify(toolParams(request.tools)).length : 0)) /
      CHARS_PER_TOKEN,
  ) +
  (request.images?.length ?? 0) * MAX_IMAGE_TOKENS;

const usageOf = ({ usage }: ClaudeReply): TokenUse => ({
  inputTokens: usage.input_tokens,
  outputTokens: usage.output_tokens,
  cacheReadTokens: usage.cache_read_input_tokens ?? 0,
  cacheWriteTokens: usage.cache_creation_input_tokens ?? 0,
});

type Parsed<T> = { ok: true; value: T } | { ok: false; reason: string };

/** The reply's text as JSON validated by the schema. */
export function parseAnswer<T>(reply: ClaudeReply, schema: z.ZodType<T>): Parsed<T> {
  const text = reply.content
    .filter((block) => block.type === 'text')
    .map((block) => block.text ?? '')
    .join('');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    return { ok: false, reason: 'the answer is not JSON' };
  }
  const result = schema.safeParse(json);
  return result.success
    ? { ok: true, value: result.data }
    : { ok: false, reason: `the answer does not match the schema: ${z.prettifyError(result.error)}` };
}
