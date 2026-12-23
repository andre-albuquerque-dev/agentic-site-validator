/**
 * Golden tests: the performance agent's lab checks on runs, without a browser.
 * The base run is the stored Lighthouse report of the defects page
 * (fixtures/lighthouse/defects-mobile.json); each test changes what it needs.
 */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { requireCheck } from '../checks/catalog.ts';
import { summarize, type Report } from '../capture/lighthouse.ts';
import { LAB_LOAD_TIMEOUT_MS, type LabRun } from '../schemas/lab.ts';
import type { Analysis } from './confirm.ts';
import {
  analyzeLab,
  dominant,
  labMetrics,
  MAX_RUNS,
  median,
  nearLimit,
  needsAnother,
  representative,
} from './performance.ts';

const defects = summarize(
  JSON.parse(
    readFileSync(new URL('../../../../fixtures/lighthouse/defects-mobile.json', import.meta.url), 'utf8'),
  ) as Report,
  'mobile',
  9000,
);

type Over = Partial<Omit<LabRun, 'metrics'>> & { metrics?: Partial<LabRun['metrics']> };
const run = (over: Over = {}, base: LabRun = defects): LabRun => ({
  ...base,
  ...over,
  metrics: { ...base.metrics, ...over.metrics },
});

/** A page every metric judges clearly good, with an eager, prioritized hero and nothing to save. */
const clean = run({
  metrics: { lcpMs: 1200, cls: 0, tbtMs: 20, fcpMs: 900, score: 100 },
  lcp: {
    ...defects.lcp,
    selector: 'img.hero',
    subparts: {},
    lazy: false,
    prioritized: true,
  } as LabRun['lcp'],
  chain: [],
  shifts: [],
  longTasks: [],
  savings: [],
});
const failed = run({ error: 'ERRORED_DOCUMENT_REQUEST: Status code: 429.' });

/** A check's status and the value it judged, the median of the runs. */
const verdict = (analysis: Analysis | undefined) => ({
  status: analysis?.report.status,
  value: analysis?.report.measurements?.[0]?.value,
});

const byCheck = (runs: readonly LabRun[]) =>
  Object.fromEntries(analyzeLab(runs, 'mobile').map((a) => [a.report.checkId, a]));

describe('median and nearLimit', () => {
  it('takes the middle value, or the mean of the two in the middle', () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([4, 1, 3, 2])).toBe(2.5);
    expect(median([])).toBe(0);
  });

  it('flags a value within 10% of either limit', () => {
    const lcp = requireCheck('performance.lcp').threshold;
    if (!lcp) throw new Error('performance.lcp has no threshold');
    expect(lcp).toMatchObject({ pass: 2500, review: 4000 });
    expect(nearLimit(lcp, 2300)).toBe(true);
    expect(nearLimit(lcp, 2700)).toBe(true);
    expect(nearLimit(lcp, 3700)).toBe(true);
    expect(nearLimit(lcp, 1200)).toBe(false);
    expect(nearLimit(lcp, 3000)).toBe(false);
  });
});

describe('needsAnother', () => {
  it('stops after one run when every metric is clearly good', () => {
    expect(needsAnother([clean])).toBe(false);
  });

  it('asks for a second run when a metric fails or sits near a limit', () => {
    expect(needsAnother([defects])).toBe(true);
    expect(needsAnother([run({ metrics: { lcpMs: 2400 } }, clean)])).toBe(true);
  });

  it('stops at two runs that agree, and asks for a third only when they disagree', () => {
    expect(needsAnother([defects, defects])).toBe(false);
    expect(needsAnother([defects, run({ metrics: { tbtMs: 100 } })])).toBe(true);
  });

  it('never goes past the most runs', () => {
    const split = [defects, run({ metrics: { tbtMs: 100 } }), defects];
    expect(split).toHaveLength(MAX_RUNS);
    expect(needsAnother(split)).toBe(false);
  });

  it('does not repeat a run the page kept waiting until the limit', () => {
    const waited = { durationMs: LAB_LOAD_TIMEOUT_MS + 5000 };
    expect(needsAnother([run(waited)])).toBe(false);
    expect(needsAnother([run(waited, failed)])).toBe(false);
  });

  it('retries a run Lighthouse could not finish once', () => {
    expect(needsAnother([failed])).toBe(true);
    expect(needsAnother([failed, failed])).toBe(false);
    expect(needsAnother([failed, clean])).toBe(false);
  });
});

