/**
 * The one place the engine talks to the Claude API. Everything else depends on
 * `SendMessage`, so tests run without credentials or network.
 */
import type Anthropic from '@anthropic-ai/sdk';
import type { MessageCreateParamsNonStreaming } from '@anthropic-ai/sdk/resources/beta/messages/messages';

export type MessageParams = MessageCreateParamsNonStreaming;

/** The part of a reply the engine reads. The SDK's BetaMessage satisfies it. */
export interface ClaudeReply {
  model: string;
  stop_reason: string | null;
  stop_details?: { category: string | null } | null;
  content: readonly {
    type: string;
    text?: string | null;
    /** Thinking blocks, which go back unchanged between tool calls. */
    thinking?: string | null;
    signature?: string | null;
    data?: string | null;
    /** Tool calls. */
    id?: string | null;
    name?: string | null;
    input?: unknown;
  }[];
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens?: number | null;
    cache_creation_input_tokens?: number | null;
  };
}

export type SendMessage = (params: MessageParams, options?: { signal?: AbortSignal }) => Promise<ClaudeReply>;

/** Sends through the official SDK. Its own retries handle rate limits and server errors. */
export const anthropicSend =
  (client: Anthropic): SendMessage =>
  (params, options) =>
    client.beta.messages.create(params, options);
