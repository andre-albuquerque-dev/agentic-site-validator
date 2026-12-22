/**
 * The report as JUnit XML, for CI (ADR-0019, section 6): one test suite per
 * agent and one test case per check and device. `failed` becomes a
 * `<failure>`; `inconclusive` and `not-applicable` become `<skipped>` with the
 * reason; `review` passes with a marker unless the pipeline opts in to fail on
 * it, which never fails a design criterion. An agent that failed before
 * reporting its checks gets one `<error>`, so an empty suite never reads as a
 * pass.
 */
import { CHECKS, checkById } from '../checks/catalog.ts';
import type { AgentResult, CheckResult } from '../schemas/contract.ts';
import type { Report } from '../schemas/report.ts';

export interface JUnitOptions {
  /** Report `review` checks as failures; off by default. */
  failOnReview?: boolean;
}

interface Counts {
  tests: number;
  failures: number;
  errors: number;
  skipped: number;
}

const VERIFIES = new Map(CHECKS.map((c) => [c.id, c.verifies]));

/** Characters XML 1.0 does not allow, even escaped. */
// eslint-disable-next-line no-control-regex
const INVALID_XML = /[^\u0009\u000A\u000D -퟿-�\u{10000}-\u{10FFFF}]/gu;

export function escapeXml(text: string): string {
  return text
    .replace(INVALID_XML, '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

export function toJUnit(report: Pick<Report, 'agents' | 'durationMs'>, options: JUnitOptions = {}): string {
  const total: Counts = { tests: 0, failures: 0, errors: 0, skipped: 0 };
  const suites = report.agents.map((agent) => {
    const { xml, counts } = suiteFor(agent, options);
    total.tests += counts.tests;
    total.failures += counts.failures;
    total.errors += counts.errors;
    total.skipped += counts.skipped;
    return xml;
  });
  const head = `<testsuites name="agentic-site-validator" ${attributes(total)} time="${seconds(report.durationMs)}">`;
  return ['<?xml version="1.0" encoding="UTF-8"?>', head, ...suites, '</testsuites>', ''].join('\n');
}

function suiteFor(agent: AgentResult, options: JUnitOptions): { xml: string; counts: Counts } {
  const counts: Counts = { tests: 0, failures: 0, errors: 0, skipped: 0 };
  const cases = agent.checks.map((check) => caseFor(check, agent, options, counts));
  if (agent.status === 'failed' && agent.checks.length === 0) {
    counts.tests += 1;
    counts.errors += 1;
    const message = escapeXml(agent.reason ?? 'the agent failed');
    cases.push(
      `    <testcase classname="${agent.agentId}" name="${agent.agentId}.run">\n      <error message="${message}"/>\n    </testcase>`,
    );
  }
  const head = `  <testsuite name="${agent.agentId}" ${attributes(counts)} time="${seconds(agent.durationMs)}" timestamp="${agent.startedAt}">`;
  return { xml: [head, ...cases, '  </testsuite>'].join('\n'), counts };
}

function caseFor(check: CheckResult, agent: AgentResult, options: JUnitOptions, counts: Counts): string {
  counts.tests += 1;
  const name = check.device ? `${check.checkId} [${check.device}]` : check.checkId;
  const open = `    <testcase classname="${agent.agentId}" name="${escapeXml(name)}">`;
  const body = bodyFor(check, agent, options, counts);
  return body === undefined ? open.replace(/>$/, '/>') : `${open}\n      ${body}\n    </testcase>`;
}

function bodyFor(
  check: CheckResult,
  agent: AgentResult,
  options: JUnitOptions,
  counts: Counts,
): string | undefined {
  const message = escapeXml(messageFor(check, agent));
  switch (check.status) {
    case 'failed':
      counts.failures += 1;
      return `<failure type="failed" message="${message}"/>`;
    case 'review':
      if (options.failOnReview && !checkById(check.checkId)?.design) {
        counts.failures += 1;
        return `<failure type="review" message="${message}"/>`;
      }
      return `<system-out>review: ${message}</system-out>`;
    case 'inconclusive':
    case 'not-applicable':
      counts.skipped += 1;
      return `<skipped message="${check.status}: ${message}"/>`;
    case 'passed':
      return undefined;
  }
}

/** The check's reason, else the titles of the findings it cites, else what it verifies. */
function messageFor(check: CheckResult, agent: AgentResult): string {
  if (check.reason?.trim()) return check.reason;
  const titles = agent.findings.filter((f) => check.findingIds.includes(f.id)).map((f) => f.title);
  if (titles.length > 0) return titles.join('; ');
  return VERIFIES.get(check.checkId) ?? check.checkId;
}

function attributes(c: Counts): string {
  return `tests="${c.tests}" failures="${c.failures}" errors="${c.errors}" skipped="${c.skipped}"`;
}

function seconds(ms: number): string {
  return (ms / 1000).toFixed(3);
}
