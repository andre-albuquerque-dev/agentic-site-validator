/**
 * The analyzer behind `console.no-errors` (docs/CHECKS.md): reads a capture,
 * never a live page, so it is a pure function of its input and runs in a
 * golden test or a worker thread alike (ADR-0018). A capture that met an
 * obstacle makes the check inconclusive, never a finding.
 *
 * Errors seen in one capture are `possible`; the console agent confirms them
 * against capture B before calling them confirmed (agents/shared.md).
 */
import { requireCheck } from '../checks/catalog.ts';
import { judgeCheck } from '../checks/judge.ts';
import type { CheckReport } from '../orchestrator/agent-runner.ts';
import type { CaptureData } from '../schemas/capture.ts';
import { TEXT_LIMITS, type Finding } from '../schemas/contract.ts';

export const CHECK_ID = 'console.no-errors';
/** Distinct errors turned into findings; the measurement still counts them all. */
export const MAX_ERROR_FINDINGS = 5;

/**
 * The browser's own message for a failed request: the request belongs to
 * `network.no-failed-requests`, so counting it here would report one defect twice.
 */
const RESOURCE_FAILURE = /^Failed to load resource\b/;

export interface ConsoleAnalysis {
  report: CheckReport;
  findings: Finding[];
}

const check = requireCheck(CHECK_ID);

export function analyzeConsoleErrors(capture: CaptureData): ConsoleAnalysis {
  const device = capture.device;
  if (capture.blocked) {
    const reason = `capture ${capture.id} met an obstacle (${capture.blocked.kind}: ${capture.blocked.reason})`;
    return { report: { checkId: CHECK_ID, status: 'inconclusive', reason, device }, findings: [] };
  }
  const errors = [
    ...capture.pageErrors.map((e) => ({ text: e.message, source: undefined, uncaught: true })),
    ...capture.console
      .filter((c) => c.level === 'error' && !RESOURCE_FAILURE.test(c.text))
      .map((c) => ({ text: c.text, source: c.source, uncaught: false })),
  ];
  const distinct = [...new Map(errors.map((e) => [e.text, e])).values()];
  const status = judgeCheck(check, errors.length);
  const findings = distinct.slice(0, MAX_ERROR_FINDINGS).map((error, index): Finding => {
    const kind = error.uncaught ? 'Uncaught exception' : 'Console error';
    return {
      id: `${CHECK_ID}#${String(index + 1)}`,
      agentId: 'console',
      checkId: CHECK_ID,
      scenarioId: check.scenarioId,
      severity: check.severity,
      confidence: 'possible',
      title: `${kind} while the page loads: ${error.text}`.slice(0, TEXT_LIMITS.title),
      description: `The page logged this error during its load (capture ${capture.id}, ${device}).`,
      evidence: [
        {
          kind: 'console',
          level: 'error',
          text: error.text,
          ...(error.source ? { source: error.source } : {}),
        },
      ],
      recommendation: 'Fix the code that raises this error, or handle the failure it reports.',
      references: [],
      devices: [device],
    };
  });
  return {
    report: {
      checkId: CHECK_ID,
      status,
      device,
      measurements: [{ name: 'errors', value: errors.length, unit: 'count', device, capture: capture.id }],
      findingIds: status === 'passed' ? [] : findings.map((f) => f.id),
      confidence: 'possible',
      evidence: distinct.map((e) => e.text),
    },
    findings: status === 'passed' ? [] : findings,
  };
}
