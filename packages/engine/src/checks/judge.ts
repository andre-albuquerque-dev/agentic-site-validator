/**
 * Turns a measurement into a check status (ADR-0019): the threshold decides
 * between passed, review and failed, and a heuristic oracle never fails a
 * check, it only flags it for review.
 */
import type { CheckStatus } from '../schemas/contract.ts';
import type { CheckDefinition, Threshold } from './catalog.ts';

/** The status a value earns against a threshold. */
export function judgeValue(
  { direction, pass, review }: Threshold,
  value: number,
): 'passed' | 'review' | 'failed' {
  const within = (limit: number) => (direction === 'at-most' ? value <= limit : value >= limit);
  if (within(pass)) return 'passed';
  return review !== undefined && within(review) ? 'review' : 'failed';
}

/** What a check's oracle allows: a heuristic flags for review where another oracle would fail. */
export function allowedStatus(check: CheckDefinition, status: CheckStatus): CheckStatus {
  return check.oracle.kind === 'heuristic' && status === 'failed' ? 'review' : status;
}

/** Judges a measured check: its threshold, then its oracle. */
export function judgeCheck(check: CheckDefinition, value: number): CheckStatus {
  if (!check.threshold) throw new Error(`${check.id} has no threshold to judge a value against`);
  return allowedStatus(check, judgeValue(check.threshold, value));
}
