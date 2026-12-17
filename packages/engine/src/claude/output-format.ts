/**
 * The JSON schema the API accepts. Structured outputs and strict tools reject
 * string lengths, numeric bounds and array sizes, so the SDK's transform moves
 * them into descriptions; our own Zod validation still enforces them.
 */
import { betaZodOutputFormat } from '@anthropic-ai/sdk/helpers/beta/zod';
import type { z } from 'zod';

export function outputFormat(schema: z.ZodType): { type: 'json_schema'; schema: Record<string, unknown> } {
  const { type, schema: json } = betaZodOutputFormat(schema);
  return { type, schema: json };
}
