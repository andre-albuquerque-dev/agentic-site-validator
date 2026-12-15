/** Golden tests: the console analyzer on stored captures, without a browser (ADR-0018). */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AnalyzerPool } from '../core/analyzer-pool.ts';
import { Capture } from '../schemas/capture.ts';
import {
  analyzeConsoleErrors,
  analyzeHydration,
  analyzeInteractionErrors,
  analyzeThirdPartyErrors,
  HYDRATION,
} from './console-errors.ts';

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

describe('the other console checks on stored captures', () => {
  const base = stored('clean-desktop');
  const withConsole = (console: Capture['console'], pageErrors: Capture['pageErrors'] = []): Capture => ({
    ...base,
    console,
    pageErrors,
  });
  const error = (text: string, source = base.finalUrl) => ({ level: 'error' as const, text, source });

  it.each([
    'Hydration failed because the initial UI does not match what was rendered on the server.',
    'Minified React error #418; visit https://react.dev/errors/418 for the full message',
    'Uncaught Error: https://react.dev/errors/425',
    'Warning: Text content did not match. Server: "1" Client: "2"',
    '[Vue warn]: Hydration node mismatch:',
    'NG0500: During hydration Angular expected <div> but found <span>.',
    'https://svelte.dev/e/hydration_mismatch',
  ])('recognizes a hydration mismatch: %s', (text) => {
    expect(HYDRATION.test(text)).toBe(true);
  });

  it.each([
    'Cannot read properties of undefined',
    'hydrate the cache from storage',
    'Minified React error #31',
  ])('does not take an unrelated error for a hydration mismatch: %s', (text) => {
    expect(HYDRATION.test(text)).toBe(false);
  });

  it('counts a hydration warning, and leaves it out of console.no-errors only when hydration is checked apart', () => {
    const capture = withConsole([
      { level: 'warning', text: '[Vue warn]: Hydration completed but contains mismatches.' },
      error('Hydration failed because the initial UI does not match what was rendered on the server.'),
    ]);
    expect(analyzeHydration(capture).report.measurements?.[0]?.value).toBe(2);
    expect(analyzeConsoleErrors(capture).report.status).toBe('failed');
    expect(analyzeConsoleErrors(capture, { hydration: true }).report.status).toBe('passed');
  });

  it("tells another site's script from the page's own, by registrable domain", () => {
    const capture = withConsole([
      error('vendor broke', 'https://cdn.vendor.example/widget.js'),
      error('own broke', new URL('/app.js', base.finalUrl).href),
    ]);
    const thirdParty = analyzeThirdPartyErrors(capture);
    expect(thirdParty.report.status).toBe('review');
    expect(thirdParty.findings.map((f) => f.title)).toEqual([
      'Console error from a third-party script: vendor broke',
    ]);
    expect(analyzeConsoleErrors(capture, { thirdParty: true }).findings.map((f) => f.title)).toEqual([
      'Console error while the page loads: own broke',
    ]);
  });

  it('reports only the errors that appear after the interactions, not those the load already logged', () => {
    const capture: Capture = {
      ...withConsole(
        [error('on load'), error('on load'), error('after click')],
        [{ message: 'load crash' }, { message: 'click crash' }],
      ),
      id: 'I',
      interactions: {
        actions: [{ action: 'click', outcome: 'done', detail: 'Menu', reason: 'disclosure' }],
        consoleFrom: 1,
        pageErrorsFrom: 1,
        requestsFrom: 0,
      },
    };
    const { report, findings } = analyzeInteractionErrors(capture);
    expect(report.status).toBe('failed');
    expect(findings.map((f) => f.title)).toEqual([
      'Uncaught exception after using the page controls (Menu): click crash',
      'Console error after using the page controls (Menu): after click',
    ]);
  });

  it('is inconclusive when no safe control could be used, with the reasons', () => {
    const capture: Capture = {
      ...base,
      id: 'I',
      interactions: {
        actions: [
          {
            action: 'click',
            outcome: 'refused',
            detail: 'Buy',
            reason: 'its name matches the deny list ("buy")',
          },
        ],
        consoleFrom: 0,
        pageErrorsFrom: 0,
        requestsFrom: 0,
      },
    };
    expect(analyzeInteractionErrors(capture).report).toMatchObject({
      status: 'inconclusive',
      reason: 'no safe control could be used: its name matches the deny list ("buy")',
    });
  });
});

describe('uncaught exceptions by the script that threw them', () => {
  const base = stored('clean-desktop');

  it('leaves an exception thrown by a third-party script to console.third-party-errors', () => {
    const capture: Capture = {
      ...base,
      pageErrors: [
        { message: 'vendor crashed', source: 'https://cdn.vendor.example/w.js' },
        { message: 'own crash', source: new URL('/app.js', base.finalUrl).href },
        { message: 'no stack' },
      ],
    };
    expect(analyzeThirdPartyErrors(capture).findings.map((f) => f.title)).toEqual([
      'Uncaught exception from a third-party script: vendor crashed',
    ]);
    expect(analyzeConsoleErrors(capture, { thirdParty: true }).findings.map((f) => f.title)).toEqual([
      'Uncaught exception while the page loads: own crash',
      'Uncaught exception while the page loads: no stack',
    ]);
  });
});
