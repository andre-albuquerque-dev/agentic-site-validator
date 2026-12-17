import { describe, expect, it } from 'vitest';
import type { ClaudeReply, SendMessage } from '../claude/transport.ts';
import type { Finding } from '../schemas/contract.ts';
import { grade, recording, runVariant, VARIANTS, type CallRecord } from './explain-eval.ts';
import { decide, summarizeVariant, toMarkdown, type VariantSummary } from './summary.ts';

const finding: Finding = {
  id: 'dom.accessible-names#1',
  agentId: 'dom',
  checkId: 'dom.accessible-names',
  scenarioId: 'dom.core',
  severity: 'major',
  confidence: 'possible',
  title: 'Button without an accessible name: #cart-toggle',
  description: 'A button has no accessible name.',
  evidence: [{ kind: 'note', text: 'button#cart-toggle has 0 characters of text' }],
  recommendation: 'Give the button a name.',
  references: [],
  devices: ['desktop-24'],
};

const explained = (description: string, recommendation: string): Finding => ({
  ...finding,
  description,
  recommendation,
  explanation: 'claude',
});

describe('grade', () => {
  it('passes an explanation about this finding, with its numbers and a real recommendation', () => {
    expect(
      grade(
        finding,
        explained(
          'The cart toggle button has 0 characters of text, so a screen reader announces only "button".',
          'Add an aria-label such as "Open cart" to the cart toggle, or visible text inside the button.',
        ),
      ),
    ).toEqual({ answered: true, grounded: true, 'no-new-numbers': true, actionable: true });
  });

  it('fails an invented number, a generic text and a recommendation left as it was', () => {
    const result = grade(
      finding,
      explained('About 37% of visitors rely on assistive technology.', finding.recommendation),
    );
    expect(result).toEqual({ answered: true, grounded: false, 'no-new-numbers': false, actionable: false });
  });

  it('counts a finding the model did not explain as unanswered', () => {
    expect(grade(finding, { ...finding, explanation: 'failed' }).answered).toBe(false);
  });
});

const reply = (text: string, model = 'claude-haiku-5-5'): ClaudeReply => ({
  model,
  stop_reason: 'end_turn',
  content: [{ type: 'text', text }],
  usage: { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 3000 },
});

describe('recording', () => {
  it('records the characters sent, the tokens, the cost and the time of each call', async () => {
    const calls: CallRecord[] = [];
    const send = recording(() => Promise.resolve(reply('{}')), calls);
    await send({ model: 'claude-haiku-5-5', max_tokens: 10, system: 'abc', messages: [] });
    expect(calls).toHaveLength(1);
    expect(calls[0]).toMatchObject({
      model: 'claude-haiku-5-5',
      inputTokens: 1000,
      cacheReadTokens: 3000,
      cacheWriteTokens: 0,
      outputTokens: 200,
    });
    expect(calls[0]?.chars).toBeGreaterThan(0);
    expect(calls[0]?.costUsd).toBeGreaterThan(0);
  });
});

describe('runVariant', () => {
  it('asks the variant model for every case, each round, and grades the answers', async () => {
    const models: string[] = [];
    const send: SendMessage = (params) => {
      models.push(params.model);
      const text = JSON.stringify({
        explanations: [
          {
            id: finding.id,
            description: 'The cart toggle button has 0 characters of text, so it is announced as "button".',
            recommendation: 'Add an aria-label such as "Open cart" to the cart toggle button.',
          },
        ],
      });
      return Promise.resolve(reply(text, params.model));
    };
    const opus = VARIANTS[1];
    if (!opus) throw new Error('no variant');
    const result = await runVariant(send, opus, {
      cases: [{ agentId: 'dom', findings: [finding] }],
      repeat: 2,
    });
    expect(models).toEqual(['claude-opus-5-5', 'claude-opus-5-5']);
    expect(result.explained).toBe(2);
    expect(result.passRate).toEqual({ answered: 1, grounded: 1, 'no-new-numbers': 1, actionable: 1 });
    expect(summarizeVariant(result)).toMatchObject({ label: 'opus-5.5-low', calls: 2, cacheReadShare: 0.75 });
  });
});

const summary = (label: string, rate: number, explained = 20): VariantSummary => ({
  label,
  model: 'm',
  explained,
  passRate: { answered: 1, grounded: rate, 'no-new-numbers': 1, actionable: 1 },
  calls: 4,
  costUsd: 0.01,
  meanMs: 900,
  charsPerToken: 3.4,
  cacheReadShare: 0.5,
});

describe('decide (ADR-0032)', () => {
  it('keeps the default unless the challenger is ten points better on some criterion', () => {
    expect(decide([summary('haiku', 0.8), summary('opus', 0.85)])).toMatch(/^keep haiku/);
    expect(decide([summary('haiku', 0.8), summary('opus', 0.9)])).toBe(
      'move the specialists to opus: it is better on grounded',
    );
  });

  it('decides nothing on too few explanations', () => {
    expect(decide([summary('haiku', 0.5, 9), summary('opus', 1)])).toMatch(/^no decision/);
    expect(decide([summary('haiku', 0.5)])).toMatch(/^no decision/);
  });

  it('writes a table with every variant and the decision', () => {
    const markdown = toMarkdown({
      date: '2026-12-17',
      dryRun: false,
      variants: [summary('haiku', 0.8)],
      decision: 'keep haiku',
    });
    expect(markdown).toContain('| haiku | 20 | 100% | 80% | 100% | 100% | 4 | 0.0100 | 900 | 3.40 | 50% |');
    expect(markdown).toContain('**Decision (ADR-0032):** keep haiku');
  });
});
