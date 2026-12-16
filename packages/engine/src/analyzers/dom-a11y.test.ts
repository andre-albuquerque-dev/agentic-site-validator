/**
 * Golden tests: the axe-core analyzer on captures, without a browser. The
 * violations are what axe found on the fixture page; each rule is one finding
 * whose severity follows axe's impact and whose references name the success
 * criteria, and what axe could not decide is never a finding.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Capture, type CaptureData } from '../schemas/capture.ts';
import { analyzeAxe, criterionOf, severityOf } from './dom-a11y.ts';

const stored = Capture.parse(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/captures/clean-desktop.json', import.meta.url), 'utf8'),
  ),
);

type Axe = NonNullable<CaptureData['axe']>;

const CONTRAST: Axe['violations'][number] = {
  rule: 'color-contrast',
  impact: 'serious',
  help: 'Elements must meet minimum color contrast ratio thresholds',
  helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/color-contrast',
  criteria: ['wcag143'],
  count: 1,
  targets: [{ selector: '.faint', snippet: '<p class="faint">Free returns within 30 days.</p>' }],
  summary: 'Fix any of the following: Element has insufficient color contrast of 1.67',
};
const LIST: Axe['violations'][number] = {
  rule: 'list',
  impact: 'moderate',
  help: 'Lists must only directly contain li, script or template elements',
  helpUrl: 'https://dequeuniversity.com/rules/axe/4.14/list',
  criteria: ['wcag131'],
  count: 2,
  targets: [{ selector: '.perks', snippet: '<ul class="perks">' }],
};

const capture = (axe: Axe | null, blocked?: CaptureData['blocked']): CaptureData => ({
  // The stored capture predates stage 7b: it has no axe results of its own.
  ...stored,
  ...(axe ? { axe } : {}),
  ...(blocked ? { blocked } : {}),
});

describe('automated accessibility', () => {
  it('makes each failed rule one finding, citing its success criteria and elements', () => {
    const { report, findings } = analyzeAxe(capture({ violations: [CONTRAST, LIST], incomplete: 3 }));
    expect(report.status).toBe('failed');
    expect(findings.map((f) => [f.title, f.severity])).toEqual([
      ['Elements must meet minimum color contrast ratio thresholds (WCAG 1.4.3)', 'major'],
      ['Lists must only directly contain li, script or template elements (WCAG 1.3.1)', 'minor'],
    ]);
    expect(findings[0]?.references).toEqual([
      { source: 'WCAG 2.2', clause: '1.4.3' },
      { source: 'WCAG 2.2', clause: 'Levels A and AA', url: 'https://www.w3.org/TR/WCAG22/' },
    ]);
    expect(findings[0]?.evidence).toEqual([
      { kind: 'selector', selector: '.faint', snippet: '<p class="faint">Free returns within 30 days.</p>' },
      { kind: 'note', text: 'Fix any of the following: Element has insufficient color contrast of 1.67' },
    ]);
    expect(findings[1]?.description).toBe('axe-core rule list, moderate: 2 elements on the page fail it.');
    expect((report.measurements ?? []).map((m) => [m.name, m.value])).toEqual([
      ['rules failed', 2],
      ['critical or serious rules failed', 1],
      ['rules for manual review', 3],
    ]);
  });

  it('passes when axe fails nothing, however many rules it could not decide', () => {
    const { report, findings } = analyzeAxe(capture({ violations: [], incomplete: 2 }));
    expect(report.status).toBe('passed');
    expect(findings).toEqual([]);
  });

  it('is inconclusive when axe did not run, or the capture met an obstacle', () => {
    expect(analyzeAxe(capture(null)).report.status).toBe('inconclusive');
    const blocked = { kind: 'challenge', reason: 'a bot check' };
    expect(analyzeAxe(capture({ violations: [], incomplete: 0 }, blocked)).report.status).toBe(
      'inconclusive',
    );
  });

  it('reads criteria and impacts as WCAG and the report write them', () => {
    expect(['wcag111', 'wcag143', 'wcag2411', 'wcag258'].map(criterionOf)).toEqual([
      '1.1.1',
      '1.4.3',
      '2.4.11',
      '2.5.8',
    ]);
    expect((['critical', 'serious', 'moderate', 'minor'] as const).map(severityOf)).toEqual([
      'major',
      'major',
      'minor',
      'minor',
    ]);
  });
});
