/**
 * One Lighthouse run, summarized (ADR-0025). `summarize` is pure: it reads a
 * Lighthouse report by the few fields the performance agent uses, so a golden
 * test runs it on a stored report without a browser, and a report that lacks a
 * part leaves that part out rather than failing.
 */
import { LAB_LIMITS, type LabPreset, type LabRun } from '../schemas/lab.ts';

/** The parts of a Lighthouse report read here (Lighthouse 13, `LH.Result`). */
export interface Report {
  lighthouseVersion: string;
  environment: { benchmarkIndex: number };
  categories: { performance?: { score: number | null } };
  audits: Record<string, Audit | undefined>;
  runWarnings: string[];
  runtimeError?: { code: string; message: string };
}

interface Audit {
  title: string;
  score: number | null;
  numericValue?: number;
  displayValue?: string;
  metricSavings?: Partial<Record<'LCP' | 'FCP' | 'TBT' | 'CLS' | 'INP', number>>;
  details?: unknown;
}

type Item = Record<string, unknown>;

const clip = (s: unknown) =>
  typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, LAB_LIMITS.text) : '';
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.max(0, v) : undefined);
const items = (details: unknown): Item[] => {
  const list = (details as { items?: unknown } | undefined)?.items;
  return Array.isArray(list) ? (list as Item[]) : [];
};

/** A metric's value, rounded: ms to the unit, CLS to three decimals. */
function metric(report: Report, id: string, digits = 0): number {
  const factor = 10 ** digits;
  return Math.round((num(report.audits[id]?.numericValue) ?? 0) * factor) / factor;
}

const SUBPARTS: Record<string, keyof NonNullable<LabRun['lcp']>['subparts']> = {
  timeToFirstByte: 'ttfbMs',
  resourceLoadDelay: 'loadDelayMs',
  resourceLoadDuration: 'loadDurationMs',
  elementRenderDelay: 'renderDelayMs',
};

/** The LCP's subparts, in ms, from the breakdown table. */
function subpartsOf(table: Item | undefined): NonNullable<LabRun['lcp']>['subparts'] {
  const subparts: NonNullable<LabRun['lcp']>['subparts'] = {};
  for (const row of items(table)) {
    const key = SUBPARTS[String(row.subpart)];
    const ms = num(row.duration);
    if (key && ms !== undefined) subparts[key] = Math.round(ms);
  }
  return subparts;
}

/** What Lighthouse's LCP discovery checklist says of how the LCP image was requested. */
function discoveryOf(
  report: Report,
): Pick<NonNullable<LabRun['lcp']>, 'lazy' | 'prioritized' | 'discoverable'> {
  const [checklist] = items(report.audits['lcp-discovery-insight']?.details);
  const checks = (checklist?.items ?? {}) as Record<string, { value?: unknown } | undefined>;
  const flag = (name: string) => {
    const value = checks[name]?.value;
    return typeof value === 'boolean' ? value : undefined;
  };
  const eager = flag('eagerlyLoaded');
  const prioritized = flag('priorityHinted');
  const discoverable = flag('requestDiscoverable');
  return {
    ...(eager === undefined ? {} : { lazy: !eager }),
    ...(prioritized === undefined ? {} : { prioritized }),
    ...(discoverable === undefined ? {} : { discoverable }),
  };
}

/** The LCP element with its subparts, and what Lighthouse says of how its image was requested. */
export function lcpOf(report: Report): LabRun['lcp'] {
  const [table, node] = items(report.audits['lcp-breakdown-insight']?.details);
  if (!node || typeof node.selector !== 'string') return undefined;
  return {
    selector: clip(node.selector),
    snippet: clip(node.snippet),
    subparts: subpartsOf(table),
    ...discoveryOf(report),
  };
}

interface ChainNode {
  url?: unknown;
  navStartToEndTime?: unknown;
  transferSize?: unknown;
  isLongest?: unknown;
  children?: Record<string, ChainNode>;
}

const chainLink = (node: ChainNode): LabRun['chain'][number] => ({
  url: clip(node.url),
  endMs: Math.round(num(node.navStartToEndTime) ?? 0),
  bytes: Math.round(num(node.transferSize) ?? 0),
});

/** The longest chain of requests, from the document down, as Lighthouse marks it. */
export function chainOf(report: Report): LabRun['chain'] {
  const [section] = items(report.audits['network-dependency-tree-insight']?.details);
  const value = section?.value as { chains?: Record<string, ChainNode> } | undefined;
  let level = value?.chains ?? {};
  const chain: LabRun['chain'] = [];
  for (let depth = 0; depth < LAB_LIMITS.chain; depth++) {
    const nodes = Object.values(level);
    const next = nodes.find((n) => n.isLongest === true) ?? nodes[0];
    if (!next) break;
    chain.push(chainLink(next));
    level = next.children ?? {};
  }
  return chain;
}

