import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { TokenAccount } from './account.ts';
import {
  ClaudeCaller,
  estimateInput,
  FALLBACK_BETA,
  outputFormat,
  type ClaudeRequest,
  MAX_IMAGE_TOKENS,
  MAX_TOOL_ROUNDS,
} from './caller.ts';
import { toolParams, type ClaudeTool } from './tools.ts';
import type { ClaudeRole } from './roles.ts';
import type { ClaudeReply, MessageParams, SendMessage } from './transport.ts';

const role: ClaudeRole = {
  agentId: 'dom',
  model: 'claude-haiku-5-5',
  effort: 'low',
  effortByTask: {},
  maxOutputTokens: 1000,
  tokenBudget: 20_000,
  escalation: { model: 'claude-sonnet-5-5', effort: 'medium' },
};

const Answer = z.strictObject({ explanation: z.string() });
const request: ClaudeRequest<z.infer<typeof Answer>> = {
  system: ['shared instructions', 'agent definition'],
  prompt: 'explain the finding',
  schema: Answer,
};

function reply(text: string, extra: Partial<ClaudeReply> = {}): ClaudeReply {
  return {
    model: 'claude-haiku-5-5',
    stop_reason: 'end_turn',
    content: [{ type: 'thinking' }, { type: 'text', text }],
    usage: {
      input_tokens: 100,
      output_tokens: 50,
      cache_read_input_tokens: 400,
      cache_creation_input_tokens: 0,
    },
    ...extra,
  };
}

const ok = reply('{"explanation":"the button has no name"}');

function setup(replies: (ClaudeReply | Error)[], budget = role.tokenBudget, r: ClaudeRole = role) {
  const send = vi.fn<SendMessage>();
  for (const next of replies) {
    if (next instanceof Error) send.mockRejectedValueOnce(next);
    else send.mockResolvedValueOnce(next);
  }
  const account = new TokenAccount(budget);
  return { send, account, caller: new ClaudeCaller(send, r, account) };
}

const sent = (send: ReturnType<typeof vi.fn<SendMessage>>, n: number): MessageParams => {
  const call = send.mock.calls[n];
  if (!call) throw new Error(`no call ${String(n)}`);
  return call[0];
};

