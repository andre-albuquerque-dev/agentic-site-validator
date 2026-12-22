/**
 * How an analyzer turns what it found into a check result (ADR-0019): the
 * check's threshold judges the measured value, a heuristic sends a failure to
 * review, and each distinct problem becomes a `possible` finding that the
 * agent confirms on another load. A capture that met an obstacle makes the
 * check inconclusive, never a finding.
 */
import type { CheckDefinition, Threshold } from '../checks/catalog.ts';
import { allowedStatus, judgeCheck } from '../checks/judge.ts';
import { clip } from '../core/text.ts';
import type { CaptureData } from '../schemas/capture.ts';
import {
  MAX_REFERENCES,
  TEXT_LIMITS,
  type CheckStatus,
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

/** Said of a check this tool could not read on this page: its own limit, never the site's defect (ADR-0042). */
export const UNREADABLE = 'this tool could not read what the page returned for this check';

export function notApplicable(check: CheckDefinition, capture: Source, reason: string): Analysis {
  return {
    report: { checkId: check.id, status: 'not-applicable', reason, device: capture.device },
    findings: [],
  };
}

/** The threshold's answer, unless a problem says otherwise. */
const statusOf = (check: CheckDefinition, judged: CheckStatus, problems: readonly Problem[]): CheckStatus =>
  problems.length > 0 && judged === 'passed' ? allowedStatus(check, 'failed') : judged;

/** A value and the limit it was judged against. */
interface Judged {
  threshold: Threshold;
  value: number;
}

const measureText = ({ threshold: { metric, unit, direction, pass }, value }: Judged): string =>
  `${metric}: ${String(value)} ${unit}, and the limit is ${direction === 'at-most' ? 'at most' : 'at least'} ${String(pass)} ${unit}`;

/**
 * The problems as the contract needs them, each with evidence: what was
 * measured, when nothing on the page can be named. A value past its limit that
 * no problem explains is one too. Without this the contract would refuse the
 * result, and a failure would not lower the grade (ADR-0042).
 */
function withEvidence(check: CheckDefinition, problems: readonly Problem[], limited?: Judged): Problem[] {
  if (problems.length === 0 && limited) {
    const measured = measureText(limited);
    return [
      {
        title: `Not met: ${check.verifies}`,
        description: `Nothing on the page stands out as the cause. Measured ${measured}.`,
        recommendation: `Look for what makes the ${limited.threshold.metric} pass the limit, and measure the page again.`,
        evidence: [note(measured)],
      },
    ];
  }
  return problems.map((p) =>
    p.evidence.length > 0 ? p : { ...p, evidence: [note(limited ? measureText(limited) : p.description)] },
  );
}

/**
 * The check's result: its threshold judges the value, and any problem fails
 * it, or sends it to review when its oracle is a heuristic. Each distinct
 * problem, up to MAX_FINDINGS, becomes a `possible` finding; the
 * agent confirms them on another load. A value that is not a number judges
 * nothing.
 */
export function conclude(check: CheckDefinition, capture: Source, conclusion: Conclusion): Analysis {
  const { value } = conclusion;
  if (value !== undefined && !Number.isFinite(value)) return inconclusive(check, capture, UNREADABLE);
  const device = capture.device;
  const { threshold } = check;
  const limited = threshold && value !== undefined ? { threshold, value } : undefined;
  const judged = limited ? judgeCheck(check, limited.value) : 'passed';
  const status = statusOf(check, judged, conclusion.problems);
  const problems = status === 'passed' ? [] : withEvidence(check, conclusion.problems, limited);
  const findings = problems.slice(0, MAX_FINDINGS).map((p, i) => finding(p, i));
  const measured = (m: Omit<Measurement, 'device' | 'capture'>): Measurement => ({
    ...m,
    device,
    capture: capture.id,
  });
  const judgedMeasurement = limited
    ? [measured({ name: limited.threshold.metric, value: limited.value, unit: limited.threshold.unit })]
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
