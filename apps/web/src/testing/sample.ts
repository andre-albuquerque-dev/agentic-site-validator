/** The report the web tests read, and small changes to it. */
import type { CheckResult, Report } from '@agentic-site-validator/engine';
import type { Verdict } from '../lib/report.ts';
import fixture from './report.fixture.json' with { type: 'json' };

/** A real one: the fixture site's page of network defects, evaluated by the six agents. */
export const report = fixture as unknown as Report;

const graded = report.verdict;
if (!graded) throw new Error('the sample report has its grades');
export const verdict: Verdict = graded;

/** The sample with other grades. */
export const withVerdict = (change: {
  [K in keyof Verdict]?: K extends 'technical' | 'design' ? Partial<Verdict[K]> : Verdict[K];
}): Report => ({
  ...report,
  verdict: {
    ...verdict,
    ...change,
    technical: { ...verdict.technical, ...change.technical },
    design: { ...verdict.design, ...change.design },
  },
});

/** The sample with these results alone, all of one agent. */
export const withResults = (results: readonly Partial<CheckResult>[]): Report => {
  const [agent] = report.agents;
  if (!agent) throw new Error('the sample report has agents');
  const checks = results.map((r) => ({ measurements: [], findingIds: [], agentId: agent.agentId, ...r }));
  return { ...report, incidents: [], agents: [{ ...agent, findings: [], checks: checks as CheckResult[] }] };
};
