/** Golden tests: the console analyzer on stored captures, without a browser (ADR-0018). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AnalyzerPool } from '../core/analyzer-pool.ts';
import { Capture } from '../schemas/capture.ts';
import { analyzeConsoleErrors } from './console-errors.ts';

const stored = (name: string) =>
  Capture.parse(
    JSON.parse(readFileSync(new URL(`../../../../fixtures/captures/${name}.json`, import.meta.url), 'utf8')),
  );

describe('console.no-errors on stored captures', () => {
  it('fails on the defects page, with one finding per distinct error and the failed requests left to network', () => {
    const { report, findings } = analyzeConsoleErrors(stored('defects-desktop'));
    expect(report).toMatchObject({
      checkId: 'console.no-errors',
      status: 'failed',
      device: 'desktop-24',
      measurements: [{ name: 'errors', value: 2, unit: 'count', device: 'desktop-24', capture: 'A' }],
      findingIds: ['console.no-errors#1', 'console.no-errors#2'],
    });
    expect(findings.map((f) => f.title)).toEqual([
      'Uncaught exception while the page loads: Uncaught widget failure',
      'Console error while the page loads: Failed to render widget: missing config',
    ]);
    expect(findings.every((f) => f.confidence === 'possible' && f.checkId === 'console.no-errors')).toBe(
      true,
    );
  });

  it('passes on the clean page, with no findings', () => {
    const { report, findings } = analyzeConsoleErrors(stored('clean-desktop'));
    expect(report).toMatchObject({
      status: 'passed',
      findingIds: [],
      measurements: [expect.objectContaining({ value: 0 })],
    });
    expect(findings).toEqual([]);
  });

  it('is inconclusive on a capture that met an obstacle, and never reports a finding from it', () => {
    const blocked = {
      ...stored('defects-desktop'),
      blocked: { kind: 'bot-challenge', reason: 'a challenge page' },
    };
    expect(analyzeConsoleErrors(blocked)).toEqual({
      report: {
        checkId: 'console.no-errors',
        status: 'inconclusive',
        reason: 'capture A met an obstacle (bot-challenge: a challenge page)',
        device: 'desktop-24',
      },
      findings: [],
    });
  });

  it('gives the same result in a worker thread, as a pure function of the capture', async () => {
    const capture = stored('defects-desktop');
    const module = new URL('./console-errors.ts', import.meta.url);
    await expect(new AnalyzerPool().run({ module, name: 'analyzeConsoleErrors' }, capture)).resolves.toEqual(
      analyzeConsoleErrors(capture),
    );
    // A fresh worker imports the analyzer and its schemas, which takes seconds on a loaded machine.
  }, 30_000);
});
