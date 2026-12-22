import { describe, expect, it, vi } from 'vitest';
import type { ClaudeRole } from '../claude/roles.ts';
import type { SendMessage } from '../claude/transport.ts';
import { Redactor } from '../safety/redaction.ts';
import type { JudgeVerdict } from '../schemas/report.ts';
import { checkSentences, createVerdictWriter, promptFor } from './claude-verdict.ts';

const verdict: JudgeVerdict = {
  areas: [
    {
      area: 'dom',
      weight: 15,
      score: 85,
      reason: '1 failed check subtracts 15',
      incidentIds: ['incident-1'],
      deductions: [
        {
          checkId: 'dom.accessible-names',
          severity: 'major',
          confidence: 'confirmed',
          points: 15,
          incidentIds: ['incident-1'],
          occurrences: 1,
        },
      ],
      reviewIds: [],
    },
  ],
  score: 97,
  grade: 'A',
  gradeNote: '',
  topFixes: [
    {
      incidentId: 'incident-1',
      severity: 'major',
      confidence: 'confirmed',
      title: 'Button without a name',
      findingIds: ['dom.a#1'],
    },
  ],
  limits: ['One page was validated; other pages of the site may differ.'],
  sentences: [{ text: 'Grade A, 97 of 100.', cites: ['incident-1'] }],
  writtenBy: 'code',
};
const incidents = [
  {
    id: 'incident-1',
    severity: 'major' as const,
    findingIds: ['dom.a#1'],
    agents: ['dom' as const],
    sharedEvidence: [],
  },
];
const ids = new Set(['incident-1', 'dom.a#1']);
const prompt = promptFor({ verdict, incidents, findings: [] });
const check = (text: string, cites = ['incident-1']) =>
  checkSentences({ sentences: [{ text, cites }] }, { verdict, prompt, ids });

describe('checkSentences', () => {
  it('accepts a sentence that cites the report and keeps its facts', () => {
    expect(check('Grade A, 97 of 100: one button has no name.', ['incident-1', 'dom.a#1'])).toBeUndefined();
  });

  it.each([
    ['no citation', 'The page is fine.', [], 'sentence 1 cites no incident or finding'],
    ['an unknown ID', 'A defect.', ['incident-7'], 'sentence 1 cites incident-7, which is not in the report'],
    ['another grade', 'Grade B overall.', ['incident-1'], 'sentence 1 names another grade than A'],
    [
      'an invented number',
      'About 42 visitors leave.',
      ['incident-1'],
      'sentence 1 writes 42, a number it was not given',
    ],
  ])('refuses %s', (_, text, cites, problem) => {
    expect(check(text, cites)).toBe(problem);
  });
});

const role: ClaudeRole = {
  agentId: 'judge',
  model: 'claude-sonnet-5-5',
  effort: 'medium',
  effortByTask: {},
  maxOutputTokens: 6000,
  tokenBudget: 37_500,
};

describe('createVerdictWriter', () => {
  it('calls nothing when there is no incident to write about', async () => {
    const send = vi.fn<SendMessage>();
    const write = createVerdictWriter({ send, role, system: ['s'], redactor: new Redactor() });
    expect(await write({ verdict, incidents: [], findings: [] })).toEqual({
      ...verdict,
      claudeNote: 'no incident to write about: the code wrote it',
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the code text when Claude cannot be reached', async () => {
    const send = vi.fn<SendMessage>().mockRejectedValue(new Error('offline'));
    const write = createVerdictWriter({ send, role, system: ['s'], redactor: new Redactor() });
    const result = await write({ verdict, incidents, findings: [] });
    expect(result).toMatchObject({ writtenBy: 'code', claudeNote: 'Claude did not write it (error)' });
    expect(result.sentences).toEqual(verdict.sentences);
  });

  it('redacts personal data in what Claude writes', async () => {
    const send = vi.fn<SendMessage>().mockResolvedValue({
      model: 'claude-sonnet-5-5',
      stop_reason: 'end_turn',
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            sentences: [{ text: 'Write to ana@example.com about the button.', cites: ['incident-1'] }],
          }),
        },
      ],
      usage: { input_tokens: 100, output_tokens: 20 },
    });
    const write = createVerdictWriter({ send, role, system: ['s'], redactor: new Redactor() });
    const result = await write({ verdict, incidents, findings: [] });
    expect(result.writtenBy).toBe('claude');
    expect(result.sentences[0]?.text).not.toContain('ana@example.com');
  });
});