describe('ClaudeCaller', () => {
  it('puts each image before the question, after its label, and counts its tokens', async () => {
    const { send, caller } = setup([ok]);
    const image = { label: 'the first screen', mediaType: 'image/webp' as const, data: Buffer.from('px') };
    await caller.ask({ ...request, images: [image] });
    expect(sent(send, 0).messages[0]?.content).toEqual([
      { type: 'text', text: 'Image 1: the first screen' },
      { type: 'image', source: { type: 'base64', media_type: 'image/webp', data: 'cHg=' } },
      { type: 'text', text: request.prompt },
    ]);
    expect(estimateInput({ ...request, images: [image] })).toBe(estimateInput(request) + MAX_IMAGE_TOKENS);
  });

  it('never uses an answer the API says left the schema, even one that parses', async () => {
    const { send, caller } = setup([{ ...ok, stop_reason: 'schema_enforcement_failed' }, ok]);
    expect(await caller.ask(request)).toMatchObject({ kind: 'answered', escalated: false });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('sends adaptive thinking, the explicit effort, the schema and a cached prefix', async () => {
    const { send, caller } = setup([ok]);
    expect(await caller.ask(request)).toEqual({
      kind: 'answered',
      value: { explanation: 'the button has no name' },
      model: 'claude-haiku-5-5',
      escalated: false,
    });
    const params = sent(send, 0);
    expect(params).toMatchObject({
      model: 'claude-haiku-5-5',
      max_tokens: 1000,
      thinking: { type: 'adaptive' },
      output_config: { effort: 'low', format: { type: 'json_schema' } },
      messages: [{ role: 'user', content: 'explain the finding' }],
    });
    expect(params.system).toEqual([
      { type: 'text', text: 'shared instructions' },
      { type: 'text', text: 'agent definition', cache_control: { type: 'ephemeral' } },
    ]);
    // Haiku 5.5 has no server-side fallback.
    expect(params).not.toHaveProperty('fallbacks');
  });

  it('opts Opus and Sonnet into server-side refusal fallbacks', async () => {
    const lead: ClaudeRole = {
      ...role,
      model: 'claude-opus-5-5',
      effort: 'high',
      effortByTask: { directive: 'low' },
    };
    const { send, caller } = setup([{ ...ok, model: 'claude-opus-5-5' }], 50_000, lead);
    await caller.ask({ ...request, task: 'directive' });
    expect(sent(send, 0)).toMatchObject({
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
      output_config: { effort: 'low' },
    });
  });

  it('counts every token and the cost of the model that answered', async () => {
    const { caller, account } = setup([ok]);
    await caller.ask(request);
    expect(account.usage()).toEqual({
      calls: 1,
      inputTokens: 100,
      outputTokens: 50,
      cacheReadTokens: 400,
      cacheWriteTokens: 0,
      costUsd: (100 * 0.1 + 50 * 0.5 + 400 * 0.01) / 1_000_000,
      escalations: 0,
      refusals: 0,
    });
    expect(account.remaining).toBe(20_000 - 550);
  });

  it('stops on a refusal and keeps its category', async () => {
    const refusal = reply('', { stop_reason: 'refusal', stop_details: { category: 'cyber' } });
    const { send, caller, account } = setup([refusal]);
    expect(await caller.ask(request)).toEqual({ kind: 'refused', category: 'cyber' });
    expect(send).toHaveBeenCalledTimes(1);
    expect(account.usage()?.refusals).toBe(1);
  });

  it('retries a truncated reply once with 30% more output, then gives up', async () => {
    const cut = reply('{"expl', { stop_reason: 'max_tokens' });
    const first = setup([cut, ok]);
    expect((await first.caller.ask(request)).kind).toBe('answered');
    expect(sent(first.send, 1).max_tokens).toBe(1300);

    const second = setup([cut, cut]);
    expect(await second.caller.ask(request)).toEqual({ kind: 'truncated' });
    expect(second.send).toHaveBeenCalledTimes(2);
  });

  it('retries an invalid answer, then escalates after the second failure', async () => {
    const { send, caller, account } = setup([
      reply('not json'),
      reply('{"other":1}'),
      { ...ok, model: 'claude-sonnet-5-5' },
    ]);
    expect(await caller.ask(request)).toEqual({
      kind: 'answered',
      value: { explanation: 'the button has no name' },
      model: 'claude-sonnet-5-5',
      escalated: true,
    });
    expect(sent(send, 1)).toMatchObject({ model: 'claude-haiku-5-5' });
    expect(sent(send, 2)).toMatchObject({
      model: 'claude-sonnet-5-5',
      output_config: { effort: 'medium' },
      fallbacks: 'default',
    });
    expect(account.usage()).toMatchObject({ calls: 3, escalations: 1 });
  });

  it('reports an invalid answer after the escalation model also fails twice', async () => {
    const bad = reply('{"other":1}');
    const { send, caller } = setup([bad, bad, bad, bad]);
    const outcome = await caller.ask(request);
    expect(outcome).toMatchObject({ kind: 'invalid' });
    expect(outcome.kind === 'invalid' && outcome.reason).toMatch(/does not match the schema/);
    expect(send).toHaveBeenCalledTimes(4);
  });

  it('reports an invalid answer without escalating when the role has no escalation', async () => {
    const judge: ClaudeRole = { ...role, model: 'claude-sonnet-5-5' };
    delete judge.escalation;
    const { send, caller } = setup([reply('x'), reply('x')], 20_000, judge);
    expect(await caller.ask(request)).toEqual({ kind: 'invalid', reason: 'the answer is not JSON' });
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('starts on the escalation model when the lead reruns a task', async () => {
    const { send, caller } = setup([ok]);
    await caller.ask({ ...request, escalate: true });
    expect(sent(send, 0)).toMatchObject({ model: 'claude-sonnet-5-5', output_config: { effort: 'medium' } });
  });

  it('does not send a call the budget cannot hold', async () => {
    const needed = estimateInput(request) + role.maxOutputTokens;
    const { send, caller } = setup([ok], needed - 1);
    expect(await caller.ask(request)).toEqual({ kind: 'budget' });
    expect(send).not.toHaveBeenCalled();
    expect(await setup([ok], needed).caller.ask(request)).toMatchObject({ kind: 'answered' });
  });

  it('stops retrying when the budget runs out between attempts', async () => {
    const needed = estimateInput(request) + role.maxOutputTokens;
    const { send, caller } = setup([reply('x'), ok], needed + 100);
    expect(await caller.ask(request)).toEqual({ kind: 'budget' });
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('turns a transport error into an outcome instead of throwing', async () => {
    const { caller } = setup([new Error('overloaded')]);
    expect(await caller.ask(request)).toEqual({ kind: 'error', reason: 'overloaded' });
  });
});

describe('outputFormat', () => {
  it('drops the constraints structured outputs reject, which our own validation keeps', () => {
    const schema = z.strictObject({
      items: z.array(z.strictObject({ text: z.string().min(1).max(600) })).max(8),
    });
    const json = JSON.stringify(outputFormat(schema).schema);
    // The SDK moves them into the description, where the model still reads them.
    expect(json).not.toMatch(/"(?:maxLength|minLength|maxItems|minItems)":/);
    expect(json).toContain('maxLength: 600');
    expect(json).toContain('"additionalProperties":false');
    expect(schema.safeParse({ items: [{ text: 'x'.repeat(601) }] }).success).toBe(false);
  });
});

describe('tool calls (ADR-0031)', () => {
  const echo: ClaudeTool = {
    name: 'load_skill',
    description: 'Loads a skill.',
    input: z.strictObject({ name: z.string() }),
    run: (input) => `body of ${(input as { name: string }).name}`,
  };
  it('counts the tool definitions, sent with every round, as input', () => {
    const withTools = { ...request, tools: [echo] };
    const definitions = JSON.stringify(toolParams([echo])).length;
    expect(estimateInput(withTools) - estimateInput(request)).toBeGreaterThanOrEqual(
      Math.floor(definitions / 3),
    );
  });

  const toolUse = (id: string, input: unknown, name = 'load_skill'): ClaudeReply => ({
    model: 'claude-haiku-5-5',
    stop_reason: 'tool_use',
    content: [
      { type: 'thinking', thinking: 'I need the skill.', signature: 'sig-1' },
      { type: 'tool_use', id, name, input },
    ],
    usage: { input_tokens: 100, output_tokens: 20 },
  });
  const withTools = { ...request, tools: [echo] };

  it('runs the tool, sends thinking back unchanged with the result, then takes the answer', async () => {
    const { send, caller, account } = setup([toolUse('t1', { name: 'seo' }), ok]);
    expect(await caller.ask(withTools)).toMatchObject({ kind: 'answered' });
    expect(sent(send, 0)).toMatchObject({
      tools: [
        { name: 'load_skill', strict: true, input_schema: { type: 'object', additionalProperties: false } },
      ],
    });
    expect(sent(send, 0)).not.toHaveProperty('tool_choice');
    expect(sent(send, 1).messages).toEqual([
      { role: 'user', content: 'explain the finding' },
      {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'I need the skill.', signature: 'sig-1' },
          { type: 'tool_use', id: 't1', name: 'load_skill', input: { name: 'seo' } },
        ],
      },
      { role: 'user', content: [{ type: 'tool_result', tool_use_id: 't1', content: 'body of seo' }] },
    ]);
    expect(account.usage()?.calls).toBe(2);
  });

  it('answers errors to bad calls, and makes the last round answer without tools', async () => {
    const { send, caller } = setup([toolUse('t1', { other: 1 }), toolUse('t2', {}, 'rm_rf'), ok]);
    await caller.ask(withTools);
    expect(sent(send, 1).messages[2]).toEqual({
      role: 'user',
      content: [
        {
          type: 'tool_result',
          tool_use_id: 't1',
          content: 'the input does not match the schema',
          is_error: true,
        },
      ],
    });
    expect(sent(send, 2).messages[4]).toEqual({
      role: 'user',
      content: [{ type: 'tool_result', tool_use_id: 't2', content: 'no tool named rm_rf', is_error: true }],
    });
    expect(sent(send, 2)).toMatchObject({ tool_choice: { type: 'none' } });
    expect(send).toHaveBeenCalledTimes(MAX_TOOL_ROUNDS + 1);
  });

  it('turns a tool that throws into an error result, never a crash', async () => {
    const failing: ClaudeTool = { ...echo, run: () => Promise.reject(new Error('no such skill')) };
    const { send, caller } = setup([toolUse('t1', { name: 'x' }), ok]);
    expect((await caller.ask({ ...request, tools: [failing] })).kind).toBe('answered');
    expect(sent(send, 1).messages[2]).toMatchObject({
      content: [{ content: 'no such skill', is_error: true }],
    });
  });

  it('counts the tool results against the budget before the next call', async () => {
    const big: ClaudeTool = { ...echo, run: () => 'x'.repeat(60_000) };
    const { send, caller } = setup([toolUse('t1', { name: 'seo' }), ok]);
    expect(await caller.ask({ ...request, tools: [big] })).toEqual({ kind: 'budget' });
    expect(send).toHaveBeenCalledTimes(1);
  });
});
