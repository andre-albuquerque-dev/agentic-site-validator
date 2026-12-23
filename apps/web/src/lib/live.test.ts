/** The live view, rebuilt from the events of a real run. */
import type { BusEvent } from '@agentic-site-validator/engine';
import { describe, expect, it } from 'vitest';
import { report } from '../testing/sample.ts';
import { EMPTY, fold, foldAll } from './live.ts';

const { events } = report;
const checks = report.agents.flatMap((a) => a.checks);
const last = events.at(-1);
const ending = (payload: { status: string; reason?: string }) =>
  ({ ...last, type: 'run.completed', payload }) as BusEvent;

describe('the live view', () => {
  it('rebuilds the run from its events: stages, agents and counts', () => {
    const state = foldAll(events);
    expect(state.url).toBe(events.find((e) => e.type === 'run.started')?.payload.url);
    expect(state.profile?.pageType).toBe(report.profile?.pageType);
    expect(state.agents.map((a) => a.agentId).sort()).toEqual(report.agents.map((a) => a.agentId).sort());
    expect(state.agents.every((a) => a.phase === 'done')).toBe(true);
    expect(Object.values(state.stages).every((s) => s === 'done')).toBe(true);
    expect(state.ended).toEqual({ status: 'completed' });
    expect(state.counts.failed).toBe(checks.filter((c) => c.status === 'failed').length);
    expect(state.agents.reduce((n, a) => n + a.checks, 0)).toBe(checks.length);
  });

  it('shows each problem once, however many screens it showed on, a failure over a review', () => {
    const { problems } = foldAll(events);
    const telling = checks.filter((c) => c.status === 'failed' || c.status === 'review');
    expect(problems.map((p) => p.checkId).sort()).toEqual([...new Set(telling.map((c) => c.checkId))].sort());

    const result = events.find((e) => e.type === 'check.result');
    if (result?.type !== 'check.result') throw new Error('the sample has results');
    const seen = (status: 'review' | 'failed' | 'passed') =>
      ({
        ...result,
        payload: { result: { ...result.payload.result, checkId: 'dom.page-title', status } },
      }) as BusEvent;
    const after = (...statuses: Parameters<typeof seen>[0][]) => foldAll(statuses.map(seen)).problems;
    expect(after('passed')).toEqual([]);
    expect(after('review', 'review')).toEqual([{ checkId: 'dom.page-title', status: 'review' }]);
    expect(after('review', 'failed')).toEqual([{ checkId: 'dom.page-title', status: 'failed' }]);
    expect(after('failed', 'review')).toEqual([{ checkId: 'dom.page-title', status: 'failed' }]);
  });

  it('keeps the grades waiting until every agent is done', () => {
    const first = events.findIndex((e) => e.type === 'agent.result');
    expect(foldAll(events.slice(0, first + 1)).stages).toMatchObject({
      specialists: 'running',
      report: 'waiting',
    });
  });

  it('marks what was going on as stopped when a run is cancelled', () => {
    const started = events.filter((e) => ['run.started', 'recon.completed', 'plan.created'].includes(e.type));
    const state = foldAll([...started, ending({ status: 'cancelled', reason: 'cancelled by the user' })]);
    expect(state.stages).toMatchObject({ plan: 'done', specialists: 'failed', report: 'failed' });
    expect(state.ended).toEqual({ status: 'cancelled', reason: 'cancelled by the user' });
  });

  it('leaves the stages that never started as waiting when a run fails early', () => {
    const started = events.filter((e) => e.type === 'run.started');
    expect(foldAll([...started, ending({ status: 'failed' })]).stages).toEqual({
      intake: 'failed',
      recon: 'waiting',
      plan: 'waiting',
      specialists: 'waiting',
      report: 'failed',
    });
  });

  it('skips the specialists when the plan holds none, and ignores one it does not hold', () => {
    const plan = events.find((e) => e.type === 'plan.created');
    if (plan?.type !== 'plan.created') throw new Error('the sample has a plan');
    const empty = { ...plan, payload: { plan: { ...plan.payload.plan, agents: [] } } } as BusEvent;
    expect(fold(EMPTY, empty).stages.specialists).toBe('done');
    const step = events.find((e) => e.type === 'agent.step');
    expect(step && fold(EMPTY, step)).toEqual(EMPTY);
  });
});
