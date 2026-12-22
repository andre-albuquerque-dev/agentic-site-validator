/**
 * An agent's status from its check results (ADR-0019): a failed or review
 * check, or any finding, means issues; when every applicable check was
 * inconclusive, the agent is inconclusive; otherwise it passed. Checks that
 * do not apply are excluded, and so is an inconclusive check next to others
 * that concluded. A design criterion for review is no issue: the design grade
 * tells it (ADR-0043).
 */
import type { CheckResult, Finding } from '../schemas/contract.ts';
import { checkById } from './catalog.ts';

export type DerivedStatus =
  { status: 'passed' | 'issues'; reason?: undefined } | { status: 'inconclusive'; reason: string };

export function statusFromChecks(
  checks: readonly CheckResult[],
  findings: readonly Finding[],
): DerivedStatus {
  const flagged = checks.some(
    (c) => c.status === 'failed' || (c.status === 'review' && !checkById(c.checkId)?.design),
  );
  if (findings.length > 0 || flagged) return { status: 'issues' };
  const applicable = checks.filter((c) => c.status !== 'not-applicable');
  const [first] = applicable;
  if (first && applicable.every((c) => c.status === 'inconclusive')) {
    return {
      status: 'inconclusive',
      reason: `every applicable check was inconclusive: ${first.reason ?? ''}`,
    };
  }
  return { status: 'passed' };
}
