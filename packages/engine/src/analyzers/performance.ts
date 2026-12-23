/**
 * The performance agent's lab checks (docs/CHECKS.md, Performance;
 * lab-measurement-method, performance-diagnosis). Each preset is judged on
 * its own, never averaged with the other, by the median of its runs. How many
 * runs a preset gets is decided here too (ADR-0025): one when every metric is
 * clearly good, a second when one is not or sits near a threshold, and a
 * third only when the first two disagree.
 *
 * A finding is confirmed when every run shows it, with two runs or more.
 * Titles carry no numbers, so the same defect in two runs is one finding.
 */
import { requireCheck, type CheckDefinition, type Threshold } from '../checks/catalog.ts';
import { judgeValue } from '../checks/judge.ts';
import type { Evidence } from '../schemas/contract.ts';
import { LAB_LOAD_TIMEOUT_MS, type LabPreset, type LabRun } from '../schemas/lab.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, notApplicable, type Problem, type Source } from './conclude.ts';

const checks = {
  lcp: requireCheck('performance.lcp'),
  cls: requireCheck('performance.cls'),
  tbt: requireCheck('performance.tbt'),
  fcp: requireCheck('performance.fcp'),
  request: requireCheck('performance.lcp-request'),
  savings: requireCheck('performance.savings'),
};

/** Runs per preset at most (lab-measurement-method: the median of three). */
export const MAX_RUNS = 3;
/** A value within this share of a threshold could land on either side of it in another run. */
export const NEAR = 0.1;
/** A saving smaller than this is noise between runs, not a fix worth reporting. */
export const MIN_SAVING_MS = 100;
export const MIN_SAVING_CLS = 0.05;

type Key = 'lcpMs' | 'cls' | 'tbtMs' | 'fcpMs';
const JUDGED: readonly { check: CheckDefinition; key: Key }[] = [
  { check: checks.lcp, key: 'lcpMs' },
  { check: checks.cls, key: 'cls' },
  { check: checks.tbt, key: 'tbtMs' },
  { check: checks.fcp, key: 'fcpMs' },
];

const thresholdOf = (check: CheckDefinition): Threshold => {
  if (!check.threshold) throw new Error(`${check.id} has no threshold`);
  return check.threshold;
};

/** Where a long task came from: Lighthouse names one it cannot tie to a script "Unattributable". */
const taskSource = (url: string) => (url.includes('://') ? url : 'work Lighthouse could not tie to a script');

export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) return sorted[mid] ?? 0;
  return ((sorted[mid - 1] ?? 0) + (sorted[mid] ?? 0)) / 2;
}

/** Whether a value sits within NEAR of one of its threshold's limits. */
export function nearLimit({ pass, review }: Threshold, value: number): boolean {
  return [pass, review].some((limit) => limit !== undefined && Math.abs(value - limit) <= limit * NEAR);
}

const measured = (runs: readonly LabRun[]) => runs.filter((r) => r.error === undefined);

/** Whether a preset needs another run before it can be judged. */
export function needsAnother(runs: readonly LabRun[]): boolean {
  if (runs.length >= MAX_RUNS) return false;
  // The page kept this run waiting to the limit, and would keep the next: more would
  // outlast the agent's time and lose every speed result.
  if (runs.some((r) => r.durationMs >= LAB_LOAD_TIMEOUT_MS)) return false;
  const ok = measured(runs);
  // A run Lighthouse could not finish gets one retry.
  if (ok.length === 0) return runs.length < 2;
  const [only] = ok;
  if (ok.length === 1 && only) {
    return JUDGED.some(({ check, key }) => {
      const value = only.metrics[key];
      return judgeValue(thresholdOf(check), value) !== 'passed' || nearLimit(thresholdOf(check), value);
    });
  }
  return JUDGED.some(
    ({ check, key }) => new Set(ok.map((r) => judgeValue(thresholdOf(check), r.metrics[key]))).size > 1,
  );
}

/** The run whose LCP is the median's: its element, chain and savings describe the page. */
export function representative(runs: readonly LabRun[]): LabRun | undefined {
  const mid = median(runs.map((r) => r.metrics.lcpMs));
  return [...runs].sort((a, b) => Math.abs(a.metrics.lcpMs - mid) - Math.abs(b.metrics.lcpMs - mid))[0];
}

