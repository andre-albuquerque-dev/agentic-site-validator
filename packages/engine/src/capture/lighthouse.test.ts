/**
 * Golden tests: `summarize` on a stored Lighthouse 13 report, without a
 * browser. fixtures/lighthouse/defects-mobile.json is a real mobile run on
 * fixtures/site/performance-defects.html?delay=1500, trimmed to the audits
 * read here, with the fixture site's origin replaced by https://shop.example.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { LAB_LIMITS, LabRun } from '../schemas/lab.ts';
import { summarize, type Report } from './lighthouse.ts';

const stored = (): Report =>
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/lighthouse/defects-mobile.json', import.meta.url), 'utf8'),
  ) as Report;

const bare = (over: Partial<Report> = {}): Report => ({
  lighthouseVersion: '13.8.0',
  environment: { benchmarkIndex: 1500 },
  categories: { performance: { score: 1 } },
  audits: {},
  runWarnings: [],
  ...over,
});

describe('summarize on a stored report', () => {
  const run = summarize(stored(), 'mobile', 1234.4);

  it('keeps a run the lab schema accepts', () => {
    expect(LabRun.parse(run)).toEqual(run);
    expect(run).toMatchObject({ preset: 'mobile', lighthouseVersion: '13.8.0', durationMs: 1234 });
  });

  it('reads the metrics, rounded, and the score out of 100', () => {
    expect(run.metrics).toEqual({
      fcpMs: 2838,
      lcpMs: 2988,
      tbtMs: 606,
      cls: 0.223,
      speedIndexMs: 5689,
      ttfbMs: 1528,
      score: 59,
      transferredBytes: 6179,
      domNodes: 10,
    });
  });

  it('names the LCP element, its four subparts and what its request lacks', () => {
    expect(run.lcp).toEqual({
      selector: 'body > main > img.hero',
      snippet: expect.stringContaining('loading="lazy"') as string,
      subparts: { ttfbMs: 1540, loadDelayMs: 865, loadDurationMs: 1213, renderDelayMs: 16 },
      lazy: true,
      prioritized: false,
      discoverable: true,
    });
  });

  it('follows the longest request chain from the document', () => {
    expect(run.chain.map((c) => c.url)).toEqual([
      'https://shop.example/performance-defects.html?delay=1500',
      'https://shop.example/assets/render-blocking.js?delay=800',
    ]);
    expect(run.chain[1]?.endMs).toBeGreaterThan(run.chain[0]?.endMs ?? Infinity);
  });

  it('lists the shifts and the long tasks, longest first', () => {
    expect(run.shifts).toEqual([{ selector: 'body', score: 0.223 }]);
    expect(run.longTasks.map((t) => t.durationMs)).toEqual([1803, 60]);
  });

  it('keeps the insight and leaves out the older audit with the same estimate', () => {
    const audits = run.savings.map((s) => s.audit);
    expect(audits).toContain('document-latency-insight');
    expect(audits).not.toContain('server-response-time');
    // Two older audits with the same estimate are different fixes: both stay.
    expect(audits).toEqual(expect.arrayContaining(['bootup-time', 'mainthread-work-breakdown']));
  });

  it('sorts the savings by what they are worth, a CLS of 0.1 as 1 s', () => {
    expect(run.savings[0]).toMatchObject({ audit: 'layout-shifts', cls: 0.223 });
    expect(run.savings[1]).toMatchObject({ audit: 'document-latency-insight', lcpMs: 1450, fcpMs: 1450 });
  });
});

describe('summarize on a partial report', () => {
  it('leaves out what the report lacks rather than failing', () => {
    const run = summarize(bare(), 'desktop', 10);
    expect(run.lcp).toBeUndefined();
    expect(run.metrics).toEqual({
      fcpMs: 0,
      lcpMs: 0,
      tbtMs: 0,
      cls: 0,
      speedIndexMs: 0,
      score: 100,
      transferredBytes: 0,
    });
    expect([run.chain, run.shifts, run.longTasks, run.savings]).toEqual([[], [], [], []]);
    expect(run.error).toBeUndefined();
  });

  it('keeps the runtime error Lighthouse reports', () => {
    const run = summarize(
      bare({ runtimeError: { code: 'ERRORED_DOCUMENT_REQUEST', message: 'Status code: 429.' } }),
      'mobile',
      10,
    );
    expect(run.error).toBe('ERRORED_DOCUMENT_REQUEST: Status code: 429.');
  });

  it('skips audits that passed or have no score, and clips long text', () => {
    const run = summarize(
      bare({
        audits: {
          passed: { title: 'Passed', score: 0.95, metricSavings: { LCP: 900 } },
          unscored: { title: 'Unscored', score: null, metricSavings: { LCP: 900 } },
          zero: { title: 'Nothing to save', score: 0.2, metricSavings: { LCP: 0 } },
          long: { title: 'x'.repeat(400), score: 0.2, metricSavings: { TBT: 300 } },
        },
      }),
      'mobile',
      10,
    );
    expect(run.savings).toEqual([{ audit: 'long', title: 'x'.repeat(LAB_LIMITS.text), tbtMs: 300 }]);
  });
});
