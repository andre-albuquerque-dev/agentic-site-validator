/**
 * Tools Claude may call during one request (ADR-0031). A tool only reads: it
 * answers from what the engine already holds, such as a skill's text, and
 * never acts on a page or the machine. Its input is validated by our own Zod
 * schema before it runs, and a bad call comes back to Claude as an error.
 */
import type {
  BetaContentBlockParam,
  BetaTool,
  BetaToolResultBlockParam,
} from '@anthropic-ai/sdk/resources/beta/messages/messages';
import type { z } from 'zod';
import { outputFormat } from './output-format.ts';
import type { ClaudeReply } from './transport.ts';

export interface ClaudeTool {
  name: string;
  description: string;
  input: z.ZodType;
  run: (input: unknown) => string | Promise<string>;
}

/** The tools as the API takes them, strict so their arguments follow the schema. */
export function toolParams(tools: readonly ClaudeTool[]): BetaTool[] {
  return tools.map((tool) => ({
    name: tool.name,
    description: tool.description,
    input_schema: { ...outputFormat(tool.input).schema, type: 'object' },
    strict: true,
  }));
}

type Block = ClaudeReply['content'][number];

/**
 * The reply's blocks as the next request's assistant turn. Thinking blocks go
 * back unchanged, as the API requires between tool calls; blocks the engine
 * never sends back are left out.
 */
const TURN: Readonly<Record<string, (b: Block) => BetaContentBlockParam>> = {
  text: (b) => ({ type: 'text', text: b.text ?? '' }),
  thinking: (b) => ({ type: 'thinking', thinking: b.thinking ?? '', signature: b.signature ?? '' }),
  redacted_thinking: (b) => ({ type: 'redacted_thinking', data: b.data ?? '' }),
  tool_use: (b) => ({ type: 'tool_use', id: b.id ?? '', name: b.name ?? '', input: b.input ?? {} }),
};

export function assistantTurn(blocks: readonly Block[]): BetaContentBlockParam[] {
  return blocks.flatMap((b) => {
    const convert = TURN[b.type];
    return convert ? [convert(b)] : [];
  });
}

/** Runs every tool call of a reply and returns the results, errors included. */
export async function runTools(
  tools: readonly ClaudeTool[],
  blocks: readonly Block[],
): Promise<BetaToolResultBlockParam[]> {
  const calls = blocks.filter((b) => b.type === 'tool_use');
  return Promise.all(
    calls.map(async (call): Promise<BetaToolResultBlockParam> => {
      const id = call.id ?? '';
      const tool = tools.find((t) => t.name === call.name);
      if (!tool)
        return {
          type: 'tool_result',
          tool_use_id: id,
          content: `no tool named ${String(call.name)}`,
          is_error: true,
        };
      const input = tool.input.safeParse(call.input);
      if (!input.success)
        return {
          type: 'tool_result',
          tool_use_id: id,
          content: 'the input does not match the schema',
          is_error: true,
        };
      try {
        return { type: 'tool_result', tool_use_id: id, content: await tool.run(input.data) };
      } catch (e) {
        return {
          type: 'tool_result',
          tool_use_id: id,
          content: e instanceof Error ? e.message : String(e),
          is_error: true,
        };
      }
    }),
  );
}
