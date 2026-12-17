/**
 * `console.no-journey-errors` (ADR-0031): the errors the page raised while the
 * console agent ran the journeys the lead composed. Each distinct error in a
 * journey is one problem; its title names the journey and the message, never
 * the step's timing, so the same defect has the same title when the journeys
 * run again to confirm it. The browser's messages about requests belong to the
 * network agent, as in the other console checks.
 */
import { requireCheck } from '../checks/catalog.ts';
import type { JourneyRun } from '../scenarios/journey.ts';
import type { Analysis } from './confirm.ts';
import { conclude, inconclusive, note, type Problem, type Source } from './conclude.ts';
import { NETWORK_MESSAGE } from './console-errors.ts';

const check = requireCheck('console.no-journey-errors');

function stepText(run: JourneyRun, step: number): string {
  const s = run.journey.steps[step - 1];
  if (!s) return `step ${String(step)}`;
  return 'name' in s
    ? `step ${String(step)} (${s.action} the ${s.role} "${s.name}")`
    : `step ${String(step)} (${s.action})`;
}

function problemsOf(run: JourneyRun): Problem[] {
  const seen = new Map<string, Problem>();
  for (const { step, error } of run.errors) {
    if (NETWORK_MESSAGE.test(error.text) || seen.has(error.text)) continue;
    const kind = error.kind === 'exception' ? 'Uncaught exception' : 'Console error';
    seen.set(error.text, {
      title: `${kind} in ${run.journey.id}: ${error.text.slice(0, 80)}`,
      description:
        `The page raised this error at ${stepText(run, step)} of a journey the lead composed: ${run.journey.reason}. ` +
        'A visitor who uses the controls in this order meets a broken state.',
      recommendation:
        "Repeat the journey's steps by hand with the console open, and fix the handler that throws; controls should work in any order a visitor can reach.",
      evidence: [
        note(error.text),
        note(`journey steps: ${run.journey.steps.map((_, i) => stepText(run, i + 1)).join(', ')}`),
      ],
    });
  }
  return [...seen.values()];
}

export function analyzeJourneys(runs: readonly JourneyRun[], source: Source): Analysis {
  const done = runs.flatMap((r) => r.actions).filter((a) => a.outcome === 'done' && a.action !== 'wait');
  if (done.length === 0) {
    const refused = runs.flatMap((r) => r.actions.map((a) => a.reason ?? a.outcome));
    return inconclusive(
      check,
      source,
      `no step of the journeys could be done: ${refused.join('; ') || 'none'}`,
    );
  }
  const problems = runs.flatMap(problemsOf);
  return conclude(check, source, {
    value: problems.length,
    problems,
    measurements: [{ name: 'journey-steps-done', value: done.length, unit: 'count' }],
  });
}