const note = (text: string): Evidence => ({ kind: 'note', text });
const selector = (css: string, snippet?: string): Evidence => ({
  kind: 'selector',
  selector: css,
  ...(snippet ? { snippet } : {}),
});

const SUBPART_NAMES = {
  ttfbMs: 'time to first byte',
  loadDelayMs: 'resource load delay',
  loadDurationMs: 'resource load duration',
  renderDelayMs: 'element render delay',
} as const;
type Subpart = keyof typeof SUBPART_NAMES;

/** What fixes the subpart that dominates the LCP (performance-diagnosis). */
const SUBPART_FIX: Record<Subpart, string> = {
  ttfbMs: 'Make the server answer faster: cache the HTML, or serve it from a CDN close to visitors.',
  loadDelayMs:
    'Start loading the image sooner: put it in the HTML as an <img> with fetchpriority="high", not lazy-loaded, and defer the scripts that block the page.',
  loadDurationMs: 'Make the image smaller: serve it as AVIF or WebP at the size it shows.',
  renderDelayMs:
    'Let it paint as soon as it arrives: defer the scripts and styles that block rendering, and do not hide it until scripts run.',
};

/** The subpart that takes the longest. */
export function dominant(lcp: NonNullable<LabRun['lcp']>): Subpart {
  const parts = Object.entries(lcp.subparts) as [Subpart, number][];
  return parts.sort((a, b) => b[1] - a[1])[0]?.[0] ?? 'renderDelayMs';
}

function chainNote(run: LabRun): Evidence[] {
  if (run.chain.length < 2) return [];
  return [note(`It waits on: ${run.chain.map((c) => `${c.url} (${String(c.endMs)} ms)`).join(' → ')}`)];
}

function lcpProblem(run: LabRun, preset: LabPreset): Problem {
  const lcp = run.lcp;
  const part = lcp ? dominant(lcp) : 'renderDelayMs';
  const parts = lcp
    ? (Object.entries(lcp.subparts) as [Subpart, number][]).map(
        ([k, v]) => `${SUBPART_NAMES[k]} ${String(v)} ms`,
      )
    : [];
  return {
    title: `The largest content renders slowly on the ${preset} preset${lcp ? `: ${lcp.selector}` : ''}`,
    description: `Visitors wait for the main content before the page looks ready. The largest part of the wait is the ${SUBPART_NAMES[part]}.`,
    recommendation: SUBPART_FIX[part],
    evidence: [
      ...(lcp ? [selector(lcp.selector, lcp.snippet)] : []),
      ...(parts.length > 0 ? [note(`LCP subparts: ${parts.join(', ')}`)] : []),
      ...chainNote(run),
    ],
  };
}

function clsProblem(run: LabRun, preset: LabPreset): Problem {
  return {
    title: `The content shifts as the page loads on the ${preset} preset`,
    description:
      'Text and buttons move after they appear, so visitors lose their place or tap the wrong thing.',
    recommendation:
      'Reserve room for what arrives later: set width and height on images and embeds, and give banners and ads a min-height.',
    evidence: run.shifts
      .map((s) => selector(s.selector))
      .concat(
        run.shifts.length > 0
          ? [note(`Shift scores: ${run.shifts.map((s) => `${s.selector} ${String(s.score)}`).join(', ')}`)]
          : [],
      ),
  };
}

function tbtProblem(run: LabRun, preset: LabPreset): Problem {
  return {
    title: `Long tasks block the main thread on the ${preset} preset`,
    description:
      'While a task runs, the page cannot answer a tap or a key, so it feels frozen as it loads. Total Blocking Time is a lab measure, not the page’s INP.',
    recommendation:
      'Split the long tasks: defer scripts that are not needed to start, break work into chunks that yield to the browser, and remove unused JavaScript.',
    evidence: run.longTasks.map((t) =>
      note(`Long task of ${String(t.durationMs)} ms from ${taskSource(t.url)}`),
    ),
  };
}

function fcpProblem(run: LabRun, preset: LabPreset): Problem {
  return {
    title: `The first content shows late on the ${preset} preset`,
    description: 'Visitors look at a blank page until the first text or image paints.',
    recommendation:
      'Remove what blocks the first paint: defer scripts, inline the CSS the top of the page needs, and make the server answer faster.',
    evidence: chainNote(run),
  };
}

