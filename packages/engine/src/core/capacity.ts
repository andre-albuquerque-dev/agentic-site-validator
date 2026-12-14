/**
 * Capacity escalation (ADR-0017): after a failure caused by a limit, such as
 * an attempt that ran out of time, the next try gets that limit raised by 30%
 * over the previous one. Whoever escalates bounds the number of tries, so a
 * limit grows only a few times.
 */
export const ESCALATION_FACTOR = 1.3;

/** The limit after `level` escalations: `base` × 1.3^level, rounded to a whole number. */
export function escalate(base: number, level: number): number {
  return Math.round(base * ESCALATION_FACTOR ** level);
}

/** A duration for people: `850 ms`, `60 s`, `101.4 s`. */
export function formatDuration(ms: number): string {
  if (ms < 1_000) return `${ms} ms`;
  const seconds = ms / 1_000;
  return `${Number.isInteger(seconds) ? seconds : seconds.toFixed(1)} s`;
}
