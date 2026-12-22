import { describe, expect, it } from 'vitest';
import type { AgentResult, Finding } from '../schemas/contract.ts';
import { Report } from '../schemas/report.ts';
import { EventBus } from '../messaging/event-bus.ts';
import { manualClock } from '../core/clock.ts';
import { buildReport } from './build-report.ts';
import { readStoredReport } from './stored.ts';

const finding: Finding = {
  id: 'dom.page-title#1',
  agentId: 'dom',
  checkId: 'dom.page-title',
  severity: 'major',
  confidence: 'confirmed',
  title: 'No title',
  description: 'd',
  evidence: [{ kind: 'selector', selector: 'head' }],
  recommendation: 'r',
  references: [],
};
const agents = (['visual', 'responsive', 'dom', 'console', 'network', 'performance'] as const).map(
  (agentId): AgentResult => ({
    agentId,
    status: agentId === 'dom' ? 'issues' : 'passed',
    findings: agentId === 'dom' ? [finding] : [],
    metrics: {},
    coverage: { scenariosRun: [], scenariosSkipped: [], capsReached: [] },
    startedAt: '2026-12-17T00:00:00.000Z',
    durationMs: 1,
    attempts: 1,
    steps: [],
    checks: [],
  }),
);

const current = () =>
  buildReport({
    bus: new EventBus('run-1', { clock: manualClock() }),
    url: 'https://example.com/',
    options: { allowLocal: false, claude: false },
    status: 'completed',
    startedAt: 0,
    finishedAt: 1_000,
    environment: { engine: '0.0.0', node: '24.2.0', os: 'win32', playwright: '1.66.0', browsers: {} },
    agents,
  });

/** The report as its file holds it. */
const fromFile = () => JSON.parse(JSON.stringify(current())) as Record<string, unknown>;

describe('reading a stored report', () => {
  it('reads one of this version as it is, and nothing that is not a report', () => {
    const report = current();
    expect(readStoredReport(JSON.parse(JSON.stringify(report)))).toEqual(report);
    expect(readStoredReport({ schemaVersion: 1 })).toBeUndefined();
    expect(readStoredReport(undefined)).toBeUndefined();
  });

  it('grades one of version 1 again from its evidence, and says what it showed before', () => {
    const rest = fromFile();
    const stored = {
      ...rest,
      schemaVersion: 1,
      verdict: { score: 92, grade: 'A', areas: [], sentences: [{ text: 'Grade A.', cites: [] }] },
    };
    const report = readStoredReport(stored);
    expect(Report.parse(report)).toEqual(report);
    expect(report).toMatchObject({
      schemaVersion: 2,
      verdict: {
        technical: { score: 89, grade: 'B' },
        design: { score: null, grade: null },
        regraded: { score: 92, grade: 'A' },
      },
    });
  });

  it('keeps a version 1 run without a verdict without one', () => {
    const rest = fromFile();
    expect(readStoredReport({ ...rest, schemaVersion: 1, verdict: null })?.verdict).toBeNull();
  });
});
