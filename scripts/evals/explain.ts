/**
 * Runs the explanation evaluation (ADR-0032). It calls the Claude API and
 * spends money, so it never runs in `npm run check`:
 *
 *   npm run eval:explain -- --dry-run      projected cost, no call
 *   npm run eval:explain -- --repeat 3     the evaluation; writes evals/results/
 *
 * Credentials come from the environment as the SDK reads them
 * (ANTHROPIC_API_KEY, or a profile from `ant auth login`).
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import Anthropic from '@anthropic-ai/sdk';
import {
  anthropicSend,
  type ClaudeReply,
  type MessageParams,
} from '../../packages/engine/src/claude/transport.ts';
import { runVariant, VARIANTS } from '../../packages/engine/src/evals/explain-eval.ts';
import { collectCases } from '../../packages/engine/src/testing/eval-cases.ts';
import {
  decide,
  summarizeVariant,
  toMarkdown,
  type EvalSummary,
} from '../../packages/engine/src/evals/summary.ts';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');

/** Answers like the API without calling it, billing the largest the call could cost. */
function dryRun(params: MessageParams): Promise<ClaudeReply> {
  const prompt = JSON.stringify(params.messages);
  const ids = [...prompt.matchAll(/\\"id\\": ?\\"([^"\\]+)\\"/g)].map((m) => m[1]);
  const text = JSON.stringify({
    explanations: ids.map((id) => ({
      id,
      description: 'Dry run: no model was called for this explanation.',
      recommendation: 'Dry run: run the evaluation with credentials to grade a real recommendation.',
    })),
  });
  const chars = JSON.stringify([params.system, params.messages]).length;
  return Promise.resolve({
    model: params.model,
    stop_reason: 'end_turn',
    content: [{ type: 'text', text }],
    usage: { input_tokens: Math.ceil(chars / 3), output_tokens: params.max_tokens },
  });
}

async function main(): Promise<void> {
  const { values } = parseArgs({
    options: { 'dry-run': { type: 'boolean', default: false }, repeat: { type: 'string', default: '3' } },
  });
  const repeat = Number(values.repeat);
  if (!Number.isInteger(repeat) || repeat < 1 || repeat > 10) throw new Error('--repeat must be 1 to 10');
  const dry = values['dry-run'];
  const send = dry ? dryRun : anthropicSend(new Anthropic());
  const cases = await collectCases();
  console.log(`cases: ${cases.map((c) => `${c.agentId} ${String(c.findings.length)}`).join(', ')}`);
  const results = [];
  for (const variant of VARIANTS)
    results.push(summarizeVariant(await runVariant(send, variant, { cases, repeat })));
  const summary: EvalSummary = {
    date: new Date().toISOString().slice(0, 10),
    dryRun: dry,
    variants: results,
    decision: dry ? 'none: a dry run grades no real explanation' : decide(results),
  };
  const markdown = toMarkdown(summary);
  console.log(markdown);
  if (dry) return;
  const dir = join(root, 'evals', 'results');
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, `explain-${summary.date}.json`), `${JSON.stringify(summary, null, 2)}\n`);
  writeFileSync(join(dir, `explain-${summary.date}.md`), markdown);
}

await main();
