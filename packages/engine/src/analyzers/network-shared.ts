/**
 * What the network analyzers share: whose request it is, and how a list of
 * problems becomes a check result with its findings. A capture that met an
 * obstacle makes every check inconclusive, never a finding.
 */
import type { CheckDefinition } from '../checks/catalog.ts';
import { allowedStatus, judgeCheck } from '../checks/judge.ts';
import { clip } from '../core/text.ts';
import { hostOf } from '../core/urls.ts';
import { siteOf } from '../profile/classify.ts';
import type { CaptureData, CapturedRequest } from '../schemas/capture.ts';
import {
  TEXT_LIMITS,
  type Evidence,
  type Finding,
  type Measurement,
  type Severity,
} from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';

/** Distinct problems turned into findings per check; the measurement still counts them all. */
export const MAX_NETWORK_FINDINGS = 5;

/** One defect a check found, before it becomes a finding. */
export interface Problem {
  /** Built from the evidence, never from a measured value, so the same defect has the same title on every load. */
  title: string;
  description: string;
  recommendation: string;
  evidence: Evidence[];
  /** The check's severity unless the problem's own differs, such as a third party's. */
  severity?: Severity;
}

export interface Conclusion {
  /** The value judged against the check's threshold, also reported as its first measurement. */
  value?: number;
  problems: readonly Problem[];
  /** More measurements, after the judged one. */
  measurements?: readonly Omit<Measurement, 'device' | 'capture'>[];
}

/** Tells the page's own requests from other sites': by registrable domain, as browsers scope cookies. */
export function partyOf(capture: CaptureData): (url: string) => 'first' | 'third' {
  const site = siteOf(hostOf(capture.finalUrl) ?? '');
  return (url) => (siteOf(hostOf(url) ?? '') === site ? 'first' : 'third');
}

/**
 * The request for the main document: the first document request that is not
 * a redirect. Frames come after it, and the page's URL may have changed since
 * through the History API, so the URL alone cannot tell.
 */
export function documentRequest(capture: CaptureData): CapturedRequest | undefined {
  return capture.requests.find(
    (r) => r.resourceType === 'document' && !(r.status !== undefined && r.status >= 300 && r.status < 400),
  );
}

/**
 * Requests another planned check reports, by the request and its index in the
 * capture: a defect is reported once, by the most specific check that runs.
 */
export type Leave = (r: CapturedRequest, index: number) => boolean;

export const KEEP_ALL: Leave = () => false;

/** A script's own call to a server: an API call. */
export const isApiCall = (r: CapturedRequest) => r.resourceType === 'fetch' || r.resourceType === 'xhr';

/**
 * The requests made while the tool scrolled through the page, by index: from
 * the scroll to the consent choice (capture/record.ts marks both).
 */
export function scrollWindow(capture: CaptureData): { from: number; to: number } | undefined {
  const from = capture.marks?.scroll;
  if (from === undefined) return undefined;
  return { from, to: capture.marks?.choice ?? capture.requests.length };
}

/** The same request asked again: reported once. */
export function distinct<T>(items: readonly T[], key: (item: T) => string): T[] {
  return [...new Map(items.map((item) => [key(item), item])).values()];
}

export const requestLine = (r: CapturedRequest) => `${r.method} ${r.url}`;

/** The median of a non-empty list. */
export function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[middle] ?? 0) : ((sorted[middle - 1] ?? 0) + (sorted[middle] ?? 0)) / 2;
}

/** Kilobytes with one decimal, for descriptions. */
export const kb = (bytes: number) => `${(bytes / 1024).toFixed(1)} KB`;

export function request(r: CapturedRequest): Evidence {
  return {
    kind: 'request',
    method: r.method,
    url: r.url,
    ...(r.status === undefined ? {} : { status: r.status }),
    resourceType: r.resourceType,
  };
}

export const note = (text: string): Evidence => ({ kind: 'note', text: clip(text, 500) });

/** The result when the capture met an obstacle: inconclusive with the reason. */
export function obstructed(check: CheckDefinition, capture: CaptureData): Analysis | undefined {
  if (!capture.blocked) return undefined;
  const reason = `capture ${capture.id} met an obstacle (${capture.blocked.kind}: ${capture.blocked.reason})`;
  return inconclusive(check, capture, reason);
}

export function inconclusive(check: CheckDefinition, capture: CaptureData, reason: string): Analysis {
  return {
    report: { checkId: check.id, status: 'inconclusive', reason, device: capture.device },
    findings: [],
  };
}

export function notApplicable(check: CheckDefinition, capture: CaptureData, reason: string): Analysis {
  return {
    report: { checkId: check.id, status: 'not-applicable', reason, device: capture.device },
    findings: [],
  };
}

/**
 * The check's result: its threshold judges the value, and any problem fails
 * it, or sends it to review when its oracle is a heuristic. Each distinct
 * problem, up to MAX_NETWORK_FINDINGS, becomes a `possible` finding; the
 * agent confirms them on another load.
 */
export function conclude(check: CheckDefinition, capture: CaptureData, conclusion: Conclusion): Analysis {
  const { value, problems } = conclusion;
  const device = capture.device;
  const judged = check.threshold && value !== undefined ? judgeCheck(check, value) : 'passed';
  const status = problems.length > 0 && judged === 'passed' ? allowedStatus(check, 'failed') : judged;
  const findings =
    status === 'passed' ? [] : problems.slice(0, MAX_NETWORK_FINDINGS).map((p, i) => finding(p, i));
  const measured = (m: Omit<Measurement, 'device' | 'capture'>): Measurement => ({
    ...m,
    device,
    capture: capture.id,
  });
  const judgedMeasurement =
    check.threshold && value !== undefined
      ? [measured({ name: check.threshold.metric, value, unit: check.threshold.unit })]
      : [];
  return {
    report: {
      checkId: check.id,
      status,
      device,
      measurements: [...judgedMeasurement, ...(conclusion.measurements ?? []).map(measured)],
      findingIds: findings.map((f) => f.id),
      confidence: 'possible',
      evidence: problems.map((p) => p.title),
    },
    findings,
  };

  function finding(problem: Problem, index: number): Finding {
    return {
      id: `${check.id}#${String(index + 1)}`,
      agentId: 'network',
      checkId: check.id,
      scenarioId: check.scenarioId,
      severity: problem.severity ?? check.severity,
      confidence: 'possible',
      title: clip(problem.title, TEXT_LIMITS.title),
      description: clip(problem.description, TEXT_LIMITS.description),
      evidence: problem.evidence,
      recommendation: clip(problem.recommendation, TEXT_LIMITS.recommendation),
      // The rule the check applies, so the finding can be checked at its source.
      references:
        check.oracle.kind === 'consistency' || !check.oracle.reference ? [] : [check.oracle.reference],
      devices: [device],
    };
  }
}