const PROBLEMS: Record<Key, (run: LabRun, preset: LabPreset) => Problem> = {
  lcpMs: lcpProblem,
  cls: clsProblem,
  tbtMs: tbtProblem,
  fcpMs: fcpProblem,
};

const UNITS: Record<Key, string> = { lcpMs: 'ms', cls: 'score', tbtMs: 'ms', fcpMs: 'ms' };

function analyzeMetric(
  { check, key }: (typeof JUDGED)[number],
  runs: readonly LabRun[],
  preset: LabPreset,
  source: Source,
): Analysis {
  const values = runs.map((r) => r.metrics[key]);
  const value = median(values);
  const run = representative(runs);
  const passing = judgeValue(thresholdOf(check), value) === 'passed';
  return conclude(check, source, {
    value: key === 'cls' ? Math.round(value * 1000) / 1000 : Math.round(value),
    problems: passing || !run ? [] : [PROBLEMS[key](run, preset)],
    measurements: [
      { name: 'runs', value: runs.length, unit: 'count' },
      { name: 'spread', value: Math.max(...values) - Math.min(...values), unit: UNITS[key] },
    ],
  });
}

function requestProblems(run: LabRun, lcpPassing: boolean): Problem[] {
  const lcp = run.lcp;
  if (!lcp) return [];
  const at = [selector(lcp.selector, lcp.snippet)];
  const problems: Problem[] = [];
  if (lcp.lazy === true) {
    problems.push({
      title: `The largest image is lazy-loaded: ${lcp.selector}`,
      description:
        'The browser waits for layout before it asks for a lazy image, so the image the page is judged by starts late.',
      recommendation: 'Remove loading="lazy" from it; keep lazy-loading for images below the fold.',
      evidence: at,
    });
  }
  if (lcp.discoverable === false) {
    problems.push({
      title: `The largest image is not in the HTML the server sends: ${lcp.selector}`,
      description: 'The browser finds it only after scripts or styles run, so it starts loading late.',
      recommendation:
        'Put it in the HTML as an <img>, or preload it with <link rel="preload" as="image" fetchpriority="high">.',
      evidence: at,
    });
  }
  // Priority is advice for a slow LCP only: on a fast page it changes nothing a visitor sees.
  if (lcp.prioritized === false && !lcpPassing) {
    problems.push({
      title: `The largest image is not given priority: ${lcp.selector}`,
      description: 'Without a hint the browser loads it at the same priority as images further down.',
      recommendation: 'Add fetchpriority="high" to it.',
      evidence: at,
    });
  }
  return problems;
}

function analyzeRequest(runs: readonly LabRun[], source: Source): Analysis {
  const check = checks.request;
  const run = representative(runs);
  if (run?.lcp?.lazy === undefined && run?.lcp?.discoverable === undefined) {
    return notApplicable(check, source, 'the largest content is not an image');
  }
  const lcpPassing =
    judgeValue(thresholdOf(checks.lcp), median(runs.map((r) => r.metrics.lcpMs))) === 'passed';
  return conclude(check, source, { problems: requestProblems(run, lcpPassing) });
}

/** Audits that measure a metric rather than propose a fix: the metric checks report them. */
const DIAGNOSTICS = new Set(['layout-shifts', 'long-tasks', 'mainthread-work-breakdown']);

const worthReporting = (s: LabRun['savings'][number]) =>
  !DIAGNOSTICS.has(s.audit) &&
  (Math.max(s.lcpMs ?? 0, s.fcpMs ?? 0, s.tbtMs ?? 0) >= MIN_SAVING_MS || (s.cls ?? 0) >= MIN_SAVING_CLS);

function savingText(s: LabRun['savings'][number]): string {
  const parts = [
    s.lcpMs ? `LCP ${String(s.lcpMs)} ms` : '',
    s.fcpMs ? `FCP ${String(s.fcpMs)} ms` : '',
    s.tbtMs ? `TBT ${String(s.tbtMs)} ms` : '',
    s.cls ? `CLS ${String(s.cls)}` : '',
  ].filter(Boolean);
  return parts.join(', ');
}

