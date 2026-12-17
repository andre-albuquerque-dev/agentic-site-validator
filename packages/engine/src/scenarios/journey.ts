/**
 * Runs a journey the lead composed (ADR-0031) on a live page, through the safe
 * action executor only: every click is classified again right before it
 * happens, so a journey cannot reach a link, a submit button or a purchase,
 * whatever names it gives. Errors are attributed to the step that raised them.
 */
import { SETTLE_MS } from '../capture/interact.ts';
import type { LiveView, PageError } from '../capture/captures.ts';
import type { Journey, JourneyStep } from '../schemas/contract.ts';
import type { ActionRecord, SafeActionExecutor } from './executor.ts';

export interface JourneyRun {
  journey: Journey;
  actions: readonly ActionRecord[];
  /** Each error with the step (from 1) during which the page raised it. */
  errors: readonly { step: number; error: PageError }[];
}

function act(view: LiveView, executor: SafeActionExecutor, step: JourneyStep): Promise<ActionRecord> {
  switch (step.action) {
    case 'click':
      return executor.click(view.locateRole(step.role, step.name));
    case 'hover':
      return executor.hover(view.locateRole(step.role, step.name));
    case 'scroll':
      return executor.scroll(step.deltaY);
    case 'escape':
      return executor.pressEscape();
    case 'resize':
      return executor.resize(step.width, view.device.viewport.height);
    case 'wait':
      return executor.wait(step.ms);
  }
}

export async function runJourney(
  view: LiveView,
  journey: Journey,
  signal?: AbortSignal,
): Promise<JourneyRun> {
  const executor = view.scenario();
  const errors: { step: number; error: PageError }[] = [];
  for (const [index, step] of journey.steps.entries()) {
    signal?.throwIfAborted();
    const before = view.errors().length;
    const record = await act(view, executor, step);
    // Give what the control opened time to render, and to fail.
    if (record.outcome === 'done' && (step.action === 'click' || step.action === 'hover'))
      await executor.wait(SETTLE_MS);
    for (const error of view.errors().slice(before)) errors.push({ step: index + 1, error });
  }
  return { journey, actions: [...executor.actions], errors };
}