describe('representative and dominant', () => {
  it('describes the page by the run whose LCP is closest to the median', () => {
    const slow = run({ metrics: { lcpMs: 5000 } });
    const fast = run({ metrics: { lcpMs: 1000 } });
    expect(representative([slow, defects, fast])).toBe(defects);
  });

  it('names the subpart that takes the longest', () => {
    expect(defects.lcp && dominant(defects.lcp)).toBe('ttfbMs');
    expect(dominant({ ...clean.lcp, subparts: {} } as NonNullable<LabRun['lcp']>)).toBe('renderDelayMs');
  });
});

describe('analyzeLab', () => {
  it('judges each metric by the median of the runs, never a single one', () => {
    const lcp = byCheck([defects, run({ metrics: { lcpMs: 1000 } }), run({ metrics: { lcpMs: 1100 } })])[
      'performance.lcp'
    ];
    expect(verdict(lcp)).toEqual({ status: 'passed', value: 1100 });
    expect(lcp?.findings).toEqual([]);
  });

  it('reports the defects page, each finding confirmed by both runs', () => {
    const checks = byCheck([defects, defects]);
    expect(verdict(checks['performance.lcp'])).toEqual({ status: 'review', value: 2988 });
    expect(verdict(checks['performance.cls'])).toEqual({ status: 'review', value: 0.223 });
    expect(verdict(checks['performance.tbt'])).toEqual({ status: 'failed', value: 606 });
    expect(verdict(checks['performance.fcp'])).toEqual({ status: 'review', value: 2838 });
    const findings = Object.values(checks).flatMap((a) => a.findings);
    expect(findings.length).toBeGreaterThan(0);
    for (const f of findings) {
      expect(f.confidence).toBe('confirmed');
      expect(f.description).toContain('Every one of the 2 runs showed it.');
    }
  });

  it('keeps every slow metric when Lighthouse names no element, task or request behind it', () => {
    const bare = run({ chain: [], shifts: [], longTasks: [], savings: [] });
    delete bare.lcp;
    const checks = byCheck([bare, bare]);
    for (const id of ['lcp', 'cls', 'tbt', 'fcp']) {
      const { report, findings } = checks[`performance.${id}`] ?? { findings: [] };
      expect(report?.findingIds, id).toHaveLength(1);
      expect(findings.flatMap((f) => f.evidence).length, id).toBeGreaterThan(0);
    }
  });

  it('shows the LCP element, its subparts and the chain it waits on', () => {
    const [finding] = byCheck([defects])['performance.lcp']?.findings ?? [];
    expect(finding?.title).toBe(
      'The largest content renders slowly on the mobile preset: body > main > img.hero',
    );
    expect(finding?.description).toContain('time to first byte');
    // One run cannot confirm anything.
    expect(finding?.confidence).toBe('possible');
    expect(finding?.recommendation).toContain('server answer faster');
    expect(finding?.evidence.map((e) => (e.kind === 'note' ? e.text : e.kind))).toEqual([
      'selector',
      'LCP subparts: time to first byte 1540 ms, resource load delay 865 ms, resource load duration 1213 ms, element render delay 16 ms',
      'It waits on: https://shop.example/performance-defects.html?delay=1500 (1566 ms) → https://shop.example/assets/render-blocking.js?delay=800 (2385 ms)',
    ]);
  });

  it('names a long task Lighthouse cannot tie to a script in plain words', () => {
    const [finding] = byCheck([defects])['performance.tbt']?.findings ?? [];
    expect(finding?.evidence).toContainEqual({
      kind: 'note',
      text: 'Long task of 60 ms from work Lighthouse could not tie to a script',
    });
  });

  it('keeps a finding possible when one run does not show it', () => {
    const eager = run({ lcp: { ...defects.lcp, lazy: false } as LabRun['lcp'] });
    const findings = byCheck([defects, eager])['performance.lcp-request']?.findings ?? [];
    const lazy = findings.find((f) => f.title.includes('lazy-loaded'));
    expect(lazy?.confidence).toBe('possible');
  });

  it('asks for priority on a slow LCP only', () => {
    const titles = (runs: LabRun[]) =>
      (byCheck(runs)['performance.lcp-request']?.findings ?? []).map((f) => f.title.split(':')[0]);
    expect(titles([defects])).toEqual([
      'The largest image is lazy-loaded',
      'The largest image is not given priority',
    ]);
    expect(titles([run({ metrics: { lcpMs: 1500 } })])).toEqual(['The largest image is lazy-loaded']);
    expect(
      titles([run({ lcp: { ...defects.lcp, discoverable: false, lazy: false } as LabRun['lcp'] })]),
    ).toContain('The largest image is not in the HTML the server sends');
  });

  it('is not applicable when the largest content is not an image', () => {
    const text = run({ lcp: { selector: 'h1', snippet: '<h1>', subparts: {} } });
    expect(byCheck([text])['performance.lcp-request']?.report).toMatchObject({
      status: 'not-applicable',
      reason: 'the largest content is not an image',
    });
  });

  it('reports fixes worth doing, without the diagnostics the metric checks already report', () => {
    const titles = (byCheck([defects])['performance.savings']?.findings ?? []).map((f) => f.title);
    expect(titles).toEqual([
      'Document request latency on the mobile preset',
      'Render-blocking requests on the mobile preset',
      'Reduce JavaScript execution time on the mobile preset',
    ]);
    const small = run({
      savings: [{ audit: 'unused-css-rules', title: 'Reduce unused CSS', fcpMs: 40, cls: 0.01 }],
    });
    expect(byCheck([small])['performance.savings']?.findings).toEqual([]);
  });

  it('marks a check confirmed only when it has findings and every one is confirmed', () => {
    expect(byCheck([defects, defects])['performance.cls']?.report.confidence).toBe('confirmed');
    expect(byCheck([clean, clean])['performance.cls']?.report.confidence).toBe('possible');
  });

  it('passes a clean page with no findings at all', () => {
    const analyses = analyzeLab([clean], 'mobile');
    expect(analyses.map((a) => a.report.status)).toEqual([
      'passed',
      'passed',
      'passed',
      'passed',
      'passed',
      'passed',
    ]);
    expect(analyses.flatMap((a) => a.findings)).toEqual([]);
  });

  it('leaves every check inconclusive, with the reason, when no run finished', () => {
    const analyses = analyzeLab([failed, failed], 'desktop');
    expect(analyses).toHaveLength(6);
    for (const a of analyses) {
      expect(a.report).toMatchObject({
        status: 'inconclusive',
        device: 'lighthouse:desktop',
        reason: 'Lighthouse could not measure the page: ERRORED_DOCUMENT_REQUEST: Status code: 429.',
      });
    }
  });

  it('judges only the runs that finished', () => {
    expect(verdict(byCheck([failed, clean])['performance.lcp'])).toEqual({ status: 'passed', value: 1200 });
  });

  it('checks the catalog’s thresholds, not its own', () => {
    expect(requireCheck('performance.cls').threshold).toMatchObject({ pass: 0.1, review: 0.25 });
  });
});

describe('labMetrics', () => {
  it('returns the medians under the preset’s names, and the number of runs', () => {
    const metrics = labMetrics([defects, run({ metrics: { lcpMs: 3100 } }), failed], 'mobile');
    expect(metrics).toMatchObject({
      'performance.mobile.lcp-ms': 3044,
      'performance.mobile.cls': 0.223,
      'performance.mobile.long-tasks': 2,
      'performance.mobile.runs': 2,
    });
    expect(Object.keys(metrics).every((k) => k.startsWith('performance.mobile.'))).toBe(true);
  });

  it('returns nothing when no run finished', () => {
    expect(labMetrics([failed], 'desktop')).toEqual({});
  });
});
