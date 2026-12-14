/** Unit tests for incident consolidation. The timeline and the full report are tested end to end in orchestrator/. */
import { describe, expect, it } from 'vitest';
import type { Finding } from '../schemas/contract.ts';
import { consolidate, evidenceKey } from './incidents.ts';

describe('consolidate', () => {
  const base = (
    id: string,
    evidence: Finding['evidence'],
    severity: Finding['severity'] = 'minor',
  ): Finding => ({
    id,
    agentId: 'dom',
    severity,
    confidence: 'likely',
    title: 't',
    description: 'd',
    evidence,
    recommendation: 'r',
    references: [],
  });
  const sel = (selector: string) => ({ kind: 'selector' as const, selector });

  it('joins findings transitively through chains of shared evidence', () => {
    const incidents = consolidate([
      base('a', [sel('#x')]),
      base('b', [sel('#x'), sel('#y')], 'major'),
      base('c', [sel('#y')]),
      base('d', [sel('#z')]),
    ]);
    expect(incidents.map((i) => i.findingIds)).toEqual([['a', 'b', 'c'], ['d']]);
    expect(incidents[0]?.severity).toBe('major');
    expect(incidents[0]?.sharedEvidence).toEqual(['selector:#x', 'selector:#y']);
  });

  it('never joins findings through screenshots or notes', () => {
    const shot = { kind: 'screenshot' as const, path: 'shot.png' };
    expect(evidenceKey(shot)).toBeUndefined();
    expect(consolidate([base('a', [shot]), base('b', [shot])])).toHaveLength(2);
  });

  it('treats request methods case-insensitively', () => {
    const req = (method: string) => ({ kind: 'request' as const, method, url: 'https://shop.example/a' });
    expect(evidenceKey(req('get'))).toBe(evidenceKey(req('GET')));
  });
});
