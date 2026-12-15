/**
 * An agent's status from its check results (ADR-0019): a failed or review
 * check, or any finding, means issues; when every applicable check was
 * inconclusive, the agent is inconclusive; otherwise it passed. Checks that
 * do not apply are excluded, and so is an inconclusive check next to others
 * that concluded.
 */
import type { CheckResult, Finding } from '../schemas/contract.ts';

export type DerivedStatus =
  { status: 'passed' | 'issues'; reason?: undefined } | { status: 'inconclusive'; reason: string };

export function statusFromChecks(
  checks: readonly CheckResult[],
  findings: readonly Finding[],
): DerivedStatus {
  if (findings.length > 0 || checks.some((c) => c.status === 'failed' || c.status === 'review')) {
    return { status: 'issues' };
  }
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
