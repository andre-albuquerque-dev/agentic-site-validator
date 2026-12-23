/**
 * An error in one check, or a measurement that is not a number, costs that
 * check on that capture, never the agent and what its other checks saw (ADR-0042).
 */
import { describe, expect, it } from 'vitest';
import { conclude, UNREADABLE } from '../analyzers/conclude.ts';
import { requireCheck } from '../checks/catalog.ts';
import type { AgentContext, CheckReport } from '../orchestrator/agent-runner.ts';
import { StepRecorder } from '../resilience/step-recorder.ts';
import type { CaptureData } from '../schemas/capture.ts';
import { guarded, ON_LOAD, runChecks } from './checks-on-captures.ts';

const capture = { id: 'A', device: 'desktop-24' } as CaptureData;

/** The parts of an agent's context that runChecks uses, with what was reported. */
function context() {
  const reports: CheckReport[] = [];
  const steps = new StepRecorder();
  const ctx = {
    captures: { a: capture },
    steps,
    signal: new AbortController().signal,
    check: (report: CheckReport) => reports.push(report),
  } as unknown as AgentContext;
  return { ctx, reports, steps };
}

const broken = {
  checkId: 'dom.unique-ids',
  analyze: () => {
    throw new TypeError('facts.reduce(...) is not a number');
  },
};

describe('a check that cannot read what the page returned', () => {
  it('is inconclusive in plain words, and the checks after it still run', async () => {
    const { ctx, reports, steps } = context();
    const passed = { checkId: 'dom.page-title', status: 'passed' as const, device: 'desktop-24' };
    const findings = await runChecks(ctx, ON_LOAD, [
      broken,
      { checkId: 'dom.page-title', analyze: () => ({ report: passed, findings: [] }) },
    ]);
    expect(findings).toEqual([]);
    expect(reports).toEqual([
      { checkId: 'dom.unique-ids', status: 'inconclusive', reason: UNREADABLE, device: 'desktop-24' },
      passed,
    ]);
    expect(steps.steps).toMatchObject([
      { name: 'dom.unique-ids', status: 'failed', note: 'on capture A: facts.reduce(...) is not a number' },
    ]);
  });

  it('says so on each capture it is asked about', () => {
    const { ctx } = context();
    const analyze = guarded(ctx, broken);
    for (const device of ['iphone-17', 'galaxy-s25'] as const)
      expect(analyze({ ...capture, device }).report).toMatchObject({ status: 'inconclusive', device });
  });

  it('judges no value that is not a number', () => {
    const check = requireCheck('responsive.legible-text');
    for (const value of [NaN, Infinity])
      expect(conclude(check, capture, { value, problems: [] }).report).toEqual({
        checkId: check.id,
        status: 'inconclusive',
        reason: UNREADABLE,
        device: 'desktop-24',
      });
  });
});
