/**
 * How an analyzer turns what it found into a check result (ADR-0019): the
 * check's threshold judges the measured value, a heuristic sends a failure to
 * review, and each distinct problem becomes a `possible` finding that the
 * agent confirms on another load. A capture that met an obstacle makes the
 * check inconclusive, never a finding.
 */
import type { CheckDefinition } from '../checks/catalog.ts';
import { allowedStatus, judgeCheck } from '../checks/judge.ts';
import { clip } from '../core/text.ts';
import type { CaptureData } from '../schemas/capture.ts';
import {
  MAX_REFERENCES,
  TEXT_LIMITS,
  type Evidence,
  type Finding,
  type Measurement,
  type Reference,
  type Severity,
} from '../schemas/contract.ts';
import type { Analysis } from './confirm.ts';

/** Distinct problems turned into findings per check; the measurement still counts them all. */
export const MAX_FINDINGS = 5;

/** One defect a check found, before it becomes a finding. */
export interface Problem {
  /** Built from the evidence, never from a measured value, so the same defect has the same title on every load. */
  title: string;
  description: string;
  recommendation: string;
  evidence: Evidence[];
  /** The check's severity unless the problem's own differs, such as a third party's. */
  severity?: Severity;
  /** The clauses this problem fails, cited before the check's own rule, such as an axe rule's success criteria. */
  references?: Reference[];
}

export interface Conclusion {
  /** The value judged against the check's threshold, also reported as its first measurement. */
  value?: number;
  problems: readonly Problem[];
  /** More measurements, after the judged one. */
  measurements?: readonly Omit<Measurement, 'device' | 'capture'>[];
}

export const note = (text: string): Evidence => ({ kind: 'note', text: clip(text, 500) });

/** The result when the capture met an obstacle: inconclusive with the reason. */
export function obstructed(check: CheckDefinition, capture: CaptureData): Analysis | undefined {
  if (!capture.blocked) return undefined;
  const reason = `capture ${capture.id} met an obstacle (${capture.blocked.kind}: ${capture.blocked.reason})`;
  return inconclusive(check, capture, reason);
}

/** What a result is read from: a capture, or a lab run on a preset (ADR-0025). */
export type Source = Pick<CaptureData, 'id' | 'device'>;

export function inconclusive(check: CheckDefinition, capture: Source, reason: string): Analysis {
  return {
    report: { checkId: check.id, status: 'inconclusive', reason, device: capture.device },
    findings: [],
  };
}

export function notApplicable(check: CheckDefinition, capture: Source, reason: string): Analysis {
  return {
    report: { checkId: check.id, status: 'not-applicable', reason, device: capture.device },
    findings: [],
  };
}

/**
 * The check's result: its threshold judges the value, and any problem fails
 * it, or sends it to review when its oracle is a heuristic. Each distinct
 * problem, up to MAX_FINDINGS, becomes a `possible` finding; the
 * agent confirms them on another load.
 */
export function conclude(check: CheckDefinition, capture: Source, conclusion: Conclusion): Analysis {
  const { value, problems } = conclusion;
  const device = capture.device;
  const judged = check.threshold && value !== undefined ? judgeCheck(check, value) : 'passed';
  const status = problems.length > 0 && judged === 'passed' ? allowedStatus(check, 'failed') : judged;
  const findings = status === 'passed' ? [] : problems.slice(0, MAX_FINDINGS).map((p, i) => finding(p, i));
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
      agentId: check.agentId,
      checkId: check.id,
      scenarioId: check.scenarioId,
      severity: problem.severity ?? check.severity,
      confidence: 'possible',
      title: clip(problem.title, TEXT_LIMITS.title),
      description: clip(problem.description, TEXT_LIMITS.description),
      evidence: problem.evidence,
      recommendation: clip(problem.recommendation, TEXT_LIMITS.recommendation),
      // The rule the check applies, so the finding can be checked at its source.
      references: [
        ...(problem.references ?? []),
        ...(check.oracle.kind === 'consistency' || !check.oracle.reference ? [] : [check.oracle.reference]),
      ].slice(0, MAX_REFERENCES),
      devices: [device],
    };
  }
}