function analyzeSavings(runs: readonly LabRun[], preset: LabPreset, source: Source): Analysis {
  const run = representative(runs);
  const kept = (run?.savings ?? []).filter(worthReporting);
  const problems = kept.map((s): Problem => ({
    title: `${s.title} on the ${preset} preset`,
    description: `Lighthouse estimates this fix saves ${savingText(s)} on this run's trace.`,
    recommendation: `Follow Lighthouse's "${s.title}" insight: it lists each resource and what fixing it saves.`,
    evidence: s.display ? [note(s.display)] : [],
  }));
  return conclude(checks.savings, source, {
    problems,
    measurements: [{ name: 'fixes with a saving', value: kept.length, unit: 'count' }],
  });
}

/** The results of one set of runs, before confirmation. */
function judge(runs: readonly LabRun[], preset: LabPreset, source: Source): Analysis[] {
  return [
    ...JUDGED.map((judged) => analyzeMetric(judged, runs, preset, source)),
    analyzeRequest(runs, source),
    analyzeSavings(runs, preset, source),
  ];
}

const SEEN_IN_ALL = (n: number) => `Every one of the ${String(n)} runs showed it.`;

/** Confirms each finding every run shows on its own, when there are two runs or more. */
function confirmAcross(
  analyses: Analysis[],
  runs: readonly LabRun[],
  preset: LabPreset,
  source: Source,
): Analysis[] {
  if (runs.length < 2) return analyses;
  const each = runs.map((run) => judge([run], preset, source));
  return analyses.map((analysis, i) => {
    const everywhere = (title: string) =>
      each.every((one) => one[i]?.findings.some((f) => f.title === title));
    const findings = analysis.findings.map((f) =>
      everywhere(f.title)
        ? {
            ...f,
            confidence: 'confirmed' as const,
            description: `${f.description} ${SEEN_IN_ALL(runs.length)}`.slice(0, 600),
          }
        : f,
    );
    const all = findings.length > 0 && findings.every((f) => f.confidence === 'confirmed');
    return { report: { ...analysis.report, ...(all ? { confidence: 'confirmed' as const } : {}) }, findings };
  });
}

/** Every check of performance.core on one preset, from its runs. */
export function analyzeLab(runs: readonly LabRun[], preset: LabPreset): Analysis[] {
  const source: Source = { id: `lab:${preset}`, device: `lighthouse:${preset}` };
  const ok = measured(runs);
  if (ok.length === 0) {
    const reason = runs.at(-1)?.error ?? 'no run finished';
    return [...JUDGED.map((j) => j.check), checks.request, checks.savings].map((check) =>
      inconclusive(check, source, `Lighthouse could not measure the page: ${reason}`),
    );
  }
  return confirmAcross(judge(ok, preset, source), ok, preset, source);
}

/** The metrics agents/performance.md returns for a preset: medians of its runs. */
export function labMetrics(runs: readonly LabRun[], preset: LabPreset): Record<string, number> {
  const ok = measured(runs);
  if (ok.length === 0) return {};
  const m = (pick: (r: LabRun) => number | undefined) => {
    const values = ok.flatMap((r) => pick(r) ?? []);
    return values.length > 0 ? Math.round(median(values) * 1000) / 1000 : undefined;
  };
  const entries: [string, number | undefined][] = [
    ['lcp-ms', m((r) => r.metrics.lcpMs)],
    ['cls', m((r) => r.metrics.cls)],
    ['tbt-ms', m((r) => r.metrics.tbtMs)],
    ['fcp-ms', m((r) => r.metrics.fcpMs)],
    ['speed-index-ms', m((r) => r.metrics.speedIndexMs)],
    ['ttfb-ms', m((r) => r.metrics.ttfbMs)],
    ['score', m((r) => r.metrics.score)],
    ['transferred-bytes', m((r) => r.metrics.transferredBytes)],
    ['dom-nodes', m((r) => r.metrics.domNodes)],
    ['long-tasks', m((r) => r.longTasks.length)],
    ['runs', ok.length],
  ];
  return Object.fromEntries(
    entries.flatMap(([name, value]) =>
      value === undefined ? [] : [[`performance.${preset}.${name}`, value]],
    ),
  );
}