/** The elements behind the layout shifts, largest first; the total row is left out. */
export function shiftsOf(report: Report): LabRun['shifts'] {
  const [table] = items(report.audits['cls-culprits-insight']?.details);
  return items(table)
    .flatMap((row) => {
      const node = row.node as { type?: unknown; selector?: unknown } | undefined;
      const score = num(row.score);
      return node?.type === 'node' && score !== undefined
        ? [{ selector: clip(node.selector), score: Math.round(score * 1000) / 1000 }]
        : [];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, LAB_LIMITS.shifts);
}

export function longTasksOf(report: Report): LabRun['longTasks'] {
  return items(report.audits['long-tasks']?.details)
    .flatMap((row) => {
      const ms = num(row.duration);
      return ms === undefined ? [] : [{ url: clip(row.url), durationMs: Math.round(ms) }];
    })
    .sort((a, b) => b.durationMs - a.durationMs)
    .slice(0, LAB_LIMITS.longTasks);
}

/** What a saving is worth for sorting: the time it saves, or a CLS saving as if 0.1 were 1 s. */
const worth = (s: LabRun['savings'][number]) =>
  Math.max(s.lcpMs ?? 0, s.fcpMs ?? 0, s.tbtMs ?? 0, (s.cls ?? 0) * 10_000);

/** An audit's estimated savings, rounded, without the zero ones. */
function savedBy(saved: NonNullable<Audit['metricSavings']>): Partial<LabRun['savings'][number]> {
  const parts = {
    lcpMs: Math.round(num(saved.LCP) ?? 0),
    fcpMs: Math.round(num(saved.FCP) ?? 0),
    tbtMs: Math.round(num(saved.TBT) ?? 0),
    cls: Math.round((num(saved.CLS) ?? 0) * 1000) / 1000,
  };
  return Object.fromEntries(Object.entries(parts).filter(([, v]) => v > 0));
}

/** The fixes Lighthouse estimates a saving for, among the audits that did not pass. */
export function savingsOf(report: Report): LabRun['savings'] {
  const found: LabRun['savings'] = [];
  for (const [id, audit] of Object.entries(report.audits)) {
    if (!audit?.metricSavings || audit.score === null || audit.score >= 0.9) continue;
    const kept = savedBy(audit.metricSavings);
    if (Object.keys(kept).length === 0) continue;
    const display = clip(audit.displayValue);
    found.push({
      audit: id.slice(0, 80),
      title: clip(audit.title),
      ...(display ? { display } : {}),
      ...kept,
    });
  }
  return withoutTwins(found)
    .sort((a, b) => worth(b) - worth(a))
    .slice(0, LAB_LIMITS.savings);
}

/**
 * Lighthouse 13 keeps some older audits beside the insight that replaced them,
 * with the same estimate (`server-response-time` and `document-latency-insight`).
 * An older audit is left out when an insight estimates the same saving.
 */
function withoutTwins(found: LabRun['savings']): LabRun['savings'] {
  const key = (s: LabRun['savings'][number]) => [s.lcpMs, s.fcpMs, s.tbtMs, s.cls].join('/');
  const isInsight = (s: LabRun['savings'][number]) => s.audit.endsWith('-insight');
  const insights = new Set(found.filter(isInsight).map(key));
  return found.filter((s) => isInsight(s) || !insights.has(key(s)));
}

function domNodesOf(report: Report): number | undefined {
  const debug = (
    report.audits['dom-size-insight']?.details as { debugData?: { totalElements?: unknown } } | undefined
  )?.debugData;
  return num(debug?.totalElements);
}

function ttfbOf(report: Report): number | undefined {
  const debug = (
    report.audits['document-latency-insight']?.details as
      { debugData?: { serverResponseTime?: unknown } } | undefined
  )?.debugData;
  const ms = num(debug?.serverResponseTime);
  return ms === undefined ? undefined : Math.round(ms);
}

/** The run as the performance agent keeps it. */
export function summarize(report: Report, preset: LabPreset, durationMs: number): LabRun {
  const lcp = lcpOf(report);
  const ttfbMs = ttfbOf(report);
  const domNodes = domNodesOf(report);
  const error = report.runtimeError
    ? clip(`${report.runtimeError.code}: ${report.runtimeError.message}`)
    : '';
  return {
    preset,
    lighthouseVersion: report.lighthouseVersion.slice(0, 20),
    benchmarkIndex: Math.round(report.environment.benchmarkIndex),
    durationMs: Math.round(durationMs),
    metrics: {
      fcpMs: metric(report, 'first-contentful-paint'),
      lcpMs: metric(report, 'largest-contentful-paint'),
      tbtMs: metric(report, 'total-blocking-time'),
      cls: metric(report, 'cumulative-layout-shift', 3),
      speedIndexMs: metric(report, 'speed-index'),
      ...(ttfbMs === undefined ? {} : { ttfbMs }),
      score: Math.round((report.categories.performance?.score ?? 0) * 100),
      transferredBytes: Math.round(metric(report, 'total-byte-weight')),
      ...(domNodes === undefined ? {} : { domNodes }),
    },
    ...(lcp ? { lcp } : {}),
    chain: chainOf(report),
    shifts: shiftsOf(report),
    longTasks: longTasksOf(report),
    savings: savingsOf(report),
    warnings: report.runWarnings.slice(0, LAB_LIMITS.warnings).map(clip),
    ...(error ? { error } : {}),
  };
}
