import { describe, expect, it, vi } from 'vitest';
import type { ClaudeRole } from '../claude/roles.ts';
import type { SendMessage } from '../claude/transport.ts';
import { Redactor } from '../safety/redaction.ts';
import type { JudgeVerdict } from '../schemas/report.ts';
import { checkSentences, createVerdictWriter, promptFor } from './claude-verdict.ts';

const verdict: JudgeVerdict = {
  technical: {
    score: 88,
    grade: 'B',
    losses: [
      {
        checkId: 'dom.accessible-names',
        severity: 'major',
        confidence: 'confirmed',
        points: 12,
        scoreIfFixed: 100,
        incidentIds: ['incident-1'],
        occurrences: 1,
      },
    ],
    coverage: { numerator: 60, denominator: 60, value: 1 },
    missing: [],
  },
  design: {
    score: 55,
    grade: 'F',
    measured: 55,
    facets: [
      {
        facet: 'craft',
        points: 45,
        criteria: [
          {
            checkId: 'visual.text-size',
            score: 2.5,
            points: 45,
            devices: [{ device: 'desktop-24', score: 2.5 }],
          },
        ],
      },
    ],
  },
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
const ids = new Set(['incident-1', 'dom.a#1', 'visual.text-size']);
const prompt = promptFor({ verdict, incidents, findings: [] });
const check = (text: string, cites = ['incident-1']) =>
  checkSentences({ sentences: [{ text, cites }] }, { verdict, prompt, ids });

describe('checkSentences', () => {
  it('accepts a sentence that cites the report and keeps its facts, in either language', () => {
    expect(check('Grade B, 88 of 100: one button has no name.', ['incident-1', 'dom.a#1'])).toBeUndefined();
    expect(check('Nota F no design, e o texto faz 2,5 pontos.', ['visual.text-size'])).toBeUndefined();
  });

  it.each([
    ['no citation', 'The page is fine.', [], 'sentence 1 cites no incident, finding or criterion'],
    ['an unknown ID', 'A defect.', ['incident-7'], 'sentence 1 cites incident-7, which is not in the report'],
    ['another grade', 'Grade A overall.', ['incident-1'], 'sentence 1 names grade A, which no score has'],
    [
      'another grade in Portuguese',
      'Nota C.',
      ['incident-1'],
      'sentence 1 names grade C, which no score has',
    ],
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
  it('calls nothing when there is nothing to write about', async () => {
    const send = vi.fn<SendMessage>();
    const write = createVerdictWriter({ send, role, system: ['s'], redactor: new Redactor() });
    const plain = { ...verdict, design: { ...verdict.design, facets: [] } };
    expect(await write({ verdict: plain, incidents: [], findings: [] })).toEqual({
      ...plain,
      claudeNote: 'there was nothing to write about',
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the grades and says why there is no letter when Claude cannot be reached', async () => {
    const send = vi.fn<SendMessage>().mockRejectedValue(new Error('offline'));
    const write = createVerdictWriter({ send, role, system: ['s'], redactor: new Redactor() });
    const result = await write({ verdict, incidents, findings: [] });
    expect(result).toEqual({ ...verdict, claudeNote: 'Claude did not write it (error)' });
  });

  it('writes in the language of the report and redacts personal data in what Claude writes', async () => {
    const send = vi.fn<SendMessage>().mockResolvedValue({
      model: 'claude-sonnet-5-5',
      stop_reason: 'end_turn',
      content: [
        {
          type: 'text',
          text: JSON.stringify({
            sentences: [{ text: 'Escreva para ana@example.com sobre o botão.', cites: ['incident-1'] }],
          }),
        },
      ],
      usage: { input_tokens: 100, output_tokens: 20 },
    });
    const write = createVerdictWriter({ send, role, system: ['s'], redactor: new Redactor() });
    const result = await write({ verdict, incidents, findings: [], language: 'pt' });
    expect(JSON.stringify(send.mock.calls[0]?.[0].messages)).toContain('Brazilian Portuguese');
    expect(result.letter).toMatchObject({ language: 'pt' });
    expect(result.letter?.sentences[0]?.text).not.toContain('ana@example.com');
  });
});
