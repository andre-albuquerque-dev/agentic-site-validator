import { describe, expect, it, vi } from 'vitest';
import { FACETS } from '../checks/design.ts';
import { FALLBACK_BETA } from '../claude/caller.ts';
import { AGENTS_DIR, loadRoles } from '../claude/roles.ts';
import type { ClaudeReply, SendMessage } from '../claude/transport.ts';
import { Redactor } from '../safety/redaction.ts';
import type { Capture } from '../schemas/capture.ts';
import { DESIGN_REVIEW_LIMITS, DesignReview } from '../schemas/report.ts';
import { createDesignReviewer, imagesOf } from './design-review.ts';

const role = loadRoles(AGENTS_DIR).get('designer');
if (!role) throw new Error('agents/designer.md has no claude block');

const shown = (device: string, extra: Partial<Capture> = {}) =>
  ({ device, firstScreen: Buffer.from(`first ${device}`), ...extra }) as Capture;
const captures = [
  shown('desktop-24', { screenshot: { png: Buffer.from('whole page'), capped: false } }),
  shown('galaxy-s25'),
];

const problem = {
  title: 'Everything has the same size',
  where: 'the login form',
  why: 'nobody knows where to look first',
  suggestion: 'set the title at 32 px',
};
const answer = {
  impression: 'It looks abandoned.',
  ratings: Object.fromEntries(FACETS.map((f, i) => [f, { score: 20 + i, comment: `about ${f}` }])),
  strengths: ['It is short'],
  problems: [problem],
};
const reply = (text: unknown, extra: Partial<ClaudeReply> = {}): ClaudeReply => ({
  model: 'claude-opus-5-6',
  stop_reason: 'end_turn',
  content: [{ type: 'text', text: JSON.stringify(text) }],
  usage: { input_tokens: 9_000, output_tokens: 900 },
  ...extra,
});
const reviewer = (send: SendMessage) =>
  createDesignReviewer({ send, role, system: ['shared', 'designer'], redactor: new Redactor() });
const profile = {
  pageType: 'form' as const,
  rendering: 'server' as const,
  language: { alternates: [] },
  technologies: [],
  features: [],
};
const input = { captures, profile, language: 'pt' as const };

describe("the designer's review (ADR-0043)", () => {
  it('shows Claude each first screen and the whole page, labeled, before the question', async () => {
    const send = vi.fn<SendMessage>().mockResolvedValue(reply(answer));
    const { review, llm } = await reviewer(send)(input);
    const params = send.mock.calls[0]?.[0];
    expect(params).toMatchObject({
      model: 'claude-opus-5-6',
      output_config: { effort: 'medium' },
      betas: [FALLBACK_BETA],
      fallbacks: 'default',
    });
    const content = params?.messages[0]?.content;
    if (!Array.isArray(content)) throw new Error('no blocks');
    expect(content.map((b) => b.type)).toEqual(['text', 'image', 'text', 'image', 'text', 'image', 'text']);
    expect(content[0]).toMatchObject({ text: 'Image 1: the first screen on desktop-24' });
    expect(content[1]).toMatchObject({
      source: { media_type: 'image/webp', data: Buffer.from('first desktop-24').toString('base64') },
    });
    expect(content[5]).toMatchObject({ source: { media_type: 'image/png' } });
    expect(JSON.stringify(content.at(-1))).toMatch(/Brazilian Portuguese.*covered for privacy/s);
    expect(DesignReview.parse(review)).toEqual(review);
    expect(review).toMatchObject({
      language: 'pt',
      model: 'claude-opus-5-6',
      facets: FACETS.map((facet, i) => ({ facet, score: 20 + i })),
      problems: [problem],
    });
    expect(llm).toMatchObject({ calls: 1, inputTokens: 9_000 });
  });

  it('keeps a review that is too long, out of range or personal: cut, bounded and redacted', async () => {
    const wordy = {
      ...answer,
      impression: `Escreva para ana@example.com. ${'muito texto '.repeat(200)}`,
      ratings: { ...answer.ratings, color: { score: 140, comment: 'c' } },
      strengths: ['', ...Array<string>(9).fill('forte')],
      problems: Array(9).fill(problem),
    };
    const { review } = await reviewer(vi.fn<SendMessage>().mockResolvedValue(reply(wordy)))(input);
    expect(DesignReview.parse(review)).toEqual(review);
    expect(review?.impression).not.toContain('ana@example.com');
    expect(review?.impression.length).toBeLessThanOrEqual(DESIGN_REVIEW_LIMITS.impression);
    expect(review?.facets.find((f) => f.facet === 'color')?.score).toBe(100);
    expect(review?.strengths).toHaveLength(DESIGN_REVIEW_LIMITS.strengths);
    expect(review?.problems).toHaveLength(DESIGN_REVIEW_LIMITS.problems);
  });

  it.each([
    ['cannot be reached', () => Promise.reject(new Error('offline')), 'Claude did not review it (error)'],
    [
      'refuses',
      () => Promise.resolve(reply('', { stop_reason: 'refusal' })),
      'Claude did not review it (refused)',
    ],
    [
      'leaves a text empty',
      () => Promise.resolve(reply({ ...answer, impression: ' ' })),
      'Claude left part of the review empty',
    ],
  ])('leaves a note instead of failing when Claude %s', async (_, answered, note) => {
    const outcome = await reviewer(vi.fn<SendMessage>().mockImplementation(answered))(input);
    expect(outcome).toMatchObject({ note });
    expect(outcome.review).toBeUndefined();
  });

  it('asks nothing without an image, and never sends one it does not have', async () => {
    const send = vi.fn<SendMessage>();
    const bare = [{ device: 'desktop-24', screenshot: { png: Buffer.from('p'), capped: false } } as Capture];
    expect(await reviewer(send)({ ...input, captures: bare })).toEqual({
      note: 'the run has no image of the page to review',
    });
    expect(send).not.toHaveBeenCalled();
    expect(imagesOf([shown('galaxy-s25')])).toHaveLength(1);
  });
});
